import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const autofacturas = await getMod06PurchasingService().listAutofacturas(ctx);
    return NextResponse.json({ autofacturas }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const body = await req.json();
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/purchasing/autofacturas',
      payload: body,
      execute: async () => {
        const res = await getMod06PurchasingService().createAutofactura(ctx, body);
        return { status: 201, body: res };
      },
    });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
