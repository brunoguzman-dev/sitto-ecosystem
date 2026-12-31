import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { optimizeRasterMediaBufferServer } from '@/lib/server-media-optimizer';
import { TEXT_LIMITS } from '@/lib/text-limits';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import { recordTaskActivityTx } from '@/modules/workspaces/workspaces-activity-pg.service';
import { createWorkspaceNotifications } from '@/modules/workspaces/workspaces-notifications-pg.service';
import {
  runWorkspacesQuery,
  withWorkspacesTx,
} from '@/modules/workspaces/workspaces-db';
import {
  assertUuid,
  sanitizeProjectColor,
  toDateStr,
  toIso,
  UUID_REGEX,
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-errors';
import {
  encodeTaskCursor,
  type TaskCursorPayload,
} from '@/modules/workspaces/workspaces-http';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  computeProjectPermissions,
  computeStateGroupProgress,
  evaluateWipTransition,
  isAdminOrLeadRole,
  mapStatusToStateGroup,
  resolveEffectiveProjectRole,
  sanitizeLabels,
  sanitizeMilestones,
  SORT_ORDER_GAP,
  validateUploadedAttachmentBinary,
  type AttachmentKind,
  type DueFilter,
  type ProjectMilestoneDto,
  type ProjectPermissionsDto,
  type ProjectRole,
  type ProjectStatus,
  type ProjectVisibility,
  type StateGroup,
  type TaskPriority,
  type TaskStatus,
  type TeamAccessRole,
  type WorkModality,
} from '@/modules/workspaces/workspaces-rbac';
import { assertOrgProjectLimitTx } from '@/modules/workspaces/workspaces-subscriptions-pg.service';
import {
  assertWorkflowTransitionAllowedTx,
  hydrateTaskTypeBadgesMap,
  resolveWorkItemTypeForProjectTx,
  validateTaskCustomPropertiesTx,
  type TaskTypeBadgeDto,
} from '@/modules/workspaces/workspaces-workflow-guard';

export type {
  AttachmentKind,
  DueFilter,
  ProjectMilestoneDto,
  ProjectPermissionsDto,
  ProjectRole,
  ProjectStatus,
  ProjectVisibility,
  TaskPriority,
  TaskStatus,
  TeamAccessRole,
  WorkModality,
};
export type WeeklyDay = 'LUN' | 'MAR' | 'MIE' | 'JUE' | 'VIE' | 'SAB';

export interface ChecklistItemDto {
  id: string;
  text: string;
  done: boolean;
}

export type WeeklyScheduleDto = Partial<Record<WeeklyDay, WorkModality>>;

export interface WorkspaceMemberProfileDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  displayTitle?: string | null;
  bio?: string | null;
  avatarAccent?: string | null;
  skills?: string[];
  especialidad: string;
  area: string;
  equipoNombre: string;
  horarioHabitual: string | null;
}

export interface ProjectMemberDto extends WorkspaceMemberProfileDto {
  projectId: string;
  projectRole: ProjectRole;
  workModality: WorkModality;
  weeklySchedule: WeeklyScheduleDto;
  source?: 'DIRECT' | 'TEAM';
  teamNames?: string[];
  joinedAt: string;
  updatedAt: string;
}

export interface ProjectStateGroupCountsDto {
  backlogCount: number;
  unstartedCount: number;
  startedCount: number;
  completedCount: number;
  cancelledCount: number;
}

export interface ProjectSummaryDto {
  projectId: string;
  orgId: string | null;
  orgName: string | null;
  ownerAccountId: string;
  code: string;
  name: string;
  description: string;
  color: string;
  budgetPyg: number;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  startDate: string | null;
  targetDate: string | null;
  milestones: ProjectMilestoneDto[];
  erpProjectRef: string | null;
  version: number;
  myRole: ProjectRole;
  myModality: WorkModality;
  permissions: ProjectPermissionsDto;
  memberCount: number;
  teamsCount: number;
  taskCount: number;
  doneCount: number;
  blockedCount: number;
  urgentCount: number;
  overdueCount: number;
  subtaskCount: number;
  subtaskDoneCount: number;
  progressPct: number;
  stateGroupCounts?: ProjectStateGroupCountsDto;
  defaultBoardId: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAttachmentDto {
  attachmentId: string;
  taskId: string;
  kind: AttachmentKind;
  title: string;
  url: string;
  mimeType: string | null;
  sizeBytes: number | null;
  originalSizeBytes?: number | null;
  contentEncoding?: 'identity' | 'gzip';
  hasBinaryData: boolean;
  createdBy: string;
  creatorHandle: string | null;
  createdAt: string;
}

export interface TaskCommentDto {
  commentId: string;
  taskId: string;
  authorAccountId: string;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl: string | null;
  body: string;
  parentCommentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAssigneeDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  avatarUrl: string | null;
  workModality?: WorkModality;
}

export interface TaskSubtaskSummaryDto {
  taskId: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string | null;
  assignees: TaskAssigneeDto[];
}

export interface TaskSummaryDto {
  taskId: string;
  projectId: string;
  parentTaskId: string | null;
  boardId: string | null;
  columnId: string | null;
  projectCode?: string;
  projectName?: string;
  projectColor?: string;
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  areaTag: string;
  labels: string[];
  startAt: string | null;
  dueAt: string | null;
  sequenceNum?: number | null;
  sortOrder: number;
  stateGroup: StateGroup;
  position: number;
  version: number;
  checklist: ChecklistItemDto[];
  assignees: TaskAssigneeDto[];
  subtaskCount: number;
  subtaskDoneCount: number;
  subtasks?: TaskSubtaskSummaryDto[];
  attachmentCount: number;
  commentCount: number;
  workItemTypeId?: string | null;
  workItemType?: TaskTypeBadgeDto | null;
  estimatePoints?: number | null;
  customProperties?: Record<string, unknown>;
  isSubscribed?: boolean;
  subscriberCount?: number;
  archivedAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDetailDto extends TaskSummaryDto {
  parentTask: { taskId: string; code: string; title: string } | null;
  subtasks: TaskSummaryDto[];
  columnName: string | null;
  attachments: TaskAttachmentDto[];
  comments: TaskCommentDto[];
  commentsTotalCount?: number;
  commentsHasMore?: boolean;
}

export interface AgileOverviewProjectDto {
  projectId: string;
  code: string;
  name: string;
  color: string;
  orgName: string | null;
  taskCount: number;
  doneCount: number;
  blockedCount: number;
  urgentCount: number;
  memberCount: number;
  progressPct: number;
  myRole: ProjectRole;
}

export interface AgileOverviewTaskRefDto {
  taskId: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectColor: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  areaTag: string;
  dueAt: string | null;
  workItemType?: TaskTypeBadgeDto | null;
  estimatePoints?: number | null;
}

export interface AgilePresenceMemberDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  avatarUrl: string | null;
  workModality: WorkModality;
  projectCode: string;
  projectName: string;
}

export interface AgileOverviewSnapshotDto {
  activeProjects: AgileOverviewProjectDto[];
  myAssignedTasks: AgileOverviewTaskRefDto[];
  urgentOrBlockedTasks: AgileOverviewTaskRefDto[];
  teamPresenceToday: AgilePresenceMemberDto[];
  modalityBreakdown: Record<WorkModality, number>;
  totals: {
    activeProjectCount: number;
    openTaskCount: number;
    blockedTaskCount: number;
    myOpenTaskCount: number;
  };
}

export {
  assertUuid,
  sanitizeProjectColor,
  toDateStr,
  toIso,
  UUID_REGEX,
  WorkspacesPgError,
  workspacesPgErrorResponse,
};

const VALID_PROJECT_STATUSES: ReadonlySet<ProjectStatus> =
  new Set<ProjectStatus>(['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED']);
const VALID_PROJECT_VISIBILITIES: ReadonlySet<ProjectVisibility> =
  new Set<ProjectVisibility>(['PRIVATE', 'TEAM', 'ORGANIZATION']);
const VALID_PROJECT_ROLES: ReadonlySet<ProjectRole> = new Set<ProjectRole>([
  'ADMIN',
  'LEAD',
  'EDITOR',
  'COLLABORATOR',
  'MEMBER',
  'VIEWER',
]);
const VALID_MODALITIES: ReadonlySet<WorkModality> = new Set<WorkModality>([
  'OFICINA',
  'REMOTO',
  'COWORKING',
  'HIBRIDO',
]);
const VALID_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'BLOCKED',
  'DONE',
]);
const VALID_TASK_PRIORITIES: ReadonlySet<TaskPriority> = new Set<TaskPriority>([
  'URGENT',
  'HIGH',
  'MEDIUM',
  'LOW',
]);
const VALID_ATTACHMENT_KINDS: ReadonlySet<AttachmentKind> =
  new Set<AttachmentKind>(['LINK', 'FILE', 'IMAGE']);
const VALID_WEEKLY_DAYS: readonly WeeklyDay[] = [
  'LUN',
  'MAR',
  'MIE',
  'JUE',
  'VIE',
  'SAB',
];

const DEFAULT_WEEKLY_SCHEDULE: WeeklyScheduleDto = {
  LUN: 'OFICINA',
  MAR: 'HIBRIDO',
  MIE: 'OFICINA',
  JUE: 'HIBRIDO',
  VIE: 'REMOTO',
};

const VALID_MODALITY_SET = true;
void VALID_MODALITY_SET;

function sanitizeAttachmentUrl(raw: unknown): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed || trimmed.length > 1500) {
    throw new WorkspacesPgError(
      422,
      'INVALID_ATTACHMENT_URL',
      'La URL del adjunto es obligatoria y debe ser menor a 1500 caracteres.'
    );
  }
  if (/[\s<>"'`]/.test(trimmed)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_ATTACHMENT_URL',
      'La URL del adjunto contiene caracteres no permitidos.'
    );
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      throw new WorkspacesPgError(
        422,
        'INVALID_ATTACHMENT_URL',
        'Rutas protocol-relative no están permitidas.'
      );
    }
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new WorkspacesPgError(
      422,
      'INVALID_ATTACHMENT_URL',
      'URL inválida. Use https://, http:// o una ruta interna (/...).'
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new WorkspacesPgError(
      422,
      'UNSAFE_ATTACHMENT_PROTOCOL',
      'Solo se permiten enlaces http://, https:// o rutas internas.'
    );
  }
  return parsed.toString();
}

// sanitizeProjectColor importado de workspaces-errors.ts

function normalizeProjectCode(rawCode: unknown, fallbackName: string): string {
  const candidate = String(rawCode ?? '').trim().toUpperCase();
  const base = candidate || String(fallbackName ?? '').trim().toUpperCase();
  const cleaned = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16);
  if (cleaned.length < 2) {
    return `PRJ-${Math.floor(100 + Math.random() * 899)}`;
  }
  return cleaned;
}

function sanitizeChecklist(raw: unknown): ChecklistItemDto[] {
  if (!Array.isArray(raw)) return [];
  const items: ChecklistItemDto[] = [];
  for (let i = 0; i < Math.min(raw.length, 40); i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const text = String(obj.text ?? '').trim().slice(0, 200);
    if (!text) continue;
    const id = String(obj.id ?? '').trim().slice(0, 64) || `chk-${i + 1}`;
    items.push({ id, text, done: Boolean(obj.done) });
  }
  return items;
}

function sanitizeWeeklySchedule(raw: unknown): WeeklyScheduleDto {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: WeeklyScheduleDto = {};
  for (const day of VALID_WEEKLY_DAYS) {
    const val = obj[day];
    if (typeof val === 'string') {
      const upper = val.trim().toUpperCase() as WorkModality;
      if (VALID_MODALITIES.has(upper)) {
        out[day] = upper;
      }
    }
  }
  return out;
}

function parseDateOnly(raw: unknown, label = 'Fecha'): string | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const trimmed = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_DATE',
      `${label} inválida. Usa formato YYYY-MM-DD.`
    );
  }
  const d = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    throw new WorkspacesPgError(422, 'INVALID_DATE', `${label} inválida.`);
  }
  return trimmed;
}

function parseDueAt(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) {
    throw new WorkspacesPgError(
      422,
      'INVALID_DUE_DATE',
      'Fecha límite inválida.'
    );
  }
  return d.toISOString();
}

// toIso y toDateStr importados de workspaces-errors.ts

export async function hydrateIamProfilesMap(
  accountIds: string[]
): Promise<Map<string, WorkspaceMemberProfileDto>> {
  const uniqueIds = Array.from(
    new Set(accountIds.filter((id) => UUID_REGEX.test(id)))
  );
  const map = new Map<string, WorkspaceMemberProfileDto>();
  if (uniqueIds.length === 0) return map;

  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    avatar_url: string | null;
    display_title: string | null;
    bio: string | null;
    avatar_accent: string | null;
    skills_json: unknown;
    especialidad: string | null;
    area: string | null;
    equipo_nombre: string | null;
    horario_habitual: string | null;
    privacy_settings_json: Record<string, unknown> | null;
  }>(
    `SELECT a.sitto_account_id,
            a.handle,
            a.full_name,
            a.primary_email,
            COALESCE(p.avatar_url, a.avatar_url) AS avatar_url,
            p.display_title,
            p.bio,
            p.avatar_accent,
            p.skills_json,
            p.especialidad,
            p.area,
            p.equipo_nombre,
            p.horario_habitual,
            p.privacy_settings_json
       FROM iam_accounts a
  LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
      WHERE a.sitto_account_id = ANY($1::uuid[])`,
    [uniqueIds]
  );

  for (const row of res.rows) {
    const privacy = row.privacy_settings_json ?? {};
    const showEmail = privacy.showEmailInProjects === true;
    const showSchedule = privacy.showScheduleInProjects === true;
    const showBio = privacy.showBioInDirectory !== false;
    const rawSkills = Array.isArray(row.skills_json)
      ? row.skills_json.filter((s): s is string => typeof s === 'string').slice(0, 12)
      : [];
    map.set(row.sitto_account_id, {
      sittoAccountId: row.sitto_account_id,
      handle: row.handle,
      fullName: row.full_name,
      email: showEmail ? row.primary_email : null,
      avatarUrl: row.avatar_url ?? null,
      displayTitle: row.display_title?.trim() || row.especialidad || null,
      bio: showBio ? (row.bio?.trim() || null) : null,
      avatarAccent: row.avatar_accent || '#6E8B14',
      skills: rawSkills,
      especialidad: row.especialidad ?? 'Integrante operativo',
      area: row.area ?? 'Operaciones',
      equipoNombre: row.equipo_nombre ?? 'Equipo Principal',
      horarioHabitual: showSchedule ? row.horario_habitual ?? '08:00 a 17:00' : null,
    });
  }

  return map;
}

export async function hydrateOrgNamesMap(
  orgIds: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(
    new Set(orgIds.filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id)))
  );
  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;

  const iamPool = getIamPgPool();
  const res = await iamPool.query<{ org_id: string; legal_name: string }>(
    `SELECT org_id, legal_name FROM iam_organizations WHERE org_id = ANY($1::uuid[])`,
    [uniqueIds]
  );
  for (const row of res.rows) {
    map.set(row.org_id, row.legal_name);
  }
  return map;
}

export async function resolveIamAccountByIdentifier(identifier: string): Promise<{
  sittoAccountId: string;
  handle: string;
  fullName: string;
}> {
  const clean = String(identifier ?? '').trim().replace(/^@+/, '').toLowerCase();
  if (!clean) {
    throw new WorkspacesPgError(
      422,
      'INVALID_IDENTIFIER',
      'Ingresa el @handle o correo Sitto ID de la persona a invitar.'
    );
  }

  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    status: string;
  }>(
    `SELECT sitto_account_id, handle, full_name, status
       FROM iam_accounts
      WHERE (LOWER(handle) = $1 OR LOWER(primary_email) = $1)
        AND status <> 'DELETED'
      LIMIT 1`,
    [clean]
  );

  if (res.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'ACCOUNT_NOT_FOUND',
      `No se encontró una cuenta Sitto ID activa para "${identifier.trim()}".`
    );
  }

  const acc = res.rows[0];
  return {
    sittoAccountId: acc.sitto_account_id,
    handle: acc.handle,
    fullName: acc.full_name,
  };
}

export async function verifyOrgMembership(
  orgId: string,
  sittoAccountId: string,
  errorStatus: 403 | 422 = 403
): Promise<{ orgId: string; legalName: string }> {
  const validOrgId = assertUuid(orgId, 'orgId');
  const iamPool = getIamPgPool();
  const res = await iamPool.query<{ org_id: string; legal_name: string }>(
    `SELECT o.org_id, o.legal_name
       FROM iam_organization_members m
       JOIN iam_organizations o ON o.org_id = m.org_id
      WHERE m.org_id = $1
        AND m.sitto_account_id = $2
        AND m.status = 'ACTIVE'
        AND o.status = 'ACTIVE'
      LIMIT 1`,
    [validOrgId, sittoAccountId]
  );

  if (res.rows.length === 0) {
    throw new WorkspacesPgError(
      errorStatus,
      'ORG_MEMBERSHIP_REQUIRED',
      errorStatus === 422
        ? 'La persona indicada no pertenece como miembro activo de la empresa del proyecto.'
        : 'No tienes membresía activa en la empresa seleccionada.'
    );
  }

  return { orgId: res.rows[0].org_id, legalName: res.rows[0].legal_name };
}

