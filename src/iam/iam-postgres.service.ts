// ============================================================================
// SITTO ID — SERVICIO INDUSTRIAL POSTGRESQL DE IDENTIDAD, ENTIDADES Y ROLES
// Multi-base estricto:
//   - sitto_iam_db: iam_accounts, iam_account_profiles, iam_sessions,
//                   iam_organizations, iam_organization_members,
//                   iam_organization_invites, iam_security_audit_log,
//                   iam_org_audit_log (CERO tablas adm_*, fin_* o ws_*)
//   - sitto_erp_db: adm_companies, adm_users, adm_company_auth_policies (RLS)
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { Pool, type PoolClient } from 'pg';
import {
  bytesToHex,
  executeDummyPasswordWork,
  generateUuidV7,
  hashIamPassword,
  randomBase64Url,
  randomBytes,
  sha256Hex,
  verifyIamPassword,
} from '@/iam/crypto';
import {
  buildHandleCandidateFromGoogle,
  normalizeIamHandle,
  validateIamHandle,
} from '@/iam/handle';
import {
  ACCOUNT_STATUS_META,
  normalizeAccountStatus,
} from '@/iam/sitto-id-domain';
import type { IamPasswordDigest } from '@/iam/types';
import {
  normalizeAccountSegment,
  sanitizeAccountProfiling,
  SITTO_BETA_MAX_WORKSPACES_PER_USER,
  type SittoAccountProfiling,
  type SittoAccountSegment,
} from '@/iam/sitto-id-domain';
import { buildPgPoolConfig } from '@/lib/pg-ssl';
import { optimizeAvatarDataUrlServer } from '@/lib/server-media-optimizer';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';
import { createWorkspaceNotifications } from '@/modules/workspaces/workspaces-notifications-pg.service';

export type CompanyRoleDto = 'ADMIN_CORP' | 'LIDER_EQUIPO' | 'COLABORADOR' | 'GUEST';
export type ZonaDto = 'OFICINA_PROPIA' | 'COWORKING' | 'HOME';

export interface IamAccountDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  rolOperativo: CompanyRoleDto;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
  mfaEnabled?: boolean;
  lastLoginAt?: string | null;
  accountSegment?: SittoAccountSegment;
  accountProfiling?: SittoAccountProfiling;
}

export interface IamCompanySummaryDto {
  orgId: string;
  companyId?: number;
  companyCode: string;
  legalName: string;
  taxId?: string | null;
  sectorPy?: string;
  organizationSize?: string;
  timezoneIana?: string;
  logoUrl?: string | null;
  brandColor?: string | null;
  memberCount?: number;
  roleInCompany: CompanyRoleDto;
  teamName?: string;
  memberStatus?: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
}

export interface IamTeammateDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  avatarUrl?: string | null;
  rolOperativo: CompanyRoleDto;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
}

export interface IamOrgMemberDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
  displayTitle?: string | null;
  bio?: string | null;
  avatarAccent?: string | null;
  skills?: string[];
  companyRole: CompanyRoleDto;
  jobTitle: string;
  department: string;
  teamName: string;
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
  joinedAt: string;
  lastLoginAt: string | null;
}

export interface IamOrgInviteDto {
  inviteId: string;
  tokenHint: string;
  presetRole: CompanyRoleDto;
  teamName: string;
  targetEmail: string | null;
  targetHandle: string | null;
  maxUses: number;
  currentUses: number;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface IamAuditEntryDto {
  eventId: string;
  action: string;
  actorHandle?: string | null;
  targetHandle?: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export class IamPgServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly retryAfterSec?: number;

  constructor(statusCode: number, code: string, message: string, retryAfterSec?: number) {
    super(message);
    this.name = 'IamPgServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export const SITTO_SESSION_COOKIE_NAME = 'sitto_id_session';
export const SITTO_REFRESH_COOKIE_NAME = 'sitto_id_refresh';
export const SESSION_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;
export const REFRESH_COOKIE_MAX_AGE_SEC = 365 * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_COOKIE_MAX_AGE_SEC * 1000;
const REFRESH_TTL_MS = REFRESH_COOKIE_MAX_AGE_SEC * 1000;
const SESSION_SLIDING_RENEWAL_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;

export function isSecureRequestProtocol(req: NextRequest): boolean {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return forwardedProto === 'https' || req.nextUrl.protocol === 'https:';
}

export function applyPersistentSessionCookies(
  res: NextResponse,
  req: NextRequest,
  tokens: { sessionToken: string; refreshToken?: string | null }
): void {
  const secure = isSecureRequestProtocol(req);
  res.cookies.set(SITTO_SESSION_COOKIE_NAME, tokens.sessionToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE_SEC,
  });
  if (tokens.refreshToken) {
    res.cookies.set(SITTO_REFRESH_COOKIE_NAME, tokens.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: REFRESH_COOKIE_MAX_AGE_SEC,
    });
  }
  res.headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.headers.set('Pragma', 'no-cache');
  res.headers.set('Vary', 'Cookie');
}

export function clearAllSittoSessionCookies(
  res: NextResponse,
  req: NextRequest,
  options?: { clearSiteData?: boolean }
): void {
  const secure = isSecureRequestProtocol(req);
  const expiredOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: 0,
  };
  res.cookies.set(SITTO_SESSION_COOKIE_NAME, '', expiredOpts);
  res.cookies.set(SITTO_REFRESH_COOKIE_NAME, '', expiredOpts);
  res.cookies.set('sitto_iam_session', '', expiredOpts);
  res.cookies.set('sitto_iam_rt', '', expiredOpts);
  res.headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.headers.set('Pragma', 'no-cache');
  res.headers.set('Expires', '0');
  res.headers.set('Vary', 'Cookie');
  if (options?.clearSiteData) {
    res.headers.set('Clear-Site-Data', '"cache", "storage"');
  }
}
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATIONS_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000];
const WEAK_PASSWORDS = new Set([
  '1234567890',
  '123456789012',
  'password123',
  'password1234',
  'contraseña',
  'contrasena1',
  'qwerty12345',
  'admin123456',
  'sitto123456',
  'paraguay123',
]);

let sharedIamPool: Pool | null = null;
let sharedErpGatePool: Pool | null = null;
let schemaEnsurePromise: Promise<void> | null = null;

// Sliding-window in-process IP rate limiter (por acción e IP)
const ipRateBuckets = new Map<string, number[]>();

export function resetIamPgRateLimiterForTest(): void {
  ipRateBuckets.clear();
}

export function isErpDbSyncAvailable(): boolean {
  if ((process.env.NEXT_PUBLIC_SITTO_ERP_ENABLED ?? '').trim().toLowerCase() === 'false') {
    return false;
  }
  if (
    process.env.NODE_ENV === 'production' &&
    !process.env.ERP_GATE_DATABASE_URL?.trim()
  ) {
    return false;
  }
  return true;
}

export function getIamPgPool(): Pool {
  if (!sharedIamPool) {
    const url =
      process.env.IAM_DATABASE_URL?.trim() ||
      process.env.DATABASE_URL?.trim() ||
      'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';
    sharedIamPool = new Pool({
      ...buildPgPoolConfig(url),
      max: Number(process.env.PG_POOL_MAX ?? 5),
      idleTimeoutMillis: 15_000,
    });
  }
  return sharedIamPool;
}

export function getErpGatePgPool(): Pool {
  if (!sharedErpGatePool) {
    const url =
      process.env.ERP_GATE_DATABASE_URL?.trim() ||
      'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db';
    sharedErpGatePool = new Pool({
      ...buildPgPoolConfig(url),
      max: Number(process.env.PG_POOL_MAX ?? 5),
      idleTimeoutMillis: 15_000,
    });
  }
  return sharedErpGatePool;
}

export function extractIamRequestMeta(req: NextRequest): {
  clientIp: string | null;
  userAgent: string;
} {
  const fwd = req.headers.get('x-forwarded-for');
  const rawIp = fwd ? fwd.split(',')[0].trim() : req.headers.get('x-real-ip')?.trim() ?? '127.0.0.1';
  const cleanIp = sanitizeIpForPgInet(rawIp);
  const userAgent = (req.headers.get('user-agent') ?? 'sitto-client').slice(0, 290);
  return { clientIp: cleanIp, userAgent };
}

function sanitizeIpForPgInet(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^::ffff:/i, '');
  const ipv4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const ipv6 = /^[0-9a-fA-F:]{2,39}$/;
  if (ipv4.test(trimmed) || (trimmed.includes(':') && ipv6.test(trimmed))) {
    return trimmed;
  }
  return null;
}

