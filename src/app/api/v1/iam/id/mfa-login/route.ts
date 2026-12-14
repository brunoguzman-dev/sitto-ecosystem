import { NextRequest, NextResponse } from 'next/server';
import {
  applyPersistentSessionCookies,
  extractIamRequestMeta,
  iamPgErrorResponse,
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

    const res = NextResponse.json(
      {
        ok: true,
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