interface RawProjectRow {
  project_id: string;
  org_id: string | null;
  owner_account_id: string;
  code: string;
  name: string;
  description: string;
  color: string;
  budget_pyg: string | number;
  status: ProjectStatus;
  visibility?: ProjectVisibility;
  start_date?: Date | string | null;
  target_date?: Date | string | null;
  milestones_json?: unknown;
  erp_project_ref?: string | null;
  version?: number;
  archived_at?: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawMembershipRow {
  project_id: string;
  sitto_account_id: string;
  project_role: ProjectRole;
  work_modality: WorkModality;
  weekly_schedule_json: WeeklyScheduleDto | null;
  joined_at: Date | string;
  updated_at: Date | string;
}

export const DEFAULT_KANBAN_COLUMNS: ReadonlyArray<{
  name: string;
  mappedStatus: TaskStatus;
  stateGroup: StateGroup;
  description: string;
  color: string;
  wipLimit: number | null;
  wipMode: 'WARN' | 'STRICT';
  position: number;
  isDoneColumn: boolean;
}> = [
  { name: 'Backlog', mappedStatus: 'BACKLOG', stateGroup: 'BACKLOG', description: '', color: '#94A3B8', wipLimit: null, wipMode: 'WARN', position: 0, isDoneColumn: false },
  { name: 'Pendiente', mappedStatus: 'TODO', stateGroup: 'UNSTARTED', description: '', color: '#0EA5E9', wipLimit: null, wipMode: 'WARN', position: 1, isDoneColumn: false },
  { name: 'En progreso', mappedStatus: 'IN_PROGRESS', stateGroup: 'STARTED', description: '', color: '#6E8B14', wipLimit: null, wipMode: 'WARN', position: 2, isDoneColumn: false },
  { name: 'En revisión', mappedStatus: 'IN_REVIEW', stateGroup: 'STARTED', description: '', color: '#D97706', wipLimit: null, wipMode: 'WARN', position: 3, isDoneColumn: false },
  { name: 'Bloqueada', mappedStatus: 'BLOCKED', stateGroup: 'STARTED', description: '', color: '#B42318', wipLimit: null, wipMode: 'WARN', position: 4, isDoneColumn: false },
  { name: 'Hecho', mappedStatus: 'DONE', stateGroup: 'COMPLETED', description: '', color: '#495F08', wipLimit: null, wipMode: 'WARN', position: 5, isDoneColumn: true },
];

export interface RawKanbanColumnRow {
  column_id: string;
  board_id: string;
  project_id: string;
  name: string;
  mapped_status: TaskStatus;
  state_group?: StateGroup;
  description?: string;
  color: string;
  wip_limit: number | null;
  wip_mode: 'WARN' | 'STRICT';
  position: number;
  is_done_column: boolean;
}

export async function ensureDefaultBoardForProjectTx(
  client: PoolClient,
  projectId: string,
  actorAccountId: string
): Promise<{ boardId: string; columns: RawKanbanColumnRow[] }> {
  const existingBoard = await client.query<{ board_id: string }>(
    `SELECT board_id
       FROM ws_kanban_boards
      WHERE project_id = $1
      ORDER BY is_default DESC, position ASC, created_at ASC
      LIMIT 1`,
    [projectId]
  );

  let boardId: string;
  if (existingBoard.rows.length > 0) {
    boardId = existingBoard.rows[0].board_id;
  } else {
    boardId = generateUuidV7();
    await client.query(
      `INSERT INTO ws_kanban_boards (
         board_id, project_id, name, description, is_default, position, created_by
       ) VALUES ($1, $2, 'Tablero Principal', 'Flujo Kanban operativo del proyecto', TRUE, 0, $3)`,
      [boardId, projectId, actorAccountId]
    );
  }

  let colRes = await client.query<RawKanbanColumnRow>(
    `SELECT column_id, board_id, project_id, name, mapped_status, state_group, description,
            color, wip_limit, wip_mode, position, is_done_column
       FROM ws_kanban_columns
      WHERE board_id = $1
      ORDER BY position ASC, created_at ASC`,
    [boardId]
  );

  if (colRes.rows.length === 0) {
    for (const def of DEFAULT_KANBAN_COLUMNS) {
      await client.query(
        `INSERT INTO ws_kanban_columns (
           column_id, board_id, project_id, name, mapped_status, state_group, description,
           color, wip_limit, wip_mode, position, is_done_column
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          generateUuidV7(),
          boardId,
          projectId,
          def.name,
          def.mappedStatus,
          def.stateGroup,
          def.description,
          def.color,
          def.wipLimit,
          def.wipMode,
          def.position,
          def.isDoneColumn,
        ]
      );
    }
    colRes = await client.query<RawKanbanColumnRow>(
      `SELECT column_id, board_id, project_id, name, mapped_status, state_group, description,
              color, wip_limit, wip_mode, position, is_done_column
         FROM ws_kanban_columns
        WHERE board_id = $1
        ORDER BY position ASC, created_at ASC`,
      [boardId]
    );
  }

  // Backfill suave para tareas creadas antes de tableros/columnas
  const colsByStatus = new Map<TaskStatus, string>();
  for (const col of colRes.rows) {
    if (!colsByStatus.has(col.mapped_status)) {
      colsByStatus.set(col.mapped_status, col.column_id);
    }
  }
  const fallbackColId = colRes.rows[0]?.column_id ?? null;
  if (fallbackColId) {
    for (const [st, colId] of Array.from(colsByStatus.entries())) {
      await client.query(
        `UPDATE ws_tasks
            SET board_id = $1,
                column_id = $2
          WHERE project_id = $3
            AND column_id IS NULL
            AND status = $4`,
        [boardId, colId, projectId, st]
      );
    }
    await client.query(
      `UPDATE ws_tasks
          SET board_id = $1,
              column_id = $2
        WHERE project_id = $3
          AND column_id IS NULL`,
      [boardId, fallbackColId, projectId]
    );
  }

  return { boardId, columns: colRes.rows };
}

async function hasActiveOrgMembershipSilent(
  orgId: string,
  sittoAccountId: string
): Promise<boolean> {
  if (!UUID_REGEX.test(orgId) || !UUID_REGEX.test(sittoAccountId)) return false;
  const iamPool = getIamPgPool();
  const res = await iamPool.query<{ ok: number }>(
    `SELECT 1 AS ok
       FROM iam_organization_members m
       JOIN iam_organizations o ON o.org_id = m.org_id
      WHERE m.org_id = $1
        AND m.sitto_account_id = $2
        AND m.status = 'ACTIVE'
        AND o.status = 'ACTIVE'
      LIMIT 1`,
    [orgId, sittoAccountId]
  );
  return res.rows.length > 0;
}

async function listActiveOrgIdsForAccount(sittoAccountId: string): Promise<string[]> {
  if (!UUID_REGEX.test(sittoAccountId)) return [];
  const iamPool = getIamPgPool();
  const res = await iamPool.query<{ org_id: string }>(
    `SELECT m.org_id
       FROM iam_organization_members m
       JOIN iam_organizations o ON o.org_id = m.org_id
      WHERE m.sitto_account_id = $1
        AND m.status = 'ACTIVE'
        AND o.status = 'ACTIVE'`,
    [sittoAccountId]
  );
  return res.rows.map((r) => r.org_id);
}

export async function assertProjectAccess(
  projectId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{
  project: RawProjectRow;
  membership: RawMembershipRow;
  directMembership: RawMembershipRow | null;
  effectiveRole: ProjectRole;
  permissions: ProjectPermissionsDto;
}> {
  const validProjectId = assertUuid(projectId, 'projectId');
  await ensureWorkspacesPgSchema();
  const runner = client ?? getWorkspacesPgPool();

  const projRes = await runner.query<RawProjectRow>(
    `SELECT project_id, org_id, owner_account_id, code, name, description, color, budget_pyg,
            status, visibility, start_date, target_date, milestones_json, erp_project_ref, version,
            created_at, updated_at
       FROM ws_projects
      WHERE project_id = $1
      LIMIT 1`,
    [validProjectId]
  );

  if (projRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'PROJECT_NOT_FOUND',
      'El proyecto solicitado no existe.'
    );
  }

  const project = projRes.rows[0];
  if (project.org_id) {
    const stillInOrg = await hasActiveOrgMembershipSilent(
      project.org_id,
      sittoAccountId
    );
    if (!stillInOrg) {
      throw new WorkspacesPgError(
        403,
        'PROJECT_FORBIDDEN',
        'Tu membresía en la organización fue desactivada o ya no pertenece a este workspace.'
      );
    }
  }

  const [memRes, teamRes] = await Promise.all([
    runner.query<RawMembershipRow>(
      `SELECT project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
         FROM ws_project_members
        WHERE project_id = $1 AND sitto_account_id = $2
        LIMIT 1`,
      [validProjectId, sittoAccountId]
    ),
    runner.query<{
      access_role: TeamAccessRole;
      work_modality: WorkModality;
      joined_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT pt.access_role, tm.work_modality, tm.joined_at, tm.updated_at
         FROM ws_project_teams pt
         JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
         JOIN ws_team_members tm ON tm.team_id = pt.team_id AND tm.sitto_account_id = $2
        WHERE pt.project_id = $1`,
      [validProjectId, sittoAccountId]
    ),
  ]);

  const directMembership = memRes.rows[0] ?? null;
  const teamRoles = teamRes.rows.map((r) => r.access_role);

  let hasOrgVisibilityAccess = false;
  if (
    !directMembership &&
    teamRoles.length === 0 &&
    project.visibility === 'ORGANIZATION' &&
    project.org_id
  ) {
    hasOrgVisibilityAccess = await hasActiveOrgMembershipSilent(
      project.org_id,
      sittoAccountId
    );
  }

  const effectiveRole = resolveEffectiveProjectRole(
    directMembership?.project_role ?? null,
    teamRoles,
    hasOrgVisibilityAccess
  );

  if (!effectiveRole) {
    throw new WorkspacesPgError(
      403,
      'PROJECT_FORBIDDEN',
      'No eres miembro de este proyecto.'
    );
  }

  const permissions = computeProjectPermissions(effectiveRole);
  const synthesizedMembership: RawMembershipRow = directMembership
    ? { ...directMembership, project_role: effectiveRole }
    : {
        project_id: project.project_id,
        sitto_account_id: sittoAccountId,
        project_role: effectiveRole,
        work_modality: teamRes.rows[0]?.work_modality ?? 'HIBRIDO',
        weekly_schedule_json: {},
        joined_at: teamRes.rows[0]?.joined_at ?? project.created_at,
        updated_at: teamRes.rows[0]?.updated_at ?? project.updated_at,
      };

  return {
    project,
    membership: synthesizedMembership,
    directMembership,
    effectiveRole,
    permissions,
  };
}

async function assertProjectMembership(
  projectId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{ project: RawProjectRow; membership: RawMembershipRow }> {
  const res = await assertProjectAccess(projectId, sittoAccountId, client);
  return { project: res.project, membership: res.membership };
}

async function assertProjectLead(
  projectId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{ project: RawProjectRow; membership: RawMembershipRow }> {
  const ctx = await assertProjectAccess(projectId, sittoAccountId, client);
  if (!ctx.permissions.canManageProject) {
    throw new WorkspacesPgError(
      403,
      'LEAD_ROLE_REQUIRED',
      'Solo el Líder o Administrador del proyecto puede realizar esta acción.'
    );
  }
  return { project: ctx.project, membership: ctx.membership };
}

function assertNotViewer(membership: RawMembershipRow) {
  if (!computeProjectPermissions(membership.project_role).canMutateTasks) {
    throw new WorkspacesPgError(
      403,
      'VIEWER_READ_ONLY',
      'Tu rol en este proyecto es Observador (solo lectura).'
    );
  }
}

async function buildProjectSummaryById(
  projectId: string,
  sittoAccountId: string
): Promise<ProjectSummaryDto> {
  const ctx = await assertProjectAccess(projectId, sittoAccountId);
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<
    RawProjectRow & {
      member_count: string | number;
      teams_count: string | number;
      task_count: string | number;
      done_count: string | number;
      blocked_count: string | number;
      urgent_count: string | number;
      overdue_count: string | number;
      backlog_count: string | number;
      unstarted_count: string | number;
      started_count: string | number;
      cancelled_count: string | number;
      subtask_count: string | number;
      subtask_done_count: string | number;
      default_board_id: string | null;
    }
  >(
    `SELECT p.*,
            (
              SELECT COUNT(DISTINCT u.acct_id)
                FROM (
                  SELECT pm.sitto_account_id AS acct_id
                    FROM ws_project_members pm
                   WHERE pm.project_id = p.project_id
                  UNION
                  SELECT tm.sitto_account_id AS acct_id
                    FROM ws_project_teams pt
                    JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
                    JOIN ws_team_members tm ON tm.team_id = pt.team_id
                   WHERE pt.project_id = p.project_id
                ) u
            ) AS member_count,
            (
              SELECT COUNT(*)
                FROM ws_project_teams pt
                JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
               WHERE pt.project_id = p.project_id
            ) AS teams_count,
            COALESCE(t.task_count, 0) AS task_count,
            COALESCE(t.done_count, 0) AS done_count,
            COALESCE(t.blocked_count, 0) AS blocked_count,
            COALESCE(t.urgent_count, 0) AS urgent_count,
            COALESCE(t.overdue_count, 0) AS overdue_count,
            COALESCE(t.backlog_count, 0) AS backlog_count,
            COALESCE(t.unstarted_count, 0) AS unstarted_count,
            COALESCE(t.started_count, 0) AS started_count,
            COALESCE(t.cancelled_count, 0) AS cancelled_count,
            COALESCE(st.subtask_count, 0) AS subtask_count,
            COALESCE(st.subtask_done_count, 0) AS subtask_done_count,
            (
              SELECT b.board_id
                FROM ws_kanban_boards b
               WHERE b.project_id = p.project_id
               ORDER BY b.is_default DESC, b.position ASC, b.created_at ASC
               LIMIT 1
            ) AS default_board_id
       FROM ws_projects p
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS task_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'COMPLETED'
                ) AS done_count,
                COUNT(*) FILTER (WHERE tk.status = 'BLOCKED') AS blocked_count,
                COUNT(*) FILTER (WHERE tk.priority = 'URGENT' AND tk.status <> 'DONE') AS urgent_count,
                COUNT(*) FILTER (WHERE tk.due_at IS NOT NULL AND tk.due_at < NOW() AND tk.status <> 'DONE') AS overdue_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'BACKLOG'
                ) AS backlog_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'UNSTARTED'
                ) AS unstarted_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'STARTED'
                ) AS started_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'CANCELLED'
                ) AS cancelled_count
           FROM ws_tasks tk
      LEFT JOIN ws_kanban_columns kc ON kc.column_id = tk.column_id
          WHERE tk.project_id = p.project_id
            AND tk.parent_task_id IS NULL
            AND tk.archived_at IS NULL
       ) t ON TRUE
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS subtask_count,
                COUNT(*) FILTER (WHERE status = 'DONE') AS subtask_done_count
           FROM ws_tasks
          WHERE project_id = p.project_id
            AND parent_task_id IS NOT NULL
            AND archived_at IS NULL
       ) st ON TRUE
      WHERE p.project_id = $1
      LIMIT 1`,
    [projectId]
  );

  if (res.rows.length === 0) {
    throw new WorkspacesPgError(404, 'PROJECT_NOT_FOUND', 'Proyecto no encontrado.');
  }

  const row = res.rows[0];
  const orgNames = await hydrateOrgNamesMap([row.org_id]);
  const taskCount = Number(row.task_count ?? 0);
  const doneCount = Number(row.done_count ?? 0);
  const stateGroupCounts: ProjectStateGroupCountsDto = {
    backlogCount: Number(row.backlog_count ?? 0),
    unstartedCount: Number(row.unstarted_count ?? 0),
    startedCount: Number(row.started_count ?? 0),
    completedCount: doneCount,
    cancelledCount: Number(row.cancelled_count ?? 0),
  };

  return {
    projectId: row.project_id,
    orgId: row.org_id,
    orgName: row.org_id ? orgNames.get(row.org_id) ?? null : null,
    ownerAccountId: row.owner_account_id,
    code: row.code,
    name: row.name,
    description: row.description,
    color: row.color,
    budgetPyg: Number(row.budget_pyg ?? 0),
    status: row.status,
    visibility: (row.visibility ?? 'PRIVATE') as ProjectVisibility,
    startDate: toDateStr(row.start_date),
    targetDate: toDateStr(row.target_date),
    milestones: sanitizeMilestones(row.milestones_json),
    erpProjectRef: row.erp_project_ref ?? null,
    version: Number(row.version ?? 1),
    myRole: ctx.effectiveRole,
    myModality: ctx.membership.work_modality,
    permissions: ctx.permissions,
    memberCount: Number(row.member_count ?? 0),
    teamsCount: Number(row.teams_count ?? 0),
    taskCount,
    doneCount,
    blockedCount: Number(row.blocked_count ?? 0),
    urgentCount: Number(row.urgent_count ?? 0),
    overdueCount: Number(row.overdue_count ?? 0),
    subtaskCount: Number(row.subtask_count ?? 0),
    subtaskDoneCount: Number(row.subtask_done_count ?? 0),
    progressPct: computeStateGroupProgress({
      backlog: stateGroupCounts.backlogCount,
      unstarted: stateGroupCounts.unstartedCount,
      started: stateGroupCounts.startedCount,
      completed: stateGroupCounts.completedCount,
      cancelled: stateGroupCounts.cancelledCount,
    }),
    stateGroupCounts,
    defaultBoardId: row.default_board_id ?? null,
    archivedAt: row.archived_at ? toIso(row.archived_at) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listMyProjects(
  sittoAccountId: string,
  options?: { orgId?: string | null; personalOnly?: boolean; limit?: number; offset?: number }
): Promise<ProjectSummaryDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const activeOrgIds = await listActiveOrgIdsForAccount(sittoAccountId);
  const limit = Math.min(Math.max(1, Math.trunc(options?.limit ?? 50)), 100);
  const offset = Math.max(0, Math.trunc(options?.offset ?? 0));
  const filterOrgId =
    options?.orgId && String(options.orgId).trim() !== ''
      ? assertUuid(String(options.orgId), 'orgId')
      : null;

  const queryParams: unknown[] = [sittoAccountId, activeOrgIds, limit, offset];
  const orgFilterSql = options?.personalOnly
    ? `AND p.org_id IS NULL`
    : filterOrgId
    ? (() => {
        queryParams.push(filterOrgId);
        return `AND p.org_id = $${queryParams.length}`;
      })()
    : '';

  const res = await runWorkspacesQuery<
    RawProjectRow & {
      direct_role: ProjectRole | null;
      direct_modality: WorkModality | null;
      team_roles: TeamAccessRole[] | null;
      team_modality: WorkModality | null;
      member_count: string | number;
      teams_count: string | number;
      task_count: string | number;
      done_count: string | number;
      blocked_count: string | number;
      urgent_count: string | number;
      overdue_count: string | number;
      backlog_count: string | number;
      unstarted_count: string | number;
      started_count: string | number;
      cancelled_count: string | number;
      subtask_count: string | number;
      subtask_done_count: string | number;
      default_board_id: string | null;
    }
  >(
    wsPool,
    'ws_projects.listMyProjects',
    `SELECT p.*,
            me.project_role AS direct_role,
            me.work_modality AS direct_modality,
            (
              SELECT ARRAY_AGG(pt.access_role)
                FROM ws_project_teams pt
                JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
                JOIN ws_team_members tm ON tm.team_id = pt.team_id AND tm.sitto_account_id = $1
               WHERE pt.project_id = p.project_id
            ) AS team_roles,
            (
              SELECT tm.work_modality
                FROM ws_project_teams pt
                JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
                JOIN ws_team_members tm ON tm.team_id = pt.team_id AND tm.sitto_account_id = $1
               WHERE pt.project_id = p.project_id
               LIMIT 1
            ) AS team_modality,
            (
              SELECT COUNT(DISTINCT u.acct_id)
                FROM (
                  SELECT pm.sitto_account_id AS acct_id
                    FROM ws_project_members pm
                   WHERE pm.project_id = p.project_id
                  UNION
                  SELECT tm.sitto_account_id AS acct_id
                    FROM ws_project_teams pt
                    JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
                    JOIN ws_team_members tm ON tm.team_id = pt.team_id
                   WHERE pt.project_id = p.project_id
                ) u
            ) AS member_count,
            (
              SELECT COUNT(*)
                FROM ws_project_teams pt
                JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
               WHERE pt.project_id = p.project_id
            ) AS teams_count,
            COALESCE(t.task_count, 0) AS task_count,
            COALESCE(t.done_count, 0) AS done_count,
            COALESCE(t.blocked_count, 0) AS blocked_count,
            COALESCE(t.urgent_count, 0) AS urgent_count,
            COALESCE(t.overdue_count, 0) AS overdue_count,
            COALESCE(t.backlog_count, 0) AS backlog_count,
            COALESCE(t.unstarted_count, 0) AS unstarted_count,
            COALESCE(t.started_count, 0) AS started_count,
            COALESCE(t.cancelled_count, 0) AS cancelled_count,
            COALESCE(st.subtask_count, 0) AS subtask_count,
            COALESCE(st.subtask_done_count, 0) AS subtask_done_count,
            (
              SELECT b.board_id
                FROM ws_kanban_boards b
               WHERE b.project_id = p.project_id
               ORDER BY b.is_default DESC, b.position ASC, b.created_at ASC
               LIMIT 1
            ) AS default_board_id
       FROM ws_projects p
  LEFT JOIN ws_project_members me
         ON me.project_id = p.project_id
        AND me.sitto_account_id = $1
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS task_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'COMPLETED'
                ) AS done_count,
                COUNT(*) FILTER (WHERE tk.status = 'BLOCKED') AS blocked_count,
                COUNT(*) FILTER (WHERE tk.priority = 'URGENT' AND tk.status <> 'DONE') AS urgent_count,
                COUNT(*) FILTER (WHERE tk.due_at IS NOT NULL AND tk.due_at < NOW() AND tk.status <> 'DONE') AS overdue_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'BACKLOG'
                ) AS backlog_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'UNSTARTED'
                ) AS unstarted_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'STARTED'
                ) AS started_count,
                COUNT(*) FILTER (
                  WHERE COALESCE(kc.state_group, CASE tk.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'CANCELLED'
                ) AS cancelled_count
           FROM ws_tasks tk
      LEFT JOIN ws_kanban_columns kc ON kc.column_id = tk.column_id
          WHERE tk.project_id = p.project_id
            AND tk.parent_task_id IS NULL
            AND tk.archived_at IS NULL
       ) t ON TRUE
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS subtask_count,
                COUNT(*) FILTER (WHERE status = 'DONE') AS subtask_done_count
           FROM ws_tasks
          WHERE project_id = p.project_id
            AND parent_task_id IS NOT NULL
            AND archived_at IS NULL
       ) st ON TRUE
      WHERE p.archived_at IS NULL
        AND (p.org_id IS NULL OR (CARDINALITY($2::uuid[]) > 0 AND p.org_id = ANY($2::uuid[])))
        AND (
           me.sitto_account_id IS NOT NULL
           OR EXISTS (
             SELECT 1
               FROM ws_project_teams pt
               JOIN ws_teams tm_grp ON tm_grp.team_id = pt.team_id AND tm_grp.status = 'ACTIVE'
               JOIN ws_team_members tm ON tm.team_id = pt.team_id AND tm.sitto_account_id = $1
              WHERE pt.project_id = p.project_id
           )
           OR (
             p.visibility = 'ORGANIZATION'
             AND p.org_id IS NOT NULL
             AND CARDINALITY($2::uuid[]) > 0
             AND p.org_id = ANY($2::uuid[])
           )
      )
      ${orgFilterSql}
      ORDER BY CASE p.status WHEN 'ACTIVE' THEN 0 WHEN 'PAUSED' THEN 1 WHEN 'COMPLETED' THEN 2 ELSE 3 END,
               p.updated_at DESC
      LIMIT $3 OFFSET $4`,
    queryParams
  );

  const orgNames = await hydrateOrgNamesMap(res.rows.map((r) => r.org_id));

  return res.rows.map((row) => {
    const taskCount = Number(row.task_count ?? 0);
    const doneCount = Number(row.done_count ?? 0);
    const stateGroupCounts: ProjectStateGroupCountsDto = {
      backlogCount: Number(row.backlog_count ?? 0),
      unstartedCount: Number(row.unstarted_count ?? 0),
      startedCount: Number(row.started_count ?? 0),
      completedCount: doneCount,
      cancelledCount: Number(row.cancelled_count ?? 0),
    };
    const effectiveRole =
      resolveEffectiveProjectRole(
        row.direct_role,
        row.team_roles ?? [],
        row.visibility === 'ORGANIZATION' && Boolean(row.org_id)
      ) ?? 'VIEWER';
    return {
      projectId: row.project_id,
      orgId: row.org_id,
      orgName: row.org_id ? orgNames.get(row.org_id) ?? null : null,
      ownerAccountId: row.owner_account_id,
      code: row.code,
      name: row.name,
      description: row.description,
      color: row.color,
      budgetPyg: Number(row.budget_pyg ?? 0),
      status: row.status,
      visibility: (row.visibility ?? 'PRIVATE') as ProjectVisibility,
      startDate: toDateStr(row.start_date),
      targetDate: toDateStr(row.target_date),
      milestones: sanitizeMilestones(row.milestones_json),
      erpProjectRef: row.erp_project_ref ?? null,
      version: Number(row.version ?? 1),
      myRole: effectiveRole,
      myModality: row.direct_modality ?? row.team_modality ?? 'HIBRIDO',
      permissions: computeProjectPermissions(effectiveRole),
      memberCount: Number(row.member_count ?? 0),
      teamsCount: Number(row.teams_count ?? 0),
      taskCount,
      doneCount,
      blockedCount: Number(row.blocked_count ?? 0),
      urgentCount: Number(row.urgent_count ?? 0),
      overdueCount: Number(row.overdue_count ?? 0),
      subtaskCount: Number(row.subtask_count ?? 0),
      subtaskDoneCount: Number(row.subtask_done_count ?? 0),
      progressPct: computeStateGroupProgress({
        backlog: stateGroupCounts.backlogCount,
        unstarted: stateGroupCounts.unstartedCount,
        started: stateGroupCounts.startedCount,
        completed: stateGroupCounts.completedCount,
        cancelled: stateGroupCounts.cancelledCount,
      }),
      stateGroupCounts,
      defaultBoardId: row.default_board_id ?? null,
      archivedAt: row.archived_at ? toIso(row.archived_at) : null,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    };
  });
}

export async function createProject(params: {
  sittoAccountId: string;
  name: string;
  code?: string;
  description?: string;
  orgId?: string | null;
  color?: string;
  budgetPyg?: number;
  initialModality?: WorkModality;
  visibility?: ProjectVisibility;
  startDate?: string | null;
  targetDate?: string | null;
  milestones?: ProjectMilestoneDto[];
  erpProjectRef?: string | null;
}): Promise<ProjectSummaryDto> {
  await ensureWorkspacesPgSchema();
  const cleanName = String(params.name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > TEXT_LIMITS.PROJECT_NAME_MAX) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_NAME',
      `El nombre del proyecto debe tener entre 2 y ${TEXT_LIMITS.PROJECT_NAME_MAX} caracteres.`
    );
  }

  let validatedOrgId: string | null = null;
  if (params.orgId && String(params.orgId).trim() !== '') {
    const org = await verifyOrgMembership(
      String(params.orgId),
      params.sittoAccountId,
      403
    );
    validatedOrgId = org.orgId;
  }

  const budget = Math.trunc(Number(params.budgetPyg ?? 0));
  if (!Number.isFinite(budget) || budget < 0) {
    throw new WorkspacesPgError(
      422,
      'INVALID_BUDGET',
      'El presupuesto en guaraníes debe ser un monto entero mayor o igual a 0.'
    );
  }

  let visibility: ProjectVisibility =
    params.visibility && VALID_PROJECT_VISIBILITIES.has(params.visibility)
      ? params.visibility
      : validatedOrgId
      ? 'TEAM'
      : 'PRIVATE';
  if (visibility === 'ORGANIZATION' && !validatedOrgId) {
    visibility = 'PRIVATE';
  }

  const startDate = parseDateOnly(params.startDate, 'Fecha de inicio');
  const targetDate = parseDateOnly(params.targetDate, 'Fecha objetivo');
  if (startDate && targetDate && targetDate < startDate) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_DATES',
      'La fecha objetivo no puede ser anterior a la fecha de inicio.'
    );
  }

