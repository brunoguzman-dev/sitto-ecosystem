import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_SESSION_COOKIE_NAME,
  dbLogoutSession,
  extractIamRequestMeta,
  iamPgErrorResponse,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SITTO_SESSION_COOKIE_NAME)?.value;
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    await dbLogoutSession({
      sessionToken: token,
      clientIp,
      userAgent,
    });

    const res = NextResponse.json(
      { ok: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
    res.cookies.delete(SITTO_SESSION_COOKIE_NAME);
    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
