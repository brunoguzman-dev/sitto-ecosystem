import { NextRequest, NextResponse } from 'next/server';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';
import { IamServiceError, type IamFederatedProvider } from '@/iam/types';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';

export const dynamic = 'force-dynamic';

function parseProvider(raw: string): IamFederatedProvider {
  const clean = raw.trim().toLowerCase();
  if (clean === 'google') return 'GOOGLE';
  if (clean === 'microsoft' || clean === 'microsoft_entra') return 'MICROSOFT_ENTRA';
  if (clean === 'atlassian') return 'ATLASSIAN';
  throw new IamServiceError(400, 'IAM_UNSUPPORTED_PROVIDER', 'Proveedor federado no soportado.');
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
    const { clientIp, userAgent } = extractRequestMeta(req);

    const expectedState = req.cookies.get('sitto_oauth_state')?.value;
    const queryState = sp.get('state');
    if (expectedState && queryState && expectedState !== queryState) {
      throw new IamServiceError(400, 'IAM_OAUTH_STATE_MISMATCH', 'El parámetro state no coincide.');
    }

    const result = await getSittoIamRuntime().completeFederatedCallback({
      provider,
      providerSubjectId: sp.get('provider_sub') ?? '',
      providerEmail: sp.get('email') ?? '',
      emailVerified: sp.get('email_verified') === 'true',
      fullName: sp.get('name') ?? '',
      providerTenantId: sp.get('idp_tid') ?? null,
      clientId: sp.get('client_id') ?? '',
      redirectUri: sp.get('redirect_uri') ?? '',
      codeChallenge: sp.get('code_challenge') ?? '',
      codeChallengeMethod: sp.get('code_challenge_method') ?? 'S256',
      nonce: sp.get('nonce'),
      mfaVerified: sp.get('mfa_verified') === 'true',
      clientIp,
      userAgent,
    });

    const response = NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
    response.cookies.set('sitto_iam_session', result.iamSessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1/iam',
    });
    return response;
  } catch (err) {
    return iamErrorResponse(err);
  }
}
