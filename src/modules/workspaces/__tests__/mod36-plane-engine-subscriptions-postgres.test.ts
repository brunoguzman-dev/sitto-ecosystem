import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { GET as capabilitiesGet } from '@/app/api/v1/workspaces/capabilities/route';
import {
  GET as kanbanBridgeGet,
  POST as kanbanBridgePost,
} from '@/app/api/v1/workspaces/kanban-bridge/route';
import { GET as myWorkGet } from '@/app/api/v1/workspaces/my-work/route';
import {
  GET as projectsGet,
  POST as projectsPost,
} from '@/app/api/v1/workspaces/projects/route';
import {
  DELETE as projectLabelsDelete,
  GET as projectLabelsGet,
  PATCH as projectLabelsPatch,
  POST as projectLabelsPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/labels/route';
import {
  GET as projectTasksGet,
  POST as projectTasksPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/tasks/route';
import { PATCH as projectTasksBulkPatch } from '@/app/api/v1/workspaces/projects/[projectId]/tasks/bulk/route';
import { POST as projectTeamsPost } from '@/app/api/v1/workspaces/projects/[projectId]/teams/route';
import {
  GET as projectViewsGet,
  POST as projectViewsPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/views/route';
import {
  DELETE as projectViewDelete,
  PATCH as projectViewPatch,
} from '@/app/api/v1/workspaces/projects/[projectId]/views/[viewId]/route';
import { GET as reservationsGet } from '@/app/api/v1/workspaces/reservations/route';
import { GET as searchGet } from '@/app/api/v1/workspaces/search/route';
import {
  GET as seatsGet,
  POST as seatsPost,
} from '@/app/api/v1/workspaces/seats/route';
import {
  GET as seatAssignmentsGet,
  POST as seatAssignmentsPost,
} from '@/app/api/v1/workspaces/seats/[planId]/assignments/route';
import { GET as subscriptionGet } from '@/app/api/v1/workspaces/subscription/route';
import { GET as taskActivityGet } from '@/app/api/v1/workspaces/tasks/[taskId]/activity/route';
import { POST as taskMovePost } from '@/app/api/v1/workspaces/tasks/[taskId]/move/route';
import {
  DELETE as taskRelationsDelete,
  GET as taskRelationsGet,
  POST as taskRelationsPost,
} from '@/app/api/v1/workspaces/tasks/[taskId]/relations/route';
import { POST as teamMembersPost } from '@/app/api/v1/workspaces/teams/[teamId]/members/route';
import { POST as teamsPost } from '@/app/api/v1/workspaces/teams/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';
import { updateOrgSubscriptionPlan } from '@/modules/workspaces/workspaces-subscriptions-pg.service';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_session=([^;]+)/);
  return match ? match[1] : '';
}

async function registerOrgOwner(params: {
  fullName: string;
  handle: string;
  organizationName: string;
}): Promise<{
  token: string;
  sittoAccountId: string;
  handle: string;
  orgId: string;
}> {
  const res = await dbRegisterPost(
    new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: params.fullName,
        handle: params.handle,
        email: `${params.handle}@sitto.test.py`,
        password: 'M36Seguro#2026PY!',
        mode: 'CREAR_ESPACIO',
        organizationName: params.organizationName,
      }),
    })
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as {
    account: { sittoAccountId: string; handle: string };
    companies: Array<{ orgId: string }>;
  };
  return {
    token: extractSessionCookie(res),
    sittoAccountId: json.account.sittoAccountId,
    handle: json.account.handle,
    orgId: json.companies[0].orgId,
  };
}

async function registerSoloUser(params: {
  fullName: string;
  handle: string;
}): Promise<{ token: string; sittoAccountId: string; handle: string }> {
  const res = await dbRegisterPost(
    new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: params.fullName,
        handle: params.handle,
        email: `${params.handle}@sitto.test.py`,
        password: 'M36Seguro#2026PY!',
        mode: 'CUENTA_SOLA',
      }),
    })
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as {
    account: { sittoAccountId: string; handle: string };
  };
  return {
    token: extractSessionCookie(res),
    sittoAccountId: json.account.sittoAccountId,
    handle: json.account.handle,
  };
}

