import { NextRequest, NextResponse } from 'next/server';
import { iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const body = (await req.json()) as {
      iamSessionToken?: string;
      clientId?: string;
      redirectUri?: string;
      codeChallenge?: string;
      codeChallengeMethod?: string;
      nonce?: string;
      mfaStepUpCode?: string;
    };
    const cookieToken = req.cookies.get('sitto_iam_session')?.value ?? '';
    const result = await getSittoIamRuntime().authorizeSilent({
      iamSessionToken: body.iamSessionToken ?? cookieToken,
      clientId: body.clientId ?? '',
      redirectUri: body.redirectUri ?? '',
      codeChallenge: body.codeChallenge ?? '',
      codeChallengeMethod: body.codeChallengeMethod,
      nonce: body.nonce ?? null,
      mfaStepUpCode: body.mfaStepUpCode,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return iamErrorResponse(err);
  }
}
