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
    const items = await getMod07Service().listDunningTerms(ctx);
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const item = await getMod07Service().upsertDunningTerm(ctx, body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
