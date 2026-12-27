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
    const data = await getMod12MrpService().getQuickReplenishment(ctx);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const res = await getMod12MrpService().executeQuickReplenishment(ctx, body);
    return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
