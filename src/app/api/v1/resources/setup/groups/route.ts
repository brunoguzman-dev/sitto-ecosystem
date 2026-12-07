import { NextRequest, NextResponse } from 'next/server';
import {
  getMod10ResourcesService,
  mod10ErrorResponse,
  resolveMod10RequestContext,
} from '@/modules/resources/mod10-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const groups = await getMod10ResourcesService().listResourceGroups(ctx);
    return NextResponse.json({ groups }, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const body = await req.json();
    const res = await getMod10ResourcesService().createResourceGroup(ctx, body);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}
