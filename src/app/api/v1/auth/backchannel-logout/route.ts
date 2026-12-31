import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const rawBody = await req.text();
    const signatureHex = req.headers.get('x-sitto-iam-signature') ?? '';
    const result = await getErpAuthGateRuntime().handleBackchannelLogout({
      rawBody,
      signatureHex,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
