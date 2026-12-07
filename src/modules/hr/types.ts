// ============================================================================
// SITTO ERP — MÓDULO RR. HH. OPERATIVO (HCM)
// Legajos digitales con PII protegida por RBAC de campo, asistencia híbrida
// L–V, solicitudes de vacaciones/permisos con Workflow SoD y pre-liquidación
// operativa de horas (sin emisión tributaria ni pasarela bancaria).
// ============================================================================

import type {
  BranchId,
  CostCenterId,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type HrWorkModality =
  | 'OFICINA_PROPIA'
  | 'ESPACIO_ALIADO'
  | 'REMOTO'
  | 'CAMPO';

export type WorkDayKey = 'LUN' | 'MAR' | 'MIE' | 'JUE' | 'VIE';

export type WeeklyModalitySchedule = Record<WorkDayKey, HrWorkModality>;

export interface EmployeeProfileRecord extends VersionedTenantEntity {
  userId: UserId;
  employeeCode: string;
  fullName: string;
  jobTitle: string;
  department: string;
  branchId?: BranchId;
  costCenterId?: CostCenterId;
  teamId?: string;
  managerUserId?: UserId;
  hireDateIso: string; // YYYY-MM-DD
  weeklySchedule: WeeklyModalitySchedule;
  status: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE';

  // Campos sensibles (PII / Compensación): protegidos por RBAC a nivel de campo
  documentNumberOpt?: string;
  monthlySalaryPyg?: MinorUnitAmount;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  /** Referencia administrativa para liquidación manual (cero débito/pasarela). */
  bankNoteManualOpt?: string;
}

export interface EmployeeProfileView extends EmployeeProfileRecord {
  /** Indica si los campos sensibles PII/salariales fueron redactados para el actor actual. */
  piiRedacted: boolean;
}

export interface AttendanceLogRecord extends VersionedTenantEntity {
  employeeId: string;
  userId: UserId;
  workDateIso: string; // YYYY-MM-DD
  modality: HrWorkModality;
  locationLabel?: string;
  checkInUtc: string;
  checkOutUtc: string | null;
  workedMinutes: number;
  notes?: string;
}

export type LeaveType =
  | 'VACACIONES'
  | 'PERMISO_PERSONAL'
  | 'REPOSO_MEDICO'
  | 'CAPACITACION'
  | 'LICENCIA_SIN_GOCE';

export type LeaveRequestStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export interface LeaveRequestRecord extends VersionedTenantEntity {
  documentNumber: string; // Ej: AUS-2026-000001
  employeeId: string;
  requesterUserId: UserId;
  branchId?: BranchId;
  teamId?: string;
  leaveType: LeaveType;
  startDateIso: string; // YYYY-MM-DD
  endDateIso: string;   // YYYY-MM-DD
  businessDays: number;
  reason: string;
  status: LeaveRequestStatus;
  approvalRequestId: string;
  decidedByUserId: UserId | null;
  decisionNote: string | null;
  decidedAtUtc: string | null;
}

export interface EmployeeHoursPrePayrollRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  daysAttended: number;
  totalWorkedMinutes: number;
  totalWorkedHours: number;
  approvedLeaveDays: number;
  openCheckIns: number;
}
