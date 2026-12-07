import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const series = await getMod01Service().listDocumentSeries(ctx);
    return NextResponse.json({ series }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['createDocumentSeries']
    >[1];
    const series = await getMod01Service().createDocumentSeries(ctx, body);
    return NextResponse.json({ series }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
