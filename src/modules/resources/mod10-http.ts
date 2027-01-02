import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod10ResourcesPgService } from './mod10-postgres.service';
import { Mod10ApiError } from './mod10-shared';

declare global {
  var __sittoMod10ResourcesService: Mod10ResourcesPgService | undefined;
}

export function getMod10ResourcesService(): Mod10ResourcesPgService {
  if (!globalThis.__sittoMod10ResourcesService) {
    globalThis.__sittoMod10ResourcesService = new Mod10ResourcesPgService();
  }
  return globalThis.__sittoMod10ResourcesService;
}

export function resolveDefaultMod10Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (
    m === 'GET' ||
    m === 'HEAD' ||
    pathname.startsWith('/api/v1/resources/reports/') ||
    pathname === '/api/v1/resources/capacities/simulate-allocation'
  ) {
    return ['INV.STOCK.READ', 'ERP.DASHBOARD.VIEW', 'ADM.COMPANY.MANAGE', 'RPT.STANDARD.READ'];
  }
  return ['INV.STOCK.WRITE', 'ADM.COMPANY.MANAGE'];
}

export async function resolveMod10RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod10Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function mod10ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod10ApiError) {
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
