import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const overview = await getMod09Service().getOverview(ctx);
    return NextResponse.json({ warehouses: overview.warehouses, bins: overview.bins }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const created = await getMod09Service().createWarehouse(ctx, body);
    return NextResponse.json(created, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