  const milestones = sanitizeMilestones(params.milestones);
  const erpProjectRef =
    params.erpProjectRef && String(params.erpProjectRef).trim()
      ? String(params.erpProjectRef).trim().slice(0, 64)
      : null;

  const cleanCode = normalizeProjectCode(params.code, cleanName);
  const cleanDesc = String(params.description ?? '').trim().slice(0, TEXT_LIMITS.PROJECT_DESC_MAX);
  const cleanColor = sanitizeProjectColor(params.color);
  const modality: WorkModality =
    params.initialModality && VALID_MODALITIES.has(params.initialModality)
      ? params.initialModality
      : 'HIBRIDO';

  const projectId = generateUuidV7();
  await withWorkspacesTx(
    {
      sittoAccountId: params.sittoAccountId,
      activeOrgIds: validatedOrgId ? [validatedOrgId] : undefined,
    },
    'projects.create_project',
    async (client) => {
      if (validatedOrgId) {
        await assertOrgProjectLimitTx(client, validatedOrgId);
      } else {
        const personalCntRes = await runWorkspacesQuery<{ cnt: number }>(
          client,
          'projects.create.count_personal',
          `SELECT COUNT(*)::int AS cnt
             FROM ws_projects
            WHERE org_id IS NULL
              AND owner_account_id = $1
              AND archived_at IS NULL`,
          [params.sittoAccountId]
        );
        if (Number(personalCntRes.rows[0]?.cnt ?? 0) >= 5) {
          throw new WorkspacesPgError(
            403,
            'WORKSPACE_PROJECT_LIMIT_REACHED',
            'Alcanzaste el límite de 5 proyectos activos en tu workspace personal durante la etapa Beta.'
          );
        }
      }
      await runWorkspacesQuery(
        client,
        'projects.create.insert_project',
        `INSERT INTO ws_projects (
           project_id, org_id, owner_account_id, code, name, description, color, budget_pyg,
           status, visibility, start_date, target_date, milestones_json, erp_project_ref, version
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', $9, $10, $11, $12::jsonb, $13, 1)`,
        [
          projectId,
          validatedOrgId,
          params.sittoAccountId,
          cleanCode,
          cleanName,
          cleanDesc,
          cleanColor,
          budget,
          visibility,
          startDate,
          targetDate,
          JSON.stringify(milestones),
          erpProjectRef,
        ]
      );
      await runWorkspacesQuery(
        client,
        'projects.create.insert_lead',
        `INSERT INTO ws_project_members (
           project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json
         ) VALUES ($1, $2, 'LEAD', $3, $4::jsonb)`,
        [
          projectId,
          params.sittoAccountId,
          modality,
          JSON.stringify(DEFAULT_WEEKLY_SCHEDULE),
        ]
      );
      await ensureDefaultBoardForProjectTx(client, projectId, params.sittoAccountId);
    }
  );

  return buildProjectSummaryById(projectId, params.sittoAccountId);
}

