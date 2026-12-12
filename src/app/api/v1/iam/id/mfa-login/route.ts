import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  SITTO_SESSION_COOKIE_NAME,
} from '@/iam/iam-postgres.service';
import { verifyLoginMfaChallenge } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      challengeToken?: string;
      code?: string;
    };
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const result = await verifyLoginMfaChallenge({
      challengeToken: body.challengeToken ?? '',
      code: body.code ?? '',
      clientIp,
      userAgent,
    });

    const isHttps =
      req.headers.get('x-forwarded-proto') === 'https' ||
      req.nextUrl.protocol === 'https:';

    const res = NextResponse.json(
      {
        ok: true,
        account: result.account,
        companies: result.companies,
        teammates: result.teammates,
        sessionExpiresAt: result.sessionExpiresAt,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );

    res.cookies.set(SITTO_SESSION_COOKIE_NAME, result.sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      path: '/',
      maxAge: 24 * 60 * 60,
    });

    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
