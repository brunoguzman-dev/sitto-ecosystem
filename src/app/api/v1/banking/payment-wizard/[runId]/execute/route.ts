import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export async function POST(
  req: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const res = await getMod08Service().executePaymentWizard(ctx, Number(params.runId));
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
