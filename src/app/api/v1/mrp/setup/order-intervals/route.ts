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
    const intervals = await getMod12MrpService().listOrderIntervals(ctx);
    return NextResponse.json({ intervals }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const body = await req.json();
    const interval = await getMod12MrpService().createOrderInterval(ctx, body);
    return NextResponse.json({ interval }, { status: 201 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
