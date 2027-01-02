import { NextRequest, NextResponse } from 'next/server';
import {
  getSifenService,
  resolveSifenRequestContext,
  sifenErrorResponse,
} from '@/modules/sifen/sifen-http';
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
        { error: 'Identificador de lote SIFEN inválido.', code: 'SIFEN_INVALID_BATCH_ID' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const { ctx } = await resolveSifenRequestContext(req);
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: `POST:/api/v1/sifen/batches/${id}/transmit`,
      payload: { batchId: id },
      execute: async () => {
        const result = await getSifenService().transmitBatchToDnit(ctx, id);
        return { status: 200, body: result };
      },
    });
  } catch (err) {
    return sifenErrorResponse(err);
  }
}
