import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import type { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const items = await getMod05Service().listDebitMemos(ctx);
    return NextResponse.json(
      { items },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const body = (await req.json()) as Parameters<
      Mod05SalesPgService['createDebitMemo']
    >[1];
    const item = await getMod05Service().createDebitMemo(ctx, body);
    return NextResponse.json(
      { item },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
