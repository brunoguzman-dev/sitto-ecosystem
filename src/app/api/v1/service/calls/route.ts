import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';
import type { SvcCallCategory } from '@/modules/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const calls = await getMod13Service().listCalls(ctx, {
      callCategory: (sp.get('callCategory') as SvcCallCategory) || undefined,
      queueId: sp.get('queueId') ? Number(sp.get('queueId')) : undefined,
    });
    return NextResponse.json({ calls }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const res = await getMod13Service().createOrUpdateCall(ctx, body);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const res = await getMod13Service().createOrUpdateCall(ctx, body);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
