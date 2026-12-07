import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export async function POST(
  req: NextRequest,
  { params }: { params: { pickEntry: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const res = await getMod09Service().generatePickDeliveries(
      ctx,
      Number(params.pickEntry),
      body.postingDate ?? new Date().toISOString().slice(0, 10)
    );
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
