import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      sittoAccountId?: string;
      iamSessionToken?: string;
    };
    const { clientIp, userAgent } = extractRequestMeta(req);
    const iam = getSittoIamRuntime();

    let accountId = body.sittoAccountId;
    const cookieSess = req.cookies.get('sitto_iam_session')?.value;
    const authHeader = req.headers.get('authorization');

    if (!accountId && (authHeader || body.iamSessionToken || cookieSess)) {
      accountId = await iam.resolveAccountIdFromAuth({
        authorizationHeader: authHeader,
        iamSessionToken: body.iamSessionToken ?? cookieSess,
      });
    }

    const res = await iam.logoutGlobal({
      sittoAccountId: accountId,
      iamSessionToken: body.iamSessionToken ?? cookieSess,
      clientIp,
      userAgent,
    });

    const response = NextResponse.json(res, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    response.cookies.delete('sitto_iam_session');
    response.cookies.delete('sitto_iam_rt');
    return response;
  } catch (err) {
    return iamErrorResponse(err);
  }
}
