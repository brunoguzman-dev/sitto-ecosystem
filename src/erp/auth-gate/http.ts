import { NextRequest, NextResponse } from 'next/server';
import type { IamJwtClaims } from '@/iam/types';
import { getErpAuthGateRuntime } from './runtime';
import { ErpGateError } from './types';

export function extractGateRequestMeta(req: NextRequest) {
  const forwarded = req.headers.get('x-forwarded-for');
  const clientIp = forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1';
  const userAgent = req.headers.get('user-agent') ?? 'sitto-erp-client';
  const authorizationHeader = req.headers.get('authorization');
  const headerCompanyId = req.headers.get('x-company-id');
  const selectedBranchId = req.headers.get('x-branch-id');
  return {
    clientIp,
    userAgent,
    authorizationHeader,
    headerCompanyId,
    selectedBranchId,
  };
}

/**
 * Middleware RequireSittoGateAuth (Doc 18 §2.2):
 * Acepta únicamente JWT emitido por `https://iam.sitto.app` con `aud === "sitto-erp-gate"`.
 */
export async function RequireSittoGateAuth(
  reqOrHeader: NextRequest | string | null | undefined
): Promise<IamJwtClaims> {
  const authHeader =
    typeof reqOrHeader === 'object' && reqOrHeader !== null && 'headers' in reqOrHeader
      ? reqOrHeader.headers.get('authorization')
      : reqOrHeader;
  return getErpAuthGateRuntime().requireSittoGateAuth(authHeader);
}

/**
 * Middleware RequireErpTenantAuth (Doc 18 §2.2):
 * Acepta únicamente JWT emitido por `https://erp.sitto.app` con `aud === "sitto-erp"`,
 * valida `X-Company-Id == jwt.tid`, verifica sesión no revocada y devuelve las sentencias `SET LOCAL` RLS.
 */
export async function RequireErpTenantAuth(
  reqOrMeta:
    | NextRequest
    | {
        authorizationHeader?: string | null;
        headerCompanyId?: string | null;
        selectedBranchId?: string | null;
      }
) {
  const meta =
    'headers' in reqOrMeta ? extractGateRequestMeta(reqOrMeta) : reqOrMeta;
  return getErpAuthGateRuntime().requireErpTenantAuth({
    authorizationHeader: meta.authorizationHeader,
    headerCompanyId: meta.headerCompanyId,
    selectedBranchId: meta.selectedBranchId,
  });
}

export function erpGateErrorResponse(err: unknown) {
  if (err instanceof ErpGateError) {
    return NextResponse.json(
      {
        type: `https://erp.sitto.app/errors/auth/${err.code.toLowerCase()}`,
        status: err.statusCode,
        code: err.code,
        detail: err.message,
        ...(err.metadata?.requiredActions
          ? { requiredActions: err.metadata.requiredActions }
          : {}),
        ...(err.metadata?.stepUpAuthorizeUrl
          ? { stepUpAuthorizeUrl: err.metadata.stepUpAuthorizeUrl }
          : {}),
      },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  console.error(
    JSON.stringify({
      level: 'error',
      scope: 'erp-auth-gate',
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return NextResponse.json(
    {
      type: 'https://erp.sitto.app/errors/internal',
      status: 500,
      code: 'ERP_AUTH_INTERNAL_ERROR',
      detail:
        process.env.VITEST === 'true' && err instanceof Error
          ? err.message
          : 'Error interno del servidor.',
    },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
