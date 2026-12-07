import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const gateClaims = await gate.requireSittoGateAuth(meta.authorizationHeader);
    const body = (await req.json()) as {
      companyCode?: string;
      legalName?: string;
      requireMfaInErp?: boolean;
    };
    const sessionRes = await gate.createCompany(gateClaims, {
      companyCode: body.companyCode ?? '',
      legalName: body.legalName ?? '',
      requireMfaInErp: body.requireMfaInErp,
      clientIp: meta.clientIp,
      userAgent: meta.userAgent,
    });

    const res = NextResponse.json(sessionRes, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
    res.cookies.set('erp_refresh_token', sessionRes.erpRefreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/v1/auth/session',
    });
    return res;
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
