// ============================================================================
// SITTO ERP — SERVICIO POSTGRESQL DE GOBERNANZA, SESIONES, INVITACIONES,
//             PRIVACIDAD DE IDENTIDAD Y OUTBOX SKIP LOCKED -> CENTRO ID
// FORCE ROW LEVEL SECURITY (erp_app_user) · LIMIT <= 100 · CERO FK CROSS-DB
// ============================================================================

import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { isIpAllowedByPolicy } from '@/erp/auth-gate/cidr';
import { generateUuidV7 } from '@/iam/crypto';
import { getIamPgPool, verifyAccountPasswordById } from '@/iam/iam-postgres.service';
import { getMod02Pool } from '@/modules/finance/mod02-db';
import { getMod01Pool, type Mod01Context } from './mod01-postgres.service';
import { Mod01ApiError } from './mod01-shared';
import {
  hashErpCompanyPassword,
  verifyErpCompanyPassword,
} from './erp-credentials';
import {
  assertCanAssignRole,
  type ErpActorRbacContext,
  type ErpDataScope,
  type ErpMembershipStatus,
  type ErpPermissionCode,
  type ErpPermissionOverride,
  ErpRbacError,
  type ErpRoleCode,
  hasErpPermission,
  normalizeErpDataScope,
  normalizeErpMembershipStatus,
  normalizeErpRoleCode,
  resolveEffectivePermissions,
  resolveErpLandingRoute,
} from './erp-rbac-domain';

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function generateOpaqueToken(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(24).toString('base64url')}`;
}

function parsePgErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code?: unknown }).code ?? '');
  }
  return '';
}

function mapRbacOrPgError(err: unknown): never {
  if (err instanceof Mod01ApiError) throw err;
  if (err instanceof ErpRbacError) {
    throw new Mod01ApiError(err.statusCode, err.code, err.message);
  }
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('LAST_OWNER_GUARD')) {
    throw new Mod01ApiError(
      409,
      'LAST_OWNER_GUARD',
      'No se puede desactivar, revocar ni degradar al último OWNER_ADMIN activo de la empresa.'
    );
  }
  throw err;
}

export interface ErpMemberCompanySummary {
  companyId: number;
  companyCode: string;
  legalName: string;
  taxId: string | null;
  isTaxReady: boolean;
  userId: number;
  userCode: string;
  roleCode: ErpRoleCode;
  isPrimaryOwner: boolean;
  dataScope: ErpDataScope;
  defaultBranchId: number | null;
  allowedBranchIds: number[];
  allowedPosRegisters: string[];
  sessionEpoch: number;
  membershipStatus: ErpMembershipStatus;
  landingRoute: string;
  hasErpCredentials: boolean;
}

export interface ErpActiveCompanySessionSummary {
  erpSessionId: string;
  companyId: number;
  companyCode: string;
  legalName: string;
  userId: number;
  userCode: string;
  roleCode: ErpRoleCode;
  dataScope: ErpDataScope;
  branchId: number | null;
  posRegister: string | null;
  sessionEpoch: number;
  landingRoute: string;
  expiresAt: string;
}

export interface ErpActiveSessionValidation {
  erpSessionId: string;
  companyId: number;
  userId: number;
  sittoAccountId: string;
  branchId: number | null;
  posRegister: string | null;
  roleCode: ErpRoleCode;
  isPrimaryOwner: boolean;
  dataScope: ErpDataScope;
  allowedBranchIds: number[];
  allowedPosRegisters: string[];
  effectivePermissions: ErpPermissionCode[];
  sessionEpoch: number;
  landingRoute: string;
}

export interface ErpCompanyMemberDto {
  userId: number;
  companyId: number;
  userCode: string;
  fullName: string;
  email: string;
  sittoAccountId: string | null;
  sittoHandleCached: string | null;
  roleCode: ErpRoleCode;
  isPrimaryOwner: boolean;
  dataScope: ErpDataScope;
  defaultBranchId: number | null;
  allowedBranchIds: number[];
  allowedPosRegisters: string[];
  membershipStatus: ErpMembershipStatus;
  isActive: boolean;
  sessionEpoch: number;
  privacyConsentAcceptedAt: string | null;
  hasErpCredentials: boolean;
  mustRotateErpCredential?: boolean;
  erpCredentialUpdatedAt: string | null;
  overrides: ErpPermissionOverride[];
  landingRoute: string;
}

export interface ErpCompanyInviteDto {
  inviteId: string;
  companyId: number;
  inviteType: 'PERSONAL' | 'TEAM_TOKEN';
  tokenPrefix: string;
  targetHandle: string | null;
  presetRoleCode: ErpRoleCode;
  presetDataScope: ErpDataScope;
  presetBranchIds: number[];
  presetPosRegisters: string[];
  maxUses: number;
  currentUses: number;
  status: 'PENDING' | 'REDEEMED' | 'REVOKED' | 'EXPIRED';
  privacyDisclosureNotice: string;
  expiresAt: string;
  createdAt: string;
}

export interface ErpCompanyAuthPolicyDto {
  companyId: number;
  allowedAuthMethods: string[];
  requireMfaInErp: boolean;
  allowedEmailDomains: string[];
  ipAllowlist: string[];
  erpSessionMaxHours: number;
  updatedAt: string | null;
}

async function withTenantRlsTx<T>(
  pool: Pool,
  companyId: number,
  userId: number,
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE erp_app_user');
    await client.query("SELECT set_config('app.current_company_id', $1, true)", [
      String(companyId),
    ]);
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [
      String(userId),
    ]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    mapRbacOrPgError(err);
  } finally {
    client.release();
  }
}

async function loadUserOverridesInTx(
  client: PoolClient,
  companyId: number,
  userId: number
): Promise<ErpPermissionOverride[]> {
  const res = await client.query<{
    permission_code: string;
    effect: 'GRANT' | 'DENY';
    reason: string;
  }>(
    `SELECT permission_code, effect, reason
       FROM adm_user_permission_overrides
      WHERE company_id = $1 AND user_id = $2
      ORDER BY permission_code ASC
      LIMIT 100`,
    [companyId, userId]
  );
  return res.rows.map((r) => ({
    permissionCode: String(r.permission_code),
    effect: r.effect === 'DENY' ? 'DENY' : 'GRANT',
    reason: String(r.reason ?? ''),
  }));
}

function normalizeBranchIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );
}

function normalizePosRegisters(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((r) => String(r ?? '').trim().toUpperCase())
        .filter((r) => r.length > 0 && r.length <= 40)
    )
  );
}

export async function listMyErpCompanies(
  sittoAccountId: string
): Promise<ErpMemberCompanySummary[]> {
  const pool = getMod01Pool();
  const res = await pool.query<Record<string, unknown>>(
    `SELECT c.company_id, c.company_code, c.legal_name, c.tax_id, c.is_tax_ready,
            u.user_id, u.user_code, u.role_code, u.is_primary_owner, u.data_scope,
            u.default_branch_id, u.allowed_branch_ids, u.allowed_pos_registers,
            u.session_epoch, u.membership_status,
            (u.erp_credential_hash IS NOT NULL AND u.erp_credential_salt IS NOT NULL) AS has_erp_credentials
       FROM adm_users u
       JOIN adm_companies c ON c.company_id = u.company_id
      WHERE u.sitto_account_id = $1
        AND u.is_active = TRUE
        AND u.membership_status = 'ACTIVE'
        AND c.status = 'ACTIVE'
      ORDER BY u.is_primary_owner DESC, c.company_id ASC
      LIMIT 100`,
    [sittoAccountId]
  );

  return res.rows.map((r) => {
    const roleCode = normalizeErpRoleCode(String(r.role_code ?? 'SALES_REP'));
    return {
      companyId: Number(r.company_id),
      companyCode: String(r.company_code),
      legalName: String(r.legal_name),
      taxId: r.tax_id ? String(r.tax_id) : null,
      isTaxReady: Boolean(r.is_tax_ready ?? r.tax_id),
      userId: Number(r.user_id),
      userCode: String(r.user_code),
      roleCode,
      isPrimaryOwner: Boolean(r.is_primary_owner),
      dataScope: normalizeErpDataScope(String(r.data_scope ?? ''), roleCode),
      defaultBranchId:
        r.default_branch_id !== null && r.default_branch_id !== undefined
          ? Number(r.default_branch_id)
          : null,
      allowedBranchIds: normalizeBranchIds(r.allowed_branch_ids),
      allowedPosRegisters: normalizePosRegisters(r.allowed_pos_registers),
      sessionEpoch: Number(r.session_epoch ?? 1),
      membershipStatus: normalizeErpMembershipStatus(String(r.membership_status ?? 'ACTIVE')),
      landingRoute: resolveErpLandingRoute(roleCode),
      hasErpCredentials: Boolean(r.has_erp_credentials),
    };
  });
}

export async function countOwnedErpCompaniesByAccount(
  sittoAccountId: string
): Promise<number> {
  const pool = getMod01Pool();
  const res = await pool.query<{ cnt: number }>(
    `SELECT COUNT(DISTINCT c.company_id)::int AS cnt
       FROM adm_companies c
       LEFT JOIN adm_users u
         ON u.company_id = c.company_id
        AND u.sitto_account_id = $1
        AND u.is_primary_owner = TRUE
        AND u.membership_status = 'ACTIVE'
      WHERE c.status = 'ACTIVE'
        AND (c.created_by_sitto_account_id = $1 OR u.user_id IS NOT NULL)`,
    [sittoAccountId]
  );
  return Number(res.rows[0]?.cnt ?? 0);
}

export async function getActiveErpSessionForAccount(
  sittoAccountId: string
): Promise<ErpActiveCompanySessionSummary | null> {
  const pool = getMod01Pool();
  await pool.query(
    `UPDATE adm_erp_sessions
        SET is_revoked = TRUE, revoked_reason = 'EXPIRED'
      WHERE sitto_account_id = $1
        AND is_revoked = FALSE
        AND expires_at <= NOW()`,
    [sittoAccountId]
  );

  const res = await pool.query<Record<string, unknown>>(
    `SELECT s.erp_session_id, s.company_id, s.user_id, s.session_epoch,
            s.active_branch_id, s.active_pos_register, s.expires_at,
            c.company_code, c.legal_name,
            u.user_code, u.role_code, u.data_scope, u.session_epoch AS user_epoch,
            u.is_active, u.membership_status
       FROM adm_erp_sessions s
       JOIN adm_companies c ON c.company_id = s.company_id
       JOIN adm_users u ON u.company_id = s.company_id AND u.user_id = s.user_id
      WHERE s.sitto_account_id = $1
        AND s.is_revoked = FALSE
        AND s.expires_at > NOW()
      ORDER BY s.created_at DESC
      LIMIT 1`,
    [sittoAccountId]
  );
  const row = res.rows[0];
  if (!row) return null;

  if (
    !row.is_active ||
    String(row.membership_status) !== 'ACTIVE' ||
    Number(row.session_epoch) !== Number(row.user_epoch)
  ) {
    await pool.query(
      `UPDATE adm_erp_sessions
          SET is_revoked = TRUE, revoked_reason = 'STALE_EPOCH'
        WHERE erp_session_id = $1 AND is_revoked = FALSE`,
      [String(row.erp_session_id)]
    );
    return null;
  }

  const roleCode = normalizeErpRoleCode(String(row.role_code ?? 'SALES_REP'));
  return {
    erpSessionId: String(row.erp_session_id),
    companyId: Number(row.company_id),
    companyCode: String(row.company_code),
    legalName: String(row.legal_name),
    userId: Number(row.user_id),
    userCode: String(row.user_code),
    roleCode,
    dataScope: normalizeErpDataScope(String(row.data_scope ?? ''), roleCode),
    branchId:
      row.active_branch_id !== null && row.active_branch_id !== undefined
        ? Number(row.active_branch_id)
        : null,
    posRegister: row.active_pos_register ? String(row.active_pos_register) : null,
    sessionEpoch: Number(row.session_epoch ?? 1),
    landingRoute: resolveErpLandingRoute(roleCode),
    expiresAt: new Date(String(row.expires_at)).toISOString(),
  };
}

export async function revokeAllActiveErpSessionsForAccount(
  sittoAccountId: string,
  reason = 'USER_LOGOUT'
): Promise<number> {
  const pool = getMod01Pool();
  const res = await pool.query(
    `UPDATE adm_erp_sessions
        SET is_revoked = TRUE, revoked_reason = $2
      WHERE sitto_account_id = $1 AND is_revoked = FALSE`,
    [sittoAccountId, reason.slice(0, 120)]
  );
  return res.rowCount ?? 0;
}

function normalizePolicyStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      }
    } catch {
      return raw
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    }
  }
  return [];
}

export async function createErpSession(params: {
  companyId: number;
  userId: number;
  sittoAccountId: string;
  sittoEmail?: string | null;
  branchId?: number | null;
  posRegister?: string | null;
  mfaVerified?: boolean;
  erpUserCode?: string | null;
  erpPassword?: string | null;
  verifyCompanyCredentials?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<{
  plainToken: string;
  erpSessionId: string;
  companyId: number;
  userId: number;
  roleCode: ErpRoleCode;
  dataScope: ErpDataScope;
  landingRoute: string;
  sessionEpoch: number;
  expiresAt: string;
}> {
  const pool = getMod01Pool();

  // Aislamiento estricto 1 a 1: máximo una sesión ERP activa por Sitto ID.
  const activeOther = await getActiveErpSessionForAccount(params.sittoAccountId);
  if (activeOther && activeOther.companyId !== params.companyId) {
    throw new Mod01ApiError(
      409,
      'ERP_ACTIVE_SESSION_CONFLICT',
      `Ya tenés una sesión activa en "${activeOther.legalName}" (${activeOther.companyCode}). Cerrá esa sesión antes de ingresar a otra empresa.`
    );
  }
  if (activeOther && activeOther.companyId === params.companyId) {
    await pool.query(
      `UPDATE adm_erp_sessions
          SET is_revoked = TRUE, revoked_reason = 'ROTATED'
        WHERE sitto_account_id = $1 AND company_id = $2 AND is_revoked = FALSE`,
      [params.sittoAccountId, params.companyId]
    );
  }

  return withTenantRlsTx(pool, params.companyId, params.userId, async (client) => {
    const userRes = await client.query<Record<string, unknown>>(
      `SELECT user_id, user_code, sitto_account_id, role_code, data_scope,
              default_branch_id, allowed_branch_ids, allowed_pos_registers,
              session_epoch, membership_status, is_active, is_locked,
              erp_credential_hash, erp_credential_salt
         FROM adm_users
        WHERE company_id = $1 AND user_id = $2
        LIMIT 1`,
      [params.companyId, params.userId]
    );
    const u = userRes.rows[0];
    if (
      !u ||
      String(u.sitto_account_id ?? '') !== params.sittoAccountId ||
      !u.is_active ||
      u.is_locked ||
      String(u.membership_status) !== 'ACTIVE'
    ) {
      throw new Mod01ApiError(
        403,
        'ERP_MEMBERSHIP_INACTIVE',
        'Tu membresía en esta sociedad no está activa.'
      );
    }

    if (params.verifyCompanyCredentials) {
      const providedCode = params.erpUserCode?.trim().toLowerCase();
      if (providedCode && String(u.user_code ?? '').trim().toLowerCase() !== providedCode) {
        throw new Mod01ApiError(
          401,
          'ERP_INVALID_CREDENTIALS',
          'El usuario ERP o la clave no coinciden con las credenciales asignadas en esta empresa.'
        );
      }
      const credHash = u.erp_credential_hash ? String(u.erp_credential_hash) : null;
      const credSalt = u.erp_credential_salt ? String(u.erp_credential_salt) : null;
      if (!credHash || !credSalt) {
        throw new Mod01ApiError(
          403,
          'ERP_CREDENTIALS_NOT_ASSIGNED',
          'Tu administrador aún no asignó credenciales de acceso ERP para tu usuario en esta empresa.'
        );
      }
      const validPassword = await verifyErpCompanyPassword(
        params.erpPassword ?? '',
        credHash,
        credSalt
      );
      if (!validPassword) {
        throw new Mod01ApiError(
          401,
          'ERP_INVALID_CREDENTIALS',
          'El usuario ERP o la clave no coinciden con las credenciales asignadas en esta empresa.'
        );
      }
    }

    const polRes = await client.query<Record<string, unknown>>(
      `SELECT require_mfa_in_erp, erp_session_max_hours, ip_allowlist, allowed_email_domains
         FROM adm_company_auth_policies
        WHERE company_id = $1
        LIMIT 1`,
      [params.companyId]
    );
    const pol = polRes.rows[0];
    if (pol && Boolean(pol.require_mfa_in_erp) && !params.mfaVerified) {
      throw new Mod01ApiError(
        403,
        'ERP_MFA_REQUIRED',
        'Esta empresa exige verificación de segundo factor (2FA TOTP) activa en tu Sitto ID.'
      );
    }

    const ipAllowlist = normalizePolicyStringList(pol?.ip_allowlist);
    if (ipAllowlist.length > 0 && !isIpAllowedByPolicy(params.ipAddress, ipAllowlist)) {
      throw new Mod01ApiError(
        403,
        'ERP_IP_NOT_ALLOWED',
        'Tu dirección IP actual no está autorizada por la política de acceso de esta sociedad.'
      );
    }

    const allowedDomains = normalizePolicyStringList(pol?.allowed_email_domains).map((d) =>
      d.toLowerCase().replace(/^@/, '')
    );
    if (allowedDomains.length > 0) {
      const emailDomain =
        String(params.sittoEmail ?? '')
          .trim()
          .toLowerCase()
          .split('@')[1] ?? '';
      if (!emailDomain || !allowedDomains.includes(emailDomain)) {
        throw new Mod01ApiError(
          403,
          'ERP_EMAIL_DOMAIN_DENIED',
          'Tu dominio de correo no está autorizado por la política corporativa de esta sociedad.'
        );
      }
    }

    const maxHours = Math.max(1, Math.min(168, Number(pol?.erp_session_max_hours ?? 12)));
    const roleCode = normalizeErpRoleCode(String(u.role_code ?? 'SALES_REP'));
    const dataScope = normalizeErpDataScope(String(u.data_scope ?? ''), roleCode);
    const allowedBranches = normalizeBranchIds(u.allowed_branch_ids);
    const allowedPos = normalizePosRegisters(u.allowed_pos_registers);

    const requestedBranch =
      params.branchId ??
      (u.default_branch_id !== null && u.default_branch_id !== undefined
        ? Number(u.default_branch_id)
        : null);
    if (
      allowedBranches.length > 0 &&
      requestedBranch !== null &&
      !allowedBranches.includes(requestedBranch)
    ) {
      throw new Mod01ApiError(
        403,
        'BRANCH_ACCESS_DENIED',
        `No tenés autorización para iniciar sesión en la sucursal #${requestedBranch}.`
      );
    }

    const cleanPos = params.posRegister ? params.posRegister.trim().toUpperCase() : null;
    if (allowedPos.length > 0 && cleanPos && !allowedPos.includes(cleanPos)) {
      throw new Mod01ApiError(
        403,
        'POS_REGISTER_FORBIDDEN',
        `No tenés autorización para operar la caja '${cleanPos}'.`
      );
    }

    const erpSessionId = generateUuidV7();
    const plainToken = generateOpaqueToken('serp');
    const tokenHash = sha256Hex(plainToken);
    const sessionEpoch = Number(u.session_epoch ?? 1);
    const expiresAt = new Date(Date.now() + maxHours * 3600_000);

    await client.query(
      `INSERT INTO adm_erp_sessions (
         erp_session_id, company_id, user_id, sitto_account_id,
         session_epoch, active_branch_id, active_pos_register,
         mfa_verified_at, token_hash, ip_address, user_agent,
         is_revoked, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE, $12)`,
      [
        erpSessionId,
        params.companyId,
        params.userId,
        params.sittoAccountId,
        sessionEpoch,
        requestedBranch,
        cleanPos,
        params.mfaVerified ? new Date() : null,
        tokenHash,
        params.ipAddress ?? null,
        params.userAgent ? params.userAgent.slice(0, 240) : null,
        expiresAt,
      ]
    );

    return {
      plainToken,
      erpSessionId,
      companyId: params.companyId,
      userId: params.userId,
      roleCode,
      dataScope,
      landingRoute: resolveErpLandingRoute(roleCode),
      sessionEpoch,
      expiresAt: expiresAt.toISOString(),
    };
  });
}

