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
    const extra = req.nextUrl.searchParams.get('additionalExposureLc') ?? '0';
    const summary = await getMod07Service().getBalanceSummary(
      ctx,
      Number(params.bpId),
      extra
    );
    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
