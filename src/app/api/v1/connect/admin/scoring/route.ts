import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import type { ConnectScoringConfigDto } from '@/modules/connect/connect-domain';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  getConnectScoringConfig,
  updateConnectScoringConfig,
} from '@/modules/connect/connect-scoring-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const config = await getConnectScoringConfig();
    return NextResponse.json(
      { ok: true, config },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const body = (await req.json().catch(() => ({}))) as Partial<
      Omit<ConnectScoringConfigDto, 'updatedAt'>
    >;
    const config = await updateConnectScoringConfig(body, admin.actorLabel);
    return NextResponse.json(
      { ok: true, config },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