export interface ErpGateEntryCreatedSession {
  erpSessionId: string;
  companyId: number;
  companyCode: string;
  legalName: string;
  userId: number;
  roleCode: ErpRoleCode;
  dataScope: ErpDataScope;
  landingRoute: string;
  sessionEpoch: number;
  expiresAt: string;
  plainToken: string;
}

export type ErpGateEntryResult =
  | {
      kind: 'SETUP_REQUIRED';
      setupMode: 'CREATOR_FIRST_LOGIN' | 'ROTATE_ASSIGNED_CREDENTIAL';
      companyId: number;
      companyCode: string;
      legalName: string;
    }
  | {
      kind: 'AUTHENTICATED';
      session: ErpGateEntryCreatedSession;
    };

/**
 * Autentica el ingreso 1 a 1 en el Gate validando estrictamente:
 * - Código de empresa obligatorio (cero enumeración previa)
 * - Membresía activa en esa empresa (bloqueo inmediato ante despidos/desvinculaciones)
 * - Primer ingreso del creador (valida contraseña de Centro ID antes de pedir Credencial ERP)
 * - Primer ingreso con rotación obligatoria de colaborador
 * - Ingreso estándar con Credencial ERP dedicada
 */
export async function authenticateGateCompanyEntry(params: {
  sittoAccountId: string;
  sittoHandle: string;
  sittoEmail?: string | null;
  companyCode: string;
  credential: string;
  branchId?: number | null;
  posRegister?: string | null;
  mfaVerified?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<ErpGateEntryResult> {
  const cleanCompanyCode = params.companyCode.trim();
  const credential = params.credential.trim();
  if (!cleanCompanyCode || !credential) {
    throw new Mod01ApiError(
      422,
      'ERP_GATE_FIELDS_REQUIRED',
      'Ingresá el Código de Empresa y tu credencial de acceso.'
    );
  }

  const pool = getMod01Pool();
  const lookup = await pool.query<{
    company_id: number;
    company_code: string;
    legal_name: string;
    company_status: string;
    user_id: number | null;
    default_branch_id: number | null;
    is_primary_owner: boolean | null;
    is_active: boolean | null;
    is_locked: boolean | null;
    membership_status: string | null;
    erp_credential_hash: string | null;
    erp_credential_salt: string | null;
    must_rotate_erp_credential: boolean | null;
  }>(
    `SELECT c.company_id, c.company_code, c.legal_name, c.status AS company_status,
            u.user_id, u.default_branch_id, u.is_primary_owner,
            u.is_active, u.is_locked, u.membership_status,
            u.erp_credential_hash, u.erp_credential_salt, u.must_rotate_erp_credential
       FROM adm_companies c
       LEFT JOIN adm_users u
         ON u.company_id = c.company_id
        AND u.sitto_account_id = $2
      WHERE UPPER(c.company_code) = UPPER($1)
      LIMIT 1`,
    [cleanCompanyCode, params.sittoAccountId]
  );

  const row = lookup.rows[0];
  if (
    !row ||
    row.company_status !== 'ACTIVE' ||
    !row.user_id ||
    !row.is_active ||
    row.is_locked ||
    String(row.membership_status) !== 'ACTIVE'
  ) {
    throw new Mod01ApiError(
      403,
      'ERP_ACCESS_DENIED',
      'Acceso denegado: verificá el Código de Empresa y que tu usuario tenga membresía activa.'
    );
  }

  const companyId = Number(row.company_id);
  const userId = Number(row.user_id);

  // Respetar aislamiento estricto 1 a 1 antes de autenticar credenciales o abrir setup
  const activeOther = await getActiveErpSessionForAccount(params.sittoAccountId);
  if (activeOther && activeOther.companyId !== companyId) {
    throw new Mod01ApiError(
      409,
      'ERP_ACTIVE_SESSION_CONFLICT',
      `Ya tenés una sesión activa en "${activeOther.legalName}" (${activeOther.companyCode}). Cerrá esa sesión antes de ingresar a otra empresa.`
    );
  }

  const isCreator = Boolean(row.is_primary_owner);
  const hasErpCreds = Boolean(row.erp_credential_hash && row.erp_credential_salt);

  // Caso 1: Primer ingreso del creador (todavía sin credencial ERP propia) -> valida contraseña Centro ID
  if (isCreator && !hasErpCreds) {
    const iamPwd = await verifyAccountPasswordById(params.sittoAccountId, credential);
    if (!iamPwd.hasPassword) {
      throw new Mod01ApiError(
        403,
        'IAM_PASSWORD_REQUIRED',
        'Definí primero una contraseña en tu cuenta Centro ID antes de ingresar al Portal ERP.'
      );
    }
    if (!iamPwd.valid) {
      throw new Mod01ApiError(
        401,
        'ERP_CREATOR_FIRST_LOGIN_INVALID',
        'Para tu primer ingreso como creador de la empresa, ingresá tu contraseña actual de Centro ID.'
      );
    }
    return {
      kind: 'SETUP_REQUIRED',
      setupMode: 'CREATOR_FIRST_LOGIN',
      companyId,
      companyCode: String(row.company_code),
      legalName: String(row.legal_name),
    };
  }

  // Caso 2: Colaborador sin credencial asignada por administración
  if (!hasErpCreds) {
    throw new Mod01ApiError(
      403,
      'ERP_CREDENTIALS_NOT_ASSIGNED',
      'El administrador de la empresa aún no asignó tu credencial de acceso ERP.'
    );
  }

  const credValid = await verifyErpCompanyPassword(
    credential,
    String(row.erp_credential_hash),
    String(row.erp_credential_salt)
  );
  if (!credValid) {
    throw new Mod01ApiError(
      401,
      'ERP_INVALID_CREDENTIALS',
      'El Código de Empresa o la credencial ERP son incorrectos.'
    );
  }

  // Caso 3: Colaborador (o miembro reseteado) con rotación obligatoria en primer ingreso
  if (Boolean(row.must_rotate_erp_credential)) {
    return {
      kind: 'SETUP_REQUIRED',
      setupMode: 'ROTATE_ASSIGNED_CREDENTIAL',
      companyId,
      companyCode: String(row.company_code),
      legalName: String(row.legal_name),
    };
  }

  // Caso 4: Ingreso estándar -> crear sesión empresarial 1 a 1
  const created = await createErpSession({
    companyId,
    userId,
    sittoAccountId: params.sittoAccountId,
    sittoEmail: params.sittoEmail ?? null,
    branchId:
      params.branchId ??
      (row.default_branch_id !== null && row.default_branch_id !== undefined
        ? Number(row.default_branch_id)
        : null),
    posRegister: params.posRegister ?? null,
    mfaVerified: Boolean(params.mfaVerified),
    verifyCompanyCredentials: false,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
  });

  return {
    kind: 'AUTHENTICATED',
    session: {
      ...created,
      companyCode: String(row.company_code),
      legalName: String(row.legal_name),
    },
  };
}

/**
 * Completa el registro obligatorio de Credencial ERP en el primer ingreso del creador
 * o en el primer ingreso con cambio forzado de un colaborador.
 */
export async function completeGateFirstLoginCredentialSetup(params: {
  sittoAccountId: string;
  sittoHandle: string;
  sittoEmail?: string | null;
  companyCode: string;
  currentCredential: string;
  newErpPassword: string;
  branchId?: number | null;
  posRegister?: string | null;
  mfaVerified?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<ErpGateEntryCreatedSession> {
  const cleanCompanyCode = params.companyCode.trim();
  const currentCredential = params.currentCredential.trim();
  const newErpPassword = params.newErpPassword.trim();
  if (!cleanCompanyCode || !currentCredential || !newErpPassword) {
    throw new Mod01ApiError(
      422,
      'ERP_GATE_FIELDS_REQUIRED',
      'Completá el Código de Empresa, la credencial previa y tu nueva Credencial ERP.'
    );
  }
  if (newErpPassword === currentCredential) {
    throw new Mod01ApiError(
      422,
      'ERP_CREDENTIAL_MUST_DIFFER',
      'Tu Credencial ERP debe ser distinta a tu contraseña de Centro ID o clave inicial.'
    );
  }

  const newDigest = await hashErpCompanyPassword(newErpPassword);
  const pool = getMod01Pool();

  const lookup = await pool.query<{
    company_id: number;
    company_code: string;
    legal_name: string;
    company_status: string;
    user_id: number | null;
    default_branch_id: number | null;
    is_primary_owner: boolean | null;
    is_active: boolean | null;
    is_locked: boolean | null;
    membership_status: string | null;
    erp_credential_hash: string | null;
    erp_credential_salt: string | null;
    must_rotate_erp_credential: boolean | null;
  }>(
    `SELECT c.company_id, c.company_code, c.legal_name, c.status AS company_status,
            u.user_id, u.default_branch_id, u.is_primary_owner,
            u.is_active, u.is_locked, u.membership_status,
            u.erp_credential_hash, u.erp_credential_salt, u.must_rotate_erp_credential
       FROM adm_companies c
       LEFT JOIN adm_users u
         ON u.company_id = c.company_id
        AND u.sitto_account_id = $2
      WHERE UPPER(c.company_code) = UPPER($1)
      LIMIT 1`,
    [cleanCompanyCode, params.sittoAccountId]
  );

  const row = lookup.rows[0];
  if (
    !row ||
    row.company_status !== 'ACTIVE' ||
    !row.user_id ||
    !row.is_active ||
    row.is_locked ||
    String(row.membership_status) !== 'ACTIVE'
  ) {
    throw new Mod01ApiError(
      403,
      'ERP_ACCESS_DENIED',
      'Acceso denegado: verificá el Código de Empresa y tu membresía activa.'
    );
  }

  const companyId = Number(row.company_id);
  const userId = Number(row.user_id);

  const activeOther = await getActiveErpSessionForAccount(params.sittoAccountId);
  if (activeOther && activeOther.companyId !== companyId) {
    throw new Mod01ApiError(
      409,
      'ERP_ACTIVE_SESSION_CONFLICT',
      `Ya tenés una sesión activa en "${activeOther.legalName}" (${activeOther.companyCode}). Cerrala antes de continuar.`
    );
  }

  const isCreator = Boolean(row.is_primary_owner);
  const hasErpCreds = Boolean(row.erp_credential_hash && row.erp_credential_salt);

  if (isCreator && !hasErpCreds) {
    const iamPwd = await verifyAccountPasswordById(params.sittoAccountId, currentCredential);
    if (!iamPwd.hasPassword) {
      throw new Mod01ApiError(
        403,
        'IAM_PASSWORD_REQUIRED',
        'Definí primero una contraseña en tu cuenta Centro ID.'
      );
    }
    if (!iamPwd.valid) {
      throw new Mod01ApiError(
        401,
        'ERP_CREATOR_FIRST_LOGIN_INVALID',
        'Tu contraseña actual de Centro ID no coincide.'
      );
    }
  } else if (hasErpCreds && Boolean(row.must_rotate_erp_credential)) {
    const valid = await verifyErpCompanyPassword(
      currentCredential,
      String(row.erp_credential_hash),
      String(row.erp_credential_salt)
    );
    if (!valid) {
      throw new Mod01ApiError(
        401,
        'ERP_INVALID_CREDENTIALS',
        'La credencial inicial asignada no coincide.'
      );
    }
  } else {
    throw new Mod01ApiError(
      400,
      'ERP_SETUP_NOT_REQUIRED',
      'Tu usuario ya posee una Credencial ERP definida. Ingresá normalmente desde el Portal.'
    );
  }

  const cleanHandle = params.sittoHandle.trim().replace(/^@+/, '').toLowerCase();
  await withTenantRlsTx(pool, companyId, userId, async (client) => {
    await client.query(
      `UPDATE adm_users
          SET user_code = COALESCE(NULLIF($4, ''), user_code),
              sitto_handle_cached = COALESCE(NULLIF($4, ''), sitto_handle_cached),
              erp_credential_hash = $3,
              erp_credential_salt = $5,
              erp_credential_updated_at = NOW(),
              must_rotate_erp_credential = FALSE,
              updated_at = NOW(),
              updated_by = $2
        WHERE company_id = $1 AND user_id = $2`,
      [companyId, userId, newDigest.hashHex, cleanHandle.slice(0, 40), newDigest.saltHex]
    );
  });

  const created = await createErpSession({
    companyId,
    userId,
    sittoAccountId: params.sittoAccountId,
    sittoEmail: params.sittoEmail ?? null,
    branchId:
      params.branchId ??
      (row.default_branch_id !== null && row.default_branch_id !== undefined
        ? Number(row.default_branch_id)
        : null),
    posRegister: params.posRegister ?? null,
    mfaVerified: Boolean(params.mfaVerified),
    verifyCompanyCredentials: false,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
  });

  return {
    ...created,
    companyCode: String(row.company_code),
    legalName: String(row.legal_name),
  };
}

export async function validateErpSessionByToken(params: {
  plainToken: string;
  sittoAccountId: string;
}): Promise<ErpActiveSessionValidation> {
  const tokenHash = sha256Hex(params.plainToken.trim());
  const pool = getMod01Pool();

  // Lectura puntual por hash único para resolver company_id y luego validar bajo RLS.
  const lookup = await pool.query<Record<string, unknown>>(
    `SELECT erp_session_id, company_id, user_id, sitto_account_id,
            session_epoch, active_branch_id, active_pos_register,
            is_revoked, expires_at
       FROM adm_erp_sessions
      WHERE token_hash = $1
      LIMIT 1`,
    [tokenHash]
  );

  const sess = lookup.rows[0];
  if (!sess) {
    throw new Mod01ApiError(401, 'ERP_SESSION_INVALID', 'Sesión ERP inválida o inexistente.');
  }
  if (String(sess.sitto_account_id) !== params.sittoAccountId) {
    throw new Mod01ApiError(401, 'ERP_SESSION_MISMATCH', 'La sesión ERP no corresponde a tu Sitto ID.');
  }
  if (Boolean(sess.is_revoked)) {
    throw new Mod01ApiError(401, 'ERP_SESSION_REVOKED', 'Tu sesión ERP fue revocada por administración.');
  }
  if (new Date(String(sess.expires_at)).getTime() <= Date.now()) {
    throw new Mod01ApiError(401, 'ERP_SESSION_EXPIRED', 'Tu sesión ERP expiró. Volvé a ingresar.');
  }

  const companyId = Number(sess.company_id);
  const userId = Number(sess.user_id);

  return withTenantRlsTx(pool, companyId, userId, async (client) => {
    const uRes = await client.query<Record<string, unknown>>(
      `SELECT user_id, sitto_account_id, role_code, is_primary_owner, data_scope,
              default_branch_id, allowed_branch_ids, allowed_pos_registers,
              session_epoch, membership_status, is_active, is_locked
         FROM adm_users
        WHERE company_id = $1 AND user_id = $2
        LIMIT 1`,
      [companyId, userId]
    );
    const u = uRes.rows[0];
    if (
      !u ||
      String(u.sitto_account_id ?? '') !== params.sittoAccountId ||
      !u.is_active ||
      u.is_locked ||
      String(u.membership_status) !== 'ACTIVE'
    ) {
      throw new Mod01ApiError(
        401,
        'ERP_SESSION_REVOKED',
        'Tu acceso a esta empresa fue revocado o suspendido.'
      );
    }

    const currentEpoch = Number(u.session_epoch ?? 1);
    const sessionEpoch = Number(sess.session_epoch ?? 0);
    if (sessionEpoch !== currentEpoch) {
      throw new Mod01ApiError(
        401,
        'ERP_SESSION_REVOKED',
        'Tus permisos o rol cambiaron. Tu sesión anterior fue invalidada en tiempo real.'
      );
    }

    const roleCode = normalizeErpRoleCode(String(u.role_code ?? 'SALES_REP'));
    const dataScope = normalizeErpDataScope(String(u.data_scope ?? ''), roleCode);
    const overrides = await loadUserOverridesInTx(client, companyId, userId);
    const effectivePermissions = resolveEffectivePermissions(roleCode, overrides);

    await client.query(
      `UPDATE adm_erp_sessions SET last_seen_at = NOW() WHERE erp_session_id = $1`,
      [sess.erp_session_id]
    );

    return {
      erpSessionId: String(sess.erp_session_id),
      companyId,
      userId,
      sittoAccountId: params.sittoAccountId,
      branchId:
        sess.active_branch_id !== null && sess.active_branch_id !== undefined
          ? Number(sess.active_branch_id)
          : u.default_branch_id !== null && u.default_branch_id !== undefined
          ? Number(u.default_branch_id)
          : null,
      posRegister: sess.active_pos_register ? String(sess.active_pos_register) : null,
      roleCode,
      isPrimaryOwner: Boolean(u.is_primary_owner),
      dataScope,
      allowedBranchIds: normalizeBranchIds(u.allowed_branch_ids),
      allowedPosRegisters: normalizePosRegisters(u.allowed_pos_registers),
      effectivePermissions,
      sessionEpoch: currentEpoch,
      landingRoute: resolveErpLandingRoute(roleCode),
    };
  });
}

export async function revokeErpSessionByToken(
  plainToken: string,
  reason = 'LOGOUT'
): Promise<void> {
  const tokenHash = sha256Hex(plainToken.trim());
  const pool = getMod01Pool();
  await pool.query(
    `UPDATE adm_erp_sessions
        SET is_revoked = TRUE, revoked_reason = $2
      WHERE token_hash = $1 AND is_revoked = FALSE`,
    [tokenHash, reason.slice(0, 120)]
  );
}

export async function getMemberActorContext(
  companyId: number,
  userId: number
): Promise<ErpActorRbacContext> {
  const pool = getMod01Pool();
  return withTenantRlsTx(pool, companyId, userId, async (client) => {
    const uRes = await client.query<Record<string, unknown>>(
      `SELECT role_code, is_primary_owner, data_scope, allowed_branch_ids,
              allowed_pos_registers, session_epoch
         FROM adm_users
        WHERE company_id = $1 AND user_id = $2
        LIMIT 1`,
      [companyId, userId]
    );
    const u = uRes.rows[0];
    if (!u) {
      throw new Mod01ApiError(404, 'ADM_USER_NOT_FOUND', 'Usuario no encontrado en la sociedad.');
    }
    const roleCode = normalizeErpRoleCode(String(u.role_code ?? 'OWNER_ADMIN'));
    const overrides = await loadUserOverridesInTx(client, companyId, userId);
    return {
      userId,
      companyId,
      roleCode,
      isPrimaryOwner: Boolean(u.is_primary_owner),
      dataScope: normalizeErpDataScope(String(u.data_scope ?? ''), roleCode),
      allowedBranchIds: normalizeBranchIds(u.allowed_branch_ids),
      allowedPosRegisters: normalizePosRegisters(u.allowed_pos_registers),
      effectivePermissions: resolveEffectivePermissions(roleCode, overrides),
      sessionEpoch: Number(u.session_epoch ?? 1),
      landingRoute: resolveErpLandingRoute(roleCode),
    };
  });
}

function mapInviteRow(r: Record<string, unknown>): ErpCompanyInviteDto {
  return {
    inviteId: String(r.invite_id),
    companyId: Number(r.company_id),
    inviteType: String(r.invite_type) === 'TEAM_TOKEN' ? 'TEAM_TOKEN' : 'PERSONAL',
    tokenPrefix: String(r.token_prefix),
    targetHandle: r.target_handle ? String(r.target_handle) : null,
    presetRoleCode: normalizeErpRoleCode(String(r.preset_role_code ?? 'SALES_REP')),
    presetDataScope: normalizeErpDataScope(
      String(r.preset_data_scope ?? 'OWN'),
      normalizeErpRoleCode(String(r.preset_role_code ?? 'SALES_REP'))
    ),
    presetBranchIds: normalizeBranchIds(r.preset_branch_ids),
    presetPosRegisters: normalizePosRegisters(r.preset_pos_registers),
    maxUses: Number(r.max_uses ?? 1),
    currentUses: Number(r.current_uses ?? 0),
    status: String(r.status) as ErpCompanyInviteDto['status'],
    privacyDisclosureNotice: String(r.privacy_disclosure_notice ?? ''),
    expiresAt: new Date(String(r.expires_at)).toISOString(),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

export async function listCompanyInvites(ctx: Mod01Context): Promise<ErpCompanyInviteDto[]> {
  const pool = getMod01Pool();
  return withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const res = await client.query<Record<string, unknown>>(
      `SELECT invite_id, company_id, invite_type, token_prefix, target_handle,
              preset_role_code, preset_data_scope, preset_branch_ids, preset_pos_registers,
              max_uses, current_uses, status, privacy_disclosure_notice, expires_at, created_at
         FROM adm_company_access_invites
        WHERE company_id = $1
        ORDER BY created_at DESC
        LIMIT 100`,
      [ctx.companyId]
    );
    return res.rows.map(mapInviteRow);
  });
}

export async function createCompanyInvite(
  ctx: Mod01Context,
  actor: ErpActorRbacContext,
  input: {
    inviteType?: 'PERSONAL' | 'TEAM_TOKEN';
    targetHandle?: string | null;
    targetEmail?: string | null;
    presetRoleCode?: ErpRoleCode;
    presetDataScope?: ErpDataScope;
    presetBranchIds?: number[];
    presetPosRegisters?: string[];
    maxUses?: number;
    ttlHours?: number;
  }
): Promise<{ invite: ErpCompanyInviteDto; plainToken: string }> {
  if (!hasErpPermission(actor.effectivePermissions, 'ADM.INVITES.MANAGE')) {
    throw new Mod01ApiError(
      403,
      'PERMISSION_DENIED',
      'No tenés permiso para crear invitaciones en esta empresa.'
    );
  }
  const roleCode = normalizeErpRoleCode(input.presetRoleCode ?? 'SALES_REP');
  assertCanAssignRole({
    actorRole: actor.roleCode,
    actorPermissions: actor.effectivePermissions,
    targetRole: roleCode,
  });

  const dataScope = normalizeErpDataScope(input.presetDataScope, roleCode);
  const inviteType = input.inviteType === 'TEAM_TOKEN' ? 'TEAM_TOKEN' : 'PERSONAL';
  const targetHandle = input.targetHandle?.trim().replace(/^@+/, '').toLowerCase() || null;
  const targetEmailNorm = input.targetEmail?.trim().toLowerCase() || null;
  // Privacidad: nunca almacenamos correo plano del invitado antes de aceptación.
  const targetEmailHash = targetEmailNorm ? sha256Hex(targetEmailNorm) : null;
  const maxUses =
    inviteType === 'PERSONAL'
      ? 1
      : Math.max(1, Math.min(100, Number(input.maxUses ?? 10)));
  const ttlHours = Math.max(1, Math.min(720, Number(input.ttlHours ?? 72)));
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000);
  const plainToken = generateOpaqueToken('inv');
  const tokenHash = sha256Hex(plainToken);
  const tokenPrefix = plainToken.slice(0, 12);
  const inviteId = generateUuidV7();

  const pool = getMod01Pool();
  const invite = await withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const res = await client.query<Record<string, unknown>>(
      `INSERT INTO adm_company_access_invites (
         invite_id, company_id, invite_type, token_hash, token_prefix,
         target_handle, target_email_hash, preset_role_code, preset_data_scope,
         preset_branch_ids, preset_pos_registers, max_uses, current_uses,
         status, expires_at, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, 'PENDING', $13, $14)
       RETURNING *`,
      [
        inviteId,
        ctx.companyId,
        inviteType,
        tokenHash,
        tokenPrefix,
        targetHandle,
        targetEmailHash,
        roleCode,
        dataScope,
        normalizeBranchIds(input.presetBranchIds ?? []),
        normalizePosRegisters(input.presetPosRegisters ?? []),
        maxUses,
        expiresAt,
        ctx.userId,
      ]
    );
    return mapInviteRow(res.rows[0]);
  });

  return { invite, plainToken };
}

export async function revokeCompanyInvite(
  ctx: Mod01Context,
  actor: ErpActorRbacContext,
  inviteId: string
): Promise<ErpCompanyInviteDto> {
  if (!hasErpPermission(actor.effectivePermissions, 'ADM.INVITES.MANAGE')) {
    throw new Mod01ApiError(403, 'PERMISSION_DENIED', 'No tenés permiso para revocar invitaciones.');
  }
  const pool = getMod01Pool();
  return withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const res = await client.query<Record<string, unknown>>(
      `UPDATE adm_company_access_invites
          SET status = 'REVOKED', revoked_at = NOW()
        WHERE company_id = $1 AND invite_id = $2
        RETURNING *`,
      [ctx.companyId, inviteId]
    );
    if (!res.rows.length) {
      throw new Mod01ApiError(404, 'INVITE_NOT_FOUND', 'Invitación no encontrada.');
    }
    return mapInviteRow(res.rows[0]);
  });
}

