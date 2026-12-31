import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta } from '@/iam/http';
import {
  SITTO_REFRESH_COOKIE_NAME,
  SITTO_SESSION_COOKIE_NAME,
  clearAllSittoSessionCookies,
  dbLogoutSession,
} from '@/iam/iam-postgres.service';
import { getSittoIamRuntime } from '@/iam/runtime';
import {
  revokeErpSessionByToken,
} from '@/modules/administration/erp-governance-pg.service';
import { SITTO_ERP_SESSION_COOKIE } from '@/modules/administration/erp-session-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    sittoAccountId?: string;
    iamSessionToken?: string;
  };
  const { clientIp, userAgent } = extractRequestMeta(req);

  const dbSessionToken = req.cookies.get(SITTO_SESSION_COOKIE_NAME)?.value;
  const dbRefreshToken = req.cookies.get(SITTO_REFRESH_COOKIE_NAME)?.value;
  const erpSessionToken = req.cookies.get(SITTO_ERP_SESSION_COOKIE)?.value;

  if (dbSessionToken || dbRefreshToken) {
    try {
      await dbLogoutSession({
        sessionToken: dbSessionToken,
        refreshToken: dbRefreshToken,
        clientIp,
        userAgent,
      });
    } catch {
      // Logout idempotente: no bloquear si la sesión ya expiró o fue revocada
    }
  }

  if (erpSessionToken) {
    await revokeErpSessionByToken(erpSessionToken, 'IAM_LOGOUT').catch(
      () => undefined
    );
  }

  let notifiedClients: string[] = [];
  const iam = getSittoIamRuntime();
  let accountId: string | undefined =
    process.env.VITEST === 'true' ? body.sittoAccountId : undefined;
  const cookieSess = req.cookies.get('sitto_iam_session')?.value;
  const authHeader = req.headers.get('authorization');

  if (!accountId && (authHeader || body.iamSessionToken || cookieSess)) {
    try {
      accountId = await iam.resolveAccountIdFromAuth({
        authorizationHeader: authHeader,
        iamSessionToken: body.iamSessionToken ?? cookieSess,
      });
    } catch {
      // Token inválido o expirado en runtime: continuar limpieza idempotente
    }
  }

  if (accountId || body.iamSessionToken || cookieSess) {
    try {
      const res = await iam.logoutGlobal({
        sittoAccountId: accountId,
        iamSessionToken: body.iamSessionToken ?? cookieSess,
        clientIp,
        userAgent,
      });
      notifiedClients = res.notifiedClients ?? [];
    } catch {
      // Cierre idempotente si la sesión ya no existía en memoria
    }
  }

  const response = NextResponse.json(
    { ok: true, revoked: true, notifiedClients },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
  clearAllSittoSessionCookies(response, req, { clearSiteData: true });
  return response;
}
