// ============================================================================
// SITTO WORKSPACES — SERVICIO DE EQUIPOS, PERMISOS Y CARGA DE TRABAJO
// ============================================================================

import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import {
  runWorkspacesQuery,
} from '@/modules/workspaces/workspaces-db';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  assertProjectAccess,
  assertUuid,
  hydrateIamProfilesMap,
  hydrateOrgNamesMap,
  resolveIamAccountByIdentifier,
  sanitizeProjectColor,
  toIso,
  verifyOrgMembership,
  WorkspacesPgError,
  type WorkspaceMemberProfileDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeWorkloadMetrics,
  type TaskPriority,
  type TaskStatus,
  type TeamAccessRole,
  type TeamMemberRole,
  type WorkloadLevel,
  type WorkModality,
} from '@/modules/workspaces/workspaces-rbac';

export type TeamStatus = 'ACTIVE' | 'ARCHIVED';

export interface TeamSummaryDto {
  teamId: string;
  orgId: string | null;
  orgName: string | null;
  ownerAccountId: string;
  code: string;
  name: string;
  area: string;
  description: string;
  color: string;
  erpDepartmentRef: string | null;
  status: TeamStatus;
  myTeamRole: TeamMemberRole;
  memberCount: number;
  projectCount: number;
  openTasksCount: number;
  overdueTasksCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMemberDto extends WorkspaceMemberProfileDto {
  teamId: string;
  teamRole: TeamMemberRole;
  workModality: WorkModality;
  weeklyCapacityTasks: number;
  openTasksCount: number;
  overdueTasksCount: number;
  loadPct: number;
  loadLevel: WorkloadLevel;
  joinedAt: string;
  updatedAt: string;
}

export interface ProjectTeamLinkDto {
  projectId: string;
  projectCode?: string;
  projectName?: string;
  projectColor?: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  teamArea: string;
  teamColor: string;
  accessRole: TeamAccessRole;
  memberCount: number;
  assignedBy: string;
  assignedAt: string;
  updatedAt: string;
}

export interface WorkloadAssignmentRefDto {
  taskId: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  projectColor: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string | null;
  isOverdue: boolean;
}

export interface MemberWorkloadDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  avatarUrl: string | null;
  especialidad: string;
  area: string;
  workModality: WorkModality;
  teamNames: string[];
  weeklyCapacityTasks: number;
  openTasksCount: number;
  inProgressCount: number;
  inReviewCount: number;
  blockedCount: number;
  urgentHighCount: number;
  overdueCount: number;
  dueSoonCount: number;
  doneLast7dCount: number;
  loadPct: number;
  loadLevel: WorkloadLevel;
  activeAssignments: WorkloadAssignmentRefDto[];
}

export interface TeamWorkloadSummaryDto {
  teamId: string;
  teamCode: string;
  teamName: string;
  teamArea: string;
  teamColor: string;
  memberCount: number;
  totalCapacityTasks: number;
  openTasksCount: number;
  overdueCount: number;
  blockedCount: number;
  loadPct: number;
  loadLevel: WorkloadLevel;
}

export interface WorkspacesWorkloadSnapshotDto {
  teams: TeamWorkloadSummaryDto[];
  members: MemberWorkloadDto[];
  totals: {
    totalTeams: number;
    totalMembers: number;
    totalOpenAssignments: number;
    totalOverdue: number;
    overloadedMembersCount: number;
  };
  meta?: {
    truncated: boolean;
    evaluatedTasks: number;
  };
}

const VALID_TEAM_ROLES: ReadonlySet<TeamMemberRole> = new Set<TeamMemberRole>([
  'ADMIN',
  'LEAD',
  'MEMBER',
]);
const VALID_TEAM_ACCESS_ROLES: ReadonlySet<TeamAccessRole> =
  new Set<TeamAccessRole>(['ADMIN', 'EDITOR', 'COLLABORATOR', 'VIEWER']);
const VALID_TEAM_STATUSES: ReadonlySet<TeamStatus> = new Set<TeamStatus>([
  'ACTIVE',
  'ARCHIVED',
]);
const VALID_MODALITIES: ReadonlySet<WorkModality> = new Set<WorkModality>([
  'OFICINA',
  'REMOTO',
  'COWORKING',
  'HIBRIDO',
]);

function normalizeTeamCode(rawCode: unknown, fallbackName: string): string {
  const candidate = String(rawCode ?? '').trim().toUpperCase();
  const base = candidate || String(fallbackName ?? '').trim().toUpperCase();
  const cleaned = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  if (cleaned.length < 2) {
    return `EQ-${Math.floor(100 + Math.random() * 899)}`;
  }
  return cleaned;
}

function parseWeeklyCapacity(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 5;
  const num = Math.trunc(Number(raw));
  if (!Number.isFinite(num) || num < 1 || num > 50) {
    throw new WorkspacesPgError(
      422,
      'INVALID_CAPACITY',
      'La capacidad semanal debe ser un entero entre 1 y 50 tareas.'
    );
  }
  return num;
}

interface RawTeamRow {
  team_id: string;
  org_id: string | null;
  owner_account_id: string;
  code: string;
  name: string;
  area: string;
  description: string;
  color: string;
  erp_department_ref: string | null;
  status: TeamStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawTeamMembershipRow {
  team_id: string;
  sitto_account_id: string;
  team_role: TeamMemberRole;
  work_modality: WorkModality;
  weekly_capacity_tasks: number;
  joined_at: Date | string;
  updated_at: Date | string;
}

async function assertTeamMembership(
  teamId: string,
  sittoAccountId: string,
  client?: PoolClient
): Promise<{ team: RawTeamRow; membership: RawTeamMembershipRow }> {
  const validTeamId = assertUuid(teamId, 'teamId');
  await ensureWorkspacesPgSchema();
  const runner = client ?? getWorkspacesPgPool();

  const teamRes = await runner.query<RawTeamRow>(
    `SELECT * FROM ws_teams WHERE team_id = $1 LIMIT 1`,
    [validTeamId]
  );
  if (teamRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'TEAM_NOT_FOUND', 'El equipo solicitado no existe.');
  }

  const memRes = await runner.query<RawTeamMembershipRow>(
    `SELECT * FROM ws_team_members WHERE team_id = $1 AND sitto_account_id = $2 LIMIT 1`,
    [validTeamId, sittoAccountId]
  );
  if (memRes.rows.length === 0) {
    throw new WorkspacesPgError(
      403,
      'TEAM_FORBIDDEN',
      'No formas parte de este equipo.'
    );
  }

