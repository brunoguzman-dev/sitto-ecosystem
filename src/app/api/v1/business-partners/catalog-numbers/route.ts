import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const bpId = req.nextUrl.searchParams.get('bpId');
    const items = await getMod07Service().listCatalogNumbers(
      ctx,
      bpId ? Number(bpId) : undefined
    );
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const item = await getMod07Service().upsertCatalogNumber(ctx, body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
