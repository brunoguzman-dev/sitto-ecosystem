import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await params;
    const id = Number(batchId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { error: 'Identificador de lote contable inválido.', code: 'FIN_INVALID_BATCH_ID' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const { ctx } = await resolveMod02ContextFromRequest(req);
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: `POST:/api/v1/finance/journal-vouchers/${id}/post`,
      payload: { batchId: id },
      execute: async () => {
        const result = await getMod02FinanceService().postVoucherBatchAtomic(ctx, id);
        return { status: 200, body: result };
      },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