  return { team: teamRes.rows[0], membership: memRes.rows[0] };
}

function isTeamManager(role: TeamMemberRole): boolean {
  return role === 'ADMIN' || role === 'LEAD';
}

async function buildTeamSummaryById(
  teamId: string,
  sittoAccountId: string
): Promise<TeamSummaryDto> {
  const { membership } = await assertTeamMembership(teamId, sittoAccountId);
  const wsPool = getWorkspacesPgPool();
  const res = await runWorkspacesQuery<
    RawTeamRow & {
      member_count: string | number;
      project_count: string | number;
      open_tasks_count: string | number;
      overdue_tasks_count: string | number;
    }
  >(
    wsPool,
    'teams.get_summary_by_id',
    `SELECT t.*,
            (SELECT COUNT(*) FROM ws_team_members tm WHERE tm.team_id = t.team_id) AS member_count,
            (SELECT COUNT(*) FROM ws_project_teams pt WHERE pt.team_id = t.team_id) AS project_count,
            COALESCE(tk_stats.open_tasks_count, 0) AS open_tasks_count,
            COALESCE(tk_stats.overdue_tasks_count, 0) AS overdue_tasks_count
       FROM ws_teams t
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT tk.task_id)::int AS open_tasks_count,
                COUNT(DISTINCT CASE WHEN tk.due_at IS NOT NULL AND tk.due_at < NOW() THEN tk.task_id END)::int AS overdue_tasks_count
           FROM ws_task_assignees ta
           JOIN ws_tasks tk ON tk.task_id = ta.task_id
           JOIN ws_team_members tm ON tm.team_id = t.team_id AND tm.sitto_account_id = ta.sitto_account_id
          WHERE tk.status <> 'DONE'
            AND (
              EXISTS (SELECT 1 FROM ws_project_teams pt WHERE pt.team_id = t.team_id AND pt.project_id = tk.project_id)
              OR EXISTS (SELECT 1 FROM ws_project_members pm WHERE pm.project_id = tk.project_id AND pm.sitto_account_id = tm.sitto_account_id)
            )
       ) tk_stats ON TRUE
      WHERE t.team_id = $1
      LIMIT 1`,
    [teamId]
  );

  if (res.rows.length === 0) {
    throw new WorkspacesPgError(404, 'TEAM_NOT_FOUND', 'Equipo no encontrado.');
  }
  const row = res.rows[0];
  const orgNames = await hydrateOrgNamesMap([row.org_id]);

  return {
    teamId: row.team_id,
    orgId: row.org_id,
    orgName: row.org_id ? orgNames.get(row.org_id) ?? null : null,
    ownerAccountId: row.owner_account_id,
    code: row.code,
    name: row.name,
    area: row.area,
    description: row.description,
    color: row.color,
    erpDepartmentRef: row.erp_department_ref ?? null,
    status: row.status,
    myTeamRole: membership.team_role,
    memberCount: Number(row.member_count ?? 0),
    projectCount: Number(row.project_count ?? 0),
    openTasksCount: Number(row.open_tasks_count ?? 0),
    overdueTasksCount: Number(row.overdue_tasks_count ?? 0),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listMyTeams(params: {
  sittoAccountId: string;
  orgId?: string | null;
  limit?: number;
  offset?: number;
}): Promise<TeamSummaryDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 50)), 100);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));

  const values: unknown[] = [params.sittoAccountId];
  const clauses = ['me.sitto_account_id = $1'];
  if (params.orgId && String(params.orgId).trim() !== '') {
    values.push(assertUuid(String(params.orgId), 'orgId'));
    clauses.push(`t.org_id = $${values.length}`);
  }
  values.push(limit, offset);

  const res = await runWorkspacesQuery<
    RawTeamRow & {
      my_team_role: TeamMemberRole;
      member_count: string | number;
      project_count: string | number;
      open_tasks_count: string | number;
      overdue_tasks_count: string | number;
    }
  >(
    wsPool,
    'teams.list_my_teams',
    `SELECT t.*,
            me.team_role AS my_team_role,
            (SELECT COUNT(*) FROM ws_team_members tm WHERE tm.team_id = t.team_id) AS member_count,
            (SELECT COUNT(*) FROM ws_project_teams pt WHERE pt.team_id = t.team_id) AS project_count,
            COALESCE(tk_stats.open_tasks_count, 0) AS open_tasks_count,
            COALESCE(tk_stats.overdue_tasks_count, 0) AS overdue_tasks_count
       FROM ws_teams t
       JOIN ws_team_members me
         ON me.team_id = t.team_id
        AND me.sitto_account_id = $1
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT tk.task_id)::int AS open_tasks_count,
                COUNT(DISTINCT CASE WHEN tk.due_at IS NOT NULL AND tk.due_at < NOW() THEN tk.task_id END)::int AS overdue_tasks_count
           FROM ws_task_assignees ta
           JOIN ws_tasks tk ON tk.task_id = ta.task_id
           JOIN ws_team_members tm ON tm.team_id = t.team_id AND tm.sitto_account_id = ta.sitto_account_id
          WHERE tk.status <> 'DONE'
            AND (
              EXISTS (SELECT 1 FROM ws_project_teams pt WHERE pt.team_id = t.team_id AND pt.project_id = tk.project_id)
              OR EXISTS (SELECT 1 FROM ws_project_members pm WHERE pm.project_id = tk.project_id AND pm.sitto_account_id = tm.sitto_account_id)
            )
       ) tk_stats ON TRUE
      WHERE ${clauses.join(' AND ')}
      ORDER BY CASE t.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, t.updated_at DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );

  const orgNames = await hydrateOrgNamesMap(res.rows.map((r) => r.org_id));

  return res.rows.map((row) => ({
    teamId: row.team_id,
    orgId: row.org_id,
    orgName: row.org_id ? orgNames.get(row.org_id) ?? null : null,
    ownerAccountId: row.owner_account_id,
    code: row.code,
    name: row.name,
    area: row.area,
    description: row.description,
    color: row.color,
    erpDepartmentRef: row.erp_department_ref ?? null,
    status: row.status,
    myTeamRole: row.my_team_role,
    memberCount: Number(row.member_count ?? 0),
    projectCount: Number(row.project_count ?? 0),
    openTasksCount: Number(row.open_tasks_count ?? 0),
    overdueTasksCount: Number(row.overdue_tasks_count ?? 0),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  }));
}

export async function createTeam(params: {
  sittoAccountId: string;
  name: string;
  code?: string;
  area?: string;
  description?: string;
  color?: string;
  orgId?: string | null;
  erpDepartmentRef?: string | null;
  initialModality?: WorkModality;
  weeklyCapacityTasks?: number;
}): Promise<TeamSummaryDto> {
  await ensureWorkspacesPgSchema();
  const cleanName = String(params.name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > 120) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TEAM_NAME',
      'El nombre del equipo debe tener entre 2 y 120 caracteres.'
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

  const cleanCode = normalizeTeamCode(params.code, cleanName);
  const cleanArea =
    String(params.area ?? 'Operaciones').trim().slice(0, 80) || 'Operaciones';
  const cleanDesc = String(params.description ?? '').trim().slice(0, 2000);
  const cleanColor = sanitizeProjectColor(params.color);
  const erpRef =
    params.erpDepartmentRef && String(params.erpDepartmentRef).trim()
      ? String(params.erpDepartmentRef).trim().slice(0, 64)
      : null;
  const modality: WorkModality =
    params.initialModality && VALID_MODALITIES.has(params.initialModality)
      ? params.initialModality
      : 'HIBRIDO';
  const capacity = parseWeeklyCapacity(params.weeklyCapacityTasks);

  const teamId = generateUuidV7();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO ws_teams (
         team_id, org_id, owner_account_id, code, name, area, description, color, erp_department_ref, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ACTIVE')`,
      [
        teamId,
        validatedOrgId,
        params.sittoAccountId,
        cleanCode,
        cleanName,
        cleanArea,
        cleanDesc,
        cleanColor,
        erpRef,
      ]
    );
    await client.query(
      `INSERT INTO ws_team_members (
         team_id, sitto_account_id, team_role, work_modality, weekly_capacity_tasks
       ) VALUES ($1, $2, 'ADMIN', $3, $4)`,
      [teamId, params.sittoAccountId, modality, capacity]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      throw new WorkspacesPgError(
        409,
        'TEAM_CODE_EXISTS',
        `Ya existe un equipo con el código ${cleanCode}.`
      );
    }
    throw err;
  } finally {
    client.release();
  }

  return buildTeamSummaryById(teamId, params.sittoAccountId);
}

