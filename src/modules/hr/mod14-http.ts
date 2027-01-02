import { NextRequest, NextResponse } from 'next/server';
import { isDirectPgTestBypassAllowed } from '@/lib/demo-mode';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod14HrPgService, type HrRequestActorOptions } from './mod14-postgres.service';
import { Mod14ApiError } from './mod14-shared';

declare global {
  var __sittoMod14Service: Mod14HrPgService | undefined;
}

export function getMod14Service(): Mod14HrPgService {
  if (!globalThis.__sittoMod14Service) {
    globalThis.__sittoMod14Service = new Mod14HrPgService();
  }
  return globalThis.__sittoMod14Service;
}

export function resolveSimulatedHrPermissions(req: NextRequest): string[] | undefined {
  if (!isDirectPgTestBypassAllowed() || process.env.VITEST !== 'true') {
    return undefined;
  }
  const simHeader =
    req.headers.get('x-hr-simulate-perms') ??
    req.nextUrl.searchParams.get('simulatePerms');
  if (!simHeader) return undefined;
  const parsed = simHeader
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length ? parsed : undefined;
}

export function resolveDefaultMod14Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || pathname.startsWith('/api/v1/hr/reports/')) {
    return ['RPT.HR_SALARY.READ', 'ADM.USERS.MANAGE', 'ADM.COMPANY.MANAGE'];
  }
  return ['ADM.USERS.MANAGE', 'ADM.COMPANY.MANAGE'];
}

export async function resolveMod14RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
  actorOpts: HrRequestActorOptions;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  assertErpPermissions(
    ctx,
    options?.requiredPermissions ??
      resolveDefaultMod14Permissions(req.method, req.nextUrl.pathname)
  );
  const simulatePermissions = resolveSimulatedHrPermissions(req);
  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  return {
    ctx,
    actorOpts: {
      ...(simulatePermissions?.length ? { simulatePermissions } : {}),
      clientIp,
    },
  };
}

export function mod14ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod14ApiError) {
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
