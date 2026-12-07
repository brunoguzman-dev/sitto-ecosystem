import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { refreshToken?: string };
    const rawRefreshToken =
      body.refreshToken ?? req.cookies.get('sitto_iam_rt')?.value ?? '';
    const { clientIp, userAgent } = extractRequestMeta(req);
    const refreshed = await getSittoIamRuntime().refreshAccessToken({
      rawRefreshToken,
      clientIp,
      userAgent,
    });

    const response = NextResponse.json(refreshed, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    response.cookies.set('sitto_iam_rt', refreshed.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/v1/iam/token',
    });
    return response;
  } catch (err) {
    return iamErrorResponse(err);
  }
}