export async function listProjectMembers(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<ProjectMemberDto[]> {
  const { project } = await assertProjectMembership(
    params.projectId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();
  const [directRes, teamRes] = await Promise.all([
    wsPool.query<RawMembershipRow>(
      `SELECT project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
         FROM ws_project_members
        WHERE project_id = $1
        ORDER BY CASE project_role WHEN 'ADMIN' THEN 0 WHEN 'LEAD' THEN 0 WHEN 'EDITOR' THEN 1 WHEN 'COLLABORATOR' THEN 2 WHEN 'MEMBER' THEN 2 ELSE 3 END,
                 joined_at ASC`,
      [project.project_id]
    ),
    wsPool.query<{
      sitto_account_id: string;
      access_role: TeamAccessRole;
      work_modality: WorkModality;
      team_name: string;
      joined_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT tm.sitto_account_id, pt.access_role, tm.work_modality, t.name AS team_name, tm.joined_at, tm.updated_at
         FROM ws_project_teams pt
         JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
         JOIN ws_team_members tm ON tm.team_id = pt.team_id
        WHERE pt.project_id = $1
        ORDER BY t.name ASC, tm.joined_at ASC`,
      [project.project_id]
    ),
  ]);

  const directIds = new Set(directRes.rows.map((r) => r.sitto_account_id));
  const teamExtrasByAccount = new Map<
    string,
    {
      roles: TeamAccessRole[];
      teamNames: string[];
      workModality: WorkModality;
      joinedAt: Date | string;
      updatedAt: Date | string;
    }
  >();

  for (const row of teamRes.rows) {
    const cur = teamExtrasByAccount.get(row.sitto_account_id) ?? {
      roles: [],
      teamNames: [],
      workModality: row.work_modality,
      joinedAt: row.joined_at,
      updatedAt: row.updated_at,
    };
    cur.roles.push(row.access_role);
    if (!cur.teamNames.includes(row.team_name)) {
      cur.teamNames.push(row.team_name);
    }
    teamExtrasByAccount.set(row.sitto_account_id, cur);
  }

  const allIds = Array.from(
    new Set([
      ...directRes.rows.map((r) => r.sitto_account_id),
      ...Array.from(teamExtrasByAccount.keys()),
    ])
  );
  const profiles = await hydrateIamProfilesMap(allIds);

  const directList: ProjectMemberDto[] = directRes.rows.map((r) => {
    const profile = profiles.get(r.sitto_account_id);
    const teamExtra = teamExtrasByAccount.get(r.sitto_account_id);
    return {
      projectId: r.project_id,
      sittoAccountId: r.sitto_account_id,
      handle: profile?.handle ?? 'usuario',
      fullName: profile?.fullName ?? 'Integrante Sitto',
      email: profile?.email ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
      displayTitle: profile?.displayTitle ?? null,
      bio: profile?.bio ?? null,
      avatarAccent: profile?.avatarAccent ?? '#6E8B14',
      skills: profile?.skills ?? [],
      especialidad: profile?.especialidad ?? 'Integrante operativo',
      area: profile?.area ?? 'Operaciones',
      equipoNombre: profile?.equipoNombre ?? 'Equipo Principal',
      horarioHabitual: profile?.horarioHabitual ?? null,
      projectRole: r.project_role,
      workModality: r.work_modality,
      weeklySchedule: sanitizeWeeklySchedule(r.weekly_schedule_json),
      source: 'DIRECT',
      teamNames: teamExtra?.teamNames ?? [],
      joinedAt: toIso(r.joined_at),
      updatedAt: toIso(r.updated_at),
    };
  });

  const teamOnlyList: ProjectMemberDto[] = [];
  for (const [accountId, extra] of Array.from(teamExtrasByAccount.entries())) {
    if (directIds.has(accountId)) continue;
    const profile = profiles.get(accountId);
    const effective =
      resolveEffectiveProjectRole(null, extra.roles, false) ?? 'COLLABORATOR';
    teamOnlyList.push({
      projectId: project.project_id,
      sittoAccountId: accountId,
      handle: profile?.handle ?? 'usuario',
      fullName: profile?.fullName ?? 'Integrante Sitto',
      email: profile?.email ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
      displayTitle: profile?.displayTitle ?? null,
      bio: profile?.bio ?? null,
      avatarAccent: profile?.avatarAccent ?? '#6E8B14',
      skills: profile?.skills ?? [],
      especialidad: profile?.especialidad ?? 'Integrante operativo',
      area: profile?.area ?? 'Operaciones',
      equipoNombre: extra.teamNames[0] ?? profile?.equipoNombre ?? 'Equipo',
      horarioHabitual: profile?.horarioHabitual ?? null,
      projectRole: effective,
      workModality: extra.workModality,
      weeklySchedule: {},
      source: 'TEAM',
      teamNames: extra.teamNames,
      joinedAt: toIso(extra.joinedAt),
      updatedAt: toIso(extra.updatedAt),
    });
  }

  return [...directList, ...teamOnlyList];
}

export async function getProjectDetail(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<{
  project: ProjectSummaryDto;
  members: ProjectMemberDto[];
}> {
  await assertProjectMembership(params.projectId, params.sittoAccountId);
  const [project, members] = await Promise.all([
    buildProjectSummaryById(params.projectId, params.sittoAccountId),
    listProjectMembers(params),
  ]);
  return { project, members };
}

export async function updateProject(params: {
  projectId: string;
  sittoAccountId: string;
  code?: string;
  name?: string;
  description?: string;
  color?: string;
  status?: ProjectStatus;
  budgetPyg?: number;
  visibility?: ProjectVisibility;
  startDate?: string | null;
  targetDate?: string | null;
  milestones?: ProjectMilestoneDto[];
  erpProjectRef?: string | null;
  expectedVersion?: number;
}): Promise<ProjectSummaryDto> {
  const { project } = await assertProjectLead(
    params.projectId,
    params.sittoAccountId
  );

  if (
    params.expectedVersion !== undefined &&
    Number(params.expectedVersion) !== Number(project.version ?? 1)
  ) {
    throw new WorkspacesPgError(
      409,
      'VERSION_CONFLICT',
      'El proyecto fue modificado por otro integrante. Recarga antes de guardar.'
    );
  }

  const nextName =
    params.name !== undefined ? String(params.name).trim() : project.name;
  if (nextName.length < 2 || nextName.length > TEXT_LIMITS.PROJECT_NAME_MAX) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_NAME',
      `El nombre del proyecto debe tener entre 2 y ${TEXT_LIMITS.PROJECT_NAME_MAX} caracteres.`
    );
  }

  const nextDesc =
    params.description !== undefined
      ? String(params.description).trim().slice(0, TEXT_LIMITS.PROJECT_DESC_MAX)
      : project.description;

  const nextColor =
    params.color !== undefined ? sanitizeProjectColor(params.color) : project.color;

  let nextStatus = project.status;
  if (params.status !== undefined) {
    if (!VALID_PROJECT_STATUSES.has(params.status)) {
      throw new WorkspacesPgError(
        422,
        'INVALID_PROJECT_STATUS',
        'Estado de proyecto inválido.'
      );
    }
    nextStatus = params.status;
  }

  let nextBudget = Number(project.budget_pyg ?? 0);
  if (params.budgetPyg !== undefined) {
    const parsed = Math.trunc(Number(params.budgetPyg));
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new WorkspacesPgError(
        422,
        'INVALID_BUDGET',
        'El presupuesto debe ser mayor o igual a 0.'
      );
    }
    nextBudget = parsed;
  }

  let nextVisibility = (project.visibility ?? 'PRIVATE') as ProjectVisibility;
  if (params.visibility !== undefined) {
    if (!VALID_PROJECT_VISIBILITIES.has(params.visibility)) {
      throw new WorkspacesPgError(
        422,
        'INVALID_PROJECT_VISIBILITY',
        'Visibilidad de proyecto inválida.'
      );
    }
    if (params.visibility === 'ORGANIZATION' && !project.org_id) {
      throw new WorkspacesPgError(
        422,
        'ORG_REQUIRED_FOR_VISIBILITY',
        'Solo los proyectos vinculados a una empresa pueden usar visibilidad de organización.'
      );
    }
    nextVisibility = params.visibility;
  }

  const nextStartDate =
    params.startDate !== undefined
      ? parseDateOnly(params.startDate, 'Fecha de inicio')
      : toDateStr(project.start_date);
  const nextTargetDate =
    params.targetDate !== undefined
      ? parseDateOnly(params.targetDate, 'Fecha objetivo')
      : toDateStr(project.target_date);
  if (nextStartDate && nextTargetDate && nextTargetDate < nextStartDate) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_DATES',
      'La fecha objetivo no puede ser anterior a la fecha de inicio.'
    );
  }

  const nextMilestones =
    params.milestones !== undefined
      ? sanitizeMilestones(params.milestones)
      : sanitizeMilestones(project.milestones_json);

  const nextErpRef =
    params.erpProjectRef !== undefined
      ? params.erpProjectRef
        ? String(params.erpProjectRef).trim().slice(0, 64)
        : null
      : project.erp_project_ref ?? null;

  const wsPool = getWorkspacesPgPool();
  let nextCode = project.code;
  if (params.code !== undefined) {
    const cleanedCode = String(params.code ?? '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!/^[A-Z0-9][A-Z0-9-]{1,15}$/.test(cleanedCode)) {
      throw new WorkspacesPgError(
        422,
        'INVALID_PROJECT_CODE',
        'El identificador del proyecto debe tener entre 2 y 16 caracteres alfanuméricos (A-Z, 0-9 o guión).'
      );
    }
    if (cleanedCode !== project.code) {
      const dupRes = project.org_id
        ? await wsPool.query<{ project_id: string }>(
            `SELECT project_id FROM ws_projects
              WHERE org_id = $1 AND UPPER(code) = $2 AND project_id <> $3 AND status <> 'ARCHIVED'
              LIMIT 1`,
            [project.org_id, cleanedCode, project.project_id]
          )
        : await wsPool.query<{ project_id: string }>(
            `SELECT project_id FROM ws_projects
              WHERE org_id IS NULL AND owner_account_id = $1 AND UPPER(code) = $2 AND project_id <> $3 AND status <> 'ARCHIVED'
              LIMIT 1`,
            [project.owner_account_id, cleanedCode, project.project_id]
          );
      if (dupRes.rows.length > 0) {
        throw new WorkspacesPgError(
          409,
          'PROJECT_CODE_TAKEN',
          'Ya existe otro proyecto activo con ese identificador en este espacio.'
        );
      }
    }
    nextCode = cleanedCode;
  }

  const updRes = await wsPool.query(
    `UPDATE ws_projects
        SET name = $2,
            description = $3,
            color = $4,
            status = $5,
            budget_pyg = $6,
            visibility = $7,
            start_date = $8,
            target_date = $9,
            milestones_json = $10::jsonb,
            erp_project_ref = $11,
            code = $12,
            version = version + 1,
            updated_at = NOW()
      WHERE project_id = $1
        AND version = $13`,
    [
      project.project_id,
      nextName,
      nextDesc,
      nextColor,
      nextStatus,
      nextBudget,
      nextVisibility,
      nextStartDate,
      nextTargetDate,
      JSON.stringify(nextMilestones),
      nextErpRef,
      nextCode,
      Number(project.version ?? 1),
    ]
  );

  if (updRes.rowCount === 0) {
    throw new WorkspacesPgError(
      409,
      'VERSION_CONFLICT',
      'El proyecto fue modificado simultáneamente. Intenta nuevamente.'
    );
  }

  return buildProjectSummaryById(project.project_id, params.sittoAccountId);
}

export async function addProjectMemberByIdentifier(params: {
  projectId: string;
  actorAccountId: string;
  identifier: string;
  projectRole?: ProjectRole;
  workModality?: WorkModality;
  weeklySchedule?: WeeklyScheduleDto;
}): Promise<ProjectMemberDto> {
  const { project } = await assertProjectLead(
    params.projectId,
    params.actorAccountId
  );

  const target = await resolveIamAccountByIdentifier(params.identifier);

  if (project.org_id) {
    await verifyOrgMembership(project.org_id, target.sittoAccountId, 422);
  }

  const role: ProjectRole =
    params.projectRole && VALID_PROJECT_ROLES.has(params.projectRole)
      ? params.projectRole
      : 'MEMBER';
  const modality: WorkModality =
    params.workModality && VALID_MODALITIES.has(params.workModality)
      ? params.workModality
      : 'HIBRIDO';
  const schedule =
    params.weeklySchedule !== undefined
      ? sanitizeWeeklySchedule(params.weeklySchedule)
      : DEFAULT_WEEKLY_SCHEDULE;

  const wsPool = getWorkspacesPgPool();
  const existing = await wsPool.query(
    `SELECT 1 FROM ws_project_members WHERE project_id = $1 AND sitto_account_id = $2 LIMIT 1`,
    [project.project_id, target.sittoAccountId]
  );
  if (existing.rows.length > 0) {
    throw new WorkspacesPgError(
      409,
      'MEMBER_ALREADY_EXISTS',
      `@${target.handle} ya integra este proyecto.`
    );
  }

  await wsPool.query(
    `INSERT INTO ws_project_members (
       project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json
     ) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      project.project_id,
      target.sittoAccountId,
      role,
      modality,
      JSON.stringify(schedule),
    ]
  );
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [project.project_id]
  );

  const members = await listProjectMembers({
    projectId: project.project_id,
    sittoAccountId: params.actorAccountId,
  });
  const created = members.find((m) => m.sittoAccountId === target.sittoAccountId);
  if (!created) {
    throw new WorkspacesPgError(
      500,
      'MEMBER_LOAD_FAILED',
      'No se pudo cargar el miembro agregado.'
    );
  }
  const actorProfile = (await hydrateIamProfilesMap([params.actorAccountId])).get(
    params.actorAccountId
  );
  await createWorkspaceNotifications({
    recipientAccountIds: [target.sittoAccountId],
    actorAccountId: params.actorAccountId,
    actorName: actorProfile?.fullName ?? '',
    actorHandle: actorProfile?.handle ?? '',
    eventType: 'PROJECT_ADDED',
    title: `Te agregaron al proyecto ${project.name}`,
    body: `Rol asignado: ${role}`,
    projectId: project.project_id,
    orgId: project.org_id,
  }).catch(() => {});
  return created;
}

export async function updateProjectMember(params: {
  projectId: string;
  actorAccountId: string;
  targetAccountId: string;
  projectRole?: ProjectRole;
  workModality?: WorkModality;
  weeklySchedule?: WeeklyScheduleDto;
}): Promise<ProjectMemberDto> {
  const validTargetId = assertUuid(params.targetAccountId, 'targetAccountId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId },
    'projects.update_member',
    async (client) => {
      const { project, membership: actorMembership } = await assertProjectMembership(
        params.projectId,
        params.actorAccountId,
        client
      );

    const targetRes = await client.query<RawMembershipRow>(
      `SELECT project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
         FROM ws_project_members
        WHERE project_id = $1 AND sitto_account_id = $2
        FOR UPDATE`,
      [project.project_id, validTargetId]
    );

    if (targetRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'MEMBER_NOT_FOUND',
        'La persona indicada no es miembro de este proyecto.'
      );
    }

    const current = targetRes.rows[0];
    let nextRole = current.project_role;

    if (params.projectRole !== undefined) {
      if (!VALID_PROJECT_ROLES.has(params.projectRole)) {
        throw new WorkspacesPgError(
          422,
          'INVALID_PROJECT_ROLE',
          'Rol de proyecto inválido.'
        );
      }
      if (params.projectRole !== current.project_role) {
        if (!isAdminOrLeadRole(actorMembership.project_role)) {
          throw new WorkspacesPgError(
            403,
            'ROLE_ESCALATION_FORBIDDEN',
            'Solo un Líder o Administrador del proyecto puede modificar roles.'
          );
        }
        if (
          isAdminOrLeadRole(current.project_role) &&
          !isAdminOrLeadRole(params.projectRole)
        ) {
          const leadLockRes = await client.query<{ sitto_account_id: string }>(
            `SELECT sitto_account_id
               FROM ws_project_members
              WHERE project_id = $1 AND project_role IN ('LEAD', 'ADMIN')
              FOR UPDATE`,
            [project.project_id]
          );
          if (leadLockRes.rows.length <= 1) {
            throw new WorkspacesPgError(
              409,
              'LAST_LEAD_PROTECTED',
              'No puedes degradar al último Líder activo del proyecto.'
            );
          }
        }
        nextRole = params.projectRole;
      }
    }

    const wantsModalityOrScheduleChange =
      params.workModality !== undefined || params.weeklySchedule !== undefined;
    if (
      wantsModalityOrScheduleChange &&
      !isAdminOrLeadRole(actorMembership.project_role) &&
      params.actorAccountId !== validTargetId
    ) {
      throw new WorkspacesPgError(
        403,
        'MODALITY_EDIT_FORBIDDEN',
        'Solo puedes actualizar tu propia modalidad o hacerlo como Líder.'
      );
    }

    let nextModality = current.work_modality;
    if (params.workModality !== undefined) {
      if (!VALID_MODALITIES.has(params.workModality)) {
        throw new WorkspacesPgError(
          422,
          'INVALID_MODALITY',
          'Modalidad de trabajo inválida.'
        );
      }
      nextModality = params.workModality;
    }

    const nextSchedule =
      params.weeklySchedule !== undefined
        ? sanitizeWeeklySchedule(params.weeklySchedule)
        : sanitizeWeeklySchedule(current.weekly_schedule_json);

    await client.query(
      `UPDATE ws_project_members
          SET project_role = $3,
              work_modality = $4,
              weekly_schedule_json = $5::jsonb,
              updated_at = NOW()
        WHERE project_id = $1 AND sitto_account_id = $2`,
        [
        project.project_id,
        validTargetId,
        nextRole,
        nextModality,
        JSON.stringify(nextSchedule),
      ]
      );
      await runWorkspacesQuery(
        client,
        'projects.update_member.touch_project',
        `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
        [project.project_id]
      );
    });

  const members = await listProjectMembers({
    projectId: params.projectId,
    sittoAccountId: params.actorAccountId,
  });
  const updated = members.find((m) => m.sittoAccountId === validTargetId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'MEMBER_NOT_FOUND', 'Miembro no encontrado.');
  }
  return updated;
}

export async function removeProjectMember(params: {
  projectId: string;
  actorAccountId: string;
  targetAccountId: string;
}): Promise<void> {
  const validTargetId = assertUuid(params.targetAccountId, 'targetAccountId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId },
    'projects.remove_member',
    async (client) => {
      const { project, membership: actorMembership } = await assertProjectMembership(
        params.projectId,
        params.actorAccountId,
        client
      );

    if (
      !isAdminOrLeadRole(actorMembership.project_role) &&
      params.actorAccountId !== validTargetId
    ) {
      throw new WorkspacesPgError(
        403,
        'MEMBER_REMOVE_FORBIDDEN',
        'Solo un Líder del proyecto puede retirar a otros miembros.'
      );
    }

    const targetRes = await client.query<RawMembershipRow>(
      `SELECT project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
         FROM ws_project_members
        WHERE project_id = $1 AND sitto_account_id = $2
        FOR UPDATE`,
      [project.project_id, validTargetId]
    );

    if (targetRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'MEMBER_NOT_FOUND',
        'La persona indicada no es miembro del proyecto.'
      );
    }

    if (isAdminOrLeadRole(targetRes.rows[0].project_role)) {
      const leadLockRes = await client.query<{ sitto_account_id: string }>(
        `SELECT sitto_account_id
           FROM ws_project_members
          WHERE project_id = $1 AND project_role IN ('LEAD', 'ADMIN')
          FOR UPDATE`,
        [project.project_id]
      );
      if (leadLockRes.rows.length <= 1) {
        throw new WorkspacesPgError(
          409,
          'LAST_LEAD_PROTECTED',
          'No puedes eliminar al último Líder del proyecto.'
        );
      }
    }

    await client.query(
      `DELETE FROM ws_task_assignees ta
        USING ws_tasks t
        WHERE ta.task_id = t.task_id
          AND t.project_id = $1
          AND ta.sitto_account_id = $2`,
      [project.project_id, validTargetId]
    );
    await runWorkspacesQuery(
      client,
      'projects.remove_member.delete',
      `DELETE FROM ws_project_members
        WHERE project_id = $1 AND sitto_account_id = $2`,
      [project.project_id, validTargetId]
    );
    await runWorkspacesQuery(
      client,
      'projects.remove_member.touch_project',
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
  });
}

export interface RawTaskRow {
  task_id: string;
  project_id: string;
  parent_task_id: string | null;
  board_id: string | null;
  column_id: string | null;
  code: string;
  sequence_num?: number | null;
  sort_order?: number;
  archived_at?: Date | string | null;
  work_item_type_id?: string | null;
  estimate_points?: number | null;
  custom_properties_json?: Record<string, unknown> | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  area_tag: string;
  labels_json: unknown;
  start_at: Date | string | null;
  due_at: Date | string | null;
  position: number;
  checklist_json: unknown;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export async function validateAndDedupeProjectAssignees(
  client: PoolClient,
  projectId: string,
  rawAssigneeIds: string[]
): Promise<string[]> {
  const uniqueIds = Array.from(
    new Set(rawAssigneeIds.map((id) => String(id ?? '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return [];

  for (const id of uniqueIds) {
    if (!UUID_REGEX.test(id)) {
      throw new WorkspacesPgError(
        422,
        'INVALID_TASK_ASSIGNEE',
        'Uno de los responsables tiene formato UUID inválido.'
      );
    }
  }

  const res = await client.query<{ sitto_account_id: string }>(
    `SELECT DISTINCT sitto_account_id
       FROM (
         SELECT pm.sitto_account_id
           FROM ws_project_members pm
          WHERE pm.project_id = $1
            AND pm.sitto_account_id = ANY($2::uuid[])
         UNION
         SELECT tm.sitto_account_id
           FROM ws_project_teams pt
           JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
           JOIN ws_team_members tm ON tm.team_id = pt.team_id
          WHERE pt.project_id = $1
            AND tm.sitto_account_id = ANY($2::uuid[])
       ) eligible`,
    [projectId, uniqueIds]
  );

  if (res.rows.length !== uniqueIds.length) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TASK_ASSIGNEE',
      'Todos los responsables asignados deben pertenecer al proyecto o a un equipo vinculado.'
    );
  }

  return uniqueIds;
}

export interface PaginatedTasksResultDto {
  tasks: TaskSummaryDto[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextCursor: string | null;
}

async function hydrateTasksInternal(
  projectId: string,
  taskIds?: string[],
  filters?: {
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeId?: string;
    label?: string;
    dueFilter?: DueFilter;
    boardId?: string;
    columnId?: string;
    parentTaskId?: string | null;
    includeSubtasks?: boolean;
    includeArchived?: boolean;
    workItemTypeId?: string;
    viewerAccountId?: string;
    search?: string;
    limit?: number;
    offset?: number;
    cursor?: TaskCursorPayload | null;
  }
): Promise<PaginatedTasksResultDto> {
  const wsPool = getWorkspacesPgPool();
  const clauses: string[] = ['t.project_id = $1'];
  const values: unknown[] = [projectId];

  if (!filters?.includeArchived) {
    clauses.push(`t.archived_at IS NULL`);
  }

  if (taskIds && taskIds.length > 0) {
    values.push(taskIds);
    clauses.push(`t.task_id = ANY($${values.length}::uuid[])`);
  } else if (filters?.parentTaskId) {
    values.push(assertUuid(filters.parentTaskId, 'parentTaskId'));
    clauses.push(`t.parent_task_id = $${values.length}`);
  } else if (!filters?.includeSubtasks) {
    clauses.push(`t.parent_task_id IS NULL`);
  }

  if (filters?.boardId && UUID_REGEX.test(filters.boardId)) {
    values.push(filters.boardId);
    clauses.push(`t.board_id = $${values.length}`);
  }
  if (filters?.columnId && UUID_REGEX.test(filters.columnId)) {
    values.push(filters.columnId);
    clauses.push(`t.column_id = $${values.length}`);
  }
  if (filters?.status && VALID_TASK_STATUSES.has(filters.status)) {
    values.push(filters.status);
    clauses.push(`t.status = $${values.length}`);
  }
  if (filters?.priority && VALID_TASK_PRIORITIES.has(filters.priority)) {
    values.push(filters.priority);
    clauses.push(`t.priority = $${values.length}`);
  }
  if (filters?.workItemTypeId && UUID_REGEX.test(filters.workItemTypeId)) {
    values.push(filters.workItemTypeId);
    clauses.push(`t.work_item_type_id = $${values.length}`);
  }
  if (filters?.assigneeId === 'UNASSIGNED') {
    clauses.push(
      `NOT EXISTS (SELECT 1 FROM ws_task_assignees ta_u WHERE ta_u.task_id = t.task_id)`
    );
  } else if (filters?.assigneeId && UUID_REGEX.test(filters.assigneeId)) {
    values.push(filters.assigneeId);
    clauses.push(
      `EXISTS (SELECT 1 FROM ws_task_assignees ta_f WHERE ta_f.task_id = t.task_id AND ta_f.sitto_account_id = $${values.length})`
    );
  }
  if (filters?.label && filters.label.trim()) {
    const cleanLabel = filters.label.trim();
    values.push(cleanLabel);
    clauses.push(
      `(LOWER(t.area_tag) = LOWER($${values.length}) OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(t.labels_json) lbl WHERE LOWER(lbl) = LOWER($${values.length})))`
    );
  }
  if (filters?.dueFilter && filters.dueFilter !== 'ALL') {
    if (filters.dueFilter === 'NO_DUE_DATE') {
      clauses.push(`t.due_at IS NULL`);
    } else if (filters.dueFilter === 'OVERDUE') {
      clauses.push(
        `t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at < DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`
      );
    } else if (filters.dueFilter === 'TODAY') {
      clauses.push(
        `t.due_at IS NOT NULL AND t.due_at >= DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND t.due_at < (DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') + INTERVAL '1 day') AT TIME ZONE 'UTC'`
      );
    } else if (filters.dueFilter === 'THIS_WEEK') {
      clauses.push(
        `t.due_at IS NOT NULL AND t.due_at >= DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AND t.due_at < (DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') + INTERVAL '8 days') AT TIME ZONE 'UTC'`
      );
    }
  }
  if (filters?.search && filters.search.trim()) {
    values.push(`%${filters.search.trim()}%`);
    clauses.push(
      `(t.title ILIKE $${values.length} OR t.code ILIKE $${values.length} OR t.area_tag ILIKE $${values.length})`
    );
  }

  const limit = Math.min(Math.max(1, Math.trunc(filters?.limit ?? 100)), 100);
  const cursor = filters?.cursor ?? null;
  const offset = cursor ? 0 : Math.max(0, Math.trunc(filters?.offset ?? 0));

  if (cursor) {
    values.push(cursor.sortOrder, cursor.createdAt, cursor.taskId);
    const sIdx = values.length - 2;
    const cIdx = values.length - 1;
    const tIdx = values.length;
    clauses.push(
      `(t.sort_order > $${sIdx} OR (t.sort_order = $${sIdx} AND (t.created_at > $${cIdx}::timestamptz OR (t.created_at = $${cIdx}::timestamptz AND t.task_id > $${tIdx}::uuid))))`
    );
  }

  values.push(limit + 1, offset);

  const tasksRes = await runWorkspacesQuery<
    RawTaskRow & {
      col_state_group: StateGroup | null;
      total_count: string | number;
      attachment_count: string | number;
      comment_count: string | number;
      subscriber_count: string | number;
      subtask_count: string | number;
      subtask_done_count: string | number;
    }
  >(
    wsPool,
    'ws_tasks.listProjectTasks',
    `SELECT t.*,
            kc.state_group AS col_state_group,
            COUNT(*) OVER()::int AS total_count,
            COALESCE(att.cnt, 0) AS attachment_count,
            COALESCE(com.cnt, 0) AS comment_count,
            COALESCE(sub.cnt, 0) AS subscriber_count,
            COALESCE(st.total_cnt, 0) AS subtask_count,
            COALESCE(st.done_cnt, 0) AS subtask_done_count
       FROM ws_tasks t
  LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS cnt FROM ws_task_attachments a WHERE a.task_id = t.task_id
       ) att ON TRUE
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS cnt FROM ws_task_comments c WHERE c.task_id = t.task_id
       ) com ON TRUE
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS cnt FROM ws_task_subscribers sb WHERE sb.task_id = t.task_id
       ) sub ON TRUE
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS total_cnt,
                COUNT(*) FILTER (WHERE status = 'DONE') AS done_cnt
           FROM ws_tasks s
          WHERE s.parent_task_id = t.task_id
            AND s.archived_at IS NULL
       ) st ON TRUE
      WHERE ${clauses.join(' AND ')}
      ORDER BY t.sort_order ASC, t.created_at ASC, t.task_id ASC
      LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );

  const hasMore = tasksRes.rows.length > limit;
  const filteredRows = hasMore ? tasksRes.rows.slice(0, limit) : tasksRes.rows;
  const total =
    tasksRes.rows.length > 0
      ? Number(tasksRes.rows[0].total_count ?? filteredRows.length)
      : 0;

  if (filteredRows.length === 0) {
    return {
      tasks: [],
      total: 0,
      limit,
      offset,
      hasMore: false,
      nextCursor: null,
    };
  }

  const loadedTaskIds = filteredRows.map((r) => r.task_id);
  const [assigneesRes, subtasksPreviewRes] = await Promise.all([
    runWorkspacesQuery<{
      task_id: string;
      sitto_account_id: string;
      work_modality: WorkModality | null;
    }>(
      wsPool,
      'ws_tasks.hydrateAssignees',
      `SELECT ta.task_id, ta.sitto_account_id, pm.work_modality
         FROM ws_task_assignees ta
    LEFT JOIN ws_project_members pm
           ON pm.project_id = $1
          AND pm.sitto_account_id = ta.sitto_account_id
        WHERE ta.task_id = ANY($2::uuid[])
        ORDER BY ta.assigned_at ASC`,
      [projectId, loadedTaskIds]
    ),
    runWorkspacesQuery<{
      task_id: string;
      parent_task_id: string;
      code: string;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
      due_at: Date | string | null;
    }>(
      wsPool,
      'ws_tasks.hydrateSubtasksPreview',
      `SELECT task_id, parent_task_id, code, title, status, priority, due_at
         FROM ws_tasks
        WHERE parent_task_id = ANY($1::uuid[])
        ORDER BY position ASC, created_at ASC`,
      [loadedTaskIds]
    ),
  ]);

  const subtaskIds = subtasksPreviewRes.rows.map((s) => s.task_id);
  const subAssigneesRes =
    subtaskIds.length > 0
      ? await runWorkspacesQuery<{
          task_id: string;
          sitto_account_id: string;
          work_modality: WorkModality | null;
        }>(
          wsPool,
          'ws_tasks.hydrateSubtaskAssignees',
          `SELECT ta.task_id, ta.sitto_account_id, pm.work_modality
             FROM ws_task_assignees ta
        LEFT JOIN ws_project_members pm
               ON pm.project_id = $1
              AND pm.sitto_account_id = ta.sitto_account_id
            WHERE ta.task_id = ANY($2::uuid[])`,
          [projectId, subtaskIds]
        )
      : { rows: [] };

  const [profileMap, typeBadgeMap, mySubRes] = await Promise.all([
    hydrateIamProfilesMap([
      ...assigneesRes.rows.map((r) => r.sitto_account_id),
      ...subAssigneesRes.rows.map((r) => r.sitto_account_id),
    ]),
    hydrateTaskTypeBadgesMap(
      filteredRows
        .map((r) => r.work_item_type_id)
        .filter((id): id is string => Boolean(id))
    ),
    filters?.viewerAccountId
      ? runWorkspacesQuery<{ task_id: string }>(
          wsPool,
          'ws_tasks.mySubscriptions',
          `SELECT task_id FROM ws_task_subscribers WHERE sitto_account_id = $1 AND task_id = ANY($2::uuid[])`,
          [filters.viewerAccountId, loadedTaskIds]
        )
      : Promise.resolve({ rows: [] as Array<{ task_id: string }> }),
  ]);
  const subscribedSet = new Set(mySubRes.rows.map((r) => r.task_id));

  const assigneesByTask = new Map<string, TaskAssigneeDto[]>();
  for (const row of [...assigneesRes.rows, ...subAssigneesRes.rows]) {
    const profile = profileMap.get(row.sitto_account_id);
    const list = assigneesByTask.get(row.task_id) ?? [];
    list.push({
      sittoAccountId: row.sitto_account_id,
      handle: profile?.handle ?? 'usuario',
      fullName: profile?.fullName ?? 'Integrante',
      avatarUrl: profile?.avatarUrl ?? null,
      workModality: row.work_modality ?? undefined,
    });
    assigneesByTask.set(row.task_id, list);
  }

  const subtasksByParent = new Map<string, TaskSubtaskSummaryDto[]>();
  for (const s of subtasksPreviewRes.rows) {
    const list = subtasksByParent.get(s.parent_task_id) ?? [];
    list.push({
      taskId: s.task_id,
      code: s.code,
      title: s.title,
      status: s.status,
      priority: s.priority,
      dueAt: s.due_at ? toIso(s.due_at) : null,
      assignees: assigneesByTask.get(s.task_id) ?? [],
    });
    subtasksByParent.set(s.parent_task_id, list);
  }

  const tasks: TaskSummaryDto[] = filteredRows.map((t) => ({
    taskId: t.task_id,
    projectId: t.project_id,
    parentTaskId: t.parent_task_id ?? null,
    boardId: t.board_id ?? null,
    columnId: t.column_id ?? null,
    code: t.code,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    areaTag: t.area_tag,
    labels: sanitizeLabels(t.labels_json),
    startAt: t.start_at ? toIso(t.start_at) : null,
    dueAt: t.due_at ? toIso(t.due_at) : null,
    sequenceNum:
      t.sequence_num !== null && t.sequence_num !== undefined
        ? Number(t.sequence_num)
        : null,
    sortOrder: Number(t.sort_order ?? SORT_ORDER_GAP),
    stateGroup: t.col_state_group ?? mapStatusToStateGroup(t.status),
    position: Number(t.position ?? 0),
    version: Number(t.version ?? 1),
    checklist: sanitizeChecklist(t.checklist_json),
    assignees: assigneesByTask.get(t.task_id) ?? [],
    subtaskCount: Number(t.subtask_count ?? 0),
    subtaskDoneCount: Number(t.subtask_done_count ?? 0),
    subtasks: subtasksByParent.get(t.task_id) ?? [],
    attachmentCount: Number(t.attachment_count ?? 0),
    commentCount: Number(t.comment_count ?? 0),
    workItemTypeId: t.work_item_type_id ?? null,
    workItemType: t.work_item_type_id ? typeBadgeMap.get(t.work_item_type_id) ?? null : null,
    estimatePoints:
      t.estimate_points !== null && t.estimate_points !== undefined
        ? Number(t.estimate_points)
        : null,
    customProperties:
      t.custom_properties_json && typeof t.custom_properties_json === 'object'
        ? t.custom_properties_json
        : {},
    isSubscribed: filters?.viewerAccountId ? subscribedSet.has(t.task_id) : undefined,
    subscriberCount: Number(t.subscriber_count ?? 0),
    archivedAt: t.archived_at ? toIso(t.archived_at) : null,
    createdBy: t.created_by,
    createdAt: toIso(t.created_at),
    updatedAt: toIso(t.updated_at),
  }));

  const lastTask = tasks[tasks.length - 1];
  const nextCursor =
    hasMore && lastTask
      ? encodeTaskCursor({
          sortOrder: lastTask.sortOrder,
          createdAt: lastTask.createdAt,
          taskId: lastTask.taskId,
        })
      : null;

  return {
    tasks,
    total,
    limit,
    offset,
    hasMore,
    nextCursor,
  };
}

export async function hydrateTasksList(
  projectId: string,
  taskIds?: string[],
  filters?: {
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeId?: string;
    label?: string;
    dueFilter?: DueFilter;
    boardId?: string;
    columnId?: string;
    parentTaskId?: string | null;
    includeSubtasks?: boolean;
    workItemTypeId?: string;
    viewerAccountId?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }
): Promise<TaskSummaryDto[]> {
  const res = await hydrateTasksInternal(projectId, taskIds, filters);
  return res.tasks;
}

export async function listProjectTasksPaginated(params: {
  projectId: string;
  sittoAccountId: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  label?: string;
  dueFilter?: DueFilter;
  boardId?: string;
  columnId?: string;
  parentTaskId?: string | null;
  includeSubtasks?: boolean;
  includeArchived?: boolean;
  workItemTypeId?: string;
  search?: string;
  limit?: number;
  offset?: number;
  cursor?: TaskCursorPayload | null;
}): Promise<PaginatedTasksResultDto> {
  const { project } = await assertProjectMembership(
    params.projectId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();
  try {
    await ensureDefaultBoardForProjectTx(client, project.project_id, params.sittoAccountId);
  } finally {
    client.release();
  }

  return hydrateTasksInternal(project.project_id, undefined, {
    status: params.status,
    priority: params.priority,
    assigneeId: params.assigneeId,
    label: params.label,
    dueFilter: params.dueFilter,
    boardId: params.boardId,
    columnId: params.columnId,
    parentTaskId: params.parentTaskId,
    includeSubtasks: params.includeSubtasks,
    includeArchived: params.includeArchived,
    workItemTypeId: params.workItemTypeId,
    viewerAccountId: params.sittoAccountId,
    search: params.search,
    limit: params.limit,
    offset: params.offset,
    cursor: params.cursor,
  });
}

export async function listProjectTasks(params: {
  projectId: string;
  sittoAccountId: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  label?: string;
  dueFilter?: DueFilter;
  boardId?: string;
  columnId?: string;
  parentTaskId?: string | null;
  includeSubtasks?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<TaskSummaryDto[]> {
  const res = await listProjectTasksPaginated(params);
  return res.tasks;
}

export async function createProjectTask(params: {
  projectId: string;
  sittoAccountId: string;
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  areaTag?: string;
  labels?: string[];
  startAt?: string | null;
  dueAt?: string | null;
  parentTaskId?: string | null;
  boardId?: string | null;
  columnId?: string | null;
  checklist?: ChecklistItemDto[];
  assigneeIds?: string[];
  workItemTypeId?: string | null;
  estimatePoints?: number | null;
  customProperties?: Record<string, unknown>;
}): Promise<TaskDetailDto> {
  const cleanTitle = String(params.title ?? '').trim();
  if (cleanTitle.length < 2 || cleanTitle.length > TEXT_LIMITS.TASK_TITLE_MAX) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TASK_TITLE',
      `El título de la tarea debe tener entre 2 y ${TEXT_LIMITS.TASK_TITLE_MAX} caracteres.`
    );
  }

  let status: TaskStatus =
    params.status && VALID_TASK_STATUSES.has(params.status) ? params.status : 'TODO';
  const priority: TaskPriority =
    params.priority && VALID_TASK_PRIORITIES.has(params.priority)
      ? params.priority
      : 'MEDIUM';
  const areaTag = String(params.areaTag ?? 'General').trim().slice(0, 60) || 'General';
  const labels = sanitizeLabels(params.labels);
  const description = String(params.description ?? '').trim().slice(0, TEXT_LIMITS.TASK_DESC_MAX);
  const startAt = params.startAt ? parseDueAt(params.startAt) : null;
  const dueAt = parseDueAt(params.dueAt);
  if (startAt && dueAt && dueAt < startAt) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TASK_DATES',
      'La fecha límite no puede ser anterior a la fecha de inicio.'
    );
  }
  const checklist = sanitizeChecklist(params.checklist);

  await ensureWorkspacesPgSchema();
  const taskId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'projects.create_task',
    async (client) => {
      const { project, membership } = await assertProjectMembership(
        params.projectId,
        params.sittoAccountId,
        client
      );
    assertNotViewer(membership);

    // Serializa numeración de código de tarea y validación de tablero por proyecto
    await client.query(
      `SELECT project_id FROM ws_projects WHERE project_id = $1 FOR UPDATE`,
      [project.project_id]
    );

    let validatedParentId: string | null = null;
    if (params.parentTaskId && String(params.parentTaskId).trim() !== '') {
      const parentId = assertUuid(String(params.parentTaskId), 'parentTaskId');
      const pRes = await client.query<{ task_id: string; project_id: string; parent_task_id: string | null }>(
        `SELECT task_id, project_id, parent_task_id
           FROM ws_tasks
          WHERE task_id = $1
          LIMIT 1`,
        [parentId]
      );
      if (
        pRes.rows.length === 0 ||
        pRes.rows[0].project_id !== project.project_id ||
        pRes.rows[0].parent_task_id !== null
      ) {
        throw new WorkspacesPgError(
          422,
          'INVALID_PARENT_TASK',
          'La tarea padre debe pertenecer al mismo proyecto y ser de primer nivel.'
        );
      }
      validatedParentId = parentId;
    }

    const defaultBoard = await ensureDefaultBoardForProjectTx(
      client,
      project.project_id,
      params.sittoAccountId
    );

    let targetBoardId: string = defaultBoard.boardId;
    let targetColumn: RawKanbanColumnRow | null = null;

    if (params.columnId && String(params.columnId).trim() !== '') {
      const colId = assertUuid(String(params.columnId), 'columnId');
      const colRes = await client.query<RawKanbanColumnRow>(
        `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
           FROM ws_kanban_columns
          WHERE column_id = $1 AND project_id = $2
          LIMIT 1`,
        [colId, project.project_id]
      );
      if (colRes.rows.length === 0) {
        throw new WorkspacesPgError(
          422,
          'INVALID_COLUMN',
          'La columna Kanban seleccionada no pertenece a este proyecto.'
        );
      }
      targetColumn = colRes.rows[0];
      targetBoardId = targetColumn.board_id;
      status = targetColumn.mapped_status;
    } else {
      let cols = defaultBoard.columns;
      if (params.boardId && String(params.boardId).trim() !== '') {
        const bId = assertUuid(String(params.boardId), 'boardId');
        const bCols = await client.query<RawKanbanColumnRow>(
          `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
             FROM ws_kanban_columns
            WHERE board_id = $1 AND project_id = $2
            ORDER BY position ASC`,
          [bId, project.project_id]
        );
        if (bCols.rows.length > 0) {
          targetBoardId = bId;
          cols = bCols.rows;
        }
      }
      targetColumn =
        cols.find((c) => c.mapped_status === status) ?? cols[0] ?? null;
      if (targetColumn) {
        status = targetColumn.mapped_status;
      }
    }

    if (!validatedParentId && targetColumn && targetColumn.wip_limit !== null) {
      const cntRes = await client.query<{ cnt: string | number }>(
        `SELECT COUNT(*) AS cnt
           FROM ws_tasks
          WHERE column_id = $1
            AND parent_task_id IS NULL`,
        [targetColumn.column_id]
      );
      const wipCheck = evaluateWipTransition({
        currentCountInTarget: Number(cntRes.rows[0]?.cnt ?? 0),
        wipLimit: targetColumn.wip_limit,
        wipMode: targetColumn.wip_mode,
        isSameColumn: false,
      });
      if (wipCheck.blocked) {
        throw new WorkspacesPgError(
          422,
          'WIP_LIMIT_EXCEEDED',
          `La columna "${targetColumn.name}" alcanzó su límite estricto de ${targetColumn.wip_limit} tarjetas en curso.`
        );
      }
    }

    const validatedAssignees = await validateAndDedupeProjectAssignees(
      client,
      project.project_id,
      params.assigneeIds ?? []
    );

    const resolvedType = await resolveWorkItemTypeForProjectTx(
      client,
      project.project_id,
      params.workItemTypeId,
      params.sittoAccountId
    );
    const estimatePoints =
      params.estimatePoints !== undefined &&
      params.estimatePoints !== null &&
      String(params.estimatePoints).trim() !== ''
        ? Math.max(0, Math.min(100, Math.trunc(Number(params.estimatePoints))))
        : null;
    if (estimatePoints !== null && !Number.isFinite(estimatePoints)) {
      throw new WorkspacesPgError(422, 'INVALID_ESTIMATE', 'Los puntos de estimación deben estar entre 0 y 100.');
    }
    const sanitizedCustomProps = await validateTaskCustomPropertiesTx(client, {
      projectId: project.project_id,
      workItemTypeId: resolvedType.typeId,
      rawCustomProperties: params.customProperties,
      enforceRequired: Boolean(params.workItemTypeId),
    });

    await runWorkspacesQuery(
      client,
      'ws_tasks.advisory_lock',
      `SELECT pg_advisory_xact_lock(hashtext('ws_task_seq:' || $1::text))`,
      [project.project_id]
    );
    const prefix = `${project.code}-`;
    const seqRes = await runWorkspacesQuery<{ max_seq: string | number }>(
      client,
      'ws_tasks.nextCodeSeq',
      `SELECT COALESCE(MAX(COALESCE(
                sequence_num,
                CASE
                  WHEN LEFT(code, LENGTH($2)) = $2 AND SUBSTRING(code FROM LENGTH($2) + 1) ~ '^[0-9]+$'
                  THEN SUBSTRING(code FROM LENGTH($2) + 1)::int
                  ELSE 0
                END
              )), 0) AS max_seq
         FROM ws_tasks
        WHERE project_id = $1`,
      [project.project_id, prefix]
    );
    const maxSeq = Number(seqRes.rows[0]?.max_seq ?? 0);
    const nextSeq = maxSeq + 1;
    const nextCode = `${project.code}-${nextSeq}`.slice(0, 24);

    const posRes = await runWorkspacesQuery<{
      max_pos: number | null;
      max_sort: number | null;
    }>(
      client,
      'ws_tasks.nextSortOrder',
      targetColumn
        ? `SELECT MAX(position)::int AS max_pos, MAX(sort_order)::double precision AS max_sort
             FROM ws_tasks WHERE column_id = $1 AND archived_at IS NULL`
        : `SELECT MAX(position)::int AS max_pos, MAX(sort_order)::double precision AS max_sort
             FROM ws_tasks WHERE project_id = $1 AND status = $2 AND archived_at IS NULL`,
      targetColumn ? [targetColumn.column_id] : [project.project_id, status]
    );
    const nextPosition = Number(posRes.rows[0]?.max_pos ?? -1) + 1;
    const nextSortOrder = Number(posRes.rows[0]?.max_sort ?? 0) + SORT_ORDER_GAP;

    await runWorkspacesQuery(
      client,
      'projects.create_task.insert',
      `INSERT INTO ws_tasks (
         task_id, project_id, parent_task_id, board_id, column_id, code, sequence_num, sort_order,
         title, description, status, priority, area_tag, labels_json, start_at, due_at,
         position, checklist_json, work_item_type_id, estimate_points, custom_properties_json,
         version, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18::jsonb, $19, $20, $21::jsonb, 1, $22)`,
      [
        taskId,
        project.project_id,
        validatedParentId,
        targetBoardId,
        targetColumn?.column_id ?? null,
        nextCode,
        nextSeq,
        nextSortOrder,
        cleanTitle,
        description,
        status,
        priority,
        areaTag,
        JSON.stringify(labels),
        startAt,
        dueAt,
        nextPosition,
        JSON.stringify(checklist),
        resolvedType.typeId,
        estimatePoints,
        JSON.stringify(sanitizedCustomProps),
        params.sittoAccountId,
      ]
    );

    for (const assigneeId of validatedAssignees) {
      await runWorkspacesQuery(
        client,
        'projects.create_task.insert_assignee',
        `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [taskId, assigneeId]
      );
    }

    await recordTaskActivityTx(client, {
      projectId: project.project_id,
      taskId,
      actorAccountId: params.sittoAccountId,
      fieldName: 'task',
      verb: 'CREATED',
      newValue: `${nextCode}: ${cleanTitle}`,
    });

    await runWorkspacesQuery(
      client,
      'projects.create_task.touch_project',
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
  });

  const createdTask = await getTaskDetail({
    taskId,
    sittoAccountId: params.sittoAccountId,
  });
  if (createdTask.assignees.length > 0) {
    const actorProfile = (await hydrateIamProfilesMap([params.sittoAccountId])).get(
      params.sittoAccountId
    );
    await createWorkspaceNotifications({
      recipientAccountIds: createdTask.assignees.map((a) => a.sittoAccountId),
      actorAccountId: params.sittoAccountId,
      actorName: actorProfile?.fullName ?? '',
      actorHandle: actorProfile?.handle ?? '',
      eventType: 'TASK_ASSIGNED',
      title: `Te asignaron la tarea ${createdTask.code}`,
      body: createdTask.title,
      projectId: createdTask.projectId,
      taskId: createdTask.taskId,
    }).catch(() => {});
  }
  return createdTask;
}

