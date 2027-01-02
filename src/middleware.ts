import { NextRequest, NextResponse } from 'next/server';

const MUTABLE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SESSION_COOKIE_NAMES = [
  'sitto_session',
  'sitto_refresh',
  'sitto_erp_session',
  'sitto_iam_session',
] as const;

export const config = {
  matcher: ['/api/v1/:path*', '/connect/admin', '/connect/admin/:path*'],
};

function isLocalLoopbackHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function buildAllowedOrigins(req: NextRequest): Set<string> {
  const allowed = new Set<string>();
  allowed.add(req.nextUrl.origin);

  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envUrl) {
    try {
      allowed.add(new URL(envUrl).origin);
    } catch {
      // ignore invalid env URL
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    const portSuffix = req.nextUrl.port ? `:${req.nextUrl.port}` : '';
    const proto = req.nextUrl.protocol || 'http:';
    allowed.add(`${proto}//localhost${portSuffix}`);
    allowed.add(`${proto}//127.0.0.1${portSuffix}`);
  }

  return allowed;
}

function csrfDenied(code: string, message: string): NextResponse {
  return NextResponse.json(
    { ok: false, code, error: message },
    { status: 403, headers: { 'Cache-Control': 'no-store' } }
  );
}

function isPublicCacheableApiPath(method: string, pathname: string): boolean {
  if (pathname.startsWith('/api/v1/iam/well-known/')) return true;
  if (
    (method === 'GET' || method === 'HEAD') &&
    (pathname === '/api/v1/connect/listings' || pathname.startsWith('/api/v1/connect/listings/'))
  ) {
    return true;
  }
  return false;
}

function apiNext(req: NextRequest): NextResponse {
  const res = NextResponse.next();
  if (
    req.nextUrl.pathname.startsWith('/api/v1/') &&
    !isPublicCacheableApiPath(req.method, req.nextUrl.pathname)
  ) {
    res.headers.set('Cache-Control', 'no-store');
  }
  return res;
}

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (
    path === '/connect/admin' ||
    path.startsWith('/connect/admin/') ||
    path.startsWith('/api/v1/connect/admin')
  ) {
    if (
      process.env.VERCEL === '1' ||
      (!isLocalLoopbackHostname(req.nextUrl.hostname) && process.env.VITEST !== 'true')
    ) {
      return new NextResponse('Not Found', {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
  }

  if (!MUTABLE_METHODS.has(req.method)) {
    return apiNext(req);
  }

  if (req.headers.has('x-sitto-backchannel-signature')) {
    return apiNext(req);
  }

  const hasSessionCookie = SESSION_COOKIE_NAMES.some((name) =>
    req.cookies.has(name)
  );
  if (!hasSessionCookie) {
    return apiNext(req);
  }

  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return csrfDenied(
      'CSRF_CROSS_SITE_BLOCKED',
      'Petición bloqueada por política de mismo origen.'
    );
  }

  const allowedOrigins = buildAllowedOrigins(req);
  const originHeader = req.headers.get('origin')?.trim();
  if (originHeader) {
    if (!allowedOrigins.has(originHeader)) {
      return csrfDenied(
        'CSRF_ORIGIN_MISMATCH',
        'El origen de la petición no coincide con el dominio autorizado.'
      );
    }
    return apiNext(req);
  }

  const refererHeader = req.headers.get('referer')?.trim();
  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (!allowedOrigins.has(refOrigin)) {
        return csrfDenied(
          'CSRF_REFERER_MISMATCH',
          'La referencia de la petición no coincide con el dominio autorizado.'
        );
      }
    } catch {
      return csrfDenied(
        'CSRF_REFERER_MISMATCH',
        'Referencia de petición inválida.'
      );
    }
  }

  return apiNext(req);
}
