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
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.SESSION.MANAGE' });
    const sessions = await getMod05Service().listPosSessions(ctx);
    return NextResponse.json(
      { sessions },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.SESSION.MANAGE' });
    const operatorTokenHeader = req.headers.get('x-pos-operator-token');
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod05SalesPgService['openPosSession']
    >[1];
    const session = await getMod05Service().openPosSession(ctx, {
      ...body,
      operatorToken: body.operatorToken ?? operatorTokenHeader,
    });
    return NextResponse.json(
      { session, operatorToken: session.operatorToken ?? null },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
