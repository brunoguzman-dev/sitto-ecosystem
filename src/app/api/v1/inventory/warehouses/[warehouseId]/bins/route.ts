import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export async function POST(
  req: NextRequest,
  { params }: { params: { warehouseId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const bins = await getMod09Service().createOrGenerateBins(ctx, Number(params.warehouseId), body);
    return NextResponse.json({ bins }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
