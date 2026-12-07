import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { agreementId: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const item = await getMod07Service().transitionBlanketAgreementStatus(
      ctx,
      Number(params.agreementId),
      body.action
    );
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