export async function resolveTaskProjectMembership(
  taskId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{
  task: RawTaskRow;
  project: RawProjectRow;
  membership: RawMembershipRow;
}> {
  const validTaskId = assertUuid(taskId, 'taskId');
  await ensureWorkspacesPgSchema();
  const runner = client ?? getWorkspacesPgPool();

  const taskRes = await runner.query<RawTaskRow>(
    `SELECT * FROM ws_tasks WHERE task_id = $1 LIMIT 1`,
    [validTaskId]
  );
  if (taskRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'TASK_NOT_FOUND', 'La tarea solicitada no existe.');
  }

  const task = taskRes.rows[0];
  const { project, membership } = await assertProjectMembership(
    task.project_id,
    sittoAccountId,
    client
  );
  return { task, project, membership };
}

export async function getTaskDetail(params: {
  taskId: string;
  sittoAccountId: string;
}): Promise<TaskDetailDto> {
  const { task, project } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );

  const [summaries, subtasks, wsPool] = await Promise.all([
    hydrateTasksList(project.project_id, [task.task_id], {
      viewerAccountId: params.sittoAccountId,
    }),
    hydrateTasksList(project.project_id, undefined, {
      parentTaskId: task.task_id,
      includeSubtasks: true,
      viewerAccountId: params.sittoAccountId,
    }),
    Promise.resolve(getWorkspacesPgPool()),
  ]);
  const summary = summaries[0];
  if (!summary) {
    throw new WorkspacesPgError(404, 'TASK_NOT_FOUND', 'Tarea no encontrada.');
  }

  const [attRes, comRes, comCountRes, parentRes, colRes] = await Promise.all([
    wsPool.query<{
      attachment_id: string;
      task_id: string;
      kind: AttachmentKind;
      title: string;
      url: string;
      mime_type: string | null;
      size_bytes: number | null;
      original_size_bytes: number | null;
      content_encoding: string | null;
      has_binary: boolean;
      created_by: string;
      created_at: Date | string;
    }>(
      `SELECT attachment_id, task_id, kind, title, url, mime_type, size_bytes,
              original_size_bytes, content_encoding,
              (file_data IS NOT NULL) AS has_binary, created_by, created_at
         FROM ws_task_attachments
        WHERE task_id = $1
        ORDER BY created_at DESC`,
      [task.task_id]
    ),
    wsPool.query<{
      comment_id: string;
      task_id: string;
      author_account_id: string;
      body: string;
      parent_comment_id: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT comment_id, task_id, author_account_id, body, parent_comment_id, created_at, updated_at
         FROM ws_task_comments
        WHERE task_id = $1
        ORDER BY created_at ASC
        LIMIT 10`,
      [task.task_id]
    ),
    wsPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM ws_task_comments WHERE task_id = $1`,
      [task.task_id]
    ),
    task.parent_task_id
      ? wsPool.query<{ task_id: string; code: string; title: string }>(
          `SELECT task_id, code, title FROM ws_tasks WHERE task_id = $1 LIMIT 1`,
          [task.parent_task_id]
        )
      : Promise.resolve({ rows: [] as Array<{ task_id: string; code: string; title: string }> }),
    task.column_id
      ? wsPool.query<{ name: string }>(
          `SELECT name FROM ws_kanban_columns WHERE column_id = $1 LIMIT 1`,
          [task.column_id]
        )
      : Promise.resolve({ rows: [] as Array<{ name: string }> }),
  ]);

  const profileMap = await hydrateIamProfilesMap([
    ...attRes.rows.map((a) => a.created_by),
    ...comRes.rows.map((c) => c.author_account_id),
  ]);

  const parentRow = parentRes.rows[0] ?? null;

  return {
    ...summary,
    projectCode: project.code,
    projectName: project.name,
    projectColor: project.color,
    parentTask: parentRow
      ? {
          taskId: parentRow.task_id,
          code: parentRow.code,
          title: parentRow.title,
        }
      : null,
    subtasks,
    columnName: colRes.rows[0]?.name ?? null,
    attachments: attRes.rows.map((a) => ({
      attachmentId: a.attachment_id,
      taskId: a.task_id,
      kind: a.kind,
      title: a.title,
      url: a.url,
      mimeType: a.mime_type ?? null,
      sizeBytes: a.size_bytes !== null && a.size_bytes !== undefined ? Number(a.size_bytes) : null,
      originalSizeBytes:
        a.original_size_bytes !== null && a.original_size_bytes !== undefined
          ? Number(a.original_size_bytes)
          : null,
      contentEncoding: a.content_encoding === 'gzip' ? 'gzip' : 'identity',
      hasBinaryData: Boolean(a.has_binary),
      createdBy: a.created_by,
      creatorHandle: profileMap.get(a.created_by)?.handle ?? null,
      createdAt: toIso(a.created_at),
    })),
    comments: comRes.rows.map((c) => {
      const p = profileMap.get(c.author_account_id);
      return {
        commentId: c.comment_id,
        taskId: c.task_id,
        authorAccountId: c.author_account_id,
        authorHandle: p?.handle ?? 'usuario',
        authorName: p?.fullName ?? 'Integrante',
        authorAvatarUrl: p?.avatarUrl ?? null,
        body: c.body,
        parentCommentId: c.parent_comment_id,
        createdAt: toIso(c.created_at),
        updatedAt: toIso(c.updated_at),
      };
    }),
    commentsTotalCount: Number(comCountRes.rows[0]?.cnt ?? comRes.rows.length),
    commentsHasMore:
      Number(comCountRes.rows[0]?.cnt ?? comRes.rows.length) > comRes.rows.length,
  };
}

