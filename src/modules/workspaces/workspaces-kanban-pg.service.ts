// ============================================================================
// SITTO WORKSPACES — SERVICIO KANBAN (TABLEROS, COLUMNAS, WIP Y DRAG & DROP)
// ============================================================================

import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { recordTaskActivityTx } from '@/modules/workspaces/workspaces-activity-pg.service';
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
  DEFAULT_KANBAN_COLUMNS,
  ensureDefaultBoardForProjectTx,
  getTaskDetail,
  resolveTaskProjectMembership,
  sanitizeProjectColor,
  toIso,
  validateAndDedupeProjectAssignees,
  WorkspacesPgError,
  type RawKanbanColumnRow,
  type TaskDetailDto,
  type TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeMidpointSortOrder,
  evaluateWipTransition,
  mapStatusToStateGroup,
  type StateGroup,
  type WipMode,
} from '@/modules/workspaces/workspaces-rbac';
import { assertWorkflowTransitionAllowedTx } from '@/modules/workspaces/workspaces-workflow-guard';

export interface KanbanColumnDto {
  columnId: string;
  boardId: string;
  projectId: string;
  name: string;
  mappedStatus: TaskStatus;
  stateGroup: StateGroup;
  description: string;
  color: string;
  wipLimit: number | null;
  wipMode: WipMode;
  position: number;
  isDoneColumn: boolean;
  taskCount: number;
  wipExceeded: boolean;
  wipAtLimit: boolean;
}

export interface KanbanBoardDto {
  boardId: string;
  projectId: string;
  name: string;
  description: string;
  isDefault: boolean;
  position: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  columns: KanbanColumnDto[];
}

export interface MovedTaskLightDto {
  taskId: string;
  boardId: string | null;
  columnId: string | null;
  status: TaskStatus;
  position: number;
  sortOrder: number;
  version: number;
  updatedAt: string;
}

export interface MoveKanbanTaskResultDto {
  task: TaskDetailDto | null;
  movedTask?: MovedTaskLightDto;
  wipWarning: {
    columnId: string;
    columnName: string;
    count: number;
    wipLimit: number;
  } | null;
  columnCounts: Record<string, number>;
}

export interface MoveKanbanBatchItemInput {
  taskId: string;
  targetColumnId?: string;
  targetStatus?: TaskStatus;
  targetPosition?: number;
  prevTaskId?: string | null;
  nextTaskId?: string | null;
  expectedVersion?: number;
}

export interface MoveKanbanTasksBatchResultDto {
  results: Array<{
    taskId: string;
    boardId: string | null;
    columnId: string | null;
    status: TaskStatus;
    position: number;
    sortOrder: number;
    version: number;
    updatedAt: string;
    wipWarning: {
      columnId: string;
      columnName: string;
      count: number;
      wipLimit: number;
    } | null;
  }>;
  columnCounts: Record<string, number>;
}

const VALID_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'BLOCKED',
  'DONE',
]);

const VALID_WIP_MODES: ReadonlySet<WipMode> = new Set<WipMode>([
  'WARN',
  'STRICT',
]);

const VALID_STATE_GROUPS: ReadonlySet<StateGroup> = new Set<StateGroup>([
  'BACKLOG',
  'UNSTARTED',
  'STARTED',
  'COMPLETED',
  'CANCELLED',
]);

function parseWipLimit(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Math.trunc(Number(raw));
  if (!Number.isFinite(num) || num < 1 || num > 500) {
    throw new WorkspacesPgError(
      422,
      'INVALID_WIP_LIMIT',
      'El límite WIP debe estar entre 1 y 500 o quedar vacío.'
    );
  }
  return num;
}

async function hydrateBoardsForProject(
  projectId: string
): Promise<KanbanBoardDto[]> {
  const wsPool = getWorkspacesPgPool();
  const [boardsRes, colsRes, countsRes] = await Promise.all([
    runWorkspacesQuery<{
      board_id: string;
      project_id: string;
      name: string;
      description: string;
      is_default: boolean;
      position: number;
      created_by: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      wsPool,
      'kanban.hydrate.boards',
      `SELECT board_id, project_id, name, description, is_default, position, created_by, created_at, updated_at
         FROM ws_kanban_boards
        WHERE project_id = $1
        ORDER BY is_default DESC, position ASC, created_at ASC`,
      [projectId]
    ),
    runWorkspacesQuery<RawKanbanColumnRow>(
      wsPool,
      'kanban.hydrate.columns',
      `SELECT column_id, board_id, project_id, name, mapped_status, state_group, description,
              color, wip_limit, wip_mode, position, is_done_column
         FROM ws_kanban_columns
        WHERE project_id = $1
        ORDER BY position ASC, created_at ASC`,
      [projectId]
    ),
    runWorkspacesQuery<{ column_id: string; cnt: string | number }>(
      wsPool,
      'kanban.hydrate.column_counts',
      `SELECT column_id, COUNT(*) AS cnt
         FROM ws_tasks
        WHERE project_id = $1
          AND parent_task_id IS NULL
          AND archived_at IS NULL
          AND column_id IS NOT NULL
        GROUP BY column_id`,
      [projectId]
    ),
  ]);

  const countByCol = new Map<string, number>();
  for (const r of countsRes.rows) {
    countByCol.set(r.column_id, Number(r.cnt ?? 0));
  }

  const colsByBoard = new Map<string, KanbanColumnDto[]>();
  for (const col of colsRes.rows) {
    const taskCount = countByCol.get(col.column_id) ?? 0;
    const wipLimit =
      col.wip_limit !== null && col.wip_limit !== undefined
        ? Number(col.wip_limit)
        : null;
    const stateGroup = col.state_group ?? mapStatusToStateGroup(col.mapped_status);
    const list = colsByBoard.get(col.board_id) ?? [];
    list.push({
      columnId: col.column_id,
      boardId: col.board_id,
      projectId: col.project_id,
      name: col.name,
      mappedStatus: col.mapped_status,
      stateGroup,
      description: col.description ?? '',
      color: col.color,
      wipLimit,
      wipMode: col.wip_mode,
      position: Number(col.position ?? 0),
      isDoneColumn: Boolean(col.is_done_column || stateGroup === 'COMPLETED'),
      taskCount,
      wipExceeded: wipLimit !== null ? taskCount > wipLimit : false,
      wipAtLimit: wipLimit !== null ? taskCount === wipLimit : false,
    });
    colsByBoard.set(col.board_id, list);
  }

  return boardsRes.rows.map((b) => ({
    boardId: b.board_id,
    projectId: b.project_id,
    name: b.name,
    description: b.description,
    isDefault: Boolean(b.is_default),
    position: Number(b.position ?? 0),
    createdBy: b.created_by,
    createdAt: toIso(b.created_at),
    updatedAt: toIso(b.updated_at),
    columns: colsByBoard.get(b.board_id) ?? [],
  }));
}

