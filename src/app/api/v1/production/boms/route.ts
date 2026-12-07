import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const boms = await getMod11ProductionService().listBoms(ctx);
    return NextResponse.json({ boms }, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json();
    const bom = await getMod11ProductionService().createOrUpdateBom(ctx, body);
    return NextResponse.json({ bom }, { status: 201 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json();
    const bom = await getMod11ProductionService().createOrUpdateBom(ctx, body);
    return NextResponse.json({ bom }, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const parentItemId = Number(req.nextUrl.searchParams.get('parentItemId') ?? 0);
    const res = await getMod11ProductionService().deleteBom(ctx, parentItemId);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
