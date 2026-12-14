// ============================================================================
// SITTO WORKSPACES — ETIQUETAS ESTRUCTURADAS Y VISTAS GUARDADAS POR PROYECTO
// ============================================================================

import { generateUuidV7 } from '@/iam/crypto';
import { TEXT_LIMITS } from '@/lib/text-limits';
import {
  runWorkspacesQuery,
  withWorkspacesTx,
} from '@/modules/workspaces/workspaces-db';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  assertProjectAccess,
  assertUuid,
  sanitizeProjectColor,
  toIso,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export type SavedViewLayout = 'KANBAN' | 'LISTA' | 'TABLA' | 'CRONOGRAMA';
export type SavedViewGroupBy =
  | 'STATUS'
  | 'STATE_GROUP'
  | 'PRIORITY'
  | 'ASSIGNEE'
  | 'NONE';
export type SavedViewSubGroupBy = 'NONE' | 'PRIORITY' | 'ASSIGNEE';
export type SavedViewVisibility = 'PRIVATE' | 'PROJECT';

export interface ProjectLabelDto {
  labelId: string;
  projectId: string;
  name: string;
  color: string;
  description: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavedViewDto {
  viewId: string;
  projectId: string;
  ownerAccountId: string;
  name: string;
  description: string;
  layout: SavedViewLayout;
  groupBy: SavedViewGroupBy;
  subGroupBy: SavedViewSubGroupBy;
  filters: Record<string, unknown>;
  displayProps: Record<string, unknown>;
  visibility: SavedViewVisibility;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

const VALID_LAYOUTS = new Set<SavedViewLayout>([
  'KANBAN',
  'LISTA',
  'TABLA',
  'CRONOGRAMA',
]);
const VALID_GROUP_BY = new Set<SavedViewGroupBy>([
  'STATUS',
  'STATE_GROUP',
  'PRIORITY',
  'ASSIGNEE',
  'NONE',
]);
const VALID_SUB_GROUP_BY = new Set<SavedViewSubGroupBy>([
  'NONE',
  'PRIORITY',
  'ASSIGNEE',
]);

export async function listProjectLabels(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<ProjectLabelDto[]> {
  await ensureWorkspacesPgSchema();
  const { project } = await assertProjectAccess(
    params.projectId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();

  const res = await runWorkspacesQuery<{
    label_id: string;
    project_id: string;
    name: string;
    color: string;
    description: string;
    sort_order: number;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    wsPool,
    'labels.list_by_project',
    `SELECT label_id, project_id, name, color, description, sort_order, created_at, updated_at
       FROM ws_project_labels
      WHERE project_id = $1
      ORDER BY sort_order ASC, LOWER(name) ASC
      LIMIT 100`,
    [project.project_id]
  );

  return res.rows.map((r) => ({
    labelId: r.label_id,
    projectId: r.project_id,
    name: r.name,
    color: r.color,
    description: r.description ?? '',
    sortOrder: Number(r.sort_order ?? 65535),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  }));
}

export async function createProjectLabel(params: {
  projectId: string;
  sittoAccountId: string;
  name: string;
  color?: string;
  description?: string;
}): Promise<ProjectLabelDto> {
  await ensureWorkspacesPgSchema();
  const cleanName = String(params.name ?? '').trim().slice(0, TEXT_LIMITS.LABEL_NAME_MAX);
  if (cleanName.length < 1) {
    throw new WorkspacesPgError(
      422,
      'INVALID_LABEL_NAME',
      'El nombre de la etiqueta es obligatorio.'
    );
  }
  const color = sanitizeProjectColor(params.color);
  const desc = String(params.description ?? '').trim().slice(0, 200);
  const labelId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'labels.create',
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

      const dup = await runWorkspacesQuery<{ label_id: string }>(
        client,
        'labels.check_dup',
        `SELECT label_id FROM ws_project_labels WHERE project_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
        [access.project.project_id, cleanName]
      );
      if (dup.rows.length > 0) {
        throw new WorkspacesPgError(
          409,
          'LABEL_ALREADY_EXISTS',
          `Ya existe la etiqueta "${cleanName}" en este proyecto.`
        );
      }

      await runWorkspacesQuery(
        client,
        'labels.insert',
        `INSERT INTO ws_project_labels (
           label_id, project_id, name, color, description, sort_order
         ) VALUES (
           $1, $2, $3, $4, $5,
           (SELECT COALESCE(MAX(sort_order), 0) + 65535.0 FROM ws_project_labels WHERE project_id = $2)
         )`,
        [labelId, access.project.project_id, cleanName, color, desc]
      );
    }
  );

  const labels = await listProjectLabels({
    projectId: params.projectId,
    sittoAccountId: params.sittoAccountId,
  });
  const created = labels.find((l) => l.labelId === labelId);
  if (!created) {
    throw new WorkspacesPgError(
      500,
      'LABEL_LOAD_FAILED',
      'No se pudo recuperar la etiqueta creada.'
    );
  }
  return created;
}

export async function updateProjectLabel(params: {
  projectId: string;
  labelId: string;
  sittoAccountId: string;
  name?: string;
  color?: string;
  description?: string;
}): Promise<ProjectLabelDto> {
  const validLabelId = assertUuid(params.labelId, 'labelId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'labels.update',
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

      const curRes = await runWorkspacesQuery<{
        label_id: string;
        name: string;
        color: string;
        description: string;
      }>(
        client,
        'labels.lock',
        `SELECT label_id, name, color, description
           FROM ws_project_labels
          WHERE label_id = $1 AND project_id = $2
          FOR UPDATE`,
        [validLabelId, access.project.project_id]
      );
      if (curRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'LABEL_NOT_FOUND', 'Etiqueta no encontrada.');
      }
      const cur = curRes.rows[0];
      const nextName =
        params.name !== undefined ? String(params.name).trim().slice(0, 80) : cur.name;
      if (!nextName) {
        throw new WorkspacesPgError(
          422,
          'INVALID_LABEL_NAME',
          'El nombre de la etiqueta no puede quedar vacío.'
        );
      }
      const nextColor =
        params.color !== undefined ? sanitizeProjectColor(params.color) : cur.color;
      const nextDesc =
        params.description !== undefined
          ? String(params.description).trim().slice(0, 200)
          : cur.description;

      await runWorkspacesQuery(
        client,
        'labels.save',
        `UPDATE ws_project_labels
            SET name = $2, color = $3, description = $4, updated_at = NOW()
          WHERE label_id = $1`,
        [validLabelId, nextName, nextColor, nextDesc]
      );
    }
  );

  const labels = await listProjectLabels({
    projectId: params.projectId,
    sittoAccountId: params.sittoAccountId,
  });
  const updated = labels.find((l) => l.labelId === validLabelId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'LABEL_NOT_FOUND', 'Etiqueta no encontrada.');
  }
  return updated;
}

export async function deleteProjectLabel(params: {
  projectId: string;
  labelId: string;
  sittoAccountId: string;
}): Promise<void> {
  const validLabelId = assertUuid(params.labelId, 'labelId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'labels.delete',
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
      const del = await runWorkspacesQuery(
        client,
        'labels.delete_row',
        `DELETE FROM ws_project_labels WHERE label_id = $1 AND project_id = $2`,
        [validLabelId, access.project.project_id]
      );
      if (del.rowCount === 0) {
        throw new WorkspacesPgError(404, 'LABEL_NOT_FOUND', 'Etiqueta no encontrada.');
      }
    }
  );
}

interface RawSavedViewRow {
  view_id: string;
  project_id: string;
  owner_account_id: string;
  name: string;
  description: string;
  layout: SavedViewLayout;
  group_by: SavedViewGroupBy;
  sub_group_by: SavedViewSubGroupBy;
  filters_json: Record<string, unknown> | null;
  display_props_json: Record<string, unknown> | null;
  visibility: SavedViewVisibility;
  sort_order: number;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapSavedView(row: RawSavedViewRow): SavedViewDto {
  return {
    viewId: row.view_id,
    projectId: row.project_id,
    ownerAccountId: row.owner_account_id,
    name: row.name,
    description: row.description ?? '',
    layout: row.layout,
    groupBy: row.group_by,
    subGroupBy: row.sub_group_by,
    filters:
      row.filters_json && typeof row.filters_json === 'object'
        ? row.filters_json
        : {},
    displayProps:
      row.display_props_json && typeof row.display_props_json === 'object'
        ? row.display_props_json
        : {},
    visibility: row.visibility,
    sortOrder: Number(row.sort_order ?? 65535),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listSavedViews(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<SavedViewDto[]> {
  await ensureWorkspacesPgSchema();
  const { project } = await assertProjectAccess(
    params.projectId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();

  const res = await runWorkspacesQuery<RawSavedViewRow>(
    wsPool,
    'views.list_by_project',
    `SELECT *
       FROM ws_saved_views
      WHERE project_id = $1
        AND (visibility = 'PROJECT' OR owner_account_id = $2)
      ORDER BY sort_order ASC, created_at ASC
      LIMIT 100`,
    [project.project_id, params.sittoAccountId]
  );

  return res.rows.map(mapSavedView);
}

export async function createSavedView(params: {
  projectId: string;
  sittoAccountId: string;
  name: string;
  description?: string;
  layout?: SavedViewLayout;
  groupBy?: SavedViewGroupBy;
  subGroupBy?: SavedViewSubGroupBy;
  filters?: Record<string, unknown>;
  displayProps?: Record<string, unknown>;
  visibility?: SavedViewVisibility;
}): Promise<SavedViewDto> {
  await ensureWorkspacesPgSchema();
  const cleanName = String(params.name ?? '').trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new WorkspacesPgError(
      422,
      'INVALID_VIEW_NAME',
      'El nombre de la vista debe tener al menos 2 caracteres.'
    );
  }
  const layout: SavedViewLayout =
    params.layout && VALID_LAYOUTS.has(params.layout) ? params.layout : 'KANBAN';
  const groupBy: SavedViewGroupBy =
    params.groupBy && VALID_GROUP_BY.has(params.groupBy) ? params.groupBy : 'STATUS';
  const subGroupBy: SavedViewSubGroupBy =
    params.subGroupBy && VALID_SUB_GROUP_BY.has(params.subGroupBy)
      ? params.subGroupBy
      : 'NONE';
  const visibility: SavedViewVisibility =
    params.visibility === 'PRIVATE' ? 'PRIVATE' : 'PROJECT';
  const desc = String(params.description ?? '').trim().slice(0, 240);
  const viewId = generateUuidV7();

  const row = await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'views.create',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (visibility === 'PROJECT' && !access.permissions.canMutateTasks) {
        throw new WorkspacesPgError(
          403,
          'VIEWER_READ_ONLY',
          'Observadores solo pueden guardar vistas privadas.'
        );
      }

      const ins = await runWorkspacesQuery<RawSavedViewRow>(
        client,
        'views.insert',
        `INSERT INTO ws_saved_views (
           view_id, project_id, owner_account_id, name, description,
           layout, group_by, sub_group_by, filters_json, display_props_json, visibility, sort_order
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11,
           (SELECT COALESCE(MAX(sort_order), 0) + 65535.0 FROM ws_saved_views WHERE project_id = $2)
         )
         RETURNING *`,
        [
          viewId,
          access.project.project_id,
          params.sittoAccountId,
          cleanName,
          desc,
          layout,
          groupBy,
          subGroupBy,
          JSON.stringify(params.filters ?? {}),
          JSON.stringify(params.displayProps ?? {}),
          visibility,
        ]
      );
      return ins.rows[0];
    }
  );

  return mapSavedView(row);
}

export async function updateSavedView(params: {
  projectId: string;
  viewId: string;
  sittoAccountId: string;
  name?: string;
  description?: string;
  layout?: SavedViewLayout;
  groupBy?: SavedViewGroupBy;
  subGroupBy?: SavedViewSubGroupBy;
  filters?: Record<string, unknown>;
  displayProps?: Record<string, unknown>;
  visibility?: SavedViewVisibility;
}): Promise<SavedViewDto> {
  const validViewId = assertUuid(params.viewId, 'viewId');
  await ensureWorkspacesPgSchema();

  const row = await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'views.update',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      const curRes = await runWorkspacesQuery<RawSavedViewRow>(
        client,
        'views.lock',
        `SELECT * FROM ws_saved_views WHERE view_id = $1 AND project_id = $2 FOR UPDATE`,
        [validViewId, access.project.project_id]
      );
      if (curRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'VIEW_NOT_FOUND', 'Vista no encontrada.');
      }
      const cur = curRes.rows[0];
      const isOwner = cur.owner_account_id === params.sittoAccountId;
      if (cur.visibility === 'PRIVATE' && !isOwner) {
        throw new WorkspacesPgError(403, 'VIEW_FORBIDDEN', 'Solo el autor puede editar su vista privada.');
      }
      if (cur.visibility === 'PROJECT' && !isOwner && !access.permissions.canManageBoards) {
        throw new WorkspacesPgError(403, 'VIEW_FORBIDDEN', 'No tienes permisos para editar esta vista compartida.');
      }

      const nextName =
        params.name !== undefined ? String(params.name).trim().slice(0, 120) : cur.name;
      if (nextName.length < 2) {
        throw new WorkspacesPgError(422, 'INVALID_VIEW_NAME', 'El nombre de la vista debe tener al menos 2 caracteres.');
      }
      const nextLayout =
        params.layout && VALID_LAYOUTS.has(params.layout) ? params.layout : cur.layout;
      const nextGroupBy =
        params.groupBy && VALID_GROUP_BY.has(params.groupBy)
          ? params.groupBy
          : cur.group_by;
      const nextSubGroupBy =
        params.subGroupBy && VALID_SUB_GROUP_BY.has(params.subGroupBy)
          ? params.subGroupBy
          : cur.sub_group_by;
      const nextVisibility =
        params.visibility === 'PRIVATE' || params.visibility === 'PROJECT'
          ? params.visibility
          : cur.visibility;

      const upd = await runWorkspacesQuery<RawSavedViewRow>(
        client,
        'views.save',
        `UPDATE ws_saved_views
            SET name = $2,
                description = $3,
                layout = $4,
                group_by = $5,
                sub_group_by = $6,
                filters_json = $7::jsonb,
                display_props_json = $8::jsonb,
                visibility = $9,
                updated_at = NOW()
          WHERE view_id = $1
          RETURNING *`,
        [
          validViewId,
          nextName,
          params.description !== undefined
            ? String(params.description).trim().slice(0, 240)
            : cur.description,
          nextLayout,
          nextGroupBy,
          nextSubGroupBy,
          JSON.stringify(params.filters ?? cur.filters_json ?? {}),
          JSON.stringify(params.displayProps ?? cur.display_props_json ?? {}),
          nextVisibility,
        ]
      );
      return upd.rows[0];
    }
  );

  return mapSavedView(row);
}

export async function deleteSavedView(params: {
  projectId: string;
  viewId: string;
  sittoAccountId: string;
}): Promise<void> {
  const validViewId = assertUuid(params.viewId, 'viewId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'views.delete',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      const curRes = await runWorkspacesQuery<RawSavedViewRow>(
        client,
        'views.lock_delete',
        `SELECT * FROM ws_saved_views WHERE view_id = $1 AND project_id = $2 FOR UPDATE`,
        [validViewId, access.project.project_id]
      );
      if (curRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'VIEW_NOT_FOUND', 'Vista no encontrada.');
      }
      const cur = curRes.rows[0];
      const isOwner = cur.owner_account_id === params.sittoAccountId;
      if (cur.visibility === 'PRIVATE' && !isOwner) {
        throw new WorkspacesPgError(403, 'VIEW_FORBIDDEN', 'Solo el autor puede eliminar su vista privada.');
      }
      if (cur.visibility === 'PROJECT' && !isOwner && !access.permissions.canManageBoards) {
        throw new WorkspacesPgError(403, 'VIEW_FORBIDDEN', 'No tienes permisos para eliminar esta vista.');
      }
      await runWorkspacesQuery(
        client,
        'views.delete_row',
        `DELETE FROM ws_saved_views WHERE view_id = $1`,
        [validViewId]
      );
    }
  );
}
