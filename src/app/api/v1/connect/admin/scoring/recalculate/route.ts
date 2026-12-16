import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import { recalculateConnectScoring } from '@/modules/connect/connect-scoring-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const summary = await recalculateConnectScoring({
      actorLabel: admin.actorLabel,
    });
    return NextResponse.json(
      { ok: true, summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
