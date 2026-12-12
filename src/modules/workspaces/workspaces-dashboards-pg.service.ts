// ============================================================================
// SITTO WORKSPACES — SERVICIO DASHBOARDS Y ANALÍTICA SQL EN TIEMPO REAL
// ============================================================================

import { generateUuidV7 } from '@/iam/crypto';
import {
  runWorkspacesQuery,
  withWorkspacesTx,
} from '@/modules/workspaces/workspaces-db';
import {
  assertUuid,
  toIso,
  UUID_REGEX,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-errors';
import type { ResolvedWorkspaceScope } from '@/modules/workspaces/workspaces-http';
import { listInitiatives } from '@/modules/workspaces/workspaces-initiatives-pg.service';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  hydrateIamProfilesMap,
  listMyProjects,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeCompletionRatePct,
  type DashboardWidgetKey,
  type InitiativeHealth,
  type InitiativeState,
  type StateGroup,
  type TaskPriority,
  type TaskStatus,
} from '@/modules/workspaces/workspaces-rbac';

export interface DashboardWidgetDto {
  widgetId: string;
  dashboardId: string;
  widgetKey: DashboardWidgetKey;
  title: string;
  widthSpan: 4 | 6 | 12;
  position: number;
  isVisible: boolean;
  config: Record<string, unknown>;
}

export interface DashboardDto {
  dashboardId: string;
  orgId: string | null;
  ownerAccountId: string;
  name: string;
  description: string;
  visibility: 'PRIVATE' | 'WORKSPACE';
  isDefault: boolean;
  widgets: DashboardWidgetDto[];
  createdAt: string;
  updatedAt: string;
}

export interface DashboardAnalyticsDto {
  periodDays: 7 | 30 | 90;
  kpis: {
    totalTasks: number;
    completedTasks: number;
    completionRatePct: number;
    inProgressTasks: number;
    blockedTasks: number;
    overdueTasks: number;
    totalEstimatePoints: number;
    activeProjectsCount: number;
    activeInitiativesCount: number;
  };
  byStateGroup: Array<{
    stateGroup: StateGroup;
    count: number;
    pct: number;
  }>;
  byPriority: Array<{
    priority: TaskPriority;
    count: number;
  }>;
  byWorkItemType: Array<{
    typeKey: string;
    name: string;
    color: string;
    count: number;
  }>;
  throughputSeries: Array<{
    bucketLabel: string;
    createdCount: number;
    completedCount: number;
  }>;
  teamWorkload: Array<{
    sittoAccountId: string;
    handle: string;
    fullName: string;
    avatarUrl: string | null;
    openCount: number;
    completedCount: number;
    overdueCount: number;
    estimatePoints: number;
  }>;
  projectsProgress: Array<{
    projectId: string;
    code: string;
    name: string;
    color: string;
    taskCount: number;
    doneCount: number;
    blockedCount: number;
    overdueCount: number;
    progressPct: number;
  }>;
  initiativesHealth: Array<{
    initiativeId: string;
    code: string;
    name: string;
    color: string;
    state: InitiativeState;
    health: InitiativeHealth;
    projectCount: number;
    progressPct: number;
    targetDate: string | null;
  }>;
  overdueWatchlist: Array<{
    taskId: string;
    projectId: string;
    projectCode: string;
    code: string;
    title: string;
    priority: TaskPriority;
    status: TaskStatus;
    dueAt: string;
  }>;
}

const DEFAULT_WIDGETS: Array<{
  widgetKey: DashboardWidgetKey;
  title: string;
  widthSpan: 4 | 6 | 12;
  position: number;
}> = [
  { widgetKey: 'KPI_SUMMARY', title: 'Resumen Ejecutivo', widthSpan: 12, position: 0 },
  { widgetKey: 'STATE_DISTRIBUTION', title: 'Distribución por Estado', widthSpan: 6, position: 1 },
  { widgetKey: 'THROUGHPUT_TREND', title: 'Flujo Creado vs Completado', widthSpan: 6, position: 2 },
  { widgetKey: 'INITIATIVE_HEALTH', title: 'Salud de Iniciativas', widthSpan: 6, position: 3 },
  { widgetKey: 'PROJECTS_PROGRESS', title: 'Avance de Proyectos', widthSpan: 6, position: 4 },
  { widgetKey: 'PRIORITY_BREAKDOWN', title: 'Prioridades Operativas', widthSpan: 4, position: 5 },
  { widgetKey: 'TYPE_BREAKDOWN', title: 'Tipos de Elemento', widthSpan: 4, position: 6 },
  { widgetKey: 'TEAM_WORKLOAD', title: 'Carga por Integrante', widthSpan: 4, position: 7 },
  { widgetKey: 'OVERDUE_WATCHLIST', title: 'Vencimientos Críticos', widthSpan: 12, position: 8 },
];

