import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';
import type { BlanketAgreementScope } from '@/modules/mdm/mod07-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const bpId = sp.get('bpId') ? Number(sp.get('bpId')) : undefined;
    const scope = (sp.get('scope') as BlanketAgreementScope | null) ?? undefined;
    const items = await getMod07Service().listBlanketAgreements(ctx, { bpId, scope });
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const item = await getMod07Service().createBlanketAgreement(ctx, body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
