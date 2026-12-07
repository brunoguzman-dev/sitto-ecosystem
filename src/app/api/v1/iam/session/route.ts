import { NextRequest, NextResponse } from 'next/server';
import {
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    return NextResponse.json(
      {
        ok: true,
        ...session,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
