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
    const resources = await getMod10ResourcesService().listResources(ctx);
    return NextResponse.json({ resources }, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const body = await req.json();
    const res = await getMod10ResourcesService().createResource(ctx, body);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const body = await req.json();
    const res = await getMod10ResourcesService().updateResource(ctx, body);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}