export function enforceIpSlidingWindow(bucketKey: string, maxRequests = 40, windowMs = 60_000): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const entries = (ipRateBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  if (entries.length >= maxRequests) {
    const oldest = entries[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    ipRateBuckets.set(bucketKey, entries);
    throw new IamPgServiceError(
      429,
      'IAM_RATE_LIMIT',
      `Demasiadas solicitudes de seguridad desde esta IP. Esperá ${retryAfterSec}s e intentá de nuevo.`,
      retryAfterSec
    );
  }
  entries.push(now);
  ipRateBuckets.set(bucketKey, entries);
}

export function normalizeCompanyRole(raw?: string | null): CompanyRoleDto {
  if (
    raw === 'ADMIN_CORP' ||
    raw === 'COLABORADOR' ||
    raw === 'LIDER_EQUIPO' ||
    raw === 'GUEST'
  ) {
    return raw;
  }
  return 'COLABORADOR';
}

function normalizeZona(raw?: string | null): ZonaDto {
  if (raw === 'COWORKING' || raw === 'HOME' || raw === 'OFICINA_PROPIA') {
    return raw;
  }
  return 'OFICINA_PROPIA';
}

function slugifyOrgCode(raw: string): string {
  const base = raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  return base || `ORG-${Date.now().toString(36).toUpperCase()}`;
}

export function validateStrongPassword(password: string, handle: string, email: string): void {
  if (!password || password.length < 10) {
    throw new IamPgServiceError(
      422,
      'IAM_PASSWORD_TOO_SHORT',
      'La contraseña debe tener al menos 10 caracteres.'
    );
  }
  if (password.length > 128) {
    throw new IamPgServiceError(
      422,
      'IAM_PASSWORD_TOO_LONG',
      'La contraseña excede el máximo permitido (128 caracteres).'
    );
  }
  const lower = password.toLowerCase();
  if (WEAK_PASSWORDS.has(lower)) {
    throw new IamPgServiceError(
      422,
      'IAM_PASSWORD_WEAK',
      'La contraseña elegida es demasiado común o predecible.'
    );
  }
  const cleanHandle = normalizeIamHandle(handle);
  if (cleanHandle.length >= 4 && lower.includes(cleanHandle)) {
    throw new IamPgServiceError(
      422,
      'IAM_PASSWORD_CONTAINS_IDENTITY',
      'Por seguridad, la contraseña no puede incluir tu @usuario.'
    );
  }
  const emailLocal = (email.split('@')[0] ?? '').toLowerCase().trim();
  if (emailLocal.length >= 4 && lower.includes(emailLocal)) {
    throw new IamPgServiceError(
      422,
      'IAM_PASSWORD_CONTAINS_EMAIL',
      'Por seguridad, la contraseña no puede incluir parte de tu correo.'
    );
  }
}

export function serializePasswordDigest(d: IamPasswordDigest): string {
  return JSON.stringify(d);
}

export function parseStoredPasswordDigest(raw: string | null): IamPasswordDigest | null {
  if (!raw) return null;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as IamPasswordDigest;
      if (parsed && typeof parsed.saltHex === 'string' && typeof parsed.hashHex === 'string') {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  const parts = raw.split('$');
  if (parts.length === 6 && parts[1] === 'argon2id') {
    const saltHex = parts[4];
    const hashHex = parts[5];
    if (saltHex && hashHex) {
      return {
        algorithm: 'ARGON2ID',
        memoryKiB: 65536,
        iterations: 3,
        parallelism: 4,
        saltHex,
        hashHex,
        kdfEngine: 'PBKDF2-SHA256-120K',
      };
    }
  }
  return null;
}

export async function ensureIamOrgSchema(): Promise<void> {
  if (!schemaEnsurePromise) {
    schemaEnsurePromise = (async () => {
      const pool = getIamPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS iam_account_profiles (
          sitto_account_id UUID PRIMARY KEY REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          rol_operativo    VARCHAR(30) NOT NULL DEFAULT 'LIDER_EQUIPO',
          especialidad     VARCHAR(120) NOT NULL DEFAULT 'Integrante operativo',
          area             VARCHAR(120) NOT NULL DEFAULT 'Operaciones',
          equipo_nombre    VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
          zona_preferida   VARCHAR(40) NOT NULL DEFAULT 'OFICINA_PROPIA',
          horario_habitual VARCHAR(60) NOT NULL DEFAULT '08:00 a 17:00',
          avatar_url       TEXT,
          bio              TEXT NOT NULL DEFAULT '',
          skills_json      JSONB NOT NULL DEFAULT '[]',
          phone_private    VARCHAR(40),
          privacy_settings_json JSONB NOT NULL DEFAULT '{"showEmailInProjects":true,"showZoneInProjects":true,"showScheduleInProjects":true,"showBioInDirectory":true}',
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
        ALTER TABLE iam_accounts ALTER COLUMN avatar_url TYPE TEXT;
        ALTER TABLE iam_account_profiles ALTER COLUMN avatar_url TYPE TEXT;
        ALTER TABLE iam_organizations ADD COLUMN IF NOT EXISTS brand_color VARCHAR(16) NOT NULL DEFAULT '#6E8B14';
        ALTER TABLE iam_organizations ALTER COLUMN logo_url TYPE TEXT;
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS skills_json JSONB NOT NULL DEFAULT '[]';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS phone_private VARCHAR(40);
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS privacy_settings_json JSONB NOT NULL DEFAULT '{"showEmailInProjects":true,"showZoneInProjects":true,"showScheduleInProjects":true,"showBioInDirectory":true}';

        CREATE TABLE IF NOT EXISTS iam_sessions (
          session_id                UUID PRIMARY KEY,
          sitto_account_id          UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          token_hash_sha256         CHAR(64) NOT NULL UNIQUE,
          refresh_token_hash_sha256 CHAR(64),
          ip_address                INET,
          user_agent                VARCHAR(300),
          expires_at                TIMESTAMPTZ NOT NULL,
          refresh_expires_at        TIMESTAMPTZ,
          last_seen_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          revoked_at                TIMESTAMPTZ,
          created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE iam_sessions ADD COLUMN IF NOT EXISTS refresh_token_hash_sha256 CHAR(64);
        ALTER TABLE iam_sessions ADD COLUMN IF NOT EXISTS refresh_expires_at TIMESTAMPTZ;
        ALTER TABLE iam_sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_sessions_refresh_hash
          ON iam_sessions (refresh_token_hash_sha256)
          WHERE refresh_token_hash_sha256 IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_iam_sessions_account ON iam_sessions (sitto_account_id) WHERE revoked_at IS NULL;

        CREATE TABLE IF NOT EXISTS iam_organizations (
          org_id         UUID PRIMARY KEY,
          org_slug       VARCHAR(64) NOT NULL UNIQUE,
          legal_name     VARCHAR(180) NOT NULL,
          tax_id         VARCHAR(40),
          sector_py      VARCHAR(40) NOT NULL DEFAULT 'SERVICIOS',
          erp_company_id BIGINT,
          status         VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
          created_by     UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
          created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_org_slug_ci ON iam_organizations (LOWER(org_slug));

        CREATE TABLE IF NOT EXISTS iam_organization_members (
          org_id           UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
          sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          company_role     VARCHAR(25) NOT NULL DEFAULT 'COLABORADOR'
                           CHECK (company_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR')),
          job_title        VARCHAR(120) NOT NULL DEFAULT 'Integrante',
          department       VARCHAR(120) NOT NULL DEFAULT 'Operaciones',
          team_name        VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
          status           VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                           CHECK (status IN ('ACTIVE', 'INVITED', 'SUSPENDED')),
          invited_by       UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
          joined_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (org_id, sitto_account_id)
        );
        CREATE INDEX IF NOT EXISTS idx_iam_org_members_account ON iam_organization_members (sitto_account_id);

        CREATE TABLE IF NOT EXISTS iam_organization_invites (
          invite_id         UUID PRIMARY KEY,
          org_id            UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
          token_hash_sha256 CHAR(64) NOT NULL UNIQUE,
          token_hint        VARCHAR(20) NOT NULL,
          target_email      VARCHAR(180),
          target_handle     VARCHAR(32),
          preset_role       VARCHAR(25) NOT NULL DEFAULT 'COLABORADOR'
                            CHECK (preset_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR')),
          team_name         VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
          max_uses          INT NOT NULL DEFAULT 5 CHECK (max_uses >= 1),
          current_uses      INT NOT NULL DEFAULT 0 CHECK (current_uses >= 0),
          status            VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                            CHECK (status IN ('PENDING', 'REDEEMED', 'REVOKED', 'EXPIRED')),
          expires_at        TIMESTAMPTZ NOT NULL,
          created_by        UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
          created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS iam_org_audit_log (
          audit_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          org_id            UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
          actor_account_id  UUID,
          target_account_id UUID,
          action            VARCHAR(50) NOT NULL,
          details_json      JSONB NOT NULL DEFAULT '{}',
          ip_address        INET,
          created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS platform_role VARCHAR(25) NOT NULL DEFAULT 'USER';
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS status_reason TEXT NOT NULL DEFAULT '';
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ;
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(25) NOT NULL DEFAULT 'UNVERIFIED';
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS kyc_level VARCHAR(25) NOT NULL DEFAULT 'BASIC';
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS account_tier VARCHAR(25) NOT NULL DEFAULT 'PERSONAL';
        ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS handle_changed_at TIMESTAMPTZ;

        CREATE TABLE IF NOT EXISTS iam_beta_reports (
          report_id           UUID PRIMARY KEY,
          report_type         VARCHAR(24) NOT NULL
                              CHECK (report_type IN ('BUG', 'SUGGESTION', 'USER_REPORT')),
          reporter_account_id UUID,
          reporter_handle     VARCHAR(60),
          target_handle       VARCHAR(60),
          page_url            VARCHAR(280) NOT NULL DEFAULT '',
          subject             VARCHAR(160) NOT NULL,
          details             TEXT NOT NULL,
          status              VARCHAR(20) NOT NULL DEFAULT 'OPEN',
          client_ip           VARCHAR(64),
          created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_iam_beta_reports_type_created
          ON iam_beta_reports (report_type, created_at DESC);

        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS display_title VARCHAR(120) NOT NULL DEFAULT '';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS avatar_accent VARCHAR(20) NOT NULL DEFAULT '#6E8B14';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS cover_style VARCHAR(30) NOT NULL DEFAULT 'OBSIDIAN_GRID';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS ui_preferences_json JSONB NOT NULL DEFAULT '{"theme":"DARK","density":"COMFORTABLE","textScale":"NORMAL"}'::jsonb;
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS notification_preferences_json JSONB NOT NULL DEFAULT '{"securityEmails":true,"productUpdates":false,"orgInvites":true,"taskDigest":true}'::jsonb;
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS account_segment VARCHAR(20) NOT NULL DEFAULT 'UNSPECIFIED';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS profiling_json JSONB NOT NULL DEFAULT '{}'::jsonb;

        CREATE TABLE IF NOT EXISTS iam_account_billing (
          sitto_account_id UUID PRIMARY KEY REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          taxpayer_type    VARCHAR(25) NOT NULL DEFAULT 'NO_CONTRIBUYENTE',
          legal_name       VARCHAR(180) NOT NULL DEFAULT '',
          ruc              VARCHAR(32),
          ruc_dv           VARCHAR(4),
          fiscal_address   VARCHAR(240) NOT NULL DEFAULT '',
          city             VARCHAR(100) NOT NULL DEFAULT 'Asunción',
          department       VARCHAR(100) NOT NULL DEFAULT 'Capital',
          country_code     CHAR(2) NOT NULL DEFAULT 'PY',
          billing_email    VARCHAR(180),
          billing_phone    VARCHAR(40),
          invoice_notes    TEXT NOT NULL DEFAULT '',
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS iam_account_kyc (
          kyc_id           UUID PRIMARY KEY,
          sitto_account_id UUID NOT NULL UNIQUE REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          document_type    VARCHAR(25) NOT NULL,
          document_number_enc TEXT NOT NULL,
          document_last4   VARCHAR(8) NOT NULL,
          issuing_country  CHAR(2) NOT NULL DEFAULT 'PY',
          full_legal_name  VARCHAR(180) NOT NULL,
          birth_or_incorporation_date DATE,
          requested_level  VARCHAR(25) NOT NULL DEFAULT 'VERIFIED_IDENTITY',
          status           VARCHAR(25) NOT NULL DEFAULT 'PENDING_REVIEW',
          rejection_reason TEXT,
          reviewed_by      UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
          submitted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          reviewed_at      TIMESTAMPTZ,
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS iam_mfa_challenges (
          challenge_id     UUID PRIMARY KEY,
          token_hash_sha256 CHAR(64) NOT NULL UNIQUE,
          sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          ip_address       INET,
          user_agent       VARCHAR(300),
          attempts         SMALLINT NOT NULL DEFAULT 0,
          expires_at       TIMESTAMPTZ NOT NULL,
          consumed_at      TIMESTAMPTZ,
          created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS iam_account_consents (
          sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          consent_key      VARCHAR(60) NOT NULL,
          granted          BOOLEAN NOT NULL,
          policy_version   VARCHAR(20) NOT NULL DEFAULT '2026.1',
          source           VARCHAR(30) NOT NULL DEFAULT 'SITTO_ID_CENTER',
          ip_address       INET,
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (sitto_account_id, consent_key)
        );

        CREATE TABLE IF NOT EXISTS iam_third_party_grants (
          grant_id         UUID PRIMARY KEY,
          sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          partner_key      VARCHAR(80) NOT NULL,
          partner_name     VARCHAR(140) NOT NULL,
          partner_category VARCHAR(40) NOT NULL DEFAULT 'INTEGRATION',
          scopes_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
          shared_fields_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          status           VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
          granted_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_accessed_at TIMESTAMPTZ,
          expires_at       TIMESTAMPTZ,
          revoked_at       TIMESTAMPTZ,
          revoked_reason   VARCHAR(160)
        );

        CREATE TABLE IF NOT EXISTS iam_account_status_history (
          history_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          prev_status      VARCHAR(25),
          next_status      VARCHAR(25) NOT NULL,
          reason           TEXT NOT NULL DEFAULT '',
          actor_account_id UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
          ip_address       INET,
          created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS iam_account_subscriptions (
          account_sub_id   UUID PRIMARY KEY,
          sitto_account_id UUID NOT NULL UNIQUE REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          plan_code        VARCHAR(25) NOT NULL DEFAULT 'FREE',
          status           VARCHAR(25) NOT NULL DEFAULT 'ACTIVE',
          erp_access_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          workspaces_access_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          valid_from       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          valid_until      TIMESTAMPTZ,
          activation_channel VARCHAR(30) NOT NULL DEFAULT 'SELF_FREE',
          notes            TEXT NOT NULL DEFAULT '',
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS iam_federated_identities (
          fed_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          sitto_account_id       UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          provider               VARCHAR(25) NOT NULL
                                 CHECK (provider IN ('GOOGLE', 'MICROSOFT_ENTRA', 'ATLASSIAN')),
          provider_tenant_id     VARCHAR(120),
          provider_subject_id    VARCHAR(255) NOT NULL,
          provider_email         VARCHAR(180) NOT NULL,
          email_verified_at_link BOOLEAN NOT NULL DEFAULT TRUE,
          linked_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_used_at           TIMESTAMPTZ,
          UNIQUE (provider, provider_subject_id)
        );
        CREATE INDEX IF NOT EXISTS idx_iam_fed_account ON iam_federated_identities (sitto_account_id);

        ALTER TABLE iam_account_subscriptions ALTER COLUMN erp_access_enabled SET DEFAULT FALSE;
      `);
    })().catch((err) => {
      schemaEnsurePromise = null;
      throw err;
    });
  }
  await schemaEnsurePromise;
}

export async function writeSecurityAuditLog(params: {
  sittoAccountId?: string | null;
  eventType: string;
  clientIp: string | null;
  userAgent: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const pool = getIamPgPool();
    await pool.query(
      `INSERT INTO iam_security_audit_log (
         sitto_account_id, client_id, event_type, provider, ip_address, user_agent, metadata_json
       ) VALUES ($1, 'sitto-id', $2, 'PASSWORD', $3::inet, $4, $5::jsonb)`,
      [
        params.sittoAccountId ?? null,
        params.eventType,
        params.clientIp,
        params.userAgent,
        JSON.stringify(params.metadata ?? {}),
      ]
    );

    if (params.sittoAccountId) {
      await pool.query(
        `DELETE FROM iam_security_audit_log
         WHERE sitto_account_id = $1
           AND event_id NOT IN (
             SELECT event_id
             FROM iam_security_audit_log
             WHERE sitto_account_id = $1
             ORDER BY created_at DESC
             LIMIT 10
           )`,
        [params.sittoAccountId]
      );
    }
  } catch {
    // No interrumpir flujo si falla la bitácora secundaria, aunque se intenta siempre
  }
}

export async function issueDbSession(
  sittoAccountId: string,
  clientIp: string | null,
  userAgent: string
): Promise<{
  sessionId: string;
  sessionToken: string;
  refreshToken: string;
  expiresAt: string;
  refreshExpiresAt: string;
}> {
  const sessionId = generateUuidV7();
  const sessionToken = randomBase64Url(48);
  const refreshToken = randomBase64Url(64);
  const [tokenHash, refreshHash] = await Promise.all([
    sha256Hex(sessionToken),
    sha256Hex(refreshToken),
  ]);
  const nowMs = Date.now();
  const expiresAtDate = new Date(nowMs + SESSION_TTL_MS);
  const refreshExpiresAtDate = new Date(nowMs + REFRESH_TTL_MS);

  await getIamPgPool().query(
    `INSERT INTO iam_sessions (
       session_id, sitto_account_id, token_hash_sha256, refresh_token_hash_sha256,
       ip_address, user_agent, expires_at, refresh_expires_at, last_seen_at
     ) VALUES ($1, $2, $3, $4, $5::inet, $6, $7, $8, NOW())`,
    [
      sessionId,
      sittoAccountId,
      tokenHash,
      refreshHash,
      clientIp,
      userAgent,
      expiresAtDate.toISOString(),
      refreshExpiresAtDate.toISOString(),
    ]
  );

  return {
    sessionId,
    sessionToken,
    refreshToken,
    expiresAt: expiresAtDate.toISOString(),
    refreshExpiresAt: refreshExpiresAtDate.toISOString(),
  };
}

/**
 * Sincroniza de forma idempotente empresas de `sitto_erp_db` (adm_companies / adm_users)
 * hacia las relaciones `iam_organizations` e `iam_organization_members` en `sitto_iam_db`,
 * devolviendo compañías y compañeros estrictamente aislados.
 */
export async function syncAndLoadAccountOrgs(sittoAccountId: string, fallbackProfile: IamAccountDto): Promise<{
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
}> {
  const iamPool = getIamPgPool();

  // 1. Leer adm_companies y membresías del usuario desde sitto_erp_db si está habilitado
  if (isErpDbSyncAvailable()) {
    const erpPool = getErpGatePgPool();
    let erpClient: PoolClient | null = null;
    try {
      erpClient = await erpPool.connect();
      await erpClient.query('BEGIN');
      const allCompRes = await erpClient.query<{
        company_id: number;
        company_code: string;
        legal_name: string;
        tax_id: string | null;
        status: string;
      }>(
        `SELECT company_id, company_code, legal_name, tax_id, status
         FROM adm_companies
         WHERE status = 'ACTIVE'
         ORDER BY company_id ASC`
      );

      for (const comp of allCompRes.rows) {
        await erpClient.query(`SELECT set_config('app.current_company_id', $1, true)`, [
          String(comp.company_id),
        ]);
        const memRes = await erpClient.query<{
          sitto_account_id: string;
          is_superuser: boolean;
          is_active: boolean;
        }>(
          `SELECT sitto_account_id, is_superuser, is_active
           FROM adm_users
           WHERE company_id = $1 AND sitto_account_id IS NOT NULL`,
          [comp.company_id]
        );

        const belongs = memRes.rows.some((m) => String(m.sitto_account_id) === sittoAccountId);
        if (!belongs) continue;

        // Garantizar existencia de iam_organizations y membresía para esta compañía
        const orgId = generateUuidV7();
        const orgUpsert = await iamPool.query<{ org_id: string }>(
          `INSERT INTO iam_organizations (org_id, org_slug, legal_name, tax_id, erp_company_id, status)
           VALUES ($1, $2, $3, $4, $5, 'ACTIVE')
           ON CONFLICT (org_slug) DO UPDATE
           SET legal_name = EXCLUDED.legal_name,
               tax_id = COALESCE(EXCLUDED.tax_id, iam_organizations.tax_id),
               erp_company_id = EXCLUDED.erp_company_id,
               updated_at = NOW()
           RETURNING org_id`,
          [orgId, comp.company_code, comp.legal_name, comp.tax_id, comp.company_id]
        );
        const resolvedOrgId = String(orgUpsert.rows[0].org_id);

        const memberUuids = memRes.rows.map((m) => String(m.sitto_account_id));
        const profMapRes = await iamPool.query<{
          sitto_account_id: string;
          rol_operativo: string | null;
          area: string | null;
          equipo_nombre: string | null;
          especialidad: string | null;
        }>(
          `SELECT a.sitto_account_id, p.rol_operativo, p.area, p.equipo_nombre, p.especialidad
           FROM iam_accounts a
           LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
           WHERE a.sitto_account_id = ANY($1::uuid[]) AND a.status = 'ACTIVE'`,
          [memberUuids]
        );
        const profMap = new Map(profMapRes.rows.map((r) => [String(r.sitto_account_id), r]));

        for (const m of memRes.rows) {
          const uid = String(m.sitto_account_id);
          if (!profMap.has(uid)) continue;
          const prof = profMap.get(uid);
          const inferredRole: CompanyRoleDto = m.is_superuser
            ? 'ADMIN_CORP'
            : normalizeCompanyRole(prof?.rol_operativo);
          await iamPool.query(
            `INSERT INTO iam_organization_members (
               org_id, sitto_account_id, company_role, job_title, department, team_name, status
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (org_id, sitto_account_id) DO NOTHING`,
            [
              resolvedOrgId,
              uid,
              inferredRole,
              prof?.especialidad ?? 'Integrante operativo',
              prof?.area ?? 'Operaciones',
              prof?.equipo_nombre ?? 'Equipo Principal',
              m.is_active ? 'ACTIVE' : 'SUSPENDED',
            ]
          );
        }
      }
      await erpClient.query('COMMIT');
    } catch {
      if (erpClient) {
        await erpClient.query('ROLLBACK').catch(() => {});
      }
    } finally {
      erpClient?.release();
    }
  }

  // 2. Leer compañías y compañeros reales desde iam_organizations + iam_organization_members
  const orgRes = await iamPool.query<{
    org_id: string;
    erp_company_id: number | null;
    org_slug: string;
    legal_name: string;
    tax_id: string | null;
    sector_py: string;
    organization_size: string | null;
    timezone_iana: string | null;
    logo_url: string | null;
    brand_color: string | null;
    member_count: number;
    company_role: string;
    team_name: string;
    member_status: string;
  }>(
    `SELECT o.org_id, o.erp_company_id, o.org_slug, o.legal_name, o.tax_id, o.sector_py,
            o.organization_size, o.timezone_iana, o.logo_url, o.brand_color,
            COALESCE((
              SELECT COUNT(*)::int FROM iam_organization_members mc
              WHERE mc.org_id = o.org_id AND mc.status = 'ACTIVE'
            ), 1) AS member_count,
            m.company_role, m.team_name, m.status AS member_status
     FROM iam_organization_members m
     JOIN iam_organizations o ON o.org_id = m.org_id
     WHERE m.sitto_account_id = $1
       AND m.status = 'ACTIVE'
       AND o.status = 'ACTIVE'
     ORDER BY o.created_at ASC, o.org_slug ASC`,
    [sittoAccountId]
  );

  const companies: IamCompanySummaryDto[] = orgRes.rows.map((r) => ({
    orgId: String(r.org_id),
    companyId: r.erp_company_id != null ? Number(r.erp_company_id) : undefined,
    companyCode: String(r.org_slug),
    legalName: String(r.legal_name),
    taxId: r.tax_id,
    sectorPy: r.sector_py,
    organizationSize: r.organization_size ?? '1-10',
    timezoneIana: r.timezone_iana ?? 'America/Asuncion',
    logoUrl: r.logo_url ?? null,
    brandColor: sanitizeBrandColor(r.brand_color),
    memberCount: Number(r.member_count ?? 1),
    roleInCompany: normalizeCompanyRole(r.company_role),
    teamName: r.team_name,
    memberStatus: 'ACTIVE',
  }));

  const orgIds = companies.map((c) => c.orgId);
  const teammates: IamTeammateDto[] = [];

  if (orgIds.length > 0) {
    const tmRes = await iamPool.query<{
      sitto_account_id: string;
      handle: string;
      full_name: string;
      avatar_url: string | null;
      company_role: string;
      job_title: string;
      department: string;
      team_name: string;
      zona_preferida: string | null;
      horario_habitual: string | null;
    }>(
      `SELECT DISTINCT ON (a.sitto_account_id)
              a.sitto_account_id, a.handle, a.full_name,
              COALESCE(p.avatar_url, a.avatar_url) AS avatar_url,
              m.company_role, m.job_title, m.department, m.team_name,
              p.zona_preferida, p.horario_habitual
       FROM iam_organization_members m
       JOIN iam_accounts a ON a.sitto_account_id = m.sitto_account_id
       LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
       WHERE m.org_id = ANY($1::uuid[])
         AND m.sitto_account_id <> $2
         AND m.status = 'ACTIVE'
         AND a.status = 'ACTIVE'
       ORDER BY a.sitto_account_id, a.full_name ASC`,
      [orgIds, sittoAccountId]
    );

    for (const r of tmRes.rows) {
      teammates.push({
        sittoAccountId: String(r.sitto_account_id),
        handle: String(r.handle),
        fullName: String(r.full_name),
        avatarUrl: r.avatar_url ?? null,
        rolOperativo: normalizeCompanyRole(r.company_role),
        especialidad: r.job_title || 'Integrante operativo',
        area: r.department || 'Operaciones',
        equipoNombre: r.team_name || fallbackProfile.equipoNombre,
        zonaPreferida: normalizeZona(r.zona_preferida),
        horarioHabitual: r.horario_habitual || '08:00 a 17:00',
      });
    }
  }

  return { companies, teammates };
}

export async function loadAccountProfile(sittoAccountId: string, fallbackRol?: string): Promise<{
  avatarUrl: string | null;
  rolOperativo: CompanyRoleDto;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
  accountSegment: SittoAccountSegment;
  accountProfiling: SittoAccountProfiling;
}> {
  const iamPool = getIamPgPool();
  const profRes = await iamPool.query<{
    avatar_url: string | null;
    rol_operativo: string | null;
    especialidad: string | null;
    area: string | null;
    equipo_nombre: string | null;
    zona_preferida: string | null;
    horario_habitual: string | null;
    account_segment: string | null;
    profiling_json: unknown;
  }>(
    `SELECT COALESCE(p.avatar_url, a.avatar_url) AS avatar_url,
            p.rol_operativo, p.especialidad, p.area, p.equipo_nombre, p.zona_preferida, p.horario_habitual,
            p.account_segment, p.profiling_json
     FROM iam_accounts a
     LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
     WHERE a.sitto_account_id = $1
     LIMIT 1`,
    [sittoAccountId]
  );

  const row = profRes.rows[0];
  return {
    avatarUrl: row?.avatar_url ?? null,
    rolOperativo: normalizeCompanyRole(row?.rol_operativo ?? fallbackRol),
    especialidad: row?.especialidad ?? 'Integrante operativo',
    area: row?.area ?? 'Operaciones',
    equipoNombre: row?.equipo_nombre ?? 'Equipo Principal',
    zonaPreferida: normalizeZona(row?.zona_preferida),
    horarioHabitual: row?.horario_habitual ?? '08:00 a 17:00',
    accountSegment: normalizeAccountSegment(row?.account_segment),
    accountProfiling: sanitizeAccountProfiling(row?.profiling_json),
  };
}

export type DbLoginResult =
  | {
      mfaRequired: true;
      challengeToken: string;
      challengeExpiresAt: string;
      accountHint: {
        sittoAccountId: string;
        handle: string;
        fullName: string;
      };
    }
  | {
      mfaRequired?: false;
      account: IamAccountDto;
      companies: IamCompanySummaryDto[];
      teammates: IamTeammateDto[];
      sessionToken: string;
      refreshToken: string;
      sessionExpiresAt: string;
    };

export async function dbLoginWithCredentials(params: {
  identifier: string;
  password: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<DbLoginResult> {
  await ensureIamOrgSchema();
  const ipKey = params.clientIp ?? 'local';
  enforceIpSlidingWindow(`login:${ipKey}`, 40, 60_000);

  const cleanIdent = params.identifier.trim().toLowerCase().replace(/^@+/, '');
  if (!cleanIdent || !params.password) {
    throw new IamPgServiceError(
      400,
      'IAM_MISSING_CREDENTIALS',
      'Ingresá tu @usuario o correo y contraseña.'
    );
  }

  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    password_hash: string | null;
    status: string;
    mfa_enabled: boolean;
    failed_login_count: number;
    locked_until: Date | null;
    last_login_at: Date | null;
  }>(
    `SELECT sitto_account_id, handle, full_name, primary_email, password_hash,
            status, mfa_enabled, failed_login_count, locked_until, last_login_at
     FROM iam_accounts
     WHERE LOWER(handle) = $1 OR LOWER(primary_email) = $1
     LIMIT 1`,
    [cleanIdent]
  );

  if (accRes.rows.length === 0) {
    await executeDummyPasswordWork(params.password);
    await writeSecurityAuditLog({
      eventType: 'LOGIN_FAILED',
      clientIp: params.clientIp,
      userAgent: params.userAgent,
      metadata: { reason: 'UNKNOWN_IDENTIFIER' },
    });
    throw new IamPgServiceError(
      401,
      'IAM_INVALID_CREDENTIALS',
      'Credenciales inválidas. Verificá tu usuario/correo y contraseña.'
    );
  }

  const acc = accRes.rows[0];
  const accountId = String(acc.sitto_account_id);

  const normalizedStatus = normalizeAccountStatus(acc.status);
  if (normalizedStatus !== 'ACTIVE') {
    await executeDummyPasswordWork(params.password);
    const statusMeta = ACCOUNT_STATUS_META[normalizedStatus];
    throw new IamPgServiceError(
      statusMeta.httpStatus,
      statusMeta.errorCode,
      acc.status === 'LOCKED' && acc.locked_until && new Date(acc.locked_until).getTime() > Date.now()
        ? `Cuenta bloqueada temporalmente por seguridad. Intentá en ${Math.max(
            1,
            Math.ceil((new Date(acc.locked_until).getTime() - Date.now()) / 60_000)
          )} min.`
        : statusMeta.loginMessage
    );
  }

  const nowMs = Date.now();
  if (acc.locked_until && new Date(acc.locked_until).getTime() > nowMs) {
    const minsLeft = Math.max(
      1,
      Math.ceil((new Date(acc.locked_until).getTime() - nowMs) / 60_000)
    );
    await executeDummyPasswordWork(params.password);
    throw new IamPgServiceError(
      423,
      'IAM_ACCOUNT_LOCKED',
      `Cuenta bloqueada temporalmente por seguridad. Intentá en ${minsLeft} min.`
    );
  }

  const digest = parseStoredPasswordDigest(acc.password_hash);
  const passwordValid = digest ? await verifyIamPassword(params.password, digest) : false;

  if (!passwordValid) {
    const nextFailures = Number(acc.failed_login_count ?? 0) + 1;
    let lockedUntilIso: string | null = null;
    if (nextFailures >= MAX_FAILED_ATTEMPTS) {
      const strikeTier = nextFailures >= 11 ? 2 : nextFailures >= 8 ? 1 : 0;
      const lockMs = LOCKOUT_DURATIONS_MS[strikeTier];
      lockedUntilIso = new Date(nowMs + lockMs).toISOString();
    }

    await iamPool.query(
      `UPDATE iam_accounts
       SET failed_login_count = $2,
           locked_until = COALESCE($3::timestamptz, locked_until),
           updated_at = NOW()
       WHERE sitto_account_id = $1`,
      [accountId, nextFailures, lockedUntilIso]
    );

    await writeSecurityAuditLog({
      sittoAccountId: accountId,
      eventType: lockedUntilIso ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
      clientIp: params.clientIp,
      userAgent: params.userAgent,
      metadata: { failedLoginCount: nextFailures, lockedUntil: lockedUntilIso },
    });

    if (lockedUntilIso) {
      throw new IamPgServiceError(
        423,
        'IAM_ACCOUNT_LOCKED',
        'Cuenta bloqueada temporalmente tras 5 intentos fallidos. Intentá en 5 minutos.'
      );
    }

    throw new IamPgServiceError(
      401,
      'IAM_INVALID_CREDENTIALS',
      'Credenciales inválidas. Verificá tu usuario/correo y contraseña.'
    );
  }

  if (Boolean(acc.mfa_enabled)) {
    const challengeId = generateUuidV7();
    const challengeToken = randomBase64Url(32);
    const challengeHash = await sha256Hex(challengeToken);
    const challengeExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

    await iamPool.query(
      `INSERT INTO iam_mfa_challenges (
         challenge_id, token_hash_sha256, sitto_account_id, ip_address, user_agent, expires_at
       ) VALUES ($1, $2, $3, $4::inet, $5, $6)`,
      [
        challengeId,
        challengeHash,
        accountId,
        params.clientIp,
        params.userAgent,
        challengeExpiresAt,
      ]
    );

    return {
      mfaRequired: true,
      challengeToken,
      challengeExpiresAt,
      accountHint: {
        sittoAccountId: accountId,
        handle: String(acc.handle),
        fullName: String(acc.full_name),
      },
    };
  }

  await iamPool.query(
    `UPDATE iam_accounts
     SET failed_login_count = 0,
         locked_until = NULL,
         last_login_at = NOW(),
         last_login_ip = $2::inet,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [accountId, params.clientIp]
  );

  await writeSecurityAuditLog({
    sittoAccountId: accountId,
    eventType: 'LOGIN_SUCCESS',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  const profile = await loadAccountProfile(accountId);
  const accountDto: IamAccountDto = {
    sittoAccountId: accountId,
    handle: String(acc.handle),
    fullName: String(acc.full_name),
    email: String(acc.primary_email),
    ...profile,
    mfaEnabled: Boolean(acc.mfa_enabled),
    lastLoginAt: new Date().toISOString(),
  };

  const { companies, teammates } = await syncAndLoadAccountOrgs(accountId, accountDto);
  const primaryRole = companies[0]?.roleInCompany ?? profile.rolOperativo;
  accountDto.rolOperativo = primaryRole;

  const session = await issueDbSession(accountId, params.clientIp, params.userAgent);

  return {
    account: accountDto,
    companies,
    teammates,
    sessionToken: session.sessionToken,
    refreshToken: session.refreshToken,
    sessionExpiresAt: session.expiresAt,
  };
}

export async function dbAuthenticateWithGoogleOAuth(params: {
  googleSub: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl?: string | null;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
  sessionToken: string;
  refreshToken: string;
  sessionExpiresAt: string;
  isNewAccount: boolean;
}> {
  await ensureIamOrgSchema();
  const googleSub = params.googleSub.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  if (!googleSub || !cleanEmail.includes('@')) {
    throw new IamPgServiceError(
      400,
      'IAM_GOOGLE_INVALID_PROFILE',
      'Google no devolvió un identificador o correo válido.'
    );
  }
  if (!params.emailVerified) {
    throw new IamPgServiceError(
      403,
      'IAM_GOOGLE_EMAIL_UNVERIFIED',
      'Tu cuenta de Google debe tener el correo verificado para iniciar sesión en Sitto.'
    );
  }

  const iamPool = getIamPgPool();
  const cleanName =
    params.fullName.trim().slice(0, 140) ||
    cleanEmail.split('@')[0] ||
    'Usuario Sitto';
  const cleanAvatar =
    params.avatarUrl && /^https:\/\//i.test(params.avatarUrl.trim())
      ? params.avatarUrl.trim().slice(0, 480)
      : null;

  let accountId: string | null = null;
  let handle = '';
  let fullName = cleanName;
  let primaryEmail = cleanEmail;
  let mfaEnabled = false;
  let isNewAccount = false;

  // 1. Buscar identidad federada Google existente
  const fedRes = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    status: string;
    mfa_enabled: boolean;
    avatar_url: string | null;
  }>(
    `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.status, a.mfa_enabled, a.avatar_url
     FROM iam_federated_identities f
     JOIN iam_accounts a ON a.sitto_account_id = f.sitto_account_id
     WHERE f.provider = 'GOOGLE'
       AND f.provider_subject_id = $1
     LIMIT 1`,
    [googleSub]
  );

  if (fedRes.rows.length > 0) {
    const row = fedRes.rows[0];
    if (row.status !== 'ACTIVE') {
      const meta = ACCOUNT_STATUS_META[normalizeAccountStatus(row.status)];
      throw new IamPgServiceError(
        403,
        'IAM_ACCOUNT_BLOCKED',
        `Cuenta ${meta?.label ?? row.status}. Contactá soporte Sitto.`
      );
    }
    accountId = String(row.sitto_account_id);
    handle = String(row.handle);
    fullName = String(row.full_name);
    primaryEmail = String(row.primary_email);
    mfaEnabled = Boolean(row.mfa_enabled);

    await iamPool.query(
      `UPDATE iam_federated_identities
       SET provider_email = $2,
           last_used_at = NOW()
       WHERE provider = 'GOOGLE' AND provider_subject_id = $1`,
      [googleSub, cleanEmail]
    );
    await iamPool.query(
      `UPDATE iam_accounts
       SET last_login_at = NOW(),
           last_login_ip = $2::inet,
           avatar_url = COALESCE(avatar_url, $3),
           updated_at = NOW()
       WHERE sitto_account_id = $1`,
      [accountId, params.clientIp, cleanAvatar]
    );
    if (cleanAvatar) {
      await iamPool.query(
        `UPDATE iam_account_profiles
         SET avatar_url = COALESCE(avatar_url, $2),
             updated_at = NOW()
         WHERE sitto_account_id = $1`,
        [accountId, cleanAvatar]
      );
    }
  } else {
    // 2. Buscar cuenta existente por correo verificado para vincularla sin duplicar
    const emailRes = await iamPool.query<{
      sitto_account_id: string;
      handle: string;
      full_name: string;
      primary_email: string;
      status: string;
      mfa_enabled: boolean;
    }>(
      `SELECT sitto_account_id, handle, full_name, primary_email, status, mfa_enabled
       FROM iam_accounts
       WHERE LOWER(primary_email) = LOWER($1)
       LIMIT 1`,
      [cleanEmail]
    );

    if (emailRes.rows.length > 0) {
      const existing = emailRes.rows[0];
      if (existing.status !== 'ACTIVE') {
        const meta = ACCOUNT_STATUS_META[normalizeAccountStatus(existing.status)];
        throw new IamPgServiceError(
          403,
          'IAM_ACCOUNT_BLOCKED',
          `Cuenta ${meta?.label ?? existing.status}. Contactá soporte Sitto.`
        );
      }
      accountId = String(existing.sitto_account_id);
      handle = String(existing.handle);
      fullName = String(existing.full_name);
      primaryEmail = String(existing.primary_email);
      mfaEnabled = Boolean(existing.mfa_enabled);

      await iamPool.query(
        `INSERT INTO iam_federated_identities (
           sitto_account_id, provider, provider_subject_id, provider_email,
           email_verified_at_link, last_used_at
         ) VALUES ($1, 'GOOGLE', $2, $3, TRUE, NOW())
         ON CONFLICT (provider, provider_subject_id) DO NOTHING`,
        [accountId, googleSub, cleanEmail]
      );
      await iamPool.query(
        `UPDATE iam_accounts
         SET is_email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             avatar_url = COALESCE(avatar_url, $2),
             last_login_at = NOW(),
             last_login_ip = $3::inet,
             updated_at = NOW()
         WHERE sitto_account_id = $1`,
        [accountId, cleanAvatar, params.clientIp]
      );
    } else {
      // 3. Registrar nueva cuenta Sitto ID (FREE -> solo Sitto Workspaces habilitado)
      isNewAccount = true;
      accountId = generateUuidV7();
      const baseHandle = buildHandleCandidateFromGoogle(cleanEmail, cleanName);
      let finalHandle = baseHandle;
      let resolvedUnique = false;
      for (let attempt = 0; attempt < 15; attempt += 1) {
        const candidate =
          attempt === 0
            ? baseHandle
            : `${baseHandle.slice(0, 20)}.${attempt + 1}`;
        const dup = await iamPool.query(
          `SELECT 1 FROM iam_accounts WHERE LOWER(handle) = LOWER($1) LIMIT 1`,
          [candidate]
        );
        if (dup.rowCount === 0) {
          finalHandle = candidate;
          resolvedUnique = true;
          break;
        }
      }
      if (!resolvedUnique) {
        const suffix = bytesToHex(randomBytes(2));
        finalHandle = `${baseHandle.slice(0, 19)}.${suffix}`;
      }
      handle = finalHandle;

      const iamClient = await iamPool.connect();
      try {
        await iamClient.query('BEGIN');
        await iamClient.query(
          `INSERT INTO iam_accounts (
             sitto_account_id, handle, full_name, primary_email,
             is_email_verified, email_verified_at, password_hash,
             avatar_url, locale, timezone_iana, mfa_enabled, status
           ) VALUES (
             $1, $2, $3, $4,
             TRUE, NOW(), NULL,
             $5, 'es-PY', 'America/Asuncion', FALSE, 'ACTIVE'
           )`,
          [accountId, handle, cleanName, cleanEmail, cleanAvatar]
        );

        await iamClient.query(
          `INSERT INTO iam_account_profiles (
             sitto_account_id, rol_operativo, especialidad, area,
             equipo_nombre, zona_preferida, horario_habitual, avatar_url, updated_at
           ) VALUES ($1, 'COLABORADOR', 'Integrante operativo', 'Operaciones', 'Equipo Principal', 'OFICINA_PROPIA', '08:00 a 17:00', $2, NOW())`,
          [accountId, cleanAvatar]
        );

        await iamClient.query(
          `INSERT INTO iam_account_subscriptions (
             account_sub_id, sitto_account_id, plan_code, status,
             erp_access_enabled, workspaces_access_enabled, activation_channel, notes
           ) VALUES ($1, $2, 'FREE', 'ACTIVE', FALSE, TRUE, 'SELF_FREE', 'Cuenta creada vía Google OAuth2 (Workspaces FREE)')
           ON CONFLICT (sitto_account_id) DO NOTHING`,
          [generateUuidV7(), accountId]
        );

        await iamClient.query(
          `INSERT INTO iam_federated_identities (
             sitto_account_id, provider, provider_subject_id, provider_email,
             email_verified_at_link, last_used_at
           ) VALUES ($1, 'GOOGLE', $2, $3, TRUE, NOW())`,
          [accountId, googleSub, cleanEmail]
        );

        await iamClient.query('COMMIT');
      } catch (err) {
        await iamClient.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        iamClient.release();
      }
    }
  }

  await writeSecurityAuditLog({
    sittoAccountId: accountId,
    eventType: isNewAccount ? 'OAUTH_GOOGLE_REGISTER' : 'OAUTH_GOOGLE_LOGIN',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { email: primaryEmail, provider: 'GOOGLE' },
  });

  const profile = await loadAccountProfile(accountId);
  const accountDto: IamAccountDto = {
    sittoAccountId: accountId,
    handle,
    fullName,
    email: primaryEmail,
    ...profile,
    mfaEnabled,
    lastLoginAt: new Date().toISOString(),
  };

  const { companies, teammates } = await syncAndLoadAccountOrgs(accountId, accountDto);
  const primaryRole = companies[0]?.roleInCompany ?? profile.rolOperativo;
  accountDto.rolOperativo = primaryRole;

  const session = await issueDbSession(accountId, params.clientIp, params.userAgent);

  return {
    account: accountDto,
    companies,
    teammates,
    sessionToken: session.sessionToken,
    refreshToken: session.refreshToken,
    sessionExpiresAt: session.expiresAt,
    isNewAccount,
  };
}

async function provisionErpCompanyInDb(params: {
  companyCode: string;
  legalName: string;
  taxId?: string | null;
  adminAccountId: string;
  adminHandle: string;
  adminFullName: string;
  adminEmail: string;
}): Promise<number | null> {
  if (!isErpDbSyncAvailable()) {
    return null;
  }
  const erpPool = getErpGatePgPool();
  let client: PoolClient | null = null;
  try {
    client = await erpPool.connect();
    await client.query('BEGIN');
    const cRes = await client.query<{ company_id: number }>(
      `INSERT INTO adm_companies (company_code, legal_name, tax_id, base_currency, system_currency, status)
       VALUES ($1, $2, $3, 'PYG', 'USD', 'ACTIVE')
       ON CONFLICT (company_code) DO UPDATE
       SET legal_name = EXCLUDED.legal_name,
           tax_id = COALESCE(EXCLUDED.tax_id, adm_companies.tax_id),
           status = 'ACTIVE'
       RETURNING company_id`,
      [params.companyCode, params.legalName, params.taxId ?? null]
    );
    const companyId = Number(cRes.rows[0].company_id);

    await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(companyId)]);

    const uRes = await client.query<{ user_id: number }>(
      `INSERT INTO adm_users (
         company_id, user_code, full_name, email, password_hash,
         is_superuser, is_active, sitto_account_id, sitto_handle_cached, linked_at
       ) VALUES ($1, $2, $3, $4, NULL, TRUE, TRUE, $5, $6, NOW())
       ON CONFLICT (company_id, user_code) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           email = EXCLUDED.email,
           is_superuser = TRUE,
           is_active = TRUE,
           sitto_account_id = EXCLUDED.sitto_account_id,
           sitto_handle_cached = EXCLUDED.sitto_handle_cached,
           linked_at = NOW()
       RETURNING user_id`,
      [
        companyId,
        params.adminHandle,
        params.adminFullName,
        params.adminEmail,
        params.adminAccountId,
        params.adminHandle,
      ]
    );

    await client.query(
      `INSERT INTO adm_company_auth_policies (
         company_id, allowed_auth_methods, require_verified_email,
         require_mfa_in_erp, allow_company_code_lookup, updated_by
       ) VALUES ($1, ARRAY['PASSWORD'], FALSE, FALSE, TRUE, $2)
       ON CONFLICT (company_id) DO NOTHING`,
      [companyId, Number(uRes.rows[0].user_id)]
    );

    await client.query('COMMIT');
    return companyId;
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const pgCode =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (pgCode === '42P01' || pgCode === '3D000' || pgCode === 'ECONNREFUSED') {
      return null;
    }
    throw err;
  } finally {
    client?.release();
  }
}

async function syncErpUserForOrgMember(params: {
  erpCompanyId: number | null | undefined;
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  companyRole: CompanyRoleDto;
  isActive: boolean;
}): Promise<void> {
  if (!params.erpCompanyId || !isErpDbSyncAvailable()) return;
  const erpPool = getErpGatePgPool();
  let client: PoolClient | null = null;
  try {
    client = await erpPool.connect();
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [
      String(params.erpCompanyId),
    ]);
    await client.query(
      `INSERT INTO adm_users (
         company_id, user_code, full_name, email, password_hash,
         is_superuser, is_active, sitto_account_id, sitto_handle_cached, linked_at
       ) VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, NOW())
       ON CONFLICT (company_id, user_code) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           email = EXCLUDED.email,
           is_superuser = EXCLUDED.is_superuser,
           is_active = EXCLUDED.is_active,
           sitto_account_id = EXCLUDED.sitto_account_id,
           sitto_handle_cached = EXCLUDED.sitto_handle_cached,
           linked_at = NOW()`,
      [
        params.erpCompanyId,
        params.handle,
        params.fullName,
        params.email,
        params.companyRole === 'ADMIN_CORP',
        params.isActive,
        params.sittoAccountId,
        params.handle,
      ]
    );
    await client.query('COMMIT');
  } catch {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
  } finally {
    client?.release();
  }
}

export async function dbRegisterAccount(params: {
  fullName: string;
  handle: string;
  email: string;
  password: string;
  especialidad?: string;
  area?: string;
  rolOperativo?: CompanyRoleDto;
  zonaPreferida?: ZonaDto;
  horarioHabitual?: string;
  mode?: 'CUENTA_SOLA' | 'CREAR_ESPACIO' | 'INVITACION';
  organizationName?: string;
  companyCode?: string;
  taxId?: string;
  sectorPy?: string;
  teamName?: string;
  brandColor?: string | null;
  inviteToken?: string;
  accountSegment?: SittoAccountSegment;
  accountProfiling?: SittoAccountProfiling;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
  sessionToken: string;
  refreshToken: string;
  sessionExpiresAt: string;
}> {
  await ensureIamOrgSchema();
  const ipKey = params.clientIp ?? 'local';
  enforceIpSlidingWindow(`register:${ipKey}`, 25, 60_000);

  const fullName = params.fullName.trim();
  if (fullName.length < 2) {
    throw new IamPgServiceError(422, 'IAM_INVALID_NAME', 'Ingresá tu nombre completo.');
  }

  const handleCheck = validateIamHandle(params.handle);
  if (!handleCheck.ok) {
    throw new IamPgServiceError(
      422,
      'IAM_INVALID_HANDLE',
      handleCheck.reason ?? 'El @handle no es válido.'
    );
  }

  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new IamPgServiceError(422, 'IAM_INVALID_EMAIL', 'Ingresá un correo electrónico válido.');
  }

  validateStrongPassword(params.password, handleCheck.normalized, email);

  const iamPool = getIamPgPool();
  const dupRes = await iamPool.query<{ handle: string; primary_email: string }>(
    `SELECT handle, primary_email FROM iam_accounts
     WHERE LOWER(handle) = $1 OR LOWER(primary_email) = $2
     LIMIT 1`,
    [handleCheck.normalized, email]
  );

  if (dupRes.rows.length > 0) {
    const dup = dupRes.rows[0];
    if (dup.handle.toLowerCase() === handleCheck.normalized) {
      throw new IamPgServiceError(
        409,
        'IAM_HANDLE_TAKEN',
        `El identificador @${handleCheck.normalized} ya está registrado en Sitto ID.`
      );
    }
    throw new IamPgServiceError(
      409,
      'IAM_EMAIL_TAKEN',
      'Este correo ya cuenta con un Sitto ID registrado. Iniciá sesión con tu contraseña.'
    );
  }

  const mode = params.mode ?? 'CUENTA_SOLA';
  if (mode === 'CREAR_ESPACIO' && (!params.organizationName || params.organizationName.trim().length < 2)) {
    throw new IamPgServiceError(
      422,
      'IAM_ORG_NAME_REQUIRED',
      'Ingresá la razón social o nombre de tu empresa.'
    );
  }
  if (mode === 'INVITACION' && (!params.inviteToken || !params.inviteToken.trim())) {
    throw new IamPgServiceError(422, 'IAM_INVITE_REQUIRED', 'Ingresá el token de invitación.');
  }

  const sittoAccountId = generateUuidV7();
  const digest = await hashIamPassword(params.password);
  const digestJson = serializePasswordDigest(digest);

  const requestedRole: CompanyRoleDto =
    mode === 'CREAR_ESPACIO'
      ? normalizeCompanyRole(params.rolOperativo ?? 'ADMIN_CORP')
      : mode === 'INVITACION'
        ? 'COLABORADOR'
        : normalizeCompanyRole(params.rolOperativo ?? 'COLABORADOR');

  const especialidad = params.especialidad?.trim() || 'Integrante operativo';
  const area = params.area?.trim() || 'Operaciones';
  const teamName = params.teamName?.trim() || 'Equipo Principal';
  const zona = normalizeZona(params.zonaPreferida);
  const horario = params.horarioHabitual?.trim() || '08:00 a 17:00';

  const iamClient = await iamPool.connect();
  try {
    await iamClient.query('BEGIN');
    await iamClient.query(
      `INSERT INTO iam_accounts (
         sitto_account_id, handle, full_name, primary_email,
         is_email_verified, email_verified_at, password_hash, password_updated_at,
         locale, timezone_iana, mfa_enabled, status
       ) VALUES (
         $1, $2, $3, $4,
         TRUE, NOW(), $5, NOW(),
         'es-PY', 'America/Asuncion', FALSE, 'ACTIVE'
       )`,
      [sittoAccountId, handleCheck.normalized, fullName, email, digestJson]
    );

    const accountSegment = normalizeAccountSegment(params.accountSegment);
    const accountProfiling = sanitizeAccountProfiling(params.accountProfiling);
    await iamClient.query(
      `INSERT INTO iam_account_profiles (
         sitto_account_id, rol_operativo, especialidad, area,
         equipo_nombre, zona_preferida, horario_habitual,
         account_segment, profiling_json, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, NOW())`,
      [
        sittoAccountId,
        requestedRole,
        especialidad,
        area,
        teamName,
        zona,
        horario,
        accountSegment,
        JSON.stringify(accountProfiling),
      ]
    );

    if (mode === 'INVITACION' && params.inviteToken) {
      const tokenHash = await sha256Hex(params.inviteToken.trim().toUpperCase());
      const invRes = await iamClient.query<{
        invite_id: string;
        org_id: string;
        target_email: string | null;
        target_handle: string | null;
        preset_role: string;
        team_name: string;
        max_uses: number;
        current_uses: number;
        status: string;
        expires_at: Date;
      }>(
        `SELECT invite_id, org_id, target_email, target_handle, preset_role,
                team_name, max_uses, current_uses, status, expires_at
         FROM iam_organization_invites
         WHERE token_hash_sha256 = $1
         LIMIT 1
         FOR UPDATE`,
        [tokenHash]
      );

      if (invRes.rows.length === 0) {
        throw new IamPgServiceError(
          404,
          'IAM_INVITE_NOT_FOUND',
          'Token de invitación no válido o inexistente.'
        );
      }
      const inv = invRes.rows[0];
      if (inv.status !== 'PENDING' || new Date(inv.expires_at).getTime() <= Date.now() || inv.current_uses >= inv.max_uses) {
        throw new IamPgServiceError(410, 'IAM_INVITE_EXPIRED', 'Esta invitación ya expiró o alcanzó su límite.');
      }
      if (inv.target_email && inv.target_email.toLowerCase() !== email) {
        throw new IamPgServiceError(
          403,
          'IAM_INVITE_EMAIL_MISMATCH',
          `Esta invitación fue emitida para ${inv.target_email}.`
        );
      }
      if (inv.target_handle && inv.target_handle.toLowerCase() !== handleCheck.normalized) {
        throw new IamPgServiceError(
          403,
          'IAM_INVITE_HANDLE_MISMATCH',
          `Esta invitación fue emitida para @${inv.target_handle}.`
        );
      }

      const assignedRole = normalizeCompanyRole(inv.preset_role);
      await iamClient.query(
        `INSERT INTO iam_organization_members (
           org_id, sitto_account_id, company_role, job_title, department, team_name, status
         ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
         ON CONFLICT (org_id, sitto_account_id) DO UPDATE
         SET company_role = EXCLUDED.company_role,
             team_name = EXCLUDED.team_name,
             status = 'ACTIVE',
             updated_at = NOW()`,
        [inv.org_id, sittoAccountId, assignedRole, especialidad, area, inv.team_name]
      );

      const newUses = inv.current_uses + 1;
      await iamClient.query(
        `UPDATE iam_organization_invites
         SET current_uses = $2,
             status = CASE WHEN $2 >= max_uses THEN 'REDEEMED' ELSE status END
         WHERE invite_id = $1`,
        [inv.invite_id, newUses]
      );

      await iamClient.query(
        `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
         VALUES ($1, $2, $2, 'INVITE_REDEEMED_REGISTER', $3::jsonb, $4::inet)`,
        [
          inv.org_id,
          sittoAccountId,
          JSON.stringify({ handle: handleCheck.normalized, assignedRole }),
          params.clientIp,
        ]
      );

      const orgRow = await iamClient.query<{ erp_company_id: number | null }>(
        `SELECT erp_company_id FROM iam_organizations WHERE org_id = $1`,
        [inv.org_id]
      );
      await iamClient.query('COMMIT');

      await syncErpUserForOrgMember({
        erpCompanyId: orgRow.rows[0]?.erp_company_id,
        sittoAccountId,
        handle: handleCheck.normalized,
        fullName,
        email,
        companyRole: assignedRole,
        isActive: true,
      });
    } else if (mode === 'CREAR_ESPACIO' && params.organizationName) {
      const legalName = params.organizationName.trim();
      const requestedCode = params.companyCode?.trim()
        ? slugifyOrgCode(params.companyCode)
        : slugifyOrgCode(legalName);
      const uniqueSuffix = randomBytes(2).reduce((a, b) => a + b.toString(16).padStart(2, '0'), '').toUpperCase();
      const orgSlugRes = await iamClient.query<{ org_id: string }>(
        `SELECT org_id FROM iam_organizations WHERE LOWER(org_slug) = LOWER($1) LIMIT 1`,
        [requestedCode]
      );
      const finalOrgSlug = orgSlugRes.rows.length > 0 ? `${requestedCode}-${uniqueSuffix}` : requestedCode;
      const orgId = generateUuidV7();

      const erpCompanyId = await provisionErpCompanyInDb({
        companyCode: finalOrgSlug,
        legalName,
        taxId: params.taxId?.trim() || null,
        adminAccountId: sittoAccountId,
        adminHandle: handleCheck.normalized,
        adminFullName: fullName,
        adminEmail: email,
      });

      const safeBrand = sanitizeBrandColor(params.brandColor);
      await iamClient.query(
        `INSERT INTO iam_organizations (
           org_id, org_slug, legal_name, tax_id, sector_py, erp_company_id, brand_color, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', $8)`,
        [
          orgId,
          finalOrgSlug,
          legalName,
          params.taxId?.trim() || null,
          params.sectorPy?.trim() || 'SERVICIOS',
          erpCompanyId,
          safeBrand,
          sittoAccountId,
        ]
      );

      await iamClient.query(
        `INSERT INTO iam_organization_members (
           org_id, sitto_account_id, company_role, job_title, department, team_name, status, invited_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $2)`,
        [orgId, sittoAccountId, requestedRole, especialidad, area, teamName]
      );

      await iamClient.query(
        `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
         VALUES ($1, $2, $2, 'ORG_CREATED', $3::jsonb, $4::inet)`,
        [
          orgId,
          sittoAccountId,
          JSON.stringify({ legalName, orgSlug: finalOrgSlug, role: requestedRole }),
          params.clientIp,
        ]
      );

      await iamClient.query('COMMIT');
    } else {
      await iamClient.query('COMMIT');
    }
  } catch (err) {
    await iamClient.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    iamClient.release();
  }

  await writeSecurityAuditLog({
    sittoAccountId,
    eventType: 'REGISTER',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { handle: handleCheck.normalized, mode },
  });

  const accountDto: IamAccountDto = {
    sittoAccountId,
    handle: handleCheck.normalized,
    fullName,
    email,
    rolOperativo: requestedRole,
    especialidad,
    area,
    equipoNombre: teamName,
    zonaPreferida: zona,
    horarioHabitual: horario,
    mfaEnabled: false,
    lastLoginAt: new Date().toISOString(),
  };

  const { companies, teammates } = await syncAndLoadAccountOrgs(sittoAccountId, accountDto);
  const session = await issueDbSession(sittoAccountId, params.clientIp, params.userAgent);

  return {
    account: accountDto,
    companies,
    teammates,
    sessionToken: session.sessionToken,
    refreshToken: session.refreshToken,
    sessionExpiresAt: session.expiresAt,
  };
}

export async function resolveDbSessionFromRequest(req: NextRequest): Promise<{
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
  currentSessionId: string;
  activeSessionsCount: number;
  recentSecurityEvents: Array<{
    eventId: string;
    eventType: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}> {
  await ensureIamOrgSchema();
  const cookieToken = req.cookies.get(SITTO_SESSION_COOKIE_NAME)?.value;
  const authHeader = req.headers.get('authorization');
  const bearerToken =
    authHeader && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : null;

  const rawToken = cookieToken || bearerToken;
  if (!rawToken) {
    throw new IamPgServiceError(401, 'IAM_UNAUTHENTICATED', 'Iniciá sesión con tu Sitto ID.');
  }

  const tokenHash = await sha256Hex(rawToken);
  const iamPool = getIamPgPool();
  const sessRes = await iamPool.query<{
    session_id: string;
    expires_at: Date;
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    status: string;
    mfa_enabled: boolean;
    last_login_at: Date | null;
  }>(
    `SELECT s.session_id, s.expires_at, a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.status, a.mfa_enabled, a.last_login_at
     FROM iam_sessions s
     JOIN iam_accounts a ON a.sitto_account_id = s.sitto_account_id
     WHERE s.token_hash_sha256 = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()
       AND a.status = 'ACTIVE'
     LIMIT 1`,
    [tokenHash]
  );

  if (sessRes.rows.length === 0) {
    throw new IamPgServiceError(
      401,
      'IAM_SESSION_INVALID',
      'Tu sesión de Sitto ID expiró o fue revocada. Iniciá sesión nuevamente.'
    );
  }

  const row = sessRes.rows[0];
  const currentSessionId = String(row.session_id);
  const expiresMs = new Date(row.expires_at).getTime();
  if (expiresMs - Date.now() < SESSION_SLIDING_RENEWAL_THRESHOLD_MS) {
    const nextExpiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    void iamPool
      .query(
        `UPDATE iam_sessions
         SET expires_at = $2, last_seen_at = NOW()
         WHERE session_id = $1 AND revoked_at IS NULL`,
        [currentSessionId, nextExpiresAt]
      )
      .catch(() => undefined);
  }
  const accountId = String(row.sitto_account_id);
  const profile = await loadAccountProfile(accountId);
  const accountDto: IamAccountDto = {
    sittoAccountId: accountId,
    handle: String(row.handle),
    fullName: String(row.full_name),
    email: String(row.primary_email),
    ...profile,
    mfaEnabled: Boolean(row.mfa_enabled),
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
  };

  const { companies, teammates } = await syncAndLoadAccountOrgs(accountId, accountDto);
  if (companies.length > 0) {
    accountDto.rolOperativo = companies[0].roleInCompany;
  }

  const [cntRes, auditRes] = await Promise.all([
    iamPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM iam_sessions
       WHERE sitto_account_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
      [accountId]
    ),
    iamPool.query<{
      event_id: string;
      event_type: string;
      ip_address: string | null;
      created_at: Date;
    }>(
      `SELECT event_id::text, event_type, ip_address::text, created_at
       FROM iam_security_audit_log
       WHERE sitto_account_id = $1
       ORDER BY created_at DESC
       LIMIT 8`,
      [accountId]
    ),
  ]);

  return {
    account: accountDto,
    companies,
    teammates,
    currentSessionId,
    activeSessionsCount: Number(cntRes.rows[0]?.cnt ?? 1),
    recentSecurityEvents: auditRes.rows.map((e) => ({
      eventId: String(e.event_id),
      eventType: String(e.event_type),
      ipAddress: e.ip_address ? String(e.ip_address) : null,
      createdAt: new Date(e.created_at).toISOString(),
    })),
  };
}

export async function refreshDbSessionFromToken(params: {
  refreshToken: string | null | undefined;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  sessionId: string;
  sessionToken: string;
  refreshToken: string;
  expiresAt: string;
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
  currentSessionId: string;
  activeSessionsCount: number;
  recentSecurityEvents: Array<{
    eventId: string;
    eventType: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}> {
  await ensureIamOrgSchema();
  const cleanRefresh = String(params.refreshToken ?? '').trim();
  if (!cleanRefresh) {
    throw new IamPgServiceError(401, 'IAM_UNAUTHENTICATED', 'Iniciá sesión con tu Sitto ID.');
  }

  const refreshHash = await sha256Hex(cleanRefresh);
  const iamPool = getIamPgPool();
  const sessRes = await iamPool.query<{
    session_id: string;
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    mfa_enabled: boolean;
    last_login_at: Date | null;
  }>(
    `SELECT s.session_id, a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.mfa_enabled, a.last_login_at
     FROM iam_sessions s
     JOIN iam_accounts a ON a.sitto_account_id = s.sitto_account_id
     WHERE s.refresh_token_hash_sha256 = $1
       AND s.revoked_at IS NULL
       AND s.refresh_expires_at IS NOT NULL
       AND s.refresh_expires_at > NOW()
       AND a.status = 'ACTIVE'
     LIMIT 1`,
    [refreshHash]
  );

  if (sessRes.rows.length === 0) {
    throw new IamPgServiceError(
      401,
      'IAM_SESSION_INVALID',
      'Tu sesión de Sitto ID expiró o fue revocada. Iniciá sesión nuevamente.'
    );
  }

  const row = sessRes.rows[0];
  const sessionId = String(row.session_id);
  const accountId = String(row.sitto_account_id);

  const nextSessionToken = randomBase64Url(48);
  const nextRefreshToken = randomBase64Url(64);
  const [nextTokenHash, nextRefreshHash] = await Promise.all([
    sha256Hex(nextSessionToken),
    sha256Hex(nextRefreshToken),
  ]);
  const nowMs = Date.now();
  const nextExpiresAt = new Date(nowMs + SESSION_TTL_MS).toISOString();
  const nextRefreshExpiresAt = new Date(nowMs + REFRESH_TTL_MS).toISOString();

  const updRes = await iamPool.query<{ session_id: string }>(
    `UPDATE iam_sessions
     SET token_hash_sha256 = $2,
         refresh_token_hash_sha256 = $3,
         expires_at = $4,
         refresh_expires_at = $5,
         last_seen_at = NOW(),
         ip_address = COALESCE($6::inet, ip_address),
         user_agent = $7
     WHERE session_id = $1
       AND refresh_token_hash_sha256 = $8
       AND revoked_at IS NULL
     RETURNING session_id`,
    [
      sessionId,
      nextTokenHash,
      nextRefreshHash,
      nextExpiresAt,
      nextRefreshExpiresAt,
      params.clientIp,
      params.userAgent,
      refreshHash,
    ]
  );

  if (updRes.rows.length === 0) {
    throw new IamPgServiceError(
      401,
      'IAM_SESSION_INVALID',
      'Tu sesión fue renovada o revocada en otra solicitud. Reintentá.'
    );
  }

  const profile = await loadAccountProfile(accountId);
  const accountDto: IamAccountDto = {
    sittoAccountId: accountId,
    handle: String(row.handle),
    fullName: String(row.full_name),
    email: String(row.primary_email),
    ...profile,
    mfaEnabled: Boolean(row.mfa_enabled),
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
  };

  const { companies, teammates } = await syncAndLoadAccountOrgs(accountId, accountDto);
  if (companies.length > 0) {
    accountDto.rolOperativo = companies[0].roleInCompany;
  }

  const [cntRes, auditRes] = await Promise.all([
    iamPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM iam_sessions
       WHERE sitto_account_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
      [accountId]
    ),
    iamPool.query<{
      event_id: string;
      event_type: string;
      ip_address: string | null;
      created_at: Date;
    }>(
      `SELECT event_id::text, event_type, ip_address::text, created_at
       FROM iam_security_audit_log
       WHERE sitto_account_id = $1
       ORDER BY created_at DESC
       LIMIT 8`,
      [accountId]
    ),
  ]);

  return {
    sessionId,
    sessionToken: nextSessionToken,
    refreshToken: nextRefreshToken,
    expiresAt: nextExpiresAt,
    account: accountDto,
    companies,
    teammates,
    currentSessionId: sessionId,
    activeSessionsCount: Number(cntRes.rows[0]?.cnt ?? 1),
    recentSecurityEvents: auditRes.rows.map((e) => ({
      eventId: String(e.event_id),
      eventType: String(e.event_type),
      ipAddress: e.ip_address ? String(e.ip_address) : null,
      createdAt: new Date(e.created_at).toISOString(),
    })),
  };
}

export async function dbLogoutSession(params: {
  sessionToken?: string | null;
  refreshToken?: string | null;
  clientIp: string | null;
  userAgent: string;
}): Promise<void> {
  const cleanSess = String(params.sessionToken ?? '').trim();
  const cleanRefresh = String(params.refreshToken ?? '').trim();
  if (!cleanSess && !cleanRefresh) return;
  await ensureIamOrgSchema();
  const [tokenHash, refreshHash] = await Promise.all([
    cleanSess ? sha256Hex(cleanSess) : Promise.resolve<string | null>(null),
    cleanRefresh ? sha256Hex(cleanRefresh) : Promise.resolve<string | null>(null),
  ]);

  const clauses: string[] = [];
  const values: unknown[] = [];
  if (tokenHash) {
    values.push(tokenHash);
    clauses.push(`token_hash_sha256 = $${values.length}`);
  }
  if (refreshHash) {
    values.push(refreshHash);
    clauses.push(`refresh_token_hash_sha256 = $${values.length}`);
  }

  const res = await getIamPgPool().query<{ sitto_account_id: string }>(
    `UPDATE iam_sessions
     SET revoked_at = NOW()
     WHERE revoked_at IS NULL AND (${clauses.join(' OR ')})
     RETURNING sitto_account_id`,
    values
  );
  const accountId = res.rows[0]?.sitto_account_id ? String(res.rows[0].sitto_account_id) : null;
  if (accountId) {
    await writeSecurityAuditLog({
      sittoAccountId: accountId,
      eventType: 'LOGOUT_GLOBAL',
      clientIp: params.clientIp,
      userAgent: params.userAgent,
    });
  }
}

export async function createDbOrganization(params: {
  actorAccountId: string;
  legalName: string;
  companyCode?: string;
  taxId?: string;
  sectorPy?: string;
  teamName?: string;
  brandColor?: string | null;
  logoUrl?: string | null;
  clientIp: string | null;
}): Promise<IamCompanySummaryDto> {
  await ensureIamOrgSchema();
  const legalName = params.legalName.trim();
  if (legalName.length < 2) {
    throw new IamPgServiceError(422, 'IAM_ORG_NAME_REQUIRED', 'Ingresá la razón social de la empresa.');
  }

  const iamPool = getIamPgPool();
  const maxWorkspaces = Math.max(
    1,
    Number(process.env.SITTO_BETA_MAX_WORKSPACES_PER_USER ?? SITTO_BETA_MAX_WORKSPACES_PER_USER)
  );
  const ownedRes = await iamPool.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt
       FROM iam_organizations
      WHERE created_by = $1 AND status = 'ACTIVE'`,
    [params.actorAccountId]
  );
  if (Number(ownedRes.rows[0]?.cnt ?? 0) >= maxWorkspaces) {
    throw new IamPgServiceError(
      403,
      'IAM_BETA_WORKSPACE_LIMIT',
      `Durante la etapa Beta podés crear hasta ${maxWorkspaces} workspaces por cuenta.`
    );
  }
  const actorRes = await iamPool.query<{ handle: string; full_name: string; primary_email: string }>(
    `SELECT handle, full_name, primary_email FROM iam_accounts WHERE sitto_account_id = $1`,
    [params.actorAccountId]
  );
  if (actorRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta Sitto ID no encontrada.');
  }
  const actor = actorRes.rows[0];

  const baseCode = params.companyCode?.trim()
    ? slugifyOrgCode(params.companyCode)
    : slugifyOrgCode(legalName);
  const dupOrg = await iamPool.query(
    `SELECT org_id FROM iam_organizations WHERE LOWER(org_slug) = LOWER($1) LIMIT 1`,
    [baseCode]
  );
  const suffix = randomBytes(2).reduce((a, b) => a + b.toString(16).padStart(2, '0'), '').toUpperCase();
  const finalSlug = dupOrg.rows.length > 0 ? `${baseCode}-${suffix}` : baseCode;

  const erpCompanyId = await provisionErpCompanyInDb({
    companyCode: finalSlug,
    legalName,
    taxId: params.taxId?.trim() || null,
    adminAccountId: params.actorAccountId,
    adminHandle: String(actor.handle),
    adminFullName: String(actor.full_name),
    adminEmail: String(actor.primary_email),
  });

  const orgId = generateUuidV7();
  const teamName = params.teamName?.trim() || 'Dirección General';
  const brandColor = sanitizeBrandColor(params.brandColor);
  const logoUrl = sanitizeAvatarUrl(params.logoUrl);

  await iamPool.query(
    `INSERT INTO iam_organizations (
       org_id, org_slug, legal_name, tax_id, sector_py, erp_company_id, brand_color, logo_url, status, created_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', $9)`,
    [
      orgId,
      finalSlug,
      legalName,
      params.taxId?.trim() || null,
      params.sectorPy?.trim() || 'SERVICIOS',
      erpCompanyId,
      brandColor,
      logoUrl,
      params.actorAccountId,
    ]
  );

  await iamPool.query(
    `INSERT INTO iam_organization_members (
       org_id, sitto_account_id, company_role, job_title, department, team_name, status, invited_by
     ) VALUES ($1, $2, 'ADMIN_CORP', 'Administrador Corporativo', 'Dirección', $3, 'ACTIVE', $2)`,
    [orgId, params.actorAccountId, teamName]
  );

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
     VALUES ($1, $2, $2, 'ORG_CREATED', $3::jsonb, $4::inet)`,
    [orgId, params.actorAccountId, JSON.stringify({ legalName, orgSlug: finalSlug, brandColor }), params.clientIp]
  );

  return {
    orgId,
    companyId: erpCompanyId ?? undefined,
    companyCode: finalSlug,
    legalName,
    taxId: params.taxId?.trim() || null,
    sectorPy: params.sectorPy?.trim() || 'SERVICIOS',
    logoUrl,
    brandColor,
    roleInCompany: 'ADMIN_CORP',
    teamName,
    memberStatus: 'ACTIVE',
  };
}

async function resolveCallerOrgMembership(
  clientOrPool: Pool | PoolClient,
  actorAccountId: string,
  companyCode: string
): Promise<{
  orgId: string;
  orgSlug: string;
  legalName: string;
  taxId: string | null;
  sectorPy: string;
  erpCompanyId: number | null;
  callerRole: CompanyRoleDto;
}> {
  const res = await clientOrPool.query<{
    org_id: string;
    org_slug: string;
    legal_name: string;
    tax_id: string | null;
    sector_py: string;
    erp_company_id: number | null;
    company_role: string;
    member_status: string;
  }>(
    `SELECT o.org_id, o.org_slug, o.legal_name, o.tax_id, o.sector_py, o.erp_company_id,
            m.company_role, m.status AS member_status
     FROM iam_organizations o
     LEFT JOIN iam_organization_members m
       ON m.org_id = o.org_id AND m.sitto_account_id = $2
     WHERE LOWER(o.org_slug) = LOWER($1) AND o.status = 'ACTIVE'
     LIMIT 1`,
    [companyCode.trim(), actorAccountId]
  );

  if (res.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ORG_NOT_FOUND', 'Empresa no encontrada.');
  }
  const row = res.rows[0];
  if (!row.company_role || row.member_status !== 'ACTIVE') {
    throw new IamPgServiceError(
      403,
      'IAM_ORG_FORBIDDEN',
      'No tenés acceso activo a esta empresa desde tu Sitto ID.'
    );
  }
  return {
    orgId: String(row.org_id),
    orgSlug: String(row.org_slug),
    legalName: String(row.legal_name),
    taxId: row.tax_id,
    sectorPy: String(row.sector_py),
    erpCompanyId: row.erp_company_id != null ? Number(row.erp_company_id) : null,
    callerRole: normalizeCompanyRole(row.company_role),
  };
}

export async function listOrganizationMembers(params: {
  actorAccountId: string;
  companyCode: string;
}): Promise<{
  organization: IamCompanySummaryDto;
  callerRole: CompanyRoleDto;
  members: IamOrgMemberDto[];
  invites: IamOrgInviteDto[];
  auditLog: IamAuditEntryDto[];
}> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const org = await resolveCallerOrgMembership(iamPool, params.actorAccountId, params.companyCode);

  const [memRes, invRes, auditRes] = await Promise.all([
    iamPool.query<{
      sitto_account_id: string;
      handle: string;
      full_name: string;
      primary_email: string;
      avatar_url: string | null;
      display_title: string | null;
      bio: string | null;
      avatar_accent: string | null;
      skills_json: unknown;
      privacy_settings_json: Record<string, unknown> | null;
      company_role: string;
      job_title: string;
      department: string;
      team_name: string;
      status: string;
      joined_at: Date;
      last_login_at: Date | null;
    }>(
      `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
              COALESCE(p.avatar_url, a.avatar_url) AS avatar_url,
              p.display_title, p.bio, p.avatar_accent, p.skills_json, p.privacy_settings_json,
              m.company_role, m.job_title, m.department, m.team_name, m.status,
              m.joined_at, a.last_login_at
       FROM iam_organization_members m
       JOIN iam_accounts a ON a.sitto_account_id = m.sitto_account_id
       LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
       WHERE m.org_id = $1
       ORDER BY
         CASE m.company_role
           WHEN 'ADMIN_CORP' THEN 1
           WHEN 'LIDER_EQUIPO' THEN 2
           ELSE 3
         END,
         a.full_name ASC`,
      [org.orgId]
    ),
    iamPool.query<{
      invite_id: string;
      token_hint: string;
      preset_role: string;
      team_name: string;
      target_email: string | null;
      target_handle: string | null;
      max_uses: number;
      current_uses: number;
      status: string;
      expires_at: Date;
      created_at: Date;
    }>(
      `SELECT invite_id, token_hint, preset_role, team_name, target_email, target_handle,
              max_uses, current_uses, status, expires_at, created_at
       FROM iam_organization_invites
       WHERE org_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [org.orgId]
    ),
    iamPool.query<{
      audit_id: string;
      action: string;
      actor_handle: string | null;
      target_handle: string | null;
      details_json: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT l.audit_id::text, l.action,
              aa.handle AS actor_handle, ta.handle AS target_handle,
              l.details_json, l.created_at
       FROM iam_org_audit_log l
       LEFT JOIN iam_accounts aa ON aa.sitto_account_id = l.actor_account_id
       LEFT JOIN iam_accounts ta ON ta.sitto_account_id = l.target_account_id
       WHERE l.org_id = $1
       ORDER BY l.created_at DESC
       LIMIT 20`,
      [org.orgId]
    ),
  ]);

  return {
    organization: {
      orgId: org.orgId,
      companyId: org.erpCompanyId ?? undefined,
      companyCode: org.orgSlug,
      legalName: org.legalName,
      taxId: org.taxId,
      sectorPy: org.sectorPy,
      roleInCompany: org.callerRole,
    },
    callerRole: org.callerRole,
    members: memRes.rows.map((r) => {
      const privacy = r.privacy_settings_json ?? {};
      const isSelf = String(r.sitto_account_id) === params.actorAccountId;
      const showEmail = isSelf || privacy.showEmailInProjects === true;
      const showBio = isSelf || privacy.showBioInDirectory !== false;
      return {
        sittoAccountId: String(r.sitto_account_id),
        handle: String(r.handle),
        fullName: String(r.full_name),
        email: showEmail ? String(r.primary_email) : '',
        avatarUrl: r.avatar_url ?? null,
        displayTitle: r.display_title?.trim() || r.job_title || null,
        bio: showBio ? (r.bio?.trim() || null) : null,
        avatarAccent: r.avatar_accent || '#6E8B14',
        skills: normalizeSkills(r.skills_json),
        companyRole: normalizeCompanyRole(r.company_role),
        jobTitle: String(r.job_title),
        department: String(r.department),
        teamName: String(r.team_name),
        status: (r.status as 'ACTIVE' | 'INVITED' | 'SUSPENDED') ?? 'ACTIVE',
        joinedAt: new Date(r.joined_at).toISOString(),
        lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
      };
    }),
    invites: invRes.rows.map((i) => ({
      inviteId: String(i.invite_id),
      tokenHint: String(i.token_hint),
      presetRole: normalizeCompanyRole(i.preset_role),
      teamName: String(i.team_name),
      targetEmail: i.target_email,
      targetHandle: i.target_handle,
      maxUses: Number(i.max_uses),
      currentUses: Number(i.current_uses),
      status: String(i.status),
      expiresAt: new Date(i.expires_at).toISOString(),
      createdAt: new Date(i.created_at).toISOString(),
    })),
    auditLog: auditRes.rows.map((a) => ({
      eventId: String(a.audit_id),
      action: String(a.action),
      actorHandle: a.actor_handle,
      targetHandle: a.target_handle,
      details: a.details_json ?? {},
      createdAt: new Date(a.created_at).toISOString(),
    })),
  };
}

export async function addOrganizationMemberByIdentifier(params: {
  actorAccountId: string;
  companyCode: string;
  identifier: string;
  companyRole: CompanyRoleDto;
  teamName?: string;
  department?: string;
  jobTitle?: string;
  clientIp: string | null;
}): Promise<IamOrgMemberDto> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const org = await resolveCallerOrgMembership(iamPool, params.actorAccountId, params.companyCode);

  if (org.callerRole !== 'ADMIN_CORP' && org.callerRole !== 'LIDER_EQUIPO') {
    throw new IamPgServiceError(
      403,
      'IAM_ROLE_REQUIRED',
      'Solo Administradores o Líderes de Equipo pueden vincular integrantes a la empresa.'
    );
  }
  const targetRole = normalizeCompanyRole(params.companyRole);
  if (org.callerRole === 'LIDER_EQUIPO' && targetRole === 'ADMIN_CORP') {
    throw new IamPgServiceError(
      403,
      'IAM_PRIVILEGE_ESCALATION_DENIED',
      'Solo un Administrador Corporativo puede asignar el rol ADMIN_CORP.'
    );
  }

  const cleanIdent = params.identifier.trim().toLowerCase().replace(/^@+/, '');
  if (!cleanIdent) {
    throw new IamPgServiceError(422, 'IAM_INVALID_IDENTIFIER', 'Ingresá el @usuario o correo Sitto ID.');
  }

  const accRes = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    status: string;
    last_login_at: Date | null;
  }>(
    `SELECT sitto_account_id, handle, full_name, primary_email, status, last_login_at
     FROM iam_accounts
     WHERE (LOWER(handle) = $1 OR LOWER(primary_email) = $1)
       AND status = 'ACTIVE'
     LIMIT 1`,
    [cleanIdent]
  );

  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(
      404,
      'IAM_TARGET_NOT_FOUND',
      `No existe una cuenta Sitto ID activa para "${params.identifier}". Podés generar un token de invitación para que se registre.`
    );
  }

  const target = accRes.rows[0];
  const targetId = String(target.sitto_account_id);
  const teamName = params.teamName?.trim() || 'Operaciones';
  const department = params.department?.trim() || 'General';
  const jobTitle = params.jobTitle?.trim() || 'Integrante operativo';

  await iamPool.query(
    `INSERT INTO iam_organization_members (
       org_id, sitto_account_id, company_role, job_title, department, team_name, status, invited_by, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7, NOW())
     ON CONFLICT (org_id, sitto_account_id) DO UPDATE
     SET company_role = EXCLUDED.company_role,
         job_title = EXCLUDED.job_title,
         department = EXCLUDED.department,
         team_name = EXCLUDED.team_name,
         status = 'ACTIVE',
         updated_at = NOW()`,
    [org.orgId, targetId, targetRole, jobTitle, department, teamName, params.actorAccountId]
  );

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
     VALUES ($1, $2, $3, 'MEMBER_ADDED', $4::jsonb, $5::inet)`,
    [
      org.orgId,
      params.actorAccountId,
      targetId,
      JSON.stringify({ role: targetRole, teamName }),
      params.clientIp,
    ]
  );

  await syncErpUserForOrgMember({
    erpCompanyId: org.erpCompanyId,
    sittoAccountId: targetId,
    handle: String(target.handle),
    fullName: String(target.full_name),
    email: String(target.primary_email),
    companyRole: targetRole,
    isActive: true,
  });

  await iamPool
    .query<{ full_name: string; handle: string }>(
      `SELECT full_name, handle FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
      [params.actorAccountId]
    )
    .then((actorRes) => {
      const actor = actorRes.rows[0];
      return createWorkspaceNotifications({
        recipientAccountIds: [targetId],
        actorAccountId: params.actorAccountId,
        actorName: actor?.full_name ?? '',
        actorHandle: actor?.handle ?? '',
        eventType: 'WORKSPACE_ADDED',
        title: `Te agregaron al workspace ${org.legalName}`,
        body: `Rol asignado: ${targetRole} · Equipo: ${teamName}`,
        orgId: org.orgId,
      });
    })
    .catch(() => {});

  return {
    sittoAccountId: targetId,
    handle: String(target.handle),
    fullName: String(target.full_name),
    email: String(target.primary_email),
    companyRole: targetRole,
    jobTitle,
    department,
    teamName,
    status: 'ACTIVE',
    joinedAt: new Date().toISOString(),
    lastLoginAt: target.last_login_at ? new Date(target.last_login_at).toISOString() : null,
  };
}

export async function createDbOrganizationInvite(params: {
  actorAccountId: string;
  companyCode: string;
  presetRole: CompanyRoleDto;
  targetEmail?: string | null;
  targetHandle?: string | null;
  teamName?: string;
  maxUses?: number;
  ttlHours?: number;
  clientIp: string | null;
}): Promise<{ invite: IamOrgInviteDto; plainInviteToken: string }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const org = await resolveCallerOrgMembership(iamPool, params.actorAccountId, params.companyCode);

  if (org.callerRole !== 'ADMIN_CORP' && org.callerRole !== 'LIDER_EQUIPO') {
    throw new IamPgServiceError(403, 'IAM_ROLE_REQUIRED', 'Permisos insuficientes para crear invitaciones.');
  }
  const presetRole = normalizeCompanyRole(params.presetRole);
  if (org.callerRole === 'LIDER_EQUIPO' && presetRole === 'ADMIN_CORP') {
    throw new IamPgServiceError(
      403,
      'IAM_PRIVILEGE_ESCALATION_DENIED',
      'Solo un Administrador Corporativo puede invitar con rol ADMIN_CORP.'
    );
  }

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const randBytes = randomBytes(12);
  let rawSeg = '';
  for (let i = 0; i < randBytes.length; i += 1) {
    rawSeg += alphabet[randBytes[i] % alphabet.length];
  }
  const plainInviteToken = `SITTO-${rawSeg.slice(0, 4)}-${rawSeg.slice(4, 8)}-${rawSeg.slice(8, 12)}`;
  const tokenHash = await sha256Hex(plainInviteToken);
  const tokenHint = `${plainInviteToken.slice(0, 10)}...${plainInviteToken.slice(-4)}`;

  const inviteId = generateUuidV7();
  const ttlHours = Math.max(1, Math.min(720, Number(params.ttlHours ?? 72)));
  const maxUses = Math.max(1, Math.min(100, Number(params.maxUses ?? 5)));
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000).toISOString();
  const teamName = params.teamName?.trim() || 'Equipo Principal';
  const targetEmail = params.targetEmail?.trim().toLowerCase() || null;
  const targetHandle = params.targetHandle ? normalizeIamHandle(params.targetHandle) || null : null;

  await iamPool.query(
    `INSERT INTO iam_organization_invites (
       invite_id, org_id, token_hash_sha256, token_hint, target_email, target_handle,
       preset_role, team_name, max_uses, current_uses, status, expires_at, created_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 'PENDING', $10, $11)`,
    [
      inviteId,
      org.orgId,
      tokenHash,
      tokenHint,
      targetEmail,
      targetHandle,
      presetRole,
      teamName,
      maxUses,
      expiresAt,
      params.actorAccountId,
    ]
  );

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, action, details_json, ip_address)
     VALUES ($1, $2, 'INVITE_CREATED', $3::jsonb, $4::inet)`,
    [
      org.orgId,
      params.actorAccountId,
      JSON.stringify({ tokenHint, presetRole, teamName, maxUses }),
      params.clientIp,
    ]
  );

  return {
    plainInviteToken,
    invite: {
      inviteId,
      tokenHint,
      presetRole,
      teamName,
      targetEmail,
      targetHandle,
      maxUses,
      currentUses: 0,
      status: 'PENDING',
      expiresAt,
      createdAt: new Date().toISOString(),
    },
  };
}

export async function updateOrganizationMember(params: {
  actorAccountId: string;
  companyCode: string;
  targetAccountId: string;
  companyRole?: CompanyRoleDto;
  teamName?: string;
  department?: string;
  jobTitle?: string;
  status?: 'ACTIVE' | 'SUSPENDED';
  clientIp: string | null;
}): Promise<IamOrgMemberDto> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const client = await iamPool.connect();

  let updatedRow: IamOrgMemberDto;
  let erpCompanyId: number | null = null;
  let orgId = '';

  try {
    await client.query('BEGIN');
    const org = await resolveCallerOrgMembership(client, params.actorAccountId, params.companyCode);
    orgId = org.orgId;
    erpCompanyId = org.erpCompanyId;

    if (org.callerRole !== 'ADMIN_CORP' && org.callerRole !== 'LIDER_EQUIPO') {
      throw new IamPgServiceError(
        403,
        'IAM_ROLE_REQUIRED',
        'No tenés permisos para modificar roles o integrantes de esta empresa.'
      );
    }

    const targetRes = await client.query<{
      sitto_account_id: string;
      handle: string;
      full_name: string;
      primary_email: string;
      company_role: string;
      job_title: string;
      department: string;
      team_name: string;
      status: string;
      joined_at: Date;
      last_login_at: Date | null;
    }>(
      `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
              m.company_role, m.job_title, m.department, m.team_name, m.status,
              m.joined_at, a.last_login_at
       FROM iam_organization_members m
       JOIN iam_accounts a ON a.sitto_account_id = m.sitto_account_id
       WHERE m.org_id = $1 AND m.sitto_account_id = $2
       LIMIT 1
       FOR UPDATE OF m`,
      [orgId, params.targetAccountId]
    );

    if (targetRes.rows.length === 0) {
      throw new IamPgServiceError(404, 'IAM_MEMBER_NOT_FOUND', 'Integrante no encontrado en esta empresa.');
    }
    const existing = targetRes.rows[0];
    const currentRole = normalizeCompanyRole(existing.company_role);
    const nextRole = params.companyRole ? normalizeCompanyRole(params.companyRole) : currentRole;
    const nextStatus: 'ACTIVE' | 'SUSPENDED' =
      params.status ?? (existing.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE');

    if (params.actorAccountId === params.targetAccountId && nextRole !== currentRole) {
      if (org.callerRole !== 'ADMIN_CORP') {
        throw new IamPgServiceError(
          403,
          'IAM_SELF_ESCALATION_DENIED',
          'No podés modificar tu propio rol de acceso.'
        );
      }
    }

    if (org.callerRole === 'LIDER_EQUIPO') {
      if (currentRole === 'ADMIN_CORP' || nextRole === 'ADMIN_CORP') {
        throw new IamPgServiceError(
          403,
          'IAM_ADMIN_PROTECTED',
          'Solo un Administrador Corporativo puede gestionar cuentas ADMIN_CORP.'
        );
      }
    }

    const willStopBeingActiveAdmin =
      currentRole === 'ADMIN_CORP' &&
      existing.status === 'ACTIVE' &&
      (nextRole !== 'ADMIN_CORP' || nextStatus !== 'ACTIVE');

    if (willStopBeingActiveAdmin) {
      const adminCntRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM iam_organization_members
         WHERE org_id = $1 AND company_role = 'ADMIN_CORP' AND status = 'ACTIVE'`,
        [orgId]
      );
      if (Number(adminCntRes.rows[0]?.cnt ?? 0) <= 1) {
        throw new IamPgServiceError(
          409,
          'IAM_LAST_ADMIN_PROTECTED',
          'No podés degradar o suspender al último Administrador Corporativo activo de la empresa.'
        );
      }
    }

    const nextTeam = params.teamName?.trim() || existing.team_name;
    const nextDept = params.department?.trim() || existing.department;
    const nextTitle = params.jobTitle?.trim() || existing.job_title;

    await client.query(
      `UPDATE iam_organization_members
       SET company_role = $3,
           team_name = $4,
           department = $5,
           job_title = $6,
           status = $7,
           updated_at = NOW()
       WHERE org_id = $1 AND sitto_account_id = $2`,
      [orgId, params.targetAccountId, nextRole, nextTeam, nextDept, nextTitle, nextStatus]
    );

    await client.query(
      `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
       VALUES ($1, $2, $3, 'MEMBER_ROLE_OR_STATUS_UPDATED', $4::jsonb, $5::inet)`,
      [
        orgId,
        params.actorAccountId,
        params.targetAccountId,
        JSON.stringify({
          previousRole: currentRole,
          newRole: nextRole,
          previousStatus: existing.status,
          newStatus: nextStatus,
          teamName: nextTeam,
        }),
        params.clientIp,
      ]
    );

    await client.query('COMMIT');

    updatedRow = {
      sittoAccountId: String(existing.sitto_account_id),
      handle: String(existing.handle),
      fullName: String(existing.full_name),
      email: String(existing.primary_email),
      companyRole: nextRole,
      jobTitle: nextTitle,
      department: nextDept,
      teamName: nextTeam,
      status: nextStatus,
      joinedAt: new Date(existing.joined_at).toISOString(),
      lastLoginAt: existing.last_login_at ? new Date(existing.last_login_at).toISOString() : null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await syncErpUserForOrgMember({
    erpCompanyId,
    sittoAccountId: updatedRow.sittoAccountId,
    handle: updatedRow.handle,
    fullName: updatedRow.fullName,
    email: updatedRow.email,
    companyRole: updatedRow.companyRole,
    isActive: updatedRow.status === 'ACTIVE',
  });

  return updatedRow;
}

export async function removeOrganizationMember(params: {
  actorAccountId: string;
  companyCode: string;
  targetAccountId: string;
  clientIp: string | null;
}): Promise<void> {
  await ensureIamOrgSchema();
  const targetId = params.targetAccountId.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
    throw new IamPgServiceError(400, 'IAM_INVALID_MEMBER', 'Cuenta destino inválida.');
  }

  const iamPool = getIamPgPool();
  const client = await iamPool.connect();
  try {
    await client.query('BEGIN');
    const org = await resolveCallerOrgMembership(client, params.actorAccountId, params.companyCode);

    if (org.callerRole !== 'ADMIN_CORP' && org.callerRole !== 'LIDER_EQUIPO') {
      throw new IamPgServiceError(
        403,
        'IAM_ROLE_REQUIRED',
        'No tenés permisos para eliminar integrantes de este workspace.'
      );
    }

    const targetRes = await client.query<{
      sitto_account_id: string;
      company_role: string;
      status: string;
      handle: string;
    }>(
      `SELECT m.sitto_account_id, m.company_role, m.status, a.handle
       FROM iam_organization_members m
       JOIN iam_accounts a ON a.sitto_account_id = m.sitto_account_id
       WHERE m.org_id = $1 AND m.sitto_account_id = $2
       LIMIT 1
       FOR UPDATE OF m`,
      [org.orgId, targetId]
    );

    if (targetRes.rows.length === 0) {
      throw new IamPgServiceError(
        404,
        'IAM_MEMBER_NOT_FOUND',
        'El integrante no forma parte de este workspace.'
      );
    }

    const target = targetRes.rows[0];
    const targetRole = normalizeCompanyRole(target.company_role);

    if (org.callerRole === 'LIDER_EQUIPO' && targetRole === 'ADMIN_CORP') {
      throw new IamPgServiceError(
        403,
        'IAM_ADMIN_PROTECTED',
        'Solo un Administrador puede retirar a otro Administrador.'
      );
    }

    if (targetRole === 'ADMIN_CORP' && target.status === 'ACTIVE') {
      const adminCntRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM iam_organization_members
         WHERE org_id = $1 AND company_role = 'ADMIN_CORP' AND status = 'ACTIVE'`,
        [org.orgId]
      );
      if (Number(adminCntRes.rows[0]?.cnt ?? 0) <= 1) {
        throw new IamPgServiceError(
          409,
          'IAM_LAST_ADMIN_PROTECTED',
          'No podés retirar al último Administrador activo del workspace.'
        );
      }
    }

    await client.query(
      `DELETE FROM iam_organization_members
       WHERE org_id = $1 AND sitto_account_id = $2`,
      [org.orgId, targetId]
    );

    await client.query(
      `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
       VALUES ($1, $2, $3, 'ORG_MEMBER_REMOVED', $4::jsonb, $5::inet)`,
      [
        org.orgId,
        params.actorAccountId,
        targetId,
        JSON.stringify({ removedRole: targetRole, handle: target.handle }),
        params.clientIp,
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function revokeDbOrganizationInvite(params: {
  actorAccountId: string;
  companyCode: string;
  inviteId: string;
  clientIp: string | null;
}): Promise<void> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const org = await resolveCallerOrgMembership(iamPool, params.actorAccountId, params.companyCode);
  if (org.callerRole !== 'ADMIN_CORP' && org.callerRole !== 'LIDER_EQUIPO') {
    throw new IamPgServiceError(403, 'IAM_ROLE_REQUIRED', 'Permisos insuficientes para revocar invitaciones.');
  }

  const res = await iamPool.query(
    `UPDATE iam_organization_invites
     SET status = 'REVOKED'
     WHERE org_id = $1 AND invite_id = $2`,
    [org.orgId, params.inviteId]
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new IamPgServiceError(404, 'IAM_INVITE_NOT_FOUND', 'Invitación no encontrada.');
  }

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, action, details_json, ip_address)
     VALUES ($1, $2, 'INVITE_REVOKED', $3::jsonb, $4::inet)`,
    [org.orgId, params.actorAccountId, JSON.stringify({ inviteId: params.inviteId }), params.clientIp]
  );
}

// ----------------------------------------------------------------------------
// PERFIL PÚBLICO Y PRIVADO SITTO ID (HU 6)
// ----------------------------------------------------------------------------

export interface IamProfilePrivacySettings {
  showEmailInProjects: boolean;
  showZoneInProjects: boolean;
  showScheduleInProjects: boolean;
  showBioInDirectory: boolean;
}

export interface IamMyFullProfileDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  bio: string;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
  skills: string[];
  phonePrivate: string | null;
  privacySettings: IamProfilePrivacySettings;
  updatedAt: string;
}

export interface IamPublicProfileDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  especialidad: string;
  area: string;
  skills: string[];
  email: string | null;
  zonaPreferida: ZonaDto | null;
  horarioHabitual: string | null;
}

const DEFAULT_PRIVACY_SETTINGS: IamProfilePrivacySettings = {
  showEmailInProjects: false,
  showZoneInProjects: false,
  showScheduleInProjects: false,
  showBioInDirectory: true,
};

function normalizePrivacySettings(
  raw?: Partial<IamProfilePrivacySettings> | null
): IamProfilePrivacySettings {
  return {
    showEmailInProjects:
      raw?.showEmailInProjects !== undefined
        ? Boolean(raw.showEmailInProjects)
        : DEFAULT_PRIVACY_SETTINGS.showEmailInProjects,
    showZoneInProjects:
      raw?.showZoneInProjects !== undefined
        ? Boolean(raw.showZoneInProjects)
        : DEFAULT_PRIVACY_SETTINGS.showZoneInProjects,
    showScheduleInProjects:
      raw?.showScheduleInProjects !== undefined
        ? Boolean(raw.showScheduleInProjects)
        : DEFAULT_PRIVACY_SETTINGS.showScheduleInProjects,
    showBioInDirectory:
      raw?.showBioInDirectory !== undefined
        ? Boolean(raw.showBioInDirectory)
        : DEFAULT_PRIVACY_SETTINGS.showBioInDirectory,
  };
}

function normalizeSkills(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 40);
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

const SAFE_IAM_AVATAR_DATA_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function sanitizeBrandColor(raw: string | null | undefined): string {
  if (!raw) return '#6E8B14';
  const trimmed = raw.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed) ? trimmed : '#6E8B14';
}

function sanitizeAvatarUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  ) {
    return trimmed.slice(0, 1000);
  }
  if (trimmed.length <= 120_000 && SAFE_IAM_AVATAR_DATA_RE.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export async function getMyFullProfile(
  sittoAccountId: string
): Promise<IamMyFullProfileDto> {
  await ensureIamOrgSchema();
  const res = await getIamPgPool().query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    acc_avatar_url: string | null;
    prof_avatar_url: string | null;
    bio: string | null;
    especialidad: string | null;
    area: string | null;
    equipo_nombre: string | null;
    zona_preferida: string | null;
    horario_habitual: string | null;
    skills_json: unknown;
    phone_private: string | null;
    privacy_settings_json: Partial<IamProfilePrivacySettings> | null;
    updated_at: Date | null;
  }>(
    `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.avatar_url AS acc_avatar_url,
            p.avatar_url AS prof_avatar_url, p.bio, p.especialidad, p.area,
            p.equipo_nombre, p.zona_preferida, p.horario_habitual,
            p.skills_json, p.phone_private, p.privacy_settings_json, p.updated_at
     FROM iam_accounts a
     LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
     WHERE a.sitto_account_id = $1 AND a.status = 'ACTIVE'
     LIMIT 1`,
    [sittoAccountId]
  );

  if (res.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta Sitto ID no encontrada.');
  }

  const r = res.rows[0];
  return {
    sittoAccountId: String(r.sitto_account_id),
    handle: String(r.handle),
    fullName: String(r.full_name),
    email: String(r.primary_email),
    avatarUrl: r.prof_avatar_url ?? r.acc_avatar_url ?? null,
    bio: r.bio ?? '',
    especialidad: r.especialidad ?? 'Integrante operativo',
    area: r.area ?? 'Operaciones',
    equipoNombre: r.equipo_nombre ?? 'Equipo Principal',
    zonaPreferida: normalizeZona(r.zona_preferida),
    horarioHabitual: r.horario_habitual ?? '08:00 a 17:00',
    skills: normalizeSkills(r.skills_json),
    phonePrivate: r.phone_private ?? null,
    privacySettings: normalizePrivacySettings(r.privacy_settings_json),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function updateMyProfile(params: {
  sittoAccountId: string;
  fullName?: string;
  avatarUrl?: string | null;
  bio?: string;
  especialidad?: string;
  area?: string;
  equipoNombre?: string;
  zonaPreferida?: ZonaDto;
  horarioHabitual?: string;
  skills?: string[];
  phonePrivate?: string | null;
  privacySettings?: Partial<IamProfilePrivacySettings>;
  clientIp?: string | null;
  userAgent?: string;
}): Promise<IamMyFullProfileDto> {
  await ensureIamOrgSchema();
  const current = await getMyFullProfile(params.sittoAccountId);

  const nextFullName =
    params.fullName !== undefined ? params.fullName.trim() : current.fullName;
  if (nextFullName.length < 2) {
    throw new IamPgServiceError(
      422,
      'IAM_INVALID_NAME',
      'El nombre completo debe tener al menos 2 caracteres.'
    );
  }

  let rawAvatarInput = params.avatarUrl;
  if (
    typeof rawAvatarInput === 'string' &&
    rawAvatarInput.trim().startsWith('data:image/') &&
    rawAvatarInput.trim().length > 60_000
  ) {
    const opt = await optimizeAvatarDataUrlServer(rawAvatarInput.trim());
    rawAvatarInput = opt.dataUrl;
  }

  const nextAvatar =
    rawAvatarInput !== undefined ? sanitizeAvatarUrl(rawAvatarInput) : current.avatarUrl;
  const nextBio =
    params.bio !== undefined ? params.bio.trim().slice(0, 400) : current.bio;
  const nextEspecialidad =
    params.especialidad !== undefined
      ? params.especialidad.trim().slice(0, 110) || current.especialidad
      : current.especialidad;
  const nextArea =
    params.area !== undefined
      ? params.area.trim().slice(0, 110) || current.area
      : current.area;
  const nextEquipo =
    params.equipoNombre !== undefined
      ? params.equipoNombre.trim().slice(0, 110) || current.equipoNombre
      : current.equipoNombre;
  const nextZona =
    params.zonaPreferida !== undefined
      ? normalizeZona(params.zonaPreferida)
      : current.zonaPreferida;
  const nextHorario =
    params.horarioHabitual !== undefined
      ? params.horarioHabitual.trim().slice(0, 60) || current.horarioHabitual
      : current.horarioHabitual;
  const nextSkills =
    params.skills !== undefined ? normalizeSkills(params.skills) : current.skills;
  const nextPhone =
    params.phonePrivate !== undefined
      ? params.phonePrivate?.trim().slice(0, 40) || null
      : current.phonePrivate;
  const nextPrivacy = normalizePrivacySettings({
    ...current.privacySettings,
    ...(params.privacySettings ?? {}),
  });

  const pool = getIamPgPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE iam_accounts
       SET full_name = $2,
           avatar_url = $3,
           updated_at = NOW()
       WHERE sitto_account_id = $1`,
      [params.sittoAccountId, nextFullName, nextAvatar]
    );

    await client.query(
      `INSERT INTO iam_account_profiles (
         sitto_account_id, especialidad, area, equipo_nombre, zona_preferida,
         horario_habitual, avatar_url, bio, skills_json, phone_private,
         privacy_settings_json, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9::jsonb, $10,
         $11::jsonb, NOW()
       )
       ON CONFLICT (sitto_account_id) DO UPDATE
       SET especialidad = EXCLUDED.especialidad,
           area = EXCLUDED.area,
           equipo_nombre = EXCLUDED.equipo_nombre,
           zona_preferida = EXCLUDED.zona_preferida,
           horario_habitual = EXCLUDED.horario_habitual,
           avatar_url = EXCLUDED.avatar_url,
           bio = EXCLUDED.bio,
           skills_json = EXCLUDED.skills_json,
           phone_private = EXCLUDED.phone_private,
           privacy_settings_json = EXCLUDED.privacy_settings_json,
           updated_at = NOW()`,
      [
        params.sittoAccountId,
        nextEspecialidad,
        nextArea,
        nextEquipo,
        nextZona,
        nextHorario,
        nextAvatar,
        nextBio,
        JSON.stringify(nextSkills),
        nextPhone,
        JSON.stringify(nextPrivacy),
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return getMyFullProfile(params.sittoAccountId);
}

export async function getPublicProfileByHandle(
  handleRaw: string
): Promise<IamPublicProfileDto> {
  await ensureIamOrgSchema();
  const cleanHandle = normalizeIamHandle(handleRaw);
  if (!cleanHandle) {
    throw new IamPgServiceError(404, 'IAM_PROFILE_NOT_FOUND', 'Perfil Sitto ID no encontrado.');
  }

  const res = await getIamPgPool().query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    acc_avatar_url: string | null;
    prof_avatar_url: string | null;
    bio: string | null;
    especialidad: string | null;
    area: string | null;
    zona_preferida: string | null;
    horario_habitual: string | null;
    skills_json: unknown;
    privacy_settings_json: Partial<IamProfilePrivacySettings> | null;
  }>(
    `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.avatar_url AS acc_avatar_url,
            p.avatar_url AS prof_avatar_url, p.bio, p.especialidad, p.area,
            p.zona_preferida, p.horario_habitual, p.skills_json, p.privacy_settings_json
     FROM iam_accounts a
     LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
     WHERE LOWER(a.handle) = $1 AND a.status = 'ACTIVE'
     LIMIT 1`,
    [cleanHandle]
  );

  if (res.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_PROFILE_NOT_FOUND', 'Perfil Sitto ID no encontrado.');
  }

  const r = res.rows[0];
  const privacy = normalizePrivacySettings(r.privacy_settings_json);

  // Nunca retornar phonePrivate ni privacySettings en el endpoint público
  return {
    sittoAccountId: String(r.sitto_account_id),
    handle: String(r.handle),
    fullName: String(r.full_name),
    avatarUrl: r.prof_avatar_url ?? r.acc_avatar_url ?? null,
    bio: privacy.showBioInDirectory ? r.bio ?? '' : null,
    especialidad: r.especialidad ?? 'Integrante operativo',
    area: r.area ?? 'Operaciones',
    skills: normalizeSkills(r.skills_json),
    email: privacy.showEmailInProjects ? String(r.primary_email) : null,
    zonaPreferida: privacy.showZoneInProjects ? normalizeZona(r.zona_preferida) : null,
    horarioHabitual: privacy.showScheduleInProjects ? r.horario_habitual ?? '08:00 a 17:00' : null,
  };
}

// ----------------------------------------------------------------------------
// ARQUITECTURA DE CUENTA & WORKSPACES ESTILO PLANE (CONTEXTO, INVITES, SESIONES)
// ----------------------------------------------------------------------------

export interface IamPendingOrgInviteDto {
  inviteId: string;
  orgId: string;
  orgSlug: string;
  orgName: string;
  presetRole: CompanyRoleDto;
  teamName: string;
  tokenHint: string;
  invitedByHandle: string | null;
  invitedByName: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface IamActiveSessionDto {
  sessionId: string;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface IamAccountWorkspaceContextDto {
  account: IamAccountDto;
  activeOrgId: string | null;
  preferences: Record<string, unknown>;
  workspaces: IamCompanySummaryDto[];
  pendingInvitesCount: number;
  activeSessionsCount: number;
}

const VALID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getAccountWorkspaceContext(params: {
  sittoAccountId: string;
  currentSessionId?: string;
}): Promise<IamAccountWorkspaceContextDto> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();

  const accRes = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    mfa_enabled: boolean;
    last_login_at: Date | null;
    active_org_id: string | null;
    account_preferences_json: Record<string, unknown> | null;
  }>(
    `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.mfa_enabled, a.last_login_at,
            p.active_org_id, p.account_preferences_json
     FROM iam_accounts a
     LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
     WHERE a.sitto_account_id = $1 AND a.status = 'ACTIVE'
     LIMIT 1`,
    [params.sittoAccountId]
  );

  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta Sitto ID no encontrada.');
  }

  const accRow = accRes.rows[0];
  const profile = await loadAccountProfile(params.sittoAccountId);
  const accountDto: IamAccountDto = {
    sittoAccountId: String(accRow.sitto_account_id),
    handle: String(accRow.handle),
    fullName: String(accRow.full_name),
    email: String(accRow.primary_email),
    ...profile,
    mfaEnabled: Boolean(accRow.mfa_enabled),
    lastLoginAt: accRow.last_login_at ? new Date(accRow.last_login_at).toISOString() : null,
  };

  const { companies } = await syncAndLoadAccountOrgs(params.sittoAccountId, accountDto);
  const storedActiveOrgId = accRow.active_org_id ? String(accRow.active_org_id) : null;
  const prefScope =
    accRow.account_preferences_json &&
    typeof accRow.account_preferences_json.workspaceScope === 'string'
      ? accRow.account_preferences_json.workspaceScope
      : null;
  const activeOrgId =
    prefScope === 'ALL' || prefScope === 'PERSONAL'
      ? null
      : storedActiveOrgId && companies.some((c) => c.orgId === storedActiveOrgId)
        ? storedActiveOrgId
        : companies[0]?.orgId ?? null;

  const [invCntRes, sessCntRes] = await Promise.all([
    iamPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM iam_organization_invites i
       JOIN iam_organizations o ON o.org_id = i.org_id AND o.status = 'ACTIVE'
       WHERE i.status = 'PENDING'
         AND i.expires_at > NOW()
         AND i.current_uses < i.max_uses
         AND (
           LOWER(COALESCE(i.target_email, '')) = LOWER($1)
           OR LOWER(COALESCE(i.target_handle, '')) = LOWER($2)
         )`,
      [String(accRow.primary_email), String(accRow.handle)]
    ),
    iamPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
       FROM iam_sessions
       WHERE sitto_account_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
      [params.sittoAccountId]
    ),
  ]);

  return {
    account: accountDto,
    activeOrgId,
    preferences:
      accRow.account_preferences_json && typeof accRow.account_preferences_json === 'object'
        ? accRow.account_preferences_json
        : {},
    workspaces: companies,
    pendingInvitesCount: Number(invCntRes.rows[0]?.cnt ?? 0),
    activeSessionsCount: Number(sessCntRes.rows[0]?.cnt ?? 1),
  };
}

export async function updateAccountWorkspaceContext(params: {
  sittoAccountId: string;
  activeOrgId?: string | null;
  preferences?: Record<string, unknown>;
}): Promise<IamAccountWorkspaceContextDto> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();

  let cleanActiveOrgId: string | null | undefined = params.activeOrgId;
  if (cleanActiveOrgId !== undefined && cleanActiveOrgId !== null) {
    if (!VALID_UUID_RE.test(cleanActiveOrgId)) {
      throw new IamPgServiceError(400, 'IAM_INVALID_ORG_ID', 'ID de organización inválido.');
    }
    const memRes = await iamPool.query(
      `SELECT 1 FROM iam_organization_members
       WHERE org_id = $1 AND sitto_account_id = $2 AND status = 'ACTIVE'
       LIMIT 1`,
      [cleanActiveOrgId, params.sittoAccountId]
    );
    if (memRes.rows.length === 0) {
      throw new IamPgServiceError(
        403,
        'IAM_NOT_ORG_MEMBER',
        'No pertenecés a la organización seleccionada.'
      );
    }
  }

  await iamPool.query(
    `INSERT INTO iam_account_profiles (sitto_account_id, active_org_id, account_preferences_json, updated_at)
     VALUES ($1, $2, COALESCE($3::jsonb, '{}'::jsonb), NOW())
     ON CONFLICT (sitto_account_id) DO UPDATE
     SET active_org_id = CASE WHEN $4::boolean THEN $2 ELSE iam_account_profiles.active_org_id END,
         account_preferences_json = CASE
           WHEN $3::jsonb IS NOT NULL THEN COALESCE(iam_account_profiles.account_preferences_json, '{}'::jsonb) || $3::jsonb
           ELSE iam_account_profiles.account_preferences_json
         END,
         updated_at = NOW()`,
    [
      params.sittoAccountId,
      cleanActiveOrgId ?? null,
      params.preferences ? JSON.stringify(params.preferences) : null,
      params.activeOrgId !== undefined,
    ]
  );

  return getAccountWorkspaceContext({ sittoAccountId: params.sittoAccountId });
}

export async function updateDbOrganization(params: {
  actorAccountId: string;
  orgId: string;
  legalName?: string;
  orgSlug?: string;
  organizationSize?: string;
  timezoneIana?: string;
  sectorPy?: string;
  taxId?: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
  clientIp: string | null;
}): Promise<IamCompanySummaryDto> {
  await ensureIamOrgSchema();
  if (!VALID_UUID_RE.test(params.orgId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_ORG_ID', 'ID de organización inválido.');
  }

  const iamPool = getIamPgPool();
  const memRes = await iamPool.query<{
    company_role: string;
    team_name: string;
    org_slug: string;
    legal_name: string;
    organization_size: string | null;
    timezone_iana: string | null;
    sector_py: string;
    tax_id: string | null;
    logo_url: string | null;
    brand_color: string | null;
    erp_company_id: number | null;
  }>(
    `SELECT m.company_role, m.team_name, o.org_slug, o.legal_name,
            o.organization_size, o.timezone_iana, o.sector_py, o.tax_id,
            o.logo_url, o.brand_color, o.erp_company_id
     FROM iam_organization_members m
     JOIN iam_organizations o ON o.org_id = m.org_id
     WHERE m.org_id = $1 AND m.sitto_account_id = $2 AND m.status = 'ACTIVE' AND o.status = 'ACTIVE'
     LIMIT 1`,
    [params.orgId, params.actorAccountId]
  );

  if (memRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ORG_NOT_FOUND', 'Organización no encontrada.');
  }
  const current = memRes.rows[0];
  const callerRole = normalizeCompanyRole(current.company_role);
  if (callerRole !== 'ADMIN_CORP' && callerRole !== 'LIDER_EQUIPO') {
    throw new IamPgServiceError(
      403,
      'IAM_FORBIDDEN_ORG_UPDATE',
      'Solo administradores o líderes pueden modificar los ajustes de la organización.'
    );
  }

  const nextLegalName = params.legalName?.trim() || current.legal_name;
  const nextSlug = params.orgSlug?.trim() ? slugifyOrgCode(params.orgSlug) : current.org_slug;
  const nextSize = params.organizationSize?.trim() || current.organization_size || '1-10';
  const nextTz = params.timezoneIana?.trim() || current.timezone_iana || 'America/Asuncion';
  const nextSector = params.sectorPy?.trim() || current.sector_py;
  const nextTaxId = params.taxId !== undefined ? params.taxId?.trim() || null : current.tax_id;
  const nextLogo =
    params.logoUrl !== undefined ? sanitizeAvatarUrl(params.logoUrl) : current.logo_url;
  const nextBrandColor =
    params.brandColor !== undefined
      ? sanitizeBrandColor(params.brandColor)
      : sanitizeBrandColor(current.brand_color);

  const updRes = await iamPool.query<{
    org_id: string;
    org_slug: string;
    legal_name: string;
    tax_id: string | null;
    sector_py: string;
    organization_size: string;
    timezone_iana: string;
    logo_url: string | null;
    brand_color: string | null;
    erp_company_id: number | null;
  }>(
    `UPDATE iam_organizations
     SET legal_name = $2,
         org_slug = $3,
         organization_size = $4,
         timezone_iana = $5,
         sector_py = $6,
         tax_id = $7,
         logo_url = $8,
         brand_color = $9,
         updated_at = NOW()
     WHERE org_id = $1
     RETURNING org_id, org_slug, legal_name, tax_id, sector_py,
               organization_size, timezone_iana, logo_url, brand_color, erp_company_id`,
    [
      params.orgId,
      nextLegalName,
      nextSlug,
      nextSize,
      nextTz,
      nextSector,
      nextTaxId,
      nextLogo,
      nextBrandColor,
    ]
  );

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, action, details_json, ip_address)
     VALUES ($1, $2, 'ORGANIZATION_UPDATED', $3::jsonb, $4::inet)`,
    [
      params.orgId,
      params.actorAccountId,
      JSON.stringify({
        legalName: nextLegalName,
        organizationSize: nextSize,
        timezoneIana: nextTz,
        brandColor: nextBrandColor,
      }),
      params.clientIp,
    ]
  );

  const row = updRes.rows[0];
  return {
    orgId: String(row.org_id),
    companyId: row.erp_company_id != null ? Number(row.erp_company_id) : undefined,
    companyCode: String(row.org_slug),
    legalName: String(row.legal_name),
    taxId: row.tax_id,
    sectorPy: row.sector_py,
    organizationSize: row.organization_size,
    timezoneIana: row.timezone_iana,
    logoUrl: row.logo_url,
    brandColor: sanitizeBrandColor(row.brand_color),
    roleInCompany: callerRole,
    teamName: current.team_name,
    memberStatus: 'ACTIVE',
  };
}

export async function listMyPendingOrgInvites(params: {
  sittoAccountId: string;
}): Promise<IamPendingOrgInviteDto[]> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{ primary_email: string; handle: string }>(
    `SELECT primary_email, handle FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) return [];
  const { primary_email, handle } = accRes.rows[0];

  const res = await iamPool.query<{
    invite_id: string;
    org_id: string;
    org_slug: string;
    legal_name: string;
    preset_role: string;
    team_name: string;
    token_hint: string;
    invited_by_handle: string | null;
    invited_by_name: string | null;
    expires_at: Date;
    created_at: Date;
  }>(
    `SELECT i.invite_id, i.org_id, o.org_slug, o.legal_name, i.preset_role,
            i.team_name, i.token_hint, a.handle AS invited_by_handle,
            a.full_name AS invited_by_name, i.expires_at, i.created_at
     FROM iam_organization_invites i
     JOIN iam_organizations o ON o.org_id = i.org_id AND o.status = 'ACTIVE'
     LEFT JOIN iam_accounts a ON a.sitto_account_id = i.created_by
     WHERE i.status = 'PENDING'
       AND i.expires_at > NOW()
       AND i.current_uses < i.max_uses
       AND (
         LOWER(COALESCE(i.target_email, '')) = LOWER($1)
         OR LOWER(COALESCE(i.target_handle, '')) = LOWER($2)
       )
     ORDER BY i.created_at DESC
     LIMIT 50`,
    [primary_email, handle]
  );

  return res.rows.map((r) => ({
    inviteId: String(r.invite_id),
    orgId: String(r.org_id),
    orgSlug: String(r.org_slug),
    orgName: String(r.legal_name),
    presetRole: normalizeCompanyRole(r.preset_role),
    teamName: String(r.team_name),
    tokenHint: String(r.token_hint),
    invitedByHandle: r.invited_by_handle,
    invitedByName: r.invited_by_name,
    expiresAt: new Date(r.expires_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function respondToOrgInvite(params: {
  sittoAccountId: string;
  inviteId: string;
  decision: 'ACCEPT' | 'DECLINE';
  clientIp: string | null;
}): Promise<{ status: 'ACCEPTED' | 'DECLINED'; orgId: string; orgName: string }> {
  await ensureIamOrgSchema();
  if (!VALID_UUID_RE.test(params.inviteId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_INVITE_ID', 'ID de invitación inválido.');
  }
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    handle: string;
    full_name: string;
    primary_email: string;
  }>(
    `SELECT handle, full_name, primary_email FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
  }
  const acc = accRes.rows[0];

  const invRes = await iamPool.query<{
    invite_id: string;
    org_id: string;
    legal_name: string;
    erp_company_id: number | null;
    preset_role: string;
    team_name: string;
    target_email: string | null;
    target_handle: string | null;
    max_uses: number;
    current_uses: number;
    status: string;
    expires_at: Date;
  }>(
    `SELECT i.invite_id, i.org_id, o.legal_name, o.erp_company_id, i.preset_role,
            i.team_name, i.target_email, i.target_handle, i.max_uses, i.current_uses,
            i.status, i.expires_at
     FROM iam_organization_invites i
     JOIN iam_organizations o ON o.org_id = i.org_id AND o.status = 'ACTIVE'
     WHERE i.invite_id = $1
     LIMIT 1`,
    [params.inviteId]
  );
  if (invRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_INVITE_NOT_FOUND', 'Invitación no encontrada.');
  }
  const inv = invRes.rows[0];
  if (inv.status !== 'PENDING' || new Date(inv.expires_at).getTime() <= Date.now()) {
    throw new IamPgServiceError(409, 'IAM_INVITE_EXPIRED', 'La invitación ya no está disponible.');
  }
  const targetMatch =
    (inv.target_email && inv.target_email.toLowerCase() === acc.primary_email.toLowerCase()) ||
    (inv.target_handle && inv.target_handle.toLowerCase() === acc.handle.toLowerCase());
  if (!targetMatch) {
    throw new IamPgServiceError(403, 'IAM_INVITE_FORBIDDEN', 'Esta invitación no corresponde a tu cuenta.');
  }

  if (params.decision === 'DECLINE') {
    await iamPool.query(`UPDATE iam_organization_invites SET status = 'DECLINED' WHERE invite_id = $1`, [
      inv.invite_id,
    ]);
    return { status: 'DECLINED', orgId: String(inv.org_id), orgName: String(inv.legal_name) };
  }

  const nextUses = Number(inv.current_uses) + 1;
  const nextStatus = nextUses >= Number(inv.max_uses) ? 'REDEEMED' : 'PENDING';
  const role = normalizeCompanyRole(inv.preset_role);

  await iamPool.query(
    `INSERT INTO iam_organization_members (org_id, sitto_account_id, company_role, team_name, status)
     VALUES ($1, $2, $3, $4, 'ACTIVE')
     ON CONFLICT (org_id, sitto_account_id) DO UPDATE
     SET company_role = EXCLUDED.company_role,
         team_name = EXCLUDED.team_name,
         status = 'ACTIVE',
         updated_at = NOW()`,
    [inv.org_id, params.sittoAccountId, role, inv.team_name]
  );

  await iamPool.query(
    `UPDATE iam_organization_invites SET current_uses = $2, status = $3 WHERE invite_id = $1`,
    [inv.invite_id, nextUses, nextStatus]
  );

  await syncErpUserForOrgMember({
    erpCompanyId: inv.erp_company_id,
    sittoAccountId: params.sittoAccountId,
    handle: acc.handle,
    fullName: acc.full_name,
    email: acc.primary_email,
    companyRole: role,
    isActive: true,
  });

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
     VALUES ($1, $2, $2, 'INVITE_ACCEPTED', $3::jsonb, $4::inet)`,
    [inv.org_id, params.sittoAccountId, JSON.stringify({ role }), params.clientIp]
  );

  return { status: 'ACCEPTED', orgId: String(inv.org_id), orgName: String(inv.legal_name) };
}

export async function redeemOrgInviteByToken(params: {
  sittoAccountId: string;
  rawToken: string;
  clientIp: string | null;
}): Promise<{ orgId: string; orgName: string; role: CompanyRoleDto }> {
  await ensureIamOrgSchema();
  const cleanTok = (params.rawToken ?? '').trim();
  if (!cleanTok) {
    throw new IamPgServiceError(400, 'IAM_INVALID_INVITE_TOKEN', 'Ingresá un código de invitación válido.');
  }
  const tokHash = await sha256Hex(cleanTok.toUpperCase());
  const iamPool = getIamPgPool();

  const invRes = await iamPool.query<{
    invite_id: string;
    org_id: string;
    legal_name: string;
    erp_company_id: number | null;
    preset_role: string;
    team_name: string;
    max_uses: number;
    current_uses: number;
    status: string;
    expires_at: Date;
  }>(
    `SELECT i.invite_id, i.org_id, o.legal_name, o.erp_company_id, i.preset_role,
            i.team_name, i.max_uses, i.current_uses, i.status, i.expires_at
     FROM iam_organization_invites i
     JOIN iam_organizations o ON o.org_id = i.org_id AND o.status = 'ACTIVE'
     WHERE i.token_hash_sha256 = $1
     LIMIT 1`,
    [tokHash]
  );
  if (invRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_INVITE_NOT_FOUND', 'Código de invitación no encontrado.');
  }
  const inv = invRes.rows[0];
  if (
    inv.status !== 'PENDING' ||
    new Date(inv.expires_at).getTime() <= Date.now() ||
    inv.current_uses >= inv.max_uses
  ) {
    throw new IamPgServiceError(409, 'IAM_INVITE_EXPIRED', 'El código de invitación expiró o alcanzó su límite.');
  }

  const accRes = await iamPool.query<{ handle: string; full_name: string; primary_email: string }>(
    `SELECT handle, full_name, primary_email FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
  }
  const acc = accRes.rows[0];
  const role = normalizeCompanyRole(inv.preset_role);
  const nextUses = Number(inv.current_uses) + 1;
  const nextStatus = nextUses >= Number(inv.max_uses) ? 'REDEEMED' : 'PENDING';

  await iamPool.query(
    `INSERT INTO iam_organization_members (org_id, sitto_account_id, company_role, team_name, status)
     VALUES ($1, $2, $3, $4, 'ACTIVE')
     ON CONFLICT (org_id, sitto_account_id) DO UPDATE
     SET company_role = EXCLUDED.company_role,
         team_name = EXCLUDED.team_name,
         status = 'ACTIVE',
         updated_at = NOW()`,
    [inv.org_id, params.sittoAccountId, role, inv.team_name]
  );

  await iamPool.query(
    `UPDATE iam_organization_invites SET current_uses = $2, status = $3 WHERE invite_id = $1`,
    [inv.invite_id, nextUses, nextStatus]
  );

  await syncErpUserForOrgMember({
    erpCompanyId: inv.erp_company_id,
    sittoAccountId: params.sittoAccountId,
    handle: acc.handle,
    fullName: acc.full_name,
    email: acc.primary_email,
    companyRole: role,
    isActive: true,
  });

  await iamPool.query(
    `INSERT INTO iam_org_audit_log (org_id, actor_account_id, target_account_id, action, details_json, ip_address)
     VALUES ($1, $2, $2, 'INVITE_REDEEMED_BY_TOKEN', $3::jsonb, $4::inet)`,
    [inv.org_id, params.sittoAccountId, JSON.stringify({ role }), params.clientIp]
  );

  return { orgId: String(inv.org_id), orgName: String(inv.legal_name), role };
}

export async function listMyActiveSessions(params: {
  sittoAccountId: string;
  currentSessionId?: string;
}): Promise<IamActiveSessionDto[]> {
  await ensureIamOrgSchema();
  const res = await getIamPgPool().query<{
    session_id: string;
    ip_address: string | null;
    user_agent: string | null;
    expires_at: Date;
    created_at: Date;
  }>(
    `SELECT session_id, ip_address::text, user_agent, expires_at, created_at
     FROM iam_sessions
     WHERE sitto_account_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
     ORDER BY created_at DESC
     LIMIT 30`,
    [params.sittoAccountId]
  );

  return res.rows.map((r) => ({
    sessionId: String(r.session_id),
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    userAgent: r.user_agent ?? null,
    isCurrent: Boolean(params.currentSessionId && String(r.session_id) === params.currentSessionId),
    expiresAt: new Date(r.expires_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function revokeMySessions(params: {
  sittoAccountId: string;
  currentSessionId?: string;
  sessionId?: string;
  revokeOthers?: boolean;
}): Promise<{ revokedCount: number }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  if (params.revokeOthers) {
    const res = params.currentSessionId
      ? await iamPool.query(
          `UPDATE iam_sessions SET revoked_at = NOW()
           WHERE sitto_account_id = $1 AND session_id <> $2 AND revoked_at IS NULL`,
          [params.sittoAccountId, params.currentSessionId]
        )
      : await iamPool.query(
          `UPDATE iam_sessions SET revoked_at = NOW()
           WHERE sitto_account_id = $1 AND revoked_at IS NULL`,
          [params.sittoAccountId]
        );
    return { revokedCount: res.rowCount ?? 0 };
  }

  if (!VALID_UUID_RE.test(params.sessionId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_SESSION_ID', 'ID de sesión inválido.');
  }
  const res = await iamPool.query(
    `UPDATE iam_sessions SET revoked_at = NOW()
     WHERE session_id = $1 AND sitto_account_id = $2 AND revoked_at IS NULL`,
    [params.sessionId, params.sittoAccountId]
  );
  return { revokedCount: res.rowCount ?? 0 };
}

export function iamPgErrorResponse(err: unknown): NextResponse {
  if (err instanceof IamPgServiceError) {
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (err.retryAfterSec) {
      headers['Retry-After'] = String(err.retryAfterSec);
    }
    return NextResponse.json(
      {
        ok: false,
        code: err.code,
        error: err.message,
      },
      {
        status: err.statusCode,
        headers,
      }
    );
  }

  console.error('[iam-postgres] Error inesperado:', err);
  return NextResponse.json(
    {
      ok: false,
      code: 'IAM_PG_ERROR',
      error: 'Error interno al procesar identidad en Sitto ID.',
    },
    {
      status: 500,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}

/**
 * Elimina definitivamente un Workspace (organización). Solo `ADMIN_CORP` y con
 * confirmación escribiendo el nombre exacto. Purga primero los datos de
 * Workspaces (proyectos, equipos, iniciativas, tableros, suscripciones/asientos)
 * y luego la organización con sus membresías e invitaciones (CASCADE).
 */
export async function deleteDbOrganization(params: {
  actorAccountId: string;
  orgId: string;
  confirmName: string;
  clientIp: string | null;
  userAgent?: string;
}): Promise<{ deleted: true; orgId: string; legalName: string; companyCode: string }> {
  await ensureIamOrgSchema();
  if (!VALID_UUID_RE.test(params.orgId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_ORG_ID', 'ID de organización inválido.');
  }

  const iamPool = getIamPgPool();
  const memRes = await iamPool.query<{
    company_role: string;
    org_slug: string;
    legal_name: string;
    erp_company_id: number | null;
  }>(
    `SELECT m.company_role, o.org_slug, o.legal_name, o.erp_company_id
       FROM iam_organization_members m
       JOIN iam_organizations o ON o.org_id = m.org_id
      WHERE m.org_id = $1 AND m.sitto_account_id = $2 AND m.status = 'ACTIVE'
      LIMIT 1`,
    [params.orgId, params.actorAccountId]
  );
  if (memRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ORG_NOT_FOUND', 'Workspace no encontrado.');
  }
  const current = memRes.rows[0];
  if (normalizeCompanyRole(current.company_role) !== 'ADMIN_CORP') {
    throw new IamPgServiceError(
      403,
      'IAM_FORBIDDEN_ORG_DELETE',
      'Solo un administrador del Workspace puede eliminarlo.'
    );
  }
  const typed = String(params.confirmName ?? '').trim().toLowerCase();
  if (!typed || typed !== current.legal_name.trim().toLowerCase()) {
    throw new IamPgServiceError(
      422,
      'IAM_CONFIRM_NAME_MISMATCH',
      'El nombre escrito no coincide con el del Workspace.'
    );
  }
  if (current.erp_company_id != null) {
    throw new IamPgServiceError(
      409,
      'IAM_ORG_HAS_ERP',
      'Este Workspace está vinculado a una empresa de Sitto ERP y no puede eliminarse desde aquí.'
    );
  }

  // 1) Purga de datos de Workspaces (misma DB o DB separada).
  const wsPool = getWorkspacesPgPool();
  const wsClient = await wsPool.connect();
  try {
    await wsClient.query('BEGIN');
    // Orden: proyectos (cascada a tareas/tableros/miembros), equipos, iniciativas, tableros, suscripciones.
    const orgTables = [
      'ws_projects',
      'ws_teams',
      'ws_initiatives',
      'ws_dashboards',
      'ws_seat_plans',
      'ws_subscription_events',
      'ws_org_subscriptions',
    ];
    for (const table of orgTables) {
      const exists = await wsClient.query<{ ok: string | null }>(
        `SELECT to_regclass($1) AS ok`,
        [`public.${table}`]
      );
      if (!exists.rows[0]?.ok) continue;
      await wsClient.query(`DELETE FROM ${table} WHERE org_id = $1`, [params.orgId]);
    }
    // Las reservas históricas se conservan desvinculadas del Workspace.
    const resv = await wsClient.query<{ ok: string | null }>(
      `SELECT to_regclass('public.ws_reservations') AS ok`
    );
    if (resv.rows[0]?.ok) {
      await wsClient.query(
        `UPDATE ws_reservations SET org_id = NULL WHERE org_id = $1`,
        [params.orgId]
      );
    }
    await wsClient.query('COMMIT');
  } catch (err) {
    await wsClient.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    wsClient.release();
  }

  // 2) Purga en IAM (membresías, invitaciones y auditoría de la org por CASCADE).
  const iamClient = await iamPool.connect();
  try {
    await iamClient.query('BEGIN');
    await iamClient.query(
      `UPDATE iam_account_profiles SET active_org_id = NULL WHERE active_org_id = $1`,
      [params.orgId]
    );
    await iamClient.query(`DELETE FROM iam_organizations WHERE org_id = $1`, [params.orgId]);
    await iamClient.query('COMMIT');
  } catch (err) {
    await iamClient.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    iamClient.release();
  }

  await writeSecurityAuditLog({
    sittoAccountId: params.actorAccountId,
    eventType: 'ORG_DELETED',
    clientIp: params.clientIp,
    userAgent: params.userAgent ?? '',
    metadata: {
      orgId: params.orgId,
      companyCode: current.org_slug,
      legalName: current.legal_name,
    },
  });

  return {
    deleted: true,
    orgId: params.orgId,
    legalName: current.legal_name,
    companyCode: current.org_slug,
  };
}
