import { NextRequest, NextResponse } from 'next/server';
import {
  getAccountWorkspaceContext,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
  updateAccountWorkspaceContext,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const context = await getAccountWorkspaceContext({
      sittoAccountId: session.account.sittoAccountId,
      currentSessionId: session.currentSessionId,
    });
    return NextResponse.json(
      { ok: true, context },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      activeOrgId?: string | null;
      preferences?: Record<string, unknown>;
    };
    const context = await updateAccountWorkspaceContext({
      sittoAccountId: session.account.sittoAccountId,
      activeOrgId: body.activeOrgId,
      preferences: body.preferences,
    });
    return NextResponse.json(
      { ok: true, context },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