export async function listProjectBoards(params: {
  projectId: string;
  sittoAccountId: string;
}): Promise<KanbanBoardDto[]> {
  const { project } = await assertProjectAccess(
    params.projectId,
    params.sittoAccountId
  );
  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.list_boards.ensure_default',
    async (client) => {
      await ensureDefaultBoardForProjectTx(
        client,
        project.project_id,
        params.sittoAccountId
      );
    }
  );
  return hydrateBoardsForProject(project.project_id);
}

export async function createProjectBoard(params: {
  projectId: string;
  sittoAccountId: string;
  name: string;
  description?: string;
  columns?: Array<{
    name: string;
    mappedStatus: TaskStatus;
    stateGroup?: StateGroup;
    description?: string;
    color?: string;
    wipLimit?: number | null;
    wipMode?: WipMode;
    isDoneColumn?: boolean;
  }>;
}): Promise<KanbanBoardDto> {
  const cleanName = String(params.name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > 120) {
    throw new WorkspacesPgError(
      422,
      'INVALID_BOARD_NAME',
      'El nombre del tablero debe tener entre 2 y 120 caracteres.'
    );
  }
  const cleanDesc = String(params.description ?? '').trim().slice(0, 1000);

  await ensureWorkspacesPgSchema();
  const boardId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.create_board',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canManageBoards) {
        throw new WorkspacesPgError(
          403,
          'BOARD_ADMIN_REQUIRED',
          'Solo Administradores, Líderes o Editores pueden crear tableros Kanban.'
        );
      }

      await ensureDefaultBoardForProjectTx(
        client,
        access.project.project_id,
        params.sittoAccountId
      );

      const posRes = await runWorkspacesQuery<{ max_pos: number | null }>(
        client,
        'kanban.create_board.max_pos',
        `SELECT MAX(position) AS max_pos FROM ws_kanban_boards WHERE project_id = $1`,
        [access.project.project_id]
      );
      const nextPos = Number(posRes.rows[0]?.max_pos ?? -1) + 1;

      await runWorkspacesQuery(
        client,
        'kanban.create_board.insert',
        `INSERT INTO ws_kanban_boards (
           board_id, project_id, name, description, is_default, position, created_by
         ) VALUES ($1, $2, $3, $4, FALSE, $5, $6)`,
        [
          boardId,
          access.project.project_id,
          cleanName,
          cleanDesc,
          nextPos,
          params.sittoAccountId,
        ]
      );

      const colDefs =
        Array.isArray(params.columns) && params.columns.length > 0
          ? params.columns.slice(0, 12).map((c, idx) => {
              const colName = String(c.name ?? '').trim().slice(0, 80) || `Columna ${idx + 1}`;
              const mappedStatus: TaskStatus = VALID_TASK_STATUSES.has(c.mappedStatus)
                ? c.mappedStatus
                : 'TODO';
              const stateGroup: StateGroup =
                c.stateGroup && VALID_STATE_GROUPS.has(c.stateGroup)
                  ? c.stateGroup
                  : mapStatusToStateGroup(mappedStatus);
              const wipMode: WipMode =
                c.wipMode && VALID_WIP_MODES.has(c.wipMode) ? c.wipMode : 'WARN';
              return {
                name: colName,
                mappedStatus,
                stateGroup,
                description: String(c.description ?? '').trim().slice(0, 200),
                color: sanitizeProjectColor(c.color),
                wipLimit: parseWipLimit(c.wipLimit),
                wipMode,
                position: idx,
                isDoneColumn: Boolean(c.isDoneColumn ?? stateGroup === 'COMPLETED'),
              };
            })
          : DEFAULT_KANBAN_COLUMNS;

      for (const col of colDefs) {
        await runWorkspacesQuery(
          client,
          'kanban.create_board.insert_col',
          `INSERT INTO ws_kanban_columns (
             column_id, board_id, project_id, name, mapped_status, state_group, description,
             color, wip_limit, wip_mode, position, is_done_column
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            generateUuidV7(),
            boardId,
            access.project.project_id,
            col.name,
            col.mappedStatus,
            col.stateGroup,
            col.description,
            col.color,
            col.wipLimit,
            col.wipMode,
            col.position,
            col.isDoneColumn,
          ]
        );
      }
    }
  );

  const boards = await hydrateBoardsForProject(params.projectId);
  const created = boards.find((b) => b.boardId === boardId);
  if (!created) {
    throw new WorkspacesPgError(
      500,
      'BOARD_LOAD_FAILED',
      'No se pudo recuperar el tablero creado.'
    );
  }
  return created;
}

export async function updateProjectBoard(params: {
  projectId: string;
  boardId: string;
  sittoAccountId: string;
  name?: string;
  description?: string;
  isDefault?: boolean;
}): Promise<KanbanBoardDto> {
  const validBoardId = assertUuid(params.boardId, 'boardId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.update_board',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canManageBoards) {
        throw new WorkspacesPgError(
          403,
          'BOARD_ADMIN_REQUIRED',
          'No tienes permisos para editar tableros Kanban.'
        );
      }

      const boardRes = await runWorkspacesQuery<{
        board_id: string;
        name: string;
        description: string;
        is_default: boolean;
      }>(
        client,
        'kanban.update_board.lock',
        `SELECT board_id, name, description, is_default
           FROM ws_kanban_boards
          WHERE board_id = $1 AND project_id = $2
          FOR UPDATE`,
        [validBoardId, access.project.project_id]
      );
      if (boardRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
      }

      const current = boardRes.rows[0];
      const nextName =
        params.name !== undefined ? String(params.name).trim() : current.name;
      if (nextName.length < 2 || nextName.length > 120) {
        throw new WorkspacesPgError(
          422,
          'INVALID_BOARD_NAME',
          'El nombre del tablero debe tener entre 2 y 120 caracteres.'
        );
      }
      const nextDesc =
        params.description !== undefined
          ? String(params.description).trim().slice(0, 1000)
          : current.description;

      let nextDefault = current.is_default;
      if (params.isDefault === true) {
        await runWorkspacesQuery(
          client,
          'kanban.update_board.clear_default',
          `UPDATE ws_kanban_boards SET is_default = FALSE WHERE project_id = $1`,
          [access.project.project_id]
        );
        nextDefault = true;
      }

      await runWorkspacesQuery(
        client,
        'kanban.update_board.save',
        `UPDATE ws_kanban_boards
            SET name = $2,
                description = $3,
                is_default = $4,
                updated_at = NOW()
          WHERE board_id = $1`,
        [validBoardId, nextName, nextDesc, nextDefault]
      );
    }
  );

  const boards = await hydrateBoardsForProject(params.projectId);
  const updated = boards.find((b) => b.boardId === validBoardId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
  }
  return updated;
}

export async function deleteProjectBoard(params: {
  projectId: string;
  boardId: string;
  sittoAccountId: string;
}): Promise<void> {
  const validBoardId = assertUuid(params.boardId, 'boardId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.delete_board',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canManageBoards) {
        throw new WorkspacesPgError(
          403,
          'BOARD_ADMIN_REQUIRED',
          'No tienes permisos para eliminar tableros Kanban.'
        );
      }

      const boardsRes = await runWorkspacesQuery<{
        board_id: string;
        is_default: boolean;
      }>(
        client,
        'kanban.delete_board.lock',
        `SELECT board_id, is_default
           FROM ws_kanban_boards
          WHERE project_id = $1
          ORDER BY is_default DESC, position ASC
          FOR UPDATE`,
        [access.project.project_id]
      );
      if (!boardsRes.rows.some((b) => b.board_id === validBoardId)) {
        throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
      }
      if (boardsRes.rows.length <= 1) {
        throw new WorkspacesPgError(
          409,
          'LAST_BOARD_REQUIRED',
          'El proyecto debe conservar al menos un tablero Kanban.'
        );
      }

      const fallbackBoard = boardsRes.rows.find((b) => b.board_id !== validBoardId)!;
      const fallbackCols = await runWorkspacesQuery<{
        column_id: string;
        mapped_status: TaskStatus;
      }>(
        client,
        'kanban.delete_board.fallback_cols',
        `SELECT column_id, mapped_status
           FROM ws_kanban_columns
          WHERE board_id = $1
          ORDER BY position ASC`,
        [fallbackBoard.board_id]
      );
      const defaultColId = fallbackCols.rows[0]?.column_id ?? null;

      if (defaultColId) {
        for (const col of fallbackCols.rows) {
          await runWorkspacesQuery(
            client,
            'kanban.delete_board.reassign_status',
            `UPDATE ws_tasks
                SET board_id = $1,
                    column_id = $2
              WHERE board_id = $3
                AND status = $4`,
            [fallbackBoard.board_id, col.column_id, validBoardId, col.mapped_status]
          );
        }
        await runWorkspacesQuery(
          client,
          'kanban.delete_board.reassign_rest',
          `UPDATE ws_tasks
              SET board_id = $1,
                  column_id = $2
            WHERE board_id = $3`,
          [fallbackBoard.board_id, defaultColId, validBoardId]
        );
      }

      await runWorkspacesQuery(
        client,
        'kanban.delete_board.delete',
        `DELETE FROM ws_kanban_boards WHERE board_id = $1`,
        [validBoardId]
      );
      await runWorkspacesQuery(
        client,
        'kanban.delete_board.promote_default',
        `UPDATE ws_kanban_boards SET is_default = TRUE WHERE board_id = $1`,
        [fallbackBoard.board_id]
      );
    }
  );
}

async function normalizeColumnPositionsTx(client: PoolClient, boardId: string) {
  const cols = await client.query<{ column_id: string }>(
    `SELECT column_id
       FROM ws_kanban_columns
      WHERE board_id = $1
      ORDER BY position ASC, created_at ASC`,
    [boardId]
  );
  for (let i = 0; i < cols.rows.length; i += 1) {
    await client.query(
      `UPDATE ws_kanban_columns SET position = $2 WHERE column_id = $1`,
      [cols.rows[i].column_id, i]
    );
  }
}

export async function createKanbanColumn(params: {
  projectId: string;
  boardId: string;
  sittoAccountId: string;
  name: string;
  mappedStatus?: TaskStatus;
  stateGroup?: StateGroup;
  description?: string;
  color?: string;
  wipLimit?: number | null;
  wipMode?: WipMode;
  position?: number;
  isDoneColumn?: boolean;
}): Promise<KanbanBoardDto> {
  const validBoardId = assertUuid(params.boardId, 'boardId');
  const cleanName = String(params.name ?? '').trim();
  if (cleanName.length < 1 || cleanName.length > 80) {
    throw new WorkspacesPgError(
      422,
      'INVALID_COLUMN_NAME',
      'El nombre de la columna debe tener entre 1 y 80 caracteres.'
    );
  }

  const mappedStatus: TaskStatus =
    params.mappedStatus && VALID_TASK_STATUSES.has(params.mappedStatus)
      ? params.mappedStatus
      : 'TODO';
  const stateGroup: StateGroup =
    params.stateGroup && VALID_STATE_GROUPS.has(params.stateGroup)
      ? params.stateGroup
      : mapStatusToStateGroup(mappedStatus);
  const colDesc = String(params.description ?? '').trim().slice(0, 200);
  const wipLimit = parseWipLimit(params.wipLimit);
  const wipMode: WipMode =
    params.wipMode && VALID_WIP_MODES.has(params.wipMode) ? params.wipMode : 'WARN';
  const cleanColor = sanitizeProjectColor(params.color);
  const isDone = Boolean(
    params.isDoneColumn ?? (stateGroup === 'COMPLETED' || mappedStatus === 'DONE')
  );

  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.create_column',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canManageBoards) {
        throw new WorkspacesPgError(
          403,
          'BOARD_ADMIN_REQUIRED',
          'No tienes permisos para crear columnas Kanban.'
        );
      }

      const boardRes = await runWorkspacesQuery<{ board_id: string }>(
        client,
        'kanban.create_column.lock_board',
        `SELECT board_id FROM ws_kanban_boards WHERE board_id = $1 AND project_id = $2 FOR UPDATE`,
        [validBoardId, access.project.project_id]
      );
      if (boardRes.rows.length === 0) {
        throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
      }

      const existingCols = await runWorkspacesQuery<{ column_id: string }>(
        client,
        'kanban.create_column.list_cols',
        `SELECT column_id FROM ws_kanban_columns WHERE board_id = $1 ORDER BY position ASC`,
        [validBoardId]
      );
      const targetIdx =
        params.position !== undefined && Number.isFinite(Number(params.position))
          ? Math.min(Math.max(0, Math.trunc(Number(params.position))), existingCols.rows.length)
          : existingCols.rows.length;

      const colId = generateUuidV7();
      await runWorkspacesQuery(
        client,
        'kanban.create_column.insert',
        `INSERT INTO ws_kanban_columns (
           column_id, board_id, project_id, name, mapped_status, state_group, description,
           color, wip_limit, wip_mode, position, is_done_column
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          colId,
          validBoardId,
          access.project.project_id,
          cleanName,
          mappedStatus,
          stateGroup,
          colDesc,
          cleanColor,
          wipLimit,
          wipMode,
          targetIdx,
          isDone,
        ]
      );

      const orderedIds = existingCols.rows.map((r) => r.column_id);
      orderedIds.splice(targetIdx, 0, colId);
      for (let i = 0; i < orderedIds.length; i += 1) {
        await runWorkspacesQuery(
          client,
          'kanban.create_column.reorder',
          `UPDATE ws_kanban_columns SET position = $2 WHERE column_id = $1`,
          [orderedIds[i], i]
        );
      }
    }
  );

  const boards = await hydrateBoardsForProject(params.projectId);
  const updated = boards.find((b) => b.boardId === validBoardId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
  }
  return updated;
}

