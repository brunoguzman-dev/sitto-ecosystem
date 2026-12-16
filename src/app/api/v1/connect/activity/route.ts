import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { getConnectActivityOverview } from '@/modules/connect/connect-activity-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const overview = await getConnectActivityOverview(
      session.account.sittoAccountId
    );
    return NextResponse.json(
      { ok: true, overview },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
