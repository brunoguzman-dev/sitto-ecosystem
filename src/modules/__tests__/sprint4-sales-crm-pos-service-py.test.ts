import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  computeParaguayCustomerWht2026,
  computeParaguayDebitMemoInterest2026,
  computeParaguayPosSettlement2026,
  computeParaguayRucDv,
  validateParaguayVoucherNumber,
} from '@/lib/paraguay-catalog-2026';
import {
  getMod01Pool,
  Mod01AdministrationPgService,
} from '@/modules/administration/mod01-postgres.service';
import { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02PyTaxPgService } from '@/modules/finance/mod02-py-tax.service';
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { Mod13ServicePgService } from '@/modules/service/mod13-postgres.service';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let mod02Pool: Pool;
let finance: Mod02FinancePgService;
let taxPy: Mod02PyTaxPgService;
let bpSvc: Mod07BpPgService;
let crmSvc: Mod03CrmPgService;
let salesSvc: Mod05SalesPgService;
let invSvc: Mod09InventoryPgService;
let svcSvc: Mod13ServicePgService;
let mod01Svc: Mod01AdministrationPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  mod02Pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  finance = new Mod02FinancePgService(mod02Pool);
  taxPy = new Mod02PyTaxPgService(mod02Pool);
  bpSvc = new Mod07BpPgService(mod02Pool);
  crmSvc = new Mod03CrmPgService(mod02Pool);
  salesSvc = new Mod05SalesPgService(mod02Pool);
  invSvc = new Mod09InventoryPgService(mod02Pool);
  svcSvc = new Mod13ServicePgService(mod02Pool);
  mod01Svc = new Mod01AdministrationPgService(getMod01Pool());

  await bpSvc.ensureMod07SchemaInitialized();
  await crmSvc.ensureMod03SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await invSvc.ensureMod09SchemaInitialized();
  await svcSvc.ensureMod13SchemaInitialized();
});

afterAll(async () => {
  await mod02Pool.end();
});

function makeValidPyRuc(seedNum: number): string {
  const base = `800${String(10000 + (seedNum % 89000))}`;
  return `${base}-${computeParaguayRucDv(base)}`;
}

async function createIsolatedPySalesCompany(suffix: string): Promise<{
  ctx: Mod02Context;
  companyCode: string;
  companyTaxId: string;
}> {
  const companyCode = `SP4-${suffix}-${tag}`;
  const taxId = makeValidPyRuc(Math.floor(Math.random() * 80000));

  const mod01Created = await mod01Svc.createCompany({
    companyCode,
    legalName: `Comercial Sprint 4 ${suffix} S.A.`,
    taxId,
    countryCode: 'PY',
    localizationCode: 'PY_SIFEN',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    syncToMod02: false,
  });

  const mod02Created = await finance.createFinanceCompany({
    companyCode,
    legalName: `Comercial Sprint 4 ${suffix} S.A.`,
    taxId,
    pyLegalEntityType: 'SA',
    pyTaxRegime: 'IRE_GENERAL',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    fiscalYear: 2026,
  });

  const ctx: Mod02Context = {
    companyId: mod02Created.companyId,
    userId: mod02Created.adminUserId,
    branchId: mod02Created.mainBranchId,
  };

  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-01-01', '7600');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7600');
  await crmSvc.ensureCompanyCrmBootstrapped(ctx);
  await salesSvc.ensureCompanySalesBootstrapped(ctx);
  await invSvc.seedParaguayInventoryCatalogs(ctx);
  await svcSvc.ensureCompanyServiceBootstrapped(ctx);

  const mod01Ctx = {
    companyId: mod01Created.company.companyId,
    userId: mod01Created.adminUser.userId,
    branchId: mod01Created.mainBranch.branchId,
  };

  for (const [docTypeCode, timbradoNumber] of [
    ['FE', '17005501'],
    ['NCE', '17005502'],
    ['NDE', '17005503'],
    ['NRE', '17005504'],
  ] as const) {
    await mod01Svc.createPyTimbrado(mod01Ctx, {
      timbradoNumber,
      docTypeCode,
      establishmentCode: '001',
      emissionPointCode: '001',
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      numberFrom: 1,
      numberTo: 9999999,
    });
  }

  await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
    await client.query(
      `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
       VALUES ($1, 'WH-01', 'Depósito Central Asunción', FALSE)
       ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
      [ctx.companyId]
    );
    await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
         revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
       ) VALUES
         ($1, 'PROD-10', 'Servidor Rack IVA 10%', 'UN', 100000, 15, '4.1.01.001', 'IVA10', 200, 60000, 10),
         ($1, 'PROD-05', 'Insumo Agro Canasta 5%', 'UN', 200000, 28, '4.1.01.001', 'IVA5', 200, 120000, 5),
         ($1, 'PROD-EX', 'Material Educativo Exento', 'UN', 50000, 7, '4.1.01.001', 'EXENTO', 200, 30000, 0)
       ON CONFLICT (company_id, item_code) DO UPDATE
       SET qty_on_hand = EXCLUDED.qty_on_hand,
           avg_cost_pyg = EXCLUDED.avg_cost_pyg,
           tax_code = EXCLUDED.tax_code,
           tax_rate_pct = EXCLUDED.tax_rate_pct`,
      [ctx.companyId]
    );
  });

  return { ctx, companyCode, companyTaxId: taxId };
}

