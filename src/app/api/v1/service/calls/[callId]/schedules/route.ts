import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { callId: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const schedules = await getMod13Service().manageCallSchedules(ctx, Number(params.callId), 'LIST');
    return NextResponse.json({ schedules }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { callId: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const action = (body.action || 'CREATE') as 'CREATE' | 'CHECKIN' | 'CHECKOUT';
    const schedule = await getMod13Service().manageCallSchedules(
      ctx,
      Number(params.callId),
      action,
      body
    );
    return NextResponse.json({ schedule }, { status: action === 'CREATE' ? 201 : 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { callId: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const action = (body.action || 'CHECKOUT') as 'CHECKIN' | 'CHECKOUT';
    const schedule = await getMod13Service().manageCallSchedules(
      ctx,
      Number(params.callId),
      action,
      body
    );
    return NextResponse.json({ schedule }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
