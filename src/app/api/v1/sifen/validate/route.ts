import { NextRequest, NextResponse } from 'next/server';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';
import type { SifenPgService } from '@/modules/sifen/sifen-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const body = (await req.json()) as Parameters<
      SifenPgService['validateXmlOffline']
    >[1];
    const report = await getSifenService().validateXmlOffline(ctx, body);
    return NextResponse.json(
      { report },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
