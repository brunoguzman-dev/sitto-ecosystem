// ============================================================================
// SITTO WORKSPACES — SERVICIO TYPES & WORKFLOWS (TIPOS, PROPIEDADES Y FLUJOS)
// ============================================================================

import { generateUuidV7 } from '@/iam/crypto';
import {
  runWorkspacesQuery,
  withWorkspacesTx,
} from '@/modules/workspaces/workspaces-db';
import {
  assertUuid,
  sanitizeProjectColor,
  toIso,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-errors';
import type { ResolvedWorkspaceScope } from '@/modules/workspaces/workspaces-http';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  assertProjectAccess,
  ensureDefaultBoardForProjectTx,
  listMyProjects,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type {
  ProjectRole,
  StateGroup,
  TaskStatus,
  WorkflowTransitionRuleDto,
  WorkItemPropertyType,
} from '@/modules/workspaces/workspaces-rbac';
import {
  ensureDefaultTypesAndWorkflowTx,
  mapPropertyRowToDto,
  type WorkItemTypeDto,
  type WorkItemTypePropertyDto,
} from '@/modules/workspaces/workspaces-workflow-guard';

export type { WorkItemTypeDto, WorkItemTypePropertyDto };

export interface WorkflowTransitionDetailDto extends WorkflowTransitionRuleDto {
  transitionId: string;
  workflowId: string;
  projectId: string;
  fromColumnName: string;
  toColumnName: string;
}

export interface WorkflowDto {
  workflowId: string;
  projectId: string;
  name: string;
  description: string;
  isDefault: boolean;
  enforceTransitions: boolean;
  transitions: WorkflowTransitionDetailDto[];
  assignedTypeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowColumnSummaryDto {
  columnId: string;
  name: string;
  mappedStatus: TaskStatus;
  stateGroup: StateGroup;
  color: string;
  position: number;
}

export interface ProjectTypesAndWorkflowsDto {
  projectId: string;
  projectCode: string;
  projectName: string;
  canManage: boolean;
  columns: WorkflowColumnSummaryDto[];
  types: WorkItemTypeDto[];
  workflows: WorkflowDto[];
}

export interface WorkspaceTypesWorkflowsOverviewItemDto {
  projectId: string;
  projectCode: string;
  projectName: string;
  projectColor: string;
  canManage: boolean;
  typesCount: number;
  propertiesCount: number;
  workflowsCount: number;
  strictWorkflowsCount: number;
}

const VALID_PROPERTY_TYPES: ReadonlySet<WorkItemPropertyType> =
  new Set<WorkItemPropertyType>([
    'TEXT',
    'NUMBER',
    'SELECT',
    'MULTI_SELECT',
    'DATE',
    'BOOLEAN',
    'URL',
  ]);

const VALID_PROJECT_ROLES: ReadonlySet<ProjectRole> = new Set<ProjectRole>([
  'ADMIN',
  'LEAD',
  'EDITOR',
  'COLLABORATOR',
  'MEMBER',
  'VIEWER',
]);

function normalizeKeySlug(raw: string, prefix: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 2 ? cleaned : `${prefix}_${Math.floor(10 + Math.random() * 89)}`;
}

async function assertCanManageWorkflows(
  projectId: string,
  sittoAccountId: string
): Promise<{ projectId: string }> {
  const access = await assertProjectAccess(projectId, sittoAccountId);
  if (!access.permissions.canManageBoards && !access.permissions.canManageProject) {
    throw new WorkspacesPgError(
      403,
      'WORKFLOW_MANAGE_FORBIDDEN',
      'Solo Administradores, Líderes o Editores del proyecto pueden configurar Tipos y Flujos.'
    );
  }
  return { projectId: access.project.project_id };
}

export async function getProjectTypesAndWorkflows(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<ProjectTypesAndWorkflowsDto> {
  const access = await assertProjectAccess(params.projectId, params.sittoAccountId);
  const projectId = access.project.project_id;
  const wsPool = getWorkspacesPgPool();

  // Sembrar tablero, tipos y flujo por defecto si aún no existen
  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.ensure_seed',
    async (client) => {
      await ensureDefaultBoardForProjectTx(client, projectId, params.sittoAccountId);
      await ensureDefaultTypesAndWorkflowTx(client, projectId, params.sittoAccountId);
    }
  );

  const [colsRes, wfRes, transRes, typesRes, propsRes] = await Promise.all([
    runWorkspacesQuery<{
      column_id: string;
      name: string;
      mapped_status: TaskStatus;
      state_group: StateGroup;
      color: string;
      position: number;
    }>(
      wsPool,
      'workflows.get.cols',
      `SELECT c.column_id, c.name, c.mapped_status, c.state_group, c.color, c.position
         FROM ws_kanban_columns c
         JOIN ws_kanban_boards b ON b.board_id = c.board_id
        WHERE c.project_id = $1
        ORDER BY b.is_default DESC, c.position ASC, c.created_at ASC`,
      [projectId]
    ),
    runWorkspacesQuery<{
      workflow_id: string;
      project_id: string;
      name: string;
      description: string;
      is_default: boolean;
      enforce_transitions: boolean;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      wsPool,
      'workflows.get.wfs',
      `SELECT workflow_id, project_id, name, description, is_default, enforce_transitions, created_at, updated_at
         FROM ws_workflows
        WHERE project_id = $1
        ORDER BY is_default DESC, created_at ASC`,
      [projectId]
    ),
    runWorkspacesQuery<{
      transition_id: string;
      workflow_id: string;
      project_id: string;
      from_column_id: string;
      to_column_id: string;
      label: string;
      allowed_roles_json: ProjectRole[] | null;
      require_assignee: boolean;
      require_estimate: boolean;
      require_comment: boolean;
    }>(
      wsPool,
      'workflows.get.transitions',
      `SELECT transition_id, workflow_id, project_id, from_column_id, to_column_id,
              label, allowed_roles_json, require_assignee, require_estimate, require_comment
         FROM ws_workflow_transitions
        WHERE project_id = $1
        ORDER BY created_at ASC`,
      [projectId]
    ),
    runWorkspacesQuery<{
      type_id: string;
      project_id: string;
      type_key: string;
      name: string;
      description: string;
      icon: string;
      color: string;
      is_default: boolean;
      is_epic: boolean;
      is_active: boolean;
      workflow_id: string | null;
      position: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      wsPool,
      'workflows.get.types',
      `SELECT type_id, project_id, type_key, name, description, icon, color,
              is_default, is_epic, is_active, workflow_id, position, created_at, updated_at
         FROM ws_work_item_types
        WHERE project_id = $1
        ORDER BY is_default DESC, position ASC, created_at ASC`,
      [projectId]
    ),
    runWorkspacesQuery<{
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
    }>(
      wsPool,
      'workflows.get.props',
      `SELECT property_id, type_id, project_id, prop_key, display_name, description,
              property_type, options_json, is_required, is_active, position, created_at, updated_at
         FROM ws_work_item_type_properties
        WHERE project_id = $1
        ORDER BY position ASC, created_at ASC`,
      [projectId]
    ),
  ]);

  const colMap = new Map(colsRes.rows.map((c) => [c.column_id, c]));
  const wfMap = new Map(wfRes.rows.map((w) => [w.workflow_id, w]));

  const propsByType = new Map<string, WorkItemTypePropertyDto[]>();
  for (const r of propsRes.rows) {
    const list = propsByType.get(r.type_id) ?? [];
    list.push(mapPropertyRowToDto(r));
    propsByType.set(r.type_id, list);
  }

  const assignedCountByWf = new Map<string, number>();
  for (const t of typesRes.rows) {
    if (t.workflow_id) {
      assignedCountByWf.set(t.workflow_id, (assignedCountByWf.get(t.workflow_id) ?? 0) + 1);
    }
  }

  const transitionsByWf = new Map<string, WorkflowTransitionDetailDto[]>();
  for (const tr of transRes.rows) {
    const list = transitionsByWf.get(tr.workflow_id) ?? [];
    list.push({
      transitionId: tr.transition_id,
      workflowId: tr.workflow_id,
      projectId: tr.project_id,
      fromColumnId: tr.from_column_id,
      toColumnId: tr.to_column_id,
      fromColumnName: colMap.get(tr.from_column_id)?.name ?? 'Columna',
      toColumnName: colMap.get(tr.to_column_id)?.name ?? 'Columna',
      label: tr.label ?? '',
      allowedRoles: Array.isArray(tr.allowed_roles_json) ? tr.allowed_roles_json : [],
      requireAssignee: Boolean(tr.require_assignee),
      requireEstimate: Boolean(tr.require_estimate),
      requireComment: Boolean(tr.require_comment),
    });
    transitionsByWf.set(tr.workflow_id, list);
  }

  return {
    projectId,
    projectCode: access.project.code,
    projectName: access.project.name,
    canManage: access.permissions.canManageBoards || access.permissions.canManageProject,
    columns: colsRes.rows.map((c) => ({
      columnId: c.column_id,
      name: c.name,
      mappedStatus: c.mapped_status,
      stateGroup: c.state_group,
      color: c.color,
      position: Number(c.position ?? 0),
    })),
    types: typesRes.rows.map((t) => ({
      typeId: t.type_id,
      projectId: t.project_id,
      typeKey: t.type_key,
      name: t.name,
      description: t.description ?? '',
      icon: t.icon ?? 'check-square',
      color: t.color ?? '#6E8B14',
      isDefault: Boolean(t.is_default),
      isEpic: Boolean(t.is_epic),
      isActive: Boolean(t.is_active),
      workflowId: t.workflow_id ?? null,
      workflowName: t.workflow_id ? wfMap.get(t.workflow_id)?.name ?? null : null,
      position: Number(t.position ?? 0),
      properties: propsByType.get(t.type_id) ?? [],
      createdAt: toIso(t.created_at),
      updatedAt: toIso(t.updated_at),
    })),
    workflows: wfRes.rows.map((w) => ({
      workflowId: w.workflow_id,
      projectId: w.project_id,
      name: w.name,
      description: w.description ?? '',
      isDefault: Boolean(w.is_default),
      enforceTransitions: Boolean(w.enforce_transitions),
      transitions: transitionsByWf.get(w.workflow_id) ?? [],
      assignedTypeCount: assignedCountByWf.get(w.workflow_id) ?? 0,
      createdAt: toIso(w.created_at),
      updatedAt: toIso(w.updated_at),
    })),
  };
}

export async function createWorkItemType(params: {
  projectId: string;
  sittoAccountId: string;
  name: string;
  typeKey?: string;
  description?: string;
  icon?: string;
  color?: string;
  isDefault?: boolean;
  isEpic?: boolean;
  workflowId?: string | null;
}): Promise<WorkItemTypeDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const name = String(params.name ?? '').trim().slice(0, 80);
  if (name.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_TYPE_NAME', 'El nombre del tipo debe tener al menos 2 caracteres.');
  }
  const typeKey = normalizeKeySlug(params.typeKey || name, 'TYPE');
  const description = String(params.description ?? '').trim().slice(0, 240);
  const icon = String(params.icon ?? 'check-square').trim().slice(0, 32) || 'check-square';
  const color = sanitizeProjectColor(params.color);
  const typeId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.create_type',
    async (client) => {
      const { defaultWorkflowId } = await ensureDefaultTypesAndWorkflowTx(
        client,
        projectId,
        params.sittoAccountId
      );

      let wfId = defaultWorkflowId;
      if (params.workflowId) {
        const cleanWf = assertUuid(params.workflowId, 'workflowId');
        const wfCheck = await client.query(
          `SELECT 1 FROM ws_workflows WHERE workflow_id = $1 AND project_id = $2`,
          [cleanWf, projectId]
        );
        if (wfCheck.rows.length === 0) {
          throw new WorkspacesPgError(422, 'WORKFLOW_NOT_FOUND', 'El flujo seleccionado no pertenece a este proyecto.');
        }
        wfId = cleanWf;
      }

      const dup = await client.query(
        `SELECT 1 FROM ws_work_item_types WHERE project_id = $1 AND LOWER(type_key) = LOWER($2) LIMIT 1`,
        [projectId, typeKey]
      );
      if (dup.rows.length > 0) {
        throw new WorkspacesPgError(409, 'TYPE_KEY_EXISTS', `Ya existe un tipo con clave "${typeKey}" en este proyecto.`);
      }

      if (params.isDefault) {
        await client.query(`UPDATE ws_work_item_types SET is_default = FALSE WHERE project_id = $1`, [projectId]);
      }

      const posRes = await client.query<{ max_pos: number | null }>(
        `SELECT MAX(position)::int AS max_pos FROM ws_work_item_types WHERE project_id = $1`,
        [projectId]
      );
      const nextPos = Number(posRes.rows[0]?.max_pos ?? -1) + 1;

      await client.query(
        `INSERT INTO ws_work_item_types (
           type_id, project_id, type_key, name, description, icon, color,
           is_default, is_epic, is_active, workflow_id, position, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10, $11, $12)`,
        [
          typeId,
          projectId,
          typeKey,
          name,
          description,
          icon,
          color,
          Boolean(params.isDefault),
          Boolean(params.isEpic),
          wfId,
          nextPos,
          params.sittoAccountId,
        ]
      );
    }
  );

  const full = await getProjectTypesAndWorkflows({ projectId, sittoAccountId: params.sittoAccountId });
  const created = full.types.find((t) => t.typeId === typeId);
  if (!created) throw new WorkspacesPgError(500, 'TYPE_CREATE_FAILED', 'No se pudo cargar el tipo creado.');
  return created;
}

