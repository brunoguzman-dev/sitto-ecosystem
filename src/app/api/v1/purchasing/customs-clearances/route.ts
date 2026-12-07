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
    const clearances = await getMod06PurchasingService().listCustomsImportClearances(ctx);
    return NextResponse.json({ clearances }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const body = await req.json();
    const res = await getMod06PurchasingService().createCustomsImportClearance(ctx, body);
    return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
