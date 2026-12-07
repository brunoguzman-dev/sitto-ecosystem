import { NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { getIamPgPool, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';

export type ProjectStatus = 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
export type ProjectRole = 'LEAD' | 'MEMBER' | 'VIEWER';
export type WorkModality = 'OFICINA' | 'REMOTO' | 'COWORKING' | 'HIBRIDO';
export type TaskStatus =
  | 'BACKLOG'
  | 'TODO'
  | 'IN_PROGRESS'
  | 'IN_REVIEW'
  | 'BLOCKED'
  | 'DONE';
export type TaskPriority = 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW';
export type AttachmentKind = 'LINK' | 'FILE' | 'IMAGE';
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
  joinedAt: string;
  updatedAt: string;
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
  myRole: ProjectRole;
  myModality: WorkModality;
  memberCount: number;
  taskCount: number;
  doneCount: number;
  blockedCount: number;
  urgentCount: number;
  progressPct: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskAttachmentDto {
  attachmentId: string;
  taskId: string;
  kind: AttachmentKind;
  title: string;
  url: string;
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

export interface TaskSummaryDto {
  taskId: string;
  projectId: string;
  projectCode?: string;
  projectName?: string;
  projectColor?: string;
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  areaTag: string;
  dueAt: string | null;
  position: number;
  checklist: ChecklistItemDto[];
  assignees: TaskAssigneeDto[];
  attachmentCount: number;
  commentCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDetailDto extends TaskSummaryDto {
  attachments: TaskAttachmentDto[];
  comments: TaskCommentDto[];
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

export class WorkspacesPgError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'WorkspacesPgError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function workspacesPgErrorResponse(err: unknown): Response {
  if (err instanceof WorkspacesPgError) {
    return NextResponse.json(
      { ok: false, error: err.message, code: err.code },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return iamPgErrorResponse(err);
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_PROJECT_STATUSES: ReadonlySet<ProjectStatus> =
  new Set<ProjectStatus>(['ACTIVE', 'PAUSED', 'ARCHIVED']);
const VALID_PROJECT_ROLES: ReadonlySet<ProjectRole> = new Set<ProjectRole>([
  'LEAD',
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

function assertUuid(val: string, fieldLabel = 'ID'): string {
  const trimmed = String(val ?? '').trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new WorkspacesPgError(
      400,
      'INVALID_UUID',
      `${fieldLabel} con formato UUID inválido.`
    );
  }
  return trimmed;
}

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

function sanitizeProjectColor(raw: unknown): string {
  const val = String(raw ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(val)) return val.toUpperCase();
  return '#6E8B14';
}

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

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return String(val ?? new Date().toISOString());
}

async function hydrateIamProfilesMap(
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
    const showEmail = privacy.showEmailInProjects !== false;
    const showSchedule = privacy.showScheduleInProjects !== false;
    map.set(row.sitto_account_id, {
      sittoAccountId: row.sitto_account_id,
      handle: row.handle,
      fullName: row.full_name,
      email: showEmail ? row.primary_email : null,
      avatarUrl: row.avatar_url ?? null,
      especialidad: row.especialidad ?? 'Integrante operativo',
      area: row.area ?? 'Operaciones',
      equipoNombre: row.equipo_nombre ?? 'Equipo Principal',
      horarioHabitual: showSchedule ? row.horario_habitual ?? '08:00 a 17:00' : null,
    });
  }

  return map;
}

async function hydrateOrgNamesMap(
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

async function resolveIamAccountByIdentifier(identifier: string): Promise<{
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

async function verifyOrgMembership(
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

async function assertProjectMembership(
  projectId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{ project: RawProjectRow; membership: RawMembershipRow }> {
  const validProjectId = assertUuid(projectId, 'projectId');
  await ensureWorkspacesPgSchema();
  const runner = client ?? getWorkspacesPgPool();

  const projRes = await runner.query<RawProjectRow>(
    `SELECT project_id, org_id, owner_account_id, code, name, description, color, budget_pyg, status, created_at, updated_at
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

  const memRes = await runner.query<RawMembershipRow>(
    `SELECT project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
       FROM ws_project_members
      WHERE project_id = $1 AND sitto_account_id = $2
      LIMIT 1`,
    [validProjectId, sittoAccountId]
  );

  if (memRes.rows.length === 0) {
    throw new WorkspacesPgError(
      403,
      'PROJECT_FORBIDDEN',
      'No eres miembro de este proyecto.'
    );
  }

  return { project: projRes.rows[0], membership: memRes.rows[0] };
}

async function assertProjectLead(
  projectId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{ project: RawProjectRow; membership: RawMembershipRow }> {
  const ctx = await assertProjectMembership(projectId, sittoAccountId, client);
  if (ctx.membership.project_role !== 'LEAD') {
    throw new WorkspacesPgError(
      403,
      'LEAD_ROLE_REQUIRED',
      'Solo el Líder del proyecto puede realizar esta acción.'
    );
  }
  return ctx;
}

function assertNotViewer(membership: RawMembershipRow) {
  if (membership.project_role === 'VIEWER') {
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
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<
    RawProjectRow & {
      my_role: ProjectRole;
      my_modality: WorkModality;
      member_count: string | number;
      task_count: string | number;
      done_count: string | number;
      blocked_count: string | number;
      urgent_count: string | number;
    }
  >(
    `SELECT p.*,
            me.project_role AS my_role,
            me.work_modality AS my_modality,
            (SELECT COUNT(*) FROM ws_project_members pm WHERE pm.project_id = p.project_id) AS member_count,
            COALESCE(t.task_count, 0) AS task_count,
            COALESCE(t.done_count, 0) AS done_count,
            COALESCE(t.blocked_count, 0) AS blocked_count,
            COALESCE(t.urgent_count, 0) AS urgent_count
       FROM ws_projects p
       JOIN ws_project_members me
         ON me.project_id = p.project_id
        AND me.sitto_account_id = $2
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS task_count,
                COUNT(*) FILTER (WHERE status = 'DONE') AS done_count,
                COUNT(*) FILTER (WHERE status = 'BLOCKED') AS blocked_count,
                COUNT(*) FILTER (WHERE priority = 'URGENT' AND status <> 'DONE') AS urgent_count
           FROM ws_tasks
          WHERE project_id = p.project_id
       ) t ON TRUE
      WHERE p.project_id = $1
      LIMIT 1`,
    [projectId, sittoAccountId]
  );

  if (res.rows.length === 0) {
    throw new WorkspacesPgError(404, 'PROJECT_NOT_FOUND', 'Proyecto no encontrado.');
  }

  const row = res.rows[0];
  const orgNames = await hydrateOrgNamesMap([row.org_id]);
  const taskCount = Number(row.task_count ?? 0);
  const doneCount = Number(row.done_count ?? 0);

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
    myRole: row.my_role,
    myModality: row.my_modality,
    memberCount: Number(row.member_count ?? 0),
    taskCount,
    doneCount,
    blockedCount: Number(row.blocked_count ?? 0),
    urgentCount: Number(row.urgent_count ?? 0),
    progressPct: taskCount > 0 ? Math.round((doneCount / taskCount) * 100) : 0,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listMyProjects(
  sittoAccountId: string
): Promise<ProjectSummaryDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const res = await wsPool.query<
    RawProjectRow & {
      my_role: ProjectRole;
      my_modality: WorkModality;
      member_count: string | number;
      task_count: string | number;
      done_count: string | number;
      blocked_count: string | number;
      urgent_count: string | number;
    }
  >(
    `SELECT p.*,
            me.project_role AS my_role,
            me.work_modality AS my_modality,
            (SELECT COUNT(*) FROM ws_project_members pm WHERE pm.project_id = p.project_id) AS member_count,
            COALESCE(t.task_count, 0) AS task_count,
            COALESCE(t.done_count, 0) AS done_count,
            COALESCE(t.blocked_count, 0) AS blocked_count,
            COALESCE(t.urgent_count, 0) AS urgent_count
       FROM ws_projects p
       JOIN ws_project_members me
         ON me.project_id = p.project_id
        AND me.sitto_account_id = $1
  LEFT JOIN LATERAL (
         SELECT COUNT(*) AS task_count,
                COUNT(*) FILTER (WHERE status = 'DONE') AS done_count,
                COUNT(*) FILTER (WHERE status = 'BLOCKED') AS blocked_count,
                COUNT(*) FILTER (WHERE priority = 'URGENT' AND status <> 'DONE') AS urgent_count
           FROM ws_tasks
          WHERE project_id = p.project_id
       ) t ON TRUE
      ORDER BY CASE p.status WHEN 'ACTIVE' THEN 0 WHEN 'PAUSED' THEN 1 ELSE 2 END,
               p.updated_at DESC`,
    [sittoAccountId]
  );

  const orgNames = await hydrateOrgNamesMap(res.rows.map((r) => r.org_id));

  return res.rows.map((row) => {
    const taskCount = Number(row.task_count ?? 0);
    const doneCount = Number(row.done_count ?? 0);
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
      myRole: row.my_role,
      myModality: row.my_modality,
      memberCount: Number(row.member_count ?? 0),
      taskCount,
      doneCount,
      blockedCount: Number(row.blocked_count ?? 0),
      urgentCount: Number(row.urgent_count ?? 0),
      progressPct: taskCount > 0 ? Math.round((doneCount / taskCount) * 100) : 0,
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
}): Promise<ProjectSummaryDto> {
  await ensureWorkspacesPgSchema();
  const cleanName = String(params.name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > 160) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_NAME',
      'El nombre del proyecto debe tener entre 2 y 160 caracteres.'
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

  const cleanCode = normalizeProjectCode(params.code, cleanName);
  const cleanDesc = String(params.description ?? '').trim().slice(0, 2000);
  const cleanColor = sanitizeProjectColor(params.color);
  const modality: WorkModality =
    params.initialModality && VALID_MODALITIES.has(params.initialModality)
      ? params.initialModality
      : 'HIBRIDO';

  const projectId = generateUuidV7();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO ws_projects (
         project_id, org_id, owner_account_id, code, name, description, color, budget_pyg, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE')`,
      [
        projectId,
        validatedOrgId,
        params.sittoAccountId,
        cleanCode,
        cleanName,
        cleanDesc,
        cleanColor,
        budget,
      ]
    );
    await client.query(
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
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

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
  const res = await wsPool.query<RawMembershipRow>(
    `SELECT project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
       FROM ws_project_members
      WHERE project_id = $1
      ORDER BY CASE project_role WHEN 'LEAD' THEN 0 WHEN 'MEMBER' THEN 1 ELSE 2 END,
               joined_at ASC`,
    [project.project_id]
  );

  const profiles = await hydrateIamProfilesMap(
    res.rows.map((r) => r.sitto_account_id)
  );

  return res.rows.map((r) => {
    const profile = profiles.get(r.sitto_account_id);
    return {
      projectId: r.project_id,
      sittoAccountId: r.sitto_account_id,
      handle: profile?.handle ?? 'usuario',
      fullName: profile?.fullName ?? 'Integrante Sitto',
      email: profile?.email ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
      especialidad: profile?.especialidad ?? 'Integrante operativo',
      area: profile?.area ?? 'Operaciones',
      equipoNombre: profile?.equipoNombre ?? 'Equipo Principal',
      horarioHabitual: profile?.horarioHabitual ?? null,
      projectRole: r.project_role,
      workModality: r.work_modality,
      weeklySchedule: sanitizeWeeklySchedule(r.weekly_schedule_json),
      joinedAt: toIso(r.joined_at),
      updatedAt: toIso(r.updated_at),
    };
  });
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
  name?: string;
  description?: string;
  color?: string;
  status?: ProjectStatus;
  budgetPyg?: number;
}): Promise<ProjectSummaryDto> {
  const { project } = await assertProjectLead(
    params.projectId,
    params.sittoAccountId
  );

  const nextName =
    params.name !== undefined ? String(params.name).trim() : project.name;
  if (nextName.length < 2 || nextName.length > 160) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_NAME',
      'El nombre del proyecto debe tener entre 2 y 160 caracteres.'
    );
  }

  const nextDesc =
    params.description !== undefined
      ? String(params.description).trim().slice(0, 2000)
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

  const wsPool = getWorkspacesPgPool();
  await wsPool.query(
    `UPDATE ws_projects
        SET name = $2,
            description = $3,
            color = $4,
            status = $5,
            budget_pyg = $6,
            updated_at = NOW()
      WHERE project_id = $1`,
    [project.project_id, nextName, nextDesc, nextColor, nextStatus, nextBudget]
  );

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
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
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
        if (actorMembership.project_role !== 'LEAD') {
          throw new WorkspacesPgError(
            403,
            'ROLE_ESCALATION_FORBIDDEN',
            'Solo un Líder del proyecto puede modificar roles.'
          );
        }
        if (current.project_role === 'LEAD' && params.projectRole !== 'LEAD') {
          const leadLockRes = await client.query<{ sitto_account_id: string }>(
            `SELECT sitto_account_id
               FROM ws_project_members
              WHERE project_id = $1 AND project_role = 'LEAD'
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
      actorMembership.project_role !== 'LEAD' &&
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
    await client.query(
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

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
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    const { project, membership: actorMembership } = await assertProjectMembership(
      params.projectId,
      params.actorAccountId,
      client
    );

    if (
      actorMembership.project_role !== 'LEAD' &&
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

    if (targetRes.rows[0].project_role === 'LEAD') {
      const leadLockRes = await client.query<{ sitto_account_id: string }>(
        `SELECT sitto_account_id
           FROM ws_project_members
          WHERE project_id = $1 AND project_role = 'LEAD'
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
    await client.query(
      `DELETE FROM ws_project_members
        WHERE project_id = $1 AND sitto_account_id = $2`,
      [project.project_id, validTargetId]
    );
    await client.query(
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

interface RawTaskRow {
  task_id: string;
  project_id: string;
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  area_tag: string;
  due_at: Date | string | null;
  position: number;
  checklist_json: unknown;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

async function validateAndDedupeProjectAssignees(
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
    `SELECT sitto_account_id
       FROM ws_project_members
      WHERE project_id = $1
        AND sitto_account_id = ANY($2::uuid[])`,
    [projectId, uniqueIds]
  );

  if (res.rows.length !== uniqueIds.length) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TASK_ASSIGNEE',
      'Todos los responsables asignados deben pertenecer al equipo del proyecto.'
    );
  }

  return uniqueIds;
}

async function hydrateTasksList(
  projectId: string,
  taskIds?: string[],
  filters?: {
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeId?: string;
    search?: string;
  }
): Promise<TaskSummaryDto[]> {
  const wsPool = getWorkspacesPgPool();
  const clauses: string[] = ['t.project_id = $1'];
  const values: unknown[] = [projectId];

  if (taskIds && taskIds.length > 0) {
    values.push(taskIds);
    clauses.push(`t.task_id = ANY($${values.length}::uuid[])`);
  }
  if (filters?.status && VALID_TASK_STATUSES.has(filters.status)) {
    values.push(filters.status);
    clauses.push(`t.status = $${values.length}`);
  }
  if (filters?.priority && VALID_TASK_PRIORITIES.has(filters.priority)) {
    values.push(filters.priority);
    clauses.push(`t.priority = $${values.length}`);
  }
  if (filters?.assigneeId && UUID_REGEX.test(filters.assigneeId)) {
    values.push(filters.assigneeId);
    clauses.push(
      `EXISTS (SELECT 1 FROM ws_task_assignees ta_f WHERE ta_f.task_id = t.task_id AND ta_f.sitto_account_id = $${values.length})`
    );
  }
  if (filters?.search && filters.search.trim()) {
    values.push(`%${filters.search.trim()}%`);
    clauses.push(
      `(t.title ILIKE $${values.length} OR t.code ILIKE $${values.length} OR t.area_tag ILIKE $${values.length})`
    );
  }

  const tasksRes = await wsPool.query<
    RawTaskRow & {
      attachment_count: string | number;
      comment_count: string | number;
    }
  >(
    `SELECT t.*,
            (SELECT COUNT(*) FROM ws_task_attachments a WHERE a.task_id = t.task_id) AS attachment_count,
            (SELECT COUNT(*) FROM ws_task_comments c WHERE c.task_id = t.task_id) AS comment_count
       FROM ws_tasks t
      WHERE ${clauses.join(' AND ')}
      ORDER BY t.position ASC, t.created_at DESC`,
    values
  );

  if (tasksRes.rows.length === 0) return [];

  const loadedTaskIds = tasksRes.rows.map((r) => r.task_id);
  const assigneesRes = await wsPool.query<{
    task_id: string;
    sitto_account_id: string;
    work_modality: WorkModality | null;
  }>(
    `SELECT ta.task_id, ta.sitto_account_id, pm.work_modality
       FROM ws_task_assignees ta
  LEFT JOIN ws_project_members pm
         ON pm.project_id = $1
        AND pm.sitto_account_id = ta.sitto_account_id
      WHERE ta.task_id = ANY($2::uuid[])
      ORDER BY ta.assigned_at ASC`,
    [projectId, loadedTaskIds]
  );

  const profileMap = await hydrateIamProfilesMap(
    assigneesRes.rows.map((r) => r.sitto_account_id)
  );

  const assigneesByTask = new Map<string, TaskAssigneeDto[]>();
  for (const row of assigneesRes.rows) {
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

  return tasksRes.rows.map((t) => ({
    taskId: t.task_id,
    projectId: t.project_id,
    code: t.code,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    areaTag: t.area_tag,
    dueAt: t.due_at ? toIso(t.due_at) : null,
    position: Number(t.position ?? 0),
    checklist: sanitizeChecklist(t.checklist_json),
    assignees: assigneesByTask.get(t.task_id) ?? [],
    attachmentCount: Number(t.attachment_count ?? 0),
    commentCount: Number(t.comment_count ?? 0),
    createdBy: t.created_by,
    createdAt: toIso(t.created_at),
    updatedAt: toIso(t.updated_at),
  }));
}

export async function listProjectTasks(params: {
  projectId: string;
  sittoAccountId: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  search?: string;
}): Promise<TaskSummaryDto[]> {
  const { project } = await assertProjectMembership(
    params.projectId,
    params.sittoAccountId
  );
  return hydrateTasksList(project.project_id, undefined, {
    status: params.status,
    priority: params.priority,
    assigneeId: params.assigneeId,
    search: params.search,
  });
}

export async function createProjectTask(params: {
  projectId: string;
  sittoAccountId: string;
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  areaTag?: string;
  dueAt?: string | null;
  checklist?: ChecklistItemDto[];
  assigneeIds?: string[];
}): Promise<TaskDetailDto> {
  const cleanTitle = String(params.title ?? '').trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 200) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TASK_TITLE',
      'El título de la tarea debe tener entre 2 y 200 caracteres.'
    );
  }

  const status: TaskStatus =
    params.status && VALID_TASK_STATUSES.has(params.status) ? params.status : 'TODO';
  const priority: TaskPriority =
    params.priority && VALID_TASK_PRIORITIES.has(params.priority)
      ? params.priority
      : 'MEDIUM';
  const areaTag = String(params.areaTag ?? 'General').trim().slice(0, 60) || 'General';
  const description = String(params.description ?? '').trim().slice(0, 4000);
  const dueAt = parseDueAt(params.dueAt);
  const checklist = sanitizeChecklist(params.checklist);

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();
  const taskId = generateUuidV7();

  try {
    await client.query('BEGIN');
    const { project, membership } = await assertProjectMembership(
      params.projectId,
      params.sittoAccountId,
      client
    );
    assertNotViewer(membership);

    // Serializa numeración de código de tarea por proyecto
    await client.query(
      `SELECT project_id FROM ws_projects WHERE project_id = $1 FOR UPDATE`,
      [project.project_id]
    );

    const validatedAssignees = await validateAndDedupeProjectAssignees(
      client,
      project.project_id,
      params.assigneeIds ?? []
    );

    const codesRes = await client.query<{ code: string }>(
      `SELECT code FROM ws_tasks WHERE project_id = $1`,
      [project.project_id]
    );
    let maxSeq = 0;
    const prefix = `${project.code}-`;
    for (const row of codesRes.rows) {
      if (row.code.startsWith(prefix)) {
        const suffix = Number.parseInt(row.code.slice(prefix.length), 10);
        if (Number.isFinite(suffix) && suffix > maxSeq) maxSeq = suffix;
      }
    }
    const nextCode = `${project.code}-${maxSeq + 1}`.slice(0, 24);

    const posRes = await client.query<{ max_pos: number | null }>(
      `SELECT MAX(position) AS max_pos FROM ws_tasks WHERE project_id = $1 AND status = $2`,
      [project.project_id, status]
    );
    const nextPosition = Number(posRes.rows[0]?.max_pos ?? -1) + 1;

    await client.query(
      `INSERT INTO ws_tasks (
         task_id, project_id, code, title, description, status, priority, area_tag, due_at, position, checklist_json, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)`,
      [
        taskId,
        project.project_id,
        nextCode,
        cleanTitle,
        description,
        status,
        priority,
        areaTag,
        dueAt,
        nextPosition,
        JSON.stringify(checklist),
        params.sittoAccountId,
      ]
    );

    for (const assigneeId of validatedAssignees) {
      await client.query(
        `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [taskId, assigneeId]
      );
    }

    await client.query(
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  return getTaskDetail({ taskId, sittoAccountId: params.sittoAccountId });
}

async function resolveTaskProjectMembership(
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

  const [summaries, wsPool] = [
    await hydrateTasksList(project.project_id, [task.task_id]),
    getWorkspacesPgPool(),
  ];
  const summary = summaries[0];
  if (!summary) {
    throw new WorkspacesPgError(404, 'TASK_NOT_FOUND', 'Tarea no encontrada.');
  }

  const [attRes, comRes] = await Promise.all([
    wsPool.query<{
      attachment_id: string;
      task_id: string;
      kind: AttachmentKind;
      title: string;
      url: string;
      created_by: string;
      created_at: Date | string;
    }>(
      `SELECT attachment_id, task_id, kind, title, url, created_by, created_at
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
        ORDER BY created_at ASC`,
      [task.task_id]
    ),
  ]);

  const profileMap = await hydrateIamProfilesMap([
    ...attRes.rows.map((a) => a.created_by),
    ...comRes.rows.map((c) => c.author_account_id),
  ]);

  return {
    ...summary,
    projectCode: project.code,
    projectName: project.name,
    projectColor: project.color,
    attachments: attRes.rows.map((a) => ({
      attachmentId: a.attachment_id,
      taskId: a.task_id,
      kind: a.kind,
      title: a.title,
      url: a.url,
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
  dueAt?: string | null;
  position?: number;
  checklist?: ChecklistItemDto[];
  assigneeIds?: string[];
}): Promise<TaskDetailDto> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    const { task, project, membership } = await resolveTaskProjectMembership(
      params.taskId,
      params.sittoAccountId,
      client
    );
    assertNotViewer(membership);

    const nextTitle =
      params.title !== undefined ? String(params.title).trim() : task.title;
    if (nextTitle.length < 2 || nextTitle.length > 200) {
      throw new WorkspacesPgError(
        422,
        'INVALID_TASK_TITLE',
        'El título debe tener entre 2 y 200 caracteres.'
      );
    }

    const nextDesc =
      params.description !== undefined
        ? String(params.description).trim().slice(0, 4000)
        : task.description;

    let nextStatus = task.status;
    if (params.status !== undefined) {
      if (!VALID_TASK_STATUSES.has(params.status)) {
        throw new WorkspacesPgError(
          422,
          'INVALID_TASK_STATUS',
          'Estado de tarea inválido.'
        );
      }
      nextStatus = params.status;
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

    const nextDue =
      params.dueAt !== undefined
        ? parseDueAt(params.dueAt)
        : task.due_at
        ? toIso(task.due_at)
        : null;

    const nextPos =
      params.position !== undefined && Number.isFinite(Number(params.position))
        ? Math.max(0, Math.trunc(Number(params.position)))
        : Number(task.position ?? 0);

    const nextChecklist =
      params.checklist !== undefined
        ? sanitizeChecklist(params.checklist)
        : sanitizeChecklist(task.checklist_json);

    if (params.assigneeIds !== undefined) {
      const validatedAssignees = await validateAndDedupeProjectAssignees(
        client,
        project.project_id,
        params.assigneeIds
      );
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

    await client.query(
      `UPDATE ws_tasks
          SET title = $2,
              description = $3,
              status = $4,
              priority = $5,
              area_tag = $6,
              due_at = $7,
              position = $8,
              checklist_json = $9::jsonb,
              updated_at = NOW()
        WHERE task_id = $1`,
      [
        task.task_id,
        nextTitle,
        nextDesc,
        nextStatus,
        nextPriority,
        nextArea,
        nextDue,
        nextPos,
        JSON.stringify(nextChecklist),
      ]
    );
    await client.query(
      `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
      [project.project_id]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  return getTaskDetail({
    taskId: params.taskId,
    sittoAccountId: params.sittoAccountId,
  });
}

export async function deleteProjectTask(params: {
  taskId: string;
  sittoAccountId: string;
}): Promise<void> {
  const { task, project, membership } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  assertNotViewer(membership);
  if (
    membership.project_role !== 'LEAD' &&
    task.created_by !== params.sittoAccountId
  ) {
    throw new WorkspacesPgError(
      403,
      'TASK_DELETE_FORBIDDEN',
      'Solo el Líder del proyecto o quien creó la tarea puede eliminarla.'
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
    created_by: string;
    created_at: Date | string;
  }>(
    `INSERT INTO ws_task_attachments (attachment_id, task_id, kind, title, url, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING attachment_id, task_id, kind, title, url, created_by, created_at`,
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
    createdBy: row.created_by,
    creatorHandle: profiles.get(row.created_by)?.handle ?? null,
    createdAt: toIso(row.created_at),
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
  assertNotViewer(membership);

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

  if (
    membership.project_role !== 'LEAD' &&
    attRes.rows[0].created_by !== params.sittoAccountId
  ) {
    throw new WorkspacesPgError(
      403,
      'ATTACHMENT_DELETE_FORBIDDEN',
      'Solo el Líder del proyecto o quien adjuntó el recurso puede eliminarlo.'
    );
  }

  await wsPool.query(`DELETE FROM ws_task_attachments WHERE attachment_id = $1`, [
    validAttachmentId,
  ]);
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
  if (!cleanBody || cleanBody.length > 4000) {
    throw new WorkspacesPgError(
      422,
      'INVALID_COMMENT_BODY',
      'El mensaje debe tener entre 1 y 4000 caracteres.'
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
}): Promise<AgileOverviewSnapshotDto> {
  const allProjects = await listMyProjects(params.sittoAccountId);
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
        ORDER BY pm.sitto_account_id, pm.updated_at DESC`,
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
