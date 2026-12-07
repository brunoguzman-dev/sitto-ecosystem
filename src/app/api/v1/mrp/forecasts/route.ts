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
    const forecasts = await getMod12MrpService().listForecasts(ctx);
    return NextResponse.json({ forecasts }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const forecast = await getMod12MrpService().createOrUpdateForecast(ctx, body);
    return NextResponse.json({ forecast }, { status: 201 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const forecast = await getMod12MrpService().createOrUpdateForecast(ctx, body);
    return NextResponse.json({ forecast }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const forecastId = Number(req.nextUrl.searchParams.get('forecastId') ?? 0);
    const res = await getMod12MrpService().deleteForecast(ctx, forecastId);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
