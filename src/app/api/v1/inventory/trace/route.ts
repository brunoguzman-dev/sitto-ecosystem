import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const type = (req.nextUrl.searchParams.get('type') ?? 'BATCH').toUpperCase() as 'BATCH' | 'SERIAL';
    const q = req.nextUrl.searchParams.get('q') ?? '';
    const res = await getMod09Service().traceBatchOrSerial(ctx, type, q);
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
