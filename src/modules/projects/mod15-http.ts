import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod15ProjectsPgService } from './mod15-postgres.service';
import { Mod15ApiError } from './mod15-shared';

declare global {
  var __sittoMod15Service: Mod15ProjectsPgService | undefined;
}

export function getMod15Service(): Mod15ProjectsPgService {
  if (!globalThis.__sittoMod15Service) {
    globalThis.__sittoMod15Service = new Mod15ProjectsPgService();
  }
  return globalThis.__sittoMod15Service;
}

export function resolveDefaultMod15Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || pathname.startsWith('/api/v1/projects/reports/')) {
    return ['ERP.DASHBOARD.VIEW', 'FIN.LEDGER.READ', 'RPT.STANDARD.READ'];
  }
  return ['ADM.COMPANY.MANAGE', 'FIN.LEDGER.POST'];
}

export async function resolveMod15RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod15Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function mod15ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod15ApiError) {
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