export async function listTeamMembers(params: {
  teamId: string;
  sittoAccountId: string;
}): Promise<TeamMemberDto[]> {
  const { team } = await assertTeamMembership(params.teamId, params.sittoAccountId);
  const wsPool = getWorkspacesPgPool();
  const res = await runWorkspacesQuery<
    RawTeamMembershipRow & {
      open_tasks_count: string | number;
      overdue_tasks_count: string | number;
    }
  >(
    wsPool,
    'teams.list_members',
    `SELECT tm.*,
            COALESCE(tk_stats.open_tasks_count, 0) AS open_tasks_count,
            COALESCE(tk_stats.overdue_tasks_count, 0) AS overdue_tasks_count
       FROM ws_team_members tm
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT tk.task_id)::int AS open_tasks_count,
                COUNT(DISTINCT CASE WHEN tk.due_at IS NOT NULL AND tk.due_at < NOW() THEN tk.task_id END)::int AS overdue_tasks_count
           FROM ws_task_assignees ta
           JOIN ws_tasks tk ON tk.task_id = ta.task_id
          WHERE ta.sitto_account_id = tm.sitto_account_id
            AND tk.status <> 'DONE'
            AND (
              EXISTS (SELECT 1 FROM ws_project_members pm WHERE pm.project_id = tk.project_id AND pm.sitto_account_id = $2)
              OR EXISTS (
                SELECT 1
                  FROM ws_project_teams pt
                  JOIN ws_teams t2 ON t2.team_id = pt.team_id AND t2.status = 'ACTIVE'
                  JOIN ws_team_members tm2 ON tm2.team_id = pt.team_id AND tm2.sitto_account_id = $2
                 WHERE pt.project_id = tk.project_id
              )
            )
       ) tk_stats ON TRUE
      WHERE tm.team_id = $1
      ORDER BY CASE tm.team_role WHEN 'ADMIN' THEN 0 WHEN 'LEAD' THEN 1 ELSE 2 END,
               tm.joined_at ASC`,
    [team.team_id, params.sittoAccountId]
  );

  const profiles = await hydrateIamProfilesMap(
    res.rows.map((r) => r.sitto_account_id)
  );

  return res.rows.map((r) => {
    const profile = profiles.get(r.sitto_account_id);
    const openTasksCount = Number(r.open_tasks_count ?? 0);
    const capacity = Number(r.weekly_capacity_tasks ?? 5);
    const { loadPct, loadLevel } = computeWorkloadMetrics(openTasksCount, capacity);
    return {
      teamId: r.team_id,
      sittoAccountId: r.sitto_account_id,
      handle: profile?.handle ?? 'usuario',
      fullName: profile?.fullName ?? 'Integrante Sitto',
      email: profile?.email ?? null,
      avatarUrl: profile?.avatarUrl ?? null,
      especialidad: profile?.especialidad ?? 'Integrante operativo',
      area: profile?.area ?? team.area,
      equipoNombre: team.name,
      horarioHabitual: profile?.horarioHabitual ?? null,
      teamRole: r.team_role,
      workModality: r.work_modality,
      weeklyCapacityTasks: capacity,
      openTasksCount,
      overdueTasksCount: Number(r.overdue_tasks_count ?? 0),
      loadPct,
      loadLevel,
      joinedAt: toIso(r.joined_at),
      updatedAt: toIso(r.updated_at),
    };
  });
}