describe('Sprint 4 — Ventas PY 2026, CRM Preventa, POS Mostrador, Cobranzas y Servicio Postventa', () => {
  it('0. Valida cálculos puros Paraguay 2026 (POS multimedio/vuelto, Nota Débito mora, Retención IVA Sufrida)', () => {
    const posCalc = computeParaguayPosSettlement2026({
      invoiceTotalPyg: 250_000,
      tenderedCashPyg: 150_000,
      cashUsd: 10,
      usdExchangeRate: 7600,
      transferPyg: 100_000,
    });
    expect(posCalc.valid).toBe(true);
    expect(posCalc.cashUsdEquivalentPyg).toBe(76_000);
    expect(posCalc.totalCashTenderedPyg).toBe(226_000);
    expect(posCalc.appliedCashPyg).toBe(150_000);
    expect(posCalc.changeGivenPyg).toBe(76_000);
    expect(posCalc.remainingOpenPyg).toBe(0);

    const ndeCalc = computeParaguayDebitMemoInterest2026({
      principalPyg: 1_000_000,
      monthlyInterestRatePct: 3,
      daysLate: 30,
      vatRatePct: 10,
    });
    expect(ndeCalc.interestNetPyg).toBe(30_000);
    expect(ndeCalc.vatAmountPyg).toBe(3_000);
    expect(ndeCalc.totalDebitMemoPyg).toBe(33_000);

    const whtCalc = computeParaguayCustomerWht2026({
      invoiceVatPyg: 100_000,
      withholdingRatePct: 30,
    });
    expect(whtCalc.retainedVatPyg).toBe(30_000);
    expect(whtCalc.whtCode).toBe('RET-IVA-30');
  });

  it('1. Preventa CRM -> Conversión Lead RUC PY -> Oferta (23) -> Pedido (17) -> Entrega (15) -> Nota de Remisión (NRE)', async () => {
    const { ctx } = await createIsolatedPySalesCompany('CRM-NRE');
    const leadRuc = makeValidPyRuc(44123);

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'LEAD-PY-01',
      bpType: 'LEAD',
      bpName: 'Distribuidora Preventa Guaraní S.R.L.',
    });

    const opp = await crmSvc.createOpportunity(ctx, {
      oppType: 'SALES',
      name: 'Implementación Infraestructura Red 2026',
      bpCode: 'LEAD-PY-01',
      startDate: '2026-11-01',
      predictedClosingDate: '2026-11-20',
      currencyCode: 'PYG',
      potentialAmtDoc: '200000',
    });

    const conv = await crmSvc.convertOpportunityToQuotation(ctx, opp.oppId, {
      postingDate: '2026-11-02',
      convertLeadToCustomer: true,
      taxDocType: 'RUC',
      taxId: leadRuc,
      billingAddress: 'Avda. Mariscal López 2500, Asunción',
      docType: 'ITEM',
      lines: [
        { itemCode: 'PROD-10', quantity: '2', unitPrice: '100000', taxCode: 'IVA10' },
      ],
    });

    expect(conv.quotation.docStatus).toBe('OPEN');
    expect(conv.opportunity.stages.some((s) => s.linkedObjType === 23 && s.linkedDocEntry === conv.quotation.docEntry)).toBe(true);

    const bpCheck = await bpSvc.listBusinessPartners(ctx, { search: 'LEAD-PY-01' });
    expect(bpCheck.items[0].bpType).toBe('CUSTOMER');
    expect(bpCheck.items[0].taxId).toBe(leadRuc);

    const order = await salesSvc.createOrder(ctx, {
      bpCode: 'LEAD-PY-01',
      postingDate: '2026-11-03',
      currencyCode: 'PYG',
      lines: [{ baseObjType: 23, baseDocEntry: conv.quotation.docEntry, baseLineNum: 1, quantity: '2' }],
    });
    expect(order.docStatus).toBe('OPEN');

    const delivery = await salesSvc.createDelivery(ctx, {
      bpCode: 'LEAD-PY-01',
      postingDate: '2026-11-04',
      currencyCode: 'PYG',
      lines: [{ baseObjType: 17, baseDocEntry: order.docEntry, baseLineNum: 1, quantity: '2' }],
    });

    const remRes = await salesSvc.emitDeliveryRemision(ctx, delivery.docEntry, {
      driverDocNumber: '3890123',
      driverName: 'Carlos Benítez',
      vehiclePlate: 'AAYZ987',
      issueDate: '2026-11-04',
      originDepartmentCode: 11,
      originAddress: 'Avda. España 1234, Asunción',
      destDepartmentCode: 11,
      destAddress: 'Ruta 2 Km 15, San Lorenzo',
    });

    expect(remRes.remision.timbradoNumber).toBe('17005504');
    expect(validateParaguayVoucherNumber(remRes.remision.remisionNumber).valid).toBe(true);
    expect(remRes.delivery.linkedRemisionId).toBe(remRes.remision.remisionId);
    expect(remRes.delivery.linkedRemisionNumber).toBe(remRes.remision.remisionNumber);
  });

  it('2. Factura Mixta IVA 10% / 5% / Exenta -> Timbrado FAC, split contable 2.1.05.001 / 2.1.05.002 y RG 90 / Form. 120 delta = 0', async () => {
    const { ctx } = await createIsolatedPySalesCompany('MIX-IVA');
    const cliRuc = makeValidPyRuc(55210);

    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-MIX-01',
      bpType: 'CUSTOMER',
      bpName: 'Supermercados del Sur S.A.',
      taxId: cliRuc,
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-MIX-01',
      postingDate: '2026-11-05',
      currencyCode: 'PYG',
      pySaleCondition: 'CONTADO',
      lines: [
        { itemCode: 'PROD-10', quantity: '2', unitPrice: '100000', taxCode: 'IVA10' },
        { itemCode: 'PROD-05', quantity: '1', unitPrice: '200000', taxCode: 'IVA5' },
        { itemCode: 'PROD-EX', quantity: '1', unitPrice: '50000', taxCode: 'EXENTO' },
      ],
    });

    expect(inv.pyDocTypeCode).toBe('FAC');
    expect(inv.timbradoNumber).toBe('17005501');
    expect(validateParaguayVoucherNumber(inv.pyVoucherNumber ?? '').valid).toBe(true);
    expect(Number(inv.subtotalDoc)).toBe(450_000);
    expect(Number(inv.taxTotalDoc)).toBe(30_000);
    expect(Number(inv.docTotalDoc)).toBe(480_000);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const jeVat = await client.query(
        `SELECT c.account_code, SUM(jel.credit_lc - jel.debit_lc)::NUMERIC(19,0) AS net_credit
         FROM fin_journal_entry_lines jel
         JOIN fin_chart_of_accounts c ON c.account_id = jel.account_id
         WHERE jel.company_id = $1 AND jel.trans_id = $2 AND c.account_code IN ('2.1.05.001', '2.1.05.002')
         GROUP BY c.account_code`,
        [ctx.companyId, inv.journalEntryId]
      );
      const vatMap = new Map(jeVat.rows.map((r) => [String(r.account_code), Number(r.net_credit)]));
      expect(vatMap.get('2.1.05.001')).toBe(20_000);
      expect(vatMap.get('2.1.05.002')).toBe(10_000);

      const rg90 = await client.query(
        `SELECT voucher_type_code, gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc
         FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND book_type = 'VENTAS' AND source_doc_entry = $2`,
        [ctx.companyId, inv.docEntry]
      );
      expect(rg90.rows).toHaveLength(1);
      expect(rg90.rows[0].voucher_type_code).toBe('109');
      expect(Number(rg90.rows[0].gravado_10_lc)).toBe(200_000);
      expect(Number(rg90.rows[0].iva_10_lc)).toBe(20_000);
      expect(Number(rg90.rows[0].gravado_5_lc)).toBe(200_000);
      expect(Number(rg90.rows[0].iva_5_lc)).toBe(10_000);
      expect(Number(rg90.rows[0].exento_lc)).toBe(50_000);
      expect(Number(rg90.rows[0].total_lc)).toBe(480_000);
    });

    const f120 = await taxPy.computeForm120Iva(ctx, {
      year: 2026,
      month: 11,
      persist: false,
      postLiquidationJe: false,
    });
    expect(Number(f120.taxBase10Lc)).toBe(200_000);
    expect(Number(f120.ivaDebit10Lc)).toBe(20_000);
    expect(Number(f120.taxBase5Lc)).toBe(200_000);
    expect(Number(f120.ivaDebit5Lc)).toBe(10_000);
    expect(Number(f120.exemptSalesLc)).toBe(50_000);
    expect(Number(f120.reconciliationDeltaLc)).toBe(0);
  });

  it('3. Nota de Crédito (NCE RG 90 110) + Nota de Débito (NDE RG 90 111) reconcilian Form. 120 a delta 0', async () => {
    const { ctx } = await createIsolatedPySalesCompany('NCE-NDE');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-ADJ-01',
      bpType: 'CUSTOMER',
      bpName: 'Importadora Guaraní S.A.',
      taxId: makeValidPyRuc(66320),
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-ADJ-01',
      postingDate: '2026-11-06',
      currencyCode: 'PYG',
      pySaleCondition: 'CREDITO',
      dueDate: '2026-12-06',
      lines: [{ itemCode: 'PROD-10', quantity: '10', unitPrice: '100000', taxCode: 'IVA10' }],
    });

    const nce = await salesSvc.createCreditMemo(ctx, {
      bpCode: 'CLI-ADJ-01',
      postingDate: '2026-11-07',
      currencyCode: 'PYG',
      creditReason: 'Bonificación comercial sobre volumen',
      lines: [
        {
          baseObjType: 13,
          baseDocEntry: inv.docEntry,
          baseLineNum: 1,
          quantity: '2',
          withoutQtyPosting: true,
        },
      ],
    });
    expect(nce.pyDocTypeCode).toBe('NCE');
    expect(nce.timbradoNumber).toBe('17005502');
    expect(Number(nce.docTotalDoc)).toBe(220_000);

    const nde = await salesSvc.createDebitMemo(ctx, {
      baseInvoiceDocEntry: inv.docEntry,
      postingDate: '2026-11-08',
      dueDate: '2026-11-18',
      currencyCode: 'PYG',
      reason: 'Intereses moratorios por prórroga de cuota',
      lines: [
        {
          description: 'Intereses moratorios pactados',
          quantity: '1',
          unitPrice: '100000',
          taxCode: 'IVA10',
        },
      ],
    });
    expect(nde.pyDocTypeCode).toBe('NDE');
    expect(nde.timbradoNumber).toBe('17005503');
    expect(nde.debitMemoReason).toContain('Intereses moratorios');

    const debitMemos = await salesSvc.listDebitMemos(ctx);
    expect(debitMemos.some((d) => d.docEntry === nde.docEntry)).toBe(true);

    const f120 = await taxPy.computeForm120Iva(ctx, {
      year: 2026,
      month: 11,
      persist: false,
      postLiquidationJe: false,
    });
    // IVA neto = 100.000 (FAC) - 20.000 (NCE) + 10.000 (NDE) = 90.000
    expect(Number(f120.ivaDebit10Lc)).toBe(90_000);
    expect(f120.rg90Counts.ventas).toBe(3);
    expect(Number(f120.reconciliationDeltaLc)).toBe(0);
  });

  it('4. Cobranza factura crédito con Retención IVA Sufrida 30% -> Recibo Oficial REC + cierre cuota + Form. 120', async () => {
    const { ctx } = await createIsolatedPySalesCompany('REC-WHT');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-AGENTE-01',
      bpType: 'CUSTOMER',
      bpName: 'Corporación Exportadora PY S.A.',
      taxId: makeValidPyRuc(77410),
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpCode: 'CLI-AGENTE-01',
      postingDate: '2026-11-07',
      dueDate: '2026-12-07',
      currencyCode: 'PYG',
      pySaleCondition: 'CREDITO',
      lines: [{ itemCode: 'PROD-10', quantity: '10', unitPrice: '100000', taxCode: 'IVA10' }],
    });
    expect(inv.pySaleCondition).toBe('CREDITO');
    expect(Number(inv.openAmountLc)).toBe(1_100_000);

    const col = await salesSvc.collectInvoicePayment(ctx, {
      invoiceDocEntry: inv.docEntry,
      receiptDate: '2026-11-09',
      transferAmountLc: '1070000',
      transferAccountCode: '1.1.01.002',
      whtSuffered: {
        certificateNumber: '001-002-0000888',
        taxType: 'IVA',
        whtCode: 'RET-IVA-30',
        ratePct: 30,
        retainedAmountLc: '30000',
      },
      remarks: 'Cancelación factura crédito con retención Tesakã',
    });

    expect(col.receipt.receiptNumber).toMatch(/^REC-\d{3}-\d{7}$/);
    expect(Number(col.receipt.whtIvaAmountLc)).toBe(30_000);
    expect(Number(col.receipt.totalCollectedLc)).toBe(1_100_000);
    expect(col.invoice.docStatus).toBe('CLOSED');
    expect(Number(col.invoice.openAmountLc)).toBe(0);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const inst = await client.query(
        `SELECT status, paid_lc FROM sls_document_installments
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, inv.docEntry]
      );
      expect(inst.rows[0].status).toBe('CLOSED');
      expect(Number(inst.rows[0].paid_lc)).toBe(1_100_000);

      const wht = await client.query(
        `SELECT direction, tax_type, retained_amount_lc, status
         FROM fin_py_wht_certificates
         WHERE company_id = $1 AND certificate_number = '001-002-0000888'`,
        [ctx.companyId]
      );
      expect(wht.rows).toHaveLength(1);
      expect(wht.rows[0].direction).toBe('SUFRIDA');
      expect(wht.rows[0].tax_type).toBe('IVA');
      expect(Number(wht.rows[0].retained_amount_lc)).toBe(30_000);
    });

    const f120 = await taxPy.computeForm120Iva(ctx, {
      year: 2026,
      month: 11,
      persist: false,
      postLiquidationJe: false,
    });
    expect(Number(f120.ivaDebit10Lc)).toBe(100_000);
    expect(Number(f120.whtSufferedIvaLc)).toBe(30_000);
    expect(Number(f120.taxPayableLc)).toBe(70_000);
  });

  it('5. Terminal POS Mostrador: Apertura Caja -> Factura + Pago Multimedio (Efectivo + Vuelto + SIPAP) -> Cierre Z con JE', async () => {
    const { ctx } = await createIsolatedPySalesCompany('POS-Z');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-POS-01',
      bpType: 'CUSTOMER',
      bpName: 'Consumidor Mostrador Asunción',
      taxId: makeValidPyRuc(88530),
    });

    const session = await salesSvc.openPosSession(ctx, {
      registerCode: 'CAJA-PY-01',
      cashierName: 'Lucía Vera',
      openingFloatLc: '500000',
    });
    expect(session.status).toBe('OPEN');

    const checkout = await salesSvc.createInvoiceWithPayment(ctx, {
      invoice: {
        bpCode: 'CLI-POS-01',
        postingDate: '2026-11-10',
        currencyCode: 'PYG',
        pySaleCondition: 'CONTADO',
        lines: [{ itemCode: 'PROD-10', quantity: '1', unitPrice: '100000', taxCode: 'IVA10' }],
      },
      payment: {
        cashAccountCode: '1.1.01.001',
        tenderedCashDoc: '100000',
        transferAccountCode: '1.1.01.002',
        transferSumDoc: '50000',
        posSessionId: session.sessionId,
      },
    });

    expect(checkout.invoice.docStatus).toBe('CLOSED');
    expect(Number(checkout.invoice.openAmountLc)).toBe(0);
    expect(Number(checkout.changeGivenLc ?? 0)).toBe(40_000);

    const receipts = await salesSvc.listOfficialReceipts(ctx);
    expect(receipts.some((r) => r.invoiceDocEntry === checkout.invoice.docEntry && Number(r.changeGivenLc) === 40_000)).toBe(true);

    // Esperado en caja: apertura 500.000 + efectivo neto cobrado 60.000 = 560.000. Contamos 565.000 (sobrante +5.000)
    const closed = await salesSvc.closePosSession(ctx, session.sessionId, {
      countedCashLc: '565000',
      closingDate: '2026-11-10',
      remarks: 'Arqueo Cierre Z turno mañana',
    });

    expect(closed.status).toBe('CLOSED');
    expect(Number(closed.expectedCashLc)).toBe(60_000);
    expect(Number(closed.expectedTransferLc)).toBe(50_000);
    expect(Number(closed.cashVarianceLc)).toBe(5_000);
    expect(closed.zClosureJeId).toBeGreaterThan(0);

    await withMod02CompanyTx(mod02Pool, ctx, async (client) => {
      const je = await client.query(
        `SELECT c.account_code, jel.debit_lc, jel.credit_lc
         FROM fin_journal_entry_lines jel
         JOIN fin_chart_of_accounts c ON c.account_id = jel.account_id
         WHERE jel.company_id = $1 AND jel.trans_id = $2`,
        [ctx.companyId, closed.zClosureJeId]
      );
      expect(je.rows.some((r) => r.account_code === '4.2.01.001' && Number(r.credit_lc) === 5_000)).toBe(true);
    });
  });

  it('6. Postventa Servicio Técnico (Mod 13) -> billServiceCallToSalesInvoice con cobertura contractual -> Factura Mod 05 + enlace', async () => {
    const { ctx } = await createIsolatedPySalesCompany('SVC-BILL');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'CLI-SVC-01',
      bpType: 'CUSTOMER',
      bpName: 'Clínica Integral Asunción S.A.',
      taxId: makeValidPyRuc(99640),
    });

    const contract = await svcSvc.createOrUpdateContract(ctx, {
      contractType: 'CUSTOMER',
      bpCode: 'CLI-SVC-01',
      description: 'Contrato Mantenimiento Premium 50% Repuestos / 20% Mano de Obra',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      includeParts: true,
      partsDiscountPct: 50,
      includeLabor: true,
      laborDiscountPct: 20,
      includeTravel: false,
    });
    const contractId = Number(contract.contract_id);
    await svcSvc.transitionContractStatus(ctx, contractId, 'approve');

    const callRes = await svcSvc.createOrUpdateCall(ctx, {
      callCategory: 'SALES',
      subject: 'Mantenimiento preventivo y recambio de módulos',
      bpCode: 'CLI-SVC-01',
      contractId,
      priority: 'HIGH',
    });
    const callId = Number(callRes.call.call_id);

    const billed = await svcSvc.billServiceCallToSalesInvoice(ctx, callId, {
      postingDate: '2026-11-12',
      pySaleCondition: 'CONTADO',
      lines: [
        { itemCode: 'PROD-10', quantity: '2', unitPriceLc: '100000', taxCode: 'IVA10', expenseCategory: 'PARTS' },
        { description: 'Diagnóstico especializado en sitio', quantity: '1', unitPriceLc: '100000', taxCode: 'IVA10', expenseCategory: 'LABOR' },
      ],
    });

    expect(Number(billed.totalGrossLc)).toBe(300_000);
    expect(Number(billed.totalCoveredLc)).toBe(120_000);
    expect(Number(billed.totalNetBillableLc)).toBe(180_000);
    expect(billed.invoice.pyDocTypeCode).toBe('FAC');
    expect(Number(billed.invoice.subtotalDoc)).toBe(180_000);
    expect(Number(billed.invoice.taxTotalDoc)).toBe(18_000);
    expect(Number(billed.invoice.docTotalDoc)).toBe(198_000);
    expect(billed.expenses).toHaveLength(2);
    expect(Number(billed.expenses[0].doc_obj_type)).toBe(13);
    expect(Number(billed.expenses[0].doc_entry)).toBe(billed.invoice.docEntry);
  });
});
