import { NextRequest } from 'next/server';
import {
  parseWithSchema,
  posInvoiceWithPaymentBodySchema,
  validationErrorResponse,
} from '@/lib/sitto-validation';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const operatorTokenHeader = req.headers.get('x-pos-operator-token');
    const rawBody = await req.json().catch(() => null);
    const parsedBody = parseWithSchema(posInvoiceWithPaymentBodySchema, rawBody);
    if (!parsedBody.ok) {
      return validationErrorResponse(parsedBody.error);
    }
    const body = parsedBody.data;
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/sales/invoices/with-payment',
      payload: body,
      execute: async () => {
        const res = await getMod05Service().createInvoiceWithPayment(ctx, {
          ...body,
          operatorToken: body?.operatorToken ?? operatorTokenHeader,
          requireOpenPosSession: Boolean(body?.invoice?.isPosInvoicePayment),
        });
        return { status: 201, body: res };
      },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
