import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const body = (await req.json().catch(() => ({}))) as { erpRefreshToken?: string };
    const rawRefresh =
      body.erpRefreshToken ?? req.cookies.get('erp_refresh_token')?.value ?? '';
    const refreshed = await getErpAuthGateRuntime().refreshErpSession(rawRefresh);
    const res = NextResponse.json(refreshed, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    res.cookies.set('erp_refresh_token', refreshed.erpRefreshToken, {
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
