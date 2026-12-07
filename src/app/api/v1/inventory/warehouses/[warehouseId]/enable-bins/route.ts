import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export async function POST(
  req: NextRequest,
  { params }: { params: { warehouseId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const res = await getMod09Service().enableBinLocationsLate(ctx, Number(params.warehouseId));
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
