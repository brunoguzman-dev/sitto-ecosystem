import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { GET as wsOverviewGet } from '@/app/api/v1/workspaces/overview/route';
import {
  GET as projectsGet,
  POST as projectsPost,
} from '@/app/api/v1/workspaces/projects/route';
import {
  GET as projectDetailGet,
  PATCH as projectDetailPatch,
} from '@/app/api/v1/workspaces/projects/[projectId]/route';
import {
  DELETE as projectMembersDelete,
  GET as projectMembersGet,
  PATCH as projectMembersPatch,
  POST as projectMembersPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/members/route';
import {
  GET as projectTasksGet,
  POST as projectTasksPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/tasks/route';
import {
  DELETE as taskDelete,
  GET as taskDetailGet,
  PATCH as taskPatch,
} from '@/app/api/v1/workspaces/tasks/[taskId]/route';
import {
  DELETE as taskAttachmentDelete,
  POST as taskAttachmentPost,
} from '@/app/api/v1/workspaces/tasks/[taskId]/attachments/route';
import { POST as taskCommentPost } from '@/app/api/v1/workspaces/tasks/[taskId]/comments/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_session=([^;]+)/);
  return match ? match[1] : '';
}

async function registerUser(params: {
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
        password: 'M32Seguro#2026PY!',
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

describe('Módulo 3.2 — Proyectos Multi-Usuario, Kanban, Adjuntos, Foro Hilos y Modalidad Híbrida', () => {
  it('aplica aislamiento estricto (403), Kanban/checklist, validación de asignados (422), adjuntos seguros (422), foro con hilos, modalidad híbrida, protección último LEAD (409) y Panel Ágil real', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString(36).slice(-5);
    const createdHandles: string[] = [];
    const createdProjectIds: string[] = [];

    try {
      const userA = await registerUser({
        fullName: 'Andrea Líder',
        handle: `m32.lead.${suffix}`,
      });
      createdHandles.push(userA.handle);

      const userB = await registerUser({
        fullName: 'Bruno Miembro',
        handle: `m32.mem.${suffix}`,
      });
      createdHandles.push(userB.handle);

      const userC = await registerUser({
        fullName: 'Cecilia Externa',
        handle: `m32.ext.${suffix}`,
      });
      createdHandles.push(userC.handle);

      // ----------------------------------------------------------------------
      // 1. Aislamiento multi-proyecto (HU 1, 4)
      // ----------------------------------------------------------------------
      const createProjRes = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            name: 'Expansión Villa Morra',
            code: 'VMO-26',
            description: 'Despliegue piloto de equipos híbridos.',
            budgetPyg: 2500000,
          }),
        })
      );
      expect(createProjRes.status).toBe(201);
      const createdProjJson = (await createProjRes.json()) as {
        project: { projectId: string; code: string; myRole: string };
      };
      const projectId = createdProjJson.project.projectId;
      createdProjectIds.push(projectId);
      expect(createdProjJson.project.code).toBe('VMO-26');
      expect(createdProjJson.project.myRole).toBe('LEAD');

      // User A puede leer proyecto
      const aDetailRes = await projectDetailGet(
        new NextRequest(`http://localhost:3000/api/v1/workspaces/projects/${projectId}`, {
          headers: { authorization: `Bearer ${userA.token}` },
        }),
        { params: { projectId } }
      );
      expect(aDetailRes.status).toBe(200);

      // User B NO miembro recibe 403 en detalle, miembros y creación de tareas
      const bForbiddenDetail = await projectDetailGet(
        new NextRequest(`http://localhost:3000/api/v1/workspaces/projects/${projectId}`, {
          headers: { authorization: `Bearer ${userB.token}` },
        }),
        { params: { projectId } }
      );
      expect(bForbiddenDetail.status).toBe(403);

      const bForbiddenMembers = await projectMembersGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          { headers: { authorization: `Bearer ${userB.token}` } }
        ),
        { params: { projectId } }
      );
      expect(bForbiddenMembers.status).toBe(403);

      const bForbiddenTaskPost = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userB.token}`,
            },
            body: JSON.stringify({ title: 'Intrusión no autorizada' }),
          }
        ),
        { params: { projectId } }
      );
      expect(bForbiddenTaskPost.status).toBe(403);

      // ----------------------------------------------------------------------
      // 2. Añadir miembro, Kanban, asignados 422, adjuntos seguros y foro
      // ----------------------------------------------------------------------
      const addBRes = await projectMembersPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              identifier: `@${userB.handle}`,
              projectRole: 'MEMBER',
              workModality: 'HIBRIDO',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(addBRes.status).toBe(201);

      // Intentar asignar a User C (fuera del proyecto) -> 422
      const invalidAssigneeRes = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              title: 'Asignado externo inválido',
              assigneeIds: [userC.sittoAccountId],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(invalidAssigneeRes.status).toBe(422);

      // Crear tarea asignada a User B -> 201 código VMO-26-1
      const createTaskRes = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              title: 'Habilitar salas de reunión piso 4',
              priority: 'HIGH',
              status: 'TODO',
              areaTag: 'Infraestructura',
              assigneeIds: [userB.sittoAccountId],
              checklist: [
                { id: 'c1', text: 'Validar proyector', done: false },
                { id: 'c2', text: 'Subir tarifa diaria', done: true },
              ],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(createTaskRes.status).toBe(201);
      const createdTaskJson = (await createTaskRes.json()) as {
        task: { taskId: string; code: string; assignees: Array<{ sittoAccountId: string }> };
      };
      const taskId = createdTaskJson.task.taskId;
      expect(createdTaskJson.task.code).toBe('VMO-26-1');
      expect(createdTaskJson.task.assignees[0].sittoAccountId).toBe(
        userB.sittoAccountId
      );

      // User B actualiza estado y prioridad de la tarea -> 200
      const patchTaskRes = await taskPatch(
        new NextRequest(`http://localhost:3000/api/v1/workspaces/tasks/${taskId}`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userB.token}`,
          },
          body: JSON.stringify({
            status: 'IN_PROGRESS',
            priority: 'URGENT',
          }),
        }),
        { params: { taskId } }
      );
      expect(patchTaskRes.status).toBe(200);

      // Adjunto con protocolo peligroso javascript: -> 422
      const xssAttRes = await taskAttachmentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${taskId}/attachments`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              kind: 'LINK',
              title: 'XSS malicioso',
              url: 'javascript:alert(1)',
            }),
          }
        ),
        { params: { taskId } }
      );
      expect(xssAttRes.status).toBe(422);

      // Adjunto HTTPS seguro -> 201
      const safeAttRes = await taskAttachmentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${taskId}/attachments`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              kind: 'LINK',
              title: 'Plano eléctrico piso 4',
              url: 'https://docs.sitto.com.py/villa-morra/piso4',
            }),
          }
        ),
        { params: { taskId } }
      );
      expect(safeAttRes.status).toBe(201);
      const safeAttJson = (await safeAttRes.json()) as {
        attachment: { attachmentId: string };
      };

      // Foro: comentario raíz por A + respuesta por B con parentCommentId
      const rootComRes = await taskCommentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${taskId}/comments`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              body: '¿Confirmaron el horario de apertura con administración?',
            }),
          }
        ),
        { params: { taskId } }
      );
      expect(rootComRes.status).toBe(201);
      const rootComJson = (await rootComRes.json()) as {
        comment: { commentId: string };
      };

      const replyComRes = await taskCommentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${taskId}/comments`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userB.token}`,
            },
            body: JSON.stringify({
              body: 'Confirmado, abre desde las 07:30.',
              parentCommentId: rootComJson.comment.commentId,
            }),
          }
        ),
        { params: { taskId } }
      );
      expect(replyComRes.status).toBe(201);

      // Verificar detalle de tarea consolidado (adjuntos + hilo padre/hijo)
      const detailTaskRes = await taskDetailGet(
        new NextRequest(`http://localhost:3000/api/v1/workspaces/tasks/${taskId}`, {
          headers: { authorization: `Bearer ${userB.token}` },
        }),
        { params: { taskId } }
      );
      expect(detailTaskRes.status).toBe(200);
      const detailTaskJson = (await detailTaskRes.json()) as {
        task: {
          status: string;
          priority: string;
          attachments: Array<{ attachmentId: string; url: string }>;
          comments: Array<{ commentId: string; parentCommentId: string | null }>;
        };
      };
      expect(detailTaskJson.task.status).toBe('IN_PROGRESS');
      expect(detailTaskJson.task.priority).toBe('URGENT');
      expect(detailTaskJson.task.attachments).toHaveLength(1);
      expect(detailTaskJson.task.comments).toHaveLength(2);
      expect(detailTaskJson.task.comments[1].parentCommentId).toBe(
        rootComJson.comment.commentId
      );

      // ----------------------------------------------------------------------
      // 3. Equipo, modalidad híbrida y protección último LEAD (HU 3)
      // ----------------------------------------------------------------------
      // B actualiza su propia modalidad a COWORKING + agenda -> 200
      const bModalityRes = await projectMembersPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userB.token}`,
            },
            body: JSON.stringify({
              sittoAccountId: userB.sittoAccountId,
              workModality: 'COWORKING',
              weeklySchedule: { LUN: 'COWORKING', MAR: 'REMOTO' },
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(bModalityRes.status).toBe(200);

      // B intentando auto-escalar su rol a LEAD -> 403
      const bEscalateRes = await projectMembersPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userB.token}`,
            },
            body: JSON.stringify({
              sittoAccountId: userB.sittoAccountId,
              projectRole: 'LEAD',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(bEscalateRes.status).toBe(403);

      // A intentando degradarse o eliminarse siendo último LEAD -> 409
      const aDemoteLastLead = await projectMembersPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              sittoAccountId: userA.sittoAccountId,
              projectRole: 'MEMBER',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(aDemoteLastLead.status).toBe(409);

      const aRemoveLastLead = await projectMembersDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members?sittoAccountId=${userA.sittoAccountId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${userA.token}` },
          }
        ),
        { params: { projectId } }
      );
      expect(aRemoveLastLead.status).toBe(409);

      // A promueve a B a LEAD -> 200, luego A sí puede degradarse -> 200
      const aPromoteB = await projectMembersPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              sittoAccountId: userB.sittoAccountId,
              projectRole: 'LEAD',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(aPromoteB.status).toBe(200);

      const aDemoteNowOk = await projectMembersPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/members`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userB.token}`,
            },
            body: JSON.stringify({
              sittoAccountId: userA.sittoAccountId,
              projectRole: 'MEMBER',
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(aDemoteNowOk.status).toBe(200);

      // ----------------------------------------------------------------------
      // 4. Panel Ágil real en /overview + actualización de proyecto y limpieza
      // ----------------------------------------------------------------------
      const ovRes = await wsOverviewGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/overview', {
          headers: { authorization: `Bearer ${userB.token}` },
        })
      );
      expect(ovRes.status).toBe(200);
      const ovJson = (await ovRes.json()) as {
        ok: boolean;
        agileSnapshot: {
          activeProjects: Array<{ projectId: string; code: string; progressPct: number }>;
          myAssignedTasks: Array<{ taskId: string; code: string }>;
          teamPresenceToday: Array<{ handle: string; workModality: string }>;
          modalityBreakdown: Record<string, number>;
        };
      };
      expect(ovJson.ok).toBe(true);
      expect(
        ovJson.agileSnapshot.activeProjects.some((p) => p.projectId === projectId)
      ).toBe(true);
      expect(
        ovJson.agileSnapshot.myAssignedTasks.some((t) => t.taskId === taskId)
      ).toBe(true);
      expect(ovJson.agileSnapshot.modalityBreakdown.COWORKING).toBeGreaterThanOrEqual(
        1
      );

      // B (ahora LEAD) actualiza metadata de proyecto, lista tareas, borra adjunto y tarea
      const patchProjRes = await projectDetailPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userB.token}`,
            },
            body: JSON.stringify({ name: 'Expansión Villa Morra Q4' }),
          }
        ),
        { params: { projectId } }
      );
      expect(patchProjRes.status).toBe(200);

      const listProjRes = await projectsGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          headers: { authorization: `Bearer ${userB.token}` },
        })
      );
      expect(listProjRes.status).toBe(200);

      const listTasksRes = await projectTasksGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          { headers: { authorization: `Bearer ${userB.token}` } }
        ),
        { params: { projectId } }
      );
      expect(listTasksRes.status).toBe(200);

      const delAttRes = await taskAttachmentDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${taskId}/attachments?attachmentId=${safeAttJson.attachment.attachmentId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${userB.token}` },
          }
        ),
        { params: { taskId } }
      );
      expect(delAttRes.status).toBe(200);

      const delTaskRes = await taskDelete(
        new NextRequest(`http://localhost:3000/api/v1/workspaces/tasks/${taskId}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${userB.token}` },
        }),
        { params: { taskId } }
      );
      expect(delTaskRes.status).toBe(200);
    } finally {
      if (createdProjectIds.length > 0) {
        const wsPool = getWorkspacesPgPool();
        await wsPool
          .query(`DELETE FROM ws_projects WHERE project_id = ANY($1::uuid[])`, [
            createdProjectIds,
          ])
          .catch(() => undefined);
      }
      if (createdHandles.length > 0) {
        const iamCleanup = new Pool({ connectionString: IAM_URL, max: 2 });
        try {
          await iamCleanup.query(
            `DELETE FROM iam_accounts WHERE handle = ANY($1::text[])`,
            [createdHandles]
          );
        } finally {
          await iamCleanup.end();
        }
      }
    }
  }, 30_000);
});
