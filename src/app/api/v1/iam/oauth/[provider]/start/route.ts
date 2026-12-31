import { NextRequest, NextResponse } from 'next/server';
import { iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';
import { IamServiceError, type IamFederatedProvider } from '@/iam/types';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

function parseProvider(raw: string): IamFederatedProvider {
  const clean = raw.trim().toLowerCase();
  if (clean === 'google') return 'GOOGLE';
  if (clean === 'microsoft' || clean === 'microsoft_entra') return 'MICROSOFT_ENTRA';
  if (clean === 'atlassian') return 'ATLASSIAN';
  throw new IamServiceError(
    400,
    'IAM_UNSUPPORTED_PROVIDER',
    'Proveedor federado no soportado.'
  );
}

export async function GET(
  req: NextRequest,
  context: { params: { provider: string } }
) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const provider = parseProvider(context.params.provider);
    const sp = req.nextUrl.searchParams;
    const flow = getSittoIamRuntime().startOAuthFlow({
      provider,
      clientId: sp.get('client_id') ?? '',
      redirectUri: sp.get('redirect_uri') ?? '',
      codeChallenge: sp.get('code_challenge') ?? '',
      codeChallengeMethod: sp.get('code_challenge_method') ?? 'S256',
      state: sp.get('state') ?? undefined,
      nonce: sp.get('nonce') ?? undefined,
    });

    const res = NextResponse.json(flow, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    res.cookies.set('sitto_oauth_state', flow.state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1/iam/oauth',
    });
    return res;
  } catch (err) {
    return iamErrorResponse(err);
  }
}
