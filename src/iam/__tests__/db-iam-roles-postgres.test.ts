import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { POST as dbLoginPost } from '@/app/api/v1/iam/db-login/route';
import { POST as dbLogoutPost } from '@/app/api/v1/iam/db-logout/route';
import { POST as dbRefreshPost } from '@/app/api/v1/iam/db-refresh/route';
import { GET as sessionGet } from '@/app/api/v1/iam/session/route';
import { POST as orgsPost } from '@/app/api/v1/iam/organizations/route';
import {
  GET as membersGet,
  POST as membersPost,
  PATCH as membersPatch,
  DELETE as membersDelete,
} from '@/app/api/v1/iam/organizations/members/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';
const ERP_GATE_URL =
  process.env.ERP_GATE_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_session=([^;]+)/);
  return match ? match[1] : '';
}

function extractRefreshCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_refresh=([^;]+)/);
  return match ? match[1] : '';
}

describe('Etapa 2 — Sitto ID PostgreSQL: Seguridad Industrial, Entidades y Gestión de Roles', () => {
  const suffix = Date.now().toString(36).slice(-5);
  const adminHandle = `etapa2.adm.${suffix}`;
  const colabHandle = `etapa2.col.${suffix}`;
  const outsiderHandle = `etapa2.out.${suffix}`;
  const orgCodeCreated: string[] = [];

  beforeEach(() => {
    resetIamPgRateLimiterForTest();
  });

  it('registra cuentas Sitto ID + empresa, bloquea tras 5 intentos fallidos (423), gestiona roles con RBAC y revoca sesión', async () => {
    try {
      // 1. Registro completo de Admin + Organización en PostgreSQL
    const regAdminRes = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Lucía Fernández',
          handle: adminHandle,
          email: `${adminHandle}@sitto.test.py`,
          password: 'AdminSeguro#2026PY',
          rolOperativo: 'ADMIN_CORP',
          mode: 'CREAR_ESPACIO',
          organizationName: `Comercial Guaraní ${suffix} S.R.L.`,
          taxId: '80055443-1',
          sectorPy: 'COMERCIO',
          teamName: 'Casa Matriz',
        }),
      })
    );
    expect(regAdminRes.status).toBe(201);
    let adminCookie = extractSessionCookie(regAdminRes);
    let adminRefreshCookie = extractRefreshCookie(regAdminRes);
    expect(adminCookie.length).toBeGreaterThan(20);
    expect(adminRefreshCookie.length).toBeGreaterThan(20);
    const regAdminJson = (await regAdminRes.json()) as {
      ok: boolean;
      companies: Array<{ companyCode: string; roleInCompany: string }>;
    };
    expect(regAdminJson.companies.length).toBeGreaterThanOrEqual(1);
    const companyCode = regAdminJson.companies[0].companyCode;
    orgCodeCreated.push(companyCode);
    expect(regAdminJson.companies[0].roleInCompany).toBe('ADMIN_CORP');

    // 2. Registro de colaborador independiente y prueba de lockout tras 5 fallos
    const regColabRes = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Marcos Benítez',
          handle: colabHandle,
          email: `${colabHandle}@sitto.test.py`,
          password: 'ColabSeguro#2026PY',
          mode: 'CUENTA_SOLA',
        }),
      })
    );
    expect(regColabRes.status).toBe(201);
    const colabCookie = extractSessionCookie(regColabRes);
    const colabJson = (await regColabRes.json()) as {
      account: { sittoAccountId: string };
    };

    // 5 intentos fallidos seguidos -> los primeros 4 retornan 401, el 5to retorna 423 ACCOUNT_LOCKED
    for (let i = 1; i <= 4; i++) {
      const failRes = await dbLoginPost(
        new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ identifier: colabHandle, password: 'WrongPassword#999' }),
        })
      );
      expect(failRes.status).toBe(401);
    }
    const lockRes = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: colabHandle, password: 'WrongPassword#999' }),
      })
    );
    expect(lockRes.status).toBe(423);

    // Incluso con la clave correcta mientras está bloqueada retorna 423
    const blockedValidRes = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: colabHandle, password: 'ColabSeguro#2026PY' }),
      })
    );
    expect(blockedValidRes.status).toBe(423);

    // 3. Gestión de miembros y roles: Admin vincula al colaborador por @handle
    const addMemberRes = await membersPost(
      new NextRequest('http://localhost:3000/api/v1/iam/organizations/members', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminCookie}`,
        },
        body: JSON.stringify({
          action: 'ADD_MEMBER',
          companyCode,
          identifier: `@${colabHandle}`,
          companyRole: 'COLABORADOR',
          teamName: 'Salón Centro',
        }),
      })
    );
    expect(addMemberRes.status).toBe(201);

    // Colaborador NO puede autopromoverse ni modificar roles (403 Forbidden)
    const selfEscalateRes = await membersPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/organizations/members', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${colabCookie}`,
        },
        body: JSON.stringify({
          companyCode,
          targetAccountId: colabJson.account.sittoAccountId,
          companyRole: 'ADMIN_CORP',
        }),
      })
    );
    expect(selfEscalateRes.status).toBe(403);

    // Admin promueve al colaborador a LIDER_EQUIPO
    const promoteRes = await membersPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/organizations/members', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminCookie}`,
        },
        body: JSON.stringify({
          companyCode,
          targetAccountId: colabJson.account.sittoAccountId,
          companyRole: 'LIDER_EQUIPO',
        }),
      })
    );
    expect(promoteRes.status).toBe(200);
    const promotedJson = (await promoteRes.json()) as {
      member: { companyRole: string };
    };
    expect(promotedJson.member.companyRole).toBe('LIDER_EQUIPO');

    // 4. Protección de último ADMIN_CORP: no puede autodegradarse (409)
    const sessAdminRes = await sessionGet(
      new NextRequest('http://localhost:3000/api/v1/iam/session', {
        headers: { authorization: `Bearer ${adminCookie}` },
      })
    );
    expect(sessAdminRes.status).toBe(200);
    const sessAdminJson = (await sessAdminRes.json()) as {
      account: { sittoAccountId: string };
    };

    const demoteLastAdminRes = await membersPatch(
      new NextRequest('http://localhost:3000/api/v1/iam/organizations/members', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminCookie}`,
        },
        body: JSON.stringify({
          companyCode,
          targetAccountId: sessAdminJson.account.sittoAccountId,
          companyRole: 'COLABORADOR',
        }),
      })
    );
    expect(demoteLastAdminRes.status).toBe(409);

    // 5. Token de invitación emitido por Admin + registro con token + aislamiento estricto de otra cuenta
    const inviteRes = await membersPost(
      new NextRequest('http://localhost:3000/api/v1/iam/organizations/members', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminCookie}`,
        },
        body: JSON.stringify({
          action: 'CREATE_INVITE',
          companyCode,
          companyRole: 'COLABORADOR',
          teamName: 'Caja 1',
        }),
      })
    );
    expect(inviteRes.status).toBe(201);
    const inviteJson = (await inviteRes.json()) as { plainInviteToken: string };
    expect(inviteJson.plainInviteToken).toMatch(/^SITTO-/);

    // Usuario externo no pertenece a la empresa -> 403 al listar miembros
    const regOutsiderRes = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Externo Aislado',
          handle: outsiderHandle,
          email: `${outsiderHandle}@otro.test.py`,
          password: 'ExternoSeguro#2026',
          mode: 'CUENTA_SOLA',
        }),
      })
    );
    expect(regOutsiderRes.status).toBe(201);
    const outsiderCookie = extractSessionCookie(regOutsiderRes);

    const forbiddenMembersRes = await membersGet(
      new NextRequest(
        `http://localhost:3000/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(companyCode)}`,
        { headers: { authorization: `Bearer ${outsiderCookie}` } }
      )
    );
    expect(forbiddenMembersRes.status).toBe(403);

    // Protección último ADMIN_CORP al intentar eliminar (409) y eliminación de miembro LIDER_EQUIPO (200)
    const removeLastAdminRes = await membersDelete(
      new NextRequest(
        `http://localhost:3000/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(companyCode)}&targetAccountId=${encodeURIComponent(sessAdminJson.account.sittoAccountId)}`,
        {
          method: 'DELETE',
          headers: { authorization: `Bearer ${adminCookie}` },
        }
      )
    );
    expect(removeLastAdminRes.status).toBe(409);

    const removeColabRes = await membersDelete(
      new NextRequest(
        `http://localhost:3000/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(companyCode)}&targetAccountId=${encodeURIComponent(colabJson.account.sittoAccountId)}`,
        {
          method: 'DELETE',
          headers: { authorization: `Bearer ${adminCookie}` },
        }
      )
    );
    expect(removeColabRes.status).toBe(200);

    // Admin crea segunda empresa y verifica listado
    const secondOrgRes = await orgsPost(
      new NextRequest('http://localhost:3000/api/v1/iam/organizations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminCookie}`,
        },
        body: JSON.stringify({ legalName: `Sucursal Encarnación ${suffix} S.A.` }),
      })
    );
    expect(secondOrgRes.status).toBe(201);

    // 6. Rotación de refresh token persistente (365d) + invalidación estricta en logout
    const refreshRes = await dbRefreshPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-refresh', {
        method: 'POST',
        headers: { cookie: `sitto_id_refresh=${adminRefreshCookie}` },
      })
    );
    expect(refreshRes.status).toBe(200);
    const nextAdminCookie = extractSessionCookie(refreshRes);
    const nextAdminRefreshCookie = extractRefreshCookie(refreshRes);
    expect(nextAdminCookie.length).toBeGreaterThan(20);
    expect(nextAdminRefreshCookie.length).toBeGreaterThan(20);
    expect(nextAdminRefreshCookie).not.toBe(adminRefreshCookie);

    // Refresh token previo ya rotado queda inválido (401)
    const reusedRefreshRes = await dbRefreshPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-refresh', {
        method: 'POST',
        headers: { cookie: `sitto_id_refresh=${adminRefreshCookie}` },
      })
    );
    expect(reusedRefreshRes.status).toBe(401);

    adminCookie = nextAdminCookie;
    adminRefreshCookie = nextAdminRefreshCookie;

    // Logout revoca tanto access session como refresh token en PostgreSQL
    const logoutRes = await dbLogoutPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-logout', {
        method: 'POST',
        headers: {
          cookie: `sitto_id_session=${adminCookie}; sitto_id_refresh=${adminRefreshCookie}`,
        },
      })
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('clear-site-data')).toContain('storage');

    const afterLogoutSess = await sessionGet(
      new NextRequest('http://localhost:3000/api/v1/iam/session', {
        headers: { authorization: `Bearer ${adminCookie}` },
      })
    );
    expect(afterLogoutSess.status).toBe(401);

    const afterLogoutRefresh = await dbRefreshPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-refresh', {
        method: 'POST',
        headers: { cookie: `sitto_id_refresh=${adminRefreshCookie}` },
      })
    );
    expect(afterLogoutRefresh.status).toBe(401);
    } finally {
      // Limpieza garantizada de datos temporales del test
      const iamCleanup = new Pool({ connectionString: IAM_URL, max: 2 });
      const erpCleanup = new Pool({ connectionString: ERP_GATE_URL, max: 2 });
      try {
        await iamCleanup.query(
          `DELETE FROM iam_organizations WHERE org_slug LIKE $1`,
          [`%${suffix.toUpperCase()}%`]
        );
        await iamCleanup.query(
          `DELETE FROM iam_accounts WHERE handle = ANY($1::text[])`,
          [[adminHandle, colabHandle, outsiderHandle]]
        );
        const compRows = await erpCleanup.query<{ company_id: number }>(
          `SELECT company_id FROM adm_companies WHERE legal_name LIKE $1`,
          [`%${suffix}%`]
        );
        for (const r of compRows.rows) {
          await erpCleanup.query(`DELETE FROM adm_company_auth_policies WHERE company_id = $1`, [r.company_id]);
          await erpCleanup.query(`DELETE FROM adm_users WHERE company_id = $1`, [r.company_id]);
          await erpCleanup.query(`DELETE FROM adm_companies WHERE company_id = $1`, [r.company_id]);
        }
      } finally {
        await iamCleanup.end();
        await erpCleanup.end();
      }
    }
  }, 30_000);
});
