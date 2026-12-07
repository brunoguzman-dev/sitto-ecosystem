import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02FixedAssetsPgService } from '@/modules/finance/mod02-fixed-assets.service';
import { Mod06PurchasingPgService } from '../mod06-postgres.service';
import { Mod06ApiError } from '../mod06-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let fixedAssets: Mod02FixedAssetsPgService;
let pur: Mod06PurchasingPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  fixedAssets = new Mod02FixedAssetsPgService(finance, pool);
  pur = new Mod06PurchasingPgService(pool);
  await pur.ensureMod06SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedPurCompany(label: string, decimalsAmounts = 0) {
  const c = await finance.createFinanceCompany({
    companyCode: `G06-${label}-${runTag}`,
    legalName: `Purchasing Gate 06 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts,
    enableBudget: false,
    budgetDeviationAction: 'WARN',
    isMultiBranchEnabled: false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await pur.ensureCompanyPurchasingBootstrapped(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7000');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-15', '7200');
  return { ...c, ctx };
}

async function createVendor(ctx: Mod02Context, bpCode: string, bpName: string) {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const acct = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '2.1.01.001'`,
      [ctx.companyId]
    );
    const r = await client.query(
      `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
       VALUES ($1, $2, $3, 'VENDOR', 'MULTI', $4)
       RETURNING bp_id, bp_code`,
      [ctx.companyId, bpCode, bpName, Number(acct.rows[0].account_id)]
    );
    return { bpId: Number(r.rows[0].bp_id), bpCode: String(r.rows[0].bp_code) };
  });
}

