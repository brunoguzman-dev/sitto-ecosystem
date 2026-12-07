import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const refTime = req.nextUrl.searchParams.get('referenceTimeIso') || undefined;
    const monitor = await getMod13Service().getServiceMonitor(ctx, refTime);
    return NextResponse.json(monitor, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const res = await getMod13Service().runSlaEscalationCheck(ctx, body.referenceTimeIso);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
