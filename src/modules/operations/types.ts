// ============================================================================
// SITTO ERP — MÓDULO DE OPERACIONES, PROYECTOS (OKRs), KANBAN WIP=1 Y DMS
// Combina gestión de proyectos ERP (SAP PS: imputación de horas/costos a
// Centros de Costo) con la metodología operativa +Sitto (Sesiones multicadencia,
// Kanban WIP=1, dependencias acíclicas, bloqueos SLA >45m, chats y DMS).
// ============================================================================

import type {
  BranchId,
  CostCenterId,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type ObjectiveProjectStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'CANCELLED';

export interface ObjectiveProjectRecord extends VersionedTenantEntity {
  code: string; // PRJ-2026-000001
  title: string;
  description?: string;
  costCenterId?: CostCenterId;
  branchId?: BranchId;
  teamId?: string;
  ownerUserId: UserId;
  targetMetricLabel?: string;
  targetValue: number;
  currentValue: number;
  budgetPyg: MinorUnitAmount;
  estimatedHours: number;
  loggedMinutes: number;
  startDateIso: string;
  dueDateIso?: string;
  status: ObjectiveProjectStatus;
}

export type SessionCadence =
  | 'DIARIA'
  | 'SEMANAL'
  | 'QUINCENAL'
  | 'MENSUAL'
  | 'SPRINT';

export type SessionModality =
  | 'OFICINA_PROPIA'
  | 'ESPACIO_ALIADO'
  | 'REMOTO'
  | 'HIBRIDO';

export type WorkSessionStatus =
  | 'PLANNED'
  | 'ACTIVE'
  | 'PAUSED'
  | 'CLOSED'
  | 'CANCELLED';

export interface WorkSessionRecord extends VersionedTenantEntity {
  objectiveId?: string;
  teamId?: string;
  costCenterId?: CostCenterId;
  title: string;
  cadence: SessionCadence;
  modality: SessionModality;
  workspaceLabel: string;
  scheduledDateIso: string;
  startTimeLabel: string;
  endTimeLabel: string;
  authorizedBudgetPyg: MinorUnitAmount;
  participantUserIds: UserId[];
  status: WorkSessionStatus;
  startedAtUtc: string | null;
  closedAtUtc: string | null;
  rolloverCount: number;
}

export type TaskStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'BLOCKED'
  | 'COMPLETED'
  | 'CANCELLED';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface TaskChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface OperationalTaskRecord extends VersionedTenantEntity {
  taskNumber: string; // TSK-2026-000001
  objectiveId?: string;
  sessionId?: string;
  teamId?: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  assigneeUserId: UserId | null;
  dependsOnTaskIds: string[];
  checklist: TaskChecklistItem[];
  estimatedMinutes: number;
  loggedMinutes: number;
  startedAtUtc: string | null;
  blockedAtUtc: string | null;
  blockReason: string | null;
  slaThresholdMinutes: number;
  completedAtUtc: string | null;
  deliverableApprovedByUserId: UserId | null;
  deliverableApprovedAtUtc: string | null;
}

export interface TaskMessageRecord extends VersionedTenantEntity {
  taskId: string;
  senderUserId: UserId;
  senderName: string;
  body: string;
  attachmentDocumentIds: string[];
}

export type DmsLinkedEntityType = 'OBJECTIVE' | 'SESSION' | 'TASK' | 'PARTNER';

export interface DmsDocumentRecord extends VersionedTenantEntity {
  linkedEntityType: DmsLinkedEntityType;
  linkedEntityId: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storageKey: string;
  documentVersion: number;
  uploadedByUserId: UserId;
  notes?: string;
}

export interface SlaEscalationAlert {
  taskId: string;
  taskNumber: string;
  title: string;
  assigneeUserId: UserId | null;
  blockedMinutes: number;
  slaThresholdMinutes: number;
  severity: 'WARNING' | 'CRITICAL';
  blockReason: string;
}

export interface OperationsSummarySnapshot {
  activeProjects: number;
  activeSessions: number;
  totalTasks: number;
  inProgressTasks: number;
  blockedTasks: number;
  completedTasks: number;
  slaBreachesCount: number;
  totalLoggedHours: number;
  documentsCount: number;
}
