import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { batchId: string } }
) {
  try {
    const batchId = Number(params.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return NextResponse.json(
        { error: 'Identificador de lote de nómina inválido.', code: 'HR_INVALID_BATCH_ID' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const { ctx } = await resolveMod14RequestContext(req);
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: `POST:/api/v1/hr/payroll-batches/${batchId}/post`,
      payload: { batchId },
      execute: async () => {
        const res = await getMod14Service().postPayrollBatch(ctx, batchId);
        return { status: 200, body: res };
      },
    });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
