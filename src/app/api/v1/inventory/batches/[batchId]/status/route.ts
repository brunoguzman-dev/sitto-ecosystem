import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { batchId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    const updated = await getMod09Service().updateBatchStatus(ctx, Number(params.batchId), body.status);
    return NextResponse.json(updated, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
