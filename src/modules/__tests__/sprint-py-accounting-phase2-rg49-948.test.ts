import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  calculateIreAdvances2026,
  computeIreResimpleTax2026,
  computeIreSimpleTax2026,
} from '@/lib/paraguay-catalog-2026';
import { Mod02FixedAssetsPgService } from '@/modules/finance/mod02-fixed-assets.service';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02PyTaxPgService } from '@/modules/finance/mod02-py-tax.service';

const MOD02_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test';

let pool: Pool;
let finance: Mod02FinancePgService;
let fa: Mod02FixedAssetsPgService;
let taxPy: Mod02PyTaxPgService;

const tag = Date.now().toString(36).toUpperCase();

beforeAll(() => {
  pool = new Pool({ connectionString: MOD02_URL, max: 3 });
  finance = new Mod02FinancePgService(pool);
  fa = new Mod02FixedAssetsPgService(finance, pool);
  taxPy = new Mod02PyTaxPgService(pool);
});

afterAll(async () => {
  await pool.end();
});

async function createCompany(suffix: string): Promise<Mod02Context> {
  const created = await finance.createFinanceCompany({
    companyCode: `PH2-${suffix}-${tag}`,
    legalName: `Empresa Fase 2 ${suffix} S.A.`,
    taxId: '80045120-1',
    pyLegalEntityType: 'SA',
    pyTaxRegime: 'IRE_GENERAL',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: created.companyId,
    userId: created.adminUserId,
    branchId: created.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-01-01', '7550');

  await withMod02CompanyTx(pool, ctx, async (client) => {
    for (const [m, lastD] of [
      [1, 31],
      [2, 28],
      [3, 31],
      [4, 30],
      [5, 31],
      [6, 30],
      [7, 31],
      [8, 31],
      [9, 30],
      [10, 31],
      [11, 30],
      [12, 31],
    ] as const) {
      const mm = String(m).padStart(2, '0');
      await client.query(
        `INSERT INTO adm_posting_periods (
           company_id, period_code, fiscal_year, posting_date_from, posting_date_to, period_status
         ) VALUES ($1, $2, 2025, $3::DATE, $4::DATE, 'UNLOCKED')
         ON CONFLICT (company_id, period_code) DO NOTHING`,
        [ctx.companyId, `2025-${mm}`, `2025-${mm}-01`, `2025-${mm}-${lastD}`]
      );
    }
  });
  return ctx;
}

describe('Fase 2 — Contabilidad Normativa Paraguay (RG 49/2014, Obligación 948, IRE Art. 17, RG 77)', () => {
  it('1. Plan de Cuentas RG 49/2014 de 5 niveles + DNIT 948 + deducibilidad IRE', async () => {
    const ctx = await createCompany('COA');
    const applied = await finance.applyParaguayRg49CoaTemplate(ctx);
    expect(applied.accountsCount).toBeGreaterThanOrEqual(70);

    const coa = await finance.listChartOfAccountsTree(ctx);
    const byCode = new Map(coa.map((a) => [a.accountCode, a]));

    expect(byCode.get('1.0.00.000')?.levelNum).toBe(1);
    expect(byCode.get('1.1.00.000')?.levelNum).toBe(2);
    expect(byCode.get('1.1.00.000')?.isCurrentSection).toBe(true);
    expect(byCode.get('1.2.00.000')?.levelNum).toBe(2);
    expect(byCode.get('1.2.00.000')?.isCurrentSection).toBe(false);
    expect(byCode.get('1.1.01.000')?.levelNum).toBe(3);
    expect(byCode.get('1.1.01.100')?.levelNum).toBe(4);
    expect(byCode.get('1.1.01.001')?.levelNum).toBe(5);
    expect(byCode.get('1.1.01.001')?.rg49RubroCode).toBe('RG49-1.1.01');
    expect(byCode.get('1.1.01.001')?.dnit948Code).toBe('948-1101');

    // Cuentas no deducibles IRE y nuevas cuentas PY Fase 2
    expect(byCode.get('6.1.09.001')?.isIreDeductible).toBe(false);
    expect(byCode.get('6.1.09.002')?.isIreDeductible).toBe(false);
    expect(byCode.get('6.1.09.003')?.isIreDeductible).toBe(false);
    expect(byCode.get('1.1.06.001')?.isIreDeductible).toBe(false);
    expect(byCode.get('1.1.05.009')?.dnit948Code).toBe('948-1105');
    expect(byCode.get('2.2.01.001')?.isCurrentSection).toBe(false);
    expect(byCode.get('3.1.01.002')?.isCurrentSection).toBe(false);
    expect(byCode.get('3.2.02.001')?.isCurrentSection).toBe(false);
  });

  it('2. Balance multi-ejercicio acotado + Cierre con Reserva Legal 5% (tope 20% Capital Art. 91 Ley 1034/83)', async () => {
    const ctx = await createCompany('CLOSE');

    // Capital Social 100.000.000 Gs. (tope reserva 20% = 20.000.000 Gs.)
    await finance.postJournalEntry(ctx, {
      postingDate: '2025-01-10',
      memo: 'Integración Capital Social',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '100000000' },
        { accountCode: '3.1.01.001', creditLC: '100000000' },
      ],
    });

    // Venta no cerrada de 2025: 10.000.000 Gs. utilidad
    await finance.postJournalEntry(ctx, {
      postingDate: '2025-11-20',
      memo: 'Ingreso 2025',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '10000000' },
        { accountCode: '4.1.01.001', creditLC: '10000000' },
      ],
    });

    // Venta 2026: 20.000.000 Gs. utilidad + Deuda LP 5.000.000 Gs.
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-06-15',
      memo: 'Ingreso 2026',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '20000000' },
        { accountCode: '4.1.01.001', creditLC: '20000000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-06-20',
      memo: 'Préstamo bancario largo plazo',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '5000000' },
        { accountCode: '2.2.01.001', creditLC: '5000000' },
      ],
    });

    // Balance 2026 acotado sin cerrar 2025: priorUnclosedNetIncomeLc = 10M, currentPeriodNetIncomeLc = 20M
    const bs = await finance.generateFinancialReport(ctx, {
      reportType: 'BALANCE_SHEET',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    expect(bs.summary.equationBalanced).toBe('true');
    expect(Number(bs.summary.priorUnclosedNetIncomeLc)).toBe(10_000_000);
    expect(Number(bs.summary.currentPeriodNetIncomeLc)).toBe(20_000_000);
    expect(Number(bs.summary.currentAssetsTotalLc)).toBe(135_000_000);
    expect(Number(bs.summary.nonCurrentLiabilitiesTotalLc)).toBe(5_000_000);

    // Cerrar 2025 sin reserva para limpiar resultados 2025, luego cerrar 2026 CON Reserva Legal 5% (5% de 20M = 1M)
    await finance.executePeriodEndClosing(ctx, {
      periodFrom: '2025-01-01',
      periodTo: '2025-12-31',
      postingDate: '2025-12-31',
    });
    const close2026 = await finance.executePeriodEndClosing(ctx, {
      periodFrom: '2026-01-01',
      periodTo: '2026-12-31',
      postingDate: '2026-12-31',
      applyLegalReserve5Pct: true,
    });
    expect(Number(close2026.netIncomeLc)).toBe(20_000_000);
    expect(Number(close2026.legalReserveAllocatedLc)).toBe(1_000_000);
    expect(Number(close2026.retainedEarningsAllocatedLc)).toBe(19_000_000);

    const coaAfter = await finance.listChartOfAccountsTree(ctx);
    const resLegal = coaAfter.find((a) => a.accountCode === '3.1.02.001');
    expect(Number(resLegal?.balanceLc ?? 0)).toBe(-1_000_000);
  });

  it('3. Genera EEPN (EQUITY_CHANGES), LIBRO_INVENTARIO, OBLIGACION_948 y FISCAL_RECONCILIATION cuadrados', async () => {
    const ctx = await createCompany('REP948');

    await finance.postJournalEntry(ctx, {
      postingDate: '2026-01-05',
      memo: 'Capital inicial',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '50000000' },
        { accountCode: '3.1.01.001', creditLC: '50000000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-09-10',
      memo: 'Venta gravada 10% + RG 90',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '11000000' },
        { accountCode: '4.1.01.001', creditLC: '10000000' },
        { accountCode: '2.1.05.001', creditLC: '1000000' },
      ],
    });
    await taxPy.registerRg90Entry(ctx, {
      bookType: 'VENTAS',
      idTypeCode: '11',
      counterpartyTaxId: '80012345-0',
      counterpartyName: 'Cliente S.A.',
      issueDate: '2026-09-10',
      timbradoNumber: '16842519',
      voucherNumber: '001-001-0000050',
      gravado10Lc: '10000000',
      iva10Lc: '1000000',
      totalLc: '11000000',
    });

    const eepn = await finance.generateFinancialReport(ctx, {
      reportType: 'EQUITY_CHANGES',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    expect(eepn.summary.reconciled).toBe('true');
    expect(Number(eepn.summary.closingEquityLc)).toBe(60_000_000);

    const invLibro = await finance.generateFinancialReport(ctx, {
      reportType: 'LIBRO_INVENTARIO',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    expect(invLibro.summary.isBalanced).toBe('true');
    expect(invLibro.summary.legalReference).toContain('1.034/1983');

    const ob948 = await finance.generateFinancialReport(ctx, {
      reportType: 'OBLIGACION_948',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    expect(ob948.summary.balanceBalanced).toBe('true');
    expect(ob948.summary.eepnReconciled).toBe('true');
    expect(ob948.summary.cashFlowReconciled).toBe('true');
    expect(ob948.summary.checksumSha256).toHaveLength(64);
    expect(ob948.rows.length).toBeGreaterThan(0);

    const recon = await finance.generateFinancialReport(ctx, {
      reportType: 'FISCAL_RECONCILIATION',
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });
    expect(Number(recon.summary.deltaRg90VsGlIvaDebitLc)).toBe(0);
    expect(Number(recon.summary.deltaRg90VsGlIvaCreditLc)).toBe(0);
    expect(recon.summary.reconciliationStatus).toBe('MATCHED');
  });

  it('4. IRE Art. 17: detecta no deducibles en GL, compensa pérdidas fiscales con tope 20% idempotente y contabiliza provisión', async () => {
    const ctx = await createCompany('IRE17');

    // Registrar pérdida fiscal 2025 de 10.000.000 Gs. (vence en 2030) + pérdida vencida de 2020 (vence en 2025)
    await taxPy.registerTaxLossCarryforward(ctx, {
      originFiscalYear: 2020,
      originalLossLc: '5000000',
    });
    await taxPy.registerTaxLossCarryforward(ctx, {
      originFiscalYear: 2025,
      originalLossLc: '10000000',
    });

    // Ingresos 2026 = 25.000.000; Gasto deducible = 10.000.000; Gasto no deducible GL (6.1.09.001) = 5.000.000
    // Resultado contable = 10.000.000; + 5.000.000 no deducible GL = 15.000.000 renta neta previa
    // Tope 20% pérdida fiscal Art. 17 = 3.000.000 -> Base imponible = 12.000.000 -> IRE 10% = 1.200.000
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-08-10',
      memo: 'Ingresos 2026',
      lines: [
        { accountCode: '1.1.01.001', debitLC: '25000000' },
        { accountCode: '4.1.01.001', creditLC: '25000000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-08-12',
      memo: 'Gastos operativos deducibles',
      lines: [
        { accountCode: '6.1.01.001', debitLC: '10000000' },
        { accountCode: '1.1.01.001', creditLC: '10000000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-08-15',
      memo: 'Multa DNIT no deducible',
      lines: [
        { accountCode: '6.1.09.001', debitLC: '5000000' },
        { accountCode: '1.1.01.001', creditLC: '5000000' },
      ],
    });

    const ire1 = await taxPy.computeIreAnnual(ctx, {
      fiscalYear: 2026,
      persist: true,
      postProvisionJe: true,
    });
    expect(Number(ire1.accountingNetIncomeLc)).toBe(10_000_000);
    expect(Number(ire1.autoNonDeductibleGlLc)).toBe(5_000_000);
    expect(Number(ire1.availableLossCarryforwardLc)).toBe(10_000_000); // la de 2020 expiró en 2025
    expect(Number(ire1.lossCarryforwardAppliedLc)).toBe(3_000_000); // tope 20% de 15M
    expect(Number(ire1.taxableBaseLc)).toBe(12_000_000);
    expect(Number(ire1.determinedTaxLc)).toBe(1_200_000);
    expect(ire1.journalEntryId).toBeGreaterThan(0);

    // Recalcular en el mismo año debe ser 100% idempotente (no vuelve a consumir 3M extra ni duplica asiento)
    const ire2 = await taxPy.computeIreAnnual(ctx, {
      fiscalYear: 2026,
      persist: true,
      postProvisionJe: true,
    });
    expect(Number(ire2.lossCarryforwardAppliedLc)).toBe(3_000_000);
    expect(Number(ire2.determinedTaxLc)).toBe(1_200_000);
    expect(ire2.journalEntryId).toBe(ire1.journalEntryId);

    const loss2025 = ire2.lossCarryforwards.find((l) => l.originFiscalYear === 2025);
    expect(Number(loss2025?.usedAmountLc)).toBe(3_000_000);
    expect(Number(loss2025?.remainingLossLc)).toBe(7_000_000);

    // Helpers IRE Simple / Resimple / Anticipos en ErpDecimal
    expect(computeIreSimpleTax2026(100_000_000, 80_000_000).ireTaxPyg).toBe(2_000_000);
    expect(computeIreResimpleTax2026(35_000_000).annualFeePyg).toBe(480_000);
    expect(calculateIreAdvances2026(12_000_000, '80045120-1', 2027).totalAdvancesPyg).toBe(12_000_000);
  });

  it('5. Cuadro RG 77/2020 con coeficiente IPC, prorrata mes siguiente y aislamiento RLS multi-tenant', async () => {
    const ctxA = await createCompany('RG77A');
    const ctxB = await createCompany('RG77B');

    await fa.seedParaguayFixedAssetClasses(ctxA);
    await fa.createFixedAsset(ctxA, {
      assetCode: `VEH-${tag}`,
      description: 'Furgón Reparto Asunción',
      assetClassCode: 'RODADOS',
    });
    await fa.capitalizeFixedAsset(ctxA, {
      assetCode: `VEH-${tag}`,
      postingDate: '2026-06-15', // Mes 6 -> inicia en Julio => 6 meses fiscales en 2026
      assetValueDate: '2026-06-15',
      apcAmountLc: '100000000',
    });

    await fa.upsertRg77RevalCoefficient(ctxA, {
      fiscalYear: 2026,
      ipcCoefficient: '1.050000',
      applyRevaluation: true,
    });

    const schedA = await fa.getRg77DepreciationSchedule(ctxA, 2026);
    expect(schedA.applyRevaluation).toBe(true);
    expect(schedA.revalCoefficient).toBe('1.050000');
    const row = schedA.rows.find((r) => r.assetCode === `VEH-${tag}`);
    expect(row).toBeDefined();
    expect(Number(row?.apcLc)).toBe(100_000_000);
    expect(Number(row?.revaluedApcLc)).toBe(105_000_000);
    expect(row?.fiscalMonthsInYear).toBe(6);
    // Base revaluada 105M - 20% VR (21M) = 84M; 84M * 6 / 60 meses = 8.400.000 Gs.
    expect(Number(row?.fiscalOrdinaryDepFyLc)).toBe(8_400_000);

    // Tenant B no ve activos, pérdidas fiscales ni coeficiente RG 77 de Tenant A
    const schedB = await fa.getRg77DepreciationSchedule(ctxB, 2026);
    expect(schedB.applyRevaluation).toBe(false);
    expect(schedB.rows).toHaveLength(0);
    const lossesB = await taxPy.listTaxLossCarryforwards(ctxB);
    expect(lossesB).toHaveLength(0);
  });
});