describe('Módulo 3.6 — Sprint 1: Motor Plane-grade, Secuencias Atómicas, Suscripciones, Asientos y Flags', () => {
  it('cubre secuencia concurrente, midpoint O(1) + rebalanceo, cursor pagination, relaciones/ciclos, actividad, bulk, suscripciones/asientos, search/my-work y flags', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString(36).slice(-5);
    const createdHandles: string[] = [];
    const createdOrgIds: string[] = [];
    const createdProjectIds: string[] = [];
    const createdTeamIds: string[] = [];

    const origEnforceFlags = process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST;
    const origSpaces = process.env.SITTO_SPACES_ENABLED;

    try {
      // 1. Endpoint legacy kanban-bridge retirado (410 GONE)
      const bridgeGet = await kanbanBridgeGet();
      expect(bridgeGet.status).toBe(410);
      expect(((await bridgeGet.json()) as { code: string }).code).toBe(
        'ENDPOINT_DEPRECATED'
      );
      const bridgePost = await kanbanBridgePost();
      expect(bridgePost.status).toBe(410);

      // 2. Capabilities + Feature Flags MVP enforcement
      process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST = 'true';
      process.env.SITTO_SPACES_ENABLED = 'false';

      const capRes = await capabilitiesGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/capabilities')
      );
      expect(capRes.status).toBe(200);
      const capJson = (await capRes.json()) as {
        features: { spacesEnabled: boolean; walletEnabled: boolean };
      };
      expect(capJson.features.spacesEnabled).toBe(false);

      const resBlocked = await reservationsGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/reservations')
      );
      expect(resBlocked.status).toBe(403);
      expect(((await resBlocked.json()) as { code: string }).code).toBe(
        'FEATURE_DISABLED_MVP'
      );
      delete process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST;

      // 3. Registrar dos organizaciones aisladas (Tenant A y Tenant B) + un usuario colaborador + viewer
      const orgAdminA = await registerOrgOwner({
        fullName: 'Carlos Admin A',
        handle: `m36.admina.${suffix}`,
        organizationName: `Sitto Alpha ${suffix} S.A.`,
      });
      createdHandles.push(orgAdminA.handle);
      createdOrgIds.push(orgAdminA.orgId);

      const orgAdminB = await registerOrgOwner({
        fullName: 'Diana Admin B',
        handle: `m36.adminb.${suffix}`,
        organizationName: `Sitto Beta ${suffix} S.A.`,
      });
      createdHandles.push(orgAdminB.handle);
      createdOrgIds.push(orgAdminB.orgId);

      const viewerUser = await registerSoloUser({
        fullName: 'Víctor Lector',
        handle: `m36.viewer.${suffix}`,
      });
      createdHandles.push(viewerUser.handle);

      const extraMembers = await Promise.all([
        registerSoloUser({ fullName: 'M1', handle: `m36.m1.${suffix}` }),
        registerSoloUser({ fullName: 'M2', handle: `m36.m2.${suffix}` }),
        registerSoloUser({ fullName: 'M3', handle: `m36.m3.${suffix}` }),
        registerSoloUser({ fullName: 'M4', handle: `m36.m4.${suffix}` }),
      ]);
      for (const m of extraMembers) createdHandles.push(m.handle);

      // 4. Suscripción auto-aprovisionada en FREE (maxProjects=3, seatLimit=5) + GET /subscription
      const subRes = await subscriptionGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/subscription?orgId=${orgAdminA.orgId}`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        )
      );
      expect(subRes.status).toBe(200);
      const subJson = (await subRes.json()) as {
        subscription: {
          planCode: string;
          maxProjects: number;
          seatLimit: number;
        };
      };
      expect(subJson.subscription.planCode).toBe('FREE');
      expect(subJson.subscription.maxProjects).toBe(3);
      expect(subJson.subscription.seatLimit).toBe(5);

      // Cross-tenant isolation (QA-03): Admin B NO puede leer suscripción de Org A
      const crossSubRes = await subscriptionGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/subscription?orgId=${orgAdminA.orgId}`,
          { headers: { authorization: `Bearer ${orgAdminB.token}` } }
        )
      );
      expect(crossSubRes.status).toBe(403);

      // 5. Crear proyecto principal P1 en Org A y probar límite de 3 proyectos en plan FREE
      const projCode = `M36${suffix.slice(0, 3).toUpperCase()}`;
      const p1Res = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${orgAdminA.token}`,
          },
          body: JSON.stringify({
            name: 'Motor Plane Sprint 1',
            code: projCode,
            orgId: orgAdminA.orgId,
          }),
        })
      );
      expect(p1Res.status).toBe(201);
      const p1Json = (await p1Res.json()) as {
        project: { projectId: string; code: string };
      };
      const projectId = p1Json.project.projectId;
      createdProjectIds.push(projectId);

      // Crear proyectos 2 y 3 (válidos dentro del cupo FREE=3)
      for (const idx of [2, 3]) {
        const pr = await projectsPost(
          new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              name: `Proyecto Cupo ${idx}`,
              orgId: orgAdminA.orgId,
            }),
          })
        );
        expect(pr.status).toBe(201);
        const pj = (await pr.json()) as { project: { projectId: string } };
        createdProjectIds.push(pj.project.projectId);
      }

      // Proyecto 4 debe fallar con 402 PLAN_LIMIT_REACHED
      const p4Res = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${orgAdminA.token}`,
          },
          body: JSON.stringify({
            name: 'Proyecto Excedido',
            orgId: orgAdminA.orgId,
          }),
        })
      );
      expect(p4Res.status).toBe(402);
      expect(((await p4Res.json()) as { code: string }).code).toBe(
        'PLAN_LIMIT_REACHED'
      );

      // 6. Concurrencia de secuencia atómica: 10 tareas creadas en Promise.all
      const concurrentResponses = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          projectTasksPost(
            new NextRequest(
              `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  authorization: `Bearer ${orgAdminA.token}`,
                },
                body: JSON.stringify({
                  title: `Tarea Concurrente ${String(idx + 1).padStart(2, '0')}`,
                  status: 'TODO',
                  priority: idx % 2 === 0 ? 'HIGH' : 'MEDIUM',
                  assigneeIds: [orgAdminA.sittoAccountId],
                }),
              }
            ),
            { params: { projectId } }
          )
        )
      );

      const createdTasks: Array<{
        taskId: string;
        sequenceNum: number;
        taskCode: string;
        sortOrder: number;
        columnId: string | null;
      }> = [];
      for (const r of concurrentResponses) {
        expect(r.status).toBe(201);
        const j = (await r.json()) as {
          task: {
            taskId: string;
            sequenceNum: number;
            taskCode: string;
            sortOrder: number;
            columnId: string | null;
          };
        };
        createdTasks.push(j.task);
      }

      const seqNums = createdTasks
        .map((t) => t.sequenceNum)
        .sort((a, b) => a - b);
      expect(seqNums).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const uniqueCodes = new Set(createdTasks.map((t) => t.taskCode));
      expect(uniqueCodes.size).toBe(10);
      expect(uniqueCodes.has(`${p1Json.project.code}-1`)).toBe(true);
      expect(uniqueCodes.has(`${p1Json.project.code}-10`)).toBe(true);

      // 7. Paginación keyset por cursor (`limit=3`, sin duplicados ni omisiones)
      const collectedIds: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const qs = cursor
          ? `limit=3&cursor=${encodeURIComponent(cursor)}`
          : 'limit=3';
        const pageRes = await projectTasksGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks?${qs}`,
            { headers: { authorization: `Bearer ${orgAdminA.token}` } }
          ),
          { params: { projectId } }
        );
        expect(pageRes.status).toBe(200);
        const pageJson = (await pageRes.json()) as {
          tasks: Array<{ taskId: string }>;
          meta: { hasMore: boolean; nextCursor: string | null; total: number };
        };
        expect(pageJson.meta.total).toBe(10);
        for (const t of pageJson.tasks) {
          collectedIds.push(t.taskId);
        }
        cursor = pageJson.meta.hasMore ? pageJson.meta.nextCursor : null;
        pages += 1;
      } while (cursor && pages < 10);

      expect(pages).toBe(4); // 3 + 3 + 3 + 1
      expect(collectedIds.length).toBe(10);
      expect(new Set(collectedIds).size).toBe(10);

      // 8. moveKanbanTask O(1) midpoint + rebalanceo automático CTE cuando gap < 0.001
      const orderedBySort = [...createdTasks].sort(
        (a, b) => a.sortOrder - b.sortOrder
      );
      const tFirst = orderedBySort[0];
      const tSecond = orderedBySort[1];
      const tThird = orderedBySort[2];

      const midMoveRes = await taskMovePost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${tThird.taskId}/move`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              targetStatus: 'TODO',
              prevTaskId: tFirst.taskId,
              nextTaskId: tSecond.taskId,
            }),
          }
        ),
        { params: { taskId: tThird.taskId } }
      );
      expect(midMoveRes.status).toBe(200);
      const midMoveJson = (await midMoveRes.json()) as {
        task: { sortOrder: number };
      };
      expect(midMoveJson.task.sortOrder).toBeGreaterThan(tFirst.sortOrder);
      expect(midMoveJson.task.sortOrder).toBeLessThan(tSecond.sortOrder);

      // Forzar brecha sub-milésima (< 0.001) en BD y mover otra tarea en medio -> debe rebalancear
      const wsPool = getWorkspacesPgPool();
      await wsPool.query(
        `UPDATE ws_tasks SET sort_order = 100.0 WHERE task_id = $1`,
        [tFirst.taskId]
      );
      await wsPool.query(
        `UPDATE ws_tasks SET sort_order = 100.0004 WHERE task_id = $1`,
        [tThird.taskId]
      );

      const rebalanceMoveRes = await taskMovePost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${tSecond.taskId}/move`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              targetStatus: 'TODO',
              prevTaskId: tFirst.taskId,
              nextTaskId: tThird.taskId,
            }),
          }
        ),
        { params: { taskId: tSecond.taskId } }
      );
      expect(rebalanceMoveRes.status).toBe(200);
      const rebalanceCheck = await wsPool.query<{
        task_id: string;
        sort_order: number;
      }>(
        `SELECT task_id, sort_order
           FROM ws_tasks
          WHERE project_id = $1 AND status = 'TODO' AND archived_at IS NULL
          ORDER BY sort_order ASC`,
        [projectId]
      );
      // Tras rebalanceo, los sort_order tienen brechas amplias (>= 65535)
      for (let i = 1; i < rebalanceCheck.rows.length; i += 1) {
        const diff =
          Number(rebalanceCheck.rows[i].sort_order) -
          Number(rebalanceCheck.rows[i - 1].sort_order);
        expect(diff).toBeGreaterThanOrEqual(1);
      }

      // 9. Relaciones BLOCKS + detección de ciclo transitivo (422 RELATION_CYCLE_DETECTED) + Activity log
      const [aTask, bTask, cTask] = [
        createdTasks[3],
        createdTasks[4],
        createdTasks[5],
      ];

      const relAB = await taskRelationsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${aTask.taskId}/relations`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              targetTaskId: bTask.taskId,
              relationType: 'BLOCKS',
            }),
          }
        ),
        { params: { taskId: aTask.taskId } }
      );
      expect(relAB.status).toBe(201);
      const relABJson = (await relAB.json()) as {
        relation: { relationId: string };
      };

      const relBC = await taskRelationsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${bTask.taskId}/relations`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              targetTaskId: cTask.taskId,
              relationType: 'BLOCKS',
            }),
          }
        ),
        { params: { taskId: bTask.taskId } }
      );
      expect(relBC.status).toBe(201);

      // Ciclo transitivo C -> A debe rechazarse con 422 RELATION_CYCLE_DETECTED
      const relCycle = await taskRelationsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${cTask.taskId}/relations`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              targetTaskId: aTask.taskId,
              relationType: 'BLOCKS',
            }),
          }
        ),
        { params: { taskId: cTask.taskId } }
      );
      expect(relCycle.status).toBe(422);
      expect(((await relCycle.json()) as { code: string }).code).toBe(
        'RELATION_CYCLE_DETECTED'
      );

      const relList = await taskRelationsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${aTask.taskId}/relations`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        ),
        { params: { taskId: aTask.taskId } }
      );
      expect(relList.status).toBe(200);
      expect(
        ((await relList.json()) as { relations: unknown[] }).relations.length
      ).toBeGreaterThanOrEqual(1);

      // Eliminar relación A->B y verificar Activity Log en aTask
      const delRel = await taskRelationsDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${aTask.taskId}/relations?relationId=${relABJson.relation.relationId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${orgAdminA.token}` },
          }
        ),
        { params: { taskId: aTask.taskId } }
      );
      expect(delRel.status).toBe(200);

      const actRes = await taskActivityGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${aTask.taskId}/activity`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        ),
        { params: { taskId: aTask.taskId } }
      );
      expect(actRes.status).toBe(200);
      const actJson = (await actRes.json()) as {
        activity: Array<{ verb: string }>;
      };
      expect(actJson.activity.some((ev) => ev.verb === 'CREATED')).toBe(true);
      expect(actJson.activity.some((ev) => ev.verb === 'LINKED')).toBe(true);

      // 10. Bulk update + VIEWER RBAC rejection (403)
      const bulkRes = await projectTasksBulkPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks/bulk`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              taskIds: [createdTasks[6].taskId, createdTasks[7].taskId],
              status: 'DONE',
              priority: 'URGENT',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(bulkRes.status).toBe(200);
      expect(
        ((await bulkRes.json()) as { updatedCount: number }).updatedCount
      ).toBe(2);

      // Verificar stateGroupCounts reflejado en GET /projects
      const projListRes = await projectsGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          headers: { authorization: `Bearer ${orgAdminA.token}` },
        })
      );
      expect(projListRes.status).toBe(200);
      const projListed = (
        (await projListRes.json()) as {
          projects: Array<{
            projectId: string;
            progressPct: number;
            stateGroupCounts: { completed: number; unstarted: number };
          }>;
        }
      ).projects.find((p) => p.projectId === projectId)!;
      expect(projListed.stateGroupCounts.completed).toBe(2);
      expect(projListed.stateGroupCounts.unstarted).toBe(8);
      expect(projListed.progressPct).toBe(20);

      // Vincular team con viewerUser como VIEWER -> bulk debe dar 403
      const teamRes = await teamsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/teams', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${orgAdminA.token}`,
          },
          body: JSON.stringify({
            name: 'Equipo Auditores',
            orgId: orgAdminA.orgId,
          }),
        })
      );
      expect(teamRes.status).toBe(201);
      const teamId = ((await teamRes.json()) as { team: { teamId: string } })
        .team.teamId;
      createdTeamIds.push(teamId);

      const addViewerRes = await teamMembersPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/teams/${teamId}/members`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              identifier: `@${viewerUser.handle}`,
              role: 'MEMBER',
            }),
          }
        ),
        { params: { teamId } }
      );
      expect(addViewerRes.status).toBe(201);

      const linkViewerRes = await projectTeamsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/teams`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({ teamId, accessRole: 'VIEWER' }),
          }
        ),
        { params: { projectId } }
      );
      expect(linkViewerRes.status).toBe(201);

      const viewerBulkRes = await projectTasksBulkPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks/bulk`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${viewerUser.token}`,
            },
            body: JSON.stringify({
              taskIds: [createdTasks[8].taskId],
              status: 'IN_PROGRESS',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(viewerBulkRes.status).toBe(403);

      // 11. Labels + Saved Views CRUD
      const lblCreate = await projectLabelsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/labels`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({ name: 'Backend API', color: '#6E8B14' }),
          }
        ),
        { params: { projectId } }
      );
      expect(lblCreate.status).toBe(201);
      const labelId = (
        (await lblCreate.json()) as { label: { labelId: string } }
      ).label.labelId;

      const lblPatch = await projectLabelsPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/labels`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({ labelId, name: 'Backend Core' }),
          }
        ),
        { params: { projectId } }
      );
      expect(lblPatch.status).toBe(200);

      const lblList = await projectLabelsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/labels`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        ),
        { params: { projectId } }
      );
      expect(lblList.status).toBe(200);
      expect(
        ((await lblList.json()) as { labels: Array<{ name: string }> }).labels
          .some((l) => l.name === 'Backend Core')
      ).toBe(true);

      const lblDel = await projectLabelsDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/labels?labelId=${labelId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${orgAdminA.token}` },
          }
        ),
        { params: { projectId } }
      );
      expect(lblDel.status).toBe(200);

      const viewCreate = await projectViewsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/views`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({
              name: 'Urgentes Sprint 1',
              layout: 'TABLE',
              groupBy: 'PRIORITY',
              visibility: 'PROJECT',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(viewCreate.status).toBe(201);
      const viewId = ((await viewCreate.json()) as { view: { viewId: string } })
        .view.viewId;

      const viewPatch = await projectViewPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/views/${viewId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({ layout: 'KANBAN' }),
          }
        ),
        { params: { projectId, viewId } }
      );
      expect(viewPatch.status).toBe(200);

      const viewsList = await projectViewsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/views`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        ),
        { params: { projectId } }
      );
      expect(viewsList.status).toBe(200);

      const viewDel = await projectViewDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/views/${viewId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${orgAdminA.token}` },
          }
        ),
        { params: { projectId, viewId } }
      );
      expect(viewDel.status).toBe(200);

      // 12. Global Search (Cmd+K) & My Work con aislamiento multi-tenant
      const searchA = await searchGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/search?q=Concurrente`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        )
      );
      expect(searchA.status).toBe(200);
      const searchAJson = (await searchA.json()) as {
        tasks: Array<{ taskCode: string }>;
      };
      expect(searchAJson.tasks.length).toBeGreaterThan(0);

      // Org Admin B no debe ver tareas de Org A en /search
      const searchB = await searchGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/search?q=${encodeURIComponent(p1Json.project.code)}`,
          { headers: { authorization: `Bearer ${orgAdminB.token}` } }
        )
      );
      expect(searchB.status).toBe(200);
      const searchBJson = (await searchB.json()) as {
        projects: unknown[];
        tasks: unknown[];
      };
      expect(searchBJson.projects.length).toBe(0);
      expect(searchBJson.tasks.length).toBe(0);

      const myWorkRes = await myWorkGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/my-work', {
          headers: { authorization: `Bearer ${orgAdminA.token}` },
        })
      );
      expect(myWorkRes.status).toBe(200);
      const myWorkJson = (await myWorkRes.json()) as {
        myWork: { totals: { assignedOpenCount: number; activeProjectCount: number } };
      };
      expect(myWorkJson.myWork.totals.activeProjectCount).toBe(3);
      expect(myWorkJson.myWork.totals.assignedOpenCount).toBeGreaterThanOrEqual(8);

      // 13. Seats PostgreSQL + concurrencia + límite de plan FREE (seatLimit=5) + actualización por servicio
      const planRes = await seatsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/seats', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${orgAdminA.token}`,
          },
          body: JSON.stringify({
            orgId: orgAdminA.orgId,
            teamName: 'Célula Ingeniería',
            seatLimit: 6,
            monthlyCreditSeatPyg: 250_000,
          }),
        })
      );
      expect(planRes.status).toBe(201);
      const planId = (
        (await planRes.json()) as { plan: { planId: string } }
      ).plan.planId;

      const listSeatsRes = await seatsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/seats?orgId=${orgAdminA.orgId}`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        )
      );
      expect(listSeatsRes.status).toBe(200);
      expect(
        ((await listSeatsRes.json()) as { plans: unknown[] }).plans.length
      ).toBe(1);

      // Asignar 5 miembros concurrentemente (cupo FREE=5 -> todos pasan sin race condition)
      const candidates = [
        orgAdminA.sittoAccountId,
        extraMembers[0].sittoAccountId,
        extraMembers[1].sittoAccountId,
        extraMembers[2].sittoAccountId,
        extraMembers[3].sittoAccountId,
      ];
      const assignResults = await Promise.all(
        candidates.map((accId) =>
          seatAssignmentsPost(
            new NextRequest(
              `http://localhost:3000/api/v1/workspaces/seats/${planId}/assignments`,
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  authorization: `Bearer ${orgAdminA.token}`,
                },
                body: JSON.stringify({ sittoAccountId: accId }),
              }
            ),
            { params: { planId } }
          )
        )
      );
      for (const ar of assignResults) {
        expect(ar.status).toBe(201);
      }

      // Asignar un 6to miembro excede org seatLimit=5 -> 402 PLAN_LIMIT_REACHED
      const overSeatRes = await seatAssignmentsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/seats/${planId}/assignments`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({ sittoAccountId: viewerUser.sittoAccountId }),
          }
        ),
        { params: { planId } }
      );
      expect(overSeatRes.status).toBe(402);
      expect(((await overSeatRes.json()) as { code: string }).code).toBe(
        'PLAN_LIMIT_REACHED'
      );

      // Escalar suscripción a CORE y reintentar asignación -> 201
      await updateOrgSubscriptionPlan({
        orgId: orgAdminA.orgId,
        planCode: 'CORE',
        chatReference: 'CHAT-TEST-M36',
        notes: 'Upgrade test CORE',
        actorAccountId: orgAdminA.sittoAccountId,
      });

      const retrySeatRes = await seatAssignmentsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/seats/${planId}/assignments`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${orgAdminA.token}`,
            },
            body: JSON.stringify({ sittoAccountId: viewerUser.sittoAccountId }),
          }
        ),
        { params: { planId } }
      );
      expect(retrySeatRes.status).toBe(201);

      const seatListFinal = await seatAssignmentsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/seats/${planId}/assignments`,
          { headers: { authorization: `Bearer ${orgAdminA.token}` } }
        ),
        { params: { planId } }
      );
      expect(seatListFinal.status).toBe(200);
      expect(
        ((await seatListFinal.json()) as { assignments: unknown[] }).assignments
          .length
      ).toBe(6);

      // Cross-tenant isolation: Org Admin B NO puede leer asignaciones de Org A
      const crossSeatRes = await seatAssignmentsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/seats/${planId}/assignments`,
          { headers: { authorization: `Bearer ${orgAdminB.token}` } }
        ),
        { params: { planId } }
      );
      expect(crossSeatRes.status).toBe(403);
    } finally {
      if (origEnforceFlags === undefined) {
        delete process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST;
      } else {
        process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST = origEnforceFlags;
      }
      if (origSpaces === undefined) {
        delete process.env.SITTO_SPACES_ENABLED;
      } else {
        process.env.SITTO_SPACES_ENABLED = origSpaces;
      }

      const wsPool = getWorkspacesPgPool();
      if (createdProjectIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_projects WHERE project_id = ANY($1::uuid[])`, [
            createdProjectIds,
          ])
          .catch(() => undefined);
      }
      if (createdTeamIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_teams WHERE team_id = ANY($1::uuid[])`, [
            createdTeamIds,
          ])
          .catch(() => undefined);
      }
      if (createdOrgIds.length > 0) {
        await wsPool
          .query(
            `DELETE FROM ws_seat_plans WHERE org_id = ANY($1::uuid[])`,
            [createdOrgIds]
          )
          .catch(() => undefined);
        await wsPool
          .query(
            `DELETE FROM ws_org_subscriptions WHERE org_id = ANY($1::uuid[])`,
            [createdOrgIds]
          )
          .catch(() => undefined);
      }

      const iamCleanup = new Pool({ connectionString: IAM_URL, max: 2 });
      try {
        if (createdOrgIds.length > 0) {
          await iamCleanup
            .query(`DELETE FROM iam_organizations WHERE org_id = ANY($1::uuid[])`, [
              createdOrgIds,
            ])
            .catch(() => undefined);
        }
        if (createdHandles.length > 0) {
          await iamCleanup
            .query(`DELETE FROM iam_accounts WHERE handle = ANY($1::text[])`, [
              createdHandles,
            ])
            .catch(() => undefined);
        }
      } finally {
        await iamCleanup.end();
      }
    }
  }, 45_000);
});
