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
    const stages = await getMod11ProductionService().listRouteStages(ctx);
    return NextResponse.json({ stages }, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json();
    const stage = await getMod11ProductionService().createRouteStage(ctx, body);
    return NextResponse.json({ stage }, { status: 201 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
