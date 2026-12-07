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
    const sp = req.nextUrl.searchParams;
    const data = await getMod07Service().getStatementOfAccount(
      ctx,
      Number(params.bpId),
      {
        openOnly: sp.get('openOnly') === 'true',
        fromDate: sp.get('fromDate') ?? undefined,
        toDate: sp.get('toDate') ?? undefined,
      }
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