export async function updateWorkItemType(params: {
  projectId: string;
  typeId: string;
  sittoAccountId: string;
  name?: string;
  description?: string;
  icon?: string;
  color?: string;
  isDefault?: boolean;
  isEpic?: boolean;
  isActive?: boolean;
  workflowId?: string | null;
}): Promise<WorkItemTypeDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const typeId = assertUuid(params.typeId, 'typeId');

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.update_type',
    async (client) => {
      const curRes = await client.query<{
        type_id: string;
        name: string;
        description: string;
        icon: string;
        color: string;
        is_default: boolean;
        is_epic: boolean;
        is_active: boolean;
        workflow_id: string | null;
      }>(
        `SELECT type_id, name, description, icon, color, is_default, is_epic, is_active, workflow_id
           FROM ws_work_item_types
          WHERE type_id = $1 AND project_id = $2
          LIMIT 1
          FOR UPDATE`,
        [typeId, projectId]
      );
      if (curRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'TYPE_NOT_FOUND', 'Tipo de elemento no encontrado.');
      }
      const cur = curRes.rows[0];

      const nextName = params.name !== undefined ? String(params.name).trim().slice(0, 80) : cur.name;
      if (nextName.length < 2) {
        throw new WorkspacesPgError(422, 'INVALID_TYPE_NAME', 'El nombre del tipo debe tener al menos 2 caracteres.');
      }
      const nextDesc = params.description !== undefined ? String(params.description).trim().slice(0, 240) : cur.description;
      const nextIcon = params.icon !== undefined ? String(params.icon).trim().slice(0, 32) || cur.icon : cur.icon;
      const nextColor = params.color !== undefined ? sanitizeProjectColor(params.color) : cur.color;
      const nextDefault = params.isDefault !== undefined ? Boolean(params.isDefault) : cur.is_default;
      const nextEpic = params.isEpic !== undefined ? Boolean(params.isEpic) : cur.is_epic;
      const nextActive = params.isActive !== undefined ? Boolean(params.isActive) : cur.is_active;

      if (!nextActive) {
        const activeCnt = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM ws_work_item_types WHERE project_id = $1 AND is_active = TRUE AND type_id <> $2`,
          [projectId, typeId]
        );
        if (Number(activeCnt.rows[0]?.cnt ?? 0) === 0) {
          throw new WorkspacesPgError(422, 'LAST_ACTIVE_TYPE', 'El proyecto debe conservar al menos un tipo de elemento activo.');
        }
      }

      let nextWfId = cur.workflow_id;
      if (params.workflowId !== undefined) {
        if (params.workflowId === null || params.workflowId === '') {
          nextWfId = null;
        } else {
          const cleanWf = assertUuid(params.workflowId, 'workflowId');
          const wfCheck = await client.query(
            `SELECT 1 FROM ws_workflows WHERE workflow_id = $1 AND project_id = $2`,
            [cleanWf, projectId]
          );
          if (wfCheck.rows.length === 0) {
            throw new WorkspacesPgError(422, 'WORKFLOW_NOT_FOUND', 'Flujo inválido para este proyecto.');
          }
          nextWfId = cleanWf;
        }
      }

      if (nextDefault) {
        await client.query(`UPDATE ws_work_item_types SET is_default = FALSE WHERE project_id = $1 AND type_id <> $2`, [projectId, typeId]);
      }

      await client.query(
        `UPDATE ws_work_item_types
            SET name = $2, description = $3, icon = $4, color = $5,
                is_default = $6, is_epic = $7, is_active = $8, workflow_id = $9, updated_at = NOW()
          WHERE type_id = $1`,
        [typeId, nextName, nextDesc, nextIcon, nextColor, nextDefault, nextEpic, nextActive, nextWfId]
      );
    }
  );

  const full = await getProjectTypesAndWorkflows({ projectId, sittoAccountId: params.sittoAccountId });
  const updated = full.types.find((t) => t.typeId === typeId);
  if (!updated) throw new WorkspacesPgError(404, 'TYPE_NOT_FOUND', 'Tipo no encontrado tras actualizar.');
  return updated;
}

export async function deleteWorkItemType(params: {
  projectId: string;
  typeId: string;
  sittoAccountId: string;
}): Promise<void> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const typeId = assertUuid(params.typeId, 'typeId');

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.delete_type',
    async (client) => {
      const cntRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM ws_work_item_types WHERE project_id = $1`,
        [projectId]
      );
      if (Number(cntRes.rows[0]?.cnt ?? 0) <= 1) {
        throw new WorkspacesPgError(422, 'CANNOT_DELETE_LAST_TYPE', 'No puedes eliminar el único tipo de elemento del proyecto.');
      }
      const del = await client.query<{ is_default: boolean }>(
        `DELETE FROM ws_work_item_types WHERE type_id = $1 AND project_id = $2 RETURNING is_default`,
        [typeId, projectId]
      );
      if (del.rows.length === 0) {
        throw new WorkspacesPgError(404, 'TYPE_NOT_FOUND', 'Tipo de elemento no encontrado.');
      }
      if (del.rows[0].is_default) {
        await client.query(
          `UPDATE ws_work_item_types
              SET is_default = TRUE
            WHERE type_id = (
              SELECT type_id FROM ws_work_item_types WHERE project_id = $1 ORDER BY position ASC LIMIT 1
            )`,
          [projectId]
        );
      }
    }
  );
}

