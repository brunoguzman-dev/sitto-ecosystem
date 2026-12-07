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
    const components = await getMod10ResourcesService().listCostComponents(ctx);
    return NextResponse.json({ costComponents: components }, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const body = await req.json();
    const list = Array.isArray(body) ? body : body.costComponents ?? [];
    const res = await getMod10ResourcesService().upsertCostComponents(ctx, list);
    return NextResponse.json({ costComponents: res }, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}
