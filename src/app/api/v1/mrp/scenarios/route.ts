import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const scenarios = await getMod12MrpService().listScenarios(ctx);
    return NextResponse.json({ scenarios }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const scenario = await getMod12MrpService().createOrUpdateScenario(ctx, body);
    return NextResponse.json({ scenario }, { status: 201 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const scenario = await getMod12MrpService().createOrUpdateScenario(ctx, body);
    return NextResponse.json({ scenario }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const scenarioId = Number(req.nextUrl.searchParams.get('scenarioId') ?? 0);
    const res = await getMod12MrpService().deleteScenario(ctx, scenarioId);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
