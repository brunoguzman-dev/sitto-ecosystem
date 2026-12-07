import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { bpId: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const items = await getMod07Service().listCatalogNumbers(ctx, Number(params.bpId));
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { bpId: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const item = await getMod07Service().upsertCatalogNumber(ctx, {
      ...body,
      bpId: Number(params.bpId),
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
