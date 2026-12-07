import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { reportType: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const data = await getMod07Service().runBpReport(
      ctx,
      params.reportType as
        | 'aging'
        | 'dunning-history'
        | 'credit-exposure'
        | 'blanket-fulfillment'
        | 'inactive',
      {
        bpType: sp.get('bpType') ?? 'CUSTOMER',
        agingDate: sp.get('agingDate') ?? undefined,
        dateBasis: sp.get('dateBasis') ?? 'DUE_DATE',
      }
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { reportType: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const data = await getMod07Service().runBpReport(
      ctx,
      params.reportType as
        | 'aging'
        | 'dunning-history'
        | 'credit-exposure'
        | 'blanket-fulfillment'
        | 'inactive',
      body
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
