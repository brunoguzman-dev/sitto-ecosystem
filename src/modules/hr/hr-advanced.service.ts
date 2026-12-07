// ============================================================================
// SITTO ERP — MÓDULO 13: SERVICIO RRHH AMPLIADO Y NÓMINA IPS (GATE 13)
// ============================================================================

import {
  AuditLedgerService,
  ErpDecimal,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type TenantId,
  type UniversalJournalLineInput,
} from '@/erp/kernel';
import { AccountingService, FinanceAdvancedService, type JournalEntryRecord } from '@/modules/accounting';
import type { EmployeeProfileRecord, LeaveRequestRecord } from './types';
import type {
  HrPayrollBatchRecord,
  HrTimeSheetRecord,
  PayrollEmployeeLineInput,
} from './hr-advanced.types';

function toMinutes(hhMm: string): number {
  const [h, m] = hhMm.split(':').map((n) => Number(n));
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error(`Formato horario inválido '${hhMm}' (use HH:mm).`);
  }
  return h * 60 + m;
}

function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return !(aEnd < bStart || aStart > bEnd);
}

function daysInclusive(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso}T00:00:00Z`);
  const e = Date.parse(`${endIso}T00:00:00Z`);
  return Math.max(1, Math.floor((e - s) / 86_400_000) + 1);
}

export class HrAdvancedService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'HR_OPERATIONS');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'HR_OPERATIONS',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización RRHH (${resource}:${action}).`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. ORGANIGRAMA SIN CICLOS Y PRIVACIDAD PII / COMPENSACIÓN
  // --------------------------------------------------------------------------

  async setEmployeeManager(params: {
    actor: ErpActorContext;
    employeeId: string;
    managerUserId: string | null;
  }): Promise<EmployeeProfileRecord> {
    await this.assertAuthorized(params.actor, 'org_chart', 'update');
    const col = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
    const all = await col.listByTenant(params.actor.tenantId);
    const byId = new Map(all.map((e) => [e.id, e]));
    const byUserId = new Map(all.map((e) => [e.userId, e]));

    const target = byId.get(params.employeeId);
    if (!target) throw new Error('Legajo de empleado no encontrado.');

    if (params.managerUserId) {
      if (params.managerUserId === target.userId) {
        throw new Error('HR_ORG_CHART_CYCLE_DETECTED: Un colaborador no puede ser su propio superior.');
      }
      // DFS ascendente para impedir ciclos A -> B -> C -> A
      let cursorUser: string | undefined = params.managerUserId;
      const visited = new Set<string>([target.userId]);
      while (cursorUser) {
        if (visited.has(cursorUser)) {
          throw new Error(
            'HR_ORG_CHART_CYCLE_DETECTED: La asignación genera una referencia circular en el organigrama.'
          );
        }
        visited.add(cursorUser);
        const mgr = byUserId.get(cursorUser);
        cursorUser = mgr?.managerUserId;
      }
    }

    return col.updateWithVersion(
      {
        ...target,
        managerUserId: params.managerUserId ?? undefined,
        updatedAtUtc: new Date().toISOString(),
      },
      target.version
    );
  }

  async getSubordinateUserIds(tenantId: TenantId, managerUserId: string): Promise<string[]> {
    const all = await this.driver
      .collection<EmployeeProfileRecord>('employee_profiles')
      .listByTenant(tenantId);
    const result: string[] = [];
    const queue = [managerUserId];
    const seen = new Set<string>([managerUserId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const emp of all) {
        if (emp.managerUserId === cur && !seen.has(emp.userId)) {
          seen.add(emp.userId);
          result.push(emp.userId);
          queue.push(emp.userId);
        }
      }
    }
    return result;
  }

  async getEmployeeCompensation(params: {
    actor: ErpActorContext;
    employeeId: string;
  }): Promise<{ employeeId: string; monthlySalaryPyg: number; documentNumberOpt?: string }> {
    const allowed = params.actor.roleCodes.some(
      (r) => r === 'SUPER_ADMIN' || r === 'ERP_ADMIN' || r === 'FINANCE_CONTROLLER'
    );
    if (!allowed) {
      throw new Error(
        'HR_RESTRICTED_FIELD_QUERY: Consulta de salario / PII restringida a Administración o Controller Financiero.'
      );
    }
    const emp = await this.driver
      .collection<EmployeeProfileRecord>('employee_profiles')
      .findById(params.actor.tenantId, params.employeeId);
    if (!emp) throw new Error('Legajo no encontrado.');
    return {
      employeeId: emp.id,
      monthlySalaryPyg: emp.monthlySalaryPyg ?? 0,
      documentNumberOpt: emp.documentNumberOpt,
    };
  }

  // --------------------------------------------------------------------------
  // 2. VALIDACIÓN ESTRICTA DE AUSENCIAS / VACACIONES Y HOJAS DE HORAS (OBJ 205)
  // --------------------------------------------------------------------------

  async validateAbsenceRequest(params: {
    tenantId: TenantId;
    employeeId: string;
    startDateIso: string;
    endDateIso: string;
    annualVacationQuotaDays?: number;
  }): Promise<void> {
    if (params.startDateIso > params.endDateIso) {
      throw new Error('Rango de fechas de ausencia inválido.');
    }
    const existing = await this.driver
      .collection<LeaveRequestRecord>('leave_requests')
      .listByTenant(params.tenantId);

    const mine = existing.filter(
      (l) => l.employeeId === params.employeeId && l.status !== 'REJECTED' && l.status !== 'CANCELLED'
    );

    let usedDays = 0;
    for (const l of mine) {
      if (datesOverlap(l.startDateIso, l.endDateIso, params.startDateIso, params.endDateIso)) {
        throw new Error(
          `HR_ABSENCE_DATE_OVERLAP: Las fechas ${params.startDateIso}..${params.endDateIso} se solapan con la solicitud ${l.documentNumber}.`
        );
      }
      if (l.leaveType === 'VACACIONES') {
        usedDays += daysInclusive(l.startDateIso, l.endDateIso);
      }
    }

    const quota = params.annualVacationQuotaDays ?? 18;
    const requestedDays = daysInclusive(params.startDateIso, params.endDateIso);
    if (usedDays + requestedDays > quota) {
      throw new Error(
        `HR_INSUFFICIENT_VACATION_BALANCE: Días solicitados (${requestedDays}) + usados (${usedDays}) exceden cupo (${quota}).`
      );
    }
  }

  async logTimesheet(params: {
    actor: ErpActorContext;
    employeeId: string;
    dateIso: string;
    startHour: string;
    endHour: string;
    projectCode?: string;
    billable?: boolean;
    activityMemo: string;
  }): Promise<HrTimeSheetRecord> {
    await this.assertAuthorized(params.actor, 'timesheet', 'create');
    const startMin = toMinutes(params.startHour);
    const endMin = toMinutes(params.endHour);
    if (endMin <= startMin) {
      throw new Error('La hora de fin debe ser posterior a la hora de inicio.');
    }

    const col = this.driver.collection<HrTimeSheetRecord>('hr_timesheets');
    const existing = await col.listByTenant(params.actor.tenantId);
    for (const ts of existing) {
      if (ts.employeeId !== params.employeeId || ts.dateIso !== params.dateIso) continue;
      const exS = toMinutes(ts.startHour);
      const exE = toMinutes(ts.endHour);
      if (startMin < exE && endMin > exS) {
        throw new Error(
          `HR_TIMESHEET_TIME_OVERLAP: El bloque ${params.startHour}-${params.endHour} se solapa con ${ts.sheetNumber} (${ts.startHour}-${ts.endHour}).`
        );
      }
    }

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('hts'),
      tenantId: params.actor.tenantId,
      sheetNumber: `HRH-${params.dateIso.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: 205,
      employeeId: params.employeeId,
      userId: params.actor.userId,
      dateIso: params.dateIso,
      startHour: params.startHour,
      endHour: params.endHour,
      durationHours: Number(((endMin - startMin) / 60).toFixed(2)),
      projectCode: params.projectCode?.trim(),
      billable: params.billable ?? true,
      activityMemo: params.activityMemo.trim(),
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async listTimesheets(tenantId: TenantId): Promise<HrTimeSheetRecord[]> {
    return this.driver.collection<HrTimeSheetRecord>('hr_timesheets').listByTenant(tenantId);
  }

  // --------------------------------------------------------------------------
  // 3. PUENTE DE NÓMINA PARAGUAY (IPS 16.5% / 9% + AGUINALDO 8.33%)
  // --------------------------------------------------------------------------

  async listPayrollBatches(tenantId: TenantId): Promise<HrPayrollBatchRecord[]> {
    return this.driver
      .collection<HrPayrollBatchRecord>('hr_payroll_batches')
      .listByTenant(tenantId);
  }

  async postPayrollBatch(params: {
    actor: ErpActorContext;
    periodYearMonth: string;
    postingDateIso: string;
    lines: PayrollEmployeeLineInput[];
  }): Promise<{ batch: HrPayrollBatchRecord; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'payroll_bridge', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);
    if (params.lines.length === 0) {
      throw new Error('El lote de nómina requiere al menos un legajo.');
    }

    let totalGross = 0;
    let totalIpsEmp = 0;
    let totalIpsPatronal = 0;
    let totalAguinaldo = 0;
    let totalNet = 0;
    let totalOtherDed = 0;

    for (const l of params.lines) {
      assertSafeMinorAmount(l.grossSalaryMinor, 'Salario bruto');
      const bonuses = l.bonusesMinor ?? 0;
      const otherDed = l.otherDeductionsMinor ?? 0;
      const taxable = l.grossSalaryMinor + bonuses;

      const ipsEmp =
        l.ipsEmployeeMinor ??
        ErpDecimal.fromMinorUnits(taxable, 'PYG', 6)
          .mul(9, 6)
          .div(100, 6)
          .toSafeMinorNumber('PYG', 'HALF_UP');

      const ipsPatronal =
        l.ipsEmployerMinor ??
        ErpDecimal.fromMinorUnits(taxable, 'PYG', 6)
          .mul('16.5', 6)
          .div(100, 6)
          .toSafeMinorNumber('PYG', 'HALF_UP');

      const aguinaldo =
        l.aguinaldoProvisionMinor ??
        ErpDecimal.fromMinorUnits(taxable, 'PYG', 6)
          .div(12, 6)
          .toSafeMinorNumber('PYG', 'HALF_UP');

      if (taxable - ipsEmp - otherDed !== l.netPayableMinor) {
        throw new Error(
          `HR_PAYROLL_EMPLOYEE_UNBALANCED: Neto informado para ${l.employeeName} (${l.netPayableMinor}) no cuadra con Bruto (${taxable}) - IPS (${ipsEmp}) - Otras (${otherDed}).`
        );
      }

      totalGross += taxable;
      totalIpsEmp += ipsEmp;
      totalIpsPatronal += ipsPatronal;
      totalAguinaldo += aguinaldo;
      totalNet += l.netPayableMinor;
      totalOtherDed += otherDed;
    }

    const totalExpenseDebit = totalGross + totalIpsPatronal + totalAguinaldo;
    const totalIpsCredit = totalIpsEmp + totalIpsPatronal;
    const totalRemunCredit = totalNet + totalAguinaldo;

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<HrPayrollBatchRecord>('hr_payroll_batches');
      const existing = await col.listByTenant(params.actor.tenantId);
      const batchNumber = `NOM-${params.periodYearMonth}-${String(existing.length + 1).padStart(3, '0')}`;
      const id = generateSecureId('payb');

      const jeLines: UniversalJournalLineInput[] = [
        {
          accountCode: '5.2.06',
          debitMinor: totalExpenseDebit,
          creditMinor: 0,
          currency: 'PYG',
          memo: `Gasto nómina + IPS 16.5% + Aguinaldo (${params.periodYearMonth})`,
        },
        {
          accountCode: '2.1.06',
          debitMinor: 0,
          creditMinor: totalIpsCredit,
          currency: 'PYG',
          memo: 'IPS Obrero (9%) + Patronal (16.5%) por Pagar',
        },
        {
          accountCode: '2.1.07',
          debitMinor: 0,
          creditMinor: totalRemunCredit,
          currency: 'PYG',
          memo: 'Sueldos Netos + Provisión Aguinaldo por Pagar',
        },
      ];
      if (totalOtherDed > 0) {
        jeLines.push({
          accountCode: '2.1.02',
          debitMinor: 0,
          creditMinor: totalOtherDed,
          currency: 'PYG',
          memo: 'Otras retenciones de nómina',
        });
      }

      const journalEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'PAYROLL',
        sourceDocId: id,
        memo: `Puente Nómina ${batchNumber} (${params.lines.length} colaboradores)`,
        lines: jeLines,
      });

      const nowUtc = new Date().toISOString();
      const batch = await col.insert({
        id,
        tenantId: params.actor.tenantId,
        batchNumber,
        periodYearMonth: params.periodYearMonth,
        postingDateIso: params.postingDateIso,
        currency: 'PYG',
        totalGrossAndBonusesMinor: totalGross,
        totalIpsEmployeeMinor: totalIpsEmp,
        totalIpsEmployerMinor: totalIpsPatronal,
        totalAguinaldoMinor: totalAguinaldo,
        totalNetPayableMinor: totalNet,
        linesCount: params.lines.length,
        journalEntryId: journalEntry.id,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'HR_PAYROLL_BATCH',
        aggregateId: batch.id,
        eventType: 'erp.hr.payroll_posted',
        payload: { batchNumber, totalExpenseDebit },
      });

      return { batch, journalEntry };
    });
  }
}
