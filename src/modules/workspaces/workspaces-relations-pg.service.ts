// ============================================================================
// SITTO WORKSPACES — RELACIONES ENTRE TAREAS (BLOCKS / RELATES_TO / DUPLICATE_OF)
// Con detección de ciclos BLOCKS y auditoría automática en ws_task_activity.
// ============================================================================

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
  assertUuid,
  resolveTaskProjectMembership,
  toIso,
  WorkspacesPgError,
  type TaskPriority,
  type TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeProjectPermissions,
  type TaskRelationType,
} from '@/modules/workspaces/workspaces-rbac';

export interface TaskRelationPeerDto {
  taskId: string;
  code: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
}

export interface TaskRelationDto {
  relationId: string;
  projectId: string;
  sourceTaskId: string;
  targetTaskId: string;
  relationType: TaskRelationType;
  direction: 'OUTBOUND' | 'INBOUND';
  peerTask: TaskRelationPeerDto;
  createdBy: string;
  createdAt: string;
}

const VALID_RELATION_TYPES = new Set<TaskRelationType>([
  'BLOCKS',
  'RELATES_TO',
  'DUPLICATE_OF',
]);

export async function listTaskRelations(params: {
  taskId: string;
  sittoAccountId: string;
}): Promise<TaskRelationDto[]> {
  await ensureWorkspacesPgSchema();
  const { task } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  const wsPool = getWorkspacesPgPool();

  const res = await runWorkspacesQuery<{
    relation_id: string;
    project_id: string;
    source_task_id: string;
    target_task_id: string;
    relation_type: TaskRelationType;
    created_by: string;
    created_at: Date | string;
    peer_task_id: string;
    peer_code: string;
    peer_title: string;
    peer_status: TaskStatus;
    peer_priority: TaskPriority;
  }>(
    wsPool,
    'relations.list_by_task',
    `SELECT r.relation_id, r.project_id, r.source_task_id, r.target_task_id,
            r.relation_type, r.created_by, r.created_at,
            peer.task_id AS peer_task_id, peer.code AS peer_code,
            peer.title AS peer_title, peer.status AS peer_status,
            peer.priority AS peer_priority
       FROM ws_task_relations r
       JOIN ws_tasks peer
         ON peer.task_id = CASE
              WHEN r.source_task_id = $1 THEN r.target_task_id
              ELSE r.source_task_id
            END
      WHERE r.source_task_id = $1 OR r.target_task_id = $1
      ORDER BY r.created_at DESC
      LIMIT 100`,
    [task.task_id]
  );

  return res.rows.map((r) => ({
    relationId: r.relation_id,
    projectId: r.project_id,
    sourceTaskId: r.source_task_id,
    targetTaskId: r.target_task_id,
    relationType: r.relation_type,
    direction: r.source_task_id === task.task_id ? 'OUTBOUND' : 'INBOUND',
    peerTask: {
      taskId: r.peer_task_id,
      code: r.peer_code,
      title: r.peer_title,
      status: r.peer_status,
      priority: r.peer_priority,
    },
    createdBy: r.created_by,
    createdAt: toIso(r.created_at),
  }));
}

