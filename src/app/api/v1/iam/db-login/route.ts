import { NextRequest, NextResponse } from 'next/server';
import {
  applyPersistentSessionCookies,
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

    if (result.mfaRequired) {
      return NextResponse.json(
        {
          ok: true,
          mfaRequired: true,
          challengeToken: result.challengeToken,
          challengeExpiresAt: result.challengeExpiresAt,
          accountHint: result.accountHint,
        },
        { status: 200, headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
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
      { status: 200 }
    );

    applyPersistentSessionCookies(res, req, {
      sessionToken: result.sessionToken,
      refreshToken: result.refreshToken,
    });

    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
