import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import {
  getIamPgPool,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { ConnectPgError } from '@/modules/connect/connect-pg';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isConnectLocalAdminRuntimeAllowed(): boolean {
  if (process.env.VERCEL === '1') {
    return false;
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.SITTO_CONNECT_ADMIN_ENABLED !== 'true'
  ) {
    return false;
  }
  return true;
}

export function isLoopbackHostname(hostname: string): boolean {
  const clean = String(hostname ?? '')
    .trim()
    .toLowerCase();
  if (!clean) return false;
  if (LOOPBACK_HOSTS.has(clean)) return true;
  if (clean.startsWith('[::1]')) return true;
  return false;
}

function extractRequestHostname(req: NextRequest): string {
  const hostHeader = req.headers.get('host')?.trim() ?? '';
  if (hostHeader) {
    if (hostHeader.startsWith('[')) {
      const endBracket = hostHeader.indexOf(']');
      if (endBracket > 0) {
        return hostHeader.slice(0, endBracket + 1);
      }
    }
    const colonIdx = hostHeader.indexOf(':');
    return colonIdx > 0 ? hostHeader.slice(0, colonIdx) : hostHeader;
  }
  return req.nextUrl?.hostname ?? '';
}

function constantTimeKeyMatch(provided: string, expected: string): boolean {
  const digestProvided = createHash('sha256').update(provided).digest();
  const digestExpected = createHash('sha256').update(expected).digest();
  return timingSafeEqual(digestProvided, digestExpected);
}

export interface ConnectLocalAdminContext {
  actorLabel: string;
  accountId: string | null;
  authMode: 'LOCAL_KEY' | 'PLATFORM_ADMIN_SESSION';
}

export async function requireConnectLocalAdmin(
  req: NextRequest
): Promise<ConnectLocalAdminContext> {
  if (!isConnectLocalAdminRuntimeAllowed()) {
    throw new ConnectPgError(
      403,
      'CONNECT_ADMIN_LOCAL_ONLY',
      'El portal administrativo de Sitto Connect solo está habilitado en entorno local autorizado.'
    );
  }

  const allowRemoteAdmin = process.env.SITTO_CONNECT_ADMIN_ALLOW_REMOTE === 'true';
  const hostname = extractRequestHostname(req);
  if (!allowRemoteAdmin) {
    if (!hostname || !isLoopbackHostname(hostname)) {
      throw new ConnectPgError(
        403,
        'CONNECT_ADMIN_LOCAL_ONLY',
        'El portal administrativo de Sitto Connect solo acepta peticiones locales (localhost / 127.0.0.1).'
      );
    }
    const forwardedFor = req.headers.get('x-forwarded-for')?.trim() ?? '';
    if (forwardedFor) {
      const clientHop = forwardedFor.split(',')[0]?.trim() ?? '';
      if (clientHop && !isLoopbackHostname(clientHop)) {
        throw new ConnectPgError(
          403,
          'CONNECT_ADMIN_LOCAL_ONLY',
          'El portal administrativo local rechazó una petición reenviada desde IP no local.'
        );
      }
    }
  }

  const expectedAdminKey = process.env.SITTO_CONNECT_ADMIN_KEY?.trim() ?? '';
  const providedAdminKey =
    req.headers.get('x-sitto-connect-admin-key')?.trim() ?? '';

  if (
    expectedAdminKey.length >= 16 &&
    providedAdminKey.length > 0 &&
    constantTimeKeyMatch(providedAdminKey, expectedAdminKey)
  ) {
    return {
      actorLabel: 'local-admin-key',
      accountId: null,
      authMode: 'LOCAL_KEY',
    };
  }

  const session = await resolveDbSessionFromRequest(req);
  const accRes = await getIamPgPool().query<{
    platform_role: string | null;
    handle: string;
    status: string;
  }>(
    `SELECT platform_role, handle, status
       FROM iam_accounts
      WHERE sitto_account_id = $1
      LIMIT 1`,
    [session.account.sittoAccountId]
  );

  const row = accRes.rows[0];
  const roleUpper = (row?.platform_role ?? '').toUpperCase();
  const operatorAllowlist = new Set(
    (process.env.SITTO_PLATFORM_OPERATORS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const isAuthorized =
    row?.status === 'ACTIVE' &&
    (roleUpper === 'PLATFORM_ADMIN' ||
      roleUpper === 'PLATFORM_OPERATOR' ||
      operatorAllowlist.has(session.account.sittoAccountId));

  if (!isAuthorized) {
    throw new ConnectPgError(
      403,
      'CONNECT_ADMIN_FORBIDDEN',
      'Solo administradores autorizados de Sitto pueden gestionar el catálogo de Sitto Connect.'
    );
  }

  return {
    actorLabel: `@${row.handle || session.account.handle}`,
    accountId: session.account.sittoAccountId,
    authMode: 'PLATFORM_ADMIN_SESSION',
  };
}