export async function createTaskRelation(params: {
  sourceTaskId: string;
  targetTaskId: string;
  relationType: TaskRelationType;
  sittoAccountId: string;
}): Promise<TaskRelationDto> {
  const sourceId = assertUuid(params.sourceTaskId, 'sourceTaskId');
  const targetId = assertUuid(params.targetTaskId, 'targetTaskId');
  if (sourceId === targetId) {
    throw new WorkspacesPgError(
      422,
      'SELF_RELATION_FORBIDDEN',
      'Una tarea no puede relacionarse consigo misma.'
    );
  }
  const relType = String(params.relationType ?? '')
    .trim()
    .toUpperCase() as TaskRelationType;
  if (!VALID_RELATION_TYPES.has(relType)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_RELATION_TYPE',
      'Tipo de relación inválido. Use BLOCKS, RELATES_TO o DUPLICATE_OF.'
    );
  }

  await ensureWorkspacesPgSchema();
  const relationId = generateUuidV7();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'relations.create',
    async (client) => {
      const { task: srcTask, project, membership } =
        await resolveTaskProjectMembership(sourceId, params.sittoAccountId, client);
      if (!computeProjectPermissions(membership.project_role).canMutateTasks) {
        throw new WorkspacesPgError(
          403,
          'VIEWER_READ_ONLY',
          'Tu rol en este proyecto es Observador (solo lectura).'
        );
      }

      const tgtRes = await runWorkspacesQuery<{
        task_id: string;
        project_id: string;
        code: string;
      }>(
        client,
        'relations.lookup_target',
        `SELECT task_id, project_id, code FROM ws_tasks WHERE task_id = $1 LIMIT 1`,
        [targetId]
      );
      if (
        tgtRes.rows.length === 0 ||
        tgtRes.rows[0].project_id !== project.project_id
      ) {
        throw new WorkspacesPgError(
          422,
          'RELATION_PROJECT_MISMATCH',
          'Ambas tareas deben pertenecer al mismo proyecto.'
        );
      }

      if (relType === 'BLOCKS') {
        const cycleRes = await runWorkspacesQuery<{ ok: number }>(
          client,
          'relations.check_blocks_cycle',
          `WITH RECURSIVE reach AS (
             SELECT target_task_id
               FROM ws_task_relations
              WHERE project_id = $1
                AND relation_type = 'BLOCKS'
                AND source_task_id = $2
             UNION
             SELECT r.target_task_id
               FROM ws_task_relations r
               JOIN reach rc ON rc.target_task_id = r.source_task_id
              WHERE r.project_id = $1
                AND r.relation_type = 'BLOCKS'
           )
           SELECT 1 AS ok FROM reach WHERE target_task_id = $3 LIMIT 1`,
          [project.project_id, targetId, sourceId]
        );
        if (cycleRes.rows.length > 0) {
          throw new WorkspacesPgError(
            422,
            'RELATION_CYCLE_DETECTED',
            'Relación rechazada: generaría un bloqueo circular entre tareas.'
          );
        }
      }

      const dupRes = await runWorkspacesQuery<{ relation_id: string }>(
        client,
        'relations.check_dup',
        `SELECT relation_id
           FROM ws_task_relations
          WHERE source_task_id = $1
            AND target_task_id = $2
            AND relation_type = $3
          LIMIT 1`,
        [sourceId, targetId, relType]
      );
      if (dupRes.rows.length > 0) {
        throw new WorkspacesPgError(
          409,
          'RELATION_ALREADY_EXISTS',
          'Esta relación entre tareas ya existe.'
        );
      }

      await runWorkspacesQuery(
        client,
        'relations.insert',
        `INSERT INTO ws_task_relations (
           relation_id, project_id, source_task_id, target_task_id, relation_type, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          relationId,
          project.project_id,
          sourceId,
          targetId,
          relType,
          params.sittoAccountId,
        ]
      );

      await recordTaskActivityTx(client, {
        projectId: project.project_id,
        taskId: srcTask.task_id,
        actorAccountId: params.sittoAccountId,
        fieldName: 'relation',
        verb: 'LINKED',
        newValue: `${relType} -> ${tgtRes.rows[0].code}`,
        metadata: { targetTaskId: targetId, relationType: relType },
      });
    }
  );

  const relations = await listTaskRelations({
    taskId: sourceId,
    sittoAccountId: params.sittoAccountId,
  });
  const created = relations.find((r) => r.relationId === relationId);
  if (!created) {
    throw new WorkspacesPgError(
      500,
      'RELATION_LOAD_FAILED',
      'No se pudo recuperar la relación creada.'
    );
  }
  return created;
}

export async function deleteTaskRelation(params: {
  taskId: string;
  relationId: string;
  sittoAccountId: string;
}): Promise<void> {
  const validTaskId = assertUuid(params.taskId, 'taskId');
  const validRelationId = assertUuid(params.relationId, 'relationId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId },
    'relations.delete',
    async (client) => {
      const { task, project, membership } = await resolveTaskProjectMembership(
        validTaskId,
        params.sittoAccountId,
        client
      );
      if (!computeProjectPermissions(membership.project_role).canMutateTasks) {
        throw new WorkspacesPgError(
          403,
          'VIEWER_READ_ONLY',
          'Tu rol en este proyecto es Observador (solo lectura).'
        );
      }
      const delRes = await runWorkspacesQuery(
        client,
        'relations.delete_row',
        `DELETE FROM ws_task_relations
          WHERE relation_id = $1
            AND project_id = $2
            AND (source_task_id = $3 OR target_task_id = $3)`,
        [validRelationId, project.project_id, task.task_id]
      );
      if (delRes.rowCount === 0) {
        throw new WorkspacesPgError(
          404,
          'RELATION_NOT_FOUND',
          'Relación no encontrada en esta tarea.'
        );
      }
    }
  );
}
