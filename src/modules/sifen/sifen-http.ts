import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import type { Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { SifenPgService } from './sifen-postgres.service';
import { SifenApiError } from './sifen-shared';

declare global {
  var __sittoSifenService: SifenPgService | undefined;
}

export function getSifenService(): SifenPgService {
  if (!globalThis.__sittoSifenService) {
    globalThis.__sittoSifenService = new SifenPgService();
  }
  return globalThis.__sittoSifenService;
}

export function resolveDefaultSifenPermissions(
  method: string,
  pathname: string
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (pathname.startsWith('/api/v1/sifen/config')) {
    if (m === 'GET' || m === 'HEAD') {
      return ['ADM.TIMBRADOS.MANAGE', 'ADM.COMPANY.MANAGE', 'FIN.TAX_CLOSE.READ'];
    }
    return ['ADM.TIMBRADOS.MANAGE', 'ADM.COMPANY.MANAGE', 'ADM.SECURITY.MANAGE'];
  }
  if (/^\/api\/v1\/sifen\/(batches|events)\/[^/]+\/transmit$/.test(pathname)) {
    return ['ADM.TIMBRADOS.MANAGE', 'ADM.COMPANY.MANAGE'];
  }
  if (/^\/api\/v1\/sifen\/batches\/[^/]+\/poll$/.test(pathname)) {
    return ['ADM.TIMBRADOS.MANAGE', 'ADM.COMPANY.MANAGE', 'FIN.TAX_CLOSE.READ'];
  }
  if (
    m === 'GET' ||
    m === 'HEAD' ||
    pathname === '/api/v1/sifen/validate' ||
    pathname === '/api/v1/sifen/readiness' ||
    pathname === '/api/v1/sifen/query-de' ||
    pathname === '/api/v1/sifen/query-ruc'
  ) {
    return [
      'ADM.TIMBRADOS.MANAGE',
      'FIN.TAX_CLOSE.READ',
      'FIN.LEDGER.READ',
      'SALES.DOCS.READ',
    ];
  }
  return ['ADM.TIMBRADOS.MANAGE', 'SALES.DOCS.WRITE'];
}

export async function resolveSifenRequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultSifenPermissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function sifenErrorResponse(err: unknown): NextResponse {
  if (err instanceof SifenApiError) {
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