export async function createWorkItemTypeProperty(params: {
  projectId: string;
  typeId: string;
  sittoAccountId: string;
  displayName: string;
  propKey?: string;
  description?: string;
  propertyType: WorkItemPropertyType;
  options?: string[];
  isRequired?: boolean;
}): Promise<WorkItemTypePropertyDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const typeId = assertUuid(params.typeId, 'typeId');
  const displayName = String(params.displayName ?? '').trim().slice(0, 80);
  if (displayName.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_PROPERTY_NAME', 'El nombre de la propiedad debe tener al menos 2 caracteres.');
  }
  if (!VALID_PROPERTY_TYPES.has(params.propertyType)) {
    throw new WorkspacesPgError(422, 'INVALID_PROPERTY_TYPE', 'Tipo de propiedad inválido.');
  }

  const propKey = normalizeKeySlug(params.propKey || displayName, 'prop').toLowerCase();
  const options = Array.isArray(params.options)
    ? Array.from(new Set(params.options.map((o) => String(o).trim()).filter(Boolean))).slice(0, 30)
    : [];
  const propertyId = generateUuidV7();

  const row = await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.create_property',
    async (client) => {
      const tCheck = await client.query(
        `SELECT 1 FROM ws_work_item_types WHERE type_id = $1 AND project_id = $2`,
        [typeId, projectId]
      );
      if (tCheck.rows.length === 0) {
        throw new WorkspacesPgError(404, 'TYPE_NOT_FOUND', 'Tipo de elemento no encontrado.');
      }
      const dup = await client.query(
        `SELECT 1 FROM ws_work_item_type_properties WHERE type_id = $1 AND LOWER(prop_key) = LOWER($2)`,
        [typeId, propKey]
      );
      if (dup.rows.length > 0) {
        throw new WorkspacesPgError(409, 'PROPERTY_KEY_EXISTS', `Ya existe la propiedad "${propKey}" en este tipo.`);
      }

      const posRes = await client.query<{ max_pos: number | null }>(
        `SELECT MAX(position)::int AS max_pos FROM ws_work_item_type_properties WHERE type_id = $1`,
        [typeId]
      );
      const nextPos = Number(posRes.rows[0]?.max_pos ?? -1) + 1;

      const ins = await client.query<{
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
        created_at: Date;
        updated_at: Date;
      }>(
        `INSERT INTO ws_work_item_type_properties (
           property_id, type_id, project_id, prop_key, display_name, description,
           property_type, options_json, is_required, is_active, position
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, TRUE, $10)
         RETURNING *`,
        [
          propertyId,
          typeId,
          projectId,
          propKey,
          displayName,
          String(params.description ?? '').trim().slice(0, 200),
          params.propertyType,
          JSON.stringify(options),
          Boolean(params.isRequired),
          nextPos,
        ]
      );
      return ins.rows[0];
    }
  );

  return mapPropertyRowToDto(row);
}

