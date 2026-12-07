import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const result = await getMod12MrpService().generateIntelligentForecast(ctx, body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
