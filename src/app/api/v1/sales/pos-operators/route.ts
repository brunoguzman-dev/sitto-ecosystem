import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    assertErpPermissions(ctx, ['POS.OPERATE', 'POS.SESSION.MANAGE']);
    const operators = await getMod05Service().listPosOperators(ctx);
    return NextResponse.json({ operators }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    assertErpPermissions(ctx, ['POS.SESSION.MANAGE', 'ADM.USERS.MANAGE']);

    const body = (await req.json()) as {
      operatorCode: string;
      displayName: string;
      operatorRole?: 'CASHIER' | 'ATC_SELLER' | 'SUPERVISOR';
      pin: string;
      userId?: number;
      isActive?: boolean;
    };
    const operator = await getMod05Service().upsertPosOperator(ctx, body);
    return NextResponse.json({ operator }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
