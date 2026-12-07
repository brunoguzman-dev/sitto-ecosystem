import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod07BpPgService } from '../mod07-postgres.service';
import { Mod07ApiError } from '../mod07-shared';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';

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

async function createBpTestCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G07-${label}-${runTag}`,
    legalName: `BP Gate 06 ${label} S.A.`,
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
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
         revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
       ) VALUES ($1, 'ART-1001', 'Motor Trifásico 15HP', 'UN', 55, 55, '4.1.01.001', 'EXENTO', 500, 30, 0)
       ON CONFLICT (company_id, item_code) DO UPDATE SET qty_on_hand = 500`,
      [ctx.companyId]
    );
  });

  return { ...c, ctx };
}

describe('Módulo 07 — Socios de Negocios PostgreSQL 17 (Gate 06)', () => {
  it('1. Valida inmutabilidad post-transacción y transición LEAD -> CUSTOMER', async () => {
    const { ctx } = await createBpTestCompany('LEAD');
    const lead = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'L-200',
      bpType: 'LEAD',
      bpName: 'Prospecto L-200 S.A.',
      currencyCode: 'ALL',
    });

    await salesSvc.createQuotation(ctx, {
      bpCode: 'L-200',
      postingDate: '2026-10-10',
      currencyCode: 'USD',
      lines: [{ itemCode: 'ART-1001', quantity: '2', unitPrice: '55' }],
    });

    const converted = await bpSvc.convertLeadToCustomer(ctx, lead.bpId, {
      taxId: '80055220-2',
      controlAccountCode: '1.1.02.001',
    });
    expect(converted.bpType).toBe('CUSTOMER');

    await salesSvc.createInvoice(ctx, {
      bpCode: 'L-200',
      postingDate: '2026-10-12',
      currencyCode: 'USD',
      lines: [{ itemCode: 'ART-1001', quantity: '2', unitPrice: '55', taxCode: 'EXENTO' }],
    });

    await expect(
      bpSvc.updateBusinessPartner(ctx, lead.bpId, { bpCode: 'L-200-RENAMED' })
    ).rejects.toMatchObject({ statusCode: 409, code: 'BP_IMMUTABLE_CODE' });

    await expect(
      bpSvc.updateBusinessPartner(ctx, lead.bpId, { bpType: 'LEAD' })
    ).rejects.toMatchObject({ statusCode: 409, code: 'BP_IMMUTABLE_TYPE' });

    await expect(
      bpSvc.updateBusinessPartner(ctx, lead.bpId, { currencyCode: 'USD' })
    ).rejects.toMatchObject({ statusCode: 409, code: 'BP_IMMUTABLE_CURRENCY' });
  });

  it('2. Evalúa consolidación de pagos y límite de crédito Padre/Hijo', async () => {
    const { ctx } = await createBpTestCompany('CONS');
    const parent = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-MATRIZ',
      bpType: 'CUSTOMER',
      bpName: 'Grupo Matriz S.A.',
      creditLimitLc: '10000',
      taxId: '80010000-0',
    });
    const suc1 = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-SUC1',
      bpType: 'CUSTOMER',
      bpName: 'Sucursal Uno',
      consolidatingBpId: parent.bpId,
      consolidationType: 'PAYMENT',
      taxId: '80010001-8',
    });
    const suc2 = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-SUC2',
      bpType: 'CUSTOMER',
      bpName: 'Sucursal Dos',
      consolidatingBpId: parent.bpId,
      consolidationType: 'PAYMENT',
      taxId: '80010002-6',
    });

    await salesSvc.createInvoice(ctx, {
      bpId: suc1.bpId,
      postingDate: '2026-10-15',
      currencyCode: 'USD',
      lines: [{ description: 'Lote 1', quantity: '1', unitPrice: '6000', taxCode: 'EXENTO' }],
      docType: 'SERVICE',
    });

    await expect(
      salesSvc.createInvoice(ctx, {
        bpId: suc2.bpId,
        postingDate: '2026-10-16',
        currencyCode: 'USD',
        lines: [{ description: 'Lote 2', quantity: '1', unitPrice: '5000', taxCode: 'EXENTO' }],
        docType: 'SERVICE',
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'BP_CREDIT_LIMIT_EXCEEDED' });

    const summary = await bpSvc.getBalanceSummary(ctx, suc2.bpId, '5000');
    expect(Number(summary.consolidatedExposureLc)).toBe(11000);
    expect(summary.isCreditLimitExceeded).toBe(true);
  });

  it('3. Resuelve automáticamente Catálogo de Artículos por SN (bpCatalogNo) en Pedidos', async () => {
    const { ctx } = await createBpTestCompany('CAT');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-500',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Catálogo S.A.',
      taxId: '80050000-8',
    });
    await bpSvc.upsertCatalogNumber(ctx, {
      bpCode: 'C-500',
      itemCode: 'ART-1001',
      bpCatalogNo: 'SKU-CLI-999',
      bpItemDescription: 'Código Externo Cliente 999',
    });

    const ord = await salesSvc.createOrder(ctx, {
      bpCode: 'C-500',
      postingDate: '2026-10-20',
      currencyCode: 'USD',
      lines: [{ bpCatalogNo: 'SKU-CLI-999', quantity: '3' }],
    });
    expect(ord.lines[0].itemCode).toBe('ART-1001');
    expect(ord.lines[0].bpCatalogNo).toBe('SKU-CLI-999');
  });

  it('4. Aplica Acuerdo Global Específico sin doble conteo y bloquea exceso', async () => {
    const { ctx } = await createBpTestCompany('BA');
    await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-BA01',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Contrato S.A.',
      taxId: '80070001-5',
    });

    const agr = await bpSvc.createBlanketAgreement(ctx, {
      agreementScope: 'SALES',
      agreementType: 'SPECIFIC',
      agreementMethod: 'ITEM',
      bpCode: 'C-BA01',
      currencyCode: 'USD',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      status: 'APPROVED',
      lines: [{ itemCode: 'ART-1001', plannedQty: '100', unitPriceDoc: '40.00' }],
    });

    const ord = await salesSvc.createOrder(ctx, {
      bpCode: 'C-BA01',
      postingDate: '2026-10-20',
      currencyCode: 'USD',
      blanketAgreementId: agr.agreementId,
      lines: [{ itemCode: 'ART-1001', quantity: '60', taxCode: 'EXENTO' }],
    });
    expect(Number(ord.lines[0].unitPrice)).toBe(40);

    let ful = await bpSvc.getBlanketAgreementFulfillment(ctx, agr.agreementId);
    expect(Number(ful.agreement.lines[0].openQty)).toBe(40);

    const deliv = await salesSvc.createDelivery(ctx, {
      bpCode: 'C-BA01',
      postingDate: '2026-10-21',
      currencyCode: 'USD',
      blanketAgreementId: agr.agreementId,
      lines: [{ baseObjType: 17, baseDocEntry: ord.docEntry, baseLineNum: 1, quantity: '60' }],
    });
    ful = await bpSvc.getBlanketAgreementFulfillment(ctx, agr.agreementId);
    expect(Number(ful.agreement.lines[0].openQty)).toBe(40); // Sin doble conteo

    await salesSvc.createReturn(ctx, {
      bpCode: 'C-BA01',
      postingDate: '2026-10-22',
      currencyCode: 'USD',
      blanketAgreementId: agr.agreementId,
      lines: [{ baseObjType: 15, baseDocEntry: deliv.docEntry, baseLineNum: 1, quantity: '10' }],
    });
    ful = await bpSvc.getBlanketAgreementFulfillment(ctx, agr.agreementId);
    expect(Number(ful.agreement.lines[0].openQty)).toBe(50);

    await expect(
      salesSvc.createOrder(ctx, {
        bpCode: 'C-BA01',
        postingDate: '2026-10-23',
        currencyCode: 'USD',
        blanketAgreementId: agr.agreementId,
        lines: [{ itemCode: 'ART-1001', quantity: '55', taxCode: 'EXENTO' }],
      })
    ).rejects.toThrowError(Mod07ApiError);
  });

  it('5. Ejecuta Reconciliación Interna Multi-SN (Cliente vs. Proveedor) generando asiento puente 321', async () => {
    const { ctx } = await createBpTestCompany('RECON');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-100',
      bpType: 'CUSTOMER',
      bpName: 'Socio Dual Cliente',
      taxId: '80011111-7',
    });
    const vend = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'P-100',
      bpType: 'VENDOR',
      bpName: 'Socio Dual Proveedor',
      taxId: '80011111-7',
    });

    const arJe = await finance.postJournalEntry(ctx, {
      transType: 13,
      postingDate: '2026-10-10',
      memo: 'Factura Venta C-100 por 5,000',
      lines: [
        { accountCode: '1.1.02.001', bpId: cust.bpId, debitLC: '5000.00' },
        { accountCode: '4.1.01.001', creditLC: '5000.00' },
      ],
    });
    const apJe = await finance.postJournalEntry(ctx, {
      transType: 18,
      postingDate: '2026-10-12',
      memo: 'Factura Compra P-100 por 3,000',
      lines: [
        { accountCode: '5.1.01.001', debitLC: '3000.00' },
        { accountCode: '2.1.01.001', bpId: vend.bpId, creditLC: '3000.00' },
      ],
    });

    const reconRes = await bpSvc.executeInternalReconciliation(ctx, {
      reconDate: '2026-10-20',
      lines: [
        { transId: arJe.transId, lineId: 1, amountToReconcileLc: '3000.00' },
        { transId: apJe.transId, lineId: 2, amountToReconcileLc: '3000.00' },
      ],
    });
    expect(reconRes.transferTransId).not.toBeNull();

    const balC = await bpSvc.getBalanceSummary(ctx, cust.bpId);
    const balP = await bpSvc.getBalanceSummary(ctx, vend.bpId);
    expect(Number(balC.accountBalanceLc)).toBe(2000);
    expect(Number(balP.accountBalanceLc)).toBe(0);
  });

  it('6. Ejecuta Asistente de Reclamaciones (Dunning Wizard) calculando interés simple por cuota vencida', async () => {
    const { ctx } = await createBpTestCompany('DUN');
    const term = await bpSvc.upsertDunningTerm(ctx, {
      code: 'DUN-30',
      name: 'Mora 30 días 18%',
      daysInYear: 365,
      annualInterestPct: '18',
      autoPostType: 'INTEREST_AND_FEE',
      levels: [
        {
          levelNum: 1,
          letterName: 'Aviso 30 días',
          effectiveAfterDays: 30,
          minBalanceLc: '0',
          feeAmountLc: '25.00',
          calculateInterest: true,
        },
      ],
    });

    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-DUN-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Moroso S.A.',
      dunningTermId: term.dunningTermId,
      taxId: '80088123-0',
    });

    // Factura de 2,000 en 2 cuotas de 1,000: Cuota 1 vencida hace 40 días (2026-09-20 vs run 2026-10-30), Cuota 2 vence en el futuro (2026-11-15)
    await salesSvc.createInvoice(ctx, {
      bpId: cust.bpId,
      docType: 'SERVICE',
      postingDate: '2026-09-10',
      dueDate: '2026-09-20',
      currencyCode: 'USD',
      numInstallments: 2,
      installmentDueDates: ['2026-09-20', '2026-11-15'],
      lines: [{ description: 'Consultoría', quantity: '1', unitPrice: '2000', taxCode: 'EXENTO' }],
    });

    const rec = await bpSvc.recommendDunningRun(ctx, {
      runDate: '2026-10-30',
      bpId: cust.bpId,
      decimals: 2,
    });
    expect(rec.lines).toHaveLength(1);
    expect(rec.lines[0].installmentId).toBe(1);
    expect(rec.lines[0].overdueDays).toBe(40);
    expect(Number(rec.lines[0].interestAmountLc)).toBe(19.73);
    expect(Number(rec.lines[0].feeAmountLc)).toBe(25);

    const exec = await bpSvc.executeDunningRun(ctx, rec.runId);
    expect(exec.status).toBe('EXECUTED');
    expect(exec.lines[0].generatedInvEntry).not.toBeNull();
    expect(exec.lines[0].letterSentAt).not.toBeNull();
  });

  it('7. Reconstruye Antigüedad Retroactiva (Historical Aging) cuadrando al centavo con Mayor', async () => {
    const { ctx } = await createBpTestCompany('AGE');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-AGE-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Aging S.A.',
      taxId: '80099911-8',
    });

    const f1 = await finance.postJournalEntry(ctx, {
      transType: 13,
      postingDate: '2026-10-05',
      dueDate: '2026-10-15',
      memo: 'F1 Oct',
      lines: [
        { accountCode: '1.1.02.001', bpId: cust.bpId, debitLC: '1000.00' },
        { accountCode: '4.1.01.001', creditLC: '1000.00' },
      ],
    });
    const f2 = await finance.postJournalEntry(ctx, {
      transType: 13,
      postingDate: '2026-10-12',
      dueDate: '2026-10-20',
      memo: 'F2 Oct',
      lines: [
        { accountCode: '1.1.02.001', bpId: cust.bpId, debitLC: '2000.00' },
        { accountCode: '4.1.01.001', creditLC: '2000.00' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      transType: 13,
      postingDate: '2026-10-25',
      dueDate: '2026-11-25',
      memo: 'F3 Oct',
      lines: [
        { accountCode: '1.1.02.001', bpId: cust.bpId, debitLC: '3000.00' },
        { accountCode: '4.1.01.001', creditLC: '3000.00' },
      ],
    });

    // Pago de F1 + F2 en Noviembre 2026 (3,000 pagados) y reconciliación de Noviembre
    const pmt1 = await finance.postJournalEntry(ctx, {
      transType: 24,
      postingDate: '2026-11-10',
      memo: 'Cobro F1+F2 Nov',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '3000.00' },
        { accountCode: '1.1.02.001', bpId: cust.bpId, creditLC: '3000.00' },
      ],
    });
    await bpSvc.executeInternalReconciliation(ctx, {
      reconDate: '2026-11-10',
      lines: [
        { transId: f1.transId, lineId: 1, amountToReconcileLc: '1000.00' },
        { transId: f2.transId, lineId: 1, amountToReconcileLc: '2000.00' },
        { transId: pmt1.transId, lineId: 2, amountToReconcileLc: '3000.00' },
      ],
    });

    const octAging = await bpSvc.runHistoricalAgingReport(ctx, {
      bpType: 'CUSTOMER',
      agingDate: '2026-10-31',
    });
    expect(Number(octAging.agingTotalLc)).toBe(6000);
    expect(Number(octAging.controlAccountBalanceLc)).toBe(6000);
    expect(Number(octAging.varianceLc)).toBe(0);

    const novAging = await bpSvc.runHistoricalAgingReport(ctx, {
      bpType: 'CUSTOMER',
      agingDate: '2026-11-30',
    });
    expect(Number(novAging.agingTotalLc)).toBe(3000);
    expect(Number(novAging.controlAccountBalanceLc)).toBe(3000);
    expect(Number(novAging.varianceLc)).toBe(0);
  });

  it('8. Verifica invariante global de integridad contable entre Submayor SN, Líneas JE y Mayor', async () => {
    const { ctx } = await createBpTestCompany('INT');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-INT-1',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Integridad S.A.',
      taxId: '80033445-0',
    });

    await salesSvc.createInvoice(ctx, {
      bpId: cust.bpId,
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      lines: [{ itemCode: 'ART-1001', quantity: '4', unitPrice: '100', taxCode: 'EXENTO' }],
    });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const jeBal = await client.query(
        `SELECT COALESCE(SUM(total_debit_lc - total_credit_lc), 0)::erp_amount AS diff
         FROM fin_journal_entries WHERE company_id = $1`,
        [ctx.companyId]
      );
      expect(ErpDecimal.from(String(jeBal.rows[0].diff), 4).isZero()).toBe(true);

      const bpDiff = await client.query(
        `SELECT bp.balance_lc, COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::erp_amount AS jl_bal
         FROM bp_master bp
         LEFT JOIN fin_journal_entry_lines jel ON jel.company_id = bp.company_id AND jel.bp_id = bp.bp_id
         WHERE bp.company_id = $1 AND bp.bp_id = $2
         GROUP BY bp.balance_lc`,
        [ctx.companyId, cust.bpId]
      );
      expect(
        ErpDecimal.from(String(bpDiff.rows[0].balance_lc), 4)
          .sub(ErpDecimal.from(String(bpDiff.rows[0].jl_bal), 4))
          .isZero()
      ).toBe(true);
    });
  });
});
