import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const res = await getMod09Service().resolvePrice(ctx, {
      bpId: sp.get('bpId') ? Number(sp.get('bpId')) : null,
      itemId: Number(sp.get('itemId')),
      uomId: sp.get('uomId') ? Number(sp.get('uomId')) : undefined,
      quantity: sp.get('quantity') ?? '1',
      date: sp.get('date') ?? undefined,
    });
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const res = await getMod09Service().resolvePrice(ctx, body);
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
