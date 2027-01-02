import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod06PurchasingPgService } from './mod06-postgres.service';
import { Mod06ApiError } from './mod06-shared';

declare global {
  var __sittoMod06PurchasingService: Mod06PurchasingPgService | undefined;
}

export function getMod06PurchasingService(): Mod06PurchasingPgService {
  if (!globalThis.__sittoMod06PurchasingService) {
    globalThis.__sittoMod06PurchasingService = new Mod06PurchasingPgService();
  }
  return globalThis.__sittoMod06PurchasingService;
}

export function resolveDefaultMod06Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || pathname.startsWith('/api/v1/purchasing/reports/')) {
    return ['PURCH.DOCS.WRITE', 'INV.STOCK.READ', 'FIN.LEDGER.READ', 'RPT.STANDARD.READ'];
  }
  return ['PURCH.DOCS.WRITE'];
}

export async function resolveMod06RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod06Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function mod06ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod06ApiError) {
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
