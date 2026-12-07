import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const data = await getMod11ProductionService().getOverview(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
