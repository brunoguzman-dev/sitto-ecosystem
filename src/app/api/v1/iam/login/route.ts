import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      identifier?: string;
      password?: string;
      captchaToken?: string;
    };
    const { clientIp, userAgent } = extractRequestMeta(req);
    const result = await getSittoIamRuntime().loginWithPassword({
      identifier: body.identifier ?? '',
      password: body.password ?? '',
      captchaToken: body.captchaToken,
      clientIp,
      userAgent,
    });

    const response = NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    if (result.authenticated && result.iamSessionToken) {
      response.cookies.set('sitto_iam_session', result.iamSessionToken, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/v1/iam',
      });
    }
    return response;
  } catch (err) {
    return iamErrorResponse(err);
  }
}
