// ============================================================================
// SITTO WORKSPACES — SERVICIO INICIATIVAS ESTRATÉGICAS Y PORTFOLIO ROLLUP
// ============================================================================

import { generateUuidV7 } from '@/iam/crypto';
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
} from '@/modules/workspaces/workspaces-errors';
import type { ResolvedWorkspaceScope } from '@/modules/workspaces/workspaces-http';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  assertProjectAccess,
  hydrateIamProfilesMap,
  listMyProjects,
  type WorkspaceMemberProfileDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeInitiativeRollup,
  computeStateGroupProgress,
  type InitiativeHealth,
  type InitiativeState,
  type ProjectStatus,
} from '@/modules/workspaces/workspaces-rbac';

export interface InitiativeLinkedProjectDto {
  projectId: string;
  code: string;
  name: string;
  color: string;
  status: ProjectStatus;
  taskCount: number;
  doneCount: number;
  blockedCount: number;
  overdueCount: number;
  progressPct: number;
  linkedAt: string;
}

export interface InitiativeUpdateDto {
  updateId: string;
  initiativeId: string;
  authorAccountId: string;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl: string | null;
  health: InitiativeHealth;
  title: string;
  body: string;
  progressSnapshotPct: number;
  createdAt: string;
}

export interface InitiativeSummaryDto {
  initiativeId: string;
  orgId: string | null;
  ownerAccountId: string;
  leadAccountId: string | null;
  leadProfile: WorkspaceMemberProfileDto | null;
  code: string;
  name: string;
  description: string;
  color: string;
  state: InitiativeState;
  health: InitiativeHealth;
  suggestedHealth: InitiativeHealth;
  startDate: string | null;
  targetDate: string | null;
  projectCount: number;
  totalTasks: number;
  completedTasks: number;
  blockedTasks: number;
  overdueTasks: number;
  progressPct: number;
  linkedProjects: InitiativeLinkedProjectDto[];
  latestUpdate: InitiativeUpdateDto | null;
  canEdit: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface InitiativeDetailDto extends InitiativeSummaryDto {
  updates: InitiativeUpdateDto[];
}

const VALID_STATES: ReadonlySet<InitiativeState> = new Set<InitiativeState>([
  'DRAFT',
  'PLANNED',
  'ACTIVE',
  'COMPLETED',
  'PAUSED',
  'CANCELLED',
]);

const VALID_HEALTH: ReadonlySet<InitiativeHealth> = new Set<InitiativeHealth>([
  'ON_TRACK',
  'AT_RISK',
  'OFF_TRACK',
  'COMPLETED',
]);

function normalizeCode(raw: string | undefined, name: string): string {
  const clean = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  if (clean.length >= 2) return clean;
  const fromName = String(name ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 4);
  return `INI-${fromName || 'STR'}-${Math.floor(10 + Math.random() * 89)}`;
}

function parseOptionalDate(raw: string | null | undefined, label: string): string | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const clean = String(raw).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new WorkspacesPgError(422, 'INVALID_DATE', `${label} debe tener formato YYYY-MM-DD.`);
  }
  return clean;
}

