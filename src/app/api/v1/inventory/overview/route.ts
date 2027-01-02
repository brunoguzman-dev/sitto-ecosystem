import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const data = await getMod09Service().getOverview(ctx);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
