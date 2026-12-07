import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { docEntry: string; action: string } }
) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const docEntry = Number(params.docEntry);
    const svc = getMod05Service();
    if (params.action === 'atp-check') {
      const atp = await svc.checkOrderAtp(ctx, docEntry);
      return NextResponse.json(atp, { status: 200 });
    }
    if (params.action === 'procurement-wizard') {
      const body = await req.json().catch(() => ({}));
      const res = await svc.runProcurementWizard(ctx, docEntry, body.vendorCode);
      return NextResponse.json(res, { status: 201 });
    }
    const act = params.action === 'cancel' ? 'cancel' : 'close';
    const item = await svc.closeOrCancelOrder(ctx, docEntry, act);
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