export async function previewInviteByToken(plainToken: string): Promise<{
  inviteId: string;
  companyName: string;
  companyCode: string;
  presetRoleCode: ErpRoleCode;
  presetDataScope: ErpDataScope;
  presetPosRegisters: string[];
  privacyDisclosureNotice: string;
  expiresAt: string;
}> {
  const tokenHash = sha256Hex(plainToken.trim());
  const pool = getMod01Pool();
  const res = await pool.query<Record<string, unknown>>(
    `SELECT i.invite_id, i.status, i.expires_at, i.current_uses, i.max_uses,
            i.preset_role_code, i.preset_data_scope, i.preset_pos_registers,
            i.privacy_disclosure_notice, c.legal_name, c.company_code
       FROM adm_company_access_invites i
       JOIN adm_companies c ON c.company_id = i.company_id
      WHERE i.token_hash = $1
      LIMIT 1`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) {
    throw new Mod01ApiError(404, 'INVITE_NOT_FOUND', 'Invitación inválida o inexistente.');
  }
  if (String(row.status) !== 'PENDING') {
    throw new Mod01ApiError(409, 'INVITE_UNAVAILABLE', 'Esta invitación ya fue usada o revocada.');
  }
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    throw new Mod01ApiError(410, 'INVITE_EXPIRED', 'Esta invitación expiró.');
  }
  if (Number(row.current_uses) >= Number(row.max_uses)) {
    throw new Mod01ApiError(409, 'INVITE_EXHAUSTED', 'Esta invitación alcanzó el límite de usos.');
  }
  const roleCode = normalizeErpRoleCode(String(row.preset_role_code ?? 'SALES_REP'));
  return {
    inviteId: String(row.invite_id),
    companyName: String(row.legal_name),
    companyCode: String(row.company_code),
    presetRoleCode: roleCode,
    presetDataScope: normalizeErpDataScope(String(row.preset_data_scope ?? 'OWN'), roleCode),
    presetPosRegisters: normalizePosRegisters(row.preset_pos_registers),
    privacyDisclosureNotice: String(row.privacy_disclosure_notice ?? ''),
    expiresAt: new Date(String(row.expires_at)).toISOString(),
  };
}

