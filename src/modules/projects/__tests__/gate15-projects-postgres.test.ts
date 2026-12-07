import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FixedAssetsPgService } from '@/modules/finance/mod02-fixed-assets.service';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod14HrPgService } from '@/modules/hr/mod14-postgres.service';
import { Mod15ProjectsPgService } from '../mod15-postgres.service';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let fa: Mod02FixedAssetsPgService;
let hr: Mod14HrPgService;
let prj: Mod15ProjectsPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 10 });
  finance = new Mod02FinancePgService(pool);
  fa = new Mod02FixedAssetsPgService(finance, pool);
  hr = new Mod14HrPgService(pool);
  prj = new Mod15ProjectsPgService(pool);
  await hr.ensureMod14SchemaInitialized();
  await prj.ensureMod15SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedProjectCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G15-${label}-${runTag}`,
    legalName: `Projects Gate 14 ${label} S.A.`,
    localCurrency: 'PYG',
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
  await finance.setExchangeRate(ctx, 'USD', '2026-11-19', '7550');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-30', '7550');
  await finance.setExchangeRate(ctx, 'USD', '2026-12-22', '7550');
  await hr.ensureCompanyHrBootstrapped(ctx);
  await prj.ensureCompanyProjectsBootstrapped(ctx);

  await withMod02CompanyTx(pool, ctx, async (client) => {
    await client.query(
      `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code)
       VALUES ($1, 'C-PRJ-01', 'Cliente Industrial Norte S.A.', 'CUSTOMER', 'PYG')
       ON CONFLICT (company_id, bp_code) DO NOTHING`,
      [ctx.companyId]
    );
    await client.query(
      `INSERT INTO demo_items (company_id, item_code, name, unit_measure, unit_price_pyg, tax_rate_pct)
       VALUES ($1, 'SRV-PRJ-HR', 'Hora Consultoría Proyecto', 'HR', 80, 10)
       ON CONFLICT (company_id, item_code) DO NOTHING`,
      [ctx.companyId]
    );
  });

  return { ...c, ctx };
}

describe('Módulo 15 — Gestión de Proyectos WBS, Gantt/CPM y NIIF 15 (PostgreSQL Gate 14)', () => {
  it('1. Previene dependencias circulares DAG/WBS y calcula Ruta Crítica (CPM) exacta', async () => {
    const { ctx } = await seedProjectCompany('CPM');

    const created = (await prj.createOrUpdateProject(ctx, {
      name: 'Planta Industrial CPM',
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2027-02-28',
      stages: [
        {
          tempRef: 'E1',
          stageOrder: 1,
          description: 'E1 - Diseño',
          startDate: '2026-11-01',
          closeDate: '2026-11-10', // 10 días
        },
        {
          tempRef: 'E2',
          stageOrder: 2,
          description: 'E2 - Montaje Largo',
          startDate: '2026-11-11',
          closeDate: '2026-11-30', // 20 días
          predecessors: [{ predecessorTempRef: 'E1', dependencyType: 'FS', lagDays: 0 }],
        },
        {
          tempRef: 'E3',
          stageOrder: 3,
          description: 'E3 - Trámites Cortos',
          startDate: '2026-11-11',
          closeDate: '2026-11-15', // 5 días
          predecessors: [{ predecessorTempRef: 'E1', dependencyType: 'FS', lagDays: 0 }],
        },
        {
          tempRef: 'E4',
          stageOrder: 4,
          description: 'E4 - Puesta en Marcha',
          startDate: '2026-12-01',
          closeDate: '2026-12-10', // 10 días
          predecessors: [
            { predecessorTempRef: 'E2', dependencyType: 'FS', lagDays: 0 },
            { predecessorTempRef: 'E3', dependencyType: 'FS', lagDays: 0 },
          ],
        },
      ],
    })) as { project_id: number; stages: Array<{ stage_id: number; description: string }> };

    const pid = Number(created.project_id);
    const e1 = created.stages.find((s) => s.description.startsWith('E1'))!;
    const e2 = created.stages.find((s) => s.description.startsWith('E2'))!;
    const e3 = created.stages.find((s) => s.description.startsWith('E3'))!;
    const e4 = created.stages.find((s) => s.description.startsWith('E4'))!;

    // Intentar cerrar ciclo E4 -> E1 => debe fallar 422 PRJ_CIRCULAR_STAGE_DEPENDENCY
    await expect(
      prj.addStageDependency(ctx, pid, {
        stageId: e1.stage_id,
        predecessorStageId: e4.stage_id,
        dependencyType: 'FS',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'PRJ_CIRCULAR_STAGE_DEPENDENCY',
    });

    // Verificar Gantt CPM: duración total 40d, ruta crítica [E1, E2, E4], holgura E3 = 15d
    const gantt = await prj.getProjectGantt(ctx, pid);
    expect(gantt.projectDurationDays).toBe(40);
    expect(new Set(gantt.criticalStageIds)).toEqual(new Set([e1.stage_id, e2.stage_id, e4.stage_id]));

    const gE3 = gantt.stages.find((s) => s.stageId === e3.stage_id)!;
    expect(gE3.isCriticalPath).toBe(false);
    expect(gE3.totalFloatDays).toBe(15);

    // Prevenir ciclos WBS al hacer que proyecto raíz reporte a un subproyecto hijo
    const sub = (await prj.createOrUpdateProject(ctx, {
      name: 'Subproyecto Prueba Ciclo',
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      parentProjectId: pid,
      startDate: '2026-11-05',
      dueDate: '2026-11-25',
    })) as { project_id: number };

    await expect(
      prj.createOrUpdateProject(ctx, {
        projectId: pid,
        name: 'Planta Industrial CPM',
        parentProjectId: Number(sub.project_id),
        startDate: '2026-11-01',
        dueDate: '2027-02-28',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'PRJ_HIERARCHY_CYCLE_OR_DEPTH_EXCEEDED',
    });
  });

  it('2. Auto-vincula cadena PO -> GRPO -> Factura Proveedor + Hoja Horas sin doble conteo de costos', async () => {
    const { ctx } = await seedProjectCompany('CHAIN');

    const proj = (await prj.createOrUpdateProject(ctx, {
      name: 'Proyecto Cadena Documental',
      financialProjectCode: 'PRJ-TEST',
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
      plannedRevenueLc: '20000',
      plannedCostLc: '10000',
      autoLinkByFinProject: true,
    })) as { project_id: number };
    const pid = Number(proj.project_id);

    // 1. PO (22) por 4,000 -> open_committed_cost_lc = 4,000, actual_total_cost_lc = 0
    await prj.autoLinkDocumentByFinancialProject(ctx, 'PRJ-TEST', {
      docCategory: 'PURCHASING_DOC',
      docObjType: 22,
      docEntry: 2201,
      postingDate: '2026-11-19',
      financialDirection: 'COMMITTED_COST',
      amountLc: '4000',
    });
    let s1 = await prj.getProjectSummary(ctx, pid);
    expect(Number(s1.project.open_committed_cost_lc)).toBe(4000);
    expect(Number(s1.project.actual_total_cost_lc)).toBe(0);

    // 2. GRPO (20) basada en PO 2201 por 4,000 -> committed = 0, actual_item_cost = 4,000
    await prj.autoLinkDocumentByFinancialProject(ctx, 'PRJ-TEST', {
      docCategory: 'PURCHASING_DOC',
      docObjType: 20,
      docEntry: 2001,
      baseDocObjType: 22,
      baseDocEntry: 2201,
      postingDate: '2026-11-19',
      financialDirection: 'COST',
      amountLc: '4000',
    });
    s1 = await prj.getProjectSummary(ctx, pid);
    expect(Number(s1.project.open_committed_cost_lc)).toBe(0);
    expect(Number(s1.project.actual_item_cost_lc)).toBe(4000);

    // 3. Factura Proveedor (18) basada en GRPO 2001 por 4,200 -> actual_item_cost = 4,200 (jamás 8,200 ni 12,200)
    await prj.autoLinkDocumentByFinancialProject(ctx, 'PRJ-TEST', {
      docCategory: 'PURCHASING_DOC',
      docObjType: 18,
      docEntry: 1801,
      baseDocObjType: 20,
      baseDocEntry: 2001,
      postingDate: '2026-11-19',
      financialDirection: 'COST',
      amountLc: '4200',
    });
    s1 = await prj.getProjectSummary(ctx, pid);
    expect(Number(s1.project.actual_item_cost_lc)).toBe(4200);

    // 4. Aprobar Hoja de Horas (Doc 13 / ObjType 205) imputada a PRJ-TEST por costo 1,800
    const emp = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'PRJ-EMP-01',
      firstName: 'Andrea',
      lastName: 'Campos',
      startDate: '2026-01-01',
      financialData: {
        employeeCostAmount: '450',
        employeeCostUnit: 'HOURLY',
      },
    })) as { employeeId: number };

    // 4 horas (240 min) x (450 * 1.00 = 450/h) = 1,800 con INTERNAL_MEETING (mult 1.00)
    const ts = await hr.createOrUpdateTimesheet(ctx, {
      employeeId: emp.employeeId,
      dateFrom: '2026-11-16',
      dateTo: '2026-11-22',
      lines: [
        {
          workDate: '2026-11-19',
          startTime: '08:00:00',
          endTime: '12:00:00',
          breakMinutes: 0,
          billableMinutes: 240,
          nonBillableMinutes: 0,
          tsActTypeCode: 'INTERNAL_MEETING',
          projectCode: 'PRJ-TEST',
        },
      ],
    });
    const tsEntry = Number((ts.timesheet as { ts_entry: number }).ts_entry);
    await hr.transitionTimesheet(ctx, tsEntry, 'approve');

    const finalSum = await prj.getProjectSummary(ctx, pid);
    expect(Number(finalSum.project.actual_labor_cost_lc)).toBe(1800);
    expect(Number(finalSum.project.actual_total_cost_lc)).toBe(6000);
  });

  it('3. Consolida Roll-Up multinivel WBS de subproyectos y calcula KPIs EVM (EV, CV, CPI)', async () => {
    const { ctx } = await seedProjectCompany('EVM');

    const root = (await prj.createOrUpdateProject(ctx, {
      name: 'Programa Corporativo EVM',
      financialProjectCode: 'PRJ-EVM-ROOT',
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
      plannedCostLc: '0',
      plannedRevenueLc: '15000',
      completionCalcMode: 'WEIGHTED_BY_COST',
    })) as { project_id: number };
    const rootId = Number(root.project_id);

    await prj.createOrUpdateProject(ctx, {
      name: 'SubA - Obra Civil',
      parentProjectId: rootId,
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2026-12-15',
      plannedCostLc: '6000',
      completionPct: '50',
      actualGlExpenseLc: '3500',
      completionCalcMode: 'MANUAL',
    });

    await prj.createOrUpdateProject(ctx, {
      name: 'SubB - Montaje Eléctrico',
      parentProjectId: rootId,
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2026-12-15',
      plannedCostLc: '4000',
      completionPct: '100',
      actualGlExpenseLc: '4000',
      completionCalcMode: 'MANUAL',
    });

    const sum = await prj.getProjectSummary(ctx, rootId);
    expect(Number(sum.project.planned_cost_lc)).toBe(10000);
    expect(Number(sum.project.actual_total_cost_lc)).toBe(7500);
    expect(Number(sum.project.completion_pct)).toBeCloseTo(70, 2);
    expect(sum.evm.evLc).toBe('7000.00');
    expect(sum.evm.cvLc).toBe('-500.00');
    expect(sum.evm.cpi).toBe('0.9333');
  });

  it('4. Factura Hito + T&M con Markup + Horas sin doble cobro y restaura al cancelar factura', async () => {
    const { ctx } = await seedProjectCompany('BILL');

    const proj = (await prj.createOrUpdateProject(ctx, {
      name: 'Proyecto Facturación Híbrida',
      financialProjectCode: 'PRJ-BILL-01',
      projectType: 'EXTERNAL',
      billingModel: 'HYBRID',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
      plannedRevenueLc: '20000',
      plannedCostLc: '10000',
      defaultExpenseMarkupPct: '20',
      stages: [
        {
          stageOrder: 1,
          description: 'Hito Ingeniería Fijo',
          startDate: '2026-11-01',
          closeDate: '2026-11-15',
          plannedRevenueLc: '5000',
          isMilestone: true,
          isChargeable: true,
          isFinished: true,
        },
      ],
    })) as { project_id: number; stages: Array<{ stage_id: number }> };
    const pid = Number(proj.project_id);
    const milestoneStageId = Number(proj.stages[0].stage_id);

    // Documento T&M (Factura Proveedor 1,000 con markup 20% = 1,200)
    const tmDoc = (await prj.linkOrRecordProjectDocument(ctx, pid, {
      stageId: milestoneStageId,
      docCategory: 'PURCHASING_DOC',
      docObjType: 18,
      docEntry: 9001,
      postingDate: '2026-11-19',
      financialDirection: 'COST',
      amountLc: '1000',
      isChargeable: true,
      markupPct: '20',
    })) as { link_id: number };

    // Hoja de Horas aprobada de 10h (600 min) a tarifa 80/h = 800
    const emp = (await hr.createOrUpdateEmployee(ctx, {
      empCode: 'BILL-ENG',
      firstName: 'Lucas',
      lastName: 'Vera',
      startDate: '2026-01-01',
      financialData: { employeeCostAmount: '50', employeeCostUnit: 'HOURLY' },
    })) as { employeeId: number };

    const ts = await hr.createOrUpdateTimesheet(ctx, {
      employeeId: emp.employeeId,
      dateFrom: '2026-11-16',
      dateTo: '2026-11-22',
      lines: [
        {
          workDate: '2026-11-18',
          startTime: '08:00:00',
          endTime: '13:00:00',
          breakMinutes: 0,
          billableMinutes: 300,
          nonBillableMinutes: 0,
          tsActTypeCode: 'INTERNAL_MEETING',
          projectCode: 'PRJ-BILL-01',
          laborItemCode: 'SRV-PRJ-HR',
        },
        {
          workDate: '2026-11-19',
          startTime: '08:00:00',
          endTime: '13:00:00',
          breakMinutes: 0,
          billableMinutes: 300,
          nonBillableMinutes: 0,
          tsActTypeCode: 'INTERNAL_MEETING',
          projectCode: 'PRJ-BILL-01',
          laborItemCode: 'SRV-PRJ-HR',
        },
      ],
    });
    const tsEntry = Number((ts.timesheet as { ts_entry: number }).ts_entry);
    await hr.transitionTimesheet(ctx, tsEntry, 'approve');

    const billed = await prj.executeProjectBilling(ctx, pid, {
      targetObjType: 13,
      postingDate: '2026-11-19',
      selectedItems: {
        milestoneStageIds: [milestoneStageId],
        linkedDocumentIds: [Number(tmDoc.link_id)],
        timesheetLineKeys: [
          { tsEntry, lineNum: 1 },
          { tsEntry, lineNum: 2 },
        ],
      },
    });
    expect(billed.subtotalLc).toBe('7000.00'); // 5000 + 1200 + 800
    const afterBill = await prj.getProjectSummary(ctx, pid);
    expect(Number(afterBill.project.invoiced_revenue_lc)).toBe(7000);

    // Refacturar los mismos ítems -> 409 PRJ_ITEM_ALREADY_BILLED
    await expect(
      prj.executeProjectBilling(ctx, pid, {
        targetObjType: 13,
        postingDate: '2026-11-19',
        selectedItems: {
          milestoneStageIds: [milestoneStageId],
        },
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'PRJ_ITEM_ALREADY_BILLED',
    });

    // Cancelar factura -> restaura los 3 orígenes e invoiced_revenue_lc vuelve a 0
    await prj.cancelProjectBillingInvoice(ctx, pid, billed.invoiceId);
    const afterCancel = await prj.getProjectSummary(ctx, pid);
    expect(Number(afterCancel.project.invoiced_revenue_lc)).toBe(0);

    const eligibleAgain = await prj.getEligibleBillingItems(ctx, pid);
    expect(eligibleAgain.milestones).toHaveLength(1);
    expect(eligibleAgain.linkedDocs).toHaveLength(1);
    expect(eligibleAgain.timesheetLines).toHaveLength(2);
  });

  it('5. Reconocimiento de Ingresos NIIF 15 (PoC Cost-to-Cost) con activo contractual, auto-storno y tope 100%', async () => {
    const { ctx } = await seedProjectCompany('POC');

    const proj = (await prj.createOrUpdateProject(ctx, {
      name: 'Contrato PoC NIIF 15',
      financialProjectCode: 'PRJ-POC-01',
      projectType: 'EXTERNAL',
      bpCode: 'C-PRJ-01',
      startDate: '2026-11-01',
      dueDate: '2027-02-28',
      plannedRevenueLc: '100000',
      plannedCostLc: '60000',
      actualGlExpenseLc: '30000',
      completionCalcMode: 'MANUAL',
    })) as { project_id: number };
    const pid = Number(proj.project_id);

    // Registrar facturación parcial por 35,000
    await prj.linkOrRecordProjectDocument(ctx, pid, {
      docCategory: 'SALES_DOC',
      docObjType: 13,
      docEntry: 7701,
      postingDate: '2026-11-19',
      financialDirection: 'REVENUE',
      amountLc: '35000',
      isChargeable: false,
    });

    // Re-asegurar actual_gl_expense_lc = 30,000 tras vincular venta
    await prj.linkOrRecordProjectDocument(ctx, pid, {
      docCategory: 'JOURNAL_ENTRY',
      docObjType: 30,
      docEntry: 7702,
      postingDate: '2026-11-19',
      financialDirection: 'COST',
      amountLc: '30000',
      isChargeable: false,
    });

    // 30,000 / 60,000 = 50% -> cumul_recognized = 50,000 vs invoiced = 35,000 -> Asset 15,000
    const rr1 = await prj.runRevenueRecognition(ctx, pid, {
      postingDate: '2026-11-30',
      calcMethod: 'COST_TO_COST',
      dryRun: false,
    });
    expect(rr1.autoStornoDate).toBe('2026-12-01');
    expect(rr1.journalEntryId).toBeGreaterThan(0);

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const jeRes = await client.query(
        `SELECT auto_storno, storno_date FROM fin_journal_entries WHERE company_id = $1 AND trans_id = $2`,
        [ctx.companyId, rr1.journalEntryId]
      );
      expect(Boolean(jeRes.rows[0].auto_storno)).toBe(true);
      expect(
        (jeRes.rows[0].storno_date as Date).toISOString().slice(0, 10)
      ).toBe('2026-12-01');

      const linesRes = await client.query(
        `SELECT coa.account_code, l.debit_lc, l.credit_lc
         FROM fin_journal_entry_lines l
         JOIN fin_chart_of_accounts coa ON coa.account_id = l.account_id
         WHERE l.company_id = $1 AND l.trans_id = $2`,
        [ctx.companyId, rr1.journalEntryId]
      );
      const dr = linesRes.rows.find((x) => Number(x.debit_lc) > 0)!;
      const cr = linesRes.rows.find((x) => Number(x.credit_lc) > 0)!;
      expect(dr.account_code).toBe('1.1.02.005');
      expect(Number(dr.debit_lc)).toBe(15000);
      expect(cr.account_code).toBe('4.1.03.001');
      expect(Number(cr.credit_lc)).toBe(15000);
    });

    // Escenario sobrecosto 70,000 > planned_cost 60,000 => tope estricto 100% (100,000)
    await prj.linkOrRecordProjectDocument(ctx, pid, {
      docCategory: 'JOURNAL_ENTRY',
      docObjType: 30,
      docEntry: 7703,
      postingDate: '2026-11-30',
      financialDirection: 'COST',
      amountLc: '40000',
      isChargeable: false,
    });
    const rrOver = (await prj.runRevenueRecognition(ctx, pid, {
      postingDate: '2026-11-30',
      calcMethod: 'COST_TO_COST',
      dryRun: true,
    })) as { pocPct: string; cumulRecognizedRevLc: string };
    expect(Number(rrOver.pocPct)).toBe(100);
    expect(rrOver.cumulRecognizedRevLc).toBe('100000.00');
  });

  it('6. Capitaliza Proyecto Interno CAPEX hacia Activo Fijo dejando cuenta CIP en 0.00', async () => {
    const { ctx } = await seedProjectCompany('CAPEX');

    await fa.upsertDepreciationArea(ctx, {
      code: 'IFRS_CAP',
      name: 'NIIF Principal',
      areaType: 'POSTING_TO_GL',
    });
    await fa.upsertDepreciationType(ctx, {
      code: 'SL_120M',
      name: 'Lineal 120 Meses',
      method: 'STRAIGHT_LINE',
    });
    await fa.upsertAccountDetermination(ctx, {
      code: 'DET_CAPEX',
      name: 'Determinación Planta CAPEX',
      assetBalanceAcctCode: '1.2.01.001',
      acquisitionClearingAcctCode: '1.2.01.009',
      accumDepAcctCode: '1.2.01.099',
      depExpenseAcctCode: '6.1.02.001',
    });
    await fa.createAssetClass(ctx, {
      code: 'CLS_PLANTA',
      name: 'Infraestructura Industrial',
      areas: [
        {
          areaCode: 'IFRS_CAP',
          acctDetCode: 'DET_CAPEX',
          depTypeCode: 'SL_120M',
          usefulLifeMonths: 120,
        },
      ],
    });
    const targetAsset = await fa.createFixedAsset(ctx, {
      assetCode: `AF-CAP-${runTag}`,
      description: 'Nave Industrial CAPEX',
      assetClassCode: 'CLS_PLANTA',
    });

    // Registrar saldo acumulado de 250,000 en la cuenta puente CIP 1.2.01.009
    await finance.postJournalEntry(ctx, {
      postingDate: '2026-11-19',
      memo: 'Acumulación costos obra en curso CAPEX',
      lines: [
        { accountCode: '1.2.01.009', debitLC: '250000', creditLC: '0', debitSC: '33.11', creditSC: '0' },
        { accountCode: '1.1.01.001', debitLC: '0', creditLC: '250000', debitSC: '0', creditSC: '33.11' },
      ],
    });

    const capProj = (await prj.createOrUpdateProject(ctx, {
      name: 'Construcción Nave CAPEX',
      projectType: 'INTERNAL',
      billingModel: 'NON_BILLABLE',
      financialProjectCode: 'PRJ-CAP-99',
      targetFixedAssetId: targetAsset.assetId,
      cipClearingAcctCode: '1.2.01.009',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
      plannedCostLc: '250000',
      actualGlExpenseLc: '250000',
      completionCalcMode: 'MANUAL',
    })) as { project_id: number };

    const capRes = await prj.capitalizeProjectToFixedAsset(ctx, Number(capProj.project_id), {
      postingDate: '2026-11-30',
    });
    expect(capRes.cipCapitalizedLc).toBe('250000.00');

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const afRes = await client.query(
        `SELECT status FROM fa_assets WHERE company_id = $1 AND asset_id = $2`,
        [ctx.companyId, targetAsset.assetId]
      );
      expect(afRes.rows[0].status).toBe('ACTIVE');

      const fvRes = await client.query(
        `SELECT acquisition_fy_lc FROM fa_asset_fiscal_values WHERE company_id = $1 AND asset_id = $2`,
        [ctx.companyId, targetAsset.assetId]
      );
      expect(Number(fvRes.rows[0].acquisition_fy_lc)).toBe(250000);

      const cipBal = await client.query(
        `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.2.01.009'`,
        [ctx.companyId]
      );
      expect(Number(cipBal.rows[0].balance_lc)).toBe(0);

      const prjChk = await client.query(
        `SELECT status, is_capitalized_to_fa FROM prj_projects WHERE company_id = $1 AND project_id = $2`,
        [ctx.companyId, capProj.project_id]
      );
      expect(prjChk.rows[0].status).toBe('FINISHED');
      expect(Boolean(prjChk.rows[0].is_capitalized_to_fa)).toBe(true);
    });
  });

  it('7. Bloquea el cierre del proyecto con asuntos abiertos y permite cerrar tras resolverlos', async () => {
    const { ctx } = await seedProjectCompany('CLOSE');

    const proj = (await prj.createOrUpdateProject(ctx, {
      name: 'Proyecto Control de Cierre',
      projectType: 'INTERNAL',
      billingModel: 'NON_BILLABLE',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
      stages: [
        {
          stageOrder: 1,
          description: 'Única Etapa',
          startDate: '2026-11-01',
          closeDate: '2026-11-30',
          isFinished: true,
        },
      ],
    })) as { project_id: number; stages: Array<{ stage_id: number }> };
    const pid = Number(proj.project_id);
    const sid = Number(proj.stages[0].stage_id);

    const issue = (await prj.upsertOpenIssue(ctx, pid, sid, {
      priority: 'HIGH',
      remarks: 'Pendiente firma de conformidad final',
      isClosed: false,
    })) as { issue_id: number };

    await expect(
      prj.createOrUpdateProject(ctx, {
        projectId: pid,
        name: 'Proyecto Control de Cierre',
        status: 'FINISHED',
        startDate: '2026-11-01',
        dueDate: '2026-12-31',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'PRJ_OPEN_SUBITEMS_EXIST',
    });

    await prj.upsertOpenIssue(ctx, pid, sid, {
      issueId: Number(issue.issue_id),
      remarks: 'Conformidad recibida y archivada',
      solution: 'Acta firmada por gerencia',
      isClosed: true,
    });

    const closed = (await prj.createOrUpdateProject(ctx, {
      projectId: pid,
      name: 'Proyecto Control de Cierre',
      status: 'FINISHED',
      startDate: '2026-11-01',
      dueDate: '2026-12-31',
    })) as { status: string };
    expect(closed.status).toBe('FINISHED');
  });
});
