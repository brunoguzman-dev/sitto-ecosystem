import { NextRequest, NextResponse } from 'next/server';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod07BpPgService } from './mod07-postgres.service';
import { Mod07ApiError } from './mod07-shared';

declare global {
  var __sittoMod07Service: Mod07BpPgService | undefined;
}

export function getMod07Service(): Mod07BpPgService {
  if (!globalThis.__sittoMod07Service) {
    globalThis.__sittoMod07Service = new Mod07BpPgService();
  }
  return globalThis.__sittoMod07Service;
}

export async function resolveMod07RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  assertErpPermissions(ctx, options?.requiredPermissions ?? []);
  return { ctx };
}

export function mod07ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod07ApiError) {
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