export async function updateWorkItemTypeProperty(params: {
  projectId: string;
  typeId: string;
  propertyId: string;
  sittoAccountId: string;
  displayName?: string;
  description?: string;
  options?: string[];
  isRequired?: boolean;
  isActive?: boolean;
}): Promise<WorkItemTypePropertyDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const typeId = assertUuid(params.typeId, 'typeId');
  const propertyId = assertUuid(params.propertyId, 'propertyId');
  const wsPool = getWorkspacesPgPool();

  const curRes = await wsPool.query<{
    property_id: string;
    display_name: string;
    description: string;
    options_json: unknown;
    is_required: boolean;
    is_active: boolean;
  }>(
    `SELECT property_id, display_name, description, options_json, is_required, is_active
       FROM ws_work_item_type_properties
      WHERE property_id = $1 AND type_id = $2 AND project_id = $3 LIMIT 1`,
    [propertyId, typeId, projectId]
  );
  if (curRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'PROPERTY_NOT_FOUND', 'Propiedad no encontrada.');
  }
  const cur = curRes.rows[0];
  const nextName = params.displayName !== undefined ? String(params.displayName).trim().slice(0, 80) : cur.display_name;
  if (nextName.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_PROPERTY_NAME', 'Nombre de propiedad inválido.');
  }
  const nextDesc = params.description !== undefined ? String(params.description).trim().slice(0, 200) : cur.description;
  const nextOpts =
    params.options !== undefined
      ? Array.from(new Set(params.options.map((o) => String(o).trim()).filter(Boolean))).slice(0, 30)
      : Array.isArray(cur.options_json)
      ? cur.options_json.map(String)
      : [];

  const upd = await wsPool.query(
    `UPDATE ws_work_item_type_properties
        SET display_name = $2, description = $3, options_json = $4::jsonb,
            is_required = $5, is_active = $6, updated_at = NOW()
      WHERE property_id = $1
      RETURNING *`,
    [
      propertyId,
      nextName,
      nextDesc,
      JSON.stringify(nextOpts),
      params.isRequired !== undefined ? Boolean(params.isRequired) : cur.is_required,
      params.isActive !== undefined ? Boolean(params.isActive) : cur.is_active,
    ]
  );
  return mapPropertyRowToDto(upd.rows[0]);
}

