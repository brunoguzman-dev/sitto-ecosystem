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
    const rows = await getMod06PurchasingService().listCreditMemos(ctx);
    return NextResponse.json({ creditMemos: rows }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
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
      endpoint: 'POST:/api/v1/purchasing/credit-memos',
      payload: body,
      execute: async () => {
        const res = await getMod06PurchasingService().createCreditMemo(ctx, body);
        return { status: 201, body: res };
      },
    });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
