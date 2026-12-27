import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const operatorTokenHeader = req.headers.get('x-pos-operator-token');
    const body = await req.json();
    const res = await getMod05Service().createInvoiceWithPayment(ctx, {
      ...body,
      operatorToken: body?.operatorToken ?? operatorTokenHeader,
      requireOpenPosSession: Boolean(body?.invoice?.isPosInvoicePayment),
    });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
