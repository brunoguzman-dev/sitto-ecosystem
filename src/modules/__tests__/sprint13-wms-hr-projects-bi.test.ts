import { describe, expect, it } from 'vitest';
import {
  InMemoryErpDriver,
  collectGrantsForRoleCodes,
  type ErpActorContext,
} from '@/erp/kernel';
import { createSittoErpRuntime } from '@/erp/runtime-services';

function makeActor(
  tenantId: string,
  userId: string,
  roleCode: ErpActorContext['roleCodes'][number]
): ErpActorContext {
  return {
    tenantId,
    userId,
    roleCodes: [roleCode],
    grants: collectGrantsForRoleCodes([roleCode]),
    branchIds: [],
    teamIds: [],
  };
}

describe('Sprint 4 (Roadmap SAP B1) — Gates 08 WMS, 13 RRHH IPS, 14 Proyectos NIIF 15 y 15 BI Copiloto', () => {
  it('verifica WMS (Bins 4 niveles, Lotes FEFO y recall, conteo y bloqueo revalorización), RRHH (organigrama acíclico, PII, timesheets, IPS 16.5%+9%), Proyectos (WBS<=5, DAG, PoC NIIF 15) y BI Sandbox + Balance', async () => {
    const driver = new InMemoryErpDriver();
    const erp = createSittoErpRuntime(driver);

    const reg = await erp.kernel.auth.registerTenantAndAdmin({
      tenantName: 'Ingeniería Alto Paraná S.A.',
      planTier: 'COMERCIAL',
      fullName: 'Valeria Méndez',
      username: 'valeria.coo',
      email: 'valeria@parana.py',
      password: 'Password#Wms26',
    });
    const tenantId = reg.tenant.id;
    const admin = makeActor(tenantId, reg.user.id, 'ERP_ADMIN');
    const colab = makeActor(tenantId, 'usr_colab_op', 'COLLABORATOR');

    await erp.kernel.modules.toggleModule({
      actor: admin,
      moduleKey: 'SITTO_WALLET_INTERNAL',
      enabled: false,
    });
    for (const mod of ['INVENTORY_LOGISTICS', 'ACCOUNTING_INTERNAL'] as const) {
      await erp.kernel.modules.toggleModule({ actor: admin, moduleKey: mod, enabled: true });
    }
    await erp.finance.ensureExtendedChartAccounts(admin);

    // ------------------------------------------------------------------------
    // GATE 08: WMS (Bins, Lotes FEFO, Conteo, Bloqueo cambio método y Reval)
    // ------------------------------------------------------------------------
    const branch = await erp.mdm.createBranch({ actor: admin, name: 'CDE Central', isPrimary: true });
    const wh1 = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Depósito Norte' });
    const wh2 = await erp.mdm.createWarehouse({ actor: admin, branchId: branch.id, name: 'Depósito Sur' });
    const item = await erp.mdm.createItem({
      actor: admin,
      name: 'Reactivo Médico Esteril',
      itemType: 'STOCK_GOOD',
      listPriceMinor: 300_000,
      standardCostMinor: 150_000,
    });
    await erp.inventory.postReceipt({
      actor: admin,
      itemId: item.id,
      warehouseId: wh1.id,
      quantity: 20,
      unitCostMinor: 150_000,
      memo: 'Ingreso lote WMS',
    });

    const bin = await erp.wms.createBinLocation({
      actor: admin,
      warehouseId: wh1.id,
      aisle: 'P1',
      rack: 'R02',
      level: 'N1',
      binCode: 'P1-R02-N1',
    });
    await erp.wms.moveBinStock({
      actor: admin,
      warehouseId: wh1.id,
      binId: bin.id,
      itemId: item.id,
      deltaQty: 10,
    });
    await expect(
      erp.wms.moveBinStock({
        actor: admin,
        warehouseId: wh1.id,
        binId: bin.id,
        itemId: item.id,
        deltaQty: -15,
      })
    ).rejects.toThrow(/INV_INSUFFICIENT_BIN_STOCK/);

    const lotEarly = await erp.wms.registerBatchOrSerial({
      actor: admin,
      trackingType: 'BATCH',
      code: 'LOT-EXP-MAY',
      itemId: item.id,
      warehouseId: wh1.id,
      quantity: 5,
      expiryDateIso: '2026-05-15',
      docRef: 'GRN-01',
      dateIso: '2026-02-01',
    });
    await erp.wms.registerBatchOrSerial({
      actor: admin,
      trackingType: 'BATCH',
      code: 'LOT-EXP-DEC',
      itemId: item.id,
      warehouseId: wh1.id,
      quantity: 10,
      expiryDateIso: '2026-12-20',
      docRef: 'GRN-02',
      dateIso: '2026-02-01',
    });

    const fefoPlan = await erp.wms.selectFefoBatches({
      tenantId,
      itemId: item.id,
      warehouseId: wh1.id,
      neededQty: 7,
    });
    expect(fefoPlan[0].batch.code).toBe('LOT-EXP-MAY');
    expect(fefoPlan[0].takeQty).toBe(5);
    expect(fefoPlan[1].batch.code).toBe('LOT-EXP-DEC');
    expect(fefoPlan[1].takeQty).toBe(2);

    const lockedLot = await erp.wms.registerBatchOrSerial({
      actor: admin,
      trackingType: 'BATCH',
      code: 'LOT-QUAR',
      itemId: item.id,
      warehouseId: wh1.id,
      quantity: 3,
      status: 'NOT_ACCESSIBLE',
      docRef: 'GRN-Q',
      dateIso: '2026-02-02',
    });
    await expect(
      erp.wms.consumeBatchOrSerial({
        actor: admin,
        batchId: lockedLot.id,
        quantity: 1,
        docRef: 'DN-1',
        dateIso: '2026-02-03',
      })
    ).rejects.toThrow(/INV_BATCH_NOT_RELEASED/);

    await expect(
      erp.wms.validateItemMethodChange({ tenantId, itemId: item.id, changeType: 'TRACKING' })
    ).rejects.toThrow(/INV_TRACKING_METHOD_LOCKED/);
    await expect(
      erp.wms.validateItemMethodChange({ tenantId, itemId: item.id, changeType: 'VALUATION' })
    ).rejects.toThrow(/INV_VALUATION_METHOD_LOCKED_STOCK_NOT_ZERO/);

    await erp.wms.createTransferRequestAndExecute({
      actor: admin,
      itemId: item.id,
      fromWarehouseId: wh1.id,
      toWarehouseId: wh2.id,
      quantity: 4,
      memo: 'Reposición Sur',
    });

    const cnt = await erp.wms.postStockCount({
      actor: admin,
      countDateIso: '2026-02-10',
      lines: [{ itemId: item.id, warehouseId: wh1.id, countedQty: 15 }],
    });
    expect(cnt.lines[0].varianceQty).toBe(-1);

    await erp.admin.createPostingPeriod({
      actor: admin,
      periodCode: '2026-01',
      periodName: 'Enero 2026',
      fiscalYear: 2026,
      monthIndex: 1,
      startDateIso: '2026-01-01',
      endDateIso: '2026-01-31',
      status: 'LOCKED',
    });
    await erp.admin.createPostingPeriod({
      actor: admin,
      periodCode: '2026-02',
      periodName: 'Febrero 2026',
      fiscalYear: 2026,
      monthIndex: 2,
      startDateIso: '2026-02-01',
      endDateIso: '2026-02-28',
      status: 'UNLOCKED',
    });
    await expect(
      erp.wms.revalueInventory({
        actor: admin,
        itemId: item.id,
        warehouseId: wh1.id,
        postingDateIso: '2026-01-15',
        newAvgUnitCostMinor: 180_000,
      })
    ).rejects.toThrow(/INV_BACKDATED_REVALUATION_BLOCKED/);

    const pick = await erp.wms.createAndPackPickList({
      actor: admin,
      salesOrderId: 'so_1',
      warehouseId: wh1.id,
      lines: [{ itemId: item.id, binCode: lotEarly.code, qtyToPick: 2 }],
    });
    expect(pick.status).toBe('PACKED');

    // ------------------------------------------------------------------------
    // GATE 13: RRHH AMPLIADO (Ciclo Org, PII Guard, Timesheet 205 y Nómina IPS)
    // ------------------------------------------------------------------------
    const emp1 = await erp.hr.createEmployeeProfile({
      actor: admin,
      userId: 'u_mgr',
      employeeCode: 'E001',
      fullName: 'Gerente Área',
      jobTitle: 'Gerente',
      department: 'Operaciones',
      monthlySalaryPyg: 12_000_000,
    });
    const emp2 = await erp.hr.createEmployeeProfile({
      actor: admin,
      userId: 'u_ana',
      employeeCode: 'E002',
      fullName: 'Analista Sr',
      jobTitle: 'Analista',
      department: 'Operaciones',
      monthlySalaryPyg: 6_000_000,
    });
    await erp.hrAdvanced.setEmployeeManager({ actor: admin, employeeId: emp2.id, managerUserId: emp1.userId });
    await expect(
      erp.hrAdvanced.setEmployeeManager({ actor: admin, employeeId: emp1.id, managerUserId: emp2.userId })
    ).rejects.toThrow(/HR_ORG_CHART_CYCLE_DETECTED/);

    await expect(
      erp.hrAdvanced.getEmployeeCompensation({ actor: colab, employeeId: emp1.id })
    ).rejects.toThrow(/HR_RESTRICTED_FIELD_QUERY/);

    await erp.hrAdvanced.logTimesheet({
      actor: admin,
      employeeId: emp2.id,
      dateIso: '2026-02-12',
      startHour: '09:00',
      endHour: '12:00',
      activityMemo: 'Diseño módulo WMS',
    });
    await expect(
      erp.hrAdvanced.logTimesheet({
        actor: admin,
        employeeId: emp2.id,
        dateIso: '2026-02-12',
        startHour: '11:00',
        endHour: '14:00',
        activityMemo: 'Solapado',
      })
    ).rejects.toThrow(/HR_TIMESHEET_TIME_OVERLAP/);

    // Nómina IPS: salario 10.000.000 -> IPS 9% (900.000) -> neto 9.100.000 + IPS patronal 16.5% (1.650.000)
    await expect(
      erp.hrAdvanced.postPayrollBatch({
        actor: admin,
        periodYearMonth: '2026-02',
        postingDateIso: '2026-02-28',
        lines: [
          {
            employeeId: emp1.id,
            employeeName: emp1.fullName,
            grossSalaryMinor: 10_000_000,
            netPayableMinor: 9_999_999,
          },
        ],
      })
    ).rejects.toThrow(/HR_PAYROLL_EMPLOYEE_UNBALANCED/);

    const payrollRes = await erp.hrAdvanced.postPayrollBatch({
      actor: admin,
      periodYearMonth: '2026-02',
      postingDateIso: '2026-02-28',
      lines: [
        {
          employeeId: emp1.id,
          employeeName: emp1.fullName,
          grossSalaryMinor: 10_000_000,
          netPayableMinor: 9_100_000,
        },
      ],
    });
    expect(payrollRes.batch.totalIpsEmployerMinor).toBe(1_650_000);
    expect(payrollRes.batch.totalIpsEmployeeMinor).toBe(900_000);

    // ------------------------------------------------------------------------
    // GATE 14: PROYECTOS WBS, DAG ETAPAS, BILLING Y NIIF 15 POC
    // ------------------------------------------------------------------------
    const prj = await erp.projects.createWbsProject({
      actor: admin,
      projectCode: 'WBS-01',
      name: 'Planta Industrial Fase 1',
      contractValueMinor: 50_000_000,
      budgetedTotalCostMinor: 40_000_000,
      billableItems: [{ itemId: 'h1', description: 'Hito Ingeniería Básica', amountMinor: 10_000_000 }],
    });

    await expect(
      erp.projects.addProjectStages({
        actor: admin,
        projectId: prj.id,
        stages: [
          { stageId: 'A', name: 'Fase A', dependsOnStageIds: ['B'], plannedCostMinor: 100, actualCostMinor: 0, percentComplete: 0, status: 'OPEN' },
          { stageId: 'B', name: 'Fase B', dependsOnStageIds: ['A'], plannedCostMinor: 100, actualCostMinor: 0, percentComplete: 0, status: 'OPEN' },
        ],
      })
    ).rejects.toThrow(/PRJ_CIRCULAR_STAGE_DEPENDENCY/);

    await erp.projects.recordProjectCostAndProgress({
      actor: admin,
      projectId: prj.id,
      additionalCostMinor: 20_000_000, // 50% de 40M costo
    });
    const pocRes = await erp.projects.recognizeRevenueNiif15({
      actor: admin,
      projectId: prj.id,
      postingDateIso: '2026-02-25',
    });
    expect(pocRes.incrementalRevenueMinor).toBe(25_000_000); // 50% de 50M contrato

    await erp.projects.billProjectItems({
      actor: admin,
      projectId: prj.id,
      itemIds: ['h1'],
      postingDateIso: '2026-02-26',
    });
    await expect(
      erp.projects.billProjectItems({
        actor: admin,
        projectId: prj.id,
        itemIds: ['h1'],
        postingDateIso: '2026-02-26',
      })
    ).rejects.toThrow(/PRJ_ITEM_ALREADY_BILLED/);

    // ------------------------------------------------------------------------
    // GATE 15: BI SANDBOXED QUERY, ESTADOS FINANCIEROS Y COPILOTO IA
    // ------------------------------------------------------------------------
    await expect(
      erp.biAdvanced.executeSandboxedQuery({
        actor: admin,
        table: 'journal_entries',
        sqlStatement: 'DELETE FROM journal_entries',
      })
    ).rejects.toThrow(/RPT_SQL_MUTATION_FORBIDDEN/);

    const biAnalyst: ErpActorContext = {
      ...colab,
      grants: [
        ...colab.grants,
        { module: 'ANALYTICS_BI', resource: '*', actions: ['read'], scope: 'TENANT' },
      ],
    };
    await expect(
      erp.biAdvanced.executeSandboxedQuery({
        actor: biAnalyst,
        table: 'hr_payroll_batches',
        sqlStatement: 'SELECT * FROM hr_payroll_batches',
      })
    ).rejects.toThrow(/RPT_CONFIDENTIAL_DATA_DENIED/);

    const safeQ = await erp.biAdvanced.executeSandboxedQuery({
      actor: admin,
      table: 'journal_entries',
      sqlStatement: 'SELECT entryNumber, postingDateIso FROM journal_entries',
      selectFields: ['entryNumber', 'postingDateIso'],
    });
    expect(safeQ.rowCount).toBeGreaterThanOrEqual(4);

    const fs = await erp.biAdvanced.getFinancialStatements({
      tenantId,
      asOfDateIso: '2026-12-31',
    });
    expect(fs.balanceSheet.balanceEquationHolds).toBe(true);

    const copilot = await erp.biAdvanced.askAnalyticalCopilot({
      actor: admin,
      question: '¿Cómo cierra el balance general actual?',
      asOfDateIso: '2026-12-31',
    });
    expect(copilot.metrics.length).toBeGreaterThanOrEqual(4);

    const tb = await erp.accounting.getTrialBalance(tenantId, 'PYG');
    expect(tb.balanced).toBe(true);
  });
});
