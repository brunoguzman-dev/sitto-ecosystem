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
    const amount = req.nextUrl.searchParams.get('amount') ?? '0';
    const evaluation = await getMod07Service().evaluatePartnerCreditExposure(
      ctx,
      Number(params.bpId),
      amount
    );
    return NextResponse.json(evaluation, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
