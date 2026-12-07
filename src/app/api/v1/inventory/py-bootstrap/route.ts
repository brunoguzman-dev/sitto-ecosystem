import { NextRequest, NextResponse } from 'next/server';
import {
  getMod09Service,
  mod09ErrorResponse,
  resolveMod09RequestContext,
} from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const res = await getMod09Service().seedParaguayInventoryCatalogs(ctx);
    return NextResponse.json(res, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