export async function updateProjectTask(params: {
  taskId: string;
  sittoAccountId: string;
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  areaTag?: string;
  labels?: string[];
  startAt?: string | null;
  dueAt?: string | null;
  boardId?: string | null;
  columnId?: string | null;
  position?: number;
  checklist?: ChecklistItemDto[];
  assigneeIds?: string[];
  workItemTypeId?: string | null;
  estimatePoints?: number | null;
  customProperties?: Record<string, unknown>;
  archived?: boolean;
  expectedVersion?: number;
}): Promise<TaskDetailDto> {
  await ensureWorkspacesPgSchema();
  let newlyAddedAssigneeIds: string[] = [];
  let notifyProjectId: string | null = null;
  let notifyOrgId: string | null = null;
  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'projects.update_task',
    async (client) => {
      const { task, project, membership } = await resolveTaskProjectMembership(
        params.taskId,
        params.sittoAccountId,
        client
      );
      notifyProjectId = project.project_id;
      notifyOrgId = project.org_id;
    assertNotViewer(membership);

    if (
      params.expectedVersion !== undefined &&
      Number(params.expectedVersion) !== Number(task.version ?? 1)
    ) {
      throw new WorkspacesPgError(
        409,
        'VERSION_CONFLICT',
        'La tarea fue modificada por otro integrante. Actualiza antes de guardar.'
      );
    }

    const nextTitle =
      params.title !== undefined ? String(params.title).trim() : task.title;
    if (nextTitle.length < 2 || nextTitle.length > TEXT_LIMITS.TASK_TITLE_MAX) {
      throw new WorkspacesPgError(
        422,
        'INVALID_TASK_TITLE',
        `El título debe tener entre 2 y ${TEXT_LIMITS.TASK_TITLE_MAX} caracteres.`
      );
    }

    const nextDesc =
      params.description !== undefined
        ? String(params.description).trim().slice(0, TEXT_LIMITS.TASK_DESC_MAX)
        : task.description;

    let nextStatus = task.status;
    let nextBoardId = task.board_id ?? null;
    let nextColumnId = task.column_id ?? null;

    if (params.columnId !== undefined && params.columnId !== null && String(params.columnId).trim() !== '') {
      const colId = assertUuid(String(params.columnId), 'columnId');
      const colRes = await client.query<RawKanbanColumnRow>(
        `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
           FROM ws_kanban_columns
          WHERE column_id = $1 AND project_id = $2
          LIMIT 1`,
        [colId, project.project_id]
      );
      if (colRes.rows.length === 0) {
        throw new WorkspacesPgError(
          422,
          'INVALID_COLUMN',
          'La columna Kanban no pertenece al proyecto.'
        );
      }
      const targetCol = colRes.rows[0];
      const isSameCol = targetCol.column_id === task.column_id;
      if (!isSameCol && !task.parent_task_id && targetCol.wip_limit !== null) {
        const cntRes = await client.query<{ cnt: string | number }>(
          `SELECT COUNT(*) AS cnt
             FROM ws_tasks
            WHERE column_id = $1 AND parent_task_id IS NULL`,
          [targetCol.column_id]
        );
        const wip = evaluateWipTransition({
          currentCountInTarget: Number(cntRes.rows[0]?.cnt ?? 0),
          wipLimit: targetCol.wip_limit,
          wipMode: targetCol.wip_mode,
          isSameColumn: false,
        });
        if (wip.blocked) {
          throw new WorkspacesPgError(
            422,
            'WIP_LIMIT_EXCEEDED',
            `La columna "${targetCol.name}" alcanzó su límite estricto WIP (${targetCol.wip_limit}).`
          );
        }
      }
      nextColumnId = targetCol.column_id;
      nextBoardId = targetCol.board_id;
      nextStatus = targetCol.mapped_status;
    } else if (params.status !== undefined) {
      if (!VALID_TASK_STATUSES.has(params.status)) {
        throw new WorkspacesPgError(
          422,
          'INVALID_TASK_STATUS',
          'Estado de tarea inválido.'
        );
      }
      nextStatus = params.status;
      if (nextStatus !== task.status) {
        const boardToSearch =
          (params.boardId && UUID_REGEX.test(params.boardId)
            ? params.boardId
            : task.board_id) ?? null;
        if (boardToSearch) {
          const colRes = await client.query<RawKanbanColumnRow>(
            `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
               FROM ws_kanban_columns
              WHERE board_id = $1 AND mapped_status = $2
              ORDER BY position ASC
              LIMIT 1`,
            [boardToSearch, nextStatus]
          );
          if (colRes.rows.length > 0) {
            const targetCol = colRes.rows[0];
            if (targetCol.column_id !== task.column_id && !task.parent_task_id && targetCol.wip_limit !== null) {
              const cntRes = await client.query<{ cnt: string | number }>(
                `SELECT COUNT(*) AS cnt
                   FROM ws_tasks
                  WHERE column_id = $1 AND parent_task_id IS NULL`,
                [targetCol.column_id]
              );
              const wip = evaluateWipTransition({
                currentCountInTarget: Number(cntRes.rows[0]?.cnt ?? 0),
                wipLimit: targetCol.wip_limit,
                wipMode: targetCol.wip_mode,
                isSameColumn: false,
              });
              if (wip.blocked) {
                throw new WorkspacesPgError(
                  422,
                  'WIP_LIMIT_EXCEEDED',
                  `La columna "${targetCol.name}" alcanzó su límite estricto WIP (${targetCol.wip_limit}).`
                );
              }
            }
            nextColumnId = targetCol.column_id;
            nextBoardId = targetCol.board_id;
          }
        }
      }
    }

    let nextPriority = task.priority;
    if (params.priority !== undefined) {
      if (!VALID_TASK_PRIORITIES.has(params.priority)) {
        throw new WorkspacesPgError(
          422,
          'INVALID_TASK_PRIORITY',
          'Prioridad de tarea inválida.'
        );
      }
      nextPriority = params.priority;
    }

    const nextArea =
      params.areaTag !== undefined
        ? String(params.areaTag).trim().slice(0, 60) || 'General'
        : task.area_tag;

    const nextLabels =
      params.labels !== undefined
        ? sanitizeLabels(params.labels)
        : sanitizeLabels(task.labels_json);

    const nextStart =
      params.startAt !== undefined
        ? params.startAt
          ? parseDueAt(params.startAt)
          : null
        : task.start_at
        ? toIso(task.start_at)
        : null;

    const nextDue =
      params.dueAt !== undefined
        ? parseDueAt(params.dueAt)
        : task.due_at
        ? toIso(task.due_at)
        : null;

    if (nextStart && nextDue && nextDue < nextStart) {
      throw new WorkspacesPgError(
        422,
        'INVALID_TASK_DATES',
        'La fecha límite no puede ser anterior a la fecha de inicio.'
      );
    }

    const nextPos =
      params.position !== undefined && Number.isFinite(Number(params.position))
        ? Math.max(0, Math.trunc(Number(params.position)))
        : Number(task.position ?? 0);

    const nextChecklist =
      params.checklist !== undefined
        ? sanitizeChecklist(params.checklist)
        : sanitizeChecklist(task.checklist_json);

    if (params.assigneeIds !== undefined) {
      const prevAssRes = await client.query<{ sitto_account_id: string }>(
        `SELECT sitto_account_id FROM ws_task_assignees WHERE task_id = $1`,
        [task.task_id]
      );
      const prevSet = new Set(prevAssRes.rows.map((r) => String(r.sitto_account_id)));
      const validatedAssignees = await validateAndDedupeProjectAssignees(
        client,
        project.project_id,
        params.assigneeIds
      );
      newlyAddedAssigneeIds = validatedAssignees.filter((id) => !prevSet.has(id));
      await client.query(`DELETE FROM ws_task_assignees WHERE task_id = $1`, [
        task.task_id,
      ]);
      for (const assigneeId of validatedAssignees) {
        await client.query(
          `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [task.task_id, assigneeId]
        );
      }
    }

    const nextArchivedAt =
      params.archived === true
        ? task.archived_at ?? new Date().toISOString()
        : params.archived === false
        ? null
        : task.archived_at ?? null;

    let nextWorkItemTypeId = task.work_item_type_id ?? null;
    if (params.workItemTypeId !== undefined) {
      if (params.workItemTypeId === null || params.workItemTypeId === '') {
        nextWorkItemTypeId = null;
      } else {
        const resolved = await resolveWorkItemTypeForProjectTx(
          client,
          project.project_id,
          params.workItemTypeId,
          params.sittoAccountId
        );
        nextWorkItemTypeId = resolved.typeId;
      }
    }

    let nextEstimate =
      task.estimate_points !== undefined && task.estimate_points !== null
        ? Number(task.estimate_points)
        : null;
    if (params.estimatePoints !== undefined) {
      if (params.estimatePoints === null || String(params.estimatePoints).trim() === '') {
        nextEstimate = null;
      } else {
        const num = Math.trunc(Number(params.estimatePoints));
        if (!Number.isFinite(num) || num < 0 || num > 100) {
          throw new WorkspacesPgError(
            422,
            'INVALID_ESTIMATE',
            'Los puntos de estimación deben estar entre 0 y 100.'
          );
        }
        nextEstimate = num;
      }
    }

    const baseCustomProps =
      task.custom_properties_json && typeof task.custom_properties_json === 'object'
        ? task.custom_properties_json
        : {};
    const nextCustomProperties =
      params.customProperties !== undefined
        ? await validateTaskCustomPropertiesTx(client, {
            projectId: project.project_id,
            workItemTypeId: nextWorkItemTypeId,
            rawCustomProperties: { ...baseCustomProps, ...params.customProperties },
            enforceRequired: Boolean(nextWorkItemTypeId && params.workItemTypeId !== undefined),
          })
        : baseCustomProps;

    if (nextColumnId && task.column_id && nextColumnId !== task.column_id) {
      const [assCntRes, comCntRes] = await Promise.all([
        client.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM ws_task_assignees WHERE task_id = $1`, [
          task.task_id,
        ]),
        client.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM ws_task_comments WHERE task_id = $1`, [
          task.task_id,
        ]),
      ]);
      await assertWorkflowTransitionAllowedTx(client, {
        projectId: project.project_id,
        workItemTypeId: nextWorkItemTypeId,
        fromColumnId: task.column_id,
        toColumnId: nextColumnId,
        actorRole: membership.project_role,
        hasAssignee: Number(assCntRes.rows[0]?.cnt ?? 0) > 0,
        hasEstimate: nextEstimate !== null,
        commentCount: Number(comCntRes.rows[0]?.cnt ?? 0),
      });
    }

    const updRes = await runWorkspacesQuery(
      client,
      'projects.update_task.save',
      `UPDATE ws_tasks
          SET title = $2,
              description = $3,
              status = $4,
              priority = $5,
              area_tag = $6,
              labels_json = $7::jsonb,
              start_at = $8,
              due_at = $9,
              board_id = $10,
              column_id = $11,
              position = $12,
              checklist_json = $13::jsonb,
              archived_at = $14,
              work_item_type_id = $15,
              estimate_points = $16,
              custom_properties_json = $17::jsonb,
              version = version + 1,
              updated_at = NOW()
        WHERE task_id = $1
          AND version = $18`,
      [
        task.task_id,
        nextTitle,
        nextDesc,
        nextStatus,
        nextPriority,
        nextArea,
        JSON.stringify(nextLabels),
        nextStart,
        nextDue,
        nextBoardId,
        nextColumnId,
        nextPos,
        JSON.stringify(nextChecklist),
        nextArchivedAt,
        nextWorkItemTypeId,
        nextEstimate,
        JSON.stringify(nextCustomProperties),
        Number(task.version ?? 1),
      ]
    );
    if (updRes.rowCount === 0) {
      throw new WorkspacesPgError(
        409,
        'VERSION_CONFLICT',
        'La tarea fue modificada simultáneamente.'
      );
    }

    if (nextTitle !== task.title) {
      await recordTaskActivityTx(client, {
        projectId: project.project_id,
        taskId: task.task_id,
        actorAccountId: params.sittoAccountId,
        fieldName: 'title',
        verb: 'UPDATED',
        oldValue: task.title,
        newValue: nextTitle,
      });
    }
    if (nextStatus !== task.status) {
      await recordTaskActivityTx(client, {
        projectId: project.project_id,
        taskId: task.task_id,
        actorAccountId: params.sittoAccountId,
        fieldName: 'status',
        verb: 'MOVED',
        oldValue: task.status,
        newValue: nextStatus,
      });
    }
    if (nextPriority !== task.priority) {
      await recordTaskActivityTx(client, {
        projectId: project.project_id,
        taskId: task.task_id,
        actorAccountId: params.sittoAccountId,
        fieldName: 'priority',
        verb: 'UPDATED',
        oldValue: task.priority,
        newValue: nextPriority,
      });
    }
    const prevDueIso = task.due_at ? toIso(task.due_at) : null;
    if (nextDue !== prevDueIso) {
      await recordTaskActivityTx(client, {
        projectId: project.project_id,
        taskId: task.task_id,
        actorAccountId: params.sittoAccountId,
        fieldName: 'dueAt',
        verb: 'UPDATED',
        oldValue: prevDueIso,
        newValue: nextDue,
      });
    }
    if (params.archived !== undefined) {
      const wasArchived = Boolean(task.archived_at);
      if (params.archived !== wasArchived) {
        await recordTaskActivityTx(client, {
          projectId: project.project_id,
          taskId: task.task_id,
          actorAccountId: params.sittoAccountId,
          fieldName: 'archivedAt',
          verb: 'ARCHIVED',
          oldValue: String(wasArchived),
          newValue: String(params.archived),
        });
      }
    }
    await runWorkspacesQuery(
      client,
      'projects.update_task.touch_project',
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
  });

  const updatedTask = await getTaskDetail({
    taskId: params.taskId,
    sittoAccountId: params.sittoAccountId,
  });
  if (newlyAddedAssigneeIds.length > 0 && notifyProjectId) {
    const actorProfile = (await hydrateIamProfilesMap([params.sittoAccountId])).get(
      params.sittoAccountId
    );
    await createWorkspaceNotifications({
      recipientAccountIds: newlyAddedAssigneeIds,
      actorAccountId: params.sittoAccountId,
      actorName: actorProfile?.fullName ?? '',
      actorHandle: actorProfile?.handle ?? '',
      eventType: 'TASK_ASSIGNED',
      title: `Te asignaron la tarea ${updatedTask.code}`,
      body: updatedTask.title,
      projectId: notifyProjectId,
      taskId: updatedTask.taskId,
      orgId: notifyOrgId,
    }).catch(() => {});
  }
  return updatedTask;
}

export async function deleteProjectTask(params: {
  taskId: string;
  sittoAccountId: string;
}): Promise<void> {
  const { task, project, membership } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  const perms = computeProjectPermissions(membership.project_role);
  if (!perms.canMutateTasks) {
    throw new WorkspacesPgError(
      403,
      'VIEWER_READ_ONLY',
      'Tu rol en este proyecto es Observador (solo lectura).'
    );
  }
  if (!perms.canDeleteAnyTask && task.created_by !== params.sittoAccountId) {
    throw new WorkspacesPgError(
      403,
      'TASK_DELETE_FORBIDDEN',
      'Solo el Líder/Editor del proyecto o quien creó la tarea puede eliminarla.'
    );
  }

  const wsPool = getWorkspacesPgPool();
  await wsPool.query(`DELETE FROM ws_tasks WHERE task_id = $1`, [task.task_id]);
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [project.project_id]
  );
}

export async function addTaskAttachment(params: {
  taskId: string;
  sittoAccountId: string;
  kind?: AttachmentKind;
  title: string;
  url: string;
}): Promise<TaskAttachmentDto> {
  const { task, project, membership } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  assertNotViewer(membership);

  const kind: AttachmentKind =
    params.kind && VALID_ATTACHMENT_KINDS.has(params.kind) ? params.kind : 'LINK';
  const cleanTitle = String(params.title ?? '').trim().slice(0, 180);
  if (!cleanTitle) {
    throw new WorkspacesPgError(
      422,
      'INVALID_ATTACHMENT_TITLE',
      'El título del recurso adjunto es obligatorio.'
    );
  }
  const cleanUrl = sanitizeAttachmentUrl(params.url);

  const attachmentId = generateUuidV7();
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<{
    attachment_id: string;
    task_id: string;
    kind: AttachmentKind;
    title: string;
    url: string;
    mime_type: string | null;
    size_bytes: number | null;
    created_by: string;
    created_at: Date | string;
  }>(
    `INSERT INTO ws_task_attachments (attachment_id, task_id, kind, title, url, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING attachment_id, task_id, kind, title, url, mime_type, size_bytes, created_by, created_at`,
    [attachmentId, task.task_id, kind, cleanTitle, cleanUrl, params.sittoAccountId]
  );
  await wsPool.query(
    `UPDATE ws_tasks SET updated_at = NOW() WHERE task_id = $1`,
    [task.task_id]
  );
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [project.project_id]
  );

  const profiles = await hydrateIamProfilesMap([params.sittoAccountId]);
  const row = res.rows[0];
  return {
    attachmentId: row.attachment_id,
    taskId: row.task_id,
    kind: row.kind,
    title: row.title,
    url: row.url,
    mimeType: row.mime_type ?? null,
    sizeBytes: row.size_bytes !== null && row.size_bytes !== undefined ? Number(row.size_bytes) : null,
    hasBinaryData: false,
    createdBy: row.created_by,
    creatorHandle: profiles.get(row.created_by)?.handle ?? null,
    createdAt: toIso(row.created_at),
  };
}

export async function addTaskFileAttachment(params: {
  taskId: string;
  sittoAccountId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  title?: string;
}): Promise<TaskAttachmentDto> {
  const { task, project, membership } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  assertNotViewer(membership);

  const validation = validateUploadedAttachmentBinary({
    fileName: params.fileName,
    mimeType: params.mimeType,
    buffer: params.buffer,
  });
  if (!validation.ok) {
    throw new WorkspacesPgError(422, validation.code, validation.message);
  }

  const cleanTitle =
    String(params.title ?? params.fileName ?? 'archivo').trim().slice(0, 180) ||
    'archivo';
  const attachmentId = generateUuidV7();
  const downloadUrl = `/api/v1/workspaces/tasks/${task.task_id}/attachments/${attachmentId}`;

  // Optimización raster + compresión gzip en servidor antes de persistir en PostgreSQL
  const originalSizeBytes = params.buffer.byteLength;
  let workingBuffer = params.buffer;
  let finalMimeType = validation.mimeType;

  if (validation.kind === 'IMAGE' && validation.mimeType !== 'image/gif') {
    const optimized = await optimizeRasterMediaBufferServer(params.buffer, {
      maxDimension: 1920,
      quality: 80,
      originalMime:
        validation.mimeType === 'image/png' ||
        validation.mimeType === 'image/jpeg' ||
        validation.mimeType === 'image/webp'
          ? validation.mimeType
          : undefined,
      originalExt:
        validation.mimeType === 'image/png'
          ? 'png'
          : validation.mimeType === 'image/jpeg'
            ? 'jpg'
            : 'webp',
    });
    workingBuffer = optimized.buffer;
    finalMimeType = optimized.mime;
  }

  const gzipped = await gzipAsync(workingBuffer, { level: 9 });
  const useGzip = gzipped.byteLength < workingBuffer.byteLength;
  const storedBuffer = useGzip ? gzipped : workingBuffer;
  const storedSizeBytes = storedBuffer.byteLength;
  const contentEncoding: 'gzip' | 'identity' = useGzip ? 'gzip' : 'identity';

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<{
    attachment_id: string;
    task_id: string;
    kind: AttachmentKind;
    title: string;
    url: string;
    mime_type: string | null;
    size_bytes: number | null;
    original_size_bytes: number | null;
    content_encoding: string | null;
    created_by: string;
    created_at: Date | string;
  }>(
    `INSERT INTO ws_task_attachments (
       attachment_id, task_id, kind, title, url, mime_type, size_bytes,
       original_size_bytes, content_encoding, file_data, created_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING attachment_id, task_id, kind, title, url, mime_type, size_bytes,
               original_size_bytes, content_encoding, created_by, created_at`,
    [
      attachmentId,
      task.task_id,
      validation.kind,
      cleanTitle,
      downloadUrl,
      finalMimeType,
      storedSizeBytes,
      originalSizeBytes,
      contentEncoding,
      storedBuffer,
      params.sittoAccountId,
    ]
  );

  await wsPool.query(
    `UPDATE ws_tasks SET updated_at = NOW() WHERE task_id = $1`,
    [task.task_id]
  );
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [project.project_id]
  );

  const profiles = await hydrateIamProfilesMap([params.sittoAccountId]);
  const row = res.rows[0];
  return {
    attachmentId: row.attachment_id,
    taskId: row.task_id,
    kind: row.kind,
    title: row.title,
    url: row.url,
    mimeType: row.mime_type ?? validation.mimeType,
    sizeBytes: Number(row.size_bytes ?? storedSizeBytes),
    originalSizeBytes: Number(row.original_size_bytes ?? originalSizeBytes),
    contentEncoding: row.content_encoding === 'gzip' ? 'gzip' : 'identity',
    hasBinaryData: true,
    createdBy: row.created_by,
    creatorHandle: profiles.get(row.created_by)?.handle ?? null,
    createdAt: toIso(row.created_at),
  };
}

export async function getTaskAttachmentBinary(params: {
  taskId: string;
  attachmentId: string;
  sittoAccountId: string;
}): Promise<{
  title: string;
  mimeType: string;
  sizeBytes: number;
  storedSizeBytes: number;
  fileData: Buffer;
}> {
  const validAttachmentId = assertUuid(params.attachmentId, 'attachmentId');
  const { task } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<{
    title: string;
    mime_type: string | null;
    size_bytes: number | null;
    original_size_bytes: number | null;
    content_encoding: string | null;
    file_data: Buffer | null;
  }>(
    `SELECT title, mime_type, size_bytes, original_size_bytes, content_encoding, file_data
       FROM ws_task_attachments
      WHERE attachment_id = $1 AND task_id = $2
      LIMIT 1`,
    [validAttachmentId, task.task_id]
  );

  if (res.rows.length === 0 || !res.rows[0].file_data) {
    throw new WorkspacesPgError(
      404,
      'ATTACHMENT_NOT_FOUND',
      'Archivo adjunto no encontrado.'
    );
  }

  const row = res.rows[0];
  const storedData = row.file_data;
  if (!storedData) {
    throw new WorkspacesPgError(
      404,
      'ATTACHMENT_NOT_FOUND',
      'Archivo adjunto no encontrado.'
    );
  }
  const fileData =
    row.content_encoding === 'gzip' ? await gunzipAsync(storedData) : storedData;
  return {
    title: row.title,
    mimeType: row.mime_type ?? 'application/octet-stream',
    sizeBytes: fileData.byteLength,
    storedSizeBytes: Number(row.size_bytes ?? storedData.byteLength),
    fileData,
  };
}

export async function deleteTaskAttachment(params: {
  taskId: string;
  attachmentId: string;
  sittoAccountId: string;
}): Promise<void> {
  const validAttachmentId = assertUuid(params.attachmentId, 'attachmentId');
  const { task, membership } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  const perms = computeProjectPermissions(membership.project_role);
  if (!perms.canMutateTasks) {
    throw new WorkspacesPgError(
      403,
      'VIEWER_READ_ONLY',
      'Tu rol en este proyecto es Observador (solo lectura).'
    );
  }

  const wsPool = getWorkspacesPgPool();
  const attRes = await wsPool.query<{ attachment_id: string; created_by: string }>(
    `SELECT attachment_id, created_by
       FROM ws_task_attachments
      WHERE attachment_id = $1 AND task_id = $2
      LIMIT 1`,
    [validAttachmentId, task.task_id]
  );

  if (attRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'ATTACHMENT_NOT_FOUND',
      'Adjunto no encontrado en esta tarea.'
    );
  }

  if (!perms.canDeleteAnyTask && attRes.rows[0].created_by !== params.sittoAccountId) {
    throw new WorkspacesPgError(
      403,
      'ATTACHMENT_DELETE_FORBIDDEN',
      'Solo el Líder/Editor del proyecto o quien adjuntó el recurso puede eliminarlo.'
    );
  }

  await wsPool.query(`DELETE FROM ws_task_attachments WHERE attachment_id = $1`, [
    validAttachmentId,
  ]);
}

export async function listTaskCommentsPaged(params: {
  taskId: string;
  sittoAccountId: string;
  limit?: number;
  offset?: number;
}): Promise<{
  comments: TaskCommentDto[];
  limit: number;
  offset: number;
  totalCount: number;
  hasMore: boolean;
}> {
  const { task } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();
  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 10)), 50);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));

  const [rowsRes, countRes] = await Promise.all([
    wsPool.query<{
      comment_id: string;
      task_id: string;
      author_account_id: string;
      body: string;
      parent_comment_id: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT comment_id, task_id, author_account_id, body, parent_comment_id, created_at, updated_at
         FROM ws_task_comments
        WHERE task_id = $1
        ORDER BY created_at ASC
        LIMIT $2 OFFSET $3`,
      [task.task_id, limit, offset]
    ),
    wsPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM ws_task_comments WHERE task_id = $1`,
      [task.task_id]
    ),
  ]);

  const profileMap = await hydrateIamProfilesMap(
    rowsRes.rows.map((c) => c.author_account_id)
  );
  const totalCount = Number(countRes.rows[0]?.cnt ?? 0);
  const comments: TaskCommentDto[] = rowsRes.rows.map((c) => {
    const p = profileMap.get(c.author_account_id);
    return {
      commentId: c.comment_id,
      taskId: c.task_id,
      authorAccountId: c.author_account_id,
      authorHandle: p?.handle ?? 'usuario',
      authorName: p?.fullName ?? 'Integrante',
      authorAvatarUrl: p?.avatarUrl ?? null,
      body: c.body,
      parentCommentId: c.parent_comment_id,
      createdAt: toIso(c.created_at),
      updatedAt: toIso(c.updated_at),
    };
  });

  return {
    comments,
    limit,
    offset,
    totalCount,
    hasMore: offset + comments.length < totalCount,
  };
}

export async function addTaskComment(params: {
  taskId: string;
  sittoAccountId: string;
  body: string;
  parentCommentId?: string | null;
}): Promise<TaskCommentDto> {
  const { task, project, membership } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  assertNotViewer(membership);

  const cleanBody = String(params.body ?? '').trim();
  if (!cleanBody || cleanBody.length > TEXT_LIMITS.COMMENT_BODY_MAX) {
    throw new WorkspacesPgError(
      422,
      'INVALID_COMMENT_BODY',
      `El mensaje debe tener entre 1 y ${TEXT_LIMITS.COMMENT_BODY_MAX} caracteres.`
    );
  }

  const wsPool = getWorkspacesPgPool();
  let validatedParentId: string | null = null;
  if (params.parentCommentId && String(params.parentCommentId).trim() !== '') {
    const parentId = assertUuid(String(params.parentCommentId), 'parentCommentId');
    const parentRes = await wsPool.query<{ comment_id: string }>(
      `SELECT comment_id
         FROM ws_task_comments
        WHERE comment_id = $1 AND task_id = $2
        LIMIT 1`,
      [parentId, task.task_id]
    );
    if (parentRes.rows.length === 0) {
      throw new WorkspacesPgError(
        422,
        'INVALID_PARENT_COMMENT',
        'El comentario padre no pertenece a esta tarea.'
      );
    }
    validatedParentId = parentId;
  }

  const commentId = generateUuidV7();
  const res = await wsPool.query<{
    comment_id: string;
    task_id: string;
    author_account_id: string;
    body: string;
    parent_comment_id: string | null;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `INSERT INTO ws_task_comments (comment_id, task_id, author_account_id, body, parent_comment_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING comment_id, task_id, author_account_id, body, parent_comment_id, created_at, updated_at`,
    [commentId, task.task_id, params.sittoAccountId, cleanBody, validatedParentId]
  );
  await wsPool.query(
    `UPDATE ws_tasks SET updated_at = NOW() WHERE task_id = $1`,
    [task.task_id]
  );
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [project.project_id]
  );

  const profiles = await hydrateIamProfilesMap([params.sittoAccountId]);
  const p = profiles.get(params.sittoAccountId);
  const row = res.rows[0];

  await (async () => {
    const [subsRes, assRes] = await Promise.all([
      wsPool
        .query<{ sitto_account_id: string }>(
          `SELECT sitto_account_id FROM ws_task_subscribers WHERE task_id = $1`,
          [task.task_id]
        )
        .catch(() => ({ rows: [] as Array<{ sitto_account_id: string }> })),
      wsPool.query<{ sitto_account_id: string }>(
        `SELECT sitto_account_id FROM ws_task_assignees WHERE task_id = $1`,
        [task.task_id]
      ),
    ]);
    await createWorkspaceNotifications({
      recipientAccountIds: [
        ...subsRes.rows.map((r) => r.sitto_account_id),
        ...assRes.rows.map((r) => r.sitto_account_id),
        task.created_by,
      ],
      actorAccountId: params.sittoAccountId,
      actorName: p?.fullName ?? '',
      actorHandle: p?.handle ?? '',
      eventType: 'TASK_COMMENT',
      title: `Nuevo comentario en ${task.code}: ${task.title}`,
      body: `${p?.fullName || `@${p?.handle || 'integrante'}`}: ${cleanBody.slice(0, 180)}`,
      projectId: project.project_id,
      taskId: task.task_id,
      orgId: project.org_id,
    });
  })().catch(() => {});

  return {
    commentId: row.comment_id,
    taskId: row.task_id,
    authorAccountId: row.author_account_id,
    authorHandle: p?.handle ?? 'usuario',
    authorName: p?.fullName ?? 'Integrante',
    authorAvatarUrl: p?.avatarUrl ?? null,
    body: row.body,
    parentCommentId: row.parent_comment_id,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function getAgileOverviewSnapshot(params: {
  sittoAccountId: string;
  orgIds?: string[];
  orgId?: string | null;
  personalOnly?: boolean;
}): Promise<AgileOverviewSnapshotDto> {
  const allProjects = await listMyProjects(params.sittoAccountId, {
    orgId: params.orgId,
    personalOnly: params.personalOnly,
  });
  const activeProjectsFull = allProjects.filter((p) => p.status === 'ACTIVE');
  const activeProjectIds = activeProjectsFull.map((p) => p.projectId);

  const modalityBreakdown: Record<WorkModality, number> = {
    OFICINA: 0,
    REMOTO: 0,
    COWORKING: 0,
    HIBRIDO: 0,
  };

  if (activeProjectIds.length === 0) {
    return {
      activeProjects: [],
      myAssignedTasks: [],
      urgentOrBlockedTasks: [],
      teamPresenceToday: [],
      modalityBreakdown,
      totals: {
        activeProjectCount: 0,
        openTaskCount: 0,
        blockedTaskCount: 0,
        myOpenTaskCount: 0,
      },
    };
  }

  const wsPool = getWorkspacesPgPool();
  const [myTasksRes, urgentRes, membersRes, countsRes] = await Promise.all([
    wsPool.query<{
      task_id: string;
      project_id: string;
      project_code: string;
      project_name: string;
      project_color: string;
      code: string;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
      area_tag: string;
      due_at: Date | string | null;
    }>(
      `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
              t.code, t.title, t.status, t.priority, t.area_tag, t.due_at
         FROM ws_tasks t
         JOIN ws_projects p ON p.project_id = t.project_id
         JOIN ws_task_assignees ta ON ta.task_id = t.task_id
        WHERE t.project_id = ANY($1::uuid[])
          AND ta.sitto_account_id = $2
          AND t.status <> 'DONE'
        ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
                 t.due_at ASC NULLS LAST,
                 t.updated_at DESC
        LIMIT 8`,
      [activeProjectIds, params.sittoAccountId]
    ),
    wsPool.query<{
      task_id: string;
      project_id: string;
      project_code: string;
      project_name: string;
      project_color: string;
      code: string;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
      area_tag: string;
      due_at: Date | string | null;
    }>(
      `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
              t.code, t.title, t.status, t.priority, t.area_tag, t.due_at
         FROM ws_tasks t
         JOIN ws_projects p ON p.project_id = t.project_id
        WHERE t.project_id = ANY($1::uuid[])
          AND (t.status = 'BLOCKED' OR (t.priority IN ('URGENT', 'HIGH') AND t.status <> 'DONE'))
        ORDER BY CASE WHEN t.status = 'BLOCKED' THEN 0 ELSE 1 END,
                 CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END,
                 t.due_at ASC NULLS LAST
        LIMIT 8`,
      [activeProjectIds]
    ),
    wsPool.query<{
      sitto_account_id: string;
      work_modality: WorkModality;
      project_code: string;
      project_name: string;
      updated_at: Date | string;
    }>(
      `SELECT DISTINCT ON (pm.sitto_account_id)
              pm.sitto_account_id, pm.work_modality, p.code AS project_code, p.name AS project_name, pm.updated_at
         FROM ws_project_members pm
         JOIN ws_projects p ON p.project_id = pm.project_id
        WHERE pm.project_id = ANY($1::uuid[])
        ORDER BY pm.sitto_account_id, pm.updated_at DESC
        LIMIT 100`,
      [activeProjectIds]
    ),
    wsPool.query<{
      open_count: string | number;
      blocked_count: string | number;
      my_open_count: string | number;
    }>(
      `SELECT COUNT(*) FILTER (WHERE t.status <> 'DONE') AS open_count,
              COUNT(*) FILTER (WHERE t.status = 'BLOCKED') AS blocked_count,
              COUNT(*) FILTER (
                WHERE t.status <> 'DONE'
                  AND EXISTS (
                    SELECT 1 FROM ws_task_assignees ta
                     WHERE ta.task_id = t.task_id AND ta.sitto_account_id = $2
                  )
              ) AS my_open_count
         FROM ws_tasks t
        WHERE t.project_id = ANY($1::uuid[])`,
      [activeProjectIds, params.sittoAccountId]
    ),
  ]);

  const memberProfiles = await hydrateIamProfilesMap(
    membersRes.rows.map((m) => m.sitto_account_id)
  );
  for (const m of membersRes.rows) {
    if (VALID_MODALITIES.has(m.work_modality)) {
      modalityBreakdown[m.work_modality] += 1;
    }
  }

  const mapTaskRef = (row: {
    task_id: string;
    project_id: string;
    project_code: string;
    project_name: string;
    project_color: string;
    code: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
    area_tag: string;
    due_at: Date | string | null;
  }): AgileOverviewTaskRefDto => ({
    taskId: row.task_id,
    projectId: row.project_id,
    projectCode: row.project_code,
    projectName: row.project_name,
    projectColor: row.project_color,
    code: row.code,
    title: row.title,
    status: row.status,
    priority: row.priority,
    areaTag: row.area_tag,
    dueAt: row.due_at ? toIso(row.due_at) : null,
  });

  const totalsRow = countsRes.rows[0];
  return {
    activeProjects: activeProjectsFull.slice(0, 4).map((p) => ({
      projectId: p.projectId,
      code: p.code,
      name: p.name,
      color: p.color,
      orgName: p.orgName,
      taskCount: p.taskCount,
      doneCount: p.doneCount,
      blockedCount: p.blockedCount,
      urgentCount: p.urgentCount,
      memberCount: p.memberCount,
      progressPct: p.progressPct,
      myRole: p.myRole,
    })),
    myAssignedTasks: myTasksRes.rows.map(mapTaskRef),
    urgentOrBlockedTasks: urgentRes.rows.map(mapTaskRef),
    teamPresenceToday: membersRes.rows.slice(0, 12).map((m) => {
      const p = memberProfiles.get(m.sitto_account_id);
      return {
        sittoAccountId: m.sitto_account_id,
        handle: p?.handle ?? 'usuario',
        fullName: p?.fullName ?? 'Integrante Sitto',
        avatarUrl: p?.avatarUrl ?? null,
        workModality: m.work_modality,
        projectCode: m.project_code,
        projectName: m.project_name,
      };
    }),
    modalityBreakdown,
    totals: {
      activeProjectCount: activeProjectsFull.length,
      openTaskCount: Number(totalsRow?.open_count ?? 0),
      blockedTaskCount: Number(totalsRow?.blocked_count ?? 0),
      myOpenTaskCount: Number(totalsRow?.my_open_count ?? 0),
    },
  };
}

export async function bulkUpdateProjectTasks(params: {
  projectId: string;
  sittoAccountId: string;
  taskIds: string[];
  status?: TaskStatus;
  columnId?: string;
  priority?: TaskPriority;
  assigneeIds?: string[];
  dueAt?: string | null;
  archived?: boolean;
}): Promise<{ updatedCount: number; taskIds: string[] }> {
  const uniqueIds = Array.from(
    new Set(
      (params.taskIds ?? [])
        .map((id) => String(id ?? '').trim())
        .filter((id) => UUID_REGEX.test(id))
    )
  );
  if (uniqueIds.length === 0) {
    throw new WorkspacesPgError(
      422,
      'BULK_TASKS_REQUIRED',
      'Selecciona al menos una tarea válida.'
    );
  }
  if (uniqueIds.length > 50) {
    throw new WorkspacesPgError(
      422,
      'BULK_LIMIT_EXCEEDED',
      'Puedes actualizar hasta 50 tareas en una sola operación.'
    );
  }

  if (params.status !== undefined && !VALID_TASK_STATUSES.has(params.status)) {
    throw new WorkspacesPgError(422, 'INVALID_TASK_STATUS', 'Estado inválido.');
  }
  if (
    params.priority !== undefined &&
    !VALID_TASK_PRIORITIES.has(params.priority)
  ) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TASK_PRIORITY',
      'Prioridad inválida.'
    );
  }
  const nextDue =
    params.dueAt !== undefined ? parseDueAt(params.dueAt) : undefined;

  await ensureWorkspacesPgSchema();

  return withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'projects.bulk_update_tasks',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canMutateTasks) {
        throw new WorkspacesPgError(
          403,
          'VIEWER_READ_ONLY',
          'Tu rol en este proyecto es Observador (solo lectura).'
        );
      }

      let targetCol: RawKanbanColumnRow | null = null;
      if (params.columnId) {
        const validColId = assertUuid(params.columnId, 'columnId');
        const colRes = await runWorkspacesQuery<RawKanbanColumnRow>(
          client,
          'projects.bulk.target_col',
          `SELECT column_id, board_id, project_id, name, mapped_status, state_group, description, color, wip_limit, wip_mode, position, is_done_column
             FROM ws_kanban_columns
            WHERE column_id = $1 AND project_id = $2
            LIMIT 1`,
          [validColId, access.project.project_id]
        );
        if (colRes.rows.length === 0) {
          throw new WorkspacesPgError(
            422,
            'INVALID_COLUMN',
            'La columna destino no pertenece a este proyecto.'
          );
        }
        targetCol = colRes.rows[0];
      } else if (params.status) {
        const colRes = await runWorkspacesQuery<RawKanbanColumnRow>(
          client,
          'projects.bulk.target_col_status',
          `SELECT kc.column_id, kc.board_id, kc.project_id, kc.name, kc.mapped_status, kc.state_group, kc.description, kc.color, kc.wip_limit, kc.wip_mode, kc.position, kc.is_done_column
             FROM ws_kanban_columns kc
             JOIN ws_kanban_boards kb ON kb.board_id = kc.board_id
            WHERE kc.project_id = $1 AND kc.mapped_status = $2
            ORDER BY kb.is_default DESC, kc.position ASC
            LIMIT 1`,
          [access.project.project_id, params.status]
        );
        targetCol = colRes.rows[0] ?? null;
      }

      const validatedAssignees =
        params.assigneeIds !== undefined
          ? await validateAndDedupeProjectAssignees(
              client,
              access.project.project_id,
              params.assigneeIds
            )
          : null;

      const lockRes = await runWorkspacesQuery<{
        task_id: string;
        status: TaskStatus;
        priority: TaskPriority;
        column_id: string | null;
      }>(
        client,
        'projects.bulk.lock_tasks',
        `SELECT task_id, status, priority, column_id
           FROM ws_tasks
          WHERE project_id = $1
            AND task_id = ANY($2::uuid[])
          ORDER BY task_id ASC
          FOR UPDATE`,
        [access.project.project_id, uniqueIds]
      );
      if (lockRes.rows.length === 0) {
        throw new WorkspacesPgError(
          404,
          'TASKS_NOT_FOUND',
          'No se encontraron tareas coincidentes en este proyecto.'
        );
      }

      const matchedIds = lockRes.rows.map((r) => r.task_id);
      const nextStatus = targetCol ? targetCol.mapped_status : params.status ?? null;
      const nextColId = targetCol ? targetCol.column_id : null;
      const nextBoardId = targetCol ? targetCol.board_id : null;

      await runWorkspacesQuery(
        client,
        'projects.bulk.update_rows',
        `UPDATE ws_tasks
            SET status = COALESCE($3, status),
                column_id = COALESCE($4, column_id),
                board_id = COALESCE($5, board_id),
                priority = COALESCE($6, priority),
                due_at = CASE WHEN $7::boolean THEN $8::timestamptz ELSE due_at END,
                archived_at = CASE
                  WHEN $9::boolean IS TRUE THEN COALESCE(archived_at, NOW())
                  WHEN $9::boolean IS FALSE THEN NULL
                  ELSE archived_at
                END,
                version = version + 1,
                updated_at = NOW()
          WHERE project_id = $1
            AND task_id = ANY($2::uuid[])`,
        [
          access.project.project_id,
          matchedIds,
          nextStatus,
          nextColId,
          nextBoardId,
          params.priority ?? null,
          params.dueAt !== undefined,
          nextDue ?? null,
          params.archived ?? null,
        ]
      );

      if (validatedAssignees !== null) {
        await runWorkspacesQuery(
          client,
          'projects.bulk.clear_assignees',
          `DELETE FROM ws_task_assignees WHERE task_id = ANY($1::uuid[])`,
          [matchedIds]
        );
        for (const accId of validatedAssignees) {
          await runWorkspacesQuery(
            client,
            'projects.bulk.insert_assignees',
            `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
             SELECT unnest($1::uuid[]), $2::uuid
             ON CONFLICT DO NOTHING`,
            [matchedIds, accId]
          );
        }
      }

      for (const tRow of lockRes.rows) {
        if (nextStatus && nextStatus !== tRow.status) {
          await recordTaskActivityTx(client, {
            projectId: access.project.project_id,
            taskId: tRow.task_id,
            actorAccountId: params.sittoAccountId,
            fieldName: 'status',
            verb: 'MOVED',
            oldValue: tRow.status,
            newValue: nextStatus,
            metadata: { bulk: true },
          });
        } else if (params.priority && params.priority !== tRow.priority) {
          await recordTaskActivityTx(client, {
            projectId: access.project.project_id,
            taskId: tRow.task_id,
            actorAccountId: params.sittoAccountId,
            fieldName: 'priority',
            verb: 'UPDATED',
            oldValue: tRow.priority,
            newValue: params.priority,
            metadata: { bulk: true },
          });
        } else if (params.archived !== undefined) {
          await recordTaskActivityTx(client, {
            projectId: access.project.project_id,
            taskId: tRow.task_id,
            actorAccountId: params.sittoAccountId,
            fieldName: 'archivedAt',
            verb: 'ARCHIVED',
            newValue: String(params.archived),
            metadata: { bulk: true },
          });
        }
      }

      await runWorkspacesQuery(
        client,
        'projects.bulk.touch_project',
        `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
        [access.project.project_id]
      );

      return { updatedCount: matchedIds.length, taskIds: matchedIds };
    }
  );
}

export interface WorkspaceSearchResultDto {
  projects: Array<{
    projectId: string;
    code: string;
    name: string;
    color: string;
    status: ProjectStatus;
  }>;
  tasks: Array<{
    taskId: string;
    projectId: string;
    projectCode: string;
    code: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
  }>;
  teams: Array<{
    teamId: string;
    code: string;
    name: string;
    area: string;
    color: string;
  }>;
}

export async function searchWorkspacesEntities(params: {
  sittoAccountId: string;
  orgIds: string[];
  orgId?: string | null;
  personalOnly?: boolean;
  query: string;
  limit?: number;
}): Promise<WorkspaceSearchResultDto> {
  await ensureWorkspacesPgSchema();
  const cleanQ = String(params.query ?? '').trim();
  if (!cleanQ) {
    return { projects: [], tasks: [], teams: [] };
  }
  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 12)), 20);
  const escapedQ = cleanQ.replace(/[\\%_]/g, '\\$&');
  const like = `%${escapedQ}%`;
  const wsPool = getWorkspacesPgPool();

  const filterOrgId =
    params.orgId && params.orgId.trim() !== ''
      ? assertUuid(params.orgId.trim(), 'orgId')
      : null;
  const scopedOrgIds = params.personalOnly
    ? []
    : filterOrgId
      ? params.orgIds.filter((id) => id === filterOrgId)
      : params.orgIds;
  const personalOnlyFlag = Boolean(params.personalOnly);

  const [projRes, taskRes, teamRes] = await Promise.all([
    runWorkspacesQuery<{
      project_id: string;
      code: string;
      name: string;
      color: string;
      status: ProjectStatus;
    }>(
      wsPool,
      'search.projects',
      `SELECT p.project_id, p.code, p.name, p.color, p.status
         FROM ws_projects p
        WHERE p.archived_at IS NULL
          AND (p.name ILIKE $3 ESCAPE '\\' OR p.code ILIKE $3 ESCAPE '\\')
          AND (
            ($5::boolean = TRUE AND p.org_id IS NULL)
            OR (
              $5::boolean = FALSE
              AND (
                ($6::uuid IS NULL AND (p.org_id IS NULL OR (CARDINALITY($2::uuid[]) > 0 AND p.org_id = ANY($2::uuid[]))))
                OR ($6::uuid IS NOT NULL AND p.org_id = $6::uuid)
              )
            )
          )
          AND (
            EXISTS (SELECT 1 FROM ws_project_members pm WHERE pm.project_id = p.project_id AND pm.sitto_account_id = $1)
            OR EXISTS (
              SELECT 1 FROM ws_project_teams pt
              JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
              JOIN ws_team_members tm ON tm.team_id = pt.team_id AND tm.sitto_account_id = $1
              WHERE pt.project_id = p.project_id
            )
            OR (p.visibility = 'ORGANIZATION' AND p.org_id IS NOT NULL AND CARDINALITY($2::uuid[]) > 0 AND p.org_id = ANY($2::uuid[]))
          )
        ORDER BY p.updated_at DESC
        LIMIT $4`,
      [params.sittoAccountId, scopedOrgIds, like, limit, personalOnlyFlag, filterOrgId]
    ),
    runWorkspacesQuery<{
      task_id: string;
      project_id: string;
      project_code: string;
      code: string;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
    }>(
      wsPool,
      'search.tasks',
      `SELECT tk.task_id, tk.project_id, p.code AS project_code,
              tk.code, tk.title, tk.status, tk.priority
         FROM ws_tasks tk
         JOIN ws_projects p ON p.project_id = tk.project_id
        WHERE p.archived_at IS NULL
          AND tk.archived_at IS NULL
          AND (tk.code ILIKE $3 ESCAPE '\\' OR tk.title ILIKE $3 ESCAPE '\\' OR tk.area_tag ILIKE $3 ESCAPE '\\')
          AND (
            ($5::boolean = TRUE AND p.org_id IS NULL)
            OR (
              $5::boolean = FALSE
              AND (
                ($6::uuid IS NULL AND (p.org_id IS NULL OR (CARDINALITY($2::uuid[]) > 0 AND p.org_id = ANY($2::uuid[]))))
                OR ($6::uuid IS NOT NULL AND p.org_id = $6::uuid)
              )
            )
          )
          AND (
            EXISTS (SELECT 1 FROM ws_project_members pm WHERE pm.project_id = p.project_id AND pm.sitto_account_id = $1)
            OR EXISTS (
              SELECT 1 FROM ws_project_teams pt
              JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
              JOIN ws_team_members tm ON tm.team_id = pt.team_id AND tm.sitto_account_id = $1
              WHERE pt.project_id = p.project_id
            )
            OR (p.visibility = 'ORGANIZATION' AND p.org_id IS NOT NULL AND CARDINALITY($2::uuid[]) > 0 AND p.org_id = ANY($2::uuid[]))
          )
        ORDER BY tk.updated_at DESC
        LIMIT $4`,
      [params.sittoAccountId, scopedOrgIds, like, limit, personalOnlyFlag, filterOrgId]
    ),
    runWorkspacesQuery<{
      team_id: string;
      code: string;
      name: string;
      area: string;
      color: string;
    }>(
      wsPool,
      'search.teams',
      `SELECT t.team_id, t.code, t.name, t.area, t.color
         FROM ws_teams t
         JOIN ws_team_members tm ON tm.team_id = t.team_id AND tm.sitto_account_id = $1
        WHERE t.status = 'ACTIVE'
          AND (t.name ILIKE $2 ESCAPE '\\' OR t.code ILIKE $2 ESCAPE '\\' OR t.area ILIKE $2 ESCAPE '\\')
          AND (
            ($4::boolean = TRUE AND t.org_id IS NULL)
            OR (
              $4::boolean = FALSE
              AND (
                ($5::uuid IS NULL AND (t.org_id IS NULL OR (CARDINALITY($6::uuid[]) > 0 AND t.org_id = ANY($6::uuid[]))))
                OR ($5::uuid IS NOT NULL AND t.org_id = $5::uuid)
              )
            )
          )
        ORDER BY t.updated_at DESC
        LIMIT $3`,
      [params.sittoAccountId, like, limit, personalOnlyFlag, filterOrgId, scopedOrgIds]
    ),
  ]);

  return {
    projects: projRes.rows.map((p) => ({
      projectId: p.project_id,
      code: p.code,
      name: p.name,
      color: p.color,
      status: p.status,
    })),
    tasks: taskRes.rows.map((t) => ({
      taskId: t.task_id,
      projectId: t.project_id,
      projectCode: t.project_code,
      code: t.code,
      title: t.title,
      status: t.status,
      priority: t.priority,
    })),
    teams: teamRes.rows.map((tm) => ({
      teamId: tm.team_id,
      code: tm.code,
      name: tm.name,
      area: tm.area,
      color: tm.color,
    })),
  };
}

