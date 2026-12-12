import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  listMyPendingOrgInvites,
  redeemOrgInviteByToken,
  resolveDbSessionFromRequest,
  respondToOrgInvite,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const invitations = await listMyPendingOrgInvites({
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, invitations },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'ACCEPT' | 'DECLINE' | 'REDEEM_TOKEN';
      inviteId?: string;
      token?: string;
    };

    if (body.action === 'REDEEM_TOKEN') {
      const redeemed = await redeemOrgInviteByToken({
        sittoAccountId: session.account.sittoAccountId,
        rawToken: body.token ?? '',
        clientIp,
      });
      return NextResponse.json(
        { ok: true, ...redeemed },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const decision = body.action === 'DECLINE' ? 'DECLINE' : 'ACCEPT';
    const result = await respondToOrgInvite({
      sittoAccountId: session.account.sittoAccountId,
      inviteId: body.inviteId ?? '',
      decision,
      clientIp,
    });
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
