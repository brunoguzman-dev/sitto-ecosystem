import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_REFRESH_COOKIE_NAME,
  applyPersistentSessionCookies,
  clearAllSittoSessionCookies,
  extractIamRequestMeta,
  iamPgErrorResponse,
  refreshDbSessionFromToken,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const refreshToken = req.cookies.get(SITTO_REFRESH_COOKIE_NAME)?.value;
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const refreshed = await refreshDbSessionFromToken({
      refreshToken,
      clientIp,
      userAgent,
    });

    const res = NextResponse.json(
      {
        ok: true,
        account: refreshed.account,
        companies: refreshed.companies,
        teammates: refreshed.teammates,
        currentSessionId: refreshed.currentSessionId,
        activeSessionsCount: refreshed.activeSessionsCount,
        recentSecurityEvents: refreshed.recentSecurityEvents,
        sessionExpiresAt: refreshed.expiresAt,
      },
      { status: 200 }
    );
    applyPersistentSessionCookies(res, req, {
      sessionToken: refreshed.sessionToken,
      refreshToken: refreshed.refreshToken,
    });
    return res;
  } catch (err) {
    const res = iamPgErrorResponse(err);
    if (res.status === 401) {
      clearAllSittoSessionCookies(res, req);
    }
    return res;
  }
}
