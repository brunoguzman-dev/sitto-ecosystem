import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { POST as projectsPost } from '@/app/api/v1/workspaces/projects/route';
import { POST as projectTasksPost } from '@/app/api/v1/workspaces/projects/[projectId]/tasks/route';
import { POST as taskMovePost } from '@/app/api/v1/workspaces/tasks/[taskId]/move/route';
import { POST as taskMoveBatchPost } from '@/app/api/v1/workspaces/projects/[projectId]/tasks/move-batch/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_session=([^;]+)/);
  return match ? match[1] : '';
}

describe('Módulo 3.9 — Optimización Kanban (Light Move & Batch Move en 1 TX)', () => {
  const suffix = Date.now().toString(36).slice(-5);
  const handle = `m39.kan.${suffix}`;
  let createdProjectId: string | null = null;
  let createdAccountId: string | null = null;

  beforeEach(() => {
    resetIamPgRateLimiterForTest();
  });

  it('ejecuta moveKanbanTask light=true sin sobrecarga y moveKanbanTasksBatch atómicamente con validación de versión', async () => {
    try {
      const regRes = await dbRegisterPost(
        new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Tester Kanban Batch',
            handle,
            email: `${handle}@sitto.test.py`,
            password: 'M39Seguro#2026PY!',
            mode: 'CUENTA_SOLA',
          }),
        })
      );
      expect(regRes.status).toBe(201);
      const token = extractSessionCookie(regRes);
      const regJson = (await regRes.json()) as {
        account: { sittoAccountId: string };
      };
      createdAccountId = regJson.account.sittoAccountId;

      const projRes = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: `Kanban Opt ${suffix}`,
            code: `KOPT${suffix.toUpperCase()}`,
          }),
        })
      );
      expect(projRes.status).toBe(201);
      const projJson = (await projRes.json()) as {
        project: { projectId: string };
      };
      const projectId = projJson.project.projectId;
      createdProjectId = projectId;

      const makeTask = async (title: string) => {
        const res = await projectTasksPost(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ title, status: 'BACKLOG' }),
            }
          ),
          { params: { projectId } }
        );
        expect(res.status).toBe(201);
        const json = (await res.json()) as {
          task: { taskId: string; version: number };
        };
        return json.task;
      };

      const t1 = await makeTask('Tarjeta 1');
      const t2 = await makeTask('Tarjeta 2');
      const t3 = await makeTask('Tarjeta 3');

      // 1. Light single move -> task: null, movedTask poblado
      const lightRes = await taskMovePost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.taskId}/move`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              targetStatus: 'IN_PROGRESS',
              expectedVersion: t1.version,
              light: true,
            }),
          }
        ),
        { params: { taskId: t1.taskId } }
      );
      expect(lightRes.status).toBe(200);
      const lightJson = (await lightRes.json()) as {
        ok: boolean;
        task: unknown;
        movedTask?: { taskId: string; status: string; version: number };
        columnCounts: Record<string, number>;
      };
      expect(lightJson.ok).toBe(true);
      expect(lightJson.task).toBeNull();
      expect(lightJson.movedTask?.taskId).toBe(t1.taskId);
      expect(lightJson.movedTask?.status).toBe('IN_PROGRESS');
      expect(lightJson.movedTask?.version).toBe(2);

      // 2. Batch move (2 tarjetas en 1 transacción)
      const batchRes = await taskMoveBatchPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks/move-batch`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              moves: [
                {
                  taskId: t2.taskId,
                  targetStatus: 'TODO',
                  expectedVersion: t2.version,
                },
                {
                  taskId: t3.taskId,
                  targetStatus: 'DONE',
                  expectedVersion: t3.version,
                },
              ],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(batchRes.status).toBe(200);
      const batchJson = (await batchRes.json()) as {
        ok: boolean;
        results: Array<{ taskId: string; status: string; version: number }>;
      };
      expect(batchJson.ok).toBe(true);
      expect(batchJson.results).toHaveLength(2);
      expect(batchJson.results[0]).toMatchObject({
        taskId: t2.taskId,
        status: 'TODO',
        version: 2,
      });
      expect(batchJson.results[1]).toMatchObject({
        taskId: t3.taskId,
        status: 'DONE',
        version: 2,
      });

      // 3. Versión desactualizada en batch debe rechazar con 409 VERSION_CONFLICT
      const conflictRes = await taskMoveBatchPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks/move-batch`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              moves: [
                {
                  taskId: t2.taskId,
                  targetStatus: 'IN_PROGRESS',
                  expectedVersion: 1,
                },
              ],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(conflictRes.status).toBe(409);
    } finally {
      if (createdProjectId) {
        await getWorkspacesPgPool()
          .query(`DELETE FROM ws_projects WHERE project_id = $1`, [createdProjectId])
          .catch(() => {});
      }
      if (createdAccountId) {
        const iamPool = new Pool({ connectionString: IAM_URL, max: 2 });
        await iamPool
          .query(`DELETE FROM iam_accounts WHERE sitto_account_id = $1`, [createdAccountId])
          .catch(() => {});
        await iamPool.end();
      }
    }
  }, 30_000);
});
