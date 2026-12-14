// ============================================================================
// SITTO WORKSPACES — GUARDIA TRANSACCIONAL DE TIPOS, PROPIEDADES Y FLUJOS
// Sin dependencia de workspaces-projects-pg.service.ts para cero ciclos.
// ============================================================================

import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { runWorkspacesQuery } from '@/modules/workspaces/workspaces-db';
import {
  assertUuid,
  toIso,
  UUID_REGEX,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-errors';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';
import {
  evaluateWorkflowTransition,
  validateAndSanitizeCustomProperties,
  type ProjectRole,
  type StateGroup,
  type WorkflowTransitionRuleDto,
  type WorkItemPropertyDefinitionDto,
  type WorkItemPropertyType,
} from '@/modules/workspaces/workspaces-rbac';

export interface WorkItemTypePropertyDto extends WorkItemPropertyDefinitionDto {
  typeId: string;
  projectId: string;
  description: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkItemTypeDto {
  typeId: string;
  projectId: string;
  typeKey: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  isDefault: boolean;
  isEpic: boolean;
  isActive: boolean;
  workflowId: string | null;
  workflowName: string | null;
  position: number;
  properties: WorkItemTypePropertyDto[];
  createdAt: string;
  updatedAt: string;
}

export interface TaskTypeBadgeDto {
  typeId: string;
  typeKey: string;
  name: string;
  icon: string;
  color: string;
  isEpic: boolean;
  workflowId: string | null;
}

const DEFAULT_WORK_ITEM_TYPES: Array<{
  typeKey: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  isDefault: boolean;
  isEpic: boolean;
  position: number;
}> = [
  {
    typeKey: 'TASK',
    name: 'Tarea',
    description: 'Unidad operativa estándar con estado y responsable.',
    icon: 'check-square',
    color: '#6E8B14',
    isDefault: true,
    isEpic: false,
    position: 0,
  },
  {
    typeKey: 'STORY',
    name: 'Historia',
    description: 'Entrega funcional orientada al usuario o cliente final.',
    icon: 'bookmark',
    color: '#143D2E',
    isDefault: false,
    isEpic: false,
    position: 1,
  },
  {
    typeKey: 'BUG',
    name: 'Incidencia',
    description: 'Corrección técnica, defecto reportado o bloqueo operativo.',
    icon: 'bug',
    color: '#DC2626',
    isDefault: false,
    isEpic: false,
    position: 2,
  },
  {
    typeKey: 'EPIC',
    name: 'Épica',
    description: 'Agrupador estratégico multi-sprint o entregable mayor.',
    icon: 'layers',
    color: '#D97706',
    isDefault: false,
    isEpic: true,
    position: 3,
  },
];

export async function ensureDefaultTypesAndWorkflowTx(
  client: PoolClient,
  projectId: string,
  actorAccountId: string
): Promise<{ defaultWorkflowId: string | null; defaultTypeId: string | null }> {
  const wfRes = await runWorkspacesQuery<{ workflow_id: string }>(
    client,
    'workflows.ensure.find_wf',
    `SELECT workflow_id
       FROM ws_workflows
      WHERE project_id = $1
      ORDER BY is_default DESC, created_at ASC
      LIMIT 1`,
    [projectId]
  );

  let defaultWorkflowId = wfRes.rows[0]?.workflow_id ?? null;

  if (!defaultWorkflowId) {
    defaultWorkflowId = generateUuidV7();
    await runWorkspacesQuery(
      client,
      'workflows.ensure.create_default_wf',
      `INSERT INTO ws_workflows (
         workflow_id, project_id, name, description, is_default, enforce_transitions, created_by
       ) VALUES ($1, $2, 'Flujo Estándar', 'Flujo ágil abierto compatible con todos los estados Kanban.', TRUE, FALSE, $3)`,
      [defaultWorkflowId, projectId, actorAccountId]
    );

    // Crear transiciones sugeridas iniciales entre columnas consecutivas del tablero principal
    const colsRes = await runWorkspacesQuery<{
      column_id: string;
      state_group: StateGroup;
      position: number;
    }>(
      client,
      'workflows.ensure.cols',
      `SELECT column_id, state_group, position
         FROM ws_kanban_columns
        WHERE project_id = $1
        ORDER BY position ASC, created_at ASC`,
      [projectId]
    );

    const cols = colsRes.rows;
    if (cols.length >= 2) {
      for (let i = 0; i < cols.length; i += 1) {
        const from = cols[i];
        const nextCol = cols[i + 1];
        if (nextCol) {
          await runWorkspacesQuery(
            client,
            'workflows.ensure.seed_transition',
            `INSERT INTO ws_workflow_transitions (
               transition_id, workflow_id, project_id, from_column_id, to_column_id, label
             ) VALUES ($1, $2, $3, $4, $5, 'Avanzar')
             ON CONFLICT (workflow_id, from_column_id, to_column_id) DO NOTHING`,
            [generateUuidV7(), defaultWorkflowId, projectId, from.column_id, nextCol.column_id]
          );
        }
        if (i > 0) {
          await runWorkspacesQuery(
            client,
            'workflows.ensure.seed_back_transition',
            `INSERT INTO ws_workflow_transitions (
               transition_id, workflow_id, project_id, from_column_id, to_column_id, label
             ) VALUES ($1, $2, $3, $4, $5, 'Retornar')
             ON CONFLICT (workflow_id, from_column_id, to_column_id) DO NOTHING`,
            [generateUuidV7(), defaultWorkflowId, projectId, from.column_id, cols[i - 1].column_id]
          );
        }
      }
    }
  }

  const typeRes = await runWorkspacesQuery<{ type_id: string; is_default: boolean }>(
    client,
    'workflows.ensure.find_types',
    `SELECT type_id, is_default
       FROM ws_work_item_types
      WHERE project_id = $1
      ORDER BY is_default DESC, position ASC`,
    [projectId]
  );

  if (typeRes.rows.length > 0) {
    const def = typeRes.rows.find((r) => r.is_default) ?? typeRes.rows[0];
    return { defaultWorkflowId, defaultTypeId: def.type_id };
  }

  let defaultTypeId: string | null = null;
  for (const t of DEFAULT_WORK_ITEM_TYPES) {
    const typeId = generateUuidV7();
    if (t.isDefault) defaultTypeId = typeId;
    await runWorkspacesQuery(
      client,
      'workflows.ensure.seed_type',
      `INSERT INTO ws_work_item_types (
         type_id, project_id, type_key, name, description, icon, color,
         is_default, is_epic, is_active, workflow_id, position, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11, $12)
       ON CONFLICT (project_id, LOWER(type_key)) DO NOTHING`,
      [
        typeId,
        projectId,
        t.typeKey,
        t.name,
        t.description,
        t.icon,
        t.color,
        t.isDefault,
        t.isEpic,
        defaultWorkflowId,
        t.position,
        actorAccountId,
      ]
    );
  }

  return { defaultWorkflowId, defaultTypeId };
}

export async function resolveWorkItemTypeForProjectTx(
  client: PoolClient,
  projectId: string,
  requestedTypeId: string | null | undefined,
  actorAccountId: string
): Promise<{ typeId: string; workflowId: string | null }> {
  const { defaultWorkflowId, defaultTypeId } = await ensureDefaultTypesAndWorkflowTx(
    client,
    projectId,
    actorAccountId
  );

  if (requestedTypeId && String(requestedTypeId).trim() !== '') {
    const cleanTypeId = assertUuid(String(requestedTypeId), 'workItemTypeId');
    const found = await runWorkspacesQuery<{
      type_id: string;
      workflow_id: string | null;
      is_active: boolean;
    }>(
      client,
      'workflows.resolve_type',
      `SELECT type_id, workflow_id, is_active
         FROM ws_work_item_types
        WHERE type_id = $1 AND project_id = $2
        LIMIT 1`,
      [cleanTypeId, projectId]
    );
    if (found.rows.length === 0 || !found.rows[0].is_active) {
      throw new WorkspacesPgError(
        422,
        'INVALID_WORK_ITEM_TYPE',
        'El tipo de elemento de trabajo seleccionado no existe o está inactivo en este proyecto.'
      );
    }
    return {
      typeId: found.rows[0].type_id,
      workflowId: found.rows[0].workflow_id ?? defaultWorkflowId,
    };
  }

  if (!defaultTypeId) {
    throw new WorkspacesPgError(
      500,
      'WORK_ITEM_TYPE_INIT_FAILED',
      'No se pudo inicializar el tipo de elemento por defecto del proyecto.'
    );
  }
  return { typeId: defaultTypeId, workflowId: defaultWorkflowId };
}

export async function validateTaskCustomPropertiesTx(
  client: PoolClient,
  params: {
    projectId: string;
    workItemTypeId: string | null;
    rawCustomProperties: Record<string, unknown> | null | undefined;
    enforceRequired?: boolean;
  }
): Promise<Record<string, unknown>> {
  if (!params.workItemTypeId) {
    return params.rawCustomProperties && typeof params.rawCustomProperties === 'object'
      ? params.rawCustomProperties
      : {};
  }

  const propRes = await runWorkspacesQuery<{
    property_id: string;
    prop_key: string;
    display_name: string;
    property_type: WorkItemPropertyType;
    options_json: string[] | null;
    is_required: boolean;
    is_active: boolean;
  }>(
    client,
    'workflows.load_type_properties',
    `SELECT property_id, prop_key, display_name, property_type, options_json, is_required, is_active
       FROM ws_work_item_type_properties
      WHERE type_id = $1 AND project_id = $2 AND is_active = TRUE
      ORDER BY position ASC`,
    [params.workItemTypeId, params.projectId]
  );

  if (propRes.rows.length === 0) {
    return params.rawCustomProperties && typeof params.rawCustomProperties === 'object'
      ? params.rawCustomProperties
      : {};
  }

  const defs: WorkItemPropertyDefinitionDto[] = propRes.rows.map((r) => ({
    propertyId: r.property_id,
    propKey: r.prop_key,
    displayName: r.display_name,
    propertyType: r.property_type,
    options: Array.isArray(r.options_json) ? r.options_json.map(String) : [],
    isRequired: Boolean(r.is_required),
    isActive: Boolean(r.is_active),
  }));

  const validation = validateAndSanitizeCustomProperties(
    defs,
    params.rawCustomProperties,
    { enforceRequired: params.enforceRequired }
  );
  if (!validation.ok) {
    throw new WorkspacesPgError(422, 'INVALID_CUSTOM_PROPERTY', validation.message);
  }
  return validation.sanitized;
}

export async function assertWorkflowTransitionAllowedTx(
  client: PoolClient,
  params: {
    projectId: string;
    taskId?: string;
    workItemTypeId: string | null | undefined;
    fromColumnId: string | null | undefined;
    toColumnId: string | null | undefined;
    actorRole: ProjectRole;
    hasAssignee?: boolean;
    hasEstimate: boolean;
    commentCount?: number;
  }
): Promise<void> {
  if (!params.fromColumnId || !params.toColumnId || params.fromColumnId === params.toColumnId) {
    return;
  }

  let workflowId: string | null = null;
  if (params.workItemTypeId && UUID_REGEX.test(params.workItemTypeId)) {
    const tRes = await runWorkspacesQuery<{ workflow_id: string | null }>(
      client,
      'workflows.guard.type_wf',
      `SELECT workflow_id FROM ws_work_item_types WHERE type_id = $1 AND project_id = $2 LIMIT 1`,
      [params.workItemTypeId, params.projectId]
    );
    workflowId = tRes.rows[0]?.workflow_id ?? null;
  }

  const wfRes = workflowId
    ? await runWorkspacesQuery<{ workflow_id: string; enforce_transitions: boolean }>(
        client,
        'workflows.guard.wf_by_id',
        `SELECT workflow_id, enforce_transitions
           FROM ws_workflows
          WHERE workflow_id = $1 AND project_id = $2
          LIMIT 1`,
        [workflowId, params.projectId]
      )
    : await runWorkspacesQuery<{ workflow_id: string; enforce_transitions: boolean }>(
        client,
        'workflows.guard.default_wf',
        `SELECT workflow_id, enforce_transitions
           FROM ws_workflows
          WHERE project_id = $1
          ORDER BY is_default DESC, created_at ASC
          LIMIT 1`,
        [params.projectId]
      );

  const wf = wfRes.rows[0];
  if (!wf || !wf.enforce_transitions) {
    return;
  }

  const [transRes, colNamesRes] = await Promise.all([
    runWorkspacesQuery<{
      from_column_id: string;
      to_column_id: string;
      label: string;
      allowed_roles_json: ProjectRole[] | null;
      require_assignee: boolean;
      require_estimate: boolean;
      require_comment: boolean;
    }>(
      client,
      'workflows.guard.transitions',
      `SELECT from_column_id, to_column_id, label, allowed_roles_json,
              require_assignee, require_estimate, require_comment
         FROM ws_workflow_transitions
        WHERE workflow_id = $1`,
      [wf.workflow_id]
    ),
    runWorkspacesQuery<{ column_id: string; name: string }>(
      client,
      'workflows.guard.col_names',
      `SELECT column_id, name FROM ws_kanban_columns WHERE column_id = ANY($1::uuid[])`,
      [[params.fromColumnId, params.toColumnId]]
    ),
  ]);

  const colNameMap = new Map(colNamesRes.rows.map((c) => [c.column_id, c.name]));
  const rules: WorkflowTransitionRuleDto[] = transRes.rows.map((r) => ({
    fromColumnId: r.from_column_id,
    toColumnId: r.to_column_id,
    label: r.label,
    allowedRoles: Array.isArray(r.allowed_roles_json) ? r.allowed_roles_json : [],
    requireAssignee: Boolean(r.require_assignee),
    requireEstimate: Boolean(r.require_estimate),
    requireComment: Boolean(r.require_comment),
  }));

  const matchingRule = rules.find(
    (r) => r.fromColumnId === params.fromColumnId && r.toColumnId === params.toColumnId
  );

  let hasAssignee = params.hasAssignee;
  if (hasAssignee === undefined) {
    if (matchingRule?.requireAssignee && params.taskId) {
      const assRes = await runWorkspacesQuery<{ cnt: number }>(
        client,
        'workflows.guard.ass_cnt',
        `SELECT COUNT(*)::int AS cnt FROM ws_task_assignees WHERE task_id = $1`,
        [params.taskId]
      );
      hasAssignee = Number(assRes.rows[0]?.cnt ?? 0) > 0;
    } else {
      hasAssignee = true;
    }
  }

  let commentCount = params.commentCount;
  if (commentCount === undefined) {
    if (matchingRule?.requireComment && params.taskId) {
      const comRes = await runWorkspacesQuery<{ cnt: number }>(
        client,
        'workflows.guard.com_cnt',
        `SELECT COUNT(*)::int AS cnt FROM ws_task_comments WHERE task_id = $1`,
        [params.taskId]
      );
      commentCount = Number(comRes.rows[0]?.cnt ?? 0);
    } else {
      commentCount = 1;
    }
  }

  const check = evaluateWorkflowTransition({
    enforceTransitions: true,
    fromColumnId: params.fromColumnId,
    toColumnId: params.toColumnId,
    actorRole: params.actorRole,
    transitions: rules,
    hasAssignee,
    hasEstimate: params.hasEstimate,
    commentCount,
    fromColumnName: colNameMap.get(params.fromColumnId),
    toColumnName: colNameMap.get(params.toColumnId),
  });

  if (!check.allowed) {
    throw new WorkspacesPgError(422, check.code, check.message);
  }
}

export async function hydrateTaskTypeBadgesMap(
  typeIds: string[]
): Promise<Map<string, TaskTypeBadgeDto>> {
  const unique = Array.from(new Set(typeIds.filter((id) => UUID_REGEX.test(id))));
  const map = new Map<string, TaskTypeBadgeDto>();
  if (unique.length === 0) return map;

  const wsPool = getWorkspacesPgPool();
  const res = await runWorkspacesQuery<{
    type_id: string;
    type_key: string;
    name: string;
    icon: string;
    color: string;
    is_epic: boolean;
    workflow_id: string | null;
  }>(
    wsPool,
    'workflows.hydrate_type_badges',
    `SELECT type_id, type_key, name, icon, color, is_epic, workflow_id
       FROM ws_work_item_types
      WHERE type_id = ANY($1::uuid[])`,
    [unique]
  );

  for (const r of res.rows) {
    map.set(r.type_id, {
      typeId: r.type_id,
      typeKey: r.type_key,
      name: r.name,
      icon: r.icon,
      color: r.color,
      isEpic: Boolean(r.is_epic),
      workflowId: r.workflow_id ?? null,
    });
  }
  return map;
}

export function mapPropertyRowToDto(r: {
  property_id: string;
  type_id: string;
  project_id: string;
  prop_key: string;
  display_name: string;
  description: string;
  property_type: WorkItemPropertyType;
  options_json: unknown;
  is_required: boolean;
  is_active: boolean;
  position: number;
  created_at: Date | string;
  updated_at: Date | string;
}): WorkItemTypePropertyDto {
  return {
    propertyId: r.property_id,
    typeId: r.type_id,
    projectId: r.project_id,
    propKey: r.prop_key,
    displayName: r.display_name,
    description: r.description ?? '',
    propertyType: r.property_type,
    options: Array.isArray(r.options_json) ? r.options_json.map(String) : [],
    isRequired: Boolean(r.is_required),
    isActive: Boolean(r.is_active),
    position: Number(r.position ?? 0),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}
