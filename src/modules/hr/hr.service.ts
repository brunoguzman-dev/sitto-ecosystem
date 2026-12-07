// ============================================================================
// SITTO ERP — SERVICIO DE RR. HH. OPERATIVO (LEGAJOS PII, ASISTENCIA Y AUSENCIAS)
// ============================================================================

import {
  ApprovalWorkflowService,
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  resolveCorrelativeCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
} from '@/erp/kernel';
import type {
  AttendanceLogRecord,
  EmployeeHoursPrePayrollRow,
  EmployeeProfileRecord,
  EmployeeProfileView,
  HrWorkModality,
  LeaveRequestRecord,
  LeaveType,
  WeeklyModalitySchedule,
} from './types';

const DEFAULT_WEEKLY_SCHEDULE: WeeklyModalitySchedule = {
  LUN: 'OFICINA_PROPIA',
  MAR: 'ESPACIO_ALIADO',
  MIE: 'REMOTO',
  JUE: 'OFICINA_PROPIA',
  VIE: 'REMOTO',
};

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed);
}

function countBusinessDays(startIso: string, endIso: string): number {
  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  let days = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      days += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return Math.max(1, days);
}

function datesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

function canViewSensitiveHrPii(
  actor: ErpActorContext,
  targetUserId: string
): boolean {
  if (actor.userId === targetUserId) return true;
  return (
    actor.roleCodes.includes('SUPER_ADMIN') ||
    actor.roleCodes.includes('ERP_ADMIN') ||
    actor.roleCodes.includes('FINANCE_CONTROLLER')
  );
}

function projectEmployeeForActor(
  actor: ErpActorContext,
  emp: EmployeeProfileRecord
): EmployeeProfileView {
  if (canViewSensitiveHrPii(actor, emp.userId)) {
    return { ...emp, piiRedacted: false };
  }
  return {
    ...emp,
    documentNumberOpt: undefined,
    monthlySalaryPyg: undefined,
    emergencyContactName: undefined,
    emergencyContactPhone: undefined,
    bankNoteManualOpt: undefined,
    piiRedacted: true,
  };
}

