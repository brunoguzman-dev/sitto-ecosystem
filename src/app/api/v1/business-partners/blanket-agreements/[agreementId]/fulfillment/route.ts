import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { agreementId: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const data = await getMod07Service().getBlanketAgreementFulfillment(
      ctx,
      Number(params.agreementId)
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
