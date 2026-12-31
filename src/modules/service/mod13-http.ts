import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod13ServicePgService } from './mod13-postgres.service';
import { Mod13ApiError } from './mod13-shared';

declare global {
  var __sittoMod13Service: Mod13ServicePgService | undefined;
}

export function getMod13Service(): Mod13ServicePgService {
  if (!globalThis.__sittoMod13Service) {
    globalThis.__sittoMod13Service = new Mod13ServicePgService();
  }
  return globalThis.__sittoMod13Service;
}

export async function resolveMod13RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  assertErpPermissions(ctx, options?.requiredPermissions ?? []);
  return { ctx };
}

export function mod13ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod13ApiError) {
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
