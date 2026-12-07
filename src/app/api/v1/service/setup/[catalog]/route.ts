import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const rows = await getMod13Service().manageSetupCatalog(ctx, params.catalog, 'LIST');
    return NextResponse.json({ rows }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const item = await getMod13Service().manageSetupCatalog(ctx, params.catalog, 'CREATE', body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json();
    const item = await getMod13Service().manageSetupCatalog(ctx, params.catalog, 'UPDATE', body);
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const queueId = Number(req.nextUrl.searchParams.get('queueId') ?? 0);
    const res = await getMod13Service().manageSetupCatalog(ctx, params.catalog, 'DELETE', { queueId });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
