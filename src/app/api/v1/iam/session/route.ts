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
  const silent = req.nextUrl.searchParams.get('silent') === '1';
  const unauthenticatedResponse = (err: unknown) => {
    const res = silent
      ? NextResponse.json(
          { ok: false, authenticated: false, account: null },
          {
            status: 200,
            headers: {
              'Cache-Control': 'private, no-store, no-cache, must-revalidate',
              Pragma: 'no-cache',
              Vary: 'Cookie',
            },
          }
        )
      : iamPgErrorResponse(err);
    if (silent || res.status === 401) {
      clearAllSittoSessionCookies(res, req);
    }
    return res;
  };

  try {
    const session = await resolveDbSessionFromRequest(req);
    return NextResponse.json(
      {
        ok: true,
        authenticated: true,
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
            authenticated: true,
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
        return unauthenticatedResponse(refreshErr);
      }
    }

    return unauthenticatedResponse(err);
  }
}
