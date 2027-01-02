import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const overview = await getMod08Service().getOverview(ctx);
    return NextResponse.json({ deposits: overview.deposits }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod08RequestContext(req);
    const body = await req.json();
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/banking/deposits',
      payload: body,
      execute: async () => {
        const created = await getMod08Service().createDeposit(ctx, body);
        return { status: 201, body: created };
      },
    });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
