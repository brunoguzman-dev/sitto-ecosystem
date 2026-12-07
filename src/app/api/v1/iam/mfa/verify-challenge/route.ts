import { NextRequest, NextResponse } from 'next/server';
import { iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      mfaChallengeToken?: string;
      code?: string;
    };
    const result = await getSittoIamRuntime().verifyMfaChallenge({
      mfaChallengeToken: body.mfaChallengeToken ?? '',
      code: body.code ?? '',
    });

    const response = NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    response.cookies.set('sitto_iam_session', result.iamSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/v1/iam',
    });
    return response;
  } catch (err) {
    return iamErrorResponse(err);
  }
}