export async function redeemCompanyInvite(params: {
  plainToken: string;
  sittoAccountId: string;
  sittoHandle: string;
  sittoFullName: string;
  sittoEmail: string;
  acceptPrivacyConsent: boolean;
  erpPassword?: string | null;
}): Promise<{
  companyId: number;
  companyCode: string;
  companyName: string;
  userId: number;
  roleCode: ErpRoleCode;
  dataScope: ErpDataScope;
  landingRoute: string;
}> {
  if (!params.acceptPrivacyConsent) {
    throw new Mod01ApiError(
      422,
      'PRIVACY_CONSENT_REQUIRED',
      'Debés aceptar explícitamente compartir tu handle, nombre y correo operativo con la empresa para ingresar.'
    );
  }

  const tokenHash = sha256Hex(params.plainToken.trim());
  const pool = getMod01Pool();

  const lookup = await pool.query<Record<string, unknown>>(
    `SELECT i.*, c.company_code, c.legal_name
       FROM adm_company_access_invites i
       JOIN adm_companies c ON c.company_id = i.company_id
      WHERE i.token_hash = $1
      LIMIT 1`,
    [tokenHash]
  );
  const pre = lookup.rows[0];
  if (!pre) {
    throw new Mod01ApiError(404, 'INVITE_NOT_FOUND', 'Invitación inválida o inexistente.');
  }
  const companyId = Number(pre.company_id);

  const result = await withTenantRlsTx(pool, companyId, 0, async (client) => {
    const invRes = await client.query<Record<string, unknown>>(
      `SELECT * FROM adm_company_access_invites
        WHERE company_id = $1 AND invite_id = $2
        FOR UPDATE`,
      [companyId, pre.invite_id]
    );
    const inv = invRes.rows[0];
    if (!inv || String(inv.status) !== 'PENDING') {
      throw new Mod01ApiError(409, 'INVITE_UNAVAILABLE', 'Esta invitación ya no está disponible.');
    }
    if (new Date(String(inv.expires_at)).getTime() <= Date.now()) {
      await client.query(
        `UPDATE adm_company_access_invites SET status = 'EXPIRED' WHERE invite_id = $1`,
        [inv.invite_id]
      );
      throw new Mod01ApiError(410, 'INVITE_EXPIRED', 'Esta invitación expiró.');
    }
    if (Number(inv.current_uses) >= Number(inv.max_uses)) {
      throw new Mod01ApiError(409, 'INVITE_EXHAUSTED', 'Límite de usos alcanzado.');
    }

    if (String(inv.invite_type) === 'PERSONAL') {
      const targetHandle = inv.target_handle ? String(inv.target_handle).toLowerCase() : null;
      const targetEmailHash = inv.target_email_hash ? String(inv.target_email_hash) : null;
      const myHandle = params.sittoHandle.trim().replace(/^@+/, '').toLowerCase();
      const myEmailHash = sha256Hex(params.sittoEmail.trim().toLowerCase());
      const handleOk = !targetHandle || targetHandle === myHandle;
      const emailOk = !targetEmailHash || targetEmailHash === myEmailHash;
      if (!handleOk || !emailOk) {
        throw new Mod01ApiError(
          403,
          'INVITE_TARGET_MISMATCH',
          'Esta invitación personal fue emitida para otra cuenta Sitto ID.'
        );
      }
    }

    const roleCode = normalizeErpRoleCode(String(inv.preset_role_code ?? 'SALES_REP'));
    const dataScope = normalizeErpDataScope(String(inv.preset_data_scope ?? 'OWN'), roleCode);
    const branchIds = normalizeBranchIds(inv.preset_branch_ids);
    const posRegisters = normalizePosRegisters(inv.preset_pos_registers);
    const userCode = params.sittoHandle.trim().replace(/^@+/, '').slice(0, 40) || `u-${params.sittoAccountId.slice(0, 8)}`;

    const existingUser = await client.query<Record<string, unknown>>(
      `SELECT user_id, session_epoch FROM adm_users
        WHERE company_id = $1 AND (sitto_account_id = $2 OR LOWER(email) = LOWER($3))
        LIMIT 1`,
      [companyId, params.sittoAccountId, params.sittoEmail]
    );

    const credDigest = params.erpPassword?.trim()
      ? await hashErpCompanyPassword(params.erpPassword)
      : null;

    let userId: number;
    let sessionEpoch = 1;
    if (existingUser.rows.length > 0) {
      userId = Number(existingUser.rows[0].user_id);
      sessionEpoch = Number(existingUser.rows[0].session_epoch ?? 1) + 1;
      await client.query(
        `UPDATE adm_users
            SET sitto_account_id = $3,
                sitto_handle_cached = $4,
                full_name = $5,
                role_code = $6,
                data_scope = $7,
                allowed_branch_ids = $8,
                allowed_pos_registers = $9,
                is_active = TRUE,
                membership_status = 'ACTIVE',
                session_epoch = $10,
                privacy_consent_accepted_at = NOW(),
                linked_at = NOW(),
                erp_credential_hash = COALESCE($11::TEXT, erp_credential_hash),
                erp_credential_salt = COALESCE($12::TEXT, erp_credential_salt),
                erp_credential_updated_at = CASE WHEN $11::TEXT IS NOT NULL THEN NOW() ELSE erp_credential_updated_at END,
                updated_at = NOW()
          WHERE company_id = $1 AND user_id = $2`,
        [
          companyId,
          userId,
          params.sittoAccountId,
          userCode,
          params.sittoFullName.slice(0, 150),
          roleCode,
          dataScope,
          branchIds,
          posRegisters,
          sessionEpoch,
          credDigest?.hashHex ?? null,
          credDigest?.saltHex ?? null,
        ]
      );
    } else {
      const ins = await client.query<Record<string, unknown>>(
        `INSERT INTO adm_users (
           company_id, user_code, full_name, email, is_superuser, is_active,
           license_type, sitto_account_id, sitto_handle_cached,
           role_code, is_primary_owner, data_scope,
           default_branch_id, allowed_branch_ids, allowed_pos_registers,
           session_epoch, membership_status, privacy_consent_accepted_at, linked_at,
           erp_credential_hash, erp_credential_salt, erp_credential_updated_at,
           created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5, TRUE,
           'PROFESSIONAL', $6, $2,
           $7, FALSE, $8,
           $9, $10, $11,
           1, 'ACTIVE', NOW(), NOW(),
           $12::TEXT, $13::TEXT, CASE WHEN $12::TEXT IS NOT NULL THEN NOW() ELSE NULL END,
           0, 0
         ) RETURNING user_id`,
        [
          companyId,
          userCode,
          params.sittoFullName.slice(0, 150),
          params.sittoEmail.trim().toLowerCase(),
          roleCode === 'OWNER_ADMIN',
          params.sittoAccountId,
          roleCode,
          dataScope,
          branchIds[0] ?? null,
          branchIds,
          posRegisters,
          credDigest?.hashHex ?? null,
          credDigest?.saltHex ?? null,
        ]
      );
      userId = Number(ins.rows[0].user_id);
    }

    await client.query(
      `INSERT INTO adm_company_invite_redemptions (
         redemption_id, invite_id, company_id, sitto_account_id, adm_user_id, privacy_accepted
       ) VALUES ($1, $2, $3, $4, $5, TRUE)
       ON CONFLICT (invite_id, sitto_account_id) DO NOTHING`,
      [generateUuidV7(), inv.invite_id, companyId, params.sittoAccountId, userId]
    );

    const nextUses = Number(inv.current_uses) + 1;
    const nextStatus = nextUses >= Number(inv.max_uses) ? 'REDEEMED' : 'PENDING';
    await client.query(
      `UPDATE adm_company_access_invites
          SET current_uses = $2, status = $3
        WHERE invite_id = $1`,
      [inv.invite_id, nextUses, nextStatus]
    );

    const landingRoute = resolveErpLandingRoute(roleCode);
    await client.query(
      `INSERT INTO adm_iam_sync_outbox (company_id, sitto_account_id, event_type, payload)
       VALUES ($1, $2, 'MEMBERSHIP_UPSERT', $3::JSONB)`,
      [
        companyId,
        params.sittoAccountId,
        JSON.stringify({
          companyCode: String(pre.company_code),
          companyName: String(pre.legal_name),
          roleCode,
          membershipStatus: 'ACTIVE',
          isPrimaryOwner: false,
          sessionEpoch,
          landingRoute,
        }),
      ]
    );

    return {
      companyId,
      companyCode: String(pre.company_code),
      companyName: String(pre.legal_name),
      userId,
      roleCode,
      dataScope,
      landingRoute,
      branchIds,
      posRegisters,
      userCode,
      sessionEpoch,
    };
  });

  await syncMemberToMod02BestEffort({
    companyCode: result.companyCode,
    userCode: result.userCode,
    fullName: params.sittoFullName,
    sittoAccountId: params.sittoAccountId,
    roleCode: result.roleCode,
    dataScope: result.dataScope,
    branchIds: result.branchIds,
    posRegisters: result.posRegisters,
    isActive: true,
    membershipStatus: 'ACTIVE',
    sessionEpoch: result.sessionEpoch,
  });

  await processIamSyncOutboxBatch(20).catch(() => undefined);

  return {
    companyId: result.companyId,
    companyCode: result.companyCode,
    companyName: result.companyName,
    userId: result.userId,
    roleCode: result.roleCode,
    dataScope: result.dataScope,
    landingRoute: result.landingRoute,
  };
}

