import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_REFRESH_COOKIE_NAME,
  SITTO_SESSION_COOKIE_NAME,
  clearAllSittoSessionCookies,
  dbLogoutSession,
  extractIamRequestMeta,
  iamPgErrorResponse,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SITTO_SESSION_COOKIE_NAME)?.value;
    const refreshToken = req.cookies.get(SITTO_REFRESH_COOKIE_NAME)?.value;
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    await dbLogoutSession({
      sessionToken: token,
      refreshToken,
      clientIp,
      userAgent,
    });

    const res = NextResponse.json({ ok: true }, { status: 200 });
    clearAllSittoSessionCookies(res, req, { clearSiteData: true });
    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
