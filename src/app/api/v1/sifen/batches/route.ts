import { NextRequest, NextResponse } from 'next/server';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';
import type { SifenPgService } from '@/modules/sifen/sifen-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const batches = await getSifenService().listBatches(ctx);
    return NextResponse.json(
      { batches },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      SifenPgService['packageBatch']
    >[1];
    const batch = await getSifenService().packageBatch(ctx, body);
    return NextResponse.json(
      { batch },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
