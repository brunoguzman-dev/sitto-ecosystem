import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { docEntry: string } }
) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const doc = await getMod08Service().getPayment(ctx, Number(params.docEntry));
    return NextResponse.json(doc, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