async function createItem(
  ctx: Mod02Context,
  input: {
    itemCode: string;
    name: string;
    taxCode?: string;
    isFixedAsset?: boolean;
    isVirtualAsset?: boolean;
    faClassCode?: string;
    overReceiptTolPct?: string;
  }
) {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, tax_code,
         is_fixed_asset, is_virtual_asset, fa_class_code, over_receipt_tolerance_pct
       ) VALUES ($1, $2, $3, 'UN', $4, $5, $6, $7, $8)
       RETURNING item_id, item_code`,
      [
        ctx.companyId,
        input.itemCode,
        input.name,
        input.taxCode ?? 'IVA10',
        Boolean(input.isFixedAsset),
        Boolean(input.isVirtualAsset),
        input.faClassCode ?? null,
        input.overReceiptTolPct ?? '0',
      ]
    );
    return { itemId: Number(r.rows[0].item_id), itemCode: String(r.rows[0].item_code) };
  });
}

async function getAccountBalanceLc(ctx: Mod02Context, accountCode: string): Promise<string> {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
      [ctx.companyId, accountCode]
    );
    return String(r.rows[0]?.balance_lc ?? '0');
  });
}

describe('Gate 05/06 — Módulo 06 Compras - Proveedores (P2P PostgreSQL 17 + FORCE RLS)', () => {
  it('Test 1: Ciclo E2E P2P completo (PR -> 3 RFQs USD/PYG -> Comparación/Adjudicación -> 2 POs -> GRPO -> Factura)', async () => {
    const { ctx } = await seedPurCompany('T1', 0);
    await createVendor(ctx, 'P-A', 'Proveedor Alfa USD S.A.');
    await createVendor(ctx, 'P-B', 'Proveedor Beta PYG S.R.L.');
    await createVendor(ctx, 'P-C', 'Proveedor Gamma S.A.');
    await createItem(ctx, { itemCode: 'BOMBA-A', name: 'Bomba Hidráulica A' });
    await createItem(ctx, { itemCode: 'VALV-B', name: 'Válvula Inox B' });

    const pr = await pur.createRequest(ctx, {
      requesterName: 'Planta Central',
      departmentCode: 'PROD',
      postingDate: '2026-11-10',
      lines: [
        { itemCode: 'BOMBA-A', quantity: '10', estUnitPriceFc: '7500000' },
        { itemCode: 'VALV-B', quantity: '20', estUnitPriceFc: '1500000' },
      ],
    });

    const wizard = await pur.generateRfqBatchWizard(ctx, {
      rfqGroupNum: 'GRP-E2E-1',
      basePrDocEntry: pr.docEntry,
      vendorCodes: ['P-A', 'P-B', 'P-C'],
      vendorCurrencies: { 'P-A': 'USD', 'P-B': 'PYG', 'P-C': 'PYG' },
      quoteOverrides: {
        'P-A': [
          { lineNum: 0, quotedUnitPriceFc: '1000', leadTimeDays: 3 }, // USD 1000 * 7200 = 7.2M (ganador línea 0)
          { lineNum: 1, quotedUnitPriceFc: '250', leadTimeDays: 6 },
        ],
        'P-B': [
          { lineNum: 0, quotedUnitPriceFc: '7600000', leadTimeDays: 4 },
          { lineNum: 1, quotedUnitPriceFc: '1400000', leadTimeDays: 2 }, // 1.4M PYG (ganador línea 1)
        ],
        'P-C': [
          { lineNum: 0, quotedUnitPriceFc: '7900000', leadTimeDays: 8 },
          { lineNum: 1, quotedUnitPriceFc: '1700000', leadTimeDays: 5 },
        ],
      },
    });
    expect(wizard.quotations).toHaveLength(3);

    const comp = await pur.compareRfqGroup(ctx, 'GRP-E2E-1');
    expect(comp.matrix).toHaveLength(2);
    const qA = wizard.quotations.find((q) => q.bpCode === 'P-A')!;
    const qB = wizard.quotations.find((q) => q.bpCode === 'P-B')!;

    const awarded = await pur.awardRfqGroup(ctx, 'GRP-E2E-1', {
      selections: [
        { quotationDocEntry: qA.docEntry, lineNum: 0 },
        { quotationDocEntry: qB.docEntry, lineNum: 1 },
      ],
    });
    expect(awarded.createdOrders).toHaveLength(2);
    expect(awarded.closedQuotationDocEntries).toHaveLength(3);

    // Verificar qty_ordered incrementado en BOMBA-A (+10) y VALV-B (+20)
    const ov1 = await pur.getOverview(ctx);
    expect(Number(ov1.items.find((i) => i.itemCode === 'BOMBA-A')?.qtyOrdered)).toBe(10);
    expect(Number(ov1.items.find((i) => i.itemCode === 'VALV-B')?.qtyOrdered)).toBe(20);

    // Recibir en GRPO el PO de P-A y facturar
    const poAEntry = awarded.createdOrders.find((o) => o.bpCode === 'P-A')!.docEntry;
    const grpo = await pur.createGoodsReceipt(ctx, {
      bpCode: 'P-A',
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      exchangeRate: '7200',
      baseObjType: 22,
      baseDocEntry: poAEntry,
      lines: [
        {
          baseObjType: 22,
          baseDocEntry: poAEntry,
          baseLineNum: 0,
          itemCode: 'BOMBA-A',
          quantity: '10',
          unitPriceFc: '1000',
        },
      ],
    });
    expect(Number(grpo.totalInventoryLc)).toBe(72_000_000);

    await pur.createInvoice(ctx, {
      bpCode: 'P-A',
      bpRefNum: '001-001-0000501',
      postingDate: '2026-11-16',
      currencyCode: 'USD',
      exchangeRate: '7200',
      baseObjType: 20,
      baseDocEntry: grpo.docEntry,
      lines: [
        {
          baseObjType: 20,
          baseDocEntry: grpo.docEntry,
          baseLineNum: 0,
          itemCode: 'BOMBA-A',
          quantity: '10',
          unitPriceFc: '1000',
          taxCode: 'IVA10',
        },
      ],
    });

    // Cuenta dotación 2.1.09.001 debe quedar en 0
    expect(Number(await getAccountBalanceLc(ctx, '2.1.09.001'))).toBe(0);
    const audit = await pur.runP2pIntegrityAudit(ctx);
    expect(audit.isClean).toBe(true);
  });

  it('Test 2: Diferencia de Precio y Tipo de Cambio (GRPO 100u @10 USD TC 7000 -> Venta 40u -> Factura @11 USD TC 7200)', async () => {
    const { ctx } = await seedPurCompany('T2', 0);
    await createVendor(ctx, 'P-T2', 'Importador FX S.A.');
    await createItem(ctx, { itemCode: 'ITM-T2', name: 'Compresor Industrial T2', taxCode: 'EXENTO' });

    const grpo = await pur.createGoodsReceipt(ctx, {
      bpCode: 'P-T2',
      postingDate: '2026-11-01',
      currencyCode: 'USD',
      exchangeRate: '7000',
      lines: [{ itemCode: 'ITM-T2', quantity: '100', unitPriceFc: '10', taxCode: 'EXENTO' }],
    });
    expect(Number(grpo.totalInventoryLc)).toBe(7_000_000);

    // Entregar/vender 40 unidades (quedan 60 en stock a 70,000 PYG c/u)
    await pur.simulateInventoryOutbound(ctx, {
      itemCode: 'ITM-T2',
      quantity: '40',
      postingDate: '2026-11-10',
    });

    const inv = await pur.createInvoice(ctx, {
      bpCode: 'P-T2',
      bpRefNum: '001-002-0000202',
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      exchangeRate: '7200',
      baseObjType: 20,
      baseDocEntry: grpo.docEntry,
      lines: [
        {
          baseObjType: 20,
          baseDocEntry: grpo.docEntry,
          baseLineNum: 0,
          itemCode: 'ITM-T2',
          quantity: '100',
          unitPriceFc: '11',
          taxCode: 'EXENTO',
        },
      ],
    });

    expect(Number(inv.fxDiffLc)).toBe(200_000);
    expect(Number(inv.priceDiffLc)).toBe(720_000);
    expect(Number(inv.invDiffPortionLc)).toBe(432_000);
    expect(Number(inv.cogsDiffPortionLc)).toBe(288_000);

    // Costo promedio de 60 unidades restantes sube de 70,000 a 77,200 PYG
    const ov = await pur.getOverview(ctx);
    const itm = ov.items.find((i) => i.itemCode === 'ITM-T2')!;
    expect(Number(itm.qtyOnHand)).toBe(60);
    expect(Number(itm.avgCostPyg)).toBe(77_200);
    expect(Number(await getAccountBalanceLc(ctx, '2.1.09.001'))).toBe(0);

    const audit = await pur.runP2pIntegrityAudit(ctx);
    expect(audit.isClean).toBe(true);
    expect(audit.discrepancies).toHaveLength(0);
  });

  it('Test 3: Landed Costs 5 Fases (Grupo A Pre-Aduana + Arancel CIF + Grupo B Post-Aduana) con Stock Parcial y 100% Vendido', async () => {
    const { ctx } = await seedPurCompany('T3', 0);
    await createVendor(ctx, 'P-T3', 'Naviera Export S.A.');
    await createItem(ctx, { itemCode: 'ART-A', name: 'Artículo A Importado', taxCode: 'EXENTO' });
    await createItem(ctx, { itemCode: 'ART-B', name: 'Artículo B Importado', taxCode: 'EXENTO' });

    const grpo = await pur.createGoodsReceipt(ctx, {
      bpCode: 'P-T3',
      postingDate: '2026-11-05',
      currencyCode: 'USD',
      exchangeRate: '7000',
      lines: [
        { itemCode: 'ART-A', quantity: '10', unitPriceFc: '100', taxCode: 'EXENTO' }, // FOB 1,000 USD = 7,000,000 PYG
        { itemCode: 'ART-B', quantity: '20', unitPriceFc: '100', taxCode: 'EXENTO' }, // FOB 2,000 USD = 14,000,000 PYG
      ],
    });

    // Vender 50% de ART-A (5 de 10) y 100% de ART-B (Edge Case #1: sin división por cero)
    await pur.simulateInventoryOutbound(ctx, { itemCode: 'ART-A', quantity: '5', postingDate: '2026-11-08' });
    await pur.simulateInventoryOutbound(ctx, { itemCode: 'ART-B', quantity: '20', postingDate: '2026-11-09' });

    const lc = await pur.createLandedCost(ctx, {
      bpCode: 'P-T3',
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      exchangeRate: '7000',
      baseLines: [
        { baseObjType: 20, baseDocEntry: grpo.docEntry, baseLineNum: 0, customsRatePct: '10' },
        { baseObjType: 20, baseDocEntry: grpo.docEntry, baseLineNum: 1, customsRatePct: '20' },
      ],
      charges: [
        { lcTypeCode: 'FLETE-INT', allocMethod: 'CASH_VALUE_BEFORE_CUSTOMS', includeForCustoms: true, amountDoc: '300' }, // 2,100,000 PYG (700k / 1.4M)
        { lcTypeCode: 'DESPACHO-LOC', allocMethod: 'EQUAL', includeForCustoms: false, amountDoc: '150' }, // 1,050,000 PYG (525k / 525k)
      ],
    });

    // ART-A CIF = 7,700,000 * 10% = 770,000 -> total added ART-A = 700,000 + 770,000 + 525,000 = 1,995,000
    // Como queda 50% en stock de ART-A -> 997,500 a Inventario y 997,500 a Varianza.
    // ART-B CIF = 15,400,000 * 20% = 3,080,000 -> total added ART-B = 1,400,000 + 3,080,000 + 525,000 = 5,005,000
    // Como queda 0% en stock de ART-B -> 0 a Inventario y 5,005,000 a Varianza (Edge Case #1).
    expect(Number(lc.lines[0].addedToInventoryLc)).toBe(997_500);
    expect(Number(lc.lines[0].addedToVarianceLc)).toBe(997_500);
    expect(Number(lc.lines[1].addedToInventoryLc)).toBe(0);
    expect(Number(lc.lines[1].addedToVarianceLc)).toBe(5_005_000);
    expect(Number(lc.totalAddedToInventoryLc)).toBe(997_500);
    expect(Number(lc.totalAddedToVarianceLc)).toBe(6_002_500);

    const audit = await pur.runP2pIntegrityAudit(ctx);
    expect(audit.isClean).toBe(true);
  });

  it('Test 4: Factura de Reserva de Proveedor (18R sin stock) + GRPO Posterior (cierra Dotación)', async () => {
    const { ctx } = await seedPurCompany('T4', 0);
    await createVendor(ctx, 'P-T4', 'Fábrica Exterior 18R S.A.');
    const item = await createItem(ctx, { itemCode: 'MAQ-18R', name: 'Prensa Hidráulica', taxCode: 'EXENTO' });

    const resInv = await pur.createInvoice(ctx, {
      bpCode: 'P-T4',
      bpRefNum: 'EXP-18R-0091',
      isReserveInvoice: true,
      postingDate: '2026-11-05',
      currencyCode: 'USD',
      exchangeRate: '7000',
      lines: [{ itemCode: 'MAQ-18R', quantity: '1', unitPriceFc: '5000', taxCode: 'EXENTO' }],
    });
    expect(Number(resInv.totalLc)).toBe(35_000_000);

    // 0 movimiento físico en auditoría ni stock antes de la GRPO
    const ovMid = await pur.getOverview(ctx);
    expect(Number(ovMid.items.find((i) => i.itemId === item.itemId)?.qtyOnHand)).toBe(0);
    expect(ovMid.recentAuditLogs).toHaveLength(0);
    expect(Number(await getAccountBalanceLc(ctx, '2.1.09.001'))).toBe(35_000_000);

    // Recibir en GRPO basada en 18R
    await pur.createGoodsReceipt(ctx, {
      bpCode: 'P-T4',
      postingDate: '2026-11-18',
      currencyCode: 'USD',
      exchangeRate: '7000',
      baseObjType: 18,
      baseDocEntry: resInv.docEntry,
      lines: [
        {
          baseObjType: 18,
          baseDocEntry: resInv.docEntry,
          baseLineNum: 0,
          itemCode: 'MAQ-18R',
          quantity: '1',
          unitPriceFc: '5000',
          taxCode: 'EXENTO',
        },
      ],
    });

    const ovAfter = await pur.getOverview(ctx);
    expect(Number(ovAfter.items.find((i) => i.itemId === item.itemId)?.qtyOnHand)).toBe(1);
    expect(Number(await getAccountBalanceLc(ctx, '2.1.09.001'))).toBe(0);
    const audit = await pur.runP2pIntegrityAudit(ctx);
    expect(audit.isClean).toBe(true);
  });

  it('Test 5: Compra de Activo Fijo Virtual (qty=3) genera 3 fichas ACTIVE y deja puente AF en 0.00', async () => {
    const { ctx } = await seedPurCompany('T5', 0);
    await fixedAssets.upsertDepreciationArea(ctx, { code: 'IFRS_MAIN', name: 'NIIF', isMainArea: true });
    await fixedAssets.upsertDepreciationType(ctx, { code: 'LIN_36M', name: 'Lineal 36m', method: 'STRAIGHT_LINE' });
    await fixedAssets.upsertAccountDetermination(ctx, {
      code: 'AD_IT',
      name: 'Equipos TI',
      assetBalanceAcctCode: '1.2.01.001',
      acquisitionClearingAcctCode: '1.2.09.001',
      accumDepAcctCode: '1.2.01.099',
      depExpenseAcctCode: '6.1.02.001',
    });
    await fixedAssets.createAssetClass(ctx, {
      code: 'FA-IT',
      name: 'Servidores Rack',
      areas: [{ areaCode: 'IFRS_MAIN', acctDetCode: 'AD_IT', depTypeCode: 'LIN_36M', usefulLifeMonths: 36 }],
    });

    await createVendor(ctx, 'P-T5', 'Datacenter Hardware S.A.');
    await createItem(ctx, {
      itemCode: 'SRV-RACK',
      name: 'Servidor Rack 2U Enterprise',
      taxCode: 'EXENTO',
      isFixedAsset: true,
      isVirtualAsset: true,
      faClassCode: 'FA-IT',
    });

    const inv = await pur.createInvoice(ctx, {
      bpCode: 'P-T5',
      bpRefNum: '001-009-0000123',
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      exchangeRate: '7000',
      lines: [{ itemCode: 'SRV-RACK', quantity: '3', unitPriceFc: '1000', taxCode: 'EXENTO' }],
    });

    expect(inv.faCapitalizationEntry).not.toBeNull();
    expect(inv.createdAssetCodes).toHaveLength(3);
    expect(Number(await getAccountBalanceLc(ctx, '1.2.09.001'))).toBe(0);
    expect(Number(await getAccountBalanceLc(ctx, '1.2.01.001'))).toBe(21_000_000);
  });

  it('Test 6: Guardia Anti-Duplicado de Comprobante (409 PUR_DUPLICATE_VENDOR_INVOICE_REF) + Retención WHT 30% s/ IVA', async () => {
    const { ctx } = await seedPurCompany('T6', 0);
    await createVendor(ctx, 'P-T6', 'Consultora Fiscal S.R.L.');

    const inv1 = await pur.createInvoice(ctx, {
      bpCode: 'P-T6',
      bpRefNum: '001-001-0000100',
      docType: 'SERVICE',
      postingDate: '2026-11-15',
      currencyCode: 'PYG',
      whtCodes: ['RET-IVA-30'],
      lines: [
        {
          description: 'Consultoría Mensual',
          quantity: '1',
          unitPriceFc: '10000000',
          taxCode: 'IVA10',
          whtLiable: true,
        },
      ],
    });
    // Neto 10,000,000 + IVA 1,000,000 = Total 11,000,000; WHT 30% s/ IVA = 300,000 -> CxP Neto = 10,700,000
    expect(Number(inv1.whtTotalLc)).toBe(300_000);
    expect(Number(inv1.netPayableLc)).toBe(10_700_000);
    expect(Number(await getAccountBalanceLc(ctx, '2.1.06.001'))).toBe(-300_000);

    await expect(
      pur.createInvoice(ctx, {
        bpCode: 'P-T6',
        bpRefNum: ' 001-001-0000100 ',
        docType: 'SERVICE',
        postingDate: '2026-11-16',
        currencyCode: 'PYG',
        lines: [{ description: 'Duplicado', quantity: '1', unitPriceFc: '500000', taxCode: 'IVA10' }],
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'PUR_DUPLICATE_VENDOR_INVOICE_REF',
    });
  });

  it('Test 7: Anticipo Proveedor (204) + Aplicación Parcial + Cancelación de Factura Restaura Disponible', async () => {
    const { ctx } = await seedPurCompany('T7', 0);
    const v = await createVendor(ctx, 'P-T7', 'Constructora Proveedora S.A.');

    const dp = await pur.createDownPayment(ctx, {
      dpType: 'INVOICE',
      bpId: v.bpId,
      postingDate: '2026-11-05',
      currencyCode: 'PYG',
      netAmountFc: '4000000',
      taxCode: 'EXENTO',
      markAsPaid: true,
    });
    expect(Number(dp.grossAmountLc)).toBe(4_000_000);
    expect(Number(dp.paidAmountLc)).toBe(4_000_000);

    const inv = await pur.createInvoice(ctx, {
      bpId: v.bpId,
      bpRefNum: '001-003-0000777',
      docType: 'SERVICE',
      postingDate: '2026-11-15',
      currencyCode: 'PYG',
      downPaymentsToDraw: [{ dpDocEntry: dp.docEntry, drawnGrossLc: '2500000' }],
      lines: [{ description: 'Obra Industrial', quantity: '1', unitPriceFc: '6000000', taxCode: 'EXENTO' }],
    });

    expect(Number(inv.dpDrawnGrossLc)).toBe(2_500_000);
    expect(Number(inv.netPayableLc)).toBe(3_500_000);

    const availMid = await pur.listAvailableDownPayments(ctx, v.bpId);
    expect(Number(availMid[0].available_to_draw_lc)).toBe(1_500_000);

    // Al cancelar la factura final, el disponible del anticipo vuelve íntegramente a 4,000,000
    const cancelled = await pur.cancelInvoice(ctx, inv.docEntry, 'Error en facturación');
    expect(Number(cancelled.restoredDownPaymentLc)).toBe(2_500_000);
    const availAfter = await pur.listAvailableDownPayments(ctx, v.bpId);
    expect(Number(availAfter[0].available_to_draw_lc)).toBe(4_000_000);
  });

  it('Test 8: Capitalización de IVA No Deducible (non_deductible_pct = 50%) al Costo de Inventario', async () => {
    const { ctx } = await seedPurCompany('T8', 0);
    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_tax_codes (company_id, tax_code, name, rate_pct, tax_type, tax_account_code, non_deductible_pct)
         VALUES ($1, 'IVA10_ND50', 'IVA 10% (50% No Deducible)', 10.000000, 'PURCH', '1.1.05.001', 50.000000)
         ON CONFLICT (company_id, tax_code) DO UPDATE SET non_deductible_pct = 50.000000`,
        [ctx.companyId]
      );
    });

    await createVendor(ctx, 'P-T8', 'Distribuidor Local T8');
    await createItem(ctx, { itemCode: 'ITM-ND50', name: 'Insumo Parcialmente Deducible', taxCode: 'IVA10_ND50' });

    await pur.createInvoice(ctx, {
      bpCode: 'P-T8',
      bpRefNum: '001-005-0000888',
      postingDate: '2026-11-15',
      currencyCode: 'PYG',
      lines: [{ itemCode: 'ITM-ND50', quantity: '1', unitPriceFc: '1000000', taxCode: 'IVA10_ND50' }],
    });

    // 1,000,000 + IVA 10% (100,000 -> 50,000 deducible a 1.1.05.001 + 50,000 capitalizado a inventario = 1,050,000)
    expect(Number(await getAccountBalanceLc(ctx, '1.1.05.001'))).toBe(50_000);
    expect(Number(await getAccountBalanceLc(ctx, '1.1.04.001'))).toBe(1_050_000);
    const ov = await pur.getOverview(ctx);
    expect(Number(ov.items.find((i) => i.itemCode === 'ITM-ND50')?.avgCostPyg)).toBe(1_050_000);
  });

  it('Test 9: Guardia de Integridad en Cancelación de GRPO con Factura Asociada (409 PUR_GRPO_HAS_TARGET_DOCS) y Auditoría Global', async () => {
    const { ctx } = await seedPurCompany('T9', 0);
    await createVendor(ctx, 'P-T9', 'Proveedor Bloqueo GRPO');
    await createItem(ctx, { itemCode: 'ITM-T9', name: 'Equipo Protegido T9' });

    const grpo = await pur.createGoodsReceipt(ctx, {
      bpCode: 'P-T9',
      postingDate: '2026-11-15',
      currencyCode: 'PYG',
      lines: [{ itemCode: 'ITM-T9', quantity: '2', unitPriceFc: '1500000', taxCode: 'IVA10' }],
    });

    const inv = await pur.createInvoice(ctx, {
      bpCode: 'P-T9',
      bpRefNum: '001-008-0000999',
      postingDate: '2026-11-16',
      currencyCode: 'PYG',
      baseObjType: 20,
      baseDocEntry: grpo.docEntry,
      lines: [
        {
          baseObjType: 20,
          baseDocEntry: grpo.docEntry,
          baseLineNum: 0,
          itemCode: 'ITM-T9',
          quantity: '2',
          unitPriceFc: '1500000',
          taxCode: 'IVA10',
        },
      ],
    });

    // Intentar cancelar la GRPO mientras la factura esté activa debe devolver 409 PUR_GRPO_HAS_TARGET_DOCS
    await expect(pur.cancelGoodsReceipt(ctx, grpo.docEntry)).rejects.toThrowError(Mod06ApiError);
    await expect(pur.cancelGoodsReceipt(ctx, grpo.docEntry)).rejects.toMatchObject({
      statusCode: 409,
      code: 'PUR_GRPO_HAS_TARGET_DOCS',
    });

    // Cancelar primero la Factura y luego cancelar la GRPO funciona y deja auditoría en 0 discrepancias
    await pur.cancelInvoice(ctx, inv.docEntry);
    const revGrpo = await pur.cancelGoodsReceipt(ctx, grpo.docEntry);
    expect(revGrpo.cancelledDocEntry).toBe(grpo.docEntry);

    const audit = await pur.runP2pIntegrityAudit(ctx);
    expect(audit.isClean).toBe(true);
    expect(audit.discrepancies).toHaveLength(0);
  });
});
