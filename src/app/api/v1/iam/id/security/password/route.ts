import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { changeMyPassword } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      currentPassword?: string;
      newPassword?: string;
      revokeOtherSessions?: boolean;
    };

    const result = await changeMyPassword({
      sittoAccountId: session.account.sittoAccountId,
      currentPassword: body.currentPassword ?? '',
      newPassword: body.newPassword ?? '',
      revokeOtherSessions: Boolean(body.revokeOtherSessions),
      currentSessionId: session.currentSessionId,
      clientIp,
      userAgent,
    });

    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