export class HrOperationsService {
  private readonly audit: AuditLedgerService;
  private readonly sequences: DocumentSequenceService;
  private readonly approvals: ApprovalWorkflowService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
    this.approvals = new ApprovalWorkflowService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
  }

  // --------------------------------------------------------------------------
  // 1. LEGAJOS DIGITALES DE PERSONAL (CON PROTECCIÓN PII POR RBAC DE CAMPO)
  // --------------------------------------------------------------------------

  async createEmployeeProfile(params: {
    actor: ErpActorContext;
    userId: string;
    employeeCode?: string;
    fullName: string;
    jobTitle: string;
    department: string;
    branchId?: string;
    costCenterId?: string;
    teamId?: string;
    managerUserId?: string;
    hireDateIso?: string;
    weeklySchedule?: Partial<WeeklyModalitySchedule>;
    documentNumberOpt?: string;
    monthlySalaryPyg?: MinorUnitAmount;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    bankNoteManualOpt?: string;
  }): Promise<EmployeeProfileRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'HR_OPERATIONS');

    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'HR_OPERATIONS',
      resource: 'employee_profile',
      action: 'create',
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para crear legajos de personal.');
    }

    if (params.fullName.trim().length < 2) {
      throw new Error('El nombre completo del colaborador es obligatorio.');
    }
    if (params.jobTitle.trim().length < 2) {
      throw new Error('El cargo o rol laboral es obligatorio.');
    }

    const hireDateIso = params.hireDateIso ?? new Date().toISOString().slice(0, 10);
    if (!isValidIsoDate(hireDateIso)) {
      throw new Error('La fecha de ingreso debe usar formato YYYY-MM-DD.');
    }

    if (params.monthlySalaryPyg !== undefined) {
      assertSafeMinorAmount(params.monthlySalaryPyg, 'Salario base mensual (PYG)');
      if (params.monthlySalaryPyg < 0) {
        throw new Error('El salario mensual no puede ser negativo.');
      }
    }

    const col = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
    const existing = await col.listByTenant(params.actor.tenantId);
    const employeeCode = resolveCorrelativeCode(
      existing.map((e) => e.employeeCode),
      params.employeeCode,
      'EMP',
      3,
      'El código de legajo'
    );
    if (existing.some((e) => e.employeeCode === employeeCode)) {
      throw new Error(`Ya existe un legajo con código ${employeeCode}.`);
    }
    if (existing.some((e) => e.userId === params.userId)) {
      throw new Error('Este usuario ya posee un legajo activo en la empresa.');
    }

    const nowUtc = new Date().toISOString();
    const weeklySchedule: WeeklyModalitySchedule = {
      ...DEFAULT_WEEKLY_SCHEDULE,
      ...(params.weeklySchedule ?? {}),
    };

    return this.driver.runInTransaction(async () => {
      const record = await col.insert({
        id: generateSecureId('emp'),
        tenantId: params.actor.tenantId,
        userId: params.userId,
        employeeCode,
        fullName: params.fullName.trim(),
        jobTitle: params.jobTitle.trim(),
        department: params.department.trim() || 'Operaciones',
        branchId: params.branchId,
        costCenterId: params.costCenterId,
        teamId: params.teamId,
        managerUserId: params.managerUserId,
        hireDateIso,
        weeklySchedule,
        status: 'ACTIVE',
        documentNumberOpt: params.documentNumberOpt?.trim() || undefined,
        monthlySalaryPyg: params.monthlySalaryPyg,
        emergencyContactName: params.emergencyContactName?.trim() || undefined,
        emergencyContactPhone: params.emergencyContactPhone?.trim() || undefined,
        bankNoteManualOpt: params.bankNoteManualOpt?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'HR_OPERATIONS',
        entityType: 'EMPLOYEE_PROFILE',
        entityId: record.id,
        action: 'CREATE_EMPLOYEE_PROFILE',
        // Redactamos datos PII/salariales en el log plano de auditoría
        after: {
          id: record.id,
          employeeCode: record.employeeCode,
          fullName: record.fullName,
          jobTitle: record.jobTitle,
          department: record.department,
          status: record.status,
          hasSensitivePiiStored: Boolean(
            record.monthlySalaryPyg !== undefined || record.documentNumberOpt
          ),
        },
      });

      return record;
    });
  }

  async listEmployeeProfiles(actor: ErpActorContext): Promise<EmployeeProfileView[]> {
    const col = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
    const all = await col.listByTenant(actor.tenantId);
    return all
      .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
      .map((emp) => projectEmployeeForActor(actor, emp));
  }

  async getEmployeeProfile(
    actor: ErpActorContext,
    employeeId: string
  ): Promise<EmployeeProfileView | null> {
    const col = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
    const found = await col.findById(actor.tenantId, employeeId);
    if (!found) return null;
    return projectEmployeeForActor(actor, found);
  }

  // --------------------------------------------------------------------------
  // 2. CONTROL DE ASISTENCIA Y MODALIDAD HÍBRIDA
  // --------------------------------------------------------------------------

  async checkInAttendance(params: {
    actor: ErpActorContext;
    employeeId: string;
    modality: HrWorkModality;
    locationLabel?: string;
    notes?: string;
    nowUtc?: string;
  }): Promise<AttendanceLogRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'HR_OPERATIONS');

    const empCol = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
    const emp = await empCol.findById(params.actor.tenantId, params.employeeId);
    if (!emp || emp.status === 'INACTIVE') {
      throw new Error('Legajo de personal no encontrado o inactivo.');
    }

    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'HR_OPERATIONS',
      resource: 'attendance',
      action: 'create',
      targetOwnerUserId: emp.userId,
      targetTeamId: emp.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para registrar asistencia.');
    }

    const nowUtc = params.nowUtc ?? new Date().toISOString();
    const workDateIso = nowUtc.slice(0, 10);
    const attCol = this.driver.collection<AttendanceLogRecord>('attendance_logs');
    const todayOpen = (await attCol.listByTenant(params.actor.tenantId)).find(
      (a) =>
        a.employeeId === emp.id &&
        a.workDateIso === workDateIso &&
        a.checkOutUtc === null
    );
    if (todayOpen) {
      throw new Error(
        `${emp.fullName} ya tiene una jornada abierta para ${workDateIso}. Registrá primero la salida.`
      );
    }

    return this.driver.runInTransaction(async () => {
      const log = await attCol.insert({
        id: generateSecureId('att'),
        tenantId: params.actor.tenantId,
        employeeId: emp.id,
        userId: emp.userId,
        workDateIso,
        modality: params.modality,
        locationLabel: params.locationLabel?.trim() || undefined,
        checkInUtc: nowUtc,
        checkOutUtc: null,
        workedMinutes: 0,
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'HR_OPERATIONS',
        entityType: 'ATTENDANCE_LOG',
        entityId: log.id,
        action: 'ATTENDANCE_CHECK_IN',
        after: {
          employeeId: log.employeeId,
          workDateIso: log.workDateIso,
          modality: log.modality,
        },
      });

      return log;
    });
  }

  async checkOutAttendance(params: {
    actor: ErpActorContext;
    attendanceId: string;
    notes?: string;
    nowUtc?: string;
  }): Promise<AttendanceLogRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'HR_OPERATIONS');

    const attCol = this.driver.collection<AttendanceLogRecord>('attendance_logs');
    const existing = await attCol.findById(params.actor.tenantId, params.attendanceId);
    if (!existing) {
      throw new Error('Registro de asistencia no encontrado.');
    }
    if (existing.checkOutUtc !== null) {
      throw new Error('Esta jornada ya registró salida.');
    }

    const isSelf = existing.userId === params.actor.userId;
    if (!isSelf) {
      const auth = evaluateErpAuthorization({
        actor: params.actor,
        targetTenantId: params.actor.tenantId,
        module: 'HR_OPERATIONS',
        resource: 'attendance',
        action: 'update',
      });
      if (!auth.allowed) {
        throw new Error(auth.reason ?? 'Sin permisos para cerrar la jornada de otro colaborador.');
      }
    }

    const nowUtc = params.nowUtc ?? new Date().toISOString();
    const diffMs = Date.parse(nowUtc) - Date.parse(existing.checkInUtc);
    if (diffMs < 0) {
      throw new Error('La hora de salida no puede ser anterior al check-in.');
    }
    const workedMinutes = Math.round(diffMs / 60_000);

    return this.driver.runInTransaction(async () => {
      const updated = await attCol.updateWithVersion(
        {
          ...existing,
          checkOutUtc: nowUtc,
          workedMinutes,
          notes: params.notes?.trim() || existing.notes,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'HR_OPERATIONS',
        entityType: 'ATTENDANCE_LOG',
        entityId: updated.id,
        action: 'ATTENDANCE_CHECK_OUT',
        before: { checkOutUtc: null, workedMinutes: 0 },
        after: { checkOutUtc: nowUtc, workedMinutes },
      });

      return updated;
    });
  }

  async listAttendanceLogs(
    tenantId: TenantId,
    filter?: { employeeId?: string; fromDateIso?: string; toDateIso?: string }
  ): Promise<AttendanceLogRecord[]> {
    const col = this.driver.collection<AttendanceLogRecord>('attendance_logs');
    const all = await col.listByTenant(tenantId);
    return all
      .filter((a) => {
        if (filter?.employeeId && a.employeeId !== filter.employeeId) return false;
        if (filter?.fromDateIso && a.workDateIso < filter.fromDateIso) return false;
        if (filter?.toDateIso && a.workDateIso > filter.toDateIso) return false;
        return true;
      })
      .sort((a, b) => b.checkInUtc.localeCompare(a.checkInUtc));
  }

  // --------------------------------------------------------------------------
  // 3. FLUJO DE VACACIONES Y PERMISOS (CONECTADO A APPROVAL WORKFLOW + SoD)
  // --------------------------------------------------------------------------

  async submitLeaveRequest(params: {
    actor: ErpActorContext;
    employeeId: string;
    leaveType: LeaveType;
    startDateIso: string;
    endDateIso: string;
    reason: string;
  }): Promise<LeaveRequestRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'HR_OPERATIONS');

    const empCol = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
    const emp = await empCol.findById(params.actor.tenantId, params.employeeId);
    if (!emp || emp.status === 'INACTIVE') {
      throw new Error('Legajo de personal no encontrado o inactivo.');
    }

    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'HR_OPERATIONS',
      resource: 'leave_request',
      action: 'create',
      targetOwnerUserId: emp.userId,
      targetTeamId: emp.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para registrar esta solicitud de ausencia.');
    }

    if (!isValidIsoDate(params.startDateIso) || !isValidIsoDate(params.endDateIso)) {
      throw new Error('Las fechas de inicio y fin deben usar formato YYYY-MM-DD.');
    }
    if (params.endDateIso < params.startDateIso) {
      throw new Error('La fecha de fin no puede ser anterior a la fecha de inicio.');
    }
    if (params.reason.trim().length < 4) {
      throw new Error('Indicá brevemente el motivo de la solicitud de ausencia.');
    }

    const leaveCol = this.driver.collection<LeaveRequestRecord>('leave_requests');
    const existingLeaves = await leaveCol.listByTenant(params.actor.tenantId);
    const conflict = existingLeaves.find(
      (l) =>
        l.employeeId === emp.id &&
        (l.status === 'PENDING_APPROVAL' || l.status === 'APPROVED') &&
        datesOverlap(l.startDateIso, l.endDateIso, params.startDateIso, params.endDateIso)
    );
    if (conflict) {
      throw new Error(
        `Ya existe una solicitud superpuesta (${conflict.documentNumber}) entre ${conflict.startDateIso} y ${conflict.endDateIso}.`
      );
    }

    const businessDays = countBusinessDays(params.startDateIso, params.endDateIso);
    const nowUtc = new Date().toISOString();
    const year = Number(params.startDateIso.slice(0, 4));

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'LEAVE',
        year
      );
      const leaveId = generateSecureId('lv');

      // En RR.HH. el solicitante JAMÁS puede auto-aprobar sus vacaciones (sodThresholdPyg: 0)
      const approval = await this.approvals.submitForApproval({
        actor: params.actor,
        moduleKey: 'HR_OPERATIONS',
        docType: 'LEAVE',
        resourceName: 'leave_request',
        documentId: leaveId,
        documentNumber,
        amountPyg: 0,
        branchId: emp.branchId,
        teamId: emp.teamId,
        defaultRequiredRoleCode: 'TEAM_LEADER',
        defaultSodThresholdPyg: 0,
      });

      const leave = await leaveCol.insert({
        id: leaveId,
        tenantId: params.actor.tenantId,
        documentNumber,
        employeeId: emp.id,
        requesterUserId: params.actor.userId,
        branchId: emp.branchId,
        teamId: emp.teamId,
        leaveType: params.leaveType,
        startDateIso: params.startDateIso,
        endDateIso: params.endDateIso,
        businessDays,
        reason: params.reason.trim(),
        status: 'PENDING_APPROVAL',
        approvalRequestId: approval.id,
        decidedByUserId: null,
        decisionNote: null,
        decidedAtUtc: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'LEAVE_REQUEST',
        aggregateId: leave.id,
        eventType: 'erp.hr.leave.submitted',
        payload: {
          leaveId: leave.id,
          documentNumber: leave.documentNumber,
          employeeId: emp.id,
          leaveType: leave.leaveType,
          businessDays: leave.businessDays,
        },
      });

      return leave;
    });
  }

  async decideLeaveRequest(params: {
    actor: ErpActorContext;
    leaveRequestId: string;
    decision: 'APPROVED' | 'REJECTED';
    note?: string;
    todayIso?: string;
  }): Promise<LeaveRequestRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'HR_OPERATIONS');

    const leaveCol = this.driver.collection<LeaveRequestRecord>('leave_requests');
    const existing = await leaveCol.findById(params.actor.tenantId, params.leaveRequestId);
    if (!existing) {
      throw new Error('Solicitud de ausencia no encontrada.');
    }
    if (existing.status !== 'PENDING_APPROVAL') {
      throw new Error(`La solicitud ${existing.documentNumber} ya fue procesada (${existing.status}).`);
    }

    const nowUtc = new Date().toISOString();
    const todayIso = params.todayIso ?? nowUtc.slice(0, 10);

    return this.driver.runInTransaction(async () => {
      // Delega RBAC + SoD + Audit Ledger al ApprovalWorkflowService del Kernel
      await this.approvals.decide({
        actor: params.actor,
        requestId: existing.approvalRequestId,
        decision: params.decision,
        note: params.note,
      });

      const updated = await leaveCol.updateWithVersion(
        {
          ...existing,
          status: params.decision,
          decidedByUserId: params.actor.userId,
          decisionNote: params.note?.trim() || null,
          decidedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      // Si se aprueba y cubre la fecha de hoy, reflejar estado ON_LEAVE en el legajo
      if (
        params.decision === 'APPROVED' &&
        existing.startDateIso <= todayIso &&
        existing.endDateIso >= todayIso
      ) {
        const empCol = this.driver.collection<EmployeeProfileRecord>('employee_profiles');
        const emp = await empCol.findById(params.actor.tenantId, existing.employeeId);
        if (emp && emp.status === 'ACTIVE') {
          await empCol.updateWithVersion(
            { ...emp, status: 'ON_LEAVE', updatedAtUtc: nowUtc },
            emp.version
          );
        }
      }

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'LEAVE_REQUEST',
        aggregateId: updated.id,
        eventType:
          params.decision === 'APPROVED'
            ? 'erp.hr.leave.approved'
            : 'erp.hr.leave.rejected',
        payload: {
          leaveId: updated.id,
          documentNumber: updated.documentNumber,
          decidedByUserId: params.actor.userId,
        },
      });

      return updated;
    });
  }

  async listLeaveRequests(
    tenantId: TenantId,
    filter?: { employeeId?: string; status?: LeaveRequestRecord['status'] }
  ): Promise<LeaveRequestRecord[]> {
    const col = this.driver.collection<LeaveRequestRecord>('leave_requests');
    const all = await col.listByTenant(tenantId);
    return all
      .filter((l) => {
        if (filter?.employeeId && l.employeeId !== filter.employeeId) return false;
        if (filter?.status && l.status !== filter.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  // --------------------------------------------------------------------------
  // 4. PRE-LIQUIDACIÓN OPERATIVA DE HORAS Y NOVEDADES (SIN NÓMINA FISCAL)
  // --------------------------------------------------------------------------

  async getHoursSummary(params: {
    actor: ErpActorContext;
    fromDateIso: string;
    toDateIso: string;
  }): Promise<EmployeeHoursPrePayrollRow[]> {
    const [employees, attendance, leaves] = await Promise.all([
      this.listEmployeeProfiles(params.actor),
      this.listAttendanceLogs(params.actor.tenantId, {
        fromDateIso: params.fromDateIso,
        toDateIso: params.toDateIso,
      }),
      this.listLeaveRequests(params.actor.tenantId, { status: 'APPROVED' }),
    ]);

    return employees.map((emp) => {
      const empAtt = attendance.filter((a) => a.employeeId === emp.id);
      const uniqueDates = new Set(empAtt.map((a) => a.workDateIso));
      const totalWorkedMinutes = empAtt.reduce((sum, a) => sum + a.workedMinutes, 0);
      const openCheckIns = empAtt.filter((a) => a.checkOutUtc === null).length;

      const empLeaves = leaves.filter(
        (l) =>
          l.employeeId === emp.id &&
          datesOverlap(l.startDateIso, l.endDateIso, params.fromDateIso, params.toDateIso)
      );
      const approvedLeaveDays = empLeaves.reduce((sum, l) => sum + l.businessDays, 0);

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        department: emp.department,
        daysAttended: uniqueDates.size,
        totalWorkedMinutes,
        totalWorkedHours: Math.round((totalWorkedMinutes / 60) * 100) / 100,
        approvedLeaveDays,
        openCheckIns,
      };
    });
  }
}
