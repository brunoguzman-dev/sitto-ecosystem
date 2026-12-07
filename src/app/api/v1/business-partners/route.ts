import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';
import type { BpType } from '@/modules/mdm/mod07-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const bpType = (sp.get('bpType') ?? sp.get('type') ?? '') as BpType | '';
    const search = sp.get('search') ?? '';
    const top = sp.get('$top') ? Number(sp.get('$top')) : undefined;
    const skip = sp.get('$skip') ? Number(sp.get('$skip')) : undefined;
    const data = await getMod07Service().listBusinessPartners(ctx, {
      bpType,
      search,
      top,
      skip,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const created = await getMod07Service().createBusinessPartner(ctx, body);
    return NextResponse.json({ item: created, businessPartner: created }, { status: 201 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const bpId = Number(body.bpId ?? req.nextUrl.searchParams.get('bpId'));
    const updated = await getMod07Service().updateBusinessPartner(ctx, bpId, body);
    return NextResponse.json({ item: updated, businessPartner: updated }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