export async function updateKanbanColumn(params: {
  projectId: string;
  boardId: string;
  columnId: string;
  sittoAccountId: string;
  name?: string;
  mappedStatus?: TaskStatus;
  stateGroup?: StateGroup;
  description?: string;
  color?: string;
  wipLimit?: number | null;
  wipMode?: WipMode;
  position?: number;
  isDoneColumn?: boolean;
}): Promise<KanbanBoardDto> {
  const validBoardId = assertUuid(params.boardId, 'boardId');
  const validColId = assertUuid(params.columnId, 'columnId');

  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.update_column',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canManageBoards) {
        throw new WorkspacesPgError(
          403,
          'BOARD_ADMIN_REQUIRED',
          'No tienes permisos para editar columnas Kanban.'
        );
      }

      const colsRes = await runWorkspacesQuery<RawKanbanColumnRow>(
        client,
        'kanban.update_column.lock',
        `SELECT column_id, board_id, project_id, name, mapped_status, state_group, description, color, wip_limit, wip_mode, position, is_done_column
           FROM ws_kanban_columns
          WHERE board_id = $1 AND project_id = $2
          ORDER BY position ASC, created_at ASC
          FOR UPDATE`,
        [validBoardId, access.project.project_id]
      );
      const current = colsRes.rows.find((c) => c.column_id === validColId);
      if (!current) {
        throw new WorkspacesPgError(404, 'COLUMN_NOT_FOUND', 'Columna no encontrada.');
      }

      const nextName =
        params.name !== undefined ? String(params.name).trim() : current.name;
      if (nextName.length < 1 || nextName.length > 80) {
        throw new WorkspacesPgError(
          422,
          'INVALID_COLUMN_NAME',
          'El nombre de la columna debe tener entre 1 y 80 caracteres.'
        );
      }

      let nextStatus = current.mapped_status;
      if (params.mappedStatus !== undefined) {
        if (!VALID_TASK_STATUSES.has(params.mappedStatus)) {
          throw new WorkspacesPgError(
            422,
            'INVALID_TASK_STATUS',
            'Estado mapeado inválido.'
          );
        }
        nextStatus = params.mappedStatus;
      }

      const nextStateGroup: StateGroup =
        params.stateGroup && VALID_STATE_GROUPS.has(params.stateGroup)
          ? params.stateGroup
          : params.mappedStatus !== undefined
          ? mapStatusToStateGroup(nextStatus)
          : current.state_group ?? mapStatusToStateGroup(nextStatus);
      const nextDescription =
        params.description !== undefined
          ? String(params.description).trim().slice(0, 200)
          : current.description ?? '';
      const nextColor =
        params.color !== undefined ? sanitizeProjectColor(params.color) : current.color;
      const nextWipLimit =
        params.wipLimit !== undefined
          ? parseWipLimit(params.wipLimit)
          : current.wip_limit;
      const nextWipMode: WipMode =
        params.wipMode !== undefined
          ? VALID_WIP_MODES.has(params.wipMode)
            ? params.wipMode
            : 'WARN'
          : current.wip_mode;
      const nextIsDone =
        params.isDoneColumn !== undefined
          ? Boolean(params.isDoneColumn)
          : nextStateGroup === 'COMPLETED';

      await runWorkspacesQuery(
        client,
        'kanban.update_column.save',
        `UPDATE ws_kanban_columns
            SET name = $2,
                mapped_status = $3,
                state_group = $4,
                description = $5,
                color = $6,
                wip_limit = $7,
                wip_mode = $8,
                is_done_column = $9,
                updated_at = NOW()
          WHERE column_id = $1`,
        [
          validColId,
          nextName,
          nextStatus,
          nextStateGroup,
          nextDescription,
          nextColor,
          nextWipLimit,
          nextWipMode,
          nextIsDone,
        ]
      );

      if (nextStatus !== current.mapped_status) {
        await runWorkspacesQuery(
          client,
          'kanban.update_column.sync_tasks_status',
          `UPDATE ws_tasks SET status = $2, updated_at = NOW() WHERE column_id = $1`,
          [validColId, nextStatus]
        );
      }

      if (params.position !== undefined && Number.isFinite(Number(params.position))) {
        const otherIds = colsRes.rows
          .filter((c) => c.column_id !== validColId)
          .map((c) => c.column_id);
        const targetIdx = Math.min(
          Math.max(0, Math.trunc(Number(params.position))),
          otherIds.length
        );
        otherIds.splice(targetIdx, 0, validColId);
        for (let i = 0; i < otherIds.length; i += 1) {
          await runWorkspacesQuery(
            client,
            'kanban.update_column.reorder',
            `UPDATE ws_kanban_columns SET position = $2 WHERE column_id = $1`,
            [otherIds[i], i]
          );
        }
      }
    }
  );

  const boards = await hydrateBoardsForProject(params.projectId);
  const updated = boards.find((b) => b.boardId === validBoardId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
  }
  return updated;
}