export async function deleteWorkItemTypeProperty(params: {
  projectId: string;
  typeId: string;
  propertyId: string;
  sittoAccountId: string;
}): Promise<void> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const typeId = assertUuid(params.typeId, 'typeId');
  const propertyId = assertUuid(params.propertyId, 'propertyId');

  const del = await getWorkspacesPgPool().query(
    `DELETE FROM ws_work_item_type_properties WHERE property_id = $1 AND type_id = $2 AND project_id = $3`,
    [propertyId, typeId, projectId]
  );
  if ((del.rowCount ?? 0) === 0) {
    throw new WorkspacesPgError(404, 'PROPERTY_NOT_FOUND', 'Propiedad no encontrada.');
  }
}

export async function createWorkflow(params: {
  projectId: string;
  sittoAccountId: string;
  name: string;
  description?: string;
  enforceTransitions?: boolean;
  isDefault?: boolean;
}): Promise<WorkflowDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const name = String(params.name ?? '').trim().slice(0, 100);
  if (name.length < 2) {
    throw new WorkspacesPgError(422, 'INVALID_WORKFLOW_NAME', 'El nombre del flujo debe tener al menos 2 caracteres.');
  }
  const workflowId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.create_wf',
    async (client) => {
      if (params.isDefault) {
        await client.query(`UPDATE ws_workflows SET is_default = FALSE WHERE project_id = $1`, [projectId]);
      }
      await client.query(
        `INSERT INTO ws_workflows (
           workflow_id, project_id, name, description, is_default, enforce_transitions, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          workflowId,
          projectId,
          name,
          String(params.description ?? '').trim().slice(0, 240),
          Boolean(params.isDefault),
          Boolean(params.enforceTransitions),
          params.sittoAccountId,
        ]
      );
    }
  );

  const full = await getProjectTypesAndWorkflows({ projectId, sittoAccountId: params.sittoAccountId });
  const created = full.workflows.find((w) => w.workflowId === workflowId);
  if (!created) throw new WorkspacesPgError(500, 'WORKFLOW_CREATE_FAILED', 'No se pudo cargar el flujo creado.');
  return created;
}

export async function updateWorkflow(params: {
  projectId: string;
  workflowId: string;
  sittoAccountId: string;
  name?: string;
  description?: string;
  enforceTransitions?: boolean;
  isDefault?: boolean;
}): Promise<WorkflowDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const workflowId = assertUuid(params.workflowId, 'workflowId');

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.update_wf',
    async (client) => {
      const curRes = await client.query<{
        name: string;
        description: string;
        enforce_transitions: boolean;
        is_default: boolean;
      }>(
        `SELECT name, description, enforce_transitions, is_default
           FROM ws_workflows WHERE workflow_id = $1 AND project_id = $2 LIMIT 1 FOR UPDATE`,
        [workflowId, projectId]
      );
      if (curRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'WORKFLOW_NOT_FOUND', 'Flujo de trabajo no encontrado.');
      }
      const cur = curRes.rows[0];
      const nextName = params.name !== undefined ? String(params.name).trim().slice(0, 100) : cur.name;
      if (nextName.length < 2) {
        throw new WorkspacesPgError(422, 'INVALID_WORKFLOW_NAME', 'Nombre de flujo inválido.');
      }
      const nextDefault = params.isDefault !== undefined ? Boolean(params.isDefault) : cur.is_default;
      if (nextDefault) {
        await client.query(`UPDATE ws_workflows SET is_default = FALSE WHERE project_id = $1 AND workflow_id <> $2`, [projectId, workflowId]);
      }
      await client.query(
        `UPDATE ws_workflows
            SET name = $2, description = $3, enforce_transitions = $4, is_default = $5, updated_at = NOW()
          WHERE workflow_id = $1`,
        [
          workflowId,
          nextName,
          params.description !== undefined ? String(params.description).trim().slice(0, 240) : cur.description,
          params.enforceTransitions !== undefined ? Boolean(params.enforceTransitions) : cur.enforce_transitions,
          nextDefault,
        ]
      );
    }
  );

  const full = await getProjectTypesAndWorkflows({ projectId, sittoAccountId: params.sittoAccountId });
  const updated = full.workflows.find((w) => w.workflowId === workflowId);
  if (!updated) throw new WorkspacesPgError(404, 'WORKFLOW_NOT_FOUND', 'Flujo no encontrado.');
  return updated;
}

export async function deleteWorkflow(params: {
  projectId: string;
  workflowId: string;
  sittoAccountId: string;
}): Promise<void> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const workflowId = assertUuid(params.workflowId, 'workflowId');

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.delete_wf',
    async (client) => {
      const cntRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM ws_workflows WHERE project_id = $1`,
        [projectId]
      );
      if (Number(cntRes.rows[0]?.cnt ?? 0) <= 1) {
        throw new WorkspacesPgError(422, 'CANNOT_DELETE_LAST_WORKFLOW', 'El proyecto debe conservar al menos un flujo de trabajo.');
      }
      const del = await client.query<{ is_default: boolean }>(
        `DELETE FROM ws_workflows WHERE workflow_id = $1 AND project_id = $2 RETURNING is_default`,
        [workflowId, projectId]
      );
      if (del.rows.length === 0) {
        throw new WorkspacesPgError(404, 'WORKFLOW_NOT_FOUND', 'Flujo no encontrado.');
      }
      if (del.rows[0].is_default) {
        await client.query(
          `UPDATE ws_workflows SET is_default = TRUE
            WHERE workflow_id = (SELECT workflow_id FROM ws_workflows WHERE project_id = $1 ORDER BY created_at ASC LIMIT 1)`,
          [projectId]
        );
      }
    }
  );
}

