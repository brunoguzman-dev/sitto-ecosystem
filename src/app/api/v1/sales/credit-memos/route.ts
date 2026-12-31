import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const items = await getMod05Service().listCreditMemos(ctx);
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const body = await req.json();
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/sales/credit-memos',
      payload: body,
      execute: async () => {
        const item = await getMod05Service().createCreditMemo(ctx, body);
        return { status: 201, body: { item } };
      },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
