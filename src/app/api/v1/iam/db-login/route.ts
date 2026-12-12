import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_SESSION_COOKIE_NAME,
  dbLoginWithCredentials,
  extractIamRequestMeta,
  iamPgErrorResponse,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      identifier?: string;
      password?: string;
    };
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const result = await dbLoginWithCredentials({
      identifier: body.identifier ?? '',
      password: body.password ?? '',
      clientIp,
      userAgent,
    });

    const isHttps =
      req.headers.get('x-forwarded-proto') === 'https' ||
      req.nextUrl.protocol === 'https:';

    if (result.mfaRequired) {
      return NextResponse.json(
        {
          ok: true,
          mfaRequired: true,
          challengeToken: result.challengeToken,
          challengeExpiresAt: result.challengeExpiresAt,
          accountHint: result.accountHint,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const res = NextResponse.json(
      {
        ok: true,
        mfaRequired: false,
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
