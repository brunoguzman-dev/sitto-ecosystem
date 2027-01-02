import { NextRequest, NextResponse } from 'next/server';
import { getMod08Service, mod08ErrorResponse, resolveMod08RequestContext } from '@/modules/banking/mod08-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const runId = Number(params.runId);
    if (!Number.isInteger(runId) || runId <= 0) {
      return NextResponse.json(
        { error: 'Identificador de corrida de pagos inválido.', code: 'BNK_INVALID_RUN_ID' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const { ctx } = await resolveMod08RequestContext(req);
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: `POST:/api/v1/banking/payment-wizard/${runId}/execute`,
      payload: { runId },
      execute: async () => {
        const res = await getMod08Service().executePaymentWizard(ctx, runId);
        return { status: 200, body: res };
      },
    });
  } catch (err) {
    return mod08ErrorResponse(err);
  }
}
