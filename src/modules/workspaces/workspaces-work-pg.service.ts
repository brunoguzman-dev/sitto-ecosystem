// ============================================================================
// SITTO WORKSPACES — SERVICIO WORK (TODO EL TRABAJO CROSS-PROJECT Y SUSCRIPCIONES)
// ============================================================================

import {
  runWorkspacesQuery,
  withWorkspacesTx,
} from '@/modules/workspaces/workspaces-db';
import {
  assertUuid,
  toIso,
  UUID_REGEX,
} from '@/modules/workspaces/workspaces-errors';
import type { ResolvedWorkspaceScope } from '@/modules/workspaces/workspaces-http';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  hydrateIamProfilesMap,
  listMyProjects,
  resolveTaskProjectMembership,
  type ProjectSummaryDto,
  type TaskAssigneeDto,
  type TaskPriority,
  type TaskStatus,
  type TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  mapStatusToStateGroup,
  sanitizeLabels,
  SORT_ORDER_GAP,
  type StateGroup,
} from '@/modules/workspaces/workspaces-rbac';
import { hydrateTaskTypeBadgesMap } from '@/modules/workspaces/workspaces-workflow-guard';

export type WorkspaceWorkScope =
  | 'ALL'
  | 'ASSIGNED'
  | 'CREATED'
  | 'SUBSCRIBED'
  | 'OVERDUE';

export interface WorkspaceWorkItemsResultDto {
  items: TaskSummaryDto[];
  totalCount: number;
  facets: {
    byStateGroup: Record<StateGroup, number>;
    byPriority: Record<TaskPriority, number>;
  };
  projects: ProjectSummaryDto[];
}

const VALID_PRIORITIES: ReadonlySet<TaskPriority> = new Set<TaskPriority>([
  'URGENT',
  'HIGH',
  'MEDIUM',
  'LOW',
]);

const VALID_STATE_GROUPS: ReadonlySet<StateGroup> = new Set<StateGroup>([
  'BACKLOG',
  'UNSTARTED',
  'STARTED',
  'COMPLETED',
  'CANCELLED',
]);

