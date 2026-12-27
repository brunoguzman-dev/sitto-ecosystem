import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import { Mod05ApiError } from '@/modules/sales/mod05-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const operators = await getMod05Service().listPosOperators(ctx);
    return NextResponse.json({ operators }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const perms = ctx.effectivePermissions ?? [];
    const canManageOperators =
      !ctx.effectivePermissions ||
      perms.includes('POS.SESSION.MANAGE') ||
      perms.includes('ADM.USERS.MANAGE');
    if (!canManageOperators) {
      throw new Mod05ApiError(
        403,
        'PERMISSION_DENIED',
        'Solo administradores o encargados de caja pueden crear o modificar operadores con PIN.'
      );
    }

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
