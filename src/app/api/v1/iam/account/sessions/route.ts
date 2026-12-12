import { NextRequest, NextResponse } from 'next/server';
import {
  iamPgErrorResponse,
  listMyActiveSessions,
  resolveDbSessionFromRequest,
  revokeMySessions,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const sessions = await listMyActiveSessions({
      sittoAccountId: session.account.sittoAccountId,
      currentSessionId: session.currentSessionId,
    });
    return NextResponse.json(
      { ok: true, sessions },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const sessionId = req.nextUrl.searchParams.get('sessionId') ?? undefined;
    const revokeOthers = req.nextUrl.searchParams.get('others') === '1';
    const result = await revokeMySessions({
      sittoAccountId: session.account.sittoAccountId,
      currentSessionId: session.currentSessionId,
      sessionId,
      revokeOthers,
    });
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