export async function deleteKanbanColumn(params: {
  projectId: string;
  boardId: string;
  columnId: string;
  sittoAccountId: string;
  fallbackColumnId?: string | null;
}): Promise<KanbanBoardDto> {
  const validBoardId = assertUuid(params.boardId, 'boardId');
  const validColId = assertUuid(params.columnId, 'columnId');

  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.delete_column',
    async (client) => {
      const access = await assertProjectAccess(
        params.projectId,
        params.sittoAccountId,
        client
      );
      if (!access.permissions.canManageBoards) {
        throw new WorkspacesPgError(
          403,
          'BOARD_ADMIN_REQUIRED',
          'No tienes permisos para eliminar columnas Kanban.'
        );
      }

      const colsRes = await runWorkspacesQuery<RawKanbanColumnRow>(
        client,
        'kanban.delete_column.lock',
        `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
           FROM ws_kanban_columns
          WHERE board_id = $1 AND project_id = $2
          ORDER BY position ASC, created_at ASC
          FOR UPDATE`,
        [validBoardId, access.project.project_id]
      );
      if (!colsRes.rows.some((c) => c.column_id === validColId)) {
        throw new WorkspacesPgError(404, 'COLUMN_NOT_FOUND', 'Columna no encontrada.');
      }
      if (colsRes.rows.length <= 1) {
        throw new WorkspacesPgError(
          409,
          'LAST_COLUMN_REQUIRED',
          'El tablero debe conservar al menos una columna.'
        );
      }

      let fallbackCol =
        params.fallbackColumnId && UUID_REGEX_LIKE(params.fallbackColumnId)
          ? colsRes.rows.find(
              (c) =>
                c.column_id === params.fallbackColumnId && c.column_id !== validColId
            )
          : undefined;
      if (!fallbackCol) {
        fallbackCol = colsRes.rows.find((c) => c.column_id !== validColId)!;
      }

      await runWorkspacesQuery(
        client,
        'kanban.delete_column.reassign_tasks',
        `UPDATE ws_tasks
            SET column_id = $2,
                status = $3,
                updated_at = NOW()
          WHERE column_id = $1`,
        [validColId, fallbackCol.column_id, fallbackCol.mapped_status]
      );

      await runWorkspacesQuery(
        client,
        'kanban.delete_column.delete',
        `DELETE FROM ws_kanban_columns WHERE column_id = $1`,
        [validColId]
      );
      await normalizeColumnPositionsTx(client, validBoardId);
    }
  );

  const boards = await hydrateBoardsForProject(params.projectId);
  const updated = boards.find((b) => b.boardId === validBoardId);
  if (!updated) {
    throw new WorkspacesPgError(404, 'BOARD_NOT_FOUND', 'Tablero no encontrado.');
  }
  return updated;
}

