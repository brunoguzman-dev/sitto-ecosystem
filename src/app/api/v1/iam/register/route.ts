import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const body = (await req.json()) as {
      fullName?: string;
      handle?: string;
      email?: string;
      password?: string;
    };
    const { clientIp, userAgent } = extractRequestMeta(req);
    const created = await getSittoIamRuntime().registerLocalAccount({
      fullName: body.fullName ?? '',
      handle: body.handle ?? '',
      email: body.email ?? '',
      password: body.password ?? '',
      clientIp,
      userAgent,
    });
    return NextResponse.json(created, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return iamErrorResponse(err);
  }
}
