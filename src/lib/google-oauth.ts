// ============================================================================
// SITTO ID — UTILIDADES GOOGLE OAUTH2 (PKCE S256 + SANITIZACIÓN DE REDIRECT)
// ============================================================================

import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';

export function getGoogleOAuthCredentials(): {
  clientId: string;
  clientSecret: string;
} {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '',
  };
}

export function isGoogleOAuthConfigured(): boolean {
  const { clientId, clientSecret } = getGoogleOAuthCredentials();
  return clientId.length > 0 && clientSecret.length > 0;
}

export function resolvePublicOrigin(req: NextRequest): string {
  const host =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    req.headers.get('host')?.trim() ||
    req.nextUrl.host;
  const proto =
    req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    req.nextUrl.protocol.replace(/:$/, '') ||
    'http';
  if (host) {
    return `${proto}://${host}`;
  }
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fallback al origin de NextURL
    }
  }
  return req.nextUrl.origin;
}

export function resolveGoogleRedirectUri(req: NextRequest): string {
  const explicit = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${resolvePublicOrigin(req)}/api/v1/iam/google/callback`;
}

export function sanitizeOAuthNextPath(raw: string | null | undefined): string {
  const clean = (raw ?? '').trim();
  if (!clean.startsWith('/') || clean.startsWith('//')) {
    return '/overview';
  }
  if (/[\r\n]/.test(clean) || /^\/\\/.test(clean)) {
    return '/overview';
  }
  return clean;
}

export function buildPkceChallengeS256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}
