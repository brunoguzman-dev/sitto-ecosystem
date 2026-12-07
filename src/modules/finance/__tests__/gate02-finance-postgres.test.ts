import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { type Mod02Context } from '../mod02-db';
import { Mod02FixedAssetsPgService } from '../mod02-fixed-assets.service';
import { Mod02FinancePgService } from '../mod02-postgres.service';
import { simulateFixedAssetSchedule } from '../mod02-shared';
import { POST as journalPost } from '@/app/api/v1/finance/journal-entries/route';
import { POST as voucherBatchPost } from '@/app/api/v1/finance/journal-vouchers/[batchId]/post/route';
import { POST as fxDiffPost } from '@/app/api/v1/finance/valuation/exchange-rate-differences/route';
import { POST as closingPost } from '@/app/api/v1/finance/period-end-closing/route';
import { POST as reconcileGlPost } from '@/app/api/v1/finance/reconciliations/gl/route';
import { POST as cancelReconPost } from '@/app/api/v1/finance/reconciliations/[reconNum]/cancel/route';
import { POST as reportsPost } from '@/app/api/v1/finance/reports/[type]/route';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let fa: Mod02FixedAssetsPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(() => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 8 });
  finance = new Mod02FinancePgService(pool);
  fa = new Mod02FixedAssetsPgService(finance, pool);
});

afterAll(async () => {
  await pool.end();
});

