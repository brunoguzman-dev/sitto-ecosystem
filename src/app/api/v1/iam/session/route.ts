import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_REFRESH_COOKIE_NAME,
  applyPersistentSessionCookies,
  clearAllSittoSessionCookies,
  extractIamRequestMeta,
  iamPgErrorResponse,
  refreshDbSessionFromToken,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    return NextResponse.json(
      {
        ok: true,
        ...session,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'private, no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
          Vary: 'Cookie',
        },
      }
    );
  } catch (err) {
    const refreshToken = req.cookies.get(SITTO_REFRESH_COOKIE_NAME)?.value;
    if (refreshToken) {
      try {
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
          },
          { status: 200 }
        );
        applyPersistentSessionCookies(res, req, {
          sessionToken: refreshed.sessionToken,
          refreshToken: refreshed.refreshToken,
        });
        return res;
      } catch (refreshErr) {
        const res = iamPgErrorResponse(refreshErr);
        if (res.status === 401) {
          clearAllSittoSessionCookies(res, req);
        }
        return res;
      }
    }

    const res = iamPgErrorResponse(err);
    if (res.status === 401) {
      clearAllSittoSessionCookies(res, req);
    }
    return res;
  }
}
