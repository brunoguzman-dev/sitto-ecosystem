import { NextRequest } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const body = await req.json();
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/inventory/stock-transfers',
      payload: body,
      execute: async () => {
        const res = await getMod09Service().createStockTransferOrRequest(ctx, 67, body);
        return { status: 201, body: res };
      },
    });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
