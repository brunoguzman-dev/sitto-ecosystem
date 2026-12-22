import { NextRequest, NextResponse } from 'next/server';
import { randomBase64Url } from '@/iam/crypto';
import { isSecureRequestProtocol } from '@/iam/iam-postgres.service';
import {
  buildPkceChallengeS256,
  getGoogleOAuthCredentials,
  isGoogleOAuthConfigured,
  resolveGoogleRedirectUri,
  resolvePublicOrigin,
  sanitizeOAuthNextPath,
} from '@/lib/google-oauth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const origin = resolvePublicOrigin(req);
  const nextPath = sanitizeOAuthNextPath(req.nextUrl.searchParams.get('next'));

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(
      new URL('/acceso?oauthError=google_not_configured', origin)
    );
  }

  const { clientId } = getGoogleOAuthCredentials();
  const redirectUri = resolveGoogleRedirectUri(req);
  const state = randomBase64Url(24);
  const codeVerifier = randomBase64Url(48);
  const codeChallenge = buildPkceChallengeS256(codeVerifier);

  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', clientId);
  googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('state', state);
  googleAuthUrl.searchParams.set('code_challenge', codeChallenge);
  googleAuthUrl.searchParams.set('code_challenge_method', 'S256');
  googleAuthUrl.searchParams.set('prompt', 'select_account');

  const res = NextResponse.redirect(googleAuthUrl.toString());

  const cookieOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecureRequestProtocol(req),
    path: '/api/v1/iam/google',
    maxAge: 600,
  };

  res.cookies.set('sitto_google_oauth_state', state, cookieOpts);
  res.cookies.set('sitto_google_oauth_verifier', codeVerifier, cookieOpts);
  res.cookies.set('sitto_google_oauth_next', nextPath, cookieOpts);
  return res;
}