export async function getTeamDetail(params: {
  teamId: string;
  sittoAccountId: string;
}): Promise<{
  team: TeamSummaryDto;
  members: TeamMemberDto[];
  linkedProjects: ProjectTeamLinkDto[];
}> {
  const { team } = await assertTeamMembership(params.teamId, params.sittoAccountId);
  const wsPool = getWorkspacesPgPool();

  const [summary, members, linksRes] = await Promise.all([
    buildTeamSummaryById(team.team_id, params.sittoAccountId),
    listTeamMembers(params),
    wsPool.query<{
      project_id: string;
      project_code: string;
      project_name: string;
      project_color: string;
      access_role: TeamAccessRole;
      assigned_by: string;
      assigned_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT pt.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
              pt.access_role, pt.assigned_by, pt.assigned_at, pt.updated_at
         FROM ws_project_teams pt
         JOIN ws_projects p ON p.project_id = pt.project_id
        WHERE pt.team_id = $1
        ORDER BY p.updated_at DESC`,
      [team.team_id]
    ),
  ]);

  return {
    team: summary,
    members,
    linkedProjects: linksRes.rows.map((l) => ({
      projectId: l.project_id,
      projectCode: l.project_code,
      projectName: l.project_name,
      projectColor: l.project_color,
      teamId: team.team_id,
      teamCode: team.code,
      teamName: team.name,
      teamArea: team.area,
      teamColor: team.color,
      accessRole: l.access_role,
      memberCount: members.length,
      assignedBy: l.assigned_by,
      assignedAt: toIso(l.assigned_at),
      updatedAt: toIso(l.updated_at),
    })),
  };
}

export async function updateTeam(params: {
  teamId: string;
  sittoAccountId: string;
  name?: string;
  area?: string;
  description?: string;
  color?: string;
  status?: TeamStatus;
  erpDepartmentRef?: string | null;
}): Promise<TeamSummaryDto> {
  const { team, membership } = await assertTeamMembership(
    params.teamId,
    params.sittoAccountId
  );
  if (!isTeamManager(membership.team_role)) {
    throw new WorkspacesPgError(
      403,
      'TEAM_ADMIN_REQUIRED',
      'Solo el Administrador o Líder del equipo puede editarlo.'
    );
  }

  const nextName =
    params.name !== undefined ? String(params.name).trim() : team.name;
  if (nextName.length < 2 || nextName.length > 120) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TEAM_NAME',
      'El nombre del equipo debe tener entre 2 y 120 caracteres.'
    );
  }
  const nextArea =
    params.area !== undefined
      ? String(params.area).trim().slice(0, 80) || 'Operaciones'
      : team.area;
  const nextDesc =
    params.description !== undefined
      ? String(params.description).trim().slice(0, 2000)
      : team.description;
  const nextColor =
    params.color !== undefined ? sanitizeProjectColor(params.color) : team.color;

  let nextStatus = team.status;
  if (params.status !== undefined) {
    if (!VALID_TEAM_STATUSES.has(params.status)) {
      throw new WorkspacesPgError(
        422,
        'INVALID_TEAM_STATUS',
        'Estado de equipo inválido.'
      );
    }
    nextStatus = params.status;
  }

  const nextErpRef =
    params.erpDepartmentRef !== undefined
      ? params.erpDepartmentRef
        ? String(params.erpDepartmentRef).trim().slice(0, 64)
        : null
      : team.erp_department_ref;

  const wsPool = getWorkspacesPgPool();
  await wsPool.query(
    `UPDATE ws_teams
        SET name = $2,
            area = $3,
            description = $4,
            color = $5,
            status = $6,
            erp_department_ref = $7,
            updated_at = NOW()
      WHERE team_id = $1`,
    [
      team.team_id,
      nextName,
      nextArea,
      nextDesc,
      nextColor,
      nextStatus,
      nextErpRef,
    ]
  );

  return buildTeamSummaryById(team.team_id, params.sittoAccountId);
}

export async function deleteTeam(params: {
  teamId: string;
  sittoAccountId: string;
}): Promise<void> {
  const { team, membership } = await assertTeamMembership(
    params.teamId,
    params.sittoAccountId
  );
  if (membership.team_role !== 'ADMIN') {
    throw new WorkspacesPgError(
      403,
      'TEAM_ADMIN_REQUIRED',
      'Solo el Administrador del equipo puede eliminarlo.'
    );
  }
  const wsPool = getWorkspacesPgPool();
  await wsPool.query(`DELETE FROM ws_teams WHERE team_id = $1`, [team.team_id]);
}

export async function addTeamMemberByIdentifier(params: {
  teamId: string;
  actorAccountId: string;
  identifier: string;
  teamRole?: TeamMemberRole;
  workModality?: WorkModality;
  weeklyCapacityTasks?: number;
}): Promise<TeamMemberDto> {
  const { team, membership } = await assertTeamMembership(
    params.teamId,
    params.actorAccountId
  );
  if (!isTeamManager(membership.team_role)) {
    throw new WorkspacesPgError(
      403,
      'TEAM_ADMIN_REQUIRED',
      'Solo el Administrador o Líder del equipo puede sumar integrantes.'
    );
  }

  const target = await resolveIamAccountByIdentifier(params.identifier);
  if (team.org_id) {
    await verifyOrgMembership(team.org_id, target.sittoAccountId, 422);
  }

  const role: TeamMemberRole =
    params.teamRole && VALID_TEAM_ROLES.has(params.teamRole)
      ? params.teamRole
      : 'MEMBER';
  const modality: WorkModality =
    params.workModality && VALID_MODALITIES.has(params.workModality)
      ? params.workModality
      : 'HIBRIDO';
  const capacity = parseWeeklyCapacity(params.weeklyCapacityTasks);

  const wsPool = getWorkspacesPgPool();
  const existing = await wsPool.query(
    `SELECT 1 FROM ws_team_members WHERE team_id = $1 AND sitto_account_id = $2 LIMIT 1`,
    [team.team_id, target.sittoAccountId]
  );
  if (existing.rows.length > 0) {
    throw new WorkspacesPgError(
      409,
      'TEAM_MEMBER_EXISTS',
      `@${target.handle} ya forma parte de este equipo.`
    );
  }

  await wsPool.query(
    `INSERT INTO ws_team_members (
       team_id, sitto_account_id, team_role, work_modality, weekly_capacity_tasks
     ) VALUES ($1, $2, $3, $4, $5)`,
    [team.team_id, target.sittoAccountId, role, modality, capacity]
  );
  await wsPool.query(`UPDATE ws_teams SET updated_at = NOW() WHERE team_id = $1`, [
    team.team_id,
  ]);

  const members = await listTeamMembers({
    teamId: team.team_id,
    sittoAccountId: params.actorAccountId,
  });
  const created = members.find((m) => m.sittoAccountId === target.sittoAccountId);
  if (!created) {
    throw new WorkspacesPgError(
      500,
      'TEAM_MEMBER_LOAD_FAILED',
      'No se pudo cargar el integrante agregado.'
    );
  }
  return created;
}

export async function updateTeamMember(params: {
  teamId: string;
  actorAccountId: string;
  targetAccountId: string;
  teamRole?: TeamMemberRole;
  workModality?: WorkModality;
  weeklyCapacityTasks?: number;
}): Promise<TeamMemberDto> {
  const validTargetId = assertUuid(params.targetAccountId, 'targetAccountId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    const { team, membership: actor } = await assertTeamMembership(
      params.teamId,
      params.actorAccountId,
      client
    );

    const targetRes = await client.query<RawTeamMembershipRow>(
      `SELECT * FROM ws_team_members WHERE team_id = $1 AND sitto_account_id = $2 FOR UPDATE`,
      [team.team_id, validTargetId]
    );
    if (targetRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'TEAM_MEMBER_NOT_FOUND',
        'El usuario no integra este equipo.'
      );
    }
    const current = targetRes.rows[0];

    let nextRole = current.team_role;
    if (params.teamRole !== undefined) {
      if (!VALID_TEAM_ROLES.has(params.teamRole)) {
        throw new WorkspacesPgError(422, 'INVALID_TEAM_ROLE', 'Rol de equipo inválido.');
      }
      if (params.teamRole !== current.team_role) {
        if (!isTeamManager(actor.team_role)) {
          throw new WorkspacesPgError(
            403,
            'TEAM_ADMIN_REQUIRED',
            'Solo Administradores o Líderes del equipo pueden cambiar roles.'
          );
        }
        if (isTeamManager(current.team_role) && !isTeamManager(params.teamRole)) {
          const leaders = await client.query<{ sitto_account_id: string }>(
            `SELECT sitto_account_id
               FROM ws_team_members
              WHERE team_id = $1 AND team_role IN ('ADMIN', 'LEAD')
              FOR UPDATE`,
            [team.team_id]
          );
          if (leaders.rows.length <= 1) {
            throw new WorkspacesPgError(
              409,
              'LAST_TEAM_LEAD',
              'No puedes degradar al último Administrador o Líder del equipo.'
            );
          }
        }
        nextRole = params.teamRole;
      }
    }

    if (
      (params.workModality !== undefined || params.weeklyCapacityTasks !== undefined) &&
      !isTeamManager(actor.team_role) &&
      params.actorAccountId !== validTargetId
    ) {
      throw new WorkspacesPgError(
        403,
        'TEAM_MEMBER_EDIT_FORBIDDEN',
        'Solo puedes editar tu propia modalidad/capacidad o hacerlo como Líder.'
      );
    }

    let nextModality = current.work_modality;
    if (params.workModality !== undefined) {
      if (!VALID_MODALITIES.has(params.workModality)) {
        throw new WorkspacesPgError(422, 'INVALID_MODALITY', 'Modalidad inválida.');
      }
      nextModality = params.workModality;
    }

    const nextCapacity =
      params.weeklyCapacityTasks !== undefined
        ? parseWeeklyCapacity(params.weeklyCapacityTasks)
        : Number(current.weekly_capacity_tasks ?? 5);

    await client.query(
      `UPDATE ws_team_members
          SET team_role = $3,
              work_modality = $4,
              weekly_capacity_tasks = $5,
              updated_at = NOW()
        WHERE team_id = $1 AND sitto_account_id = $2`,
      [team.team_id, validTargetId, nextRole, nextModality, nextCapacity]
    );
    await client.query(`UPDATE ws_teams SET updated_at = NOW() WHERE team_id = $1`, [
      team.team_id,
    ]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  const members = await listTeamMembers({
    teamId: params.teamId,
    sittoAccountId: params.actorAccountId,
  });
  const updated = members.find((m) => m.sittoAccountId === validTargetId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'TEAM_MEMBER_NOT_FOUND', 'Integrante no encontrado.');
  }
  return updated;
}

export async function removeTeamMember(params: {
  teamId: string;
  actorAccountId: string;
  targetAccountId: string;
}): Promise<void> {
  const validTargetId = assertUuid(params.targetAccountId, 'targetAccountId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    const { team, membership: actor } = await assertTeamMembership(
      params.teamId,
      params.actorAccountId,
      client
    );

    if (!isTeamManager(actor.team_role) && params.actorAccountId !== validTargetId) {
      throw new WorkspacesPgError(
        403,
        'TEAM_ADMIN_REQUIRED',
        'Solo un Administrador o Líder puede retirar a otros miembros.'
      );
    }

    const targetRes = await client.query<RawTeamMembershipRow>(
      `SELECT * FROM ws_team_members WHERE team_id = $1 AND sitto_account_id = $2 FOR UPDATE`,
      [team.team_id, validTargetId]
    );
    if (targetRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'TEAM_MEMBER_NOT_FOUND',
        'El integrante no forma parte del equipo.'
      );
    }

    if (isTeamManager(targetRes.rows[0].team_role)) {
      const leaders = await client.query<{ sitto_account_id: string }>(
        `SELECT sitto_account_id
           FROM ws_team_members
          WHERE team_id = $1 AND team_role IN ('ADMIN', 'LEAD')
          FOR UPDATE`,
        [team.team_id]
      );
      if (leaders.rows.length <= 1) {
        throw new WorkspacesPgError(
          409,
          'LAST_TEAM_LEAD',
          'No puedes retirar al último Administrador o Líder del equipo.'
        );
      }
    }

    await client.query(
      `DELETE FROM ws_team_members WHERE team_id = $1 AND sitto_account_id = $2`,
      [team.team_id, validTargetId]
    );
    await client.query(`UPDATE ws_teams SET updated_at = NOW() WHERE team_id = $1`, [
      team.team_id,
    ]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function listProjectTeams(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<ProjectTeamLinkDto[]> {
  const { project } = await assertProjectAccess(
    params.projectId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<{
    project_id: string;
    team_id: string;
    team_code: string;
    team_name: string;
    team_area: string;
    team_color: string;
    access_role: TeamAccessRole;
    member_count: string | number;
    assigned_by: string;
    assigned_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT pt.project_id, pt.team_id, t.code AS team_code, t.name AS team_name,
            t.area AS team_area, t.color AS team_color, pt.access_role,
            (SELECT COUNT(*) FROM ws_team_members tm WHERE tm.team_id = t.team_id) AS member_count,
            pt.assigned_by, pt.assigned_at, pt.updated_at
       FROM ws_project_teams pt
       JOIN ws_teams t ON t.team_id = pt.team_id
      WHERE pt.project_id = $1
      ORDER BY t.name ASC`,
    [project.project_id]
  );

  return res.rows.map((r) => ({
    projectId: r.project_id,
    projectCode: project.code,
    projectName: project.name,
    projectColor: project.color,
    teamId: r.team_id,
    teamCode: r.team_code,
    teamName: r.team_name,
    teamArea: r.team_area,
    teamColor: r.team_color,
    accessRole: r.access_role,
    memberCount: Number(r.member_count ?? 0),
    assignedBy: r.assigned_by,
    assignedAt: toIso(r.assigned_at),
    updatedAt: toIso(r.updated_at),
  }));
}

export async function linkTeamToProject(params: {
  projectId: string;
  teamId: string;
  actorAccountId: string;
  accessRole?: TeamAccessRole;
}): Promise<ProjectTeamLinkDto> {
  const access = await assertProjectAccess(params.projectId, params.actorAccountId);
  if (!access.permissions.canManageMembersAndTeams) {
    throw new WorkspacesPgError(
      403,
      'LEAD_ROLE_REQUIRED',
      'Solo el Administrador o Líder del proyecto puede vincular equipos.'
    );
  }

  const { team } = await assertTeamMembership(params.teamId, params.actorAccountId);
  if (
    access.project.org_id &&
    team.org_id &&
    access.project.org_id !== team.org_id
  ) {
    throw new WorkspacesPgError(
      422,
      'TEAM_ORG_MISMATCH',
      'El equipo pertenece a una organización diferente a la del proyecto.'
    );
  }

  const role: TeamAccessRole =
    params.accessRole && VALID_TEAM_ACCESS_ROLES.has(params.accessRole)
      ? params.accessRole
      : 'COLLABORATOR';

  const wsPool = getWorkspacesPgPool();
  await wsPool.query(
    `INSERT INTO ws_project_teams (
       project_id, team_id, access_role, assigned_by
     ) VALUES ($1, $2, $3, $4)
     ON CONFLICT (project_id, team_id)
     DO UPDATE SET access_role = EXCLUDED.access_role, updated_at = NOW()`,
    [access.project.project_id, team.team_id, role, params.actorAccountId]
  );
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [access.project.project_id]
  );

  const links = await listProjectTeams({
    projectId: access.project.project_id,
    sittoAccountId: params.actorAccountId,
  });
  const linked = links.find((l) => l.teamId === team.team_id);
  if (!linked) {
    throw new WorkspacesPgError(
      500,
      'PROJECT_TEAM_LOAD_FAILED',
      'No se pudo cargar la vinculación del equipo.'
    );
  }
  return linked;
}

export async function updateProjectTeamRole(params: {
  projectId: string;
  teamId: string;
  actorAccountId: string;
  accessRole: TeamAccessRole;
}): Promise<ProjectTeamLinkDto> {
  const access = await assertProjectAccess(params.projectId, params.actorAccountId);
  if (!access.permissions.canManageMembersAndTeams) {
    throw new WorkspacesPgError(
      403,
      'LEAD_ROLE_REQUIRED',
      'Solo el Administrador o Líder del proyecto puede actualizar permisos de equipos.'
    );
  }
  const validTeamId = assertUuid(params.teamId, 'teamId');
  if (!VALID_TEAM_ACCESS_ROLES.has(params.accessRole)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TEAM_ACCESS_ROLE',
      'Rol de acceso del equipo inválido.'
    );
  }

  const wsPool = getWorkspacesPgPool();
  const upd = await wsPool.query(
    `UPDATE ws_project_teams
        SET access_role = $3,
            updated_at = NOW()
      WHERE project_id = $1 AND team_id = $2`,
    [access.project.project_id, validTeamId, params.accessRole]
  );
  if (upd.rowCount === 0) {
    throw new WorkspacesPgError(
      404,
      'PROJECT_TEAM_NOT_FOUND',
      'El equipo no está vinculado a este proyecto.'
    );
  }
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [access.project.project_id]
  );

  const links = await listProjectTeams({
    projectId: access.project.project_id,
    sittoAccountId: params.actorAccountId,
  });
  return links.find((l) => l.teamId === validTeamId)!;
}