export async function saveWorkflowTransitions(params: {
  projectId: string;
  workflowId: string;
  sittoAccountId: string;
  transitions: Array<{
    fromColumnId: string;
    toColumnId: string;
    label?: string;
    allowedRoles?: ProjectRole[];
    requireAssignee?: boolean;
    requireEstimate?: boolean;
    requireComment?: boolean;
  }>;
}): Promise<WorkflowDto> {
  const { projectId } = await assertCanManageWorkflows(params.projectId, params.sittoAccountId);
  const workflowId = assertUuid(params.workflowId, 'workflowId');

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'workflows.save_transitions',
    async (client) => {
      const wfCheck = await client.query(
        `SELECT 1 FROM ws_workflows WHERE workflow_id = $1 AND project_id = $2 FOR UPDATE`,
        [workflowId, projectId]
      );
      if (wfCheck.rows.length === 0) {
        throw new WorkspacesPgError(404, 'WORKFLOW_NOT_FOUND', 'Flujo no encontrado.');
      }

      const colsRes = await client.query<{ column_id: string }>(
        `SELECT column_id FROM ws_kanban_columns WHERE project_id = $1`,
        [projectId]
      );
      const validCols = new Set(colsRes.rows.map((c) => c.column_id));

      await client.query(`DELETE FROM ws_workflow_transitions WHERE workflow_id = $1`, [workflowId]);

      const seenPairs = new Set<string>();
      for (const tr of params.transitions ?? []) {
        const fromId = assertUuid(String(tr.fromColumnId ?? ''), 'fromColumnId');
        const toId = assertUuid(String(tr.toColumnId ?? ''), 'toColumnId');
        if (fromId === toId) continue;
        if (!validCols.has(fromId) || !validCols.has(toId)) {
          throw new WorkspacesPgError(422, 'INVALID_TRANSITION_COLUMN', 'Las columnas de la transición no pertenecen a este proyecto.');
        }
        const pairKey = `${fromId}->${toId}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        const roles = Array.isArray(tr.allowedRoles)
          ? tr.allowedRoles.filter((r): r is ProjectRole => VALID_PROJECT_ROLES.has(r))
          : (['ADMIN', 'LEAD', 'EDITOR', 'COLLABORATOR', 'MEMBER'] as ProjectRole[]);

        await client.query(
          `INSERT INTO ws_workflow_transitions (
             transition_id, workflow_id, project_id, from_column_id, to_column_id,
             label, allowed_roles_json, require_assignee, require_estimate, require_comment
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
          [
            generateUuidV7(),
            workflowId,
            projectId,
            fromId,
            toId,
            String(tr.label ?? '').trim().slice(0, 80),
            JSON.stringify(roles.length > 0 ? roles : ['ADMIN', 'LEAD', 'EDITOR', 'COLLABORATOR', 'MEMBER']),
            Boolean(tr.requireAssignee),
            Boolean(tr.requireEstimate),
            Boolean(tr.requireComment),
          ]
        );
      }

      await client.query(`UPDATE ws_workflows SET updated_at = NOW() WHERE workflow_id = $1`, [workflowId]);
    }
  );

  const full = await getProjectTypesAndWorkflows({ projectId, sittoAccountId: params.sittoAccountId });
  const wf = full.workflows.find((w) => w.workflowId === workflowId);
  if (!wf) throw new WorkspacesPgError(404, 'WORKFLOW_NOT_FOUND', 'Flujo no encontrado.');
  return wf;
}

