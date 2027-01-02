import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod11ProductionPgService } from './mod11-postgres.service';
import { Mod11ApiError } from './mod11-shared';

declare global {
  var __sittoMod11ProductionService: Mod11ProductionPgService | undefined;
}

export function getMod11ProductionService(): Mod11ProductionPgService {
  if (!globalThis.__sittoMod11ProductionService) {
    globalThis.__sittoMod11ProductionService = new Mod11ProductionPgService();
  }
  return globalThis.__sittoMod11ProductionService;
}

export function resolveDefaultMod11Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || pathname.startsWith('/api/v1/production/reports/')) {
    return ['INV.STOCK.READ', 'ERP.DASHBOARD.VIEW', 'ADM.COMPANY.MANAGE', 'RPT.STANDARD.READ'];
  }
  return ['INV.STOCK.WRITE', 'ADM.COMPANY.MANAGE'];
}

export async function resolveMod11RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod11Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function mod11ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod11ApiError) {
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
