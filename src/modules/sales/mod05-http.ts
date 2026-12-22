import { NextRequest, NextResponse } from 'next/server';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod05SalesPgService } from './mod05-postgres.service';
import { Mod05ApiError } from './mod05-shared';

declare global {
  var __sittoMod05Service: Mod05SalesPgService | undefined;
}

export function getMod05Service(): Mod05SalesPgService {
  if (!globalThis.__sittoMod05Service) {
    globalThis.__sittoMod05Service = new Mod05SalesPgService();
  }
  return globalThis.__sittoMod05Service;
}

export async function resolveMod05RequestContext(
  req: NextRequest,
  options?: { requirePermission?: 'POS.OPERATE' | 'POS.SESSION.MANAGE' | 'SALES.DOCS.WRITE' }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  if (
    options?.requirePermission &&
    ctx.effectivePermissions &&
    !ctx.effectivePermissions.includes(options.requirePermission)
  ) {
    throw new Mod05ApiError(
      403,
      'PERMISSION_DENIED',
      `Tu rol actual no tiene el permiso '${options.requirePermission}' requerido para esta operación.`
    );
  }
  return { ctx };
}

export function mod05ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod05ApiError) {
    return NextResponse.json(
      {
        type: `https://erp.sitto.local/errors/${err.code}`,
        title: err.name,
        status: err.statusCode,
        code: err.code,
        detail: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return mod02ErrorResponse(err);
}
