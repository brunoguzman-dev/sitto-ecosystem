import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const gateClaims = await gate.requireSittoGateAuth(meta.authorizationHeader);
    const companies = gate.listMyCompanies(gateClaims);
    return NextResponse.json(
      { companies },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