export async function listCompanyMembers(ctx: Mod01Context): Promise<ErpCompanyMemberDto[]> {
  const pool = getMod01Pool();
  return withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const res = await client.query<Record<string, unknown>>(
      `SELECT user_id, company_id, user_code, full_name, email,
              sitto_account_id, sitto_handle_cached, role_code, is_primary_owner,
              data_scope, default_branch_id, allowed_branch_ids, allowed_pos_registers,
              membership_status, is_active, session_epoch, privacy_consent_accepted_at,
              (erp_credential_hash IS NOT NULL AND erp_credential_salt IS NOT NULL) AS has_erp_credentials,
              must_rotate_erp_credential,
              erp_credential_updated_at
         FROM adm_users
        WHERE company_id = $1
        ORDER BY is_primary_owner DESC, user_id ASC
        LIMIT 100`,
      [ctx.companyId]
    );
    const members: ErpCompanyMemberDto[] = [];
    for (const r of res.rows) {
      const uid = Number(r.user_id);
      const roleCode = normalizeErpRoleCode(String(r.role_code ?? 'SALES_REP'));
      const overrides = await loadUserOverridesInTx(client, ctx.companyId, uid);
      members.push({
        userId: uid,
        companyId: Number(r.company_id),
        userCode: String(r.user_code),
        fullName: String(r.full_name),
        email: String(r.email),
        sittoAccountId: r.sitto_account_id ? String(r.sitto_account_id) : null,
        sittoHandleCached: r.sitto_handle_cached ? String(r.sitto_handle_cached) : null,
        roleCode,
        isPrimaryOwner: Boolean(r.is_primary_owner),
        dataScope: normalizeErpDataScope(String(r.data_scope ?? ''), roleCode),
        defaultBranchId:
          r.default_branch_id !== null && r.default_branch_id !== undefined
            ? Number(r.default_branch_id)
            : null,
        allowedBranchIds: normalizeBranchIds(r.allowed_branch_ids),
        allowedPosRegisters: normalizePosRegisters(r.allowed_pos_registers),
        membershipStatus: normalizeErpMembershipStatus(String(r.membership_status ?? 'ACTIVE')),
        isActive: Boolean(r.is_active),
        sessionEpoch: Number(r.session_epoch ?? 1),
        privacyConsentAcceptedAt: r.privacy_consent_accepted_at
          ? new Date(String(r.privacy_consent_accepted_at)).toISOString()
          : null,
        hasErpCredentials: Boolean(r.has_erp_credentials),
        mustRotateErpCredential: Boolean(r.must_rotate_erp_credential),
        erpCredentialUpdatedAt: r.erp_credential_updated_at
          ? new Date(String(r.erp_credential_updated_at)).toISOString()
          : null,
        overrides,
        landingRoute: resolveErpLandingRoute(roleCode),
      });
    }
    return members;
  });
}