async function seedCompany(
  label: string,
  opts?: {
    decimalsAmounts?: number;
    enableBudget?: boolean;
    budgetDeviationAction?: 'BLOCK' | 'WARN' | 'IGNORE';
    isMultiBranchEnabled?: boolean;
  }
) {
  const c = await finance.createFinanceCompany({
    companyCode: `G02-${label}-${runTag}`,
    legalName: `Finanzas Gate 02 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: opts?.decimalsAmounts ?? 2,
    enableBudget: opts?.enableBudget ?? false,
    budgetDeviationAction: opts?.budgetDeviationAction ?? 'WARN',
    isMultiBranchEnabled: opts?.isMultiBranchEnabled ?? false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  return { ...c, ctx };
}

describe('Gate 02 — Módulo 02 Finanzas (PostgreSQL 17 + RLS + NIC 16 / NIC 21)', () => {
  it('Test 1: Integridad del Plan de Cuentas (título, congelada, confidencial RBAC, asociada sin BP/tipo incorrecto, dimensión obligatoria y multisucursal)', async () => {
    const { ctx } = await seedCompany('T1', { isMultiBranchEnabled: true });

    await finance.createAccount(ctx, {
      accountCode: '6.1.08.999',
      name: 'Gasto Congelado',
      drawerCode: 'EXPENSES',
      accountType: 'EXPENSE',
      isFrozen: true,
    });
    const confAcct = await finance.createAccount(ctx, {
      accountCode: '6.1.09.001',
      name: 'Compensación Ejecutiva Confidencial',
      drawerCode: 'EXPENSES',
      accountType: 'EXPENSE',
      isConfidential: true,
      mandatoryDims: [1],
    });

    // 1) Cuenta Título -> 422 FIN_ACCOUNT_NOT_POSTABLE
    await expect(
      finance.postJournalEntry(ctx, {
        postingDate: '2026-05-10',
        memo: 'Intento cuenta título',
        lines: [
          { accountCode: '6.0.00.000', debitLC: '1000' },
          { accountCode: '1.1.01.001', creditLC: '1000' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'FIN_ACCOUNT_NOT_POSTABLE' });

    // 2) Cuenta Congelada -> 422 FIN_ACCOUNT_FROZEN
    await expect(
      finance.postJournalEntry(ctx, {
        postingDate: '2026-05-10',
        memo: 'Intento cuenta congelada',
        lines: [
          { accountCode: '6.1.08.999', debitLC: '1000' },
          { accountCode: '1.1.01.001', creditLC: '1000' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'FIN_ACCOUNT_FROZEN' });

    // 3) Confidencial por usuario sin permiso -> masked '***' y 403 al contabilizar
    const restrictedUserId = await finance.createUser(ctx, {
      userCode: 'aux_fin',
      fullName: 'Auxiliar Contable',
      isSuperuser: false,
    });
    const treeRestricted = await finance.listChartOfAccountsTree(ctx, restrictedUserId);
    const hiddenConf = treeRestricted.find((a) => a.accountId === confAcct.accountId);
    expect(hiddenConf?.balanceLc).toBe('***');

    await expect(
      finance.postJournalEntry(
        { ...ctx, userId: restrictedUserId },
        {
          postingDate: '2026-05-10',
          memo: 'Sin permiso confidencial',
          lines: [
            { accountCode: '6.1.09.001', debitLC: '1000', dim1Code: 'ADM' },
            { accountCode: '1.1.01.001', creditLC: '1000' },
          ],
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: 'FIN_CONFIDENTIAL_FORBIDDEN' });

    // 4) Dimensión obligatoria faltante -> 422 FIN_MANDATORY_DIM_MISSING
    await expect(
      finance.postJournalEntry(ctx, {
        postingDate: '2026-05-10',
        memo: 'Sin Dim 1 obligatoria',
        lines: [
          { accountCode: '6.1.09.001', debitLC: '1000' },
          { accountCode: '1.1.01.001', creditLC: '1000' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'FIN_MANDATORY_DIM_MISSING' });

    // 5) Cuenta Asociada sin bpId y con bpType incorrecto -> 422 FIN_INVALID_CONTROL_ACCOUNT_BP
    await expect(
      finance.postJournalEntry(ctx, {
        postingDate: '2026-05-10',
        memo: 'Clientes control sin socio',
        lines: [
          { accountCode: '1.1.02.001', debitLC: '1000' },
          { accountCode: '4.1.01.001', creditLC: '1000' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'FIN_INVALID_CONTROL_ACCOUNT_BP' });

    const vendor = await finance.createBusinessPartner(ctx, {
      bpCode: 'P-T1-01',
      bpName: 'Proveedor Prueba',
      bpType: 'VENDOR',
    });
    await expect(
      finance.postJournalEntry(ctx, {
        postingDate: '2026-05-10',
        memo: 'Proveedor en cuenta Clientes',
        lines: [
          { accountCode: '1.1.02.001', bpId: vendor.bpId, debitLC: '1000' },
          { accountCode: '4.1.01.001', creditLC: '1000' },
        ],
      })
    ).rejects.toMatchObject({ statusCode: 422, code: 'FIN_INVALID_CONTROL_ACCOUNT_BP' });

    // 6) Multi-sucursal: líneas en 2 sucursales generan compensación automática por sucursal
    const suc2Id = await finance.createBranch(ctx, 'SUC-ESTE', 'Sucursal Este');
    const multiJe = await finance.postJournalEntry(ctx, {
      postingDate: '2026-05-10',
      memo: 'Cruce multi-sucursal',
      lines: [
        { accountCode: '6.1.01.001', debitLC: '50000', branchId: ctx.branchId },
        { accountCode: '1.1.01.001', creditLC: '50000', branchId: suc2Id },
      ],
    });
    expect(multiJe.transId).toBeGreaterThan(0);
  });

  it('Test 2: Journal Vouchers Atómico (lote de 10 con el 9º en período LOCKED hace rollback 0/10, y al corregir contabiliza 10/10)', async () => {
    const { ctx } = await seedCompany('T2');
    await finance.setPeriodStatus(ctx, '2026-01', 'LOCKED');

    const entries = Array.from({ length: 10 }, (_, idx) => ({
      postingDate: idx === 8 ? '2026-01-15' : '2026-05-15',
      memo: `Borrador lote #${idx + 1}`,
      lines: [
        { accountCode: '6.1.01.001', debitLC: '10000' },
        { accountCode: '1.1.01.001', creditLC: '10000' },
      ],
    }));

    const batch = await finance.createJournalVoucherBatch(ctx, {
      description: 'Lote 10 asientos atómico',
      entries,
    });
    expect(batch.entryIds).toHaveLength(10);

    // El 9º asiento en período LOCKED debe hacer ROLLBACK de los primeros 8
    const failRes = await voucherBatchPost(
      new NextRequest(`http://localhost:3000/api/v1/finance/journal-vouchers/${batch.batchId}/post`, {
        method: 'POST',
        headers: { 'x-company-id': String(ctx.companyId), 'x-user-id': String(ctx.userId) },
      }),
      { params: Promise.resolve({ batchId: String(batch.batchId) }) }
    );
    expect(failRes.status).toBe(422);

    const jeAfterFail = await finance.listJournalEntries(ctx);
    expect(jeAfterFail).toHaveLength(0);

    // Corregir fecha del 9º asiento a período abierto y re-contabilizar
    await finance.updateVoucherEntryDate(ctx, batch.entryIds[8], '2026-05-15');

    const okRes = await voucherBatchPost(
      new NextRequest(`http://localhost:3000/api/v1/finance/journal-vouchers/${batch.batchId}/post`, {
        method: 'POST',
        headers: { 'x-company-id': String(ctx.companyId), 'x-user-id': String(ctx.userId) },
      }),
      { params: Promise.resolve({ batchId: String(batch.batchId) }) }
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { postedTransIds: number[] };
    expect(okJson.postedTransIds).toHaveLength(10);

    const jeAfterOk = await finance.listJournalEntries(ctx);
    expect(jeAfterOk).toHaveLength(10);
  });

  it('Test 3: Diferencias de Tipo de Cambio (NIC 21) + Auto-Storno exacto al 1er día del mes siguiente', async () => {
    const { ctx } = await seedCompany('T3', { decimalsAmounts: 0 });
    await finance.setExchangeRate(ctx, 'USD', '2026-11-10', '7500');
    await finance.setExchangeRate(ctx, 'USD', '2026-11-30', '7800');
    await finance.setExchangeRate(ctx, 'USD', '2026-12-01', '7800');

    // Contabilizar 1,000 USD @ 7,500 = 7,500,000 PYG en cuenta revaluable Banco USD
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-10',
      memo: 'Ingreso capital USD',
      lines: [
        { accountCode: '1.1.01.002', fcCurrency: 'USD', debitFC: '1000', debitLC: '7500000', debitSC: '1000' },
        { accountCode: '4.1.01.001', creditLC: '7500000', creditSC: '1000' },
      ],
    });

    // Ejecutar NIC 21 al 2026-11-30 con tasa 7,800 (+300 PYG/USD = +300,000 PYG) y Auto-Storno 2026-12-01
    const fxRes = await fxDiffPost(
      new NextRequest('http://localhost:3000/api/v1/finance/valuation/exchange-rate-differences', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          executionDate: '2026-11-30',
          currencyCode: 'USD',
          considerOnlyOpenBal: false,
          autoStornoDate: '2026-12-01',
        }),
      })
    );
    expect(fxRes.status).toBe(200);
    const fxJson = (await fxRes.json()) as {
      adjustments: Array<{ accountCode: string; diffLc: string; transId: number }>;
    };
    const usdBankAdj = fxJson.adjustments.find((a) => a.accountCode === '1.1.01.002');
    expect(usdBankAdj).toBeDefined();
    expect(usdBankAdj?.diffLc).toBe('300000');

    // Verificar línea contable generada con 0.0000 en FC
    const treeMid = await finance.listChartOfAccountsTree(ctx);
    const bankMid = treeMid.find((a) => a.accountCode === '1.1.01.002');
    expect(bankMid?.balanceLc).toBe('7800000.0000');
    expect(bankMid?.balanceFc).toBe('1000.0000');

    // Ejecutar Auto-Storno el 2026-12-01 -> revierte exactamente los 300,000 PYG
    const stornoRes = await finance.executeDueAutoStornos(ctx, '2026-12-01');
    expect(stornoRes.reversedCount).toBe(1);

    const treeEnd = await finance.listChartOfAccountsTree(ctx);
    const bankEnd = treeEnd.find((a) => a.accountCode === '1.1.01.002');
    expect(bankEnd?.balanceLc).toBe('7500000.0000');
  });

  it('Test 4: Cierre de Período (5 Ingresos + 7 Gastos -> saldo 0.0000 en las 12 cuentas y traslado neto exacto LC/SC)', async () => {
    const { ctx } = await seedCompany('T4', { decimalsAmounts: 2 });
    const revCodes: string[] = [];
    const expCodes: string[] = [];

    for (let i = 1; i <= 5; i++) {
      const code = `4.1.10.00${i}`;
      await finance.createAccount(ctx, {
        accountCode: code,
        name: `Ingreso Línea ${i}`,
        drawerCode: 'REVENUES',
        accountType: 'REVENUE',
      });
      revCodes.push(code);
    }
    for (let i = 1; i <= 7; i++) {
      const code = `6.1.10.00${i}`;
      await finance.createAccount(ctx, {
        accountCode: code,
        name: `Gasto Operativo ${i}`,
        drawerCode: 'EXPENSES',
        accountType: 'EXPENSE',
      });
      expCodes.push(code);
    }

    // Contabilizar 5 ingresos * 10,000 = 50,000 LC (500 SC) y 7 gastos * 4,000 = 28,000 LC (280 SC) => Utilidad = 22,000 LC (220 SC)
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-08-15',
      memo: 'Operaciones 5 ingresos y 7 gastos 2026',
      lines: [
        ...revCodes.map((code) => ({ accountCode: code, creditLC: '10000', creditSC: '100' })),
        ...expCodes.map((code) => ({ accountCode: code, debitLC: '4000', debitSC: '40' })),
        { accountCode: '1.1.01.001', debitLC: '22000', debitSC: '220' },
      ],
    });

    const closeRes = await closingPost(
      new NextRequest('http://localhost:3000/api/v1/finance/period-end-closing', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          periodFrom: '2026-01-01',
          periodTo: '2026-12-31',
          postingDate: '2026-12-31',
        }),
      })
    );
    expect(closeRes.status).toBe(200);
    const closed = (await closeRes.json()) as {
      closedAccountsCount: number;
      netIncomeLc: string;
      netIncomeSc: string;
    };
    expect(closed.closedAccountsCount).toBe(12);
    expect(closed.netIncomeLc).toBe('22000.0000');
    expect(closed.netIncomeSc).toBe('220.0000');

    const tree = await finance.listChartOfAccountsTree(ctx);
    for (const code of [...revCodes, ...expCodes]) {
      const a = tree.find((x) => x.accountCode === code);
      expect(a?.balanceLc).toBe('0.0000');
      expect(a?.balanceSc).toBe('0.0000');
    }
    const bridge = tree.find((x) => x.accountCode === '3.2.09.001');
    expect(bridge?.balanceLc).toBe('0.0000');
    const retained = tree.find((x) => x.accountCode === '3.2.01.001');
    expect(retained?.balanceLc).toBe('-22000.0000');
    expect(retained?.balanceSc).toBe('-220.0000');
  });

  it('Test 5: Contabilidad de Costos 5D con vigencias históricas (60/40 Ene-Jun y 50/50 Jul-Dic -> 11,000 y 9,000)', async () => {
    const { ctx } = await seedCompany('T5', { decimalsAmounts: 2 });
    await finance.createCostCenter(ctx, { dimCode: 1, code: 'CC-A', name: 'Centro Alpha' });
    await finance.createCostCenter(ctx, { dimCode: 1, code: 'CC-B', name: 'Centro Beta' });

    await finance.upsertDistributionRule(ctx, {
      dimCode: 1,
      ruleCode: 'REP-H1',
      description: 'Reparto Semestral Histórico',
      validFrom: '2026-01-01',
      allocations: [
        { costCenterCode: 'CC-A', factorValue: '60' },
        { costCenterCode: 'CC-B', factorValue: '40' },
      ],
    });
    // Cambio desde 2026-07-01 sin sobrescribir H1
    await finance.upsertDistributionRule(ctx, {
      dimCode: 1,
      ruleCode: 'REP-H1',
      description: 'Reparto Semestral Histórico',
      validFrom: '2026-07-01',
      allocations: [
        { costCenterCode: 'CC-A', factorValue: '50' },
        { costCenterCode: 'CC-B', factorValue: '50' },
      ],
    });

    await finance.postJournalEntry(ctx, {
      postingDate: '2026-05-15',
      memo: 'Gasto Mayo',
      lines: [
        { accountCode: '6.1.01.001', debitLC: '10000', dim1Code: 'REP-H1' },
        { accountCode: '1.1.01.001', creditLC: '10000' },
      ],
    });
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-08-15',
      memo: 'Gasto Agosto',
      lines: [
        { accountCode: '6.1.01.001', debitLC: '10000', dim1Code: 'REP-H1' },
        { accountCode: '1.1.01.001', creditLC: '10000' },
      ],
    });

    const report = await finance.getCostCenterReport(ctx, {
      dimCode: 1,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const ccA = report.find((r) => r.costCenterCode === 'CC-A');
    const ccB = report.find((r) => r.costCenterCode === 'CC-B');
    expect(ccA?.netExpenseLc).toBe('11000.0000');
    expect(ccB?.netExpenseLc).toBe('9000.0000');
  });

  it('Test 6: Motor de Bloqueo Presupuestario (límite mensual 5,000: 4,000 pasa, +1,500 rechaza 422 FIN_BUDGET_EXCEEDED)', async () => {
    const { ctx } = await seedCompany('T6', {
      decimalsAmounts: 2,
      enableBudget: true,
      budgetDeviationAction: 'BLOCK',
    });

    const sc = await finance.createBudgetScenario(ctx, {
      name: 'Presupuesto Anual 2026',
      fiscalYear: 2026,
      isMainScenario: true,
    });
    await finance.upsertAccountBudget(ctx, {
      scenarioId: sc.scenarioId,
      accountCode: '6.1.01.001',
      annualDebitLc: '60000', // 5,000 por mes
    });

    const okRes = await journalPost(
      new NextRequest('http://localhost:3000/api/v1/finance/journal-entries', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          postingDate: '2026-04-10',
          memo: 'Gasto dentro de presupuesto',
          lines: [
            { accountCode: '6.1.01.001', debitLC: '4000' },
            { accountCode: '1.1.01.001', creditLC: '4000' },
          ],
        }),
      })
    );
    expect(okRes.status).toBe(201);

    const blkRes = await journalPost(
      new NextRequest('http://localhost:3000/api/v1/finance/journal-entries', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          postingDate: '2026-04-20',
          memo: 'Gasto que supera presupuesto mensual',
          lines: [
            { accountCode: '6.1.01.001', debitLC: '1500' },
            { accountCode: '1.1.01.001', creditLC: '1500' },
          ],
        }),
      })
    );
    expect(blkRes.status).toBe(422);
    const blkJson = (await blkRes.json()) as { code: string };
    expect(blkJson.code).toBe('FIN_BUDGET_EXCEEDED');
  });

  it('Test 7: Ciclo Completo Activo Fijo NIC 16 (Lineal 120,000 / 60m -> 6m = 12,000 dep, NBV = 108,000 -> Venta Neto 115,000 = Ganancia 7,000)', async () => {
    const { ctx } = await seedCompany('T7', { decimalsAmounts: 2 });

    await fa.upsertDepreciationArea(ctx, {
      code: 'IFRS_MAIN',
      name: 'NIIF Principal',
      areaType: 'POSTING_TO_GL',
      postingMethod: 'INDIRECT',
      retirementPostingMode: 'NET',
    });
    await fa.upsertDepreciationType(ctx, {
      code: 'SL_60M',
      name: 'Lineal 60 Meses',
      method: 'STRAIGHT_LINE',
    });
    await fa.upsertAccountDetermination(ctx, {
      code: 'DET_VEH',
      name: 'Determinación Rodados',
      assetBalanceAcctCode: '1.2.01.001',
      acquisitionClearingAcctCode: '1.2.09.001',
      accumDepAcctCode: '1.2.01.099',
      depExpenseAcctCode: '6.1.02.001',
      retirementRevenueAcctCode: '8.1.01.001',
      retirementNbvAcctCode: '6.2.09.001',
      retirementGainAcctCode: '4.2.09.001',
      retirementLossAcctCode: '6.2.09.001',
    });
    await fa.createAssetClass(ctx, {
      code: 'VEH',
      name: 'Vehículos',
      areas: [
        { areaCode: 'IFRS_MAIN', acctDetCode: 'DET_VEH', depTypeCode: 'SL_60M', usefulLifeMonths: 60 },
      ],
    });
    await fa.createFixedAsset(ctx, {
      assetCode: 'VEH-01',
      description: 'Camioneta Corporativa 4x4',
      assetClassCode: 'VEH',
    });

    await fa.capitalizeFixedAsset(ctx, {
      assetCode: 'VEH-01',
      postingDate: '2026-01-01',
      apcAmountLc: '120000',
    });

    const depRun = await fa.executeDepreciationRun(ctx, {
      areaCode: 'IFRS_MAIN',
      fiscalYear: 2026,
      periodToDate: '2026-06-30',
    });
    expect(depRun.totalDepreciatedLc).toBe('12000.00');
    expect(depRun.details[0].newNbvLc).toBe('108000.00');

    const ret = await fa.retireFixedAsset(ctx, {
      assetCode: 'VEH-01',
      retireType: 'RETIREMENT_SALES',
      postingDate: '2026-07-01',
      salesProceedsLc: '115000',
    });
    expect(ret.retiredApcLc).toBe('120000.00');
    expect(ret.retiredAccumDepLc).toBe('12000.00');
    expect(ret.retiredNbvLc).toBe('108000.00');
    expect(ret.gainLossLc).toBe('7000.00');

    const ov = await fa.getFixedAssetsOverview(ctx);
    const veh = ov.assets.find((a) => a.asset_code === 'VEH-01') as {
      status: string;
      fiscal_values: Array<{
        acquisition_fy_lc: number | string;
        retirement_apc_fy_lc: number | string;
        ordinary_dep_fy_lc: number | string;
        retirement_dep_fy_lc: number | string;
        net_book_value_lc: number | string;
      }>;
    };
    expect(veh.status).toBe('INACTIVE');
    expect(Number(veh.fiscal_values[0].net_book_value_lc)).toBe(0);
    expect(Number(veh.fiscal_values[0].acquisition_fy_lc) - Number(veh.fiscal_values[0].retirement_apc_fy_lc)).toBe(0);
    expect(Number(veh.fiscal_values[0].ordinary_dep_fy_lc) - Number(veh.fiscal_values[0].retirement_dep_fy_lc)).toBe(0);

    const tree = await finance.listChartOfAccountsTree(ctx);
    expect(tree.find((a) => a.accountCode === '1.2.01.001')?.balanceLc).toBe('0.0000');
    expect(tree.find((a) => a.accountCode === '1.2.01.099')?.balanceLc).toBe('0.0000');
    expect(tree.find((a) => a.accountCode === '4.2.09.001')?.balanceLc).toBe('-7000.0000');
  });

  it('Test 8: Saldos Decrecientes con cambio automático a Lineal (10,000, 5 años, factor 2.0 -> mes 60 NBV = 0.00 exacto)', async () => {
    const schedule = simulateFixedAssetSchedule({
      apcLc: '10000',
      salvageValueLc: '0',
      usefulLifeMonths: 60,
      method: 'DECLINING_BALANCE',
      decliningFactor: '2.0',
      switchToStraightLine: true,
      decimals: 2,
    });

    expect(schedule).toHaveLength(60);
    // Año 1..3 usan Decreciente (10,000 -> 6,000 -> 3,600 -> 2,160)
    expect(schedule[11].netBookValueLc).toBe('6000.00');
    expect(schedule[23].netBookValueLc).toBe('3600.00');
    expect(schedule[35].netBookValueLc).toBe('2160.00');
    expect(schedule[35].methodUsed).toBe('DECLINING_BALANCE');
    // Año 4 (mes 37..48) cambia automáticamente a Lineal (1,080/año > 864/año)
    expect(schedule[36].methodUsed).toBe('STRAIGHT_LINE');
    expect(schedule[47].netBookValueLc).toBe('1080.00');
    // Mes 60 converge exactamente a 0.00 sin residuo ni negativo
    expect(schedule[59].accumulatedDepLc).toBe('10000.00');
    expect(schedule[59].netBookValueLc).toBe('0.00');
  });

  it('Test 9: Reconciliación Interna G/L + Ajuste FX + Cancelación, Activo Virtual N-Unidades e Informes Financieros', async () => {
    const { ctx } = await seedCompany('T9', { decimalsAmounts: 2 });
    await finance.setExchangeRate(ctx, 'USD', '2026-06-01', '7500');
    await finance.setExchangeRate(ctx, 'USD', '2026-06-10', '7600');

    // Partida 1: +100 USD @ 7,500 = +750,000 PYG
    const j1 = await finance.postJournalEntry(ctx, {
      postingDate: '2026-06-01',
      memo: 'Provisión entrada USD',
      lines: [
        { accountCode: '1.1.01.002', fcCurrency: 'USD', debitFC: '100', debitLC: '750000', debitSC: '100' },
        { accountCode: '4.1.01.001', creditLC: '750000', creditSC: '100' },
      ],
    });
    // Partida 2: -100 USD @ 7,600 = -760,000 PYG
    const j2 = await finance.postJournalEntry(ctx, {
      postingDate: '2026-06-10',
      memo: 'Aplicación salida USD',
      lines: [
        { accountCode: '6.1.01.001', debitLC: '760000', debitSC: '100' },
        { accountCode: '1.1.01.002', fcCurrency: 'USD', creditFC: '100', creditLC: '760000', creditSC: '100' },
      ],
    });

    // Reconciliación con ajuste automático de diferencia cambiaria realizada (+10,000 PYG)
    const recRes = await reconcileGlPost(
      new NextRequest('http://localhost:3000/api/v1/finance/reconciliations/gl', {
        method: 'POST',
        headers: {
          'x-company-id': String(ctx.companyId),
          'x-user-id': String(ctx.userId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          entityType: 'GL',
          reconDate: '2026-06-15',
          autoAdjustDiff: true,
          lines: [
            { transId: j1.transId, lineId: 1, amountToReconcileLc: '750000', amountToReconcileFc: '100' },
            { transId: j2.transId, lineId: 2, amountToReconcileLc: '760000', amountToReconcileFc: '100' },
          ],
        }),
      })
    );
    expect(recRes.status).toBe(201);
    const recJson = (await recRes.json()) as { reconNum: number; adjustmentTransId: number };
    expect(recJson.adjustmentTransId).toBeGreaterThan(0);

    // Cancelar reconciliación y comprobar restauración de partidas abiertas
    const canRes = await cancelReconPost(
      new NextRequest(`http://localhost:3000/api/v1/finance/reconciliations/${recJson.reconNum}/cancel`, {
        method: 'POST',
        headers: { 'x-company-id': String(ctx.companyId), 'x-user-id': String(ctx.userId) },
      }),
      { params: Promise.resolve({ reconNum: String(recJson.reconNum) }) }
    );
    expect(canRes.status).toBe(200);

    // Activo Virtual: comprar 3 laptops por 100.00 -> genera 3 activos (33.33, 33.33, 33.34)
    await fa.upsertDepreciationArea(ctx, { code: 'IFRS_MAIN', name: 'NIIF', areaType: 'POSTING_TO_GL' });
    await fa.upsertDepreciationType(ctx, { code: 'SL_36M', name: 'Lineal 36m', method: 'STRAIGHT_LINE' });
    await fa.upsertAccountDetermination(ctx, {
      code: 'DET_TI',
      name: 'Det TI',
      assetBalanceAcctCode: '1.2.01.001',
      acquisitionClearingAcctCode: '1.2.09.001',
      accumDepAcctCode: '1.2.01.099',
      depExpenseAcctCode: '6.1.02.001',
    });
    await fa.createAssetClass(ctx, {
      code: 'LAPTOP',
      name: 'Equipos Portátiles',
      areas: [{ areaCode: 'IFRS_MAIN', acctDetCode: 'DET_TI', depTypeCode: 'SL_36M', usefulLifeMonths: 36 }],
    });
    await fa.createFixedAsset(ctx, {
      assetCode: 'LAP-VIRT',
      description: 'Laptop Corporativa',
      assetClassCode: 'LAPTOP',
      isVirtualAsset: true,
    });
    const capVirt = await fa.capitalizeFixedAsset(ctx, {
      assetCode: 'LAP-VIRT',
      postingDate: '2026-06-20',
      apcAmountLc: '100.00',
      quantity: 3,
    });
    expect(capVirt.createdAssetCodes).toEqual(['LAP-VIRT-0001', 'LAP-VIRT-0002', 'LAP-VIRT-0003']);

    // Informes Financieros (Sumas y Saldos cuadrado)
    const tbRes = await reportsPost(
      new NextRequest('http://localhost:3000/api/v1/finance/reports/trial-balance', {
        method: 'POST',
        headers: { 'x-company-id': String(ctx.companyId), 'x-user-id': String(ctx.userId) },
        body: JSON.stringify({ fromDate: '2026-01-01', toDate: '2026-12-31' }),
      }),
      { params: Promise.resolve({ type: 'trial-balance' }) }
    );
    expect(tbRes.status).toBe(200);
    const tbJson = (await tbRes.json()) as { summary: { totalDebitLc: string; totalCreditLc: string } };
    expect(tbJson.summary.totalDebitLc).toBe(tbJson.summary.totalCreditLc);
  });

  it('Test 10: Demo Express — Grupo Industrial Sur S.A. (Paraguay) seed idempotente y flujo comercial PYG/USD conectado a Finanzas (S03)', async () => {
    const { getMod02DemoCommercialService } = await import('../mod02-demo-commercial.service');
    const demo = getMod02DemoCommercialService();

    const seeded1 = await demo.seedGrupoIndustrialSurDemo({ reset: true });
    expect(seeded1.company.legalName).toBe('Grupo Industrial Sur S.A.');
    expect(seeded1.company.taxId).toBe('80091234-9');
    expect(seeded1.company.localCurrency).toBe('PYG');
    expect(seeded1.company.systemCurrency).toBe('USD');
    expect(seeded1.counts.accounts).toBeGreaterThanOrEqual(30);
    expect(seeded1.counts.costCenters).toBeGreaterThanOrEqual(3);
    expect(seeded1.counts.budgets).toBeGreaterThanOrEqual(1);
    expect(seeded1.counts.customers).toBe(3);
    expect(seeded1.counts.items).toBe(3);
    expect(seeded1.counts.invoices).toBe(2);
    expect(seeded1.counts.journalEntries).toBe(4);

    // Segunda ejecución idempotente sin reset
    const seeded2 = await demo.seedGrupoIndustrialSurDemo({ reset: false });
    expect(seeded2.counts.invoices).toBe(2);
    expect(seeded2.counts.journalEntries).toBe(4);

    // Alta rápida de Cliente y Artículo
    const newCustomer = await demo.createCustomerQuick(seeded1.ctx, {
      bpCode: 'C-SUR-09',
      bpName: 'Metalúrgica Del Paraná S.A.',
      taxId: '80099112-5',
    });
    expect(newCustomer.bpCode).toBe('C-SUR-09');

    const newItem = await demo.createItemQuick(seeded1.ctx, {
      itemCode: 'IND-009',
      name: 'Generador Industrial Diesel 150 kVA',
      unitPricePyg: '45000000',
      unitPriceUsd: '5960.26',
      dim1Code: 'PROD',
    });
    expect(newItem.itemCode).toBe('IND-009');

    // Simulación y Emisión de Factura en Guaraníes (PYG)
    const simPyg = await demo.simulateSalesInvoiceJournal(seeded1.ctx, {
      bpCode: 'C-SUR-09',
      currencyCode: 'PYG',
      exchangeRate: '7550',
      postingDate: '2026-11-20',
      lines: [{ itemCode: 'IND-009', quantity: '1', dim1Code: 'PROD' }],
    });
    expect(simPyg.totalLc).toBe('49500000');
    expect(simPyg.journalPreview.isBalanced).toBe(true);
    expect(simPyg.journalPreview.totalDebitLc).toBe('49500000');
    expect(simPyg.journalPreview.totalCreditLc).toBe('49500000');

    const emittedPyg = await demo.emitSalesInvoiceWithJournal(seeded1.ctx, {
      bpCode: 'C-SUR-09',
      currencyCode: 'PYG',
      exchangeRate: '7550',
      postingDate: '2026-11-20',
      lines: [{ itemCode: 'IND-009', quantity: '1', dim1Code: 'PROD' }],
    });
    expect(emittedPyg.invoice.totalLc).toBe('49500000');
    expect(emittedPyg.journalEntry.totalDebitLc).toBe('49500000');
    expect(emittedPyg.journalEntry.totalCreditLc).toBe('49500000');

    // Emisión de Factura Multimoneda (USD @ 7550 PYG)
    const emittedUsd = await demo.emitSalesInvoiceWithJournal(seeded1.ctx, {
      bpCode: 'C-SUR-09',
      currencyCode: 'USD',
      exchangeRate: '7550',
      postingDate: '2026-11-20',
      lines: [{ itemCode: 'IND-001', quantity: '2', unitPrice: '1500.00', dim1Code: 'COM' }],
    });
    expect(emittedUsd.invoice.totalFc).toBe('3300.00');
    expect(emittedUsd.invoice.totalLc).toBe('24915000');
    expect(emittedUsd.journalEntry.totalDebitLc).toBe('24915000');
    expect(emittedUsd.journalEntry.totalCreditLc).toBe('24915000');
    expect(emittedUsd.journalEntry.totalDebitSc).toBe('3300.00');
    expect(emittedUsd.journalEntry.totalCreditSc).toBe('3300.00');
  });

  it('Test 11: Demo Day Paraguay O2C 5 Pasos (RUC Mod11/CI, Stock/COGS, S03, Kanban Desacoplado, PDF/XML DE, RG 90)', async () => {
    const { validateParaguayTaxId } = await import('@/lib/paraguay-fiscal-docs');
    const { getMod02O2cDemoService } = await import('../mod02-o2c-demo.service');

    // 1. Validación estricta RUC Módulo 11 y CI
    expect(validateParaguayTaxId('RUC', '80091234-9').valid).toBe(true);
    expect(validateParaguayTaxId('RUC', '80091234-5').valid).toBe(false);
    expect(validateParaguayTaxId('CI', '4521890').valid).toBe(true);
    expect(validateParaguayTaxId('CI', '12').valid).toBe(false);

    // 2. Seed Demo Day Paraguay idempotente + estado inicial
    const o2c = getMod02O2cDemoService();
    const s1 = await o2c.seedDemoDayParaguay({ reset: true });
    expect(s1.company.taxId).toBe('80091234-9');
    expect(s1.customers).toHaveLength(4);
    expect(s1.customers.some((c) => c.docType === 'CI' && c.taxId === '4521890')).toBe(true);
    expect(s1.items).toHaveLength(4);
    expect(s1.items.some((it) => it.taxRatePct === 10)).toBe(true);
    expect(s1.items.some((it) => it.taxRatePct === 5)).toBe(true);
    expect(s1.items.some((it) => it.taxRatePct === 0)).toBe(true);
    expect(s1.flows).toHaveLength(3);
    expect(s1.kanbanCards.length).toBeGreaterThanOrEqual(2);

    const s2 = await o2c.seedDemoDayParaguay({ reset: false });
    expect(s2.flows).toHaveLength(3);

    const ctx = s1.ctx;
    const ind001Before = s1.items.find((i) => i.itemCode === 'IND-001')!;
    const stockBefore = Number(ind001Before.qtyOnHand);
    const committedBefore = Number(ind001Before.qtyCommitted);

    // 3. Flujo completo 5 pasos en PYG mezclando IVA 10% + IVA 5% + Exento
    const quote = await o2c.createQuotation(ctx, {
      bpCode: 'C-SUR-04',
      currencyCode: 'PYG',
      exchangeRate: '7550',
      postingDate: '2026-11-20',
      remarks: 'Test E2E PYG Mixto 10% + 5% + Exento',
      lines: [
        { itemCode: 'IND-001', quantity: '1' },
        { itemCode: 'IND-003', quantity: '2' },
        { itemCode: 'IND-004', quantity: '1' },
      ],
    });
    expect(quote.currentStage).toBe('QUOTATION');
    expect(Number(quote.iva10Lc)).toBeGreaterThan(0);
    expect(Number(quote.iva5Lc)).toBeGreaterThan(0);
    expect(Number(quote.exentoLc)).toBeGreaterThan(0);

    // Paso 2: Pedido compromete inventario y crea tarjeta Kanban LOGISTICA en PENDIENTE
    const ordered = await o2c.convertToOrder(ctx, quote.flowId, '2026-11-20');
    expect(ordered.currentStage).toBe('ORDER');
    const stAfterOrder = await o2c.getState(ctx);
    const ind001AfterOrder = stAfterOrder.items.find((i) => i.itemCode === 'IND-001')!;
    expect(Number(ind001AfterOrder.qtyCommitted)).toBe(committedBefore + 1);
    expect(Number(ind001AfterOrder.qtyAvailable)).toBe(stockBefore - (committedBefore + 1));
    const cardOrder = stAfterOrder.kanbanCards.find((c) => c.flowId === quote.flowId);
    expect(cardOrder?.assignedRole).toBe('LOGISTICA');
    expect(cardOrder?.kanbanColumn).toBe('PENDIENTE');

    // Paso 3: Simulación + Entrega descuenta stock, libera comprometido, registra COGS y mueve Kanban
    const simDel = await o2c.simulateStepJournal(ctx, quote.flowId, 'DELIVERY');
    expect(simDel.isBalanced).toBe(true);
    expect(Number(simDel.totalDebitLc)).toBeGreaterThan(0);

    const delivered = await o2c.createDelivery(ctx, quote.flowId, '2026-11-20');
    expect(delivered.currentStage).toBe('DELIVERY');
    expect(delivered.deliveryJeTransId).toBeGreaterThan(0);
    const stAfterDel = await o2c.getState(ctx);
    const ind001AfterDel = stAfterDel.items.find((i) => i.itemCode === 'IND-001')!;
    expect(Number(ind001AfterDel.qtyOnHand)).toBe(stockBefore - 1);
    expect(Number(ind001AfterDel.qtyCommitted)).toBe(committedBefore);
    const cardDel = stAfterDel.kanbanCards.find((c) => c.flowId === quote.flowId);
    expect(cardDel?.assignedRole).toBe('LOGISTICA');
    expect(cardDel?.kanbanColumn).toBe('EN_PROGRESO');

    // Paso 4: Simulación + Factura emite CDC 44, QR, XML DE, discrimina IVA y pasa a FACTURACION_COBRANZAS
    const simInv = await o2c.simulateStepJournal(ctx, quote.flowId, 'INVOICE');
    expect(simInv.isBalanced).toBe(true);

    const invoiced = await o2c.createInvoice(ctx, quote.flowId, '2026-11-20');
    expect(invoiced.currentStage).toBe('INVOICE');
    expect(invoiced.invoiceJeTransId).toBeGreaterThan(0);
    expect(invoiced.cdc44).toMatch(/^\d{44}$/);
    expect(invoiced.qrPayload).toContain(invoiced.cdc44!);
    expect(invoiced.xmlDe).toContain('<rDE');
    expect(invoiced.xmlDe).toContain(invoiced.cdc44!);
    const stAfterInv = await o2c.getState(ctx);
    const cardInv = stAfterInv.kanbanCards.find((c) => c.flowId === quote.flowId);
    expect(cardInv?.assignedRole).toBe('FACTURACION_COBRANZAS');
    expect(cardInv?.kanbanColumn).toBe('EN_PROGRESO');

    // Paso 5: Simulación + Pago recibido registra Banco vs AR y cierra tarjeta en COMPLETADA
    const simPay = await o2c.simulateStepJournal(ctx, quote.flowId, 'PAID', {
      paymentDate: '2026-11-20',
      paymentMethod: 'TRANSFERENCIA_SIPAP',
    });
    expect(simPay.isBalanced).toBe(true);

    const paid = await o2c.recordPayment(ctx, quote.flowId, {
      paymentDate: '2026-11-20',
      paymentMethod: 'TRANSFERENCIA_SIPAP',
    });
    expect(paid.currentStage).toBe('PAID');
    expect(paid.paymentJeTransId).toBeGreaterThan(0);
    const stAfterPay = await o2c.getState(ctx);
    const cardPaid = stAfterPay.kanbanCards.find((c) => c.flowId === quote.flowId);
    expect(cardPaid?.kanbanColumn).toBe('COMPLETADA');

    // 4. Flujo adicional en USD hasta Factura
    const quoteUsd = await o2c.createQuotation(ctx, {
      bpCode: 'C-SUR-02',
      currencyCode: 'USD',
      exchangeRate: '7550',
      postingDate: '2026-11-20',
      remarks: 'Test E2E USD @ 7550',
      lines: [{ itemCode: 'IND-001', quantity: '1' }],
    });
    await o2c.convertToOrder(ctx, quoteUsd.flowId, '2026-11-20');
    await o2c.createDelivery(ctx, quoteUsd.flowId, '2026-11-20');
    const invoicedUsd = await o2c.createInvoice(ctx, quoteUsd.flowId, '2026-11-20');
    expect(invoicedUsd.currencyCode).toBe('USD');
    expect(invoicedUsd.cdc44).toMatch(/^\d{44}$/);
    expect(Number(invoicedUsd.totalLc)).toBeGreaterThan(Number(invoicedUsd.totalFc));

    // 5. Descargas PDF binarias y XML DE
    for (const docType of ['QUOTATION', 'ORDER', 'DELIVERY', 'KUDE', 'RECEIPT'] as const) {
      const pdfDoc = await o2c.generateDocumentDownload(ctx, paid.flowId, docType);
      expect(pdfDoc.contentType).toBe('application/pdf');
      expect(pdfDoc.buffer.subarray(0, 8).toString('utf8')).toBe('%PDF-1.4');
    }
    const xmlDoc = await o2c.generateDocumentDownload(ctx, paid.flowId, 'XML');
    expect(xmlDoc.contentType).toContain('application/xml');
    const xmlStr = xmlDoc.buffer.toString('utf8');
    expect(xmlStr).toContain('<rDE');
    expect(xmlStr).toContain(paid.cdc44!);

    // 6. Exportación RG 90 (CSV y JSON)
    const rgCsv = await o2c.generateRg90Report(ctx, 'CSV');
    expect(rgCsv.contentType).toContain('text/csv');
    expect(rgCsv.content).toContain(paid.invoiceNumber!);
    expect(rgCsv.content).toContain(paid.cdc44!);

    const rgJson = await o2c.generateRg90Report(ctx, 'JSON');
    expect(rgJson.contentType).toContain('application/json');
    expect(rgJson.content).toContain(paid.cdc44!);
    expect(rgJson.content).toContain(invoicedUsd.cdc44!);

    // 7. Dejar PostgreSQL con la semilla limpia oficial de Demo Day Paraguay
    const cleanFinal = await o2c.seedDemoDayParaguay({ reset: true });
    expect(cleanFinal.flows).toHaveLength(3);
  });
});
