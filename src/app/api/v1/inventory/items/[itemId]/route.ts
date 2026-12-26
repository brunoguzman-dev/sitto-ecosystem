import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { itemId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const detail = await getMod09Service().getItemDetail(ctx, Number(params.itemId));
    return NextResponse.json(detail, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { itemId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const updated = await getMod09Service().patchItem(ctx, Number(params.itemId), body);
    return NextResponse.json(updated, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
