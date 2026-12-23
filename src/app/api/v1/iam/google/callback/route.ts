import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  applyPersistentSessionCookies,
  dbAuthenticateWithGoogleOAuth,
  extractIamRequestMeta,
  isSecureRequestProtocol,
} from '@/iam/iam-postgres.service';
import {
  getGoogleOAuthCredentials,
  isGoogleOAuthConfigured,
  resolveGoogleRedirectUri,
  resolvePublicOrigin,
  sanitizeOAuthNextPath,
} from '@/lib/google-oauth';

export const dynamic = 'force-dynamic';

function redirectWithOAuthError(
  req: NextRequest,
  origin: string,
  code: string
): NextResponse {
  const target = new URL('/acceso', origin);
  target.searchParams.set('oauthError', code);
  const res = NextResponse.redirect(target.toString());
  const clearOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecureRequestProtocol(req),
    path: '/api/v1/iam/google',
    maxAge: 0,
  };
  res.cookies.set('sitto_google_oauth_state', '', clearOpts);
  res.cookies.set('sitto_google_oauth_verifier', '', clearOpts);
  res.cookies.set('sitto_google_oauth_next', '', clearOpts);
  return res;
}

export async function GET(req: NextRequest) {
  const origin = resolvePublicOrigin(req);
  if (!isGoogleOAuthConfigured()) {
    return redirectWithOAuthError(req, origin, 'google_not_configured');
  }

  const sp = req.nextUrl.searchParams;
  const oauthError = sp.get('error');
  if (oauthError) {
    return redirectWithOAuthError(
      req,
      origin,
      oauthError === 'access_denied' ? 'access_denied' : 'google_oauth_failed'
    );
  }

  const code = sp.get('code')?.trim() ?? '';
  const queryState = sp.get('state')?.trim() ?? '';
  const cookieState = req.cookies.get('sitto_google_oauth_state')?.value ?? '';
  const codeVerifier = req.cookies.get('sitto_google_oauth_verifier')?.value ?? '';
  const nextPath = sanitizeOAuthNextPath(
    req.cookies.get('sitto_google_oauth_next')?.value
  );

  if (!code || !queryState || !cookieState || queryState !== cookieState || !codeVerifier) {
    return redirectWithOAuthError(req, origin, 'state_mismatch');
  }

  try {
    const { clientId, clientSecret } = getGoogleOAuthCredentials();
    const redirectUri = resolveGoogleRedirectUri(req);

    const tokenBody = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
      cache: 'no-store',
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      return redirectWithOAuthError(req, origin, 'token_exchange_failed');
    }

    const userInfoRes = await fetch(
      'https://openidconnect.googleapis.com/v1/userinfo',
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        cache: 'no-store',
      }
    );

    const userInfo = (await userInfoRes.json().catch(() => ({}))) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!userInfoRes.ok || !userInfo.sub || !userInfo.email) {
      return redirectWithOAuthError(req, origin, 'userinfo_failed');
    }

    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const authResult = await dbAuthenticateWithGoogleOAuth({
      googleSub: userInfo.sub,
      email: userInfo.email,
      emailVerified: Boolean(userInfo.email_verified),
      fullName: userInfo.name ?? userInfo.email.split('@')[0] ?? 'Usuario Sitto',
      avatarUrl: userInfo.picture ?? null,
      clientIp,
      userAgent,
    });

    const sep = nextPath.includes('?') ? '&' : '?';
    const needsSegment =
      authResult.isNewAccount ||
      !authResult.account.accountSegment ||
      authResult.account.accountSegment === 'UNSPECIFIED';
    const needsPasswordSetup = !authResult.account.hasPassword;
    const destUrl = new URL(
      `${nextPath}${sep}oauth=google${needsSegment ? '&onboarding=segment' : ''}${needsPasswordSetup ? '&setupPassword=1' : ''}`,
      origin
    );

    const res = NextResponse.redirect(destUrl.toString());
    applyPersistentSessionCookies(res, req, {
      sessionToken: authResult.sessionToken,
      refreshToken: authResult.refreshToken,
    });

    const clearOpts = {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isSecureRequestProtocol(req),
      path: '/api/v1/iam/google',
      maxAge: 0,
    };
    res.cookies.set('sitto_google_oauth_state', '', clearOpts);
    res.cookies.set('sitto_google_oauth_verifier', '', clearOpts);
    res.cookies.set('sitto_google_oauth_next', '', clearOpts);

    return res;
  } catch (err) {
    if (err instanceof IamPgServiceError) {
      if (err.code === 'IAM_GOOGLE_EMAIL_UNVERIFIED') {
        return redirectWithOAuthError(req, origin, 'email_unverified');
      }
      if (err.code === 'IAM_ACCOUNT_BLOCKED') {
        return redirectWithOAuthError(req, origin, 'account_blocked');
      }
    }
    return redirectWithOAuthError(req, origin, 'google_oauth_failed');
  }
}
