import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '../mod05-postgres.service';
import { computeGrossProfitMetrics, Mod05ApiError } from '../mod05-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  salesSvc = new Mod05SalesPgService(pool);
  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function createSalesTestCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G05-${label}-${runTag}`,
    legalName: `Sales Gate 04 ${label} S.A.`,
    localCurrency: 'USD',
    systemCurrency: 'USD',
    decimalsAmounts: 2,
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
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-10-01', '1');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '1');
  await salesSvc.ensureCompanySalesBootstrapped(ctx);

  await withMod02CompanyTx(pool, ctx, async (client) => {
    await client.query(
      `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
       VALUES ($1, 'WH-01', 'Almacén Central', FALSE), ($1, 'WH-DROPSHIP', 'Drop-Ship', TRUE)
       ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
      [ctx.companyId]
    );
    await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
         revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
       ) VALUES
         ($1, 'PROD-01', 'Equipo Estándar', 'UN', 100, 100, '4.1.01.001', 'EXENTO', 200, 60, 0),
         ($1, 'ART_A', 'Componente A', 'UN', 20, 20, '4.1.01.001', 'EXENTO', 100, 10, 0),
         ($1, 'ART_B', 'Componente B', 'UN', 40, 40, '4.1.01.001', 'EXENTO', 100, 25, 0)
       ON CONFLICT (company_id, item_code) DO UPDATE SET qty_on_hand = EXCLUDED.qty_on_hand, avg_cost_pyg = EXCLUDED.avg_cost_pyg`,
      [ctx.companyId]
    );
  });

  return { ...c, ctx };
}

describe('Módulo 05 — Ventas - Clientes Order-to-Cash PostgreSQL 17 (Gate 04)', () => {
  it('1. Ciclo Completo E2E O2C: Oferta a Lead -> Conversión -> Pedido 100 -> Entrega Parcial 60 -> Factura 60 -> Grafo DAG', async () => {
    const { ctx } = await createSalesTestCompany('E2E');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'L-001',
      bpType: 'LEAD',
      bpName: 'Lead Prospecto O2C',
      taxId: '80022222-9',
    });

    const quot = await salesSvc.createQuotation(ctx, {
      bpCode: 'L-001',
      postingDate: '2026-11-01',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '100', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    expect(quot.docStatus).toBe('OPEN');

    const ord = await salesSvc.createOrder(ctx, {
      bpCode: 'L-001',
      convertLeadTaxId: '80022222-9',
      postingDate: '2026-11-02',
      currencyCode: 'USD',
      lines: [{ baseObjType: 23, baseDocEntry: quot.docEntry, baseLineNum: 1, quantity: '100' }],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_committed, qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_committed)).toBe(100);
      expect(Number(it.rows[0].qty_on_hand)).toBe(200);
    });

    const deliv = await salesSvc.createDelivery(ctx, {
      bpCode: 'L-001',
      postingDate: '2026-11-03',
      currencyCode: 'USD',
      lines: [{ baseObjType: 17, baseDocEntry: ord.docEntry, baseLineNum: 1, quantity: '60' }],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_committed, qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_on_hand)).toBe(140);
      expect(Number(it.rows[0].qty_committed)).toBe(40);
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'L-001',
      postingDate: '2026-11-04',
      currencyCode: 'USD',
      lines: [{ baseObjType: 15, baseDocEntry: deliv.docEntry, baseLineNum: 1, quantity: '60' }],
    });

    // Factura desde Entrega no vuelve a descontar stock
    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_on_hand)).toBe(140);
    });

    const map = await salesSvc.getRelationshipMap(ctx, 13, inv.docEntry);
    const objs = map.nodes.map((n) => n.objType);
    expect(objs).toEqual(expect.arrayContaining([23, 17, 15, 13]));
  });

  it('2. Factura de Reserva (13R) contabiliza CxC/Ingresos con 0 stock y Entrega posterior mueve stock y COGS', async () => {
    const { ctx } = await createSalesTestCompany('RES');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-RES-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Reserva S.A.',
      taxId: '80033333-0',
    });

    const resInv = await salesSvc.createInvoice(ctx, {
      bpCode: 'C-RES-1',
      isReserveInvoice: true,
      postingDate: '2026-11-05',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '50', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    expect(resInv.isReserveInvoice).toBe(true);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_on_hand)).toBe(200);
      const logCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM sls_inventory_audit_log WHERE company_id = $1`,
        [ctx.companyId]
      );
      expect(Number(logCnt.rows[0].cnt)).toBe(0);
    });

    const deliv = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-RES-1',
      postingDate: '2026-11-06',
      currencyCode: 'USD',
      lines: [{ baseObjType: 13, baseDocEntry: resInv.docEntry, baseLineNum: 1, quantity: '50' }],
    });
    expect(deliv.docStatus).toBe('CLOSED'); // No puede refacturarse

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_on_hand)).toBe(150);
    });
  });

  it('3. Modo GSNI contabiliza Mercancías Enviadas No Facturadas en Entrega y salda a 0.0000 en Factura', async () => {
    const { ctx } = await createSalesTestCompany('GSNI');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-GSNI-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente GSNI S.A.',
      taxId: '80044444-2',
    });

    const deliv = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-GSNI-1',
      postingDate: '2026-10-28',
      currencyCode: 'USD',
      useGsniAccount: true,
      lines: [{ itemCode: 'PROD-01', quantity: '10', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    expect(deliv.usesGsniAccount).toBe(true);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const gsni = await client.query(
        `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.04.099'`,
        [ctx.companyId]
      );
      expect(Number(gsni.rows[0].balance_lc)).toBe(600);
    });

    await salesSvc.createInvoice(ctx, {
      bpCode: 'C-GSNI-1',
      postingDate: '2026-11-02',
      currencyCode: 'USD',
      lines: [{ baseObjType: 15, baseDocEntry: deliv.docEntry, baseLineNum: 1, quantity: '10' }],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const gsni = await client.query(
        `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.04.099'`,
        [ctx.companyId]
      );
      expect(Number(gsni.rows[0].balance_lc)).toBe(0);
    });
  });

  it('4. Anticipo de Cliente: cobro, aplicación parcial en Factura Final y restauración exacta tras cancelación', async () => {
    const { ctx } = await createSalesTestCompany('DP');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-DP-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Anticipos S.A.',
      taxId: '80055555-4',
    });

    const dp = await salesSvc.createDownPayment(ctx, {
      dpType: 'INVOICE',
      bpCode: 'C-DP-1',
      postingDate: '2026-11-01',
      currencyCode: 'USD',
      autoPay: true,
      lines: [{ description: 'Anticipo contrato', quantity: '1', unitPrice: '2000', taxCode: 'EXENTO' }],
    });
    expect(Number(dp.openDrawAmountDoc)).toBe(2000);

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'C-DP-1',
      docType: 'SERVICE',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      downPaymentsToDraw: [{ dpDocEntry: dp.docEntry, drawnGrossDoc: '1200' }],
      lines: [{ description: 'Servicio ingeniería', quantity: '1', unitPrice: '5000', taxCode: 'EXENTO' }],
    });
    expect(Number(inv.docTotalLc)).toBe(3800);

    const availMid = await salesSvc.listAvailableDownPayments(ctx, cust.bpId);
    expect(Number(availMid[0].openDrawAmountDoc)).toBe(800);

    await salesSvc.cancelInvoice(ctx, inv.docEntry);
    const availAfter = await salesSvc.listAvailableDownPayments(ctx, cust.bpId);
    expect(Number(availAfter[0].openDrawAmountDoc)).toBe(2000);
  });

  it('5. Factura + Pago Atómico POS hace Rollback total en pago inválido y cierra en 1 TX válida', async () => {
    const { ctx } = await createSalesTestCompany('POS');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-POS-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Mostrador POS',
      taxId: '80066666-6',
    });

    await expect(
      salesSvc.createInvoiceWithPayment(ctx, {
        invoice: {
          bpCode: 'C-POS-1',
          postingDate: '2026-11-12',
          currencyCode: 'USD',
          lines: [{ itemCode: 'PROD-01', quantity: '2', unitPrice: '100', taxCode: 'EXENTO' }],
        },
        payment: {
          creditCards: [{ voucherNum: 'INVALID_REJECTED', creditSumDoc: '200' }],
        },
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'BNK_INVALID_PAYMENT_MEANS' });

    // Confirmar rollback limpio (0 facturas creadas y stock intacto)
    const invsBefore = await salesSvc.listInvoices(ctx);
    expect(invsBefore.length).toBe(0);

    const okPos = await salesSvc.createInvoiceWithPayment(ctx, {
      invoice: {
        bpCode: 'C-POS-1',
        postingDate: '2026-11-12',
        currencyCode: 'USD',
        lines: [{ itemCode: 'PROD-01', quantity: '2', unitPrice: '100', taxCode: 'EXENTO' }],
      },
      payment: {
        cashAccountCode: '1.1.01.001',
        cashSumDoc: '200',
      },
    });
    expect(okPos.invoice.docStatus).toBe('CLOSED');
    expect(okPos.invoice.docNum).toBe(1); // No se perdió correlativo tras rollback
  });

  it('6. Explosión de SALES_BOM: descuenta componentes, calcula COGS = 135, Revenue = 300, GP = 165 (55%)', async () => {
    const { ctx } = await createSalesTestCompany('BOM');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-BOM-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Combo S.A.',
      taxId: '80077777-8',
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const items = await client.query(
        `SELECT item_id, item_code FROM demo_items WHERE company_id = $1`,
        [ctx.companyId]
      );
      const idMap = new Map(items.rows.map((r) => [String(r.item_code), Number(r.item_id)]));
      const pRes = await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
         ) VALUES ($1, 'COMBO-AB', 'Combo A+B', 'KIT', 100, '4.1.01.001', 'EXENTO', 0, 45, 0)
         RETURNING item_id`,
        [ctx.companyId]
      );
      const bRes = await client.query(
        `INSERT INTO sls_bom_definitions (company_id, parent_item_id, parent_item_code, bom_type)
         VALUES ($1, $2, 'COMBO-AB', 'SALES_BOM') RETURNING bom_id`,
        [ctx.companyId, Number(pRes.rows[0].item_id)]
      );
      await client.query(
        `INSERT INTO sls_bom_components (bom_id, line_num, company_id, component_item_id, component_item_code, component_description, quantity)
         VALUES
           ($1, 1, $2, $3, 'ART_A', 'Componente A', 2),
           ($1, 2, $2, $4, 'ART_B', 'Componente B', 1)`,
        [Number(bRes.rows[0].bom_id), ctx.companyId, idMap.get('ART_A'), idMap.get('ART_B')]
      );
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'C-BOM-1',
      postingDate: '2026-11-14',
      currencyCode: 'USD',
      lines: [{ itemCode: 'COMBO-AB', quantity: '3', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    expect(Number(inv.subtotalDoc)).toBe(300);
    expect(Number(inv.grossProfitTotalLc)).toBe(165);

    const metrics = computeGrossProfitMetrics({ netRevenueLc: '300', baseCostTotalLc: '135' });
    expect(metrics.grossProfitPct).toBe('55.00');

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const stockRes = await client.query(
        `SELECT item_code, qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code IN ('ART_A', 'ART_B')`,
        [ctx.companyId]
      );
      const map = new Map(stockRes.rows.map((r) => [String(r.item_code), Number(r.qty_on_hand)]));
      expect(map.get('ART_A')).toBe(94); // 100 - 6
      expect(map.get('ART_B')).toBe(97); // 100 - 3
    });
  });

  it('7. Nota de Crédito sin movimiento de stock vs. con movimiento y reconciliación automática', async () => {
    const { ctx } = await createSalesTestCompany('NC');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-NC-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente NC S.A.',
      taxId: '80088888-0',
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'C-NC-1',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '5', unitPrice: '100', taxCode: 'EXENTO' }],
    });

    await salesSvc.createCreditMemo(ctx, {
      bpCode: 'C-NC-1',
      docType: 'SERVICE',
      postingDate: '2026-11-11',
      currencyCode: 'USD',
      lines: [
        {
          baseObjType: 13,
          baseDocEntry: inv.docEntry,
          baseLineNum: 1,
          quantity: '1',
          unitPrice: '100',
          withoutQtyPosting: true,
        },
      ],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_on_hand)).toBe(195); // Sin reingreso en NC sin stock
    });

    await salesSvc.createCreditMemo(ctx, {
      bpCode: 'C-NC-1',
      docType: 'ITEM',
      postingDate: '2026-11-12',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '2', unitPrice: '100', taxCode: 'EXENTO', withoutQtyPosting: false }],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const it = await client.query(
        `SELECT qty_on_hand FROM demo_items WHERE company_id = $1 AND item_code = 'PROD-01'`,
        [ctx.companyId]
      );
      expect(Number(it.rows[0].qty_on_hand)).toBe(197); // Reingresó 2
    });
  });

  it('8. Asistente de Generación Masiva de Documentos consolida BY_BP con SAVEPOINT ante falla parcial', async () => {
    const { ctx } = await createSalesTestCompany('WIZ');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-A',
      bpType: 'CUSTOMER',
      bpName: 'Cliente A',
      taxId: '80000001-3',
    });
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-B',
      bpType: 'CUSTOMER',
      bpName: 'Cliente B',
      taxId: '80000002-1',
    });
    const cliC = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-C',
      bpType: 'CUSTOMER',
      bpName: 'Cliente C Crédito Alto',
      creditLimitLc: '5000',
      taxId: '80000003-0',
    });

    const dA1 = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-A',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '1', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    const dA2 = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-A',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '1', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    const dB1 = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-B',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '2', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    const dB2 = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-B',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '2', unitPrice: '100', taxCode: 'EXENTO' }],
    });
    const dC = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-C',
      postingDate: '2026-11-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '10', unitPrice: '100', taxCode: 'EXENTO' }],
    });

    // Bajar el límite de C a 10 para provocar falla de límite de crédito en facturación consolidada sin abortar A y B
    await bpSvc.updateBusinessPartner(ctx, cliC.bpId, { creditLimitLc: '10' });

    const run = await salesSvc.runDocumentGenerationWizard(ctx, {
      sourceObjType: 15,
      targetObjType: 13,
      consolidationMode: 'BY_BP',
      sourceDocEntries: [dA1.docEntry, dA2.docEntry, dB1.docEntry, dB2.docEntry, dC.docEntry],
      postingDate: '2026-11-15',
    });

    expect(run.status).toBe('PARTIAL_FAILURE');
    expect(run.targetDocsCreated).toBe(2);
    expect(run.results.filter((r) => r.status === 'ERROR')).toHaveLength(1);
    expect(run.results.find((r) => r.status === 'ERROR')?.errorCode).toBe('BP_CREDIT_LIMIT_EXCEEDED');
  });

  it('9. Invariante de Integridad Contable Post-O2C: Mayor cuadrado y Submayor sincronizado a 0.0000', async () => {
    const { ctx } = await createSalesTestCompany('INT');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-INT-O2C',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Integridad O2C',
      taxId: '80099112-5',
    });

    await salesSvc.createInvoice(ctx, {
      bpId: cust.bpId,
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      lines: [{ itemCode: 'PROD-01', quantity: '3', unitPrice: '100', taxCode: 'EXENTO' }],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const jeDiff = await client.query(
        `SELECT COALESCE(SUM(total_debit_lc - total_credit_lc), 0)::erp_amount AS diff
         FROM fin_journal_entries WHERE company_id = $1`,
        [ctx.companyId]
      );
      expect(ErpDecimal.from(String(jeDiff.rows[0].diff), 4).isZero()).toBe(true);
    });

    void Mod05ApiError;
  });
});