export async function unlinkTeamFromProject(params: {
  projectId: string;
  teamId: string;
  actorAccountId: string;
}): Promise<void> {
  const access = await assertProjectAccess(params.projectId, params.actorAccountId);
  if (!access.permissions.canManageMembersAndTeams) {
    throw new WorkspacesPgError(
      403,
      'LEAD_ROLE_REQUIRED',
      'Solo el Administrador o Líder del proyecto puede desvincular equipos.'
    );
  }
  const validTeamId = assertUuid(params.teamId, 'teamId');
  const wsPool = getWorkspacesPgPool();
  await wsPool.query(
    `DELETE FROM ws_project_teams WHERE project_id = $1 AND team_id = $2`,
    [access.project.project_id, validTeamId]
  );
  await wsPool.query(
    `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
    [access.project.project_id]
  );
}

export async function getWorkspacesWorkload(params: {
  sittoAccountId: string;
  teamId?: string | null;
  projectId?: string | null;
  orgId?: string | null;
}): Promise<WorkspacesWorkloadSnapshotDto> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const validatedOrgId =
    params.orgId && String(params.orgId).trim() !== ''
      ? assertUuid(String(params.orgId), 'orgId')
      : null;

  const myTeams = await listMyTeams({
    sittoAccountId: params.sittoAccountId,
    orgId: validatedOrgId,
    limit: 100,
  });
  const targetTeams =
    params.teamId && String(params.teamId).trim() !== ''
      ? myTeams.filter((t) => t.teamId === assertUuid(String(params.teamId), 'teamId'))
      : myTeams.filter((t) => t.status === 'ACTIVE');

  if (params.teamId && targetTeams.length === 0) {
    await assertTeamMembership(String(params.teamId), params.sittoAccountId);
  }

  let validatedProjectId: string | null = null;
  if (params.projectId && String(params.projectId).trim() !== '') {
    const access = await assertProjectAccess(
      String(params.projectId),
      params.sittoAccountId
    );
    if (validatedOrgId && access.project.org_id !== validatedOrgId) {
      throw new WorkspacesPgError(
        403,
        'ORG_SCOPE_MISMATCH',
        'El proyecto seleccionado no pertenece a la organización activa.'
      );
    }
    validatedProjectId = access.project.project_id;
  }

  const teamIds = targetTeams.map((t) => t.teamId);

  // Obtener miembros de los equipos visibles (y si no hay filtro de equipo, también los participantes de proyectos accesibles)
  const teamMembersRows =
    teamIds.length > 0
      ? (
          await runWorkspacesQuery<{
            team_id: string;
            team_name: string;
            sitto_account_id: string;
            work_modality: WorkModality;
            weekly_capacity_tasks: number;
          }>(
            wsPool,
            'teams.workload.team_members',
            `SELECT tm.team_id, t.name AS team_name, tm.sitto_account_id,
                    tm.work_modality, tm.weekly_capacity_tasks
               FROM ws_team_members tm
               JOIN ws_teams t ON t.team_id = tm.team_id
              WHERE tm.team_id = ANY($1::uuid[])`,
            [teamIds]
          )
        ).rows
      : [];

  let projectMemberRows: Array<{
    sitto_account_id: string;
    work_modality: WorkModality;
  }> = [];

  if (!params.teamId) {
    const pmParams: unknown[] = [params.sittoAccountId];
    const pmProjectFilters: string[] = [
      `(
        EXISTS (SELECT 1 FROM ws_project_members pm_a WHERE pm_a.project_id = p.project_id AND pm_a.sitto_account_id = $1)
        OR EXISTS (
          SELECT 1 FROM ws_project_teams pt_a
          JOIN ws_teams t_a ON t_a.team_id = pt_a.team_id AND t_a.status = 'ACTIVE'
          JOIN ws_team_members tm_a ON tm_a.team_id = pt_a.team_id
          WHERE pt_a.project_id = p.project_id AND tm_a.sitto_account_id = $1
        )
      )`,
    ];
    if (validatedOrgId) {
      pmParams.push(validatedOrgId);
      pmProjectFilters.push(`p.org_id = $${pmParams.length}`);
    }
    if (validatedProjectId) {
      pmParams.push(validatedProjectId);
      pmProjectFilters.push(`p.project_id = $${pmParams.length}`);
    }
    const pmWhere = pmProjectFilters.join(' AND ');

    projectMemberRows = (
      await runWorkspacesQuery<{
        sitto_account_id: string;
        work_modality: WorkModality;
      }>(
        wsPool,
        'teams.workload.project_participants',
        `SELECT DISTINCT sub.sitto_account_id, sub.work_modality
           FROM (
             SELECT pm.sitto_account_id, pm.work_modality
               FROM ws_project_members pm
               JOIN ws_projects p ON p.project_id = pm.project_id
              WHERE ${pmWhere}
             UNION ALL
             SELECT tm.sitto_account_id, tm.work_modality
               FROM ws_project_teams pt
               JOIN ws_projects p ON p.project_id = pt.project_id
               JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
               JOIN ws_team_members tm ON tm.team_id = pt.team_id
              WHERE ${pmWhere}
           ) sub`,
        pmParams
      )
    ).rows;
  }

  const accountMap = new Map<
    string,
    {
      workModality: WorkModality;
      weeklyCapacityTasks: number;
      teamNames: string[];
      teamIds: Set<string>;
    }
  >();

  for (const r of teamMembersRows) {
    const cur = accountMap.get(r.sitto_account_id) ?? {
      workModality: r.work_modality,
      weeklyCapacityTasks: Number(r.weekly_capacity_tasks ?? 5),
      teamNames: [],
      teamIds: new Set<string>(),
    };
    if (!cur.teamNames.includes(r.team_name)) cur.teamNames.push(r.team_name);
    cur.teamIds.add(r.team_id);
    cur.weeklyCapacityTasks = Math.max(
      cur.weeklyCapacityTasks,
      Number(r.weekly_capacity_tasks ?? 5)
    );
    accountMap.set(r.sitto_account_id, cur);
  }

  for (const r of projectMemberRows) {
    if (!accountMap.has(r.sitto_account_id)) {
      accountMap.set(r.sitto_account_id, {
        workModality: r.work_modality,
        weeklyCapacityTasks: 5,
        teamNames: [],
        teamIds: new Set<string>(),
      });
    }
  }

  const memberAccountIds = Array.from(accountMap.keys());
  if (memberAccountIds.length === 0) {
    return {
      teams: [],
      members: [],
      totals: {
        totalTeams: targetTeams.length,
        totalMembers: 0,
        totalOpenAssignments: 0,
        totalOverdue: 0,
        overloadedMembersCount: 0,
      },
      meta: {
        truncated: false,
        evaluatedTasks: 0,
      },
    };
  }

  const now = new Date();
  const inThreeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const taskClauses = [
    'ta.sitto_account_id = ANY($1::uuid[])',
    `(tk.status <> 'DONE' OR tk.updated_at >= NOW() - INTERVAL '7 days')`,
    `(
       EXISTS (SELECT 1 FROM ws_project_members pm_a WHERE pm_a.project_id = p.project_id AND pm_a.sitto_account_id = $2)
       OR EXISTS (
         SELECT 1 FROM ws_project_teams pt_a
         JOIN ws_teams t_a ON t_a.team_id = pt_a.team_id AND t_a.status = 'ACTIVE'
         JOIN ws_team_members tm_a ON tm_a.team_id = pt_a.team_id
         WHERE pt_a.project_id = p.project_id AND tm_a.sitto_account_id = $2
       )
     )`,
  ];
  const taskParams: unknown[] = [memberAccountIds, params.sittoAccountId];
  if (validatedOrgId) {
    taskParams.push(validatedOrgId);
    taskClauses.push(`p.org_id = $${taskParams.length}`);
  }
  if (validatedProjectId) {
    taskParams.push(validatedProjectId);
    taskClauses.push(`p.project_id = $${taskParams.length}`);
  }

  const [tasksRes, profilesMap] = await Promise.all([
    runWorkspacesQuery<{
      sitto_account_id: string;
      task_id: string;
      project_id: string;
      project_code: string;
      project_name: string;
      project_color: string;
      code: string;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
      due_at: Date | string | null;
      updated_at: Date | string;
    }>(
      wsPool,
      'teams.workload.tasks',
      `SELECT ta.sitto_account_id,
              tk.task_id, tk.project_id, p.code AS project_code, p.name AS project_name, p.color AS project_color,
              tk.code, tk.title, tk.status, tk.priority, tk.due_at, tk.updated_at
         FROM ws_task_assignees ta
         JOIN ws_tasks tk ON tk.task_id = ta.task_id
         JOIN ws_projects p ON p.project_id = tk.project_id
        WHERE ${taskClauses.join(' AND ')}
        ORDER BY CASE tk.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
                 tk.due_at ASC NULLS LAST,
                 tk.updated_at DESC
        LIMIT 501`,
      taskParams
    ),
    hydrateIamProfilesMap(memberAccountIds),
  ]);

  const truncated = tasksRes.rows.length > 500;
  const evaluatedRows = truncated ? tasksRes.rows.slice(0, 500) : tasksRes.rows;

  const tasksByAccount = new Map<
    string,
    Array<{
      taskId: string;
      projectId: string;
      projectCode: string;
      projectName: string;
      projectColor: string;
      code: string;
      title: string;
      status: TaskStatus;
      priority: TaskPriority;
      dueAt: string | null;
      updatedAt: Date;
    }>
  >();

  for (const r of evaluatedRows) {
    const list = tasksByAccount.get(r.sitto_account_id) ?? [];
    list.push({
      taskId: r.task_id,
      projectId: r.project_id,
      projectCode: r.project_code,
      projectName: r.project_name,
      projectColor: r.project_color,
      code: r.code,
      title: r.title,
      status: r.status,
      priority: r.priority,
      dueAt: r.due_at ? toIso(r.due_at) : null,
      updatedAt: new Date(r.updated_at),
    });
    tasksByAccount.set(r.sitto_account_id, list);
  }

  const members: MemberWorkloadDto[] = memberAccountIds.map((accId) => {
    const meta = accountMap.get(accId)!;
    const profile = profilesMap.get(accId);
    const allTasks = tasksByAccount.get(accId) ?? [];
    const openTasks = allTasks.filter((t) => t.status !== 'DONE');
    const doneLast7dCount = allTasks.filter(
      (t) => t.status === 'DONE' && t.updatedAt.getTime() >= sevenDaysAgo.getTime()
    ).length;

    let inProgressCount = 0;
    let inReviewCount = 0;
    let blockedCount = 0;
    let urgentHighCount = 0;
    let overdueCount = 0;
    let dueSoonCount = 0;

    const activeAssignments: WorkloadAssignmentRefDto[] = openTasks
      .slice(0, 25)
      .map((t) => {
        const dueDate = t.dueAt ? new Date(t.dueAt) : null;
        const isOverdue = Boolean(dueDate && dueDate.getTime() < now.getTime());
        return {
          taskId: t.taskId,
          projectId: t.projectId,
          projectCode: t.projectCode,
          projectName: t.projectName,
          projectColor: t.projectColor,
          code: t.code,
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueAt: t.dueAt,
          isOverdue,
        };
      });

    for (const t of openTasks) {
      if (t.status === 'IN_PROGRESS') inProgressCount += 1;
      if (t.status === 'IN_REVIEW') inReviewCount += 1;
      if (t.status === 'BLOCKED') blockedCount += 1;
      if (t.priority === 'URGENT' || t.priority === 'HIGH') urgentHighCount += 1;
      if (t.dueAt) {
        const d = new Date(t.dueAt);
        if (d.getTime() < now.getTime()) {
          overdueCount += 1;
        } else if (d.getTime() <= inThreeDays.getTime()) {
          dueSoonCount += 1;
        }
      }
    }

    const { loadPct, loadLevel } = computeWorkloadMetrics(
      openTasks.length,
      meta.weeklyCapacityTasks
    );

    return {
      sittoAccountId: accId,
      handle: profile?.handle ?? 'usuario',
      fullName: profile?.fullName ?? 'Integrante Sitto',
      avatarUrl: profile?.avatarUrl ?? null,
      especialidad: profile?.especialidad ?? 'Integrante operativo',
      area: profile?.area ?? 'Operaciones',
      workModality: meta.workModality,
      teamNames: meta.teamNames,
      weeklyCapacityTasks: meta.weeklyCapacityTasks,
      openTasksCount: openTasks.length,
      inProgressCount,
      inReviewCount,
      blockedCount,
      urgentHighCount,
      overdueCount,
      dueSoonCount,
      doneLast7dCount,
      loadPct,
      loadLevel,
      activeAssignments,
    };
  });

  members.sort((a, b) => b.loadPct - a.loadPct || b.openTasksCount - a.openTasksCount);

  const memberById = new Map(members.map((m) => [m.sittoAccountId, m]));
  const teams: TeamWorkloadSummaryDto[] = targetTeams.map((t) => {
    const teamMemIds = teamMembersRows
      .filter((r) => r.team_id === t.teamId)
      .map((r) => r.sitto_account_id);
    let totalCap = 0;
    const seenTasks = new Set<string>();
    const overdueTasks = new Set<string>();
    const blockedTasks = new Set<string>();

    for (const mId of teamMemIds) {
      const m = memberById.get(mId);
      if (!m) continue;
      totalCap += m.weeklyCapacityTasks;
      for (const a of m.activeAssignments) {
        seenTasks.add(a.taskId);
        if (a.isOverdue) overdueTasks.add(a.taskId);
        if (a.status === 'BLOCKED') blockedTasks.add(a.taskId);
      }
    }

    const { loadPct, loadLevel } = computeWorkloadMetrics(
      seenTasks.size,
      Math.max(1, totalCap)
    );
    return {
      teamId: t.teamId,
      teamCode: t.code,
      teamName: t.name,
      teamArea: t.area,
      teamColor: t.color,
      memberCount: teamMemIds.length,
      totalCapacityTasks: totalCap,
      openTasksCount: seenTasks.size,
      overdueCount: overdueTasks.size,
      blockedCount: blockedTasks.size,
      loadPct,
      loadLevel,
    };
  });

  return {
    teams,
    members,
    totals: {
      totalTeams: teams.length,
      totalMembers: members.length,
      totalOpenAssignments: members.reduce((acc, m) => acc + m.openTasksCount, 0),
      totalOverdue: members.reduce((acc, m) => acc + m.overdueCount, 0),
      overloadedMembersCount: members.filter(
        (m) => m.loadLevel === 'OVERLOADED' || m.loadLevel === 'HIGH'
      ).length,
    },
    meta: {
      truncated,
      evaluatedTasks: evaluatedRows.length,
    },
  };
}

export async function getTeamWorkload(params: {
  teamId: string;
  sittoAccountId: string;
}): Promise<WorkspacesWorkloadSnapshotDto> {
  await assertTeamMembership(params.teamId, params.sittoAccountId);
  return getWorkspacesWorkload({
    sittoAccountId: params.sittoAccountId,
    teamId: params.teamId,
  });
}
