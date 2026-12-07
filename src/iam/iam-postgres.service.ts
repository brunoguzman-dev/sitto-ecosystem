// ============================================================================
// SITTO ID — SERVICIO INDUSTRIAL POSTGRESQL DE IDENTIDAD, ENTIDADES Y ROLES
// Multi-base estricto:
//   - sitto_iam_db: iam_accounts, iam_account_profiles, iam_sessions,
//                   iam_organizations, iam_organization_members,
//                   iam_organization_invites, iam_security_audit_log,
//                   iam_org_audit_log (CERO tablas adm_*, fin_* o ws_*)
//   - sitto_erp_db: adm_companies, adm_users, adm_company_auth_policies (RLS)
// ============================================================================

import { NextRequest } from 'next/server';
import { Pool, type PoolClient } from 'pg';
import {
  executeDummyPasswordWork,
  generateUuidV7,
  hashIamPassword,
  randomBase64Url,
  randomBytes,
  sha256Hex,
  verifyIamPassword,
} from '@/iam/crypto';
import { normalizeIamHandle, validateIamHandle } from '@/iam/handle';
import type { IamPasswordDigest } from '@/iam/types';
import { buildPgPoolConfig } from '@/lib/pg-ssl';

export type CompanyRoleDto = 'ADMIN_CORP' | 'LIDER_EQUIPO' | 'COLABORADOR';
export type ZonaDto = 'OFICINA_PROPIA' | 'COWORKING' | 'HOME';

export interface IamAccountDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  rolOperativo: CompanyRoleDto;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
  mfaEnabled?: boolean;
  lastLoginAt?: string | null;
}

export interface IamCompanySummaryDto {
  orgId: string;
  companyId?: number;
  companyCode: string;
  legalName: string;
  taxId?: string | null;
  sectorPy?: string;
  roleInCompany: CompanyRoleDto;
  teamName?: string;
  memberStatus?: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
}

export interface IamTeammateDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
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
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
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

export function getIamPgPool(): Pool {
  if (!sharedIamPool) {
    const url =
      process.env.IAM_DATABASE_URL ??
      'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';
    sharedIamPool = new Pool({
      ...buildPgPoolConfig(url),
      max: Number(process.env.PG_POOL_MAX ?? 6),
      idleTimeoutMillis: 15_000,
    });
  }
  return sharedIamPool;
}

