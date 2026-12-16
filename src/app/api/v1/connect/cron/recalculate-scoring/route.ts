import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import { recalculateConnectScoring } from '@/modules/connect/connect-scoring-pg.service';

export const dynamic = 'force-dynamic';

function hasValidCronSecret(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET?.trim() ?? '';
  if (expected.length < 16) return false;
  const authHeader = req.headers.get('authorization')?.trim() ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  const d1 = createHash('sha256').update(token).digest();
  const d2 = createHash('sha256').update(expected).digest();
  return timingSafeEqual(d1, d2);
}

export async function POST(req: NextRequest) {
  try {
    let actorLabel = 'cron-scoring';
    if (!hasValidCronSecret(req)) {
      const admin = await requireConnectLocalAdmin(req);
      actorLabel = admin.actorLabel;
    }
    const summary = await recalculateConnectScoring({ actorLabel });
    return NextResponse.json(
      { ok: true, summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