export interface MyWorkSnapshotDto {
  assignedTasks: AgileOverviewTaskRefDto[];
  createdTasks: AgileOverviewTaskRefDto[];
  overdueTasks: AgileOverviewTaskRefDto[];
  dueTodayTasks: AgileOverviewTaskRefDto[];
  subscribedTasks?: AgileOverviewTaskRefDto[];
  stateGroupSummary?: Record<StateGroup, number>;
  activeProjects: Array<
    AgileOverviewProjectDto & {
      stateGroupCounts?: ProjectStateGroupCountsDto;
    }
  >;
  teamPresenceToday: AgileOverviewSnapshotDto['teamPresenceToday'];
  modalityBreakdown: Record<WorkModality, number>;
  totals: {
    activeProjectCount: number;
    assignedOpenCount: number;
    createdOpenCount: number;
    overdueCount: number;
    dueTodayCount: number;
    subscribedCount?: number;
  };
}

export async function getMyWorkSnapshot(params: {
  sittoAccountId: string;
  orgIds: string[];
  scopeOrgId?: string | null;
  personalOnly?: boolean;
}): Promise<MyWorkSnapshotDto> {
  const [projects, baseOverview] = await Promise.all([
    listMyProjects(params.sittoAccountId, {
      orgId: params.scopeOrgId ?? undefined,
      personalOnly: params.personalOnly,
      limit: 50,
    }),
    getAgileOverviewSnapshot(params),
  ]);
  const activeProjectsFull = projects.filter((p) => p.status === 'ACTIVE');
  const activeIds = activeProjectsFull.map((p) => p.projectId);

  if (activeIds.length === 0) {
    return {
      assignedTasks: [],
      createdTasks: [],
      overdueTasks: [],
      dueTodayTasks: [],
      subscribedTasks: [],
      stateGroupSummary: {
        BACKLOG: 0,
        UNSTARTED: 0,
        STARTED: 0,
        COMPLETED: 0,
        CANCELLED: 0,
      },
      activeProjects: [],
      teamPresenceToday: baseOverview.teamPresenceToday,
      modalityBreakdown: baseOverview.modalityBreakdown,
      totals: {
        activeProjectCount: 0,
        assignedOpenCount: 0,
        createdOpenCount: 0,
        overdueCount: 0,
        dueTodayCount: 0,
        subscribedCount: 0,
      },
    };
  }

  const wsPool = getWorkspacesPgPool();
  type RawRef = {
    task_id: string;
    project_id: string;
    project_code: string;
    project_name: string;
    project_color: string;
    code: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
    area_tag: string;
    due_at: Date | string | null;
    work_item_type_id: string | null;
    estimate_points: number | null;
  };

  const [createdRes, overdueRes, dueTodayRes, subscribedRes, assignedScopedRes, sgSummaryRes] =
    await Promise.all([
      runWorkspacesQuery<RawRef>(
        wsPool,
        'my_work.created',
        `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
                t.code, t.title, t.status, t.priority, t.area_tag, t.due_at, t.work_item_type_id, t.estimate_points
           FROM ws_tasks t
           JOIN ws_projects p ON p.project_id = t.project_id
          WHERE t.project_id = ANY($1::uuid[])
            AND t.created_by = $2
            AND t.archived_at IS NULL
            AND t.status <> 'DONE'
          ORDER BY t.created_at DESC
          LIMIT 16`,
        [activeIds, params.sittoAccountId]
      ),
      runWorkspacesQuery<RawRef>(
        wsPool,
        'my_work.overdue',
        `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
                t.code, t.title, t.status, t.priority, t.area_tag, t.due_at, t.work_item_type_id, t.estimate_points
           FROM ws_tasks t
           JOIN ws_projects p ON p.project_id = t.project_id
           JOIN ws_task_assignees ta ON ta.task_id = t.task_id AND ta.sitto_account_id = $2
          WHERE t.project_id = ANY($1::uuid[])
            AND t.archived_at IS NULL
            AND t.status <> 'DONE'
            AND t.due_at IS NOT NULL
            AND t.due_at < DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
          ORDER BY t.due_at ASC
          LIMIT 16`,
        [activeIds, params.sittoAccountId]
      ),
      runWorkspacesQuery<RawRef>(
        wsPool,
        'my_work.due_today',
        `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
                t.code, t.title, t.status, t.priority, t.area_tag, t.due_at, t.work_item_type_id, t.estimate_points
           FROM ws_tasks t
           JOIN ws_projects p ON p.project_id = t.project_id
           JOIN ws_task_assignees ta ON ta.task_id = t.task_id AND ta.sitto_account_id = $2
          WHERE t.project_id = ANY($1::uuid[])
            AND t.archived_at IS NULL
            AND t.status <> 'DONE'
            AND t.due_at >= DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
            AND t.due_at < (DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') + INTERVAL '1 day') AT TIME ZONE 'UTC'
          ORDER BY t.due_at ASC
          LIMIT 16`,
        [activeIds, params.sittoAccountId]
      ),
      runWorkspacesQuery<RawRef>(
        wsPool,
        'my_work.subscribed',
        `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
                t.code, t.title, t.status, t.priority, t.area_tag, t.due_at, t.work_item_type_id, t.estimate_points
           FROM ws_tasks t
           JOIN ws_projects p ON p.project_id = t.project_id
           JOIN ws_task_subscribers sb ON sb.task_id = t.task_id AND sb.sitto_account_id = $2
          WHERE t.project_id = ANY($1::uuid[])
            AND t.archived_at IS NULL
          ORDER BY t.updated_at DESC
          LIMIT 20`,
        [activeIds, params.sittoAccountId]
      ),
      runWorkspacesQuery<RawRef>(
        wsPool,
        'my_work.assigned_scoped',
        `SELECT t.task_id, t.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
                t.code, t.title, t.status, t.priority, t.area_tag, t.due_at, t.work_item_type_id, t.estimate_points
           FROM ws_tasks t
           JOIN ws_projects p ON p.project_id = t.project_id
           JOIN ws_task_assignees ta ON ta.task_id = t.task_id AND ta.sitto_account_id = $2
          WHERE t.project_id = ANY($1::uuid[])
            AND t.archived_at IS NULL
            AND t.status <> 'DONE'
          ORDER BY t.updated_at DESC
          LIMIT 25`,
        [activeIds, params.sittoAccountId]
      ),
      runWorkspacesQuery<{ sg: StateGroup; cnt: number }>(
        wsPool,
        'my_work.state_group_summary',
        `SELECT COALESCE(kc.state_group, CASE t.status
                  WHEN 'BACKLOG' THEN 'BACKLOG'
                  WHEN 'TODO' THEN 'UNSTARTED'
                  WHEN 'DONE' THEN 'COMPLETED'
                  ELSE 'STARTED'
                END) AS sg,
                COUNT(*)::int AS cnt
           FROM ws_tasks t
           JOIN ws_task_assignees ta ON ta.task_id = t.task_id AND ta.sitto_account_id = $2
      LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
          WHERE t.project_id = ANY($1::uuid[])
            AND t.archived_at IS NULL
          GROUP BY 1`,
        [activeIds, params.sittoAccountId]
      ),
    ]);

  const allTypeIds = [
    ...createdRes.rows,
    ...overdueRes.rows,
    ...dueTodayRes.rows,
    ...subscribedRes.rows,
    ...assignedScopedRes.rows,
  ]
    .map((r) => r.work_item_type_id)
    .filter((id): id is string => Boolean(id));
  const typeBadgeMap = await hydrateTaskTypeBadgesMap(allTypeIds);

  const mapRef = (row: RawRef): AgileOverviewTaskRefDto => ({
    taskId: row.task_id,
    projectId: row.project_id,
    projectCode: row.project_code,
    projectName: row.project_name,
    projectColor: row.project_color,
    code: row.code,
    title: row.title,
    status: row.status,
    priority: row.priority,
    areaTag: row.area_tag,
    dueAt: row.due_at ? toIso(row.due_at) : null,
    workItemType: row.work_item_type_id ? typeBadgeMap.get(row.work_item_type_id) ?? null : null,
    estimatePoints:
      row.estimate_points !== null && row.estimate_points !== undefined
        ? Number(row.estimate_points)
        : null,
  });

  const stateGroupSummary: Record<StateGroup, number> = {
    BACKLOG: 0,
    UNSTARTED: 0,
    STARTED: 0,
    COMPLETED: 0,
    CANCELLED: 0,
  };
  for (const r of sgSummaryRes.rows) {
    if (r.sg in stateGroupSummary) {
      stateGroupSummary[r.sg] = Number(r.cnt ?? 0);
    }
  }

  return {
    assignedTasks: assignedScopedRes.rows.map(mapRef),
    createdTasks: createdRes.rows.map(mapRef),
    overdueTasks: overdueRes.rows.map(mapRef),
    dueTodayTasks: dueTodayRes.rows.map(mapRef),
    subscribedTasks: subscribedRes.rows.map(mapRef),
    stateGroupSummary,
    activeProjects: activeProjectsFull.slice(0, 6).map((p) => ({
      projectId: p.projectId,
      code: p.code,
      name: p.name,
      color: p.color,
      orgName: p.orgName,
      taskCount: p.taskCount,
      doneCount: p.doneCount,
      blockedCount: p.blockedCount,
      urgentCount: p.urgentCount,
      memberCount: p.memberCount,
      progressPct: p.progressPct,
      myRole: p.myRole,
      stateGroupCounts: p.stateGroupCounts,
    })),
    teamPresenceToday: baseOverview.teamPresenceToday,
    modalityBreakdown: baseOverview.modalityBreakdown,
    totals: {
      activeProjectCount: activeProjectsFull.length,
      assignedOpenCount: assignedScopedRes.rows.length,
      createdOpenCount: createdRes.rows.length,
      overdueCount: overdueRes.rows.length,
      dueTodayCount: dueTodayRes.rows.length,
      subscribedCount: subscribedRes.rows.length,
    },
  };
}