export async function listWorkspaceTypesWorkflowsOverview(params: {
  sittoAccountId: string;
  scope?: ResolvedWorkspaceScope;
}): Promise<WorkspaceTypesWorkflowsOverviewItemDto[]> {
  await ensureWorkspacesPgSchema();
  const projects = await listMyProjects(params.sittoAccountId, {
    orgId: params.scope?.mode === 'ORG' ? params.scope.orgId : undefined,
    limit: 50,
  });
  const scoped =
    params.scope?.mode === 'PERSONAL'
      ? projects.filter((p) => !p.orgId)
      : projects;

  if (scoped.length === 0) return [];
  const ids = scoped.map((p) => p.projectId);
  const wsPool = getWorkspacesPgPool();

  const [tCounts, pCounts, wCounts] = await Promise.all([
    wsPool.query<{ project_id: string; cnt: number }>(
      `SELECT project_id, COUNT(*)::int AS cnt FROM ws_work_item_types WHERE project_id = ANY($1::uuid[]) AND is_active = TRUE GROUP BY project_id`,
      [ids]
    ),
    wsPool.query<{ project_id: string; cnt: number }>(
      `SELECT project_id, COUNT(*)::int AS cnt FROM ws_work_item_type_properties WHERE project_id = ANY($1::uuid[]) AND is_active = TRUE GROUP BY project_id`,
      [ids]
    ),
    wsPool.query<{ project_id: string; total: number; strict_cnt: number }>(
      `SELECT project_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE enforce_transitions = TRUE)::int AS strict_cnt
         FROM ws_workflows WHERE project_id = ANY($1::uuid[]) GROUP BY project_id`,
      [ids]
    ),
  ]);

  const tMap = new Map(tCounts.rows.map((r) => [r.project_id, Number(r.cnt)]));
  const pMap = new Map(pCounts.rows.map((r) => [r.project_id, Number(r.cnt)]));
  const wMap = new Map(wCounts.rows.map((r) => [r.project_id, r]));

  return scoped.map((p) => ({
    projectId: p.projectId,
    projectCode: p.code,
    projectName: p.name,
    projectColor: p.color,
    canManage: p.permissions.canManageBoards || p.permissions.canManageProject,
    typesCount: tMap.get(p.projectId) ?? 4,
    propertiesCount: pMap.get(p.projectId) ?? 0,
    workflowsCount: Number(wMap.get(p.projectId)?.total ?? 1),
    strictWorkflowsCount: Number(wMap.get(p.projectId)?.strict_cnt ?? 0),
  }));
}
