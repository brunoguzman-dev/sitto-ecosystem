// ============================================================================
// SITTO WORKSPACES — BITÁCORA INMUTABLE DE ACTIVIDAD DE TAREAS (PLANE DIFF LOG)
// ============================================================================

import type { PoolClient } from 'pg';
import { runWorkspacesQuery } from '@/modules/workspaces/workspaces-db';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  hydrateIamProfilesMap,
  resolveTaskProjectMembership,
  toIso,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { TaskActivityVerb } from '@/modules/workspaces/workspaces-rbac';

export interface TaskActivityDto {
  activityId: string;
  projectId: string;
  taskId: string;
  actorAccountId: string;
  actorHandle: string;
  actorName: string;
  actorAvatarUrl: string | null;
  fieldName: string;
  verb: TaskActivityVerb;
  oldValue: string | null;
  newValue: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export async function recordTaskActivityTx(
  client: PoolClient,
  params: {
    projectId: string;
    taskId: string;
    actorAccountId: string;
    fieldName: string;
    verb: TaskActivityVerb;
    oldValue?: string | null;
    newValue?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await runWorkspacesQuery(
    client,
    'activity.insert',
    `INSERT INTO ws_task_activity (
       project_id, task_id, actor_account_id, field_name, verb, old_value, new_value, metadata_json
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      params.projectId,
      params.taskId,
      params.actorAccountId,
      params.fieldName.slice(0, 40),
      params.verb,
      params.oldValue !== undefined && params.oldValue !== null
        ? String(params.oldValue).slice(0, 500)
        : null,
      params.newValue !== undefined && params.newValue !== null
        ? String(params.newValue).slice(0, 500)
        : null,
      JSON.stringify(params.metadata ?? {}),
    ]
  );
}

export async function listTaskActivity(params: {
  taskId: string;
  sittoAccountId: string;
  limit?: number;
}): Promise<TaskActivityDto[]> {
  await ensureWorkspacesPgSchema();
  const { task } = await resolveTaskProjectMembership(
    params.taskId,
    params.sittoAccountId
  );
  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 50)), 100);
  const wsPool = getWorkspacesPgPool();

  const res = await runWorkspacesQuery<{
    activity_id: string | number;
    project_id: string;
    task_id: string;
    actor_account_id: string;
    field_name: string;
    verb: TaskActivityVerb;
    old_value: string | null;
    new_value: string | null;
    metadata_json: Record<string, unknown> | null;
    created_at: Date | string;
  }>(
    wsPool,
    'activity.list_by_task',
    `SELECT activity_id, project_id, task_id, actor_account_id, field_name,
            verb, old_value, new_value, metadata_json, created_at
       FROM ws_task_activity
      WHERE task_id = $1
      ORDER BY created_at DESC, activity_id DESC
      LIMIT $2`,
    [task.task_id, limit]
  );

  const profiles = await hydrateIamProfilesMap(
    res.rows.map((r) => r.actor_account_id)
  );

  return res.rows.map((row) => {
    const profile = profiles.get(row.actor_account_id);
    return {
      activityId: String(row.activity_id),
      projectId: row.project_id,
      taskId: row.task_id,
      actorAccountId: row.actor_account_id,
      actorHandle: profile?.handle ?? 'usuario',
      actorName: profile?.fullName ?? 'Integrante Sitto',
      actorAvatarUrl: profile?.avatarUrl ?? null,
      fieldName: row.field_name,
      verb: row.verb,
      oldValue: row.old_value ?? null,
      newValue: row.new_value ?? null,
      metadata:
        row.metadata_json && typeof row.metadata_json === 'object'
          ? row.metadata_json
          : {},
      createdAt: toIso(row.created_at),
    };
  });
}