function UUID_REGEX_LIKE(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    v.trim()
  );
}

export async function moveKanbanTask(params: {
  taskId: string;
  sittoAccountId: string;
  targetColumnId?: string;
  targetStatus?: TaskStatus;
  targetPosition?: number;
  prevTaskId?: string | null;
  nextTaskId?: string | null;
  assigneeIds?: string[];
  autoAssignIfEmpty?: boolean;
  expectedVersion?: number;
  light?: boolean;
}): Promise<MoveKanbanTaskResultDto> {
  await ensureWorkspacesPgSchema();
  let wipWarning: MoveKanbanTaskResultDto['wipWarning'] = null;
  const columnCounts: Record<string, number> = {};
  let movedSummary: MovedTaskLightDto | null = null;

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.move_task',
    async (client) => {
      const { task, project, membership } = await resolveTaskProjectMembership(
        params.taskId,
        params.sittoAccountId,
        client
      );
      if (membership.project_role === 'VIEWER') {
        throw new WorkspacesPgError(
          403,
          'VIEWER_READ_ONLY',
          'Tu rol en este proyecto es Observador (solo lectura).'
        );
      }

      const freshTaskRes = await runWorkspacesQuery<{
        task_id: string;
        board_id: string | null;
        column_id: string | null;
        status: TaskStatus;
        parent_task_id: string | null;
        work_item_type_id: string | null;
        estimate_points: number | null;
        version: number;
      }>(
        client,
        'kanban.move.lock_task',
        `SELECT task_id, board_id, column_id, status, parent_task_id,
                work_item_type_id, estimate_points, version
           FROM ws_tasks
          WHERE task_id = $1
          FOR UPDATE`,
        [task.task_id]
      );
      const freshTask = freshTaskRes.rows[0];
      if (!freshTask) {
        throw new WorkspacesPgError(404, 'TASK_NOT_FOUND', 'Tarea no encontrada.');
      }

      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== Number(freshTask.version ?? 1)
      ) {
        throw new WorkspacesPgError(
          409,
          'VERSION_CONFLICT',
          'La tarjeta cambió mientras la movías. Actualiza el tablero.'
        );
      }

      let targetColumn: RawKanbanColumnRow | null = null;
      if (params.targetColumnId && String(params.targetColumnId).trim() !== '') {
        const colId = assertUuid(String(params.targetColumnId), 'targetColumnId');
        const colRes = await runWorkspacesQuery<RawKanbanColumnRow>(
          client,
          'kanban.move.target_col_by_id',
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
            'La columna destino no pertenece a este proyecto.'
          );
        }
        targetColumn = colRes.rows[0];
      } else if (params.targetStatus) {
        if (!VALID_TASK_STATUSES.has(params.targetStatus)) {
          throw new WorkspacesPgError(
            422,
            'INVALID_TASK_STATUS',
            'Estado destino inválido.'
          );
        }
        const defaultBoard = await ensureDefaultBoardForProjectTx(
          client,
          project.project_id,
          params.sittoAccountId
        );
        const boardId = freshTask.board_id ?? defaultBoard.boardId;
        const colRes = await runWorkspacesQuery<RawKanbanColumnRow>(
          client,
          'kanban.move.target_col_by_status',
          `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
             FROM ws_kanban_columns
            WHERE board_id = $1 AND mapped_status = $2
            ORDER BY position ASC
            LIMIT 1`,
          [boardId, params.targetStatus]
        );
        targetColumn =
          colRes.rows[0] ??
          defaultBoard.columns.find((c) => c.mapped_status === params.targetStatus) ??
          defaultBoard.columns[0] ??
          null;
      } else {
        throw new WorkspacesPgError(
          422,
          'TARGET_COLUMN_REQUIRED',
          'Indica la columna o estado destino para mover la tarjeta.'
        );
      }

      if (!targetColumn) {
        throw new WorkspacesPgError(
          422,
          'COLUMN_NOT_FOUND',
          'No se encontró columna destino en el tablero.'
        );
      }

      if (!freshTask.parent_task_id && targetColumn.wip_limit !== null) {
        await runWorkspacesQuery(
          client,
          'kanban.move.lock_project_wip',
          `SELECT project_id FROM ws_projects WHERE project_id = $1 FOR UPDATE`,
          [project.project_id]
        );
      }

      const sourceColumnId = freshTask.column_id;
      const isSameColumn = sourceColumnId === targetColumn.column_id;

      // Obtener tareas activas de la columna destino ordenadas por sort_order O(1)
      const destTasksRes = await runWorkspacesQuery<{
        task_id: string;
        sort_order: number;
      }>(
        client,
        'kanban.move.dest_tasks',
        `SELECT task_id, sort_order
           FROM ws_tasks
          WHERE column_id = $1
            AND task_id <> $2
            AND archived_at IS NULL
            AND parent_task_id IS NOT DISTINCT FROM $3
          ORDER BY sort_order ASC, created_at ASC, task_id ASC`,
        [targetColumn.column_id, freshTask.task_id, freshTask.parent_task_id]
      );

      if (!freshTask.parent_task_id && targetColumn.wip_limit !== null) {
        const wip = evaluateWipTransition({
          currentCountInTarget: isSameColumn
            ? destTasksRes.rows.length + 1
            : destTasksRes.rows.length,
          wipLimit: targetColumn.wip_limit,
          wipMode: targetColumn.wip_mode,
          isSameColumn,
        });
        if (wip.blocked) {
          throw new WorkspacesPgError(
            422,
            'WIP_LIMIT_EXCEEDED',
            `La columna "${targetColumn.name}" superó su límite WIP estricto (${targetColumn.wip_limit}). Completa o mueve otra tarjeta primero.`
          );
        }
        if (wip.exceeded) {
          wipWarning = {
            columnId: targetColumn.column_id,
            columnName: targetColumn.name,
            count: wip.nextCount,
            wipLimit: targetColumn.wip_limit,
          };
        }
      }

      // Asignación automática o explícita de responsables
      let hasExplicitAssignees: boolean | undefined;
      if (params.assigneeIds !== undefined) {
        const validated = await validateAndDedupeProjectAssignees(
          client,
          project.project_id,
          params.assigneeIds
        );
        hasExplicitAssignees = validated.length > 0;
        await runWorkspacesQuery(
          client,
          'kanban.move.clear_assignees',
          `DELETE FROM ws_task_assignees WHERE task_id = $1`,
          [freshTask.task_id]
        );
        if (validated.length > 0) {
          await runWorkspacesQuery(
            client,
            'kanban.move.insert_assignees_batch',
            `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
             SELECT $1, u_id FROM UNNEST($2::uuid[]) AS u_id
             ON CONFLICT DO NOTHING`,
            [freshTask.task_id, validated]
          );
        }
      } else if (
        params.autoAssignIfEmpty &&
        targetColumn.mapped_status === 'IN_PROGRESS'
      ) {
        const existingAssignees = await runWorkspacesQuery<{ cnt: string | number }>(
          client,
          'kanban.move.count_assignees',
          `SELECT COUNT(*) AS cnt FROM ws_task_assignees WHERE task_id = $1`,
          [freshTask.task_id]
        );
        if (Number(existingAssignees.rows[0]?.cnt ?? 0) === 0) {
          await runWorkspacesQuery(
            client,
            'kanban.move.auto_assign',
            `INSERT INTO ws_task_assignees (task_id, sitto_account_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [freshTask.task_id, params.sittoAccountId]
          );
          hasExplicitAssignees = true;
        }
      }

      if (!isSameColumn) {
        await assertWorkflowTransitionAllowedTx(client, {
          projectId: project.project_id,
          taskId: freshTask.task_id,
          workItemTypeId: freshTask.work_item_type_id,
          fromColumnId: sourceColumnId,
          toColumnId: targetColumn.column_id,
          actorRole: membership.project_role,
          hasAssignee: hasExplicitAssignees,
          hasEstimate:
            freshTask.estimate_points !== null &&
            freshTask.estimate_points !== undefined,
        });
      }

      const destTasks = destTasksRes.rows;
      let prevSort: number | null = null;
      let nextSort: number | null = null;
      let targetPos = destTasks.length;

      const hasPrev = Boolean(
        params.prevTaskId && String(params.prevTaskId).trim() !== ''
      );
      const hasNext = Boolean(
        params.nextTaskId && String(params.nextTaskId).trim() !== ''
      );

      if (hasPrev || hasNext) {
        const prevIdx = hasPrev
          ? destTasks.findIndex((r) => r.task_id === params.prevTaskId)
          : -1;
        const nextIdx = hasNext
          ? destTasks.findIndex((r) => r.task_id === params.nextTaskId)
          : -1;

        if (prevIdx >= 0 && nextIdx >= 0) {
          prevSort = Number(destTasks[prevIdx].sort_order);
          nextSort = Number(destTasks[nextIdx].sort_order);
          targetPos = nextIdx;
        } else if (prevIdx >= 0) {
          prevSort = Number(destTasks[prevIdx].sort_order);
          nextSort =
            prevIdx + 1 < destTasks.length
              ? Number(destTasks[prevIdx + 1].sort_order)
              : null;
          targetPos = prevIdx + 1;
        } else if (nextIdx >= 0) {
          prevSort =
            nextIdx - 1 >= 0 ? Number(destTasks[nextIdx - 1].sort_order) : null;
          nextSort = Number(destTasks[nextIdx].sort_order);
          targetPos = nextIdx;
        } else {
          prevSort =
            destTasks.length > 0
              ? Number(destTasks[destTasks.length - 1].sort_order)
              : null;
          targetPos = destTasks.length;
        }
      } else if (
        params.targetPosition !== undefined &&
        Number.isFinite(Number(params.targetPosition))
      ) {
        targetPos = Math.min(
          Math.max(0, Math.trunc(Number(params.targetPosition))),
          destTasks.length
        );
        prevSort =
          targetPos > 0 ? Number(destTasks[targetPos - 1].sort_order) : null;
        nextSort =
          targetPos < destTasks.length
            ? Number(destTasks[targetPos].sort_order)
            : null;
      } else {
        prevSort =
          destTasks.length > 0
            ? Number(destTasks[destTasks.length - 1].sort_order)
            : null;
        targetPos = destTasks.length;
      }

      const { sortOrder, needsRebalance } = computeMidpointSortOrder(
        prevSort,
        nextSort
      );

      const updRes = await runWorkspacesQuery<{
        version: number;
        updated_at: Date | string;
      }>(
        client,
        'kanban.move.update_task',
        `UPDATE ws_tasks
            SET board_id = $2,
                column_id = $3,
                status = $4,
                position = $5,
                sort_order = $6,
                version = version + 1,
                updated_at = NOW()
          WHERE task_id = $1
          RETURNING version, updated_at`,
        [
          freshTask.task_id,
          targetColumn.board_id,
          targetColumn.column_id,
          targetColumn.mapped_status,
          targetPos,
          sortOrder,
        ]
      );
      const updRow = updRes.rows[0];
      movedSummary = {
        taskId: freshTask.task_id,
        boardId: targetColumn.board_id,
        columnId: targetColumn.column_id,
        status: targetColumn.mapped_status,
        position: targetPos,
        sortOrder,
        version: Number(updRow?.version ?? freshTask.version + 1),
        updatedAt: updRow?.updated_at ? toIso(updRow.updated_at) : new Date().toISOString(),
      };

      // Rebalanceo automático en 1 CTE únicamente cuando la brecha colapsa (< 0.001)
      if (needsRebalance) {
        await runWorkspacesQuery(
          client,
          'kanban.move.rebalance_column_cte',
          `WITH ranked AS (
             SELECT task_id,
                    ROW_NUMBER() OVER (
                      ORDER BY sort_order ASC, created_at ASC, task_id ASC
                    ) AS rn
               FROM ws_tasks
              WHERE column_id = $1
                AND archived_at IS NULL
                AND parent_task_id IS NOT DISTINCT FROM $2
           )
           UPDATE ws_tasks t
              SET sort_order = ranked.rn * 65535.0,
                  position = (ranked.rn - 1)::int
             FROM ranked
            WHERE t.task_id = ranked.task_id`,
          [targetColumn.column_id, freshTask.parent_task_id]
        );
      }

      await recordTaskActivityTx(client, {
        projectId: project.project_id,
        taskId: freshTask.task_id,
        actorAccountId: params.sittoAccountId,
        fieldName: isSameColumn ? 'sortOrder' : 'columnId',
        verb: 'MOVED',
        oldValue: freshTask.status,
        newValue: targetColumn.mapped_status,
        metadata: {
          fromColumnId: sourceColumnId,
          toColumnId: targetColumn.column_id,
          sortOrder,
          rebalanced: needsRebalance,
        },
      });

      const countsRes = await runWorkspacesQuery<{ column_id: string; cnt: number }>(
        client,
        'kanban.move.column_counts',
        `SELECT column_id, COUNT(*)::int AS cnt
           FROM ws_tasks
          WHERE board_id = $1
            AND parent_task_id IS NULL
            AND archived_at IS NULL
            AND column_id IS NOT NULL
          GROUP BY column_id`,
        [targetColumn.board_id]
      );
      for (const row of countsRes.rows) {
        columnCounts[row.column_id] = Number(row.cnt ?? 0);
      }

      await runWorkspacesQuery(
        client,
        'kanban.move.touch_project',
        `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
        [project.project_id]
      );
    }
  );

  if (params.light) {
    return {
      task: null,
      movedTask: movedSummary ?? undefined,
      wipWarning,
      columnCounts,
    };
  }

  const updatedTask = await getTaskDetail({
    taskId: params.taskId,
    sittoAccountId: params.sittoAccountId,
  });
  return { task: updatedTask, movedTask: movedSummary ?? undefined, wipWarning, columnCounts };
}