export async function listInitiatives(params: {
  sittoAccountId: string;
  orgIds: string[];
  scope?: ResolvedWorkspaceScope;
  state?: InitiativeState;
  health?: InitiativeHealth;
  search?: string;
}): Promise<InitiativeSummaryDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const values: unknown[] = [params.sittoAccountId, params.orgIds];
  const clauses: string[] = [
    'i.archived_at IS NULL',
    '($1::uuid IS NOT NULL)',
    '(CARDINALITY($2::uuid[]) >= 0)',
  ];

  if (params.scope?.mode === 'ORG' && params.scope.orgId) {
    values.push(params.scope.orgId);
    clauses.push(`i.org_id = $${values.length}`);
  } else if (params.scope?.mode === 'PERSONAL') {
    clauses.push(`i.org_id IS NULL AND (i.owner_account_id = $1 OR i.lead_account_id = $1)`);
  } else {
    clauses.push(
      `(i.owner_account_id = $1 OR i.lead_account_id = $1 OR (i.org_id IS NOT NULL AND CARDINALITY($2::uuid[]) > 0 AND i.org_id = ANY($2::uuid[])))`
    );
  }

  if (params.state && VALID_STATES.has(params.state)) {
    values.push(params.state);
    clauses.push(`i.state = $${values.length}`);
  }
  if (params.health && VALID_HEALTH.has(params.health)) {
    values.push(params.health);
    clauses.push(`i.health = $${values.length}`);
  }
  if (params.search && params.search.trim()) {
    values.push(`%${params.search.trim()}%`);
    clauses.push(`(i.name ILIKE $${values.length} OR i.code ILIKE $${values.length})`);
  }

  const initRes = await runWorkspacesQuery<{
    initiative_id: string;
    org_id: string | null;
    owner_account_id: string;
    lead_account_id: string | null;
    code: string;
    name: string;
    description: string;
    color: string;
    state: InitiativeState;
    health: InitiativeHealth;
    start_date: Date | string | null;
    target_date: Date | string | null;
    version: number;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    wsPool,
    'initiatives.list',
    `SELECT initiative_id, org_id, owner_account_id, lead_account_id, code, name, description,
            color, state, health, start_date, target_date, version, created_at, updated_at
       FROM ws_initiatives i
      WHERE ${clauses.join(' AND ')}
      ORDER BY i.updated_at DESC
      LIMIT 80`,
    values
  );

  if (initRes.rows.length === 0) return [];
  const initiativeIds = initRes.rows.map((r) => r.initiative_id);

  const [linksRes, latestUpdRes] = await Promise.all([
    runWorkspacesQuery<{
      initiative_id: string;
      project_id: string;
      code: string;
      name: string;
      color: string;
      status: ProjectStatus;
      linked_at: Date | string;
      backlog_cnt: number;
      unstarted_cnt: number;
      started_cnt: number;
      completed_cnt: number;
      cancelled_cnt: number;
      blocked_cnt: number;
      overdue_cnt: number;
    }>(
      wsPool,
      'initiatives.links',
      `SELECT ip.initiative_id, p.project_id, p.code, p.name, p.color, p.status, ip.linked_at,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND COALESCE(kc.state_group, CASE t.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'BACKLOG')::int AS backlog_cnt,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND COALESCE(kc.state_group, CASE t.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'UNSTARTED')::int AS unstarted_cnt,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND COALESCE(kc.state_group, CASE t.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'STARTED')::int AS started_cnt,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND COALESCE(kc.state_group, CASE t.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'COMPLETED')::int AS completed_cnt,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND COALESCE(kc.state_group, CASE t.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'CANCELLED')::int AS cancelled_cnt,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND t.status = 'BLOCKED')::int AS blocked_cnt,
              COUNT(t.task_id) FILTER (WHERE t.archived_at IS NULL AND t.parent_task_id IS NULL AND t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at < NOW())::int AS overdue_cnt
         FROM ws_initiative_projects ip
         JOIN ws_projects p ON p.project_id = ip.project_id AND p.archived_at IS NULL
    LEFT JOIN ws_tasks t ON t.project_id = p.project_id
    LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
        WHERE ip.initiative_id = ANY($1::uuid[])
        GROUP BY ip.initiative_id, p.project_id, p.code, p.name, p.color, p.status, ip.linked_at
        ORDER BY ip.linked_at DESC`,
      [initiativeIds]
    ),
    runWorkspacesQuery<{
      update_id: string;
      initiative_id: string;
      author_account_id: string;
      health: InitiativeHealth;
      title: string;
      body: string;
      progress_snapshot_pct: number;
      created_at: Date | string;
    }>(
      wsPool,
      'initiatives.latest_updates',
      `SELECT DISTINCT ON (initiative_id)
              update_id, initiative_id, author_account_id, health, title, body, progress_snapshot_pct, created_at
         FROM ws_initiative_updates
        WHERE initiative_id = ANY($1::uuid[])
        ORDER BY initiative_id, created_at DESC`,
      [initiativeIds]
    ),
  ]);

  const profileIds = [
    ...initRes.rows.map((r) => r.lead_account_id).filter((id): id is string => Boolean(id)),
    ...latestUpdRes.rows.map((u) => u.author_account_id),
  ];
  const profileMap = await hydrateIamProfilesMap(profileIds);

  const projectsByInit = new Map<string, InitiativeLinkedProjectDto[]>();
  for (const row of linksRes.rows) {
    const totalTasks =
      Number(row.backlog_cnt) +
      Number(row.unstarted_cnt) +
      Number(row.started_cnt) +
      Number(row.completed_cnt);
    const doneCount = Number(row.completed_cnt);
    const progressPct = computeStateGroupProgress({
      backlog: Number(row.backlog_cnt),
      unstarted: Number(row.unstarted_cnt),
      started: Number(row.started_cnt),
      completed: Number(row.completed_cnt),
      cancelled: Number(row.cancelled_cnt),
    });
    const list = projectsByInit.get(row.initiative_id) ?? [];
    list.push({
      projectId: row.project_id,
      code: row.code,
      name: row.name,
      color: row.color,
      status: row.status,
      taskCount: totalTasks,
      doneCount,
      blockedCount: Number(row.blocked_cnt),
      overdueCount: Number(row.overdue_cnt),
      progressPct,
      linkedAt: toIso(row.linked_at),
    });
    projectsByInit.set(row.initiative_id, list);
  }

  const latestUpdByInit = new Map<string, InitiativeUpdateDto>();
  for (const u of latestUpdRes.rows) {
    const p = profileMap.get(u.author_account_id);
    latestUpdByInit.set(u.initiative_id, {
      updateId: u.update_id,
      initiativeId: u.initiative_id,
      authorAccountId: u.author_account_id,
      authorHandle: p?.handle ?? 'usuario',
      authorName: p?.fullName ?? 'Integrante',
      authorAvatarUrl: p?.avatarUrl ?? null,
      health: u.health,
      title: u.title,
      body: u.body,
      progressSnapshotPct: Number(u.progress_snapshot_pct ?? 0),
      createdAt: toIso(u.created_at),
    });
  }

  return initRes.rows.map((i) => {
    const linked = projectsByInit.get(i.initiative_id) ?? [];
    const rollup = computeInitiativeRollup(linked);
    const leadProf = i.lead_account_id ? profileMap.get(i.lead_account_id) ?? null : null;
    const canEdit =
      i.owner_account_id === params.sittoAccountId ||
      i.lead_account_id === params.sittoAccountId ||
      (i.org_id !== null && params.orgIds.includes(i.org_id));

    return {
      initiativeId: i.initiative_id,
      orgId: i.org_id,
      ownerAccountId: i.owner_account_id,
      leadAccountId: i.lead_account_id,
      leadProfile: leadProf,
      code: i.code,
      name: i.name,
      description: i.description ?? '',
      color: i.color ?? '#6E8B14',
      state: i.state,
      health: i.health,
      suggestedHealth: rollup.suggestedHealth,
      startDate: toDateStr(i.start_date),
      targetDate: toDateStr(i.target_date),
      projectCount: rollup.projectCount,
      totalTasks: rollup.totalTasks,
      completedTasks: rollup.completedTasks,
      blockedTasks: rollup.blockedTasks,
      overdueTasks: rollup.overdueTasks,
      progressPct: rollup.progressPct,
      linkedProjects: linked,
      latestUpdate: latestUpdByInit.get(i.initiative_id) ?? null,
      canEdit,
      version: Number(i.version ?? 1),
      createdAt: toIso(i.created_at),
      updatedAt: toIso(i.updated_at),
    };
  });
}

