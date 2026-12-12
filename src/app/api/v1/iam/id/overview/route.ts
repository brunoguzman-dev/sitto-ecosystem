import { NextRequest, NextResponse } from 'next/server';
import {
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { getSittoIdOverview } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const overview = await getSittoIdOverview({
      sittoAccountId: session.account.sittoAccountId,
      currentSessionId: session.currentSessionId,
    });
    return NextResponse.json(
      { ok: true, overview },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
