import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const dpTypeRaw = req.nextUrl.searchParams.get('dpType');
    const dpType = dpTypeRaw === 'REQUEST' || dpTypeRaw === 'INVOICE' ? dpTypeRaw : null;
    const rows = await getMod06PurchasingService().listDownPayments(ctx, dpType);
    return NextResponse.json({ downPayments: rows }, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const body = await req.json();
    const res = await getMod06PurchasingService().createDownPayment(ctx, body);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
