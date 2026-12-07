import { NextRequest, NextResponse } from 'next/server';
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
  fallbackSuperuser = true
): ReportingAccessRights {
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

export async function resolveMod16RequestContext(req: NextRequest): Promise<{
  ctx: Mod02Context;
  rights: ReportingAccessRights;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const rights = resolveReportingRightsFromRequest(req, true);
  return { ctx, rights };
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
      { status: err.statusCode }
    );
  }
  return mod02ErrorResponse(err);
}
