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
    const sifenDocIdParam = req.nextUrl.searchParams.get('sifenDocId');
    const sifenDocId = sifenDocIdParam ? Number(sifenDocIdParam) : undefined;
    const events = await getSifenService().listEvents(
      ctx,
      sifenDocId && Number.isFinite(sifenDocId) ? sifenDocId : undefined
    );
    return NextResponse.json(
      { events },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveSifenRequestContext(req);
    const body = (await req.json()) as Parameters<SifenPgService['registerEvent']>[1];
    const event = await getSifenService().registerEvent(ctx, body);
    return NextResponse.json(
      { event },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