export async function listWorkspaceWorkItems(params: {
  sittoAccountId: string;
  scope?: ResolvedWorkspaceScope;
  projectId?: string;
  viewScope?: WorkspaceWorkScope;
  stateGroup?: StateGroup;
  priority?: TaskPriority;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<WorkspaceWorkItemsResultDto> {
  await ensureWorkspacesPgSchema();
  const projects = await listMyProjects(params.sittoAccountId, {
    orgId: params.scope?.mode === 'ORG' ? params.scope.orgId : undefined,
    personalOnly: params.scope?.mode === 'PERSONAL',
    limit: 60,
  });

  const emptyFacets = {
    byStateGroup: {
      BACKLOG: 0,
      UNSTARTED: 0,
      STARTED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    },
    byPriority: {
      URGENT: 0,
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
    },
  };

  if (projects.length === 0) {
    return { items: [], totalCount: 0, facets: emptyFacets, projects: [] };
  }

  let scopedProjectIds = projects.map((p) => p.projectId);
  if (params.projectId && UUID_REGEX.test(params.projectId)) {
    if (!scopedProjectIds.includes(params.projectId)) {
      return { items: [], totalCount: 0, facets: emptyFacets, projects };
    }
    scopedProjectIds = [params.projectId];
  }

  const wsPool = getWorkspacesPgPool();
  const baseValues: unknown[] = [scopedProjectIds, params.sittoAccountId];
  const baseClauses: string[] = [
    't.project_id = ANY($1::uuid[])',
    '($2::uuid IS NOT NULL)',
    't.parent_task_id IS NULL',
    't.archived_at IS NULL',
  ];

  const viewScope = params.viewScope ?? 'ALL';
  if (viewScope === 'ASSIGNED') {
    baseClauses.push(
      `EXISTS (SELECT 1 FROM ws_task_assignees ta WHERE ta.task_id = t.task_id AND ta.sitto_account_id = $2)`
    );
  } else if (viewScope === 'CREATED') {
    baseClauses.push(`t.created_by = $2`);
  } else if (viewScope === 'SUBSCRIBED') {
    baseClauses.push(
      `EXISTS (SELECT 1 FROM ws_task_subscribers sb WHERE sb.task_id = t.task_id AND sb.sitto_account_id = $2)`
    );
  } else if (viewScope === 'OVERDUE') {
    baseClauses.push(
      `t.status <> 'DONE' AND t.due_at IS NOT NULL AND t.due_at < DATE_TRUNC('day', NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`
    );
  }

  if (params.search && params.search.trim()) {
    baseValues.push(`%${params.search.trim()}%`);
    baseClauses.push(
      `(t.title ILIKE $${baseValues.length} OR t.code ILIKE $${baseValues.length} OR p.name ILIKE $${baseValues.length} OR t.area_tag ILIKE $${baseValues.length})`
    );
  }

  const stateGroupExpr = `COALESCE(kc.state_group, CASE t.status
    WHEN 'BACKLOG' THEN 'BACKLOG'
    WHEN 'TODO' THEN 'UNSTARTED'
    WHEN 'DONE' THEN 'COMPLETED'
    ELSE 'STARTED'
  END)`;

  const activeStateGroup =
    params.stateGroup && VALID_STATE_GROUPS.has(params.stateGroup)
      ? params.stateGroup
      : null;
  const activePriority =
    params.priority && VALID_PRIORITIES.has(params.priority)
      ? params.priority
      : null;

  // Faceting disyuntivo: al filtrar por estado, los otros estados conservan su conteo real (y viceversa para prioridad).
  const facetSgValues = [...baseValues];
  const facetSgClauses = [...baseClauses];
  if (activePriority) {
    facetSgValues.push(activePriority);
    facetSgClauses.push(`t.priority = $${facetSgValues.length}`);
  }

  const facetPrioValues = [...baseValues];
  const facetPrioClauses = [...baseClauses];
  if (activeStateGroup) {
    facetPrioValues.push(activeStateGroup);
    facetPrioClauses.push(`${stateGroupExpr} = $${facetPrioValues.length}`);
  }

  const rowsValues = [...baseValues];
  const rowsClauses = [...baseClauses];
  if (activeStateGroup) {
    rowsValues.push(activeStateGroup);
    rowsClauses.push(`${stateGroupExpr} = $${rowsValues.length}`);
  }
  if (activePriority) {
    rowsValues.push(activePriority);
    rowsClauses.push(`t.priority = $${rowsValues.length}`);
  }

  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 60)), 120);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));

  const facetSgWhere = facetSgClauses.join(' AND ');
  const facetPrioWhere = facetPrioClauses.join(' AND ');
  const rowsWhere = rowsClauses.join(' AND ');

  const [facetSgRes, facetPrioRes, rowsRes] = await Promise.all([
    runWorkspacesQuery<{ sg: StateGroup; cnt: number }>(
      wsPool,
      'work.list.facet_sg',
      `SELECT ${stateGroupExpr} AS sg,
              COUNT(*)::int AS cnt
         FROM ws_tasks t
         JOIN ws_projects p ON p.project_id = t.project_id
    LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
        WHERE ${facetSgWhere}
        GROUP BY 1`,
      facetSgValues
    ),
    runWorkspacesQuery<{ priority: TaskPriority; cnt: number }>(
      wsPool,
      'work.list.facet_prio',
      `SELECT t.priority, COUNT(*)::int AS cnt
         FROM ws_tasks t
         JOIN ws_projects p ON p.project_id = t.project_id
    LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
        WHERE ${facetPrioWhere}
        GROUP BY 1`,
      facetPrioValues
    ),
    runWorkspacesQuery<{
      task_id: string;
      project_id: string;
      parent_task_id: string | null;
      board_id: string | null;
      column_id: string | null;
      project_code: string;
      project_name: string;
      project_color: string;
      code: string;
      title: string;
      description: string;
      status: TaskStatus;
      priority: TaskPriority;
      area_tag: string;
      labels_json: unknown;
      start_at: Date | string | null;
      due_at: Date | string | null;
      sequence_num: number | null;
      sort_order: number | null;
      col_state_group: StateGroup | null;
      position: number;
      version: number;
      checklist_json: unknown;
      work_item_type_id: string | null;
      estimate_points: number | null;
      custom_properties_json: Record<string, unknown> | null;
      attachment_count: number;
      comment_count: number;
      subscriber_count: number;
      is_subscribed: boolean;
      subtask_count: number;
      subtask_done_count: number;
      total_count: number;
      created_by: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      wsPool,
      'work.list.items',
      `SELECT t.task_id, t.project_id, t.parent_task_id, t.board_id, t.column_id,
              p.code AS project_code, p.name AS project_name, p.color AS project_color,
              t.code, t.title, t.description, t.status, t.priority, t.area_tag, t.labels_json,
              t.start_at, t.due_at, t.sequence_num, t.sort_order,
              kc.state_group AS col_state_group, t.position, t.version, t.checklist_json,
              t.work_item_type_id, t.estimate_points, t.custom_properties_json,
              COALESCE((SELECT COUNT(*) FROM ws_task_attachments a WHERE a.task_id = t.task_id), 0)::int AS attachment_count,
              COALESCE((SELECT COUNT(*) FROM ws_task_comments c WHERE c.task_id = t.task_id), 0)::int AS comment_count,
              COALESCE((SELECT COUNT(*) FROM ws_task_subscribers sb WHERE sb.task_id = t.task_id), 0)::int AS subscriber_count,
              EXISTS(SELECT 1 FROM ws_task_subscribers sb2 WHERE sb2.task_id = t.task_id AND sb2.sitto_account_id = $2) AS is_subscribed,
              COALESCE((SELECT COUNT(*) FROM ws_tasks st WHERE st.parent_task_id = t.task_id AND st.archived_at IS NULL), 0)::int AS subtask_count,
              COALESCE((SELECT COUNT(*) FROM ws_tasks st WHERE st.parent_task_id = t.task_id AND st.archived_at IS NULL AND st.status = 'DONE'), 0)::int AS subtask_done_count,
              COUNT(*) OVER()::int AS total_count,
              t.created_by, t.created_at, t.updated_at
         FROM ws_tasks t
         JOIN ws_projects p ON p.project_id = t.project_id
    LEFT JOIN ws_kanban_columns kc ON kc.column_id = t.column_id
        WHERE ${rowsWhere}
        ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
                 t.due_at ASC NULLS LAST,
                 t.updated_at DESC
        LIMIT $${rowsValues.length + 1} OFFSET $${rowsValues.length + 2}`,
      [...rowsValues, limit, offset]
    ),
  ]);

  const byStateGroup = { ...emptyFacets.byStateGroup };
  for (const r of facetSgRes.rows) {
    if (r.sg in byStateGroup) byStateGroup[r.sg] = Number(r.cnt ?? 0);
  }
  const byPriority = { ...emptyFacets.byPriority };
  for (const r of facetPrioRes.rows) {
    if (r.priority in byPriority) byPriority[r.priority] = Number(r.cnt ?? 0);
  }

  const taskIds = rowsRes.rows.map((r) => r.task_id);
  const assigneesRes =
    taskIds.length > 0
      ? await runWorkspacesQuery<{ task_id: string; sitto_account_id: string }>(
          wsPool,
          'work.list.assignees',
          `SELECT task_id, sitto_account_id FROM ws_task_assignees WHERE task_id = ANY($1::uuid[]) ORDER BY assigned_at ASC`,
          [taskIds]
        )
      : { rows: [] as Array<{ task_id: string; sitto_account_id: string }> };

  const [profileMap, typeBadgeMap] = await Promise.all([
    hydrateIamProfilesMap(assigneesRes.rows.map((a) => a.sitto_account_id)),
    hydrateTaskTypeBadgesMap(
      rowsRes.rows
        .map((r) => r.work_item_type_id)
        .filter((id): id is string => Boolean(id))
    ),
  ]);

  const assigneesByTask = new Map<string, TaskAssigneeDto[]>();
  for (const row of assigneesRes.rows) {
    const prof = profileMap.get(row.sitto_account_id);
    const list = assigneesByTask.get(row.task_id) ?? [];
    list.push({
      sittoAccountId: row.sitto_account_id,
      handle: prof?.handle ?? 'usuario',
      fullName: prof?.fullName ?? 'Integrante',
      avatarUrl: prof?.avatarUrl ?? null,
    });
    assigneesByTask.set(row.task_id, list);
  }

  const items: TaskSummaryDto[] = rowsRes.rows.map((r) => ({
    taskId: r.task_id,
    projectId: r.project_id,
    parentTaskId: r.parent_task_id,
    boardId: r.board_id,
    columnId: r.column_id,
    projectCode: r.project_code,
    projectName: r.project_name,
    projectColor: r.project_color,
    code: r.code,
    title: r.title,
    description: r.description ?? '',
    status: r.status,
    priority: r.priority,
    areaTag: r.area_tag ?? 'General',
    labels: sanitizeLabels(r.labels_json),
    startAt: r.start_at ? toIso(r.start_at) : null,
    dueAt: r.due_at ? toIso(r.due_at) : null,
    sequenceNum: r.sequence_num !== null ? Number(r.sequence_num) : null,
    sortOrder: Number(r.sort_order ?? SORT_ORDER_GAP),
    stateGroup: r.col_state_group ?? mapStatusToStateGroup(r.status),
    position: Number(r.position ?? 0),
    version: Number(r.version ?? 1),
    checklist: Array.isArray(r.checklist_json) ? r.checklist_json : [],
    assignees: assigneesByTask.get(r.task_id) ?? [],
    subtaskCount: Number(r.subtask_count ?? 0),
    subtaskDoneCount: Number(r.subtask_done_count ?? 0),
    attachmentCount: Number(r.attachment_count ?? 0),
    commentCount: Number(r.comment_count ?? 0),
    workItemTypeId: r.work_item_type_id ?? null,
    workItemType: r.work_item_type_id
      ? typeBadgeMap.get(r.work_item_type_id) ?? null
      : null,
    estimatePoints:
      r.estimate_points !== null && r.estimate_points !== undefined
        ? Number(r.estimate_points)
        : null,
    customProperties:
      r.custom_properties_json && typeof r.custom_properties_json === 'object'
        ? r.custom_properties_json
        : {},
    isSubscribed: Boolean(r.is_subscribed),
    subscriberCount: Number(r.subscriber_count ?? 0),
    createdBy: r.created_by,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  }));

  const totalCount =
    rowsRes.rows.length > 0 ? Number(rowsRes.rows[0].total_count ?? items.length) : 0;

  return {
    items,
    totalCount,
    facets: { byStateGroup, byPriority },
    projects,
  };
}

export async function setTaskSubscription(params: {
  taskId: string;
  sittoAccountId: string;
  subscribed: boolean;
}): Promise<{ subscribed: boolean; subscriberCount: number }> {
  const validTaskId = assertUuid(params.taskId, 'taskId');
  await ensureWorkspacesPgSchema();

  let subscriberCount = 0;
  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'work.set_subscription',
    async (client) => {
      await resolveTaskProjectMembership(validTaskId, params.sittoAccountId, client);
      if (params.subscribed) {
        await client.query(
          `INSERT INTO ws_task_subscribers (task_id, sitto_account_id)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [validTaskId, params.sittoAccountId]
        );
      } else {
        await client.query(
          `DELETE FROM ws_task_subscribers WHERE task_id = $1 AND sitto_account_id = $2`,
          [validTaskId, params.sittoAccountId]
        );
      }
      const cntRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM ws_task_subscribers WHERE task_id = $1`,
        [validTaskId]
      );
      subscriberCount = Number(cntRes.rows[0]?.cnt ?? 0);
    }
  );

  return { subscribed: params.subscribed, subscriberCount };
}
