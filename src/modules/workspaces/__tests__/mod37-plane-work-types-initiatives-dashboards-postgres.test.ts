import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import {
  GET as accountContextGet,
  PATCH as accountContextPatch,
} from '@/app/api/v1/iam/account/context/route';
import {
  GET as accountInvitesGet,
  POST as accountInvitesPost,
} from '@/app/api/v1/iam/account/invitations/route';
import {
  DELETE as accountSessionsDelete,
  GET as accountSessionsGet,
} from '@/app/api/v1/iam/account/sessions/route';
import {
  PATCH as organizationsPatch,
  POST as organizationsPost,
} from '@/app/api/v1/iam/organizations/route';
import { POST as orgMembersPost } from '@/app/api/v1/iam/organizations/members/route';
import {
  GET as dashboardsGet,
  POST as dashboardsPost,
} from '@/app/api/v1/workspaces/dashboards/route';
import { PATCH as dashboardPatch } from '@/app/api/v1/workspaces/dashboards/[dashboardId]/route';
import { GET as dashboardsAnalyticsGet } from '@/app/api/v1/workspaces/dashboards/analytics/route';
import {
  GET as initiativesGet,
  POST as initiativesPost,
} from '@/app/api/v1/workspaces/initiatives/route';
import { POST as initiativeProjectsPost } from '@/app/api/v1/workspaces/initiatives/[initiativeId]/projects/route';
import { POST as initiativeUpdatesPost } from '@/app/api/v1/workspaces/initiatives/[initiativeId]/updates/route';
import { GET as myWorkGet } from '@/app/api/v1/workspaces/my-work/route';
import { POST as projectsPost } from '@/app/api/v1/workspaces/projects/route';
import { POST as projectTasksPost } from '@/app/api/v1/workspaces/projects/[projectId]/tasks/route';
import {
  GET as projectTypesGet,
  POST as projectTypesPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/types/route';
import { POST as projectTypePropPost } from '@/app/api/v1/workspaces/projects/[projectId]/types/[typeId]/properties/route';
import { PATCH as projectWorkflowPatch } from '@/app/api/v1/workspaces/projects/[projectId]/workflows/[workflowId]/route';
import { PUT as workflowTransitionsPut } from '@/app/api/v1/workspaces/projects/[projectId]/workflows/[workflowId]/transitions/route';
import { POST as taskMovePost } from '@/app/api/v1/workspaces/tasks/[taskId]/move/route';
import { POST as taskSubscribePost } from '@/app/api/v1/workspaces/tasks/[taskId]/subscribe/route';
import { GET as workItemsGet } from '@/app/api/v1/workspaces/work-items/route';
import {
  resetIamPgRateLimiterForTest,
  SITTO_SESSION_COOKIE_NAME,
} from '@/iam/iam-postgres.service';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';
const WS_URL =
  process.env.WORKSPACES_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db';

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  cookieToken?: string,
  extraHeaders?: Record<string, string>
): NextRequest {
  const headers = new Headers({
    'x-forwarded-for': `10.10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`,
    ...extraHeaders,
  });
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  if (cookieToken) {
    headers.set('cookie', `${SITTO_SESSION_COOKIE_NAME}=${cookieToken}`);
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const match = raw.match(new RegExp(`${SITTO_SESSION_COOKIE_NAME}=([^;]+)`));
  return match?.[1] ?? '';
}

describe('MOD37 — Arquitectura de Cuenta Plane + Work + Types & Workflows + Initiatives & Dashboards (PostgreSQL)', () => {
  it('ejecuta flujo completo end-to-end en sitto_iam_db y sitto_workspaces_db', async () => {
    resetIamPgRateLimiterForTest();
    const iamPool = new Pool({ connectionString: IAM_URL });
    const wsPool = new Pool({ connectionString: WS_URL });

    const suffix = Date.now().toString(36);
    const handleA = `mod37_lead_${suffix}`.slice(0, 28);
    const handleB = `mod37_mem_${suffix}`.slice(0, 28);
    let orgAId = '';
    let orgBId = '';

    try {
      // 1. Registrar 2 cuentas Sitto ID
      const regA = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          handle: handleA,
          fullName: 'Arquitecto Mod37',
          email: `${handleA}@sitto.test.py`,
          password: 'PasswordMod37#1',
        })
      );
      expect(regA.status).toBe(201);
      const tokenA = extractSessionCookie(regA);
      expect(tokenA).toBeTruthy();

      const regB = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          handle: handleB,
          fullName: 'Miembro Mod37',
          email: `${handleB}@sitto.test.py`,
          password: 'PasswordMod37#2',
        })
      );
      expect(regB.status).toBe(201);
      const tokenB = extractSessionCookie(regB);

      // 2. Crear 2 Workspaces y configurar General + Active Workspace Context
      const wsARes = await organizationsPost(
        jsonReq(
          'http://localhost/api/v1/iam/organizations',
          'POST',
          { legalName: `Workspace Alpha ${suffix}`, companyCode: `ws-a-${suffix}` },
          tokenA
        )
      );
      expect(wsARes.status).toBe(201);
      const wsA = (await wsARes.json()).organization;
      orgAId = wsA.orgId;

      const wsBRes = await organizationsPost(
        jsonReq(
          'http://localhost/api/v1/iam/organizations',
          'POST',
          { legalName: `Workspace Beta ${suffix}`, companyCode: `ws-b-${suffix}` },
          tokenA
        )
      );
      expect(wsBRes.status).toBe(201);
      const wsB = (await wsBRes.json()).organization;
      orgBId = wsB.orgId;

      const updOrgRes = await organizationsPatch(
        jsonReq(
          'http://localhost/api/v1/iam/organizations',
          'PATCH',
          {
            orgId: orgAId,
            organizationSize: '11-50',
            timezoneIana: 'America/Asuncion',
          },
          tokenA
        )
      );
      expect(updOrgRes.status).toBe(200);
      expect((await updOrgRes.json()).organization.organizationSize).toBe('11-50');

      const ctxSwitch = await accountContextPatch(
        jsonReq(
          'http://localhost/api/v1/iam/account/context',
          'PATCH',
          { activeOrgId: orgAId },
          tokenA
        )
      );
      expect(ctxSwitch.status).toBe(200);
      expect((await ctxSwitch.json()).context.activeOrgId).toBe(orgAId);

      // Invitar a usuario B y aceptar desde cuenta B
      const invRes = await orgMembersPost(
        jsonReq(
          'http://localhost/api/v1/iam/organizations/members',
          'POST',
          {
            action: 'CREATE_INVITE',
            companyCode: wsA.companyCode,
            companyRole: 'COLABORADOR',
            targetHandle: handleB,
          },
          tokenA
        )
      );
      expect(invRes.status).toBe(201);

      const listInvRes = await accountInvitesGet(
        jsonReq('http://localhost/api/v1/iam/account/invitations', 'GET', undefined, tokenB)
      );
      const invData = await listInvRes.json();
      expect(invData.invitations.length).toBeGreaterThanOrEqual(1);
      const inviteId = invData.invitations[0].inviteId;

      const acceptRes = await accountInvitesPost(
        jsonReq(
          'http://localhost/api/v1/iam/account/invitations',
          'POST',
          { action: 'ACCEPT', inviteId },
          tokenB
        )
      );
      expect(acceptRes.status).toBe(200);

      // Sesiones activas
      const sessRes = await accountSessionsGet(
        jsonReq('http://localhost/api/v1/iam/account/sessions', 'GET', undefined, tokenA)
      );
      expect(sessRes.status).toBe(200);
      expect((await sessRes.json()).sessions.length).toBeGreaterThanOrEqual(1);

      const delOthers = await accountSessionsDelete(
        jsonReq('http://localhost/api/v1/iam/account/sessions?others=1', 'DELETE', undefined, tokenA)
      );
      expect(delOthers.status).toBe(200);

      // 3. Crear proyecto en Workspace Alpha y configurar Types & Workflows
      const projRes = await projectsPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/projects',
          'POST',
          { name: `Proyecto Plane ${suffix}`, code: `PLN${suffix.slice(-4)}`, orgId: orgAId, visibility: 'ORGANIZATION' },
          tokenA
        )
      );
      expect(projRes.status).toBe(201);
      const project = (await projRes.json()).project;

      const twGet = await projectTypesGet(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/types`,
          'GET',
          undefined,
          tokenA
        ),
        { params: { projectId: project.projectId } }
      );
      expect(twGet.status).toBe(200);
      const twData = await twGet.json();
      expect(twData.types.length).toBeGreaterThanOrEqual(4);
      expect(twData.workflows.length).toBeGreaterThanOrEqual(1);

      const defaultWf = twData.workflows[0];
      const colBacklog = twData.columns[0];
      const colDone = twData.columns[twData.columns.length - 1];

      // Crear Tipo personalizado + Propiedad SELECT obligatoria
      const newTypeRes = await projectTypesPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/types`,
          'POST',
          { name: 'Incidente Crítico', typeKey: 'CRIT', workflowId: defaultWf.workflowId },
          tokenA
        ),
        { params: { projectId: project.projectId } }
      );
      expect(newTypeRes.status).toBe(201);
      const critType = (await newTypeRes.json()).type;

      const propRes = await projectTypePropPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/types/${critType.typeId}/properties`,
          'POST',
          {
            displayName: 'Severidad SLA',
            propertyType: 'SELECT',
            options: ['SEV1', 'SEV2'],
            isRequired: true,
          },
          tokenA
        ),
        { params: { projectId: project.projectId, typeId: critType.typeId } }
      );
      expect(propRes.status).toBe(201);

      // Crear elemento faltando propiedad requerida -> 422
      const badTaskRes = await projectTasksPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/tasks`,
          'POST',
          { title: 'Incidente sin SLA', workItemTypeId: critType.typeId },
          tokenA
        ),
        { params: { projectId: project.projectId } }
      );
      expect(badTaskRes.status).toBe(422);

      // Crear elemento válido con estimación y customProperties
      const goodTaskRes = await projectTasksPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/tasks`,
          'POST',
          {
            title: 'Incidente SLA válido',
            workItemTypeId: critType.typeId,
            estimatePoints: 5,
            columnId: colBacklog.columnId,
            customProperties: { severidad_sla: 'SEV1' },
          },
          tokenA
        ),
        { params: { projectId: project.projectId } }
      );
      expect(goodTaskRes.status).toBe(201);
      const task = (await goodTaskRes.json()).task;

      // Activar flujo estricto y verificar bloqueo al saltar columnas sin regla
      await projectWorkflowPatch(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/workflows/${defaultWf.workflowId}`,
          'PATCH',
          { enforceTransitions: true },
          tokenA
        ),
        { params: { projectId: project.projectId, workflowId: defaultWf.workflowId } }
      );

      await workflowTransitionsPut(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/workflows/${defaultWf.workflowId}/transitions`,
          'PUT',
          { transitions: [] },
          tokenA
        ),
        { params: { projectId: project.projectId, workflowId: defaultWf.workflowId } }
      );

      const blockedMove = await taskMovePost(
        jsonReq(
          `http://localhost/api/v1/workspaces/tasks/${task.taskId}/move`,
          'POST',
          { targetColumnId: colDone.columnId },
          tokenA
        ),
        { params: { taskId: task.taskId } }
      );
      expect(blockedMove.status).toBe(422);

      // Permitir transición y mover
      await workflowTransitionsPut(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${project.projectId}/workflows/${defaultWf.workflowId}/transitions`,
          'PUT',
          {
            transitions: [
              { fromColumnId: colBacklog.columnId, toColumnId: colDone.columnId, label: 'Cerrar' },
            ],
          },
          tokenA
        ),
        { params: { projectId: project.projectId, workflowId: defaultWf.workflowId } }
      );

      const allowedMove = await taskMovePost(
        jsonReq(
          `http://localhost/api/v1/workspaces/tasks/${task.taskId}/move`,
          'POST',
          { targetColumnId: colDone.columnId },
          tokenA
        ),
        { params: { taskId: task.taskId } }
      );
      expect(allowedMove.status).toBe(200);

      // 4. Work (Suscripción + My Work + Todo el Trabajo filtrado por Workspace)
      const subRes = await taskSubscribePost(
        jsonReq(`http://localhost/api/v1/workspaces/tasks/${task.taskId}/subscribe`, 'POST', undefined, tokenB),
        { params: { taskId: task.taskId } }
      );
      expect(subRes.status).toBe(200);
      expect((await subRes.json()).subscribed).toBe(true);

      const myWorkRes = await myWorkGet(
        jsonReq('http://localhost/api/v1/workspaces/my-work', 'GET', undefined, tokenB, {
          'x-sitto-workspace-scope': orgAId,
        })
      );
      expect(myWorkRes.status).toBe(200);
      const myWorkData = await myWorkRes.json();
      expect(myWorkData.myWork.subscribedTasks.some((x: { taskId: string }) => x.taskId === task.taskId)).toBe(true);

      const workItemsRes = await workItemsGet(
        jsonReq('http://localhost/api/v1/workspaces/work-items?viewScope=ALL', 'GET', undefined, tokenA, {
          'x-sitto-workspace-scope': orgAId,
        })
      );
      expect(workItemsRes.status).toBe(200);
      const workItemsJson = await workItemsRes.json();
      expect(workItemsJson.totalCount).toBeGreaterThanOrEqual(1);

      // Disjunctive faceting: filtrar por otro estado/prioridad NO debe reiniciar los contadores a 0
      const filteredStateRes = await workItemsGet(
        jsonReq(
          'http://localhost/api/v1/workspaces/work-items?viewScope=ALL&stateGroup=BACKLOG',
          'GET',
          undefined,
          tokenA,
          { 'x-sitto-workspace-scope': orgAId }
        )
      );
      expect(filteredStateRes.status).toBe(200);
      const filteredStateJson = await filteredStateRes.json();
      expect(filteredStateJson.facets.byStateGroup.COMPLETED).toBeGreaterThanOrEqual(1);

      const filteredPrioRes = await workItemsGet(
        jsonReq(
          'http://localhost/api/v1/workspaces/work-items?viewScope=ALL&priority=URGENT',
          'GET',
          undefined,
          tokenA,
          { 'x-sitto-workspace-scope': orgAId }
        )
      );
      expect(filteredPrioRes.status).toBe(200);
      const filteredPrioJson = await filteredPrioRes.json();
      expect(filteredPrioJson.facets.byPriority.MEDIUM).toBeGreaterThanOrEqual(1);

      const ctxRes = await accountContextGet(
        jsonReq('http://localhost/api/v1/iam/account/context', 'GET', undefined, tokenA)
      );
      expect((await ctxRes.json()).context.workspaces.length).toBeGreaterThanOrEqual(2);

      // 5. Iniciativas + Rollup + Actualizaciones + Dashboards + Analítica SQL
      const iniRes = await initiativesPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/initiatives',
          'POST',
          { name: `Iniciativa Q1 ${suffix}`, orgId: orgAId },
          tokenA
        )
      );
      expect(iniRes.status).toBe(201);
      const initiative = (await iniRes.json()).initiative;

      const linkRes = await initiativeProjectsPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/initiatives/${initiative.initiativeId}/projects`,
          'POST',
          { projectId: project.projectId },
          tokenA
        ),
        { params: { initiativeId: initiative.initiativeId } }
      );
      expect(linkRes.status).toBe(200);
      const linkedInit = (await linkRes.json()).initiative;
      expect(linkedInit.progressPct).toBe(100);

      const updInitRes = await initiativeUpdatesPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/initiatives/${initiative.initiativeId}/updates`,
          'POST',
          { title: 'Meta cumplida', health: 'COMPLETED' },
          tokenA
        ),
        { params: { initiativeId: initiative.initiativeId } }
      );
      expect(updInitRes.status).toBe(201);

      const listIniRes = await initiativesGet(
        jsonReq('http://localhost/api/v1/workspaces/initiatives', 'GET', undefined, tokenA, {
          'x-sitto-workspace-scope': orgAId,
        })
      );
      expect(listIniRes.status).toBe(200);

      const dashListRes = await dashboardsGet(
        jsonReq('http://localhost/api/v1/workspaces/dashboards', 'GET', undefined, tokenA, {
          'x-sitto-workspace-scope': orgAId,
        })
      );
      expect(dashListRes.status).toBe(200);
      const dashList = (await dashListRes.json()).dashboards;
      expect(dashList.length).toBeGreaterThanOrEqual(1);

      const dashCreateRes = await dashboardsPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/dashboards',
          'POST',
          { name: 'Tablero Custom Mod37', orgId: orgAId },
          tokenA
        )
      );
      expect(dashCreateRes.status).toBe(201);
      const customDash = (await dashCreateRes.json()).dashboard;

      const dashUpdRes = await dashboardPatch(
        jsonReq(
          `http://localhost/api/v1/workspaces/dashboards/${customDash.dashboardId}`,
          'PATCH',
          {
            name: 'Tablero Custom Editado',
            widgets: [
              {
                widgetKey: 'KPI_SUMMARY',
                title: 'KPIs',
                widthSpan: 12,
                position: 0,
                isVisible: true,
              },
            ],
          },
          tokenA
        ),
        { params: { dashboardId: customDash.dashboardId } }
      );
      expect(dashUpdRes.status).toBe(200);

      const anaRes = await dashboardsAnalyticsGet(
        jsonReq('http://localhost/api/v1/workspaces/dashboards/analytics?periodDays=30', 'GET', undefined, tokenA, {
          'x-sitto-workspace-scope': orgAId,
        })
      );
      expect(anaRes.status).toBe(200);
      const ana = (await anaRes.json()).analytics;
      expect(ana.kpis.totalTasks).toBe(1);
      expect(ana.kpis.completedTasks).toBe(1);
      expect(ana.kpis.completionRatePct).toBe(100);
    } finally {
      // Limpieza ordenada de prueba
      await wsPool
        .query(`DELETE FROM ws_projects WHERE org_id = ANY($1::uuid[])`, [[orgAId, orgBId].filter(Boolean)])
        .catch(() => {});
      await wsPool
        .query(`DELETE FROM ws_initiatives WHERE org_id = ANY($1::uuid[])`, [[orgAId, orgBId].filter(Boolean)])
        .catch(() => {});
      await wsPool
        .query(`DELETE FROM ws_dashboards WHERE org_id = ANY($1::uuid[])`, [[orgAId, orgBId].filter(Boolean)])
        .catch(() => {});
      await iamPool
        .query(`DELETE FROM iam_organizations WHERE org_id = ANY($1::uuid[])`, [[orgAId, orgBId].filter(Boolean)])
        .catch(() => {});
      await iamPool
        .query(`DELETE FROM iam_accounts WHERE handle IN ($1, $2)`, [handleA, handleB])
        .catch(() => {});
      await wsPool.end();
      await iamPool.end();
    }
  });
});