export async function provisionCompanyMemberWithCredentials(
  ctx: Mod01Context,
  actor: ErpActorRbacContext,
  input: {
    sittoHandle: string;
    userCode?: string;
    erpPassword: string;
    roleCode?: ErpRoleCode;
    dataScope?: ErpDataScope;
    allowedBranchIds?: number[];
    allowedPosRegisters?: string[];
    mustRotateOnFirstLogin?: boolean;
  }
): Promise<ErpCompanyMemberDto> {
  if (!hasErpPermission(actor.effectivePermissions, 'ADM.USERS.MANAGE')) {
    throw new Mod01ApiError(
      403,
      'PERMISSION_DENIED',
      'No tenés permiso para registrar usuarios en esta empresa.'
    );
  }

  const cleanHandle = String(input.sittoHandle ?? '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (!cleanHandle) {
    throw new Mod01ApiError(
      422,
      'INVALID_SITTO_HANDLE',
      'Indicá el @handle de Sitto ID del usuario que querés vincular.'
    );
  }

  const roleCode = normalizeErpRoleCode(input.roleCode ?? 'SALES_REP');
  assertCanAssignRole({
    actorRole: actor.roleCode,
    actorPermissions: actor.effectivePermissions,
    targetRole: roleCode,
  });
  const dataScope = normalizeErpDataScope(input.dataScope, roleCode);
  const credDigest = await hashErpCompanyPassword(input.erpPassword);

  const rawUserCode = (input.userCode?.trim() || cleanHandle).slice(0, 40);
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(rawUserCode)) {
    throw new Mod01ApiError(
      422,
      'INVALID_USER_CODE',
      'El usuario ERP debe tener entre 3 y 40 caracteres (letras, números, punto, guion o guion bajo).'
    );
  }

  // Consulta read-only a Centro ID (sin FK cross-DB)
  const iamRes = await getIamPgPool().query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
  }>(
    `SELECT sitto_account_id::text, handle, full_name, primary_email
       FROM iam_accounts
      WHERE LOWER(handle) = LOWER($1)
        AND status = 'ACTIVE'
      LIMIT 1`,
    [cleanHandle]
  );
  const iamAcc = iamRes.rows[0];
  if (!iamAcc) {
    throw new Mod01ApiError(
      404,
      'SITTO_ACCOUNT_NOT_FOUND',
      `No se encontró una cuenta Sitto ID activa con el handle @${cleanHandle}.`
    );
  }

  const allowedBranchIds = normalizeBranchIds(input.allowedBranchIds ?? []);
  const allowedPosRegisters = normalizePosRegisters(input.allowedPosRegisters ?? []);

  const pool = getMod01Pool();
  const created = await withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const companyRes = await client.query<{ company_code: string; legal_name: string }>(
      `SELECT company_code, legal_name FROM adm_companies WHERE company_id = $1 LIMIT 1`,
      [ctx.companyId]
    );
    const comp = companyRes.rows[0];
    if (!comp) {
      throw new Mod01ApiError(404, 'COMPANY_NOT_FOUND', 'Empresa no encontrada.');
    }

    const dup = await client.query<{ user_id: number }>(
      `SELECT user_id FROM adm_users
        WHERE company_id = $1
          AND (sitto_account_id = $2 OR LOWER(user_code) = LOWER($3))
        LIMIT 1`,
      [ctx.companyId, iamAcc.sitto_account_id, rawUserCode]
    );
    if (dup.rows.length > 0) {
      throw new Mod01ApiError(
        409,
        'MEMBER_ALREADY_EXISTS',
        'Esa cuenta Sitto ID o usuario ERP ya está registrado en esta empresa. Usá "Rotar clave ERP" para actualizar sus credenciales.'
      );
    }

    const ins = await client.query<Record<string, unknown>>(
      `INSERT INTO adm_users (
         company_id, user_code, full_name, email, is_superuser, is_active,
         license_type, sitto_account_id, sitto_handle_cached,
         role_code, is_primary_owner, data_scope,
         default_branch_id, allowed_branch_ids, allowed_pos_registers,
         session_epoch, membership_status, linked_at,
         erp_credential_hash, erp_credential_salt, erp_credential_updated_at,
         must_rotate_erp_credential,
         created_by, updated_by
       ) VALUES (
         $1, $2, $3, $4, $5, TRUE,
         'PROFESSIONAL', $6, $7,
         $8, FALSE, $9,
         $10, $11, $12,
         1, 'ACTIVE', NOW(),
         $13, $14, NOW(),
         $16,
         $15, $15
       ) RETURNING *`,
      [
        ctx.companyId,
        rawUserCode,
        iamAcc.full_name.slice(0, 150),
        iamAcc.primary_email.trim().toLowerCase(),
        roleCode === 'OWNER_ADMIN',
        iamAcc.sitto_account_id,
        iamAcc.handle.slice(0, 64),
        roleCode,
        dataScope,
        allowedBranchIds[0] ?? null,
        allowedBranchIds,
        allowedPosRegisters,
        credDigest.hashHex,
        credDigest.saltHex,
        ctx.userId,
        Boolean(input.mustRotateOnFirstLogin),
      ]
    );
    const r = ins.rows[0];
    const userId = Number(r.user_id);

    await client.query(
      `INSERT INTO adm_iam_sync_outbox (company_id, sitto_account_id, event_type, payload)
       VALUES ($1, $2, 'MEMBERSHIP_UPSERT', $3::JSONB)`,
      [
        ctx.companyId,
        iamAcc.sitto_account_id,
        JSON.stringify({
          companyCode: String(comp.company_code),
          companyName: String(comp.legal_name),
          roleCode,
          membershipStatus: 'ACTIVE',
          isPrimaryOwner: false,
          sessionEpoch: 1,
          landingRoute: resolveErpLandingRoute(roleCode),
        }),
      ]
    );

    return {
      companyCode: String(comp.company_code),
      dto: {
        userId,
        companyId: ctx.companyId,
        userCode: rawUserCode,
        fullName: iamAcc.full_name.slice(0, 150),
        email: iamAcc.primary_email.trim().toLowerCase(),
        sittoAccountId: iamAcc.sitto_account_id,
        sittoHandleCached: iamAcc.handle.slice(0, 64),
        roleCode,
        isPrimaryOwner: false,
        dataScope,
        defaultBranchId: allowedBranchIds[0] ?? null,
        allowedBranchIds,
        allowedPosRegisters,
        membershipStatus: 'ACTIVE',
        isActive: true,
        sessionEpoch: 1,
        privacyConsentAcceptedAt: null,
        hasErpCredentials: true,
        mustRotateErpCredential: Boolean(input.mustRotateOnFirstLogin),
        erpCredentialUpdatedAt: new Date().toISOString(),
        overrides: [],
        landingRoute: resolveErpLandingRoute(roleCode),
      } satisfies ErpCompanyMemberDto,
    };
  });

  await syncMemberToMod02BestEffort({
    companyCode: created.companyCode,
    userCode: created.dto.userCode,
    fullName: created.dto.fullName,
    sittoAccountId: created.dto.sittoAccountId,
    roleCode: created.dto.roleCode,
    dataScope: created.dto.dataScope,
    branchIds: created.dto.allowedBranchIds,
    posRegisters: created.dto.allowedPosRegisters,
    isActive: true,
    membershipStatus: 'ACTIVE',
    sessionEpoch: 1,
  });

  return created.dto;
}

