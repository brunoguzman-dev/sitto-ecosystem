import { NextRequest, NextResponse } from 'next/server';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import type { ErpAuthMethod } from '@/erp/auth-gate/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const { claims } = await gate.requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
      headerCompanyId: meta.headerCompanyId,
    });
    const policy = gate.getAuthPolicy(claims);
    return NextResponse.json({ policy }, { status: 200 });
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const { claims } = await gate.requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
      headerCompanyId: meta.headerCompanyId,
    });
    const body = (await req.json()) as Partial<{
      allowedAuthMethods: ErpAuthMethod[];
      allowedEntraTenantId: string | null;
      allowedAtlassianCloudId: string | null;
      allowedEmailDomains: string[];
      requireVerifiedEmail: boolean;
      requireMfaInErp: boolean;
      ipAllowlist: string[];
      erpAccessTokenTtlSec: number;
      erpSessionMaxHours: number;
      allowCompanyCodeLookup: boolean;
    }>;
    const policy = gate.updateAuthPolicy(claims, body);
    return NextResponse.json({ policy }, { status: 200 });
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
