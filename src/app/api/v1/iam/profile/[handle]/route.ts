import { NextRequest, NextResponse } from 'next/server';
import {
  getPublicProfileByHandle,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { handle: string } }
) {
  try {
    await resolveDbSessionFromRequest(req);
    const profile = await getPublicProfileByHandle(context.params.handle);
    return NextResponse.json(
      { ok: true, profile },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
