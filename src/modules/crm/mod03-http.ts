import { NextRequest, NextResponse } from 'next/server';
import { isDirectPgTestBypassAllowed } from '@/lib/demo-mode';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { getMod02Pool, type Mod02Context } from '@/modules/finance/mod02-db';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { Mod03CrmPgService } from './mod03-postgres.service';
import { Mod03ApiError } from './mod03-shared';

declare global {
  var __sittoMod03CrmService: Mod03CrmPgService | undefined;
}

export function getMod03CrmService(): Mod03CrmPgService {
  if (!globalThis.__sittoMod03CrmService) {
    globalThis.__sittoMod03CrmService = new Mod03CrmPgService(getMod02Pool());
  }
  return globalThis.__sittoMod03CrmService;
}

export function resolveDefaultMod03Permissions(
  method: string,
  pathname: string
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') {
    return ['CRM.ACCESS'];
  }
  if (pathname.startsWith('/api/v1/crm/reports/')) {
    return ['CRM.ACCESS', 'RPT.STANDARD.READ'];
  }
  if (
    pathname.startsWith('/api/v1/crm/setup') ||
    pathname.startsWith('/api/v1/crm/campaigns') ||
    pathname.startsWith('/api/v1/crm/target-groups')
  ) {
    return ['ADM.COMPANY.MANAGE', 'CRM.ALL_COMPANY.READ'];
  }
  if (pathname.startsWith('/api/v1/crm/leads')) {
    return ['CRM.LEADS.WRITE', 'CRM.OPPORTUNITIES.WRITE'];
  }
  return ['CRM.OPPORTUNITIES.WRITE', 'CRM.LEADS.WRITE'];
}

export async function resolveMod03RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
  viewerUserId: number;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod03Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
  let viewerUserId = ctx.userId;
  if (isDirectPgTestBypassAllowed()) {
    const viewerHdr = req.headers.get('x-viewer-user-id') ?? req.headers.get('x-user-id');
    if (viewerHdr && Number.isFinite(Number(viewerHdr))) {
      viewerUserId = Number(viewerHdr);
    }
  }
  return { ctx, viewerUserId };
}

export function parsePositiveIntParam(
  raw: string | null | undefined,
  label: string
): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Mod03ApiError(400, 'CRM_INVALID_QUERY_PARAM', `Parámetro '${label}' inválido.`);
  }
  return parsed;
}

export function parseIsoDateParam(
  raw: string | null | undefined,
  label: string
): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) {
    throw new Mod03ApiError(
      400,
      'CRM_INVALID_QUERY_PARAM',
      `Fecha '${label}' inválida (use YYYY-MM-DD).`
    );
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw new Mod03ApiError(400, 'CRM_INVALID_QUERY_PARAM', `Fecha '${label}' fuera de calendario.`);
  }
  return trimmed;
}

export function mod03ErrorResponse(err: unknown): NextResponse {
  if (err instanceof Mod03ApiError) {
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
