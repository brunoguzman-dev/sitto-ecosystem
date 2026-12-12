import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { exportMyPersonalData } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const payload = await exportMyPersonalData({
      sittoAccountId: session.account.sittoAccountId,
      currentSessionId: session.currentSessionId,
      clientIp,
      userAgent,
    });
    return NextResponse.json(
      { ok: true, exportData: payload },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
