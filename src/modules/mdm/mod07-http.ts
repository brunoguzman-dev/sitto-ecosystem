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

export function resolveDefaultMod07Permissions(
  method: string,
  pathname = ''
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  if (
    m === 'GET' ||
    m === 'HEAD' ||
    pathname.startsWith('/api/v1/business-partners/reports/')
  ) {
    return [
      'SALES.DOCS.READ',
      'CRM.ACCESS',
      'PURCH.DOCS.WRITE',
      'FIN.LEDGER.READ',
      'POS.OPERATE',
      'INV.STOCK.READ',
      'RPT.STANDARD.READ',
    ];
  }
  if (
    pathname.startsWith('/api/v1/business-partners/reconciliations') ||
    pathname.startsWith('/api/v1/business-partners/dunning') ||
    pathname.startsWith('/api/v1/business-partners/setup') ||
    pathname.startsWith('/api/v1/business-partners/groups') ||
    pathname.startsWith('/api/v1/business-partners/payment-terms') ||
    pathname.startsWith('/api/v1/business-partners/properties') ||
    pathname.startsWith('/api/v1/business-partners/currencies')
  ) {
    return ['FIN.LEDGER.POST', 'PURCH.DOCS.WRITE', 'ADM.COMPANY.MANAGE'];
  }
  return [
    'SALES.DOCS.WRITE',
    'CRM.LEADS.WRITE',
    'PURCH.DOCS.WRITE',
    'FIN.LEDGER.POST',
    'ADM.COMPANY.MANAGE',
  ];
}

export async function resolveMod07RequestContext(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
}> {
  const { ctx } = await resolveMod02ContextFromRequest(req);
  const perms =
    options?.requiredPermissions ??
    resolveDefaultMod07Permissions(req.method, req.nextUrl.pathname);
  assertErpPermissions(ctx, perms);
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
