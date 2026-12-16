import { NextRequest, NextResponse } from 'next/server';
import { confirmAttendanceByMagicToken } from '@/modules/connect/connect-activity-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      token?: string;
    };
    const confirmation = await confirmAttendanceByMagicToken(body.token ?? '');
    return NextResponse.json(
      { ok: true, confirmation },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return connectPgErrorResponse(err);
  }
}