const VALID_WIDGET_KEYS: ReadonlySet<DashboardWidgetKey> =
  new Set<DashboardWidgetKey>([
    'KPI_SUMMARY',
    'STATE_DISTRIBUTION',
    'THROUGHPUT_TREND',
    'PRIORITY_BREAKDOWN',
    'TYPE_BREAKDOWN',
    'INITIATIVE_HEALTH',
    'PROJECTS_PROGRESS',
    'TEAM_WORKLOAD',
    'OVERDUE_WATCHLIST',
  ]);

async function hydrateDashboards(
  rows: Array<{
    dashboard_id: string;
    org_id: string | null;
    owner_account_id: string;
    name: string;
    description: string;
    visibility: 'PRIVATE' | 'WORKSPACE';
    is_default: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>
): Promise<DashboardDto[]> {
  if (rows.length === 0) return [];
  const dashIds = rows.map((r) => r.dashboard_id);
  const wRes = await runWorkspacesQuery<{
    widget_id: string;
    dashboard_id: string;
    widget_key: DashboardWidgetKey;
    title: string;
    width_span: number;
    position: number;
    is_visible: boolean;
    config_json: Record<string, unknown> | null;
  }>(
    getWorkspacesPgPool(),
    'dashboards.hydrate_widgets',
    `SELECT widget_id, dashboard_id, widget_key, title, width_span, position, is_visible, config_json
       FROM ws_dashboard_widgets
      WHERE dashboard_id = ANY($1::uuid[])
      ORDER BY position ASC`,
    [dashIds]
  );

  const wByDash = new Map<string, DashboardWidgetDto[]>();
  for (const w of wRes.rows) {
    const span = w.width_span === 4 || w.width_span === 12 ? w.width_span : 6;
    const list = wByDash.get(w.dashboard_id) ?? [];
    list.push({
      widgetId: w.widget_id,
      dashboardId: w.dashboard_id,
      widgetKey: w.widget_key,
      title: w.title,
      widthSpan: span,
      position: Number(w.position ?? 0),
      isVisible: Boolean(w.is_visible),
      config: w.config_json && typeof w.config_json === 'object' ? w.config_json : {},
    });
    wByDash.set(w.dashboard_id, list);
  }

  return rows.map((d) => ({
    dashboardId: d.dashboard_id,
    orgId: d.org_id,
    ownerAccountId: d.owner_account_id,
    name: d.name,
    description: d.description ?? '',
    visibility: d.visibility,
    isDefault: Boolean(d.is_default),
    widgets: wByDash.get(d.dashboard_id) ?? [],
    createdAt: toIso(d.created_at),
    updatedAt: toIso(d.updated_at),
  }));
}

export async function listDashboards(params: {
  sittoAccountId: string;
  orgIds: string[];
  scope?: ResolvedWorkspaceScope;
}): Promise<DashboardDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const fetchRows = async () => {
    const values: unknown[] = [params.sittoAccountId, params.orgIds];
    const clauses: string[] = [
      '($1::uuid IS NOT NULL)',
      '(CARDINALITY($2::uuid[]) >= 0)',
    ];
    if (params.scope?.mode === 'ORG' && params.scope.orgId) {
      values.push(params.scope.orgId);
      clauses.push(
        `d.org_id = $${values.length} AND (d.visibility = 'WORKSPACE' OR d.owner_account_id = $1)`
      );
    } else if (params.scope?.mode === 'PERSONAL') {
      clauses.push(`d.org_id IS NULL AND d.owner_account_id = $1`);
    } else {
      clauses.push(
        `(d.owner_account_id = $1 OR (d.visibility = 'WORKSPACE' AND d.org_id IS NOT NULL AND CARDINALITY($2::uuid[]) > 0 AND d.org_id = ANY($2::uuid[])))`
      );
    }

    const res = await runWorkspacesQuery<{
      dashboard_id: string;
      org_id: string | null;
      owner_account_id: string;
      name: string;
      description: string;
      visibility: 'PRIVATE' | 'WORKSPACE';
      is_default: boolean;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      wsPool,
      'dashboards.list',
      `SELECT dashboard_id, org_id, owner_account_id, name, description, visibility, is_default, created_at, updated_at
         FROM ws_dashboards d
        WHERE ${clauses.join(' AND ')}
        ORDER BY d.is_default DESC, d.created_at ASC`,
      values
    );
    return res.rows;
  };

  let rows = await fetchRows();
  if (rows.length === 0) {
    const orgId = params.scope?.mode === 'ORG' ? params.scope.orgId : null;
    await withWorkspacesTx(
      { sittoAccountId: params.sittoAccountId },
      'dashboards.seed_default',
      async (client) => {
        const dashId = generateUuidV7();
        await client.query(
          `INSERT INTO ws_dashboards (
             dashboard_id, org_id, owner_account_id, name, description, visibility, is_default
           ) VALUES ($1, $2, $3, 'Tablero Ejecutivo', 'Vista general de entregables, iniciativas y carga operativa.', $4, TRUE)`,
          [dashId, orgId, params.sittoAccountId, orgId ? 'WORKSPACE' : 'PRIVATE']
        );
        for (const w of DEFAULT_WIDGETS) {
          await client.query(
            `INSERT INTO ws_dashboard_widgets (
               widget_id, dashboard_id, widget_key, title, width_span, position, is_visible
             ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
            [generateUuidV7(), dashId, w.widgetKey, w.title, w.widthSpan, w.position]
          );
        }
      }
    );
    rows = await fetchRows();
  }

  return hydrateDashboards(rows);
}

export async function createDashboard(params: {
  sittoAccountId: string;
  orgIds: string[];
  orgId?: string | null;
  name: string;
  description?: string;
  visibility?: 'PRIVATE' | 'WORKSPACE';
}): Promise<DashboardDto> {
  await ensureWorkspacesPgSchema();
  const name = String(params.name ?? '').trim().slice(0, 140);
  if (name.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_DASHBOARD_NAME', 'El nombre del tablero debe tener al menos 2 caracteres.');
  }

  let orgId: string | null = null;
  if (params.orgId && UUID_REGEX.test(params.orgId)) {
    if (!params.orgIds.includes(params.orgId)) {
      throw new WorkspacesPgError(403, 'ORG_MEMBERSHIP_REQUIRED', 'No perteneces al workspace seleccionado.');
    }
    orgId = params.orgId;
  }

  const visibility = params.visibility === 'PRIVATE' || !orgId ? 'PRIVATE' : 'WORKSPACE';
  const dashboardId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'dashboards.create',
    async (client) => {
      await client.query(
        `INSERT INTO ws_dashboards (
           dashboard_id, org_id, owner_account_id, name, description, visibility, is_default
         ) VALUES ($1, $2, $3, $4, $5, $6, FALSE)`,
        [
          dashboardId,
          orgId,
          params.sittoAccountId,
          name,
          String(params.description ?? '').trim().slice(0, 240),
          visibility,
        ]
      );
      for (const w of DEFAULT_WIDGETS) {
        await client.query(
          `INSERT INTO ws_dashboard_widgets (
             widget_id, dashboard_id, widget_key, title, width_span, position, is_visible
           ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
          [generateUuidV7(), dashboardId, w.widgetKey, w.title, w.widthSpan, w.position]
        );
      }
    }
  );

  const list = await hydrateDashboards(
    (
      await getWorkspacesPgPool().query(`SELECT * FROM ws_dashboards WHERE dashboard_id = $1`, [
        dashboardId,
      ])
    ).rows
  );
  return list[0];
}

export async function updateDashboard(params: {
  dashboardId: string;
  sittoAccountId: string;
  orgIds: string[];
  name?: string;
  description?: string;
  widgets?: Array<{
    widgetKey: DashboardWidgetKey;
    title: string;
    widthSpan: 4 | 6 | 12;
    position: number;
    isVisible: boolean;
  }>;
}): Promise<DashboardDto> {
  const dashboardId = assertUuid(params.dashboardId, 'dashboardId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const curRes = await wsPool.query<{
    dashboard_id: string;
    org_id: string | null;
    owner_account_id: string;
    name: string;
    description: string;
    visibility: 'PRIVATE' | 'WORKSPACE';
    is_default: boolean;
    created_at: Date;
    updated_at: Date;
  }>(`SELECT * FROM ws_dashboards WHERE dashboard_id = $1 LIMIT 1`, [dashboardId]);
  if (curRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'DASHBOARD_NOT_FOUND', 'Tablero no encontrado.');
  }
  const cur = curRes.rows[0];
  const hasAccess =
    cur.owner_account_id === params.sittoAccountId ||
    (cur.visibility === 'WORKSPACE' && cur.org_id && params.orgIds.includes(cur.org_id));
  if (!hasAccess) {
    throw new WorkspacesPgError(403, 'DASHBOARD_FORBIDDEN', 'No tienes permiso para editar este tablero.');
  }

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'dashboards.update',
    async (client) => {
      const nextName = params.name !== undefined ? String(params.name).trim().slice(0, 140) : cur.name;
      if (nextName.length < 2) {
        throw new WorkspacesPgError(422, 'INVALID_DASHBOARD_NAME', 'Nombre de tablero inválido.');
      }
      await client.query(
        `UPDATE ws_dashboards SET name = $2, description = $3, updated_at = NOW() WHERE dashboard_id = $1`,
        [
          dashboardId,
          nextName,
          params.description !== undefined ? String(params.description).trim().slice(0, 240) : cur.description,
        ]
      );

      if (Array.isArray(params.widgets) && params.widgets.length > 0) {
        await client.query(`DELETE FROM ws_dashboard_widgets WHERE dashboard_id = $1`, [dashboardId]);
        for (let i = 0; i < params.widgets.length; i += 1) {
          const w = params.widgets[i];
          if (!VALID_WIDGET_KEYS.has(w.widgetKey)) continue;
          const span = w.widthSpan === 4 || w.widthSpan === 12 ? w.widthSpan : 6;
          await client.query(
            `INSERT INTO ws_dashboard_widgets (
               widget_id, dashboard_id, widget_key, title, width_span, position, is_visible
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              generateUuidV7(),
              dashboardId,
              w.widgetKey,
              String(w.title ?? w.widgetKey).trim().slice(0, 120),
              span,
              i,
              Boolean(w.isVisible),
            ]
          );
        }
      }
    }
  );

  const reloaded = await wsPool.query(`SELECT * FROM ws_dashboards WHERE dashboard_id = $1`, [dashboardId]);
  const list = await hydrateDashboards(reloaded.rows);
  return list[0];
}

export async function deleteDashboard(params: {
  dashboardId: string;
  sittoAccountId: string;
}): Promise<void> {
  const dashboardId = assertUuid(params.dashboardId, 'dashboardId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const curRes = await wsPool.query<{ owner_account_id: string; is_default: boolean }>(
    `SELECT owner_account_id, is_default FROM ws_dashboards WHERE dashboard_id = $1 LIMIT 1`,
    [dashboardId]
  );
  if (curRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'DASHBOARD_NOT_FOUND', 'Tablero no encontrado.');
  }
  if (curRes.rows[0].is_default) {
    throw new WorkspacesPgError(422, 'CANNOT_DELETE_DEFAULT_DASHBOARD', 'No se puede eliminar el tablero ejecutivo principal.');
  }
  if (curRes.rows[0].owner_account_id !== params.sittoAccountId) {
    throw new WorkspacesPgError(403, 'DASHBOARD_FORBIDDEN', 'Solo el creador puede eliminar este tablero.');
  }
  await wsPool.query(`DELETE FROM ws_dashboards WHERE dashboard_id = $1`, [dashboardId]);
}

export async function getDashboardAnalytics(params: {
  sittoAccountId: string;
  orgIds: string[];
  scope?: ResolvedWorkspaceScope;
  projectId?: string;
  initiativeId?: string;
  periodDays?: number;
}): Promise<DashboardAnalyticsDto> {
  await ensureWorkspacesPgSchema();
  const periodDays: 7 | 30 | 90 =
    params.periodDays === 7 ? 7 : params.periodDays === 90 ? 90 : 30;

  const [allProjects, initiatives] = await Promise.all([
    listMyProjects(params.sittoAccountId, {
      orgId: params.scope?.mode === 'ORG' ? params.scope.orgId : undefined,
      personalOnly: params.scope?.mode === 'PERSONAL',
      limit: 80,
    }),
    listInitiatives({
      sittoAccountId: params.sittoAccountId,
      orgIds: params.orgIds,
      scope: params.scope,
    }),
  ]);

  let scopedProjects = allProjects.filter((p) => p.status !== 'ARCHIVED');
  if (params.initiativeId && UUID_REGEX.test(params.initiativeId)) {
    const ini = initiatives.find((i) => i.initiativeId === params.initiativeId);
    const linkedSet = new Set(ini?.linkedProjects.map((lp) => lp.projectId) ?? []);
    scopedProjects = scopedProjects.filter((p) => linkedSet.has(p.projectId));
  }
  if (params.projectId && UUID_REGEX.test(params.projectId)) {
    scopedProjects = scopedProjects.filter((p) => p.projectId === params.projectId);
  }

  const projectIds = scopedProjects.map((p) => p.projectId);
  const initiativesHealth = initiatives.map((i) => ({
    initiativeId: i.initiativeId,
    code: i.code,
    name: i.name,
    color: i.color,
    state: i.state,
    health: i.health,
    projectCount: i.projectCount,
    progressPct: i.progressPct,
    targetDate: i.targetDate,
  }));

  const projectsProgress = scopedProjects.map((p) => ({
    projectId: p.projectId,
    code: p.code,
    name: p.name,
    color: p.color,
    taskCount: p.taskCount,
    doneCount: p.doneCount,
    blockedCount: p.blockedCount,
    overdueCount: p.overdueCount,
    progressPct: p.progressPct,
  }));

  if (projectIds.length === 0) {
    return {
      periodDays,
      kpis: {
        totalTasks: 0,
        completedTasks: 0,
        completionRatePct: 0,
        inProgressTasks: 0,
        blockedTasks: 0,
        overdueTasks: 0,
        totalEstimatePoints: 0,
        activeProjectsCount: 0,
        activeInitiativesCount: initiatives.filter((i) => i.state === 'ACTIVE').length,
      },
      byStateGroup: (['BACKLOG', 'UNSTARTED', 'STARTED', 'COMPLETED', 'CANCELLED'] as StateGroup[]).map(
        (sg) => ({ stateGroup: sg, count: 0, pct: 0 })
      ),
      byPriority: (['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]).map((p) => ({
        priority: p,
        count: 0,
      })),
      byWorkItemType: [],
      throughputSeries: [],
      teamWorkload: [],
      projectsProgress,
      initiativesHealth,
      overdueWatchlist: [],
    };
  }

  const wsPool = getWorkspacesPgPool();
  const [kpiRes, sgRes, prioRes, typeRes, trendRes, loadRes, watchRes] = await Promise.all([
    runWorkspacesQuery<{
      total_tasks: number;
      completed_tasks: number;
      in_progress_tasks: number;
      blocked_tasks: number;
      overdue_tasks: number;
      total_points: number;
    }>(
      wsPool,
      'dashboards.analytics.kpis',
      `SELECT COUNT(*)::int AS total_tasks,
              COUNT(*) FILTER (WHERE COALESCE(kc.state_group, CASE t.status WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'COMPLETED')::int AS completed_tasks,
              COUNT(*) FILTER (WHERE COALESCE(kc.state_group, CASE t.status WHEN 'BACKLOG' THEN 'BACKLOG' WHEN 'TODO' THEN 'UNSTARTED' WHEN 'DONE' THEN 'COMPLETED' ELSE 'STARTED' END) = 'STARTED')::int AS in_progress_tasks,
              COUNT(*) FILTER (WHERE t.status = 'BLOCKED')::int AS blocked_tasks,
              COUNT(*) FILTER (WHERE t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at < NOW())::int AS overdue_tasks,
              COALESCE(SUM(t.estimate_points), 0)::int AS total_points
         FROM ws_tasks t
    LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
        WHERE t.project_id = ANY($1::uuid[])
          AND t.parent_task_id IS NULL
          AND t.archived_at IS NULL`,
      [projectIds]
    ),
    runWorkspacesQuery<{ sg: StateGroup; cnt: number }>(
      wsPool,
      'dashboards.analytics.state_group',
      `SELECT COALESCE(kc.state_group, CASE t.status
                WHEN 'BACKLOG' THEN 'BACKLOG'
                WHEN 'TODO' THEN 'UNSTARTED'
                WHEN 'DONE' THEN 'COMPLETED'
                ELSE 'STARTED'
              END) AS sg,
              COUNT(*)::int AS cnt
         FROM ws_tasks t
    LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
        WHERE t.project_id = ANY($1::uuid[])
          AND t.parent_task_id IS NULL
          AND t.archived_at IS NULL
        GROUP BY 1`,
      [projectIds]
    ),
    runWorkspacesQuery<{ priority: TaskPriority; cnt: number }>(
      wsPool,
      'dashboards.analytics.priority',
      `SELECT t.priority, COUNT(*)::int AS cnt
         FROM ws_tasks t
        WHERE t.project_id = ANY($1::uuid[])
          AND t.parent_task_id IS NULL
          AND t.archived_at IS NULL
        GROUP BY 1`,
      [projectIds]
    ),
    runWorkspacesQuery<{ type_key: string; name: string; color: string; cnt: number }>(
      wsPool,
      'dashboards.analytics.types',
      `SELECT COALESCE(wt.type_key, 'TASK') AS type_key,
              COALESCE(wt.name, 'Tarea estándar') AS name,
              COALESCE(wt.color, '#6E8B14') AS color,
              COUNT(*)::int AS cnt
         FROM ws_tasks t
    LEFT JOIN ws_work_item_types wt ON wt.type_id = t.work_item_type_id
        WHERE t.project_id = ANY($1::uuid[])
          AND t.parent_task_id IS NULL
          AND t.archived_at IS NULL
        GROUP BY 1, 2, 3
        ORDER BY cnt DESC`,
      [projectIds]
    ),
    runWorkspacesQuery<{ bucket: string; created_cnt: number; completed_cnt: number }>(
      wsPool,
      'dashboards.analytics.throughput',
      `SELECT TO_CHAR(gs.day, 'DD/MM') AS bucket,
              COUNT(t_cr.task_id)::int AS created_cnt,
              COUNT(t_dn.task_id)::int AS completed_cnt
         FROM generate_series(
                DATE_TRUNC('day', NOW() - ($2::int - 1) * INTERVAL '1 day'),
                DATE_TRUNC('day', NOW()),
                CASE WHEN $2::int >= 90 THEN INTERVAL '7 days' ELSE INTERVAL '1 day' END
              ) AS gs(day)
    LEFT JOIN ws_tasks t_cr
           ON t_cr.project_id = ANY($1::uuid[])
          AND t_cr.parent_task_id IS NULL
          AND t_cr.archived_at IS NULL
          AND t_cr.created_at >= gs.day
          AND t_cr.created_at < gs.day + CASE WHEN $2::int >= 90 THEN INTERVAL '7 days' ELSE INTERVAL '1 day' END
    LEFT JOIN ws_tasks t_dn
           ON t_dn.project_id = ANY($1::uuid[])
          AND t_dn.parent_task_id IS NULL
          AND t_dn.archived_at IS NULL
          AND t_dn.status = 'DONE'
          AND t_dn.updated_at >= gs.day
          AND t_dn.updated_at < gs.day + CASE WHEN $2::int >= 90 THEN INTERVAL '7 days' ELSE INTERVAL '1 day' END
        GROUP BY gs.day
        ORDER BY gs.day ASC`,
      [projectIds, periodDays]
    ),
    runWorkspacesQuery<{
      sitto_account_id: string;
      open_cnt: number;
      done_cnt: number;
      overdue_cnt: number;
      points_sum: number;
    }>(
      wsPool,
      'dashboards.analytics.workload',
      `SELECT ta.sitto_account_id,
              COUNT(*) FILTER (WHERE t.status <> 'DONE')::int AS open_cnt,
              COUNT(*) FILTER (WHERE t.status = 'DONE')::int AS done_cnt,
              COUNT(*) FILTER (WHERE t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at < NOW())::int AS overdue_cnt,
              COALESCE(SUM(t.estimate_points), 0)::int AS points_sum
         FROM ws_task_assignees ta
         JOIN ws_tasks t ON t.task_id = ta.task_id
        WHERE t.project_id = ANY($1::uuid[])
          AND t.parent_task_id IS NULL
          AND t.archived_at IS NULL
        GROUP BY ta.sitto_account_id
        ORDER BY open_cnt DESC
        LIMIT 12`,
      [projectIds]
    ),
    runWorkspacesQuery<{
      task_id: string;
      project_id: string;
      project_code: string;
      code: string;
      title: string;
      priority: TaskPriority;
      status: TaskStatus;
      due_at: Date | string;
    }>(
      wsPool,
      'dashboards.analytics.overdue',
      `SELECT t.task_id, t.project_id, p.code AS project_code, t.code, t.title, t.priority, t.status, t.due_at
         FROM ws_tasks t
         JOIN ws_projects p ON p.project_id = t.project_id
        WHERE t.project_id = ANY($1::uuid[])
          AND t.parent_task_id IS NULL
          AND t.archived_at IS NULL
          AND t.status <> 'DONE'
          AND t.due_at IS NOT NULL
          AND t.due_at < NOW()
        ORDER BY t.due_at ASC
        LIMIT 12`,
      [projectIds]
    ),
  ]);

  const k = kpiRes.rows[0] ?? {
    total_tasks: 0,
    completed_tasks: 0,
    in_progress_tasks: 0,
    blocked_tasks: 0,
    overdue_tasks: 0,
    total_points: 0,
  };
  const totalTasks = Number(k.total_tasks ?? 0);
  const completedTasks = Number(k.completed_tasks ?? 0);

  const sgMap = new Map(sgRes.rows.map((r) => [r.sg, Number(r.cnt ?? 0)]));
  const prioMap = new Map(prioRes.rows.map((r) => [r.priority, Number(r.cnt ?? 0)]));
  const profileMap = await hydrateIamProfilesMap(loadRes.rows.map((r) => r.sitto_account_id));

  return {
    periodDays,
    kpis: {
      totalTasks,
      completedTasks,
      completionRatePct: computeCompletionRatePct(completedTasks, totalTasks),
      inProgressTasks: Number(k.in_progress_tasks ?? 0),
      blockedTasks: Number(k.blocked_tasks ?? 0),
      overdueTasks: Number(k.overdue_tasks ?? 0),
      totalEstimatePoints: Number(k.total_points ?? 0),
      activeProjectsCount: scopedProjects.filter((p) => p.status === 'ACTIVE').length,
      activeInitiativesCount: initiatives.filter((i) => i.state === 'ACTIVE').length,
    },
    byStateGroup: (['BACKLOG', 'UNSTARTED', 'STARTED', 'COMPLETED', 'CANCELLED'] as StateGroup[]).map(
      (sg) => {
        const cnt = sgMap.get(sg) ?? 0;
        return {
          stateGroup: sg,
          count: cnt,
          pct: computeCompletionRatePct(cnt, totalTasks),
        };
      }
    ),
    byPriority: (['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]).map((p) => ({
      priority: p,
      count: prioMap.get(p) ?? 0,
    })),
    byWorkItemType: typeRes.rows.map((t) => ({
      typeKey: t.type_key,
      name: t.name,
      color: t.color,
      count: Number(t.cnt ?? 0),
    })),
    throughputSeries: trendRes.rows.map((r) => ({
      bucketLabel: r.bucket,
      createdCount: Number(r.created_cnt ?? 0),
      completedCount: Number(r.completed_cnt ?? 0),
    })),
    teamWorkload: loadRes.rows.map((r) => {
      const prof = profileMap.get(r.sitto_account_id);
      return {
        sittoAccountId: r.sitto_account_id,
        handle: prof?.handle ?? 'usuario',
        fullName: prof?.fullName ?? 'Integrante',
        avatarUrl: prof?.avatarUrl ?? null,
        openCount: Number(r.open_cnt ?? 0),
        completedCount: Number(r.done_cnt ?? 0),
        overdueCount: Number(r.overdue_cnt ?? 0),
        estimatePoints: Number(r.points_sum ?? 0),
      };
    }),
    projectsProgress,
    initiativesHealth,
    overdueWatchlist: watchRes.rows.map((r) => ({
      taskId: r.task_id,
      projectId: r.project_id,
      projectCode: r.project_code,
      code: r.code,
      title: r.title,
      priority: r.priority,
      status: r.status,
      dueAt: toIso(r.due_at),
    })),
  };
}
