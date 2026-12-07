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
    const rfqGroupNum = req.nextUrl.searchParams.get('rfqGroupNum');
    const rows = await getMod06PurchasingService().listQuotations(ctx, rfqGroupNum);
    return NextResponse.json({ quotations: rows }, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const body = await req.json();
    const res = await getMod06PurchasingService().createQuotation(ctx, body);
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
