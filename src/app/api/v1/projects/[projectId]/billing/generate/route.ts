import { NextRequest, NextResponse } from 'next/server';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    const body = await req.json();
    if (body?.action === 'cancel' && body?.invoiceId) {
      const res = await getMod15Service().cancelProjectBillingInvoice(
        ctx,
        Number(params.projectId),
        Number(body.invoiceId)
      );
      return NextResponse.json(res, { status: 200 });
    }
    const billing = await getMod15Service().executeProjectBilling(
      ctx,
      Number(params.projectId),
      body
    );
    return NextResponse.json(billing, { status: 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}
