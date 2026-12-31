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
    const { claims } = await gate.requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
    });
    const result = gate.logoutErpSession(claims.sid);
    const res = NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    res.cookies.delete('erp_refresh_token');
    return res;
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