/**
 * Elimina definitivamente un proyecto. Requiere rol Líder/Admin del proyecto
 * y que se escriba exactamente el nombre del proyecto como confirmación.
 * Las tablas dependientes (tareas, tableros, miembros, invitaciones, etiquetas,
 * vistas, flujos, etc.) se purgan por `ON DELETE CASCADE`; las reservas quedan
 * desvinculadas (`ON DELETE SET NULL`).
 */
export async function deleteProject(params: {
  projectId: string;
  sittoAccountId: string;
  confirmName: string;
}): Promise<{
  deleted: true;
  projectId: string;
  projectName: string;
  orgId: string | null;
}> {
  const { project } = await assertProjectLead(
    params.projectId,
    params.sittoAccountId
  );

  const typed = String(params.confirmName ?? '').trim().toLowerCase();
  if (!typed || typed !== String(project.name ?? '').trim().toLowerCase()) {
    throw new WorkspacesPgError(
      422,
      'WS_CONFIRM_NAME_MISMATCH',
      'El nombre escrito no coincide con el del proyecto.'
    );
  }

  await withWorkspacesTx(
    {
      sittoAccountId: params.sittoAccountId,
      activeOrgIds: project.org_id ? [project.org_id] : undefined,
    },
    'projects.delete_project',
    async (client) => {
      await runWorkspacesQuery(
        client,
        'projects.delete.notifications',
        `DELETE FROM ws_notifications WHERE project_id = $1`,
        [params.projectId]
      );
      const del = await runWorkspacesQuery(
        client,
        'projects.delete.project_row',
        `DELETE FROM ws_projects WHERE project_id = $1`,
        [params.projectId]
      );
      if ((del.rowCount ?? 0) !== 1) {
        throw new WorkspacesPgError(
          404,
          'PROJECT_NOT_FOUND',
          'El proyecto ya no existe.'
        );
      }
    }
  );

  return {
    deleted: true,
    projectId: params.projectId,
    projectName: project.name,
    orgId: project.org_id ?? null,
  };
}
