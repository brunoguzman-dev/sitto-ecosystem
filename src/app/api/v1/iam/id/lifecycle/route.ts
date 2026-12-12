import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
  SITTO_SESSION_COOKIE_NAME,
} from '@/iam/iam-postgres.service';
import { deactivateMyAccount } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      currentPassword?: string;
      reason?: string;
    };

    const result = await deactivateMyAccount({
      sittoAccountId: session.account.sittoAccountId,
      currentPassword: body.currentPassword ?? '',
      reason: body.reason,
      clientIp,
      userAgent,
    });

    const res = NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    res.cookies.delete(SITTO_SESSION_COOKIE_NAME);
    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
