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

export async function resolveMod06RequestContext(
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
  const perms =
    options?.requiredPermissions ?? (isWrite ? (['PURCH.DOCS.WRITE'] as const) : []);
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
