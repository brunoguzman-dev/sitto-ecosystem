import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const body = (await req.json()) as { companyCode?: string };

    let actorClaims;
    try {
      const tenantAuth = await gate.requireErpTenantAuth({
        authorizationHeader: meta.authorizationHeader,
        headerCompanyId: meta.headerCompanyId,
      });
      actorClaims = tenantAuth.claims;
    } catch {
      actorClaims = await gate.requireSittoGateAuth(meta.authorizationHeader);
    }

    const switched = await gate.switchCompany(actorClaims, {
      companyCode: body.companyCode ?? '',
      clientIp: meta.clientIp,
      userAgent: meta.userAgent,
    });

    const res = NextResponse.json(switched, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    res.cookies.set('erp_refresh_token', switched.erpRefreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1/auth/session',
    });
    return res;
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
