import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ objType: string }> }
) {
  try {
    const { objType } = await params;
    const ctx = await resolveMod01ContextFromRequest(req);
    const all = await getMod01Service().listDocumentSettings(ctx);
    const target = Number(objType);
    const item = all.find((row) => Number(row.obj_type) === target) ?? null;
    return NextResponse.json({ objType: target, setting: item, all }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ objType: string }> }
) {
  try {
    const { objType } = await params;
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['upsertDocumentSettings']
    >[2];
    const setting = await getMod01Service().upsertDocumentSettings(
      ctx,
      Number(objType),
      body
    );
    return NextResponse.json({ setting }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