export async function moveKanbanTasksBatch(params: {
  projectId: string;
  sittoAccountId: string;
  moves: MoveKanbanBatchItemInput[];
}): Promise<MoveKanbanTasksBatchResultDto> {
  await ensureWorkspacesPgSchema();
  const validProjectId = assertUuid(params.projectId, 'projectId');
  const moves = Array.isArray(params.moves) ? params.moves : [];
  if (moves.length === 0) {
    throw new WorkspacesPgError(
      422,
      'BATCH_EMPTY',
      'Debes enviar al menos un movimiento en el lote.'
    );
  }
  if (moves.length > 30) {
    throw new WorkspacesPgError(
      422,
      'BATCH_TOO_LARGE',
      'Se permiten hasta 30 movimientos por lote.'
    );
  }

  const results: MoveKanbanTasksBatchResultDto['results'] = [];
  const columnCounts: Record<string, number> = {};

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'kanban.move_batch',
    async (client) => {
      const access = await assertProjectAccess(
        validProjectId,
        params.sittoAccountId,
        client
      );
      if (access.membership.project_role === 'VIEWER') {
        throw new WorkspacesPgError(
          403,
          'VIEWER_READ_ONLY',
          'Tu rol en este proyecto es Observador (solo lectura).'
        );
      }

      const colsRes = await runWorkspacesQuery<RawKanbanColumnRow>(
        client,
        'kanban.move_batch.columns',
        `SELECT column_id, board_id, project_id, name, mapped_status, color, wip_limit, wip_mode, position, is_done_column
           FROM ws_kanban_columns
          WHERE project_id = $1
          ORDER BY position ASC`,
        [validProjectId]
      );
      const colById = new Map(colsRes.rows.map((c) => [c.column_id, c]));
      let touchedBoardId: string | null = colsRes.rows[0]?.board_id ?? null;

      // Orden determinístico por task_id para eliminar deadlocks cuando dos batches cruzan tarjetas.
      const orderedTaskIds = Array.from(
        new Set(moves.map((m) => assertUuid(m.taskId, 'taskId')))
      ).sort();
      const lockedTasksRes = await runWorkspacesQuery<{
        task_id: string;
        board_id: string | null;
        column_id: string | null;
        status: TaskStatus;
        parent_task_id: string | null;
        work_item_type_id: string | null;
        estimate_points: number | null;
        version: number;
      }>(
        client,
        'kanban.move_batch.lock_tasks_ordered',
        `SELECT task_id, board_id, column_id, status, parent_task_id,
                work_item_type_id, estimate_points, version
           FROM ws_tasks
          WHERE project_id = $1 AND task_id = ANY($2::uuid[])
          ORDER BY task_id ASC
          FOR UPDATE`,
        [validProjectId, orderedTaskIds]
      );
      const freshTaskById = new Map(
        lockedTasksRes.rows.map((row) => [row.task_id, row])
      );

      for (const move of moves) {
        const taskId = assertUuid(move.taskId, 'taskId');
        const freshTask = freshTaskById.get(taskId);
        if (!freshTask) {
          throw new WorkspacesPgError(404, 'TASK_NOT_FOUND', 'Tarea no encontrada.');
        }

        if (
          move.expectedVersion !== undefined &&
          Number(move.expectedVersion) !== Number(freshTask.version ?? 1)
        ) {
          throw new WorkspacesPgError(
            409,
            'VERSION_CONFLICT',
            'La tarjeta cambió mientras la movías. Actualiza el tablero.'
          );
        }

        let targetColumn: RawKanbanColumnRow | null = null;
        if (move.targetColumnId && String(move.targetColumnId).trim() !== '') {
          const colId = assertUuid(String(move.targetColumnId), 'targetColumnId');
          targetColumn = colById.get(colId) ?? null;
          if (!targetColumn) {
            throw new WorkspacesPgError(
              422,
              'INVALID_COLUMN',
              'La columna destino no pertenece a este proyecto.'
            );
          }
        } else if (move.targetStatus) {
          if (!VALID_TASK_STATUSES.has(move.targetStatus)) {
            throw new WorkspacesPgError(
              422,
              'INVALID_TASK_STATUS',
              'Estado destino inválido.'
            );
          }
          const boardId: string | null = freshTask.board_id ?? touchedBoardId;
          targetColumn =
            colsRes.rows.find(
              (c) => (!boardId || c.board_id === boardId) && c.mapped_status === move.targetStatus
            ) ??
            colsRes.rows.find((c) => c.mapped_status === move.targetStatus) ??
            null;
        } else {
          throw new WorkspacesPgError(
            422,
            'TARGET_COLUMN_REQUIRED',
            'Indica la columna o estado destino para mover la tarjeta.'
          );
        }

        if (!targetColumn) {
          throw new WorkspacesPgError(
            422,
            'COLUMN_NOT_FOUND',
            'No se encontró columna destino en el tablero.'
          );
        }
        touchedBoardId = targetColumn.board_id;

        const sourceColumnId = freshTask.column_id;
        const isSameColumn = sourceColumnId === targetColumn.column_id;

        const destTasksRes = await runWorkspacesQuery<{
          task_id: string;
          sort_order: number;
        }>(
          client,
          'kanban.move_batch.dest_tasks',
          `SELECT task_id, sort_order
             FROM ws_tasks
            WHERE column_id = $1
              AND task_id <> $2
              AND archived_at IS NULL
              AND parent_task_id IS NOT DISTINCT FROM $3
            ORDER BY sort_order ASC, created_at ASC, task_id ASC`,
          [targetColumn.column_id, freshTask.task_id, freshTask.parent_task_id]
        );

        let itemWipWarning: MoveKanbanTaskResultDto['wipWarning'] = null;
        if (!freshTask.parent_task_id && targetColumn.wip_limit !== null) {
          const wip = evaluateWipTransition({
            currentCountInTarget: isSameColumn
              ? destTasksRes.rows.length + 1
              : destTasksRes.rows.length,
            wipLimit: targetColumn.wip_limit,
            wipMode: targetColumn.wip_mode,
            isSameColumn,
          });
          if (wip.blocked) {
            throw new WorkspacesPgError(
              422,
              'WIP_LIMIT_EXCEEDED',
              `La columna "${targetColumn.name}" superó su límite WIP estricto (${targetColumn.wip_limit}).`
            );
          }
          if (wip.exceeded) {
            itemWipWarning = {
              columnId: targetColumn.column_id,
              columnName: targetColumn.name,
              count: wip.nextCount,
              wipLimit: targetColumn.wip_limit,
            };
          }
        }

        if (!isSameColumn) {
          await assertWorkflowTransitionAllowedTx(client, {
            projectId: validProjectId,
            taskId: freshTask.task_id,
            workItemTypeId: freshTask.work_item_type_id,
            fromColumnId: sourceColumnId,
            toColumnId: targetColumn.column_id,
            actorRole: access.membership.project_role,
            hasEstimate:
              freshTask.estimate_points !== null &&
              freshTask.estimate_points !== undefined,
          });
        }

        const destTasks = destTasksRes.rows;
        let prevSort: number | null = null;
        let nextSort: number | null = null;
        let targetPos = destTasks.length;

        const hasPrev = Boolean(move.prevTaskId && String(move.prevTaskId).trim() !== '');
        const hasNext = Boolean(move.nextTaskId && String(move.nextTaskId).trim() !== '');

        if (hasPrev || hasNext) {
          const prevIdx = hasPrev
            ? destTasks.findIndex((r) => r.task_id === move.prevTaskId)
            : -1;
          const nextIdx = hasNext
            ? destTasks.findIndex((r) => r.task_id === move.nextTaskId)
            : -1;
          if (prevIdx >= 0 && nextIdx >= 0) {
            prevSort = Number(destTasks[prevIdx].sort_order);
            nextSort = Number(destTasks[nextIdx].sort_order);
            targetPos = nextIdx;
          } else if (prevIdx >= 0) {
            prevSort = Number(destTasks[prevIdx].sort_order);
            nextSort =
              prevIdx + 1 < destTasks.length
                ? Number(destTasks[prevIdx + 1].sort_order)
                : null;
            targetPos = prevIdx + 1;
          } else if (nextIdx >= 0) {
            prevSort =
              nextIdx - 1 >= 0 ? Number(destTasks[nextIdx - 1].sort_order) : null;
            nextSort = Number(destTasks[nextIdx].sort_order);
            targetPos = nextIdx;
          } else {
            prevSort =
              destTasks.length > 0
                ? Number(destTasks[destTasks.length - 1].sort_order)
                : null;
            targetPos = destTasks.length;
          }
        } else if (
          move.targetPosition !== undefined &&
          Number.isFinite(Number(move.targetPosition))
        ) {
          targetPos = Math.min(
            Math.max(0, Math.trunc(Number(move.targetPosition))),
            destTasks.length
          );
          prevSort =
            targetPos > 0 ? Number(destTasks[targetPos - 1].sort_order) : null;
          nextSort =
            targetPos < destTasks.length
              ? Number(destTasks[targetPos].sort_order)
              : null;
        } else {
          prevSort =
            destTasks.length > 0
              ? Number(destTasks[destTasks.length - 1].sort_order)
              : null;
          targetPos = destTasks.length;
        }

        const { sortOrder, needsRebalance } = computeMidpointSortOrder(
          prevSort,
          nextSort
        );

        const updRes = await runWorkspacesQuery<{
          version: number;
          updated_at: Date | string;
        }>(
          client,
          'kanban.move_batch.update_task',
          `UPDATE ws_tasks
              SET board_id = $2,
                  column_id = $3,
                  status = $4,
                  position = $5,
                  sort_order = $6,
                  version = version + 1,
                  updated_at = NOW()
            WHERE task_id = $1
            RETURNING version, updated_at`,
          [
            freshTask.task_id,
            targetColumn.board_id,
            targetColumn.column_id,
            targetColumn.mapped_status,
            targetPos,
            sortOrder,
          ]
        );
        const updRow = updRes.rows[0];

        if (needsRebalance) {
          await runWorkspacesQuery(
            client,
            'kanban.move_batch.rebalance_column_cte',
            `WITH ranked AS (
               SELECT task_id,
                      ROW_NUMBER() OVER (
                        ORDER BY sort_order ASC, created_at ASC, task_id ASC
                      ) AS rn
                 FROM ws_tasks
                WHERE column_id = $1
                  AND archived_at IS NULL
                  AND parent_task_id IS NOT DISTINCT FROM $2
             )
             UPDATE ws_tasks t
                SET sort_order = ranked.rn * 65535.0,
                    position = (ranked.rn - 1)::int
               FROM ranked
              WHERE t.task_id = ranked.task_id`,
            [targetColumn.column_id, freshTask.parent_task_id]
          );
        }

        await recordTaskActivityTx(client, {
          projectId: validProjectId,
          taskId: freshTask.task_id,
          actorAccountId: params.sittoAccountId,
          fieldName: isSameColumn ? 'sortOrder' : 'columnId',
          verb: 'MOVED',
          oldValue: freshTask.status,
          newValue: targetColumn.mapped_status,
          metadata: {
            fromColumnId: sourceColumnId,
            toColumnId: targetColumn.column_id,
            sortOrder,
            rebalanced: needsRebalance,
            batch: true,
          },
        });

        results.push({
          taskId: freshTask.task_id,
          boardId: targetColumn.board_id,
          columnId: targetColumn.column_id,
          status: targetColumn.mapped_status,
          position: targetPos,
          sortOrder,
          version: Number(updRow?.version ?? freshTask.version + 1),
          updatedAt: updRow?.updated_at
            ? toIso(updRow.updated_at)
            : new Date().toISOString(),
          wipWarning: itemWipWarning,
        });
      }

      if (touchedBoardId) {
        const countsRes = await runWorkspacesQuery<{ column_id: string; cnt: number }>(
          client,
          'kanban.move_batch.column_counts',
          `SELECT column_id, COUNT(*)::int AS cnt
             FROM ws_tasks
            WHERE board_id = $1
              AND parent_task_id IS NULL
              AND archived_at IS NULL
              AND column_id IS NOT NULL
            GROUP BY column_id`,
          [touchedBoardId]
        );
        for (const row of countsRes.rows) {
          columnCounts[row.column_id] = Number(row.cnt ?? 0);
        }
      }

      await runWorkspacesQuery(
        client,
        'kanban.move_batch.touch_project',
        `UPDATE ws_projects SET updated_at = NOW() WHERE project_id = $1`,
        [validProjectId]
      );
    }
  );

  return { results, columnCounts };
}
