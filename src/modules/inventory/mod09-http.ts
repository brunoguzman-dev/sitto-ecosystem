import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod09InventoryPgService } from './mod09-postgres.service';
import { Mod09ApiError } from './mod09-shared';

declare global {
  var __sittoMod09Service: Mod09InventoryPgService | undefined;
}

export function getMod09Service(): Mod09InventoryPgService {
  if (!globalThis.__sittoMod09Service) {
    globalThis.__sittoMod09Service = new Mod09InventoryPgService();
  }
  return globalThis.__sittoMod09Service;
}

export async function resolveMod09RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const isWrite =
    req.method === 'POST' ||
    req.method === 'PUT' ||
    req.method === 'PATCH' ||
    req.method === 'DELETE';
  const perms: readonly ErpPermissionCode[] =
    options?.requiredPermissions ??
    (isWrite
      ? ['INV.STOCK.WRITE', 'PURCH.DOCS.WRITE', 'POS.SESSION.MANAGE']
      : ['INV.STOCK.READ', 'SALES.DOCS.READ', 'POS.OPERATE', 'PURCH.DOCS.WRITE', 'FIN.LEDGER.READ']);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function mod09ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod09ApiError) {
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
