import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const result = await getMod11ProductionService().rollupParentItemPrices(ctx, body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
