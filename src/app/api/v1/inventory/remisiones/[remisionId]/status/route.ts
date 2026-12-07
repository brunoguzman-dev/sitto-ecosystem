import { NextRequest, NextResponse } from 'next/server';
import {
  getMod09Service,
  mod09ErrorResponse,
  resolveMod09RequestContext,
} from '@/modules/inventory/mod09-http';
import { Mod09ApiError } from '@/modules/inventory/mod09-shared';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ remisionId: string }> }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const { remisionId } = await context.params;
    const id = Number(remisionId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Mod09ApiError(400, 'INV_INVALID_REMISION_ID', 'El identificador de remisión es inválido.');
    }
    const body = await req.json();
    const res = await getMod09Service().updateRemisionStatus(ctx, id, body.status, body.remarks);
    return NextResponse.json(res, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
