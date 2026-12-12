import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import {
  GET as accountContextGet,
  PATCH as accountContextPatch,
} from '@/app/api/v1/iam/account/context/route';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { GET as entitlementsGet } from '@/app/api/v1/iam/id/entitlements/route';
import { PATCH as adminAccountsPatch } from '@/app/api/v1/iam/id/admin/accounts/route';
import { POST as projectsPost } from '@/app/api/v1/workspaces/projects/route';
import { PATCH as projectPatch } from '@/app/api/v1/workspaces/projects/[projectId]/route';
import {
  GET as projectInvitesGet,
  POST as projectInvitesPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/invites/route';
import {
  GET as myProjectInvitesGet,
  POST as myProjectInvitesRespondPost,
} from '@/app/api/v1/workspaces/project-invites/route';
import { GET as accessMapGet } from '@/app/api/v1/workspaces/access-map/route';
import { GET as subscriptionGet } from '@/app/api/v1/workspaces/subscription/route';
import { GET as seatsGet } from '@/app/api/v1/workspaces/seats/route';
import {
  GET as teamsGet,
  POST as teamsPost,
} from '@/app/api/v1/workspaces/teams/route';
import { GET as workloadGet } from '@/app/api/v1/workspaces/workload/route';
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

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const match = raw.match(new RegExp(`${SITTO_SESSION_COOKIE_NAME}=([^;]+)`));
  return match ? `${SITTO_SESSION_COOKIE_NAME}=${match[1]}` : '';
}

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  cookie?: string,
  extraHeaders?: Record<string, string>
): NextRequest {
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Mod38 — Plan Entitlements (FREE vs Paid) e Invitaciones de Proyecto PostgreSQL', () => {
  it('restringe Sitto ERP en plan FREE, habilita con plan PRO y gestiona invitaciones + mapa de acceso de proyectos', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString().slice(-6);
    const iamPool = new Pool({ connectionString: IAM_URL });
    const wsPool = new Pool({ connectionString: WS_URL });

    const accountIds: string[] = [];
    const orgIds: string[] = [];
    const projectIds: string[] = [];
    const teamIds: string[] = [];

    try {
      // 1. Registrar cuenta A (crea espacio personal/org en plan FREE)
      const regA = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          fullName: 'Lucía Fernández',
          handle: `lucia.m38.${suffix}`,
          email: `lucia.m38.${suffix}@sitto.test`,
          password: 'ClaveSeguraMod38!2026',
          mode: 'CREAR_ESPACIO',
          organizationName: `Studio M38 ${suffix}`,
          teamName: 'Operaciones M38',
          avatarAccent: '#1D4ED8',
          displayTitle: 'Product Manager',
          marketingConsent: true,
        })
      );
      expect(regA.status).toBe(201);
      const dataA = (await regA.json()) as {
        ok: boolean;
        account: { sittoAccountId: string; orgId?: string };
      };
      expect(dataA.ok).toBe(true);
      const cookieA = extractSessionCookie(regA);
      expect(cookieA).toContain(SITTO_SESSION_COOKIE_NAME);
      accountIds.push(dataA.account.sittoAccountId);
      if (dataA.account.orgId) orgIds.push(dataA.account.orgId);

      // 2. Registrar cuenta B completamente suelta (CUENTA_SOLA -> FREE)
      const regB = await dbRegisterPost(
        jsonReq('http://localhost/api/v1/iam/db-register', 'POST', {
          fullName: 'Marcos Benítez',
          handle: `marcos.m38.${suffix}`,
          email: `marcos.m38.${suffix}@sitto.test`,
          password: 'ClaveSeguraMod38!2026',
          mode: 'CUENTA_SOLA',
          displayTitle: 'Desarrollador',
        })
      );
      expect(regB.status).toBe(201);
      const dataB = (await regB.json()) as {
        ok: boolean;
        account: { sittoAccountId: string };
      };
      const cookieB = extractSessionCookie(regB);
      accountIds.push(dataB.account.sittoAccountId);

      // 3. Cuenta B (FREE no enlazada) -> Workspaces habilitado, ERP bloqueado
      const entBFreeRes = await entitlementsGet(
        jsonReq('http://localhost/api/v1/iam/id/entitlements', 'GET', undefined, cookieB)
      );
      expect(entBFreeRes.status).toBe(200);
      const entBFree = (await entBFreeRes.json()) as {
        entitlements: {
          workspacesAccess: boolean;
          erpAccess: boolean;
          effectivePlanCode: string;
        };
      };
      expect(entBFree.entitlements.workspacesAccess).toBe(true);
      expect(entBFree.entitlements.erpAccess).toBe(false);
      expect(entBFree.entitlements.effectivePlanCode).toBe('FREE');

      // 4. Promover Cuenta A temporalmente a PLATFORM_ADMIN para probar SET_PLAN -> PRO en Cuenta B
      await iamPool.query(
        `UPDATE iam_accounts SET platform_role = 'PLATFORM_ADMIN' WHERE sitto_account_id = $1`,
        [dataA.account.sittoAccountId]
      );

      const upgradeRes = await adminAccountsPatch(
        jsonReq(
          'http://localhost/api/v1/iam/id/admin/accounts',
          'PATCH',
          {
            action: 'SET_PLAN',
            targetAccountId: dataB.account.sittoAccountId,
            planCode: 'PRO',
            status: 'ACTIVE',
            notes: 'Activación plan PRO prueba mod38',
          },
          cookieA
        )
      );
      expect(upgradeRes.status).toBe(200);

      const entBProRes = await entitlementsGet(
        jsonReq('http://localhost/api/v1/iam/id/entitlements', 'GET', undefined, cookieB)
      );
      const entBPro = (await entBProRes.json()) as {
        entitlements: {
          workspacesAccess: boolean;
          erpAccess: boolean;
          effectivePlanCode: string;
        };
      };
      expect(entBPro.entitlements.workspacesAccess).toBe(true);
      expect(entBPro.entitlements.erpAccess).toBe(true);
      expect(entBPro.entitlements.effectivePlanCode).toBe('PRO');

      // Revertir Cuenta B a FREE -> ERP vuelve a bloquearse
      const downgradeRes = await adminAccountsPatch(
        jsonReq(
          'http://localhost/api/v1/iam/id/admin/accounts',
          'PATCH',
          {
            action: 'SET_PLAN',
            targetAccountId: dataB.account.sittoAccountId,
            planCode: 'FREE',
            status: 'ACTIVE',
          },
          cookieA
        )
      );
      expect(downgradeRes.status).toBe(200);
      const entBDowngraded = (await (
        await entitlementsGet(
          jsonReq('http://localhost/api/v1/iam/id/entitlements', 'GET', undefined, cookieB)
        )
      ).json()) as { entitlements: { erpAccess: boolean; effectivePlanCode: string } };
      expect(entBDowngraded.entitlements.erpAccess).toBe(false);
      expect(entBDowngraded.entitlements.effectivePlanCode).toBe('FREE');

      // 5. Cuenta A crea 2 proyectos y emite invitación dirigida (P1) + enlace abierto (P2)
      const proj1Res = await projectsPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/projects',
          'POST',
          {
            orgId: dataA.account.orgId,
            code: `M38A`,
            name: `Proyecto Invitados A ${suffix}`,
            visibility: 'PRIVATE',
          },
          cookieA
        )
      );
      expect(proj1Res.status).toBe(201);
      const proj1Data = (await proj1Res.json()) as {
        project: { projectId: string };
      };
      projectIds.push(proj1Data.project.projectId);

      const proj2Res = await projectsPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/projects',
          'POST',
          {
            orgId: dataA.account.orgId,
            code: `M38B`,
            name: `Proyecto Enlace B ${suffix}`,
            visibility: 'PRIVATE',
          },
          cookieA
        )
      );
      expect(proj2Res.status).toBe(201);
      const proj2Data = (await proj2Res.json()) as {
        project: { projectId: string };
      };
      projectIds.push(proj2Data.project.projectId);

      // Invitación dirigida a Marcos (@handle) como EDITOR
      const inv1Res = await projectInvitesPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${proj1Data.project.projectId}/invites`,
          'POST',
          {
            identifier: `@marcos.m38.${suffix}`,
            presetRole: 'EDITOR',
            ttlDays: 7,
          },
          cookieA
        ),
        { params: { projectId: proj1Data.project.projectId } }
      );
      expect(inv1Res.status).toBe(201);
      const inv1Data = (await inv1Res.json()) as {
        invite: { projectInviteId: string; presetRole: string };
        rawToken: string;
      };
      expect(inv1Data.invite.presetRole).toBe('EDITOR');
      expect(inv1Data.rawToken.startsWith('PRJ-')).toBe(true);

      // Enlace abierto para Proyecto 2 como VIEWER
      const inv2Res = await projectInvitesPost(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${proj2Data.project.projectId}/invites`,
          'POST',
          {
            presetRole: 'VIEWER',
            ttlDays: 7,
          },
          cookieA
        ),
        { params: { projectId: proj2Data.project.projectId } }
      );
      expect(inv2Res.status).toBe(201);
      const inv2Data = (await inv2Res.json()) as { rawToken: string };

      const listProj1 = await projectInvitesGet(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${proj1Data.project.projectId}/invites`,
          'GET',
          undefined,
          cookieA
        ),
        { params: { projectId: proj1Data.project.projectId } }
      );
      expect(listProj1.status).toBe(200);
      const listProj1Data = (await listProj1.json()) as { invites: unknown[] };
      expect(listProj1Data.invites.length).toBe(1);

      // Cuenta B ve su invitación pendiente en /project-invites y la acepta
      const myInvRes = await myProjectInvitesGet(
        jsonReq(
          'http://localhost/api/v1/workspaces/project-invites',
          'GET',
          undefined,
          cookieB
        )
      );
      expect(myInvRes.status).toBe(200);
      const myInvData = (await myInvRes.json()) as {
        invites: Array<{ projectInviteId: string; projectCode: string }>;
      };
      expect(
        myInvData.invites.some(
          (i) => i.projectInviteId === inv1Data.invite.projectInviteId
        )
      ).toBe(true);

      const acceptRes = await myProjectInvitesRespondPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/project-invites',
          'POST',
          {
            projectInviteId: inv1Data.invite.projectInviteId,
            action: 'ACCEPT',
          },
          cookieB
        )
      );
      expect(acceptRes.status).toBe(200);

      // Cuenta B canjea enlace abierto de Proyecto 2
      const redeemRes = await myProjectInvitesRespondPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/project-invites',
          'POST',
          { token: inv2Data.rawToken },
          cookieB
        )
      );
      expect(redeemRes.status).toBe(200);

      // Access map de Cuenta B refleja ambos proyectos con roles exactos
      const accessMapRes = await accessMapGet(
        jsonReq('http://localhost/api/v1/workspaces/access-map', 'GET', undefined, cookieB)
      );
      expect(accessMapRes.status).toBe(200);
      const accessMapData = (await accessMapRes.json()) as {
        accessMap: {
          projects: Array<{
            projectId: string;
            effectiveRole: string;
            accessSource: string;
            memberCount: number;
          }>;
        };
      };
      const p1 = accessMapData.accessMap.projects.find(
        (p) => p.projectId === proj1Data.project.projectId
      );
      const p2 = accessMapData.accessMap.projects.find(
        (p) => p.projectId === proj2Data.project.projectId
      );
      expect(p1?.effectiveRole).toBe('EDITOR');
      expect(p1?.accessSource).toBe('DIRECT');
      expect(p1?.memberCount).toBe(2);
      expect(p2?.effectiveRole).toBe('VIEWER');
      expect(p2?.accessSource).toBe('DIRECT');

      // 6. Verificar Issue #3 y #5: workspaceScope = 'ALL' persiste como activeOrgId = null (sin fallback a org 0)
      const patchAllCtx = await accountContextPatch(
        jsonReq(
          'http://localhost/api/v1/iam/account/context',
          'PATCH',
          {
            activeOrgId: null,
            preferences: { workspaceScope: 'ALL' },
          },
          cookieA
        )
      );
      expect(patchAllCtx.status).toBe(200);

      const getAllCtxRes = await accountContextGet(
        jsonReq('http://localhost/api/v1/iam/account/context', 'GET', undefined, cookieA)
      );
      expect(getAllCtxRes.status).toBe(200);
      const getAllCtx = (await getAllCtxRes.json()) as {
        context: {
          activeOrgId: string | null;
          preferences: { workspaceScope?: string };
        };
      };
      expect(getAllCtx.context.activeOrgId).toBeNull();
      expect(getAllCtx.context.preferences.workspaceScope).toBe('ALL');

      // Verificar /teams, /workload, /seats y /subscription con x-sitto-workspace-scope y cuenta FREE sin org
      const teamRes = await teamsPost(
        jsonReq(
          'http://localhost/api/v1/workspaces/teams',
          'POST',
          { name: `Equipo Scope ${suffix}`, code: 'SCP1' },
          cookieA,
          dataA.account.orgId
            ? { 'x-sitto-workspace-scope': dataA.account.orgId }
            : undefined
        )
      );
      expect(teamRes.status).toBe(201);
      const teamData = (await teamRes.json()) as { team: { teamId: string; orgId: string | null } };
      teamIds.push(teamData.team.teamId);
      expect(teamData.team.orgId).toBe(dataA.account.orgId ?? null);

      const [teamsScoped, workloadScoped, seatsScoped, subFreeB] = await Promise.all([
        teamsGet(
          jsonReq(
            'http://localhost/api/v1/workspaces/teams',
            'GET',
            undefined,
            cookieA,
            dataA.account.orgId
              ? { 'x-sitto-workspace-scope': dataA.account.orgId }
              : undefined
          )
        ),
        workloadGet(
          jsonReq(
            'http://localhost/api/v1/workspaces/workload',
            'GET',
            undefined,
            cookieA,
            dataA.account.orgId
              ? { 'x-sitto-workspace-scope': dataA.account.orgId }
              : undefined
          )
        ),
        seatsGet(
          jsonReq(
            'http://localhost/api/v1/workspaces/seats',
            'GET',
            undefined,
            cookieA,
            dataA.account.orgId
              ? { 'x-sitto-workspace-scope': dataA.account.orgId }
              : undefined
          )
        ),
        subscriptionGet(
          jsonReq('http://localhost/api/v1/workspaces/subscription', 'GET', undefined, cookieB)
        ),
      ]);
      expect(teamsScoped.status).toBe(200);
      expect(workloadScoped.status).toBe(200);
      expect(seatsScoped.status).toBe(200);
      expect(subFreeB.status).toBe(200);
      const subFreeBJson = (await subFreeB.json()) as { subscription: unknown };
      expect(subFreeBJson.subscription).toBeNull();

      // Verificar actualización de color del proyecto (Issue #2)
      const colorPatchRes = await projectPatch(
        jsonReq(
          `http://localhost/api/v1/workspaces/projects/${proj1Data.project.projectId}`,
          'PATCH',
          { color: '#0EA5E9' },
          cookieA
        ),
        { params: { projectId: proj1Data.project.projectId } }
      );
      expect(colorPatchRes.status).toBe(200);
      const colorPatchJson = (await colorPatchRes.json()) as {
        project: { color: string };
      };
      expect(colorPatchJson.project.color).toBe('#0EA5E9');
    } finally {
      if (teamIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_teams WHERE team_id = ANY($1::uuid[])`, [
            teamIds,
          ])
          .catch(() => {});
      }
      if (projectIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_projects WHERE project_id = ANY($1::uuid[])`, [
            projectIds,
          ])
          .catch(() => {});
      }
      if (orgIds.length > 0) {
        await iamPool
          .query(`DELETE FROM iam_organizations WHERE org_id = ANY($1::uuid[])`, [
            orgIds,
          ])
          .catch(() => {});
      }
      if (accountIds.length > 0) {
        await iamPool
          .query(`DELETE FROM iam_accounts WHERE sitto_account_id = ANY($1::uuid[])`, [
            accountIds,
          ])
          .catch(() => {});
      }
      await iamPool.end();
      await wsPool.end();
    }
  });
});
