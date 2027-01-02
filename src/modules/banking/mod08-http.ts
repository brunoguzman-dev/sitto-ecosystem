import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod08BankingPgService } from './mod08-postgres.service';
import { Mod08ApiError } from './mod08-shared';

declare global {
  var __sittoMod08Service: Mod08BankingPgService | undefined;
}

export function getMod08Service(): Mod08BankingPgService {
  if (!globalThis.__sittoMod08Service) {
    globalThis.__sittoMod08Service = new Mod08BankingPgService();
  }
  return globalThis.__sittoMod08Service;
}

export function resolveDefaultMod08Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') {
    return ['FIN.LEDGER.READ', 'FIN.TAX_CLOSE.READ'];
  }
  if (
    pathname.startsWith('/api/v1/banking/external-reconciliations') ||
    pathname.startsWith('/api/v1/banking/statements') ||
    pathname.startsWith('/api/v1/banking/bank-statements') ||
    pathname.startsWith('/api/v1/banking/bsp-rules')
  ) {
    return ['FIN.LEDGER.POST', 'BNK.RECON.WRITE'];
  }
  return ['FIN.LEDGER.POST'];
}

export async function resolveMod08RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod08Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  return { ctx };
}

export function mod08ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod08ApiError) {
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