export async function updateMemberGovernance(
  ctx: Mod01Context,
  actor: ErpActorRbacContext,
  input: {
    targetUserId: number;
    roleCode?: ErpRoleCode;
    dataScope?: ErpDataScope;
    allowedBranchIds?: number[];
    allowedPosRegisters?: string[];
    membershipStatus?: ErpMembershipStatus;
    isActive?: boolean;
    overrides?: ErpPermissionOverride[];
    userCode?: string;
    newErpPassword?: string;
    mustRotateOnFirstLogin?: boolean;
  }
): Promise<ErpCompanyMemberDto> {
  if (!hasErpPermission(actor.effectivePermissions, 'ADM.USERS.MANAGE')) {
    throw new Mod01ApiError(403, 'PERMISSION_DENIED', 'No tenés permiso para gestionar miembros.');
  }

  const pool = getMod01Pool();
  const updated = await withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const curRes = await client.query<Record<string, unknown>>(
      `SELECT u.*, c.company_code, c.legal_name
         FROM adm_users u
         JOIN adm_companies c ON c.company_id = u.company_id
        WHERE u.company_id = $1 AND u.user_id = $2
        FOR UPDATE`,
      [ctx.companyId, input.targetUserId]
    );
    const cur = curRes.rows[0];
    if (!cur) {
      throw new Mod01ApiError(404, 'ADM_USER_NOT_FOUND', 'Miembro no encontrado.');
    }

    const currentRole = normalizeErpRoleCode(String(cur.role_code ?? 'SALES_REP'));
    const nextRole = input.roleCode ? normalizeErpRoleCode(input.roleCode) : currentRole;
    assertCanAssignRole({
      actorRole: actor.roleCode,
      actorPermissions: actor.effectivePermissions,
      targetRole: nextRole,
      currentTargetRole: currentRole,
      requestedOverrides: input.overrides,
    });

    const nextScope = input.dataScope
      ? normalizeErpDataScope(input.dataScope, nextRole)
      : normalizeErpDataScope(String(cur.data_scope ?? ''), nextRole);
    const nextBranches =
      input.allowedBranchIds !== undefined
        ? normalizeBranchIds(input.allowedBranchIds)
        : normalizeBranchIds(cur.allowed_branch_ids);
    const nextPos =
      input.allowedPosRegisters !== undefined
        ? normalizePosRegisters(input.allowedPosRegisters)
        : normalizePosRegisters(cur.allowed_pos_registers);
    const nextStatus = input.membershipStatus
      ? normalizeErpMembershipStatus(input.membershipStatus)
      : normalizeErpMembershipStatus(String(cur.membership_status ?? 'ACTIVE'));
    const nextActive =
      input.isActive !== undefined
        ? Boolean(input.isActive)
        : nextStatus === 'ACTIVE'
        ? Boolean(cur.is_active)
        : false;
    const nextEpoch = Number(cur.session_epoch ?? 1) + 1;
    const rotatedCred = input.newErpPassword?.trim()
      ? await hashErpCompanyPassword(input.newErpPassword)
      : null;
    const nextUserCode = input.userCode?.trim()
      ? input.userCode.trim().slice(0, 40)
      : String(cur.user_code);
    if (input.userCode?.trim() && !/^[A-Za-z0-9._-]{3,40}$/.test(nextUserCode)) {
      throw new Mod01ApiError(
        422,
        'INVALID_USER_CODE',
        'El usuario ERP debe tener entre 3 y 40 caracteres (letras, números, punto, guion o guion bajo).'
      );
    }

    const nextMustRotate =
      rotatedCred && input.mustRotateOnFirstLogin !== undefined
        ? Boolean(input.mustRotateOnFirstLogin)
        : Boolean(cur.must_rotate_erp_credential);

    await client.query(
      `UPDATE adm_users
          SET user_code = $11,
              role_code = $3::VARCHAR,
              is_superuser = ($3::VARCHAR = 'OWNER_ADMIN'),
              data_scope = $4,
              allowed_branch_ids = $5,
              allowed_pos_registers = $6,
              membership_status = $7,
              is_active = $8,
              session_epoch = $9,
              erp_credential_hash = COALESCE($12::TEXT, erp_credential_hash),
              erp_credential_salt = COALESCE($13::TEXT, erp_credential_salt),
              erp_credential_updated_at = CASE WHEN $12::TEXT IS NOT NULL THEN NOW() ELSE erp_credential_updated_at END,
              must_rotate_erp_credential = $14,
              updated_at = NOW(),
              updated_by = $10,
              version = version + 1
        WHERE company_id = $1 AND user_id = $2`,
      [
        ctx.companyId,
        input.targetUserId,
        nextRole,
        nextScope,
        nextBranches,
        nextPos,
        nextStatus,
        nextActive,
        nextEpoch,
        ctx.userId,
        nextUserCode,
        rotatedCred?.hashHex ?? null,
        rotatedCred?.saltHex ?? null,
        nextMustRotate,
      ]
    );

    if (input.overrides !== undefined) {
      await client.query(
        `DELETE FROM adm_user_permission_overrides WHERE company_id = $1 AND user_id = $2`,
        [ctx.companyId, input.targetUserId]
      );
      for (const ov of input.overrides) {
        const permCode = String(ov.permissionCode ?? '').trim().toUpperCase();
        if (!permCode) continue;
        await client.query(
          `INSERT INTO adm_user_permission_overrides (
             company_id, user_id, permission_code, effect, granted_by, reason
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            ctx.companyId,
            input.targetUserId,
            permCode,
            ov.effect === 'DENY' ? 'DENY' : 'GRANT',
            ctx.userId,
            String(ov.reason ?? '').slice(0, 240),
          ]
        );
      }
    }

    // Revocación inmediata de todas las sesiones ERP activas del miembro afectado
    await client.query(
      `UPDATE adm_erp_sessions
          SET is_revoked = TRUE,
              revoked_reason = $3
        WHERE company_id = $1 AND user_id = $2 AND is_revoked = FALSE`,
      [
        ctx.companyId,
        input.targetUserId,
        nextStatus === 'ACTIVE' && nextActive ? 'RBAC_CHANGED' : 'MEMBER_REVOKED',
      ]
    );

    const sittoAccountId = cur.sitto_account_id ? String(cur.sitto_account_id) : null;
    if (sittoAccountId) {
      const eventType =
        nextStatus === 'ACTIVE' && nextActive ? 'MEMBERSHIP_UPSERT' : 'MEMBERSHIP_REVOKED';
      await client.query(
        `INSERT INTO adm_iam_sync_outbox (company_id, sitto_account_id, event_type, payload)
         VALUES ($1, $2, $3, $4::JSONB)`,
        [
          ctx.companyId,
          sittoAccountId,
          eventType,
          JSON.stringify({
            companyCode: String(cur.company_code),
            companyName: String(cur.legal_name),
            roleCode: nextRole,
            membershipStatus: nextActive ? nextStatus : 'REVOKED',
            isPrimaryOwner: Boolean(cur.is_primary_owner),
            sessionEpoch: nextEpoch,
            landingRoute: resolveErpLandingRoute(nextRole),
          }),
        ]
      );
    }

    const overrides = await loadUserOverridesInTx(client, ctx.companyId, input.targetUserId);
    return {
      companyCode: String(cur.company_code),
      dto: {
        userId: input.targetUserId,
        companyId: ctx.companyId,
        userCode: nextUserCode,
        fullName: String(cur.full_name),
        email: String(cur.email),
        sittoAccountId,
        sittoHandleCached: cur.sitto_handle_cached ? String(cur.sitto_handle_cached) : null,
        roleCode: nextRole,
        isPrimaryOwner: Boolean(cur.is_primary_owner),
        dataScope: nextScope,
        defaultBranchId:
          cur.default_branch_id !== null && cur.default_branch_id !== undefined
            ? Number(cur.default_branch_id)
            : null,
        allowedBranchIds: nextBranches,
        allowedPosRegisters: nextPos,
        membershipStatus: nextStatus,
        isActive: nextActive,
        sessionEpoch: nextEpoch,
        privacyConsentAcceptedAt: cur.privacy_consent_accepted_at
          ? new Date(String(cur.privacy_consent_accepted_at)).toISOString()
          : null,
        hasErpCredentials: Boolean(rotatedCred || (cur.erp_credential_hash && cur.erp_credential_salt)),
        mustRotateErpCredential: nextMustRotate,
        erpCredentialUpdatedAt: rotatedCred
          ? new Date().toISOString()
          : cur.erp_credential_updated_at
            ? new Date(String(cur.erp_credential_updated_at)).toISOString()
            : null,
        overrides,
        landingRoute: resolveErpLandingRoute(nextRole),
      } satisfies ErpCompanyMemberDto,
    };
  });

  await syncMemberToMod02BestEffort({
    companyCode: updated.companyCode,
    userCode: updated.dto.userCode,
    fullName: updated.dto.fullName,
    sittoAccountId: updated.dto.sittoAccountId,
    roleCode: updated.dto.roleCode,
    dataScope: updated.dto.dataScope,
    branchIds: updated.dto.allowedBranchIds,
    posRegisters: updated.dto.allowedPosRegisters,
    isActive: updated.dto.isActive,
    membershipStatus: updated.dto.membershipStatus,
    sessionEpoch: updated.dto.sessionEpoch,
  });

  await processIamSyncOutboxBatch(20).catch(() => undefined);
  return updated.dto;
}

export async function getCompanyAuthPolicy(
  ctx: Mod01Context
): Promise<ErpCompanyAuthPolicyDto> {
  const pool = getMod01Pool();
  return withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const res = await client.query<Record<string, unknown>>(
      `SELECT * FROM adm_company_auth_policies WHERE company_id = $1 LIMIT 1`,
      [ctx.companyId]
    );
    const r = res.rows[0];
    if (!r) {
      return {
        companyId: ctx.companyId,
        allowedAuthMethods: ['PASSWORD'],
        requireMfaInErp: false,
        allowedEmailDomains: [],
        ipAllowlist: [],
        erpSessionMaxHours: 12,
        updatedAt: null,
      };
    }
    return {
      companyId: Number(r.company_id),
      allowedAuthMethods: Array.isArray(r.allowed_auth_methods)
        ? r.allowed_auth_methods.map(String)
        : ['PASSWORD'],
      requireMfaInErp: Boolean(r.require_mfa_in_erp),
      allowedEmailDomains: Array.isArray(r.allowed_email_domains)
        ? r.allowed_email_domains.map(String)
        : [],
      ipAllowlist: Array.isArray(r.ip_allowlist) ? r.ip_allowlist.map(String) : [],
      erpSessionMaxHours: Number(r.erp_session_max_hours ?? 12),
      updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : null,
    };
  });
}

export async function updateCompanyAuthPolicy(
  ctx: Mod01Context,
  actor: ErpActorRbacContext,
  patch: Partial<{
    requireMfaInErp: boolean;
    allowedEmailDomains: string[];
    ipAllowlist: string[];
    erpSessionMaxHours: number;
  }>
): Promise<ErpCompanyAuthPolicyDto> {
  if (!hasErpPermission(actor.effectivePermissions, 'ADM.SECURITY.MANAGE')) {
    throw new Mod01ApiError(
      403,
      'PERMISSION_DENIED',
      'Solo OWNER_ADMIN puede modificar la política de seguridad de la empresa.'
    );
  }
  const pool = getMod01Pool();
  return withTenantRlsTx(pool, ctx.companyId, ctx.userId, async (client) => {
    const hours = Math.max(1, Math.min(168, Number(patch.erpSessionMaxHours ?? 12)));
    const domains = (patch.allowedEmailDomains ?? [])
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    const ips = (patch.ipAllowlist ?? []).map((i) => i.trim()).filter(Boolean);
    const res = await client.query<Record<string, unknown>>(
      `INSERT INTO adm_company_auth_policies (
         company_id, allowed_auth_methods, require_mfa_in_erp,
         allowed_email_domains, ip_allowlist, erp_session_max_hours,
         updated_by, updated_at
       ) VALUES ($1, ARRAY['PASSWORD'], $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (company_id) DO UPDATE
         SET require_mfa_in_erp = EXCLUDED.require_mfa_in_erp,
             allowed_email_domains = EXCLUDED.allowed_email_domains,
             ip_allowlist = EXCLUDED.ip_allowlist,
             erp_session_max_hours = EXCLUDED.erp_session_max_hours,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()
       RETURNING *`,
      [ctx.companyId, Boolean(patch.requireMfaInErp), domains, ips, hours, ctx.userId]
    );
    const r = res.rows[0];
    return {
      companyId: Number(r.company_id),
      allowedAuthMethods: ['PASSWORD'],
      requireMfaInErp: Boolean(r.require_mfa_in_erp),
      allowedEmailDomains: Array.isArray(r.allowed_email_domains)
        ? r.allowed_email_domains.map(String)
        : [],
      ipAllowlist: Array.isArray(r.ip_allowlist) ? r.ip_allowlist.map(String) : [],
      erpSessionMaxHours: Number(r.erp_session_max_hours ?? 12),
      updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : null,
    };
  });
}

async function syncMemberToMod02BestEffort(payload: {
  companyCode: string;
  userCode: string;
  fullName: string;
  sittoAccountId: string | null;
  roleCode: ErpRoleCode;
  dataScope: ErpDataScope;
  branchIds: number[];
  posRegisters: string[];
  isActive: boolean;
  membershipStatus: ErpMembershipStatus;
  sessionEpoch: number;
}): Promise<void> {
  try {
    const mod02Pool = getMod02Pool();
    const cRes = await mod02Pool.query<{ company_id: number }>(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [payload.companyCode]
    );
    if (!cRes.rows.length) return;
    const mod02CompanyId = Number(cRes.rows[0].company_id);
    await mod02Pool.query(
      `INSERT INTO adm_users (
         company_id, user_code, full_name, is_superuser, is_active,
         sitto_account_id, role_code, data_scope, allowed_branch_ids,
         allowed_pos_registers, session_epoch, membership_status, linked_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
       ON CONFLICT (company_id, user_code) DO UPDATE
         SET full_name = EXCLUDED.full_name,
             is_superuser = EXCLUDED.is_superuser,
             is_active = EXCLUDED.is_active,
             sitto_account_id = EXCLUDED.sitto_account_id,
             role_code = EXCLUDED.role_code,
             data_scope = EXCLUDED.data_scope,
             allowed_branch_ids = EXCLUDED.allowed_branch_ids,
             allowed_pos_registers = EXCLUDED.allowed_pos_registers,
             session_epoch = EXCLUDED.session_epoch,
             membership_status = EXCLUDED.membership_status`,
      [
        mod02CompanyId,
        payload.userCode,
        payload.fullName.slice(0, 150),
        payload.roleCode === 'OWNER_ADMIN',
        payload.isActive,
        payload.sittoAccountId,
        payload.roleCode,
        payload.dataScope,
        payload.branchIds,
        payload.posRegisters,
        payload.sessionEpoch,
        payload.membershipStatus,
      ]
    );
  } catch {
    // Best-effort cross-DB sync
  }
}

/**
 * Worker Outbox (FOR UPDATE SKIP LOCKED): proyecta membresías ERP ligeras
 * hacia sitto_iam_db.iam_erp_memberships_projection sin Foreign Keys cross-DB.
 */
export async function processIamSyncOutboxBatch(limit = 50): Promise<{
  processed: number;
  failed: number;
}> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const mod01Pool = getMod01Pool();
  const iamPool = getIamPgPool();
  let processed = 0;
  let failed = 0;

  const client = await mod01Pool.connect();
  try {
    await client.query('BEGIN');
    const batch = await client.query<{
      outbox_id: string | number;
      company_id: string | number;
      sitto_account_id: string;
      event_type: string;
      payload: Record<string, unknown>;
    }>(
      `SELECT outbox_id, company_id, sitto_account_id, event_type, payload
         FROM adm_iam_sync_outbox
        WHERE status = 'PENDING' AND available_at <= NOW()
        ORDER BY outbox_id ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      [safeLimit]
    );

    for (const row of batch.rows) {
      try {
        const p = row.payload ?? {};
        const erpCompanyId = Number(row.company_id);
        const companyCode = String(p.companyCode ?? `CO-${erpCompanyId}`).slice(0, 64);
        const companyName = String(p.companyName ?? companyCode).slice(0, 200);
        const roleCode = String(p.roleCode ?? 'SALES_REP').slice(0, 32);
        const membershipStatus =
          row.event_type === 'MEMBERSHIP_REVOKED'
            ? 'REVOKED'
            : String(p.membershipStatus ?? 'ACTIVE').slice(0, 20);
        const isPrimaryOwner = Boolean(p.isPrimaryOwner);
        const sessionEpoch = Math.max(1, Number(p.sessionEpoch ?? 1));
        const landingRoute = String(p.landingRoute ?? '/erp').slice(0, 80);

        await iamPool.query(
          `INSERT INTO iam_erp_memberships_projection (
             projection_id, sitto_account_id, erp_company_id,
             company_code, company_name, role_code, membership_status,
             is_primary_owner, session_epoch, landing_route, synced_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
           ON CONFLICT (sitto_account_id, erp_company_id) DO UPDATE
             SET company_code = EXCLUDED.company_code,
                 company_name = EXCLUDED.company_name,
                 role_code = EXCLUDED.role_code,
                 membership_status = EXCLUDED.membership_status,
                 is_primary_owner = EXCLUDED.is_primary_owner,
                 session_epoch = EXCLUDED.session_epoch,
                 landing_route = EXCLUDED.landing_route,
                 synced_at = NOW()`,
          [
            generateUuidV7(),
            row.sitto_account_id,
            erpCompanyId,
            companyCode,
            companyName,
            roleCode,
            membershipStatus,
            isPrimaryOwner,
            sessionEpoch,
            landingRoute,
          ]
        );

        await client.query(
          `UPDATE adm_iam_sync_outbox
              SET status = 'DONE', processed_at = NOW(), last_error = NULL
            WHERE outbox_id = $1`,
          [row.outbox_id]
        );
        processed += 1;
      } catch (err) {
        failed += 1;
        const code = parsePgErrorCode(err);
        const message = err instanceof Error ? err.message : String(err);
        // Si la cuenta IAM no existe aún (ej. test aislado), marcamos intento y backoff.
        await client.query(
          `UPDATE adm_iam_sync_outbox
              SET attempts = attempts + 1,
                  last_error = $2,
                  available_at = NOW() + INTERVAL '30 seconds',
                  status = CASE WHEN attempts + 1 >= 5 THEN 'FAILED' ELSE 'PENDING' END
            WHERE outbox_id = $1`,
          [row.outbox_id, `${code}: ${message}`.slice(0, 500)]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  return { processed, failed };
}
