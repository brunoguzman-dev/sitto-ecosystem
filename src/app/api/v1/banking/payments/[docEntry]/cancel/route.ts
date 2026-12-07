import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';

export async function POST(
  req: NextRequest,
  { params }: { params: { docEntry: string } }
) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const result = await getMod08Service().cancelPayment(ctx, Number(params.docEntry), body?.cancelDate);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