async function assertInitiativeAccess(params: {
  initiativeId: string;
  sittoAccountId: string;
  orgIds: string[];
}): Promise<{
  initiativeId: string;
  orgId: string | null;
  ownerAccountId: string;
}> {
  const cleanId = assertUuid(params.initiativeId, 'initiativeId');
  await ensureWorkspacesPgSchema();
  const res = await getWorkspacesPgPool().query<{
    initiative_id: string;
    org_id: string | null;
    owner_account_id: string;
    lead_account_id: string | null;
  }>(
    `SELECT initiative_id, org_id, owner_account_id, lead_account_id
       FROM ws_initiatives
      WHERE initiative_id = $1 AND archived_at IS NULL
      LIMIT 1`,
    [cleanId]
  );
  if (res.rows.length === 0) {
    throw new WorkspacesPgError(404, 'INITIATIVE_NOT_FOUND', 'Iniciativa no encontrada.');
  }
  const row = res.rows[0];
  const hasAccess =
    row.owner_account_id === params.sittoAccountId ||
    row.lead_account_id === params.sittoAccountId ||
    (row.org_id !== null && params.orgIds.includes(row.org_id));
  if (!hasAccess) {
    throw new WorkspacesPgError(403, 'INITIATIVE_FORBIDDEN', 'No tienes acceso a esta iniciativa.');
  }
  return {
    initiativeId: row.initiative_id,
    orgId: row.org_id,
    ownerAccountId: row.owner_account_id,
  };
}

