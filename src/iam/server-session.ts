import { cookies } from 'next/headers';
import { sha256Hex } from '@/iam/crypto';
import {
  SITTO_REFRESH_COOKIE_NAME,
  SITTO_SESSION_COOKIE_NAME,
  ensureIamOrgSchema,
  getIamPgPool,
} from '@/iam/iam-postgres.service';

export interface SittoServerSession {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  rolOperativo: string | null;
  orgIds: string[];
  needsClientRefresh: boolean;
}

interface SessionQueryRow {
  sitto_account_id: string;
  handle: string;
  full_name: string;
  primary_email: string;
  avatar_url: string | null;
  rol_operativo: string | null;
}

export async function getSittoServerSession(): Promise<SittoServerSession | null> {
  let cookieStore: ReturnType<typeof cookies>;
  try {
    cookieStore = cookies();
  } catch {
    return null;
  }

  const sessionToken = cookieStore.get(SITTO_SESSION_COOKIE_NAME)?.value?.trim();
  const refreshToken = cookieStore.get(SITTO_REFRESH_COOKIE_NAME)?.value?.trim();

  if (!sessionToken && !refreshToken) {
    return null;
  }

  try {
    await ensureIamOrgSchema();
    const pool = getIamPgPool();
    let row: SessionQueryRow | null = null;
    let needsClientRefresh = false;

    if (sessionToken) {
      const tokenHash = await sha256Hex(sessionToken);
      const res = await pool.query<SessionQueryRow>(
        `SELECT a.sitto_account_id::text,
                a.handle,
                a.full_name,
                a.primary_email,
                COALESCE(NULLIF(TRIM(p.avatar_url), ''), NULLIF(TRIM(a.avatar_url), '')) AS avatar_url,
                p.rol_operativo
           FROM iam_sessions s
           JOIN iam_accounts a ON a.sitto_account_id = s.sitto_account_id
           LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
          WHERE s.token_hash_sha256 = $1
            AND s.revoked_at IS NULL
            AND s.expires_at > NOW()
            AND a.status = 'ACTIVE'
          LIMIT 1`,
        [tokenHash]
      );
      row = res.rows[0] ?? null;
    }

    if (!row && refreshToken) {
      const refreshHash = await sha256Hex(refreshToken);
      const res = await pool.query<SessionQueryRow>(
        `SELECT a.sitto_account_id::text,
                a.handle,
                a.full_name,
                a.primary_email,
                COALESCE(NULLIF(TRIM(p.avatar_url), ''), NULLIF(TRIM(a.avatar_url), '')) AS avatar_url,
                p.rol_operativo
           FROM iam_sessions s
           JOIN iam_accounts a ON a.sitto_account_id = s.sitto_account_id
           LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
          WHERE s.refresh_token_hash_sha256 = $1
            AND s.revoked_at IS NULL
            AND s.refresh_expires_at IS NOT NULL
            AND s.refresh_expires_at > NOW()
            AND a.status = 'ACTIVE'
          LIMIT 1`,
        [refreshHash]
      );
      if (res.rows[0]) {
        row = res.rows[0];
        needsClientRefresh = true;
      }
    }

    if (!row) {
      return null;
    }

    const orgRes = await pool.query<{ org_id: string }>(
      `SELECT org_id::text
         FROM iam_organization_members
        WHERE sitto_account_id = $1
          AND status = 'ACTIVE'`,
      [row.sitto_account_id]
    );

    return {
      sittoAccountId: String(row.sitto_account_id),
      handle: String(row.handle),
      fullName: String(row.full_name),
      email: String(row.primary_email),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      rolOperativo: row.rol_operativo ? String(row.rol_operativo) : null,
      orgIds: orgRes.rows.map((r) => String(r.org_id)),
      needsClientRefresh,
    };
  } catch {
    return null;
  }
}
