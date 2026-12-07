import { NextRequest, NextResponse } from 'next/server';
import {
  getMod09Service,
  mod09ErrorResponse,
  resolveMod09RequestContext,
} from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const rows = await getMod09Service().listRemisionNotes(ctx);
    return NextResponse.json({ remisiones: rows }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const res = await getMod09Service().createRemisionNote(ctx, body);
    return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