export async function getInitiativeDetail(params: {
  initiativeId: string;
  sittoAccountId: string;
  orgIds: string[];
}): Promise<InitiativeDetailDto> {
  await assertInitiativeAccess(params);
  const all = await listInitiatives({
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
  const summary = all.find((i) => i.initiativeId === params.initiativeId);
  if (!summary) {
    throw new WorkspacesPgError(404, 'INITIATIVE_NOT_FOUND', 'Iniciativa no encontrada.');
  }

  const updRes = await runWorkspacesQuery<{
    update_id: string;
    initiative_id: string;
    author_account_id: string;
    health: InitiativeHealth;
    title: string;
    body: string;
    progress_snapshot_pct: number;
    created_at: Date | string;
  }>(
    getWorkspacesPgPool(),
    'initiatives.detail.updates',
    `SELECT update_id, initiative_id, author_account_id, health, title, body, progress_snapshot_pct, created_at
       FROM ws_initiative_updates
      WHERE initiative_id = $1
      ORDER BY created_at DESC
      LIMIT 40`,
    [params.initiativeId]
  );

  const profileMap = await hydrateIamProfilesMap(updRes.rows.map((r) => r.author_account_id));
  const updates: InitiativeUpdateDto[] = updRes.rows.map((u) => {
    const p = profileMap.get(u.author_account_id);
    return {
      updateId: u.update_id,
      initiativeId: u.initiative_id,
      authorAccountId: u.author_account_id,
      authorHandle: p?.handle ?? 'usuario',
      authorName: p?.fullName ?? 'Integrante',
      authorAvatarUrl: p?.avatarUrl ?? null,
      health: u.health,
      title: u.title,
      body: u.body,
      progressSnapshotPct: Number(u.progress_snapshot_pct ?? 0),
      createdAt: toIso(u.created_at),
    };
  });

  return { ...summary, updates };
}

export async function createInitiative(params: {
  sittoAccountId: string;
  orgIds: string[];
  orgId?: string | null;
  name: string;
  code?: string;
  description?: string;
  color?: string;
  state?: InitiativeState;
  health?: InitiativeHealth;
  leadAccountId?: string | null;
  startDate?: string | null;
  targetDate?: string | null;
  projectIds?: string[];
}): Promise<InitiativeDetailDto> {
  await ensureWorkspacesPgSchema();
  const name = String(params.name ?? '').trim().slice(0, 160);
  if (name.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_INITIATIVE_NAME', 'El nombre de la iniciativa debe tener al menos 2 caracteres.');
  }

  let orgId: string | null = null;
  if (params.orgId && UUID_REGEX.test(params.orgId)) {
    if (!params.orgIds.includes(params.orgId)) {
      throw new WorkspacesPgError(403, 'ORG_MEMBERSHIP_REQUIRED', 'No perteneces al workspace seleccionado.');
    }
    orgId = params.orgId;
  }

  const code = normalizeCode(params.code, name);
  const state: InitiativeState = params.state && VALID_STATES.has(params.state) ? params.state : 'ACTIVE';
  const health: InitiativeHealth = params.health && VALID_HEALTH.has(params.health) ? params.health : 'ON_TRACK';
  const startDate = parseOptionalDate(params.startDate, 'Fecha inicio');
  const targetDate = parseOptionalDate(params.targetDate, 'Fecha objetivo');
  if (startDate && targetDate && targetDate < startDate) {
    throw new WorkspacesPgError(422, 'INVALID_DATE_RANGE', 'La fecha objetivo no puede ser anterior al inicio.');
  }

  const leadAccountId =
    params.leadAccountId && UUID_REGEX.test(params.leadAccountId)
      ? params.leadAccountId
      : params.sittoAccountId;

  const accessibleProjects = await listMyProjects(params.sittoAccountId, { limit: 100 });
  const accessibleSet = new Set(accessibleProjects.map((p) => p.projectId));
  const linkIds = Array.from(
    new Set((params.projectIds ?? []).filter((id) => accessibleSet.has(id)))
  );

  const initiativeId = generateUuidV7();
  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'initiatives.create',
    async (client) => {
      await client.query(
        `INSERT INTO ws_initiatives (
           initiative_id, org_id, owner_account_id, lead_account_id, code, name, description,
           color, state, health, start_date, target_date
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          initiativeId,
          orgId,
          params.sittoAccountId,
          leadAccountId,
          code,
          name,
          String(params.description ?? '').trim().slice(0, 4000),
          sanitizeProjectColor(params.color),
          state,
          health,
          startDate,
          targetDate,
        ]
      );

      for (const projId of linkIds) {
        await client.query(
          `INSERT INTO ws_initiative_projects (initiative_id, project_id, linked_by)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [initiativeId, projId, params.sittoAccountId]
        );
      }
    }
  );

  return getInitiativeDetail({
    initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
}

export async function updateInitiative(params: {
  initiativeId: string;
  sittoAccountId: string;
  orgIds: string[];
  name?: string;
  description?: string;
  color?: string;
  state?: InitiativeState;
  health?: InitiativeHealth;
  leadAccountId?: string | null;
  startDate?: string | null;
  targetDate?: string | null;
  archived?: boolean;
}): Promise<InitiativeDetailDto> {
  await assertInitiativeAccess(params);
  const wsPool = getWorkspacesPgPool();
  const curRes = await wsPool.query<{
    name: string;
    description: string;
    color: string;
    state: InitiativeState;
    health: InitiativeHealth;
    lead_account_id: string | null;
    start_date: Date | string | null;
    target_date: Date | string | null;
    archived_at: Date | string | null;
  }>(`SELECT * FROM ws_initiatives WHERE initiative_id = $1 LIMIT 1`, [params.initiativeId]);
  if (curRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'INITIATIVE_NOT_FOUND', 'Iniciativa no encontrada.');
  }
  const cur = curRes.rows[0];

  const nextName = params.name !== undefined ? String(params.name).trim().slice(0, 160) : cur.name;
  if (nextName.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_INITIATIVE_NAME', 'El nombre de la iniciativa debe tener al menos 2 caracteres.');
  }
  const nextState = params.state && VALID_STATES.has(params.state) ? params.state : cur.state;
  const nextHealth = params.health && VALID_HEALTH.has(params.health) ? params.health : cur.health;
  const nextStart =
    params.startDate !== undefined
      ? parseOptionalDate(params.startDate, 'Fecha inicio')
      : toDateStr(cur.start_date);
  const nextTarget =
    params.targetDate !== undefined
      ? parseOptionalDate(params.targetDate, 'Fecha objetivo')
      : toDateStr(cur.target_date);
  if (nextStart && nextTarget && nextTarget < nextStart) {
    throw new WorkspacesPgError(422, 'INVALID_DATE_RANGE', 'La fecha objetivo no puede ser anterior al inicio.');
  }
  const nextLead =
    params.leadAccountId !== undefined
      ? params.leadAccountId && UUID_REGEX.test(params.leadAccountId)
        ? params.leadAccountId
        : null
      : cur.lead_account_id;
  const nextArchivedAt = params.archived === true ? new Date().toISOString() : cur.archived_at;

  await wsPool.query(
    `UPDATE ws_initiatives
        SET name = $2, description = $3, color = $4, state = $5, health = $6,
            lead_account_id = $7, start_date = $8, target_date = $9, archived_at = $10,
            version = version + 1, updated_at = NOW()
      WHERE initiative_id = $1`,
    [
      params.initiativeId,
      nextName,
      params.description !== undefined ? String(params.description).trim().slice(0, 4000) : cur.description,
      params.color !== undefined ? sanitizeProjectColor(params.color) : cur.color,
      nextState,
      nextHealth,
      nextLead,
      nextStart,
      nextTarget,
      nextArchivedAt,
    ]
  );

  if (params.archived) {
    const empty = await listInitiatives({
      sittoAccountId: params.sittoAccountId,
      orgIds: params.orgIds,
    });
    void empty;
    return {
      initiativeId: params.initiativeId,
      orgId: null,
      ownerAccountId: params.sittoAccountId,
      leadAccountId: nextLead,
      leadProfile: null,
      code: '',
      name: nextName,
      description: '',
      color: cur.color,
      state: nextState,
      health: nextHealth,
      suggestedHealth: nextHealth,
      startDate: nextStart,
      targetDate: nextTarget,
      projectCount: 0,
      totalTasks: 0,
      completedTasks: 0,
      blockedTasks: 0,
      overdueTasks: 0,
      progressPct: 0,
      linkedProjects: [],
      latestUpdate: null,
      canEdit: true,
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updates: [],
    };
  }

  return getInitiativeDetail({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
}

export async function linkProjectToInitiative(params: {
  initiativeId: string;
  projectId: string;
  sittoAccountId: string;
  orgIds: string[];
}): Promise<InitiativeDetailDto> {
  await assertInitiativeAccess({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
  await assertProjectAccess(params.projectId, params.sittoAccountId);

  await getWorkspacesPgPool().query(
    `INSERT INTO ws_initiative_projects (initiative_id, project_id, linked_by)
     VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [params.initiativeId, params.projectId, params.sittoAccountId]
  );
  await getWorkspacesPgPool().query(
    `UPDATE ws_initiatives SET updated_at = NOW() WHERE initiative_id = $1`,
    [params.initiativeId]
  );

  return getInitiativeDetail({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
}

export async function unlinkProjectFromInitiative(params: {
  initiativeId: string;
  projectId: string;
  sittoAccountId: string;
  orgIds: string[];
}): Promise<InitiativeDetailDto> {
  await assertInitiativeAccess({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
  const projectId = assertUuid(params.projectId, 'projectId');
  await getWorkspacesPgPool().query(
    `DELETE FROM ws_initiative_projects WHERE initiative_id = $1 AND project_id = $2`,
    [params.initiativeId, projectId]
  );
  await getWorkspacesPgPool().query(
    `UPDATE ws_initiatives SET updated_at = NOW() WHERE initiative_id = $1`,
    [params.initiativeId]
  );

  return getInitiativeDetail({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
}

export async function postInitiativeUpdate(params: {
  initiativeId: string;
  sittoAccountId: string;
  orgIds: string[];
  health: InitiativeHealth;
  title: string;
  body?: string;
}): Promise<InitiativeDetailDto> {
  await assertInitiativeAccess({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
  const title = String(params.title ?? '').trim().slice(0, 160);
  if (title.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_UPDATE_TITLE', 'El título de la actualización debe tener al menos 2 caracteres.');
  }
  const health: InitiativeHealth = VALID_HEALTH.has(params.health) ? params.health : 'ON_TRACK';
  const current = await getInitiativeDetail({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'initiatives.post_update',
    async (client) => {
      await client.query(
        `INSERT INTO ws_initiative_updates (
           update_id, initiative_id, author_account_id, health, title, body, progress_snapshot_pct
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          generateUuidV7(),
          params.initiativeId,
          params.sittoAccountId,
          health,
          title,
          String(params.body ?? '').trim().slice(0, 4000),
          current.progressPct,
        ]
      );
      await client.query(
        `UPDATE ws_initiatives SET health = $2, updated_at = NOW() WHERE initiative_id = $1`,
        [params.initiativeId, health]
      );
    }
  );

  return getInitiativeDetail({
    initiativeId: params.initiativeId,
    sittoAccountId: params.sittoAccountId,
    orgIds: params.orgIds,
  });
}
