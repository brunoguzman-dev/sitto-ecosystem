import { NextRequest, NextResponse } from 'next/server';
import { isDirectPgTestBypassAllowed } from '@/lib/demo-mode';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { getMod02Pool, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod16ReportingPgService } from './reporting-postgres.service';
import {
  ReportingApiError,
  type ReportingAccessRights,
} from './reporting-shared';

declare global {
  var __sittoMod16ReportingService: Mod16ReportingPgService | undefined;
}

export function getMod16ReportingService(): Mod16ReportingPgService {
  if (!globalThis.__sittoMod16ReportingService) {
    globalThis.__sittoMod16ReportingService = new Mod16ReportingPgService(getMod02Pool());
  }
  return globalThis.__sittoMod16ReportingService;
}

export function resolveReportingRightsFromRequest(
  req: NextRequest,
  fallbackSuperuser = false
): ReportingAccessRights {
  if (!isDirectPgTestBypassAllowed() || process.env.VITEST !== 'true') {
    return {
      queryGroupMask: 0,
      isSuperuser: false,
      hasConfidentialAccess: false,
      hasHrSalaryAccess: false,
      allowedObjTypes: null,
      ownerEmployeeId: null,
      branchId: null,
    };
  }

  const h = req.headers;
  const parseBool = (val: string | null, def: boolean): boolean => {
    if (val === null || val === '') return def;
    return val !== '0' && val.toLowerCase() !== 'false';
  };
  const parseOptionalInt = (val: string | null): number | null => {
    if (val === null || val.trim() === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  };
  const parseObjTypes = (val: string | null): number[] | null => {
    if (val === null || val.trim() === '') return null;
    const nums = val
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
      .map((n) => Math.trunc(n));
    return nums;
  };

  const isSuperuser = parseBool(h.get('x-sitto-rpt-superuser'), fallbackSuperuser);
  const queryGroupMaskRaw = h.get('x-sitto-rpt-group-mask');
  const queryGroupMask =
    queryGroupMaskRaw && Number.isFinite(Number(queryGroupMaskRaw))
      ? Math.trunc(Number(queryGroupMaskRaw))
      : 0xfffff;

  return {
    queryGroupMask,
    isSuperuser,
    hasConfidentialAccess: parseBool(h.get('x-sitto-rpt-confidential'), isSuperuser),
    hasHrSalaryAccess: parseBool(h.get('x-sitto-rpt-hr-salary'), isSuperuser),
    allowedObjTypes: parseObjTypes(h.get('x-sitto-rpt-allowed-obj-types')),
    ownerEmployeeId: parseOptionalInt(h.get('x-sitto-rpt-owner-employee-id')),
    branchId: parseOptionalInt(h.get('x-sitto-rpt-branch-id')),
  };
}

export function resolveDefaultMod16Permissions(
  method: string,
  pathname: string
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (/^\/api\/v1\/reporting\/documents\/[^/]+\/[^/]+\/render$/.test(pathname)) {
    return ['RPT.STANDARD.READ', 'FIN.LEDGER.READ', 'SALES.DOCS.READ', 'POS.OPERATE'];
  }
  if (
    m === 'GET' ||
    m === 'HEAD' ||
    pathname.startsWith('/api/v1/reporting/ai/ask') ||
    pathname.startsWith('/api/v1/reporting/ai/anomaly-scan') ||
    pathname.startsWith('/api/v1/reporting/search') ||
    pathname.startsWith('/api/v1/reporting/queries/ad-hoc/execute') ||
    /^\/api\/v1\/reporting\/queries\/[^/]+\/(execute|export)$/.test(pathname) ||
    /^\/api\/v1\/reporting\/dashboards\/[^/]+\/render$/.test(pathname) ||
    /^\/api\/v1\/reporting\/semantic-models\/[^/]+\/pivot$/.test(pathname)
  ) {
    return ['RPT.STANDARD.READ', 'FIN.LEDGER.READ'];
  }
  return ['ADM.COMPANY.MANAGE'];
}

export async function resolveMod16RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
  rights: ReportingAccessRights;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  assertErpPermissions(
    ctx,
    options?.requiredPermissions ??
      resolveDefaultMod16Permissions(req.method, req.nextUrl.pathname)
  );
  if (isDirectPgTestBypassAllowed() && process.env.VITEST === 'true') {
    return { ctx, rights: resolveReportingRightsFromRequest(req, true) };
  }

  // En runtime real, resolver privilegios desde RBAC (effectivePermissions o adm_users) sin confiar en x-sitto-rpt-*.
  if (ctx.effectivePermissions) {
    const isOwnerOrGm =
      ctx.roleCode === 'OWNER_ADMIN' || ctx.roleCode === 'GENERAL_MANAGER';
    return {
      ctx,
      rights: {
        queryGroupMask: isOwnerOrGm ? 0xfffff : ctx.effectivePermissions.includes('RPT.STANDARD.READ') ? 0x00ff : 0,
        isSuperuser: ctx.roleCode === 'OWNER_ADMIN',
        hasConfidentialAccess: ctx.effectivePermissions.includes('RPT.CONFIDENTIAL.READ'),
        hasHrSalaryAccess: ctx.effectivePermissions.includes('RPT.HR_SALARY.READ'),
        allowedObjTypes: null,
        ownerEmployeeId: null,
        branchId: ctx.branchId ?? null,
      },
    };
  }

  let isDbSuperuser = false;
  let dbBranchId: number | null = ctx.branchId ?? null;
  try {
    const pool = getMod02Pool();
    const res = await pool.query(
      `SELECT is_superuser, default_branch_id
         FROM adm_users
        WHERE company_id = $1 AND user_id = $2
        LIMIT 1`,
      [ctx.companyId, ctx.userId]
    );
    if (res.rows.length > 0) {
      isDbSuperuser = Boolean(res.rows[0].is_superuser);
      if (dbBranchId === null && res.rows[0].default_branch_id != null) {
        const parsedBranch = Number(res.rows[0].default_branch_id);
        dbBranchId = Number.isInteger(parsedBranch) && parsedBranch > 0 ? parsedBranch : null;
      }
    }
  } catch {
    // Fallback estricto de privilegio mínimo si la consulta falla.
  }

  return {
    ctx,
    rights: {
      queryGroupMask: isDbSuperuser ? 0xfffff : 0,
      isSuperuser: isDbSuperuser,
      hasConfidentialAccess: isDbSuperuser,
      hasHrSalaryAccess: isDbSuperuser,
      allowedObjTypes: null,
      ownerEmployeeId: null,
      branchId: dbBranchId,
    },
  };
}

export function reportingErrorResponse(err: unknown): NextResponse {
  if (err instanceof ReportingApiError) {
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
