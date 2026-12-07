import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const res = await getMod09Service().createStockTransferOrRequest(ctx, 1250000001, body);
    return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