export function getErpGatePgPool(): Pool {
  if (!sharedErpGatePool) {
    const url =
      process.env.ERP_GATE_DATABASE_URL ??
      'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_db';
    sharedErpGatePool = new Pool({
      ...buildPgPoolConfig(url),
      max: Number(process.env.PG_POOL_MAX ?? 6),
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

function enforceIpSlidingWindow(bucketKey: string, maxRequests = 40, windowMs = 60_000): void {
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
  if (raw === 'ADMIN_CORP' || raw === 'COLABORADOR' || raw === 'LIDER_EQUIPO') {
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
          avatar_url       VARCHAR(500),
          bio              TEXT NOT NULL DEFAULT '',
          skills_json      JSONB NOT NULL DEFAULT '[]',
          phone_private    VARCHAR(40),
          privacy_settings_json JSONB NOT NULL DEFAULT '{"showEmailInProjects":true,"showZoneInProjects":true,"showScheduleInProjects":true,"showBioInDirectory":true}',
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500);
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS skills_json JSONB NOT NULL DEFAULT '[]';
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS phone_private VARCHAR(40);
        ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS privacy_settings_json JSONB NOT NULL DEFAULT '{"showEmailInProjects":true,"showZoneInProjects":true,"showScheduleInProjects":true,"showBioInDirectory":true}';

        CREATE TABLE IF NOT EXISTS iam_sessions (
          session_id        UUID PRIMARY KEY,
          sitto_account_id  UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          token_hash_sha256 CHAR(64) NOT NULL UNIQUE,
          ip_address        INET,
          user_agent        VARCHAR(300),
          expires_at        TIMESTAMPTZ NOT NULL,
          revoked_at        TIMESTAMPTZ,
          created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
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
      `);
    })().catch((err) => {
      schemaEnsurePromise = null;
      throw err;
    });
  }
  await schemaEnsurePromise;
}

async function writeSecurityAuditLog(params: {
  sittoAccountId?: string | null;
  eventType:
    | 'REGISTER'
    | 'LOGIN_SUCCESS'
    | 'LOGIN_FAILED'
    | 'ACCOUNT_LOCKED'
    | 'LOGOUT_GLOBAL'
    | 'PASSWORD_CHANGED';
  clientIp: string | null;
  userAgent: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await getIamPgPool().query(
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
  } catch {
    // No interrumpir flujo si falla la bitácora secundaria, aunque se intenta siempre
  }
}

async function issueDbSession(
  sittoAccountId: string,
  clientIp: string | null,
  userAgent: string
): Promise<{ sessionId: string; sessionToken: string; expiresAt: string }> {
  const sessionId = generateUuidV7();
  const sessionToken = randomBase64Url(48);
  const tokenHash = await sha256Hex(sessionToken);
  const expiresAtDate = new Date(Date.now() + SESSION_TTL_MS);

  await getIamPgPool().query(
    `INSERT INTO iam_sessions (
       session_id, sitto_account_id, token_hash_sha256, ip_address, user_agent, expires_at
     ) VALUES ($1, $2, $3, $4::inet, $5, $6)`,
    [sessionId, sittoAccountId, tokenHash, clientIp, userAgent, expiresAtDate.toISOString()]
  );

  return {
    sessionId,
    sessionToken,
    expiresAt: expiresAtDate.toISOString(),
  };
}

/**
 * Sincroniza de forma idempotente empresas de `sitto_erp_db` (adm_companies / adm_users)
 * hacia las relaciones `iam_organizations` e `iam_organization_members` en `sitto_iam_db`,
 * devolviendo compañías y compañeros estrictamente aislados.
 */
async function syncAndLoadAccountOrgs(sittoAccountId: string, fallbackProfile: IamAccountDto): Promise<{
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
}> {
  const iamPool = getIamPgPool();
  const erpPool = getErpGatePgPool();

  // 1. Leer adm_companies y membresías del usuario desde sitto_erp_db (con RLS estricto por company_id)
  const erpClient = await erpPool.connect();
  try {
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
    await erpClient.query('ROLLBACK').catch(() => {});
  } finally {
    erpClient.release();
  }

  // 2. Leer compañías y compañeros reales desde iam_organizations + iam_organization_members
  const orgRes = await iamPool.query<{
    org_id: string;
    erp_company_id: number | null;
    org_slug: string;
    legal_name: string;
    tax_id: string | null;
    sector_py: string;
    company_role: string;
    team_name: string;
    member_status: string;
  }>(
    `SELECT o.org_id, o.erp_company_id, o.org_slug, o.legal_name, o.tax_id, o.sector_py,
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
      company_role: string;
      job_title: string;
      department: string;
      team_name: string;
      zona_preferida: string | null;
      horario_habitual: string | null;
    }>(
      `SELECT DISTINCT ON (a.sitto_account_id)
              a.sitto_account_id, a.handle, a.full_name,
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

async function loadAccountProfile(sittoAccountId: string, fallbackRol?: string): Promise<{
  rolOperativo: CompanyRoleDto;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
}> {
  const iamPool = getIamPgPool();
  const profRes = await iamPool.query<{
    rol_operativo: string | null;
    especialidad: string | null;
    area: string | null;
    equipo_nombre: string | null;
    zona_preferida: string | null;
    horario_habitual: string | null;
  }>(
    `SELECT rol_operativo, especialidad, area, equipo_nombre, zona_preferida, horario_habitual
     FROM iam_account_profiles
     WHERE sitto_account_id = $1
     LIMIT 1`,
    [sittoAccountId]
  );

  const row = profRes.rows[0];
  return {
    rolOperativo: normalizeCompanyRole(row?.rol_operativo ?? fallbackRol),
    especialidad: row?.especialidad ?? 'Integrante operativo',
    area: row?.area ?? 'Operaciones',
    equipoNombre: row?.equipo_nombre ?? 'Equipo Principal',
    zonaPreferida: normalizeZona(row?.zona_preferida),
    horarioHabitual: row?.horario_habitual ?? '08:00 a 17:00',
  };
}

export async function dbLoginWithCredentials(params: {
  identifier: string;
  password: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
  sessionToken: string;
  sessionExpiresAt: string;
}> {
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

  if (acc.status !== 'ACTIVE') {
    await executeDummyPasswordWork(params.password);
    throw new IamPgServiceError(
      403,
      'IAM_ACCOUNT_SUSPENDED',
      'Esta cuenta Sitto ID no se encuentra activa.'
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
    sessionExpiresAt: session.expiresAt,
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
}): Promise<number> {
  const erpPool = getErpGatePgPool();
  const client = await erpPool.connect();
  try {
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
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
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
  if (!params.erpCompanyId) return;
  const erpPool = getErpGatePgPool();
  const client = await erpPool.connect();
  try {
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
    await client.query('ROLLBACK').catch(() => {});
  } finally {
    client.release();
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
  inviteToken?: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
  sessionToken: string;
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

    await iamClient.query(
      `INSERT INTO iam_account_profiles (
         sitto_account_id, rol_operativo, especialidad, area,
         equipo_nombre, zona_preferida, horario_habitual, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [sittoAccountId, requestedRole, especialidad, area, teamName, zona, horario]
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

      await iamClient.query(
        `INSERT INTO iam_organizations (
           org_id, org_slug, legal_name, tax_id, sector_py, erp_company_id, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7)`,
        [
          orgId,
          finalOrgSlug,
          legalName,
          params.taxId?.trim() || null,
          params.sectorPy?.trim() || 'SERVICIOS',
          erpCompanyId,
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
    sessionExpiresAt: session.expiresAt,
  };
}

export async function resolveDbSessionFromRequest(req: NextRequest): Promise<{
  account: IamAccountDto;
  companies: IamCompanySummaryDto[];
  teammates: IamTeammateDto[];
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
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    status: string;
    mfa_enabled: boolean;
    last_login_at: Date | null;
  }>(
    `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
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
  sessionToken: string | null | undefined;
  clientIp: string | null;
  userAgent: string;
}): Promise<void> {
  if (!params.sessionToken) return;
  await ensureIamOrgSchema();
  const tokenHash = await sha256Hex(params.sessionToken);
  const res = await getIamPgPool().query<{ sitto_account_id: string }>(
    `UPDATE iam_sessions
     SET revoked_at = NOW()
     WHERE token_hash_sha256 = $1 AND revoked_at IS NULL
     RETURNING sitto_account_id`,
    [tokenHash]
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
  clientIp: string | null;
}): Promise<IamCompanySummaryDto> {
  await ensureIamOrgSchema();
  const legalName = params.legalName.trim();
  if (legalName.length < 2) {
    throw new IamPgServiceError(422, 'IAM_ORG_NAME_REQUIRED', 'Ingresá la razón social de la empresa.');
  }

  const iamPool = getIamPgPool();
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

  await iamPool.query(
    `INSERT INTO iam_organizations (
       org_id, org_slug, legal_name, tax_id, sector_py, erp_company_id, status, created_by
     ) VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7)`,
    [
      orgId,
      finalSlug,
      legalName,
      params.taxId?.trim() || null,
      params.sectorPy?.trim() || 'SERVICIOS',
      erpCompanyId,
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
    [orgId, params.actorAccountId, JSON.stringify({ legalName, orgSlug: finalSlug }), params.clientIp]
  );

  return {
    orgId,
    companyId: erpCompanyId,
    companyCode: finalSlug,
    legalName,
    taxId: params.taxId?.trim() || null,
    sectorPy: params.sectorPy?.trim() || 'SERVICIOS',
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
    members: memRes.rows.map((r) => ({
      sittoAccountId: String(r.sitto_account_id),
      handle: String(r.handle),
      fullName: String(r.full_name),
      email: String(r.primary_email),
      companyRole: normalizeCompanyRole(r.company_role),
      jobTitle: String(r.job_title),
      department: String(r.department),
      teamName: String(r.team_name),
      status: (r.status as 'ACTIVE' | 'INVITED' | 'SUSPENDED') ?? 'ACTIVE',
      joinedAt: new Date(r.joined_at).toISOString(),
      lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
    })),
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
  showEmailInProjects: true,
  showZoneInProjects: true,
  showScheduleInProjects: true,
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

function sanitizeAvatarUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed.slice(0, 480);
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

  const nextAvatar =
    params.avatarUrl !== undefined ? sanitizeAvatarUrl(params.avatarUrl) : current.avatarUrl;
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

export function iamPgErrorResponse(err: unknown) {
  if (err instanceof IamPgServiceError) {
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (err.retryAfterSec) {
      headers['Retry-After'] = String(err.retryAfterSec);
    }
    return new Response(
      JSON.stringify({
        ok: false,
        code: err.code,
        error: err.message,
      }),
      {
        status: err.statusCode,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
      }
    );
  }

  console.error('[iam-postgres] Error inesperado:', err);
  return new Response(
    JSON.stringify({
      ok: false,
      code: 'IAM_PG_ERROR',
      error: 'Error interno al procesar identidad en Sitto ID.',
    }),
    {
      status: 500,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    }
  );
}
