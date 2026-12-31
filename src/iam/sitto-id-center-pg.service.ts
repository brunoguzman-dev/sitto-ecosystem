// ============================================================================
// SITTO ID CENTER — PERSISTENCIA POSTGRESQL MODULAR (sitto_iam_db)
// Responsabilidades:
//  - Overview consolidado (identidad, estados, perfil, KYC, billing PY, orgs,
//    suscripciones, privacidad 3 ejes, historial y eventos de seguridad)
//  - Customización de perfil + preferencias UI/notificaciones
//  - Facturación Paraguay (RUC Mod 11) + Verificación KYC cifrada AES-256-GCM
//  - MFA TOTP RFC 6238 real + Códigos de respaldo + Challenge de login
//  - Recuperación de contraseña + verificación de email (iam_action_tokens)
//  - Privacidad 3 ejes: Con ellos (orgs), Con nosotros (consentimientos + ARCO),
//    Con terceros (grants OAuth revocables)
//  - Ciclo de vida de cuenta + Gobernanza de Administrador de Plataforma
// ============================================================================

import {
  executeDummyPasswordWork,
  generateTotpSecretBase32,
  generateUuidV7,
  hashIamPassword,
  randomBase64Url,
  sha256Hex,
  verifyIamPassword,
  verifyTotpCode,
} from '@/iam/crypto';
import {
  enforceIpSlidingWindow,
  ensureIamOrgSchema,
  getIamPgPool,
  IamPgServiceError,
  issueDbSession,
  listMyActiveSessions,
  listMyPendingOrgInvites,
  loadAccountProfile,
  parseStoredPasswordDigest,
  syncAndLoadAccountOrgs,
  validateStrongPassword,
  writeSecurityAuditLog,
  type CompanyRoleDto,
  type IamAccountDto,
  type IamCompanySummaryDto,
  type IamTeammateDto,
  type ZonaDto,
} from '@/iam/iam-postgres.service';
import {
  decryptSittoIdSecret,
  encryptSittoIdSecret,
  generateRecoveryCodes,
} from '@/iam/sitto-id-crypto';
import { validateIamHandle } from '@/iam/handle';
import { TEXT_LIMITS } from '@/lib/text-limits';
import {
  optimizeAvatarDataUrlServer,
} from '@/lib/server-media-optimizer';
import {
  ACCOUNT_STATUS_META,
  canTransitionAccountStatus,
  DEFAULT_SITTO_CONSENTS,
  evaluateHandleChangeCooldown,
  isPaidSubscriptionPlan,
  maskDocumentNumber,
  normalizeAccountSegment,
  normalizeAccountStatus,
  normalizeNotificationPreferences,
  normalizeOrgVisibilitySettings,
  normalizeUiPreferences,
  resolveProductEntitlements,
  sanitizeAccountProfiling,
  SITTO_HANDLE_CHANGE_COOLDOWN_DAYS,
  validateParaguayBillingInput,
  type BillingInputPayload,
  type SittoAccountProfiling,
  type SittoAccountSegment,
  type SittoAccountStatus,
  type SittoAccountTier,
  type SittoConsentKey,
  type SittoDocumentType,
  type SittoIdAccountSubscriptionDto,
  type SittoIdBillingDto,
  type SittoIdConsentDto,
  type SittoIdExtendedAccountDto,
  type SittoIdFullProfileDto,
  type SittoIdKycDto,
  type SittoIdOrgSubscriptionSnapshotDto,
  type SittoIdOverviewDto,
  type SittoIdPlatformAccountRowDto,
  type SittoIdSecurityEventDto,
  type SittoIdStatusHistoryEntryDto,
  type SittoIdThirdPartyGrantDto,
  type SittoKycLevel,
  type SittoKycStatus,
  type SittoNotificationPreferences,
  type SittoOrgVisibilitySettings,
  type SittoPlatformRole,
  type SittoProductEntitlementsDto,
  type SittoSubscriptionPlanCode,
  type SittoSubscriptionStatus,
  type SittoTaxpayerType,
  type SittoUiPreferences,
} from '@/iam/sitto-id-domain';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';

const VALID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAFE_AVATAR_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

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
  if (trimmed.length <= 120_000 && SAFE_AVATAR_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return null;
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

function normalizeZonaSafe(raw: string | null | undefined): ZonaDto {
  const upper = String(raw ?? 'OFICINA_PROPIA').toUpperCase();
  if (upper === 'COWORKING' || upper === 'HOME' || upper === 'OFICINA_PROPIA') {
    return upper;
  }
  return 'OFICINA_PROPIA';
}

function normalizePlatformRole(raw: string | null | undefined): SittoPlatformRole {
  const upper = String(raw ?? 'USER').toUpperCase();
  if (upper === 'PLATFORM_ADMIN' || upper === 'PLATFORM_OPERATOR') {
    return upper;
  }
  return 'USER';
}

function normalizeKycStatus(raw: string | null | undefined): SittoKycStatus {
  const upper = String(raw ?? 'UNVERIFIED').toUpperCase();
  if (upper === 'PENDING_REVIEW' || upper === 'VERIFIED' || upper === 'REJECTED') {
    return upper;
  }
  return 'UNVERIFIED';
}

function normalizeKycLevel(raw: string | null | undefined): SittoKycLevel {
  const upper = String(raw ?? 'BASIC').toUpperCase();
  if (upper === 'VERIFIED_IDENTITY' || upper === 'VERIFIED_BUSINESS') {
    return upper;
  }
  return 'BASIC';
}

function normalizeAccountTier(raw: string | null | undefined): SittoAccountTier {
  const upper = String(raw ?? 'PERSONAL').toUpperCase();
  if (upper === 'PROFESSIONAL' || upper === 'ENTERPRISE') {
    return upper;
  }
  return 'PERSONAL';
}

function toIsoSafe(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function fetchOrganizationSubscriptionsSnapshot(
  companies: IamCompanySummaryDto[]
): Promise<SittoIdOrgSubscriptionSnapshotDto[]> {
  if (companies.length === 0) return [];
  const orgIds = companies.map((c) => c.orgId);

  const subByOrg = new Map<
    string,
    {
      planCode: 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
      status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
      seatLimit: number;
      usedSeatsCount: number;
      maxProjects: number;
      activeProjectsCount: number;
      pricePerSeatPyg: number;
      validUntil: string | null;
      activationChannel: string;
      notes: string;
    }
  >();

  try {
    const wsPool = getWorkspacesPgPool();
    const [subRes, seatRes, projRes] = await Promise.all([
      wsPool.query<{
        org_id: string;
        plan_code: 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
        status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
        seat_limit: number;
        max_projects: number;
        price_per_seat_pyg: string | number;
        valid_until: Date | null;
        activation_channel: string;
        notes: string;
      }>(
        `SELECT org_id, plan_code, status, seat_limit, max_projects,
                price_per_seat_pyg, valid_until, activation_channel, notes
         FROM ws_org_subscriptions
         WHERE org_id = ANY($1::uuid[])`,
        [orgIds]
      ),
      wsPool.query<{ org_id: string; cnt: number }>(
        `SELECT org_id, COUNT(*)::int AS cnt
         FROM ws_org_seat_assignments
         WHERE org_id = ANY($1::uuid[]) AND status = 'ACTIVE'
         GROUP BY org_id`,
        [orgIds]
      ),
      wsPool.query<{ org_id: string; cnt: number }>(
        `SELECT org_id, COUNT(*)::int AS cnt
         FROM ws_projects
         WHERE org_id = ANY($1::uuid[]) AND status <> 'ARCHIVED'
         GROUP BY org_id`,
        [orgIds]
      ),
    ]);

    const seatsMap = new Map(seatRes.rows.map((r) => [String(r.org_id), Number(r.cnt)]));
    const projMap = new Map(projRes.rows.map((r) => [String(r.org_id), Number(r.cnt)]));

    for (const r of subRes.rows) {
      const id = String(r.org_id);
      subByOrg.set(id, {
        planCode: r.plan_code,
        status: r.status,
        seatLimit: Number(r.seat_limit ?? 5),
        usedSeatsCount: seatsMap.get(id) ?? 1,
        maxProjects: Number(r.max_projects ?? 3),
        activeProjectsCount: projMap.get(id) ?? 0,
        pricePerSeatPyg: Number(r.price_per_seat_pyg ?? 0),
        validUntil: toIsoSafe(r.valid_until),
        activationChannel: String(r.activation_channel ?? 'SELF_FREE'),
        notes: String(r.notes ?? ''),
      });
    }
  } catch {
    // Si sitto_workspaces_db no fue bootstrappeada aún, devolvemos snapshot base por organización
  }

  return companies.map((comp) => {
    const snap = subByOrg.get(comp.orgId);
    return {
      orgId: comp.orgId,
      orgName: comp.legalName,
      companyCode: comp.companyCode,
      roleInCompany: comp.roleInCompany,
      planCode: snap?.planCode ?? 'FREE',
      status: snap?.status ?? 'ACTIVE',
      seatLimit: snap?.seatLimit ?? 5,
      usedSeatsCount: snap?.usedSeatsCount ?? (comp.memberCount ?? 1),
      maxProjects: snap?.maxProjects ?? 3,
      activeProjectsCount: snap?.activeProjectsCount ?? 0,
      pricePerSeatPyg: snap?.pricePerSeatPyg ?? 0,
      validUntil: snap?.validUntil ?? null,
      activationChannel: snap?.activationChannel ?? 'SELF_FREE',
      notes:
        snap?.notes ||
        'Plan inicial activo. Las ampliaciones se gestionan directamente vía chat oficial Sitto.',
    };
  });
}

// ============================================================================
// 1. OVERVIEW CONSOLIDADO DEL CENTRO SITTO ID
// ============================================================================

export async function updateAccountAvatarUrl(params: {
  sittoAccountId: string;
  avatarUrl: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
}): Promise<string | null> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const sanitized = sanitizeAvatarUrl(params.avatarUrl);

  const client = await iamPool.connect();
  try {
    await client.query('BEGIN');
    const upd = await client.query(
      `UPDATE iam_accounts
          SET avatar_url = $2,
              updated_at = NOW()
        WHERE sitto_account_id = $1`,
      [params.sittoAccountId, sanitized]
    );
    if ((upd.rowCount ?? 0) === 0) {
      throw new IamPgServiceError(
        404,
        'IAM_ACCOUNT_NOT_FOUND',
        'Cuenta Sitto ID no encontrada.'
      );
    }

    await client.query(
      `INSERT INTO iam_account_profiles (
         sitto_account_id,
         rol_operativo,
         especialidad,
         area,
         equipo_nombre,
         zona_preferida,
         horario_habitual,
         avatar_url,
         updated_at
       )
       VALUES ($1, 'LIDER_EQUIPO', 'Integrante operativo', 'Operaciones', 'Equipo Principal', 'OFICINA_PROPIA', '08:00 a 17:00', $2, NOW())
       ON CONFLICT (sitto_account_id) DO UPDATE
       SET avatar_url = EXCLUDED.avatar_url,
           updated_at = NOW()`,
      [params.sittoAccountId, sanitized]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: sanitized ? 'PROFILE_AVATAR_UPDATED' : 'PROFILE_AVATAR_REMOVED',
    clientIp: params.clientIp ?? null,
    userAgent: params.userAgent ? params.userAgent.slice(0, 240) : '',
    metadata: {
      mode: sanitized?.startsWith('data:')
        ? 'INLINE_WEBP'
        : sanitized
          ? 'STORAGE_URL'
          : 'CLEARED',
    },
  });

  return sanitized;
}

export async function getSittoIdOverview(params: {
  sittoAccountId: string;
  currentSessionId?: string;
}): Promise<SittoIdOverviewDto> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();

  const accRes = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    is_email_verified: boolean;
    email_verified_at: Date | null;
    avatar_url: string | null;
    locale: string;
    timezone_iana: string;
    mfa_enabled: boolean;
    password_hash: string | null;
    status: string;
    status_reason: string;
    status_changed_at: Date | null;
    platform_role: string;
    kyc_status: string;
    kyc_level: string;
    account_tier: string;
    last_login_at: Date | null;
    created_at: Date;
    handle_changed_at: Date | null;
  }>(
    `SELECT sitto_account_id, handle, full_name, primary_email,
            is_email_verified, email_verified_at, avatar_url, locale, timezone_iana,
            mfa_enabled, password_hash, status, status_reason, status_changed_at, platform_role,
            kyc_status, kyc_level, account_tier, last_login_at, created_at,
            handle_changed_at
     FROM iam_accounts
     WHERE sitto_account_id = $1
     LIMIT 1`,
    [params.sittoAccountId]
  );

  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta Sitto ID no encontrada.');
  }
  const acc = accRes.rows[0];

  const [
    profExtRes,
    billRes,
    kycRes,
    consentsRes,
    grantsRes,
    historyRes,
    auditRes,
    personalSubRes,
    pendingInvites,
    sessions,
  ] = await Promise.all([
    iamPool.query<{
      avatar_url: string | null;
      display_title: string | null;
      avatar_accent: string | null;
      cover_style: string | null;
      bio: string | null;
      especialidad: string | null;
      area: string | null;
      equipo_nombre: string | null;
      zona_preferida: string | null;
      horario_habitual: string | null;
      skills_json: unknown;
      phone_private: string | null;
      active_org_id: string | null;
      privacy_settings_json: Partial<SittoOrgVisibilitySettings> | null;
      ui_preferences_json: Partial<SittoUiPreferences> | null;
      notification_preferences_json: Partial<SittoNotificationPreferences> | null;
      updated_at: Date | null;
    }>(
      `SELECT avatar_url, display_title, avatar_accent, cover_style, bio,
              especialidad, area, equipo_nombre, zona_preferida, horario_habitual,
              skills_json, phone_private, active_org_id, privacy_settings_json,
              ui_preferences_json, notification_preferences_json, updated_at
       FROM iam_account_profiles
       WHERE sitto_account_id = $1
       LIMIT 1`,
      [params.sittoAccountId]
    ),
    iamPool.query<{
      taxpayer_type: SittoTaxpayerType;
      legal_name: string;
      ruc: string | null;
      ruc_dv: string | null;
      fiscal_address: string;
      city: string;
      department: string;
      country_code: string;
      billing_email: string | null;
      billing_phone: string | null;
      invoice_notes: string;
      updated_at: Date;
    }>(
      `SELECT taxpayer_type, legal_name, ruc, ruc_dv, fiscal_address, city,
              department, country_code, billing_email, billing_phone, invoice_notes, updated_at
       FROM iam_account_billing
       WHERE sitto_account_id = $1
       LIMIT 1`,
      [params.sittoAccountId]
    ),
    iamPool.query<{
      kyc_id: string;
      document_type: SittoDocumentType;
      document_last4: string;
      issuing_country: string;
      full_legal_name: string;
      birth_or_incorporation_date: Date | string | null;
      requested_level: SittoKycLevel;
      status: SittoKycStatus;
      rejection_reason: string | null;
      submitted_at: Date;
      reviewed_at: Date | null;
    }>(
      `SELECT kyc_id, document_type, document_last4, issuing_country, full_legal_name,
              birth_or_incorporation_date, requested_level, status, rejection_reason,
              submitted_at, reviewed_at
       FROM iam_account_kyc
       WHERE sitto_account_id = $1
       LIMIT 1`,
      [params.sittoAccountId]
    ),
    iamPool.query<{
      consent_key: string;
      granted: boolean;
      policy_version: string;
      updated_at: Date;
    }>(
      `SELECT consent_key, granted, policy_version, updated_at
       FROM iam_account_consents
       WHERE sitto_account_id = $1`,
      [params.sittoAccountId]
    ),
    iamPool.query<{
      grant_id: string;
      partner_key: string;
      partner_name: string;
      partner_category: string;
      scopes_json: unknown;
      shared_fields_json: unknown;
      status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
      granted_at: Date;
      last_accessed_at: Date | null;
      expires_at: Date | null;
      revoked_at: Date | null;
      revoked_reason: string | null;
    }>(
      `SELECT grant_id, partner_key, partner_name, partner_category, scopes_json,
              shared_fields_json, status, granted_at, last_accessed_at, expires_at,
              revoked_at, revoked_reason
       FROM iam_third_party_grants
       WHERE sitto_account_id = $1
       ORDER BY granted_at DESC
       LIMIT 50`,
      [params.sittoAccountId]
    ),
    iamPool.query<{
      history_id: string;
      prev_status: string | null;
      next_status: string;
      reason: string;
      actor_handle: string | null;
      created_at: Date;
    }>(
      `SELECT h.history_id::text, h.prev_status, h.next_status, h.reason,
              actor.handle AS actor_handle, h.created_at
       FROM iam_account_status_history h
       LEFT JOIN iam_accounts actor ON actor.sitto_account_id = h.actor_account_id
       WHERE h.sitto_account_id = $1
       ORDER BY h.created_at DESC
       LIMIT 20`,
      [params.sittoAccountId]
    ),
    iamPool.query<{
      event_id: string;
      event_type: string;
      ip_address: string | null;
      user_agent: string | null;
      created_at: Date;
    }>(
      `SELECT event_id::text, event_type, ip_address::text, user_agent, created_at
       FROM iam_security_audit_log
       WHERE sitto_account_id = $1
       ORDER BY created_at DESC
       LIMIT 10`,
      [params.sittoAccountId]
    ),
    iamPool
      .query<{
        plan_code: 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
        status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
        erp_access_enabled: boolean;
        workspaces_access_enabled: boolean;
        max_erp_companies_override: number | null;
        valid_from: Date;
        valid_until: Date | null;
        activation_channel: string;
        notes: string;
      }>(
        `SELECT plan_code, status, erp_access_enabled, workspaces_access_enabled,
                max_erp_companies_override, valid_from, valid_until, activation_channel, notes
         FROM iam_account_subscriptions
         WHERE sitto_account_id = $1
         LIMIT 1`,
        [params.sittoAccountId]
      )
      .catch(async (err) => {
        const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
        if (code !== '42703') throw err;
        const fallback = await iamPool.query<{
          plan_code: 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
          status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
          erp_access_enabled: boolean;
          workspaces_access_enabled: boolean;
          valid_from: Date;
          valid_until: Date | null;
          activation_channel: string;
          notes: string;
        }>(
          `SELECT plan_code, status, erp_access_enabled, workspaces_access_enabled,
                  valid_from, valid_until, activation_channel, notes
           FROM iam_account_subscriptions
           WHERE sitto_account_id = $1
           LIMIT 1`,
          [params.sittoAccountId]
        );
        return {
          rows: fallback.rows.map((r) => ({ ...r, max_erp_companies_override: null })),
        };
      }),
    listMyPendingOrgInvites({ sittoAccountId: params.sittoAccountId }),
    listMyActiveSessions({
      sittoAccountId: params.sittoAccountId,
      currentSessionId: params.currentSessionId,
    }),
  ]);

  const profExt = profExtRes.rows[0];
  const resolvedEspecialidad =
    (profExt?.especialidad ?? '').trim() || 'Integrante operativo';
  const resolvedArea = (profExt?.area ?? '').trim() || 'Operaciones';
  const resolvedEquipo = (profExt?.equipo_nombre ?? '').trim() || 'Equipo Principal';
  const resolvedZona = normalizeZonaSafe(profExt?.zona_preferida);
  const resolvedHorario = (profExt?.horario_habitual ?? '').trim() || '08:00 a 17:00';
  const resolvedAvatarUrl = profExt?.avatar_url ?? acc.avatar_url ?? null;

  const extendedAccount: SittoIdExtendedAccountDto = {
    sittoAccountId: String(acc.sitto_account_id),
    handle: String(acc.handle),
    fullName: String(acc.full_name),
    email: String(acc.primary_email),
    rolOperativo: 'COLABORADOR',
    especialidad: resolvedEspecialidad,
    area: resolvedArea,
    equipoNombre: resolvedEquipo,
    zonaPreferida: resolvedZona,
    horarioHabitual: resolvedHorario,
    avatarUrl: resolvedAvatarUrl,
    mfaEnabled: Boolean(acc.mfa_enabled),
    hasPassword: Boolean(acc.password_hash && String(acc.password_hash).trim().length > 0),
    lastLoginAt: toIsoSafe(acc.last_login_at),
    status: normalizeAccountStatus(acc.status),
    statusReason: String(acc.status_reason ?? ''),
    statusChangedAt: toIsoSafe(acc.status_changed_at),
    platformRole: normalizePlatformRole(acc.platform_role),
    isEmailVerified: Boolean(acc.is_email_verified),
    emailVerifiedAt: toIsoSafe(acc.email_verified_at),
    kycStatus: normalizeKycStatus(acc.kyc_status),
    kycLevel: normalizeKycLevel(acc.kyc_level),
    accountTier: normalizeAccountTier(acc.account_tier),
    locale: String(acc.locale ?? 'es-PY'),
    timezoneIana: String(acc.timezone_iana ?? 'America/Asuncion'),
    createdAt: toIsoSafe(acc.created_at) ?? new Date().toISOString(),
    handleChangedAt: toIsoSafe(acc.handle_changed_at),
  };

  const { companies } = await syncAndLoadAccountOrgs(
    params.sittoAccountId,
    extendedAccount
  );
  if (companies.length > 0) {
    extendedAccount.rolOperativo = companies[0].roleInCompany;
  }

  const orgSubscriptions = await fetchOrganizationSubscriptionsSnapshot(companies);

  const fullProfile: SittoIdFullProfileDto = {
    avatarUrl: resolvedAvatarUrl,
    displayTitle: profExt?.display_title ?? '',
    avatarAccent: profExt?.avatar_accent ?? '#6E8B14',
    coverStyle: profExt?.cover_style ?? 'OBSIDIAN_GRID',
    bio: profExt?.bio ?? '',
    especialidad: resolvedEspecialidad,
    area: resolvedArea,
    equipoNombre: resolvedEquipo,
    zonaPreferida: resolvedZona,
    horarioHabitual: resolvedHorario,
    skills: normalizeSkills(profExt?.skills_json),
    phonePrivate: profExt?.phone_private ?? null,
    activeOrgId: profExt?.active_org_id ? String(profExt.active_org_id) : null,
    privacySettings: normalizeOrgVisibilitySettings(profExt?.privacy_settings_json),
    uiPreferences: normalizeUiPreferences(profExt?.ui_preferences_json),
    notificationPreferences: normalizeNotificationPreferences(
      profExt?.notification_preferences_json
    ),
    updatedAt: toIsoSafe(profExt?.updated_at) ?? extendedAccount.createdAt,
  };

  const billRow = billRes.rows[0];
  const billing: SittoIdBillingDto = billRow
    ? {
        taxpayerType: billRow.taxpayer_type,
        legalName: billRow.legal_name,
        ruc: billRow.ruc,
        rucDv: billRow.ruc_dv,
        fiscalAddress: billRow.fiscal_address,
        city: billRow.city,
        department: billRow.department,
        countryCode: billRow.country_code,
        billingEmail: billRow.billing_email,
        billingPhone: billRow.billing_phone,
        invoiceNotes: billRow.invoice_notes,
        updatedAt: toIsoSafe(billRow.updated_at),
      }
    : {
        taxpayerType: 'NO_CONTRIBUYENTE',
        legalName: extendedAccount.fullName,
        ruc: null,
        rucDv: null,
        fiscalAddress: '',
        city: 'Asunción',
        department: 'Capital',
        countryCode: 'PY',
        billingEmail: extendedAccount.email,
        billingPhone: null,
        invoiceNotes: '',
        updatedAt: null,
      };

  const kycRow = kycRes.rows[0];
  const kyc: SittoIdKycDto = kycRow
    ? {
        kycId: String(kycRow.kyc_id),
        documentType: kycRow.document_type,
        maskedDocument: kycRow.document_last4
          ? `••••${kycRow.document_last4}`
          : '••••',
        issuingCountry: String(kycRow.issuing_country ?? 'PY'),
        fullLegalName: String(kycRow.full_legal_name),
        birthOrIncorporationDate: kycRow.birth_or_incorporation_date
          ? new Date(kycRow.birth_or_incorporation_date).toISOString().slice(0, 10)
          : null,
        requestedLevel: normalizeKycLevel(kycRow.requested_level),
        status: normalizeKycStatus(kycRow.status),
        rejectionReason: kycRow.rejection_reason ?? null,
        submittedAt: toIsoSafe(kycRow.submitted_at),
        reviewedAt: toIsoSafe(kycRow.reviewed_at),
      }
    : {
        kycId: null,
        documentType: null,
        maskedDocument: null,
        issuingCountry: 'PY',
        fullLegalName: extendedAccount.fullName,
        birthOrIncorporationDate: null,
        requestedLevel: 'VERIFIED_IDENTITY',
        status: extendedAccount.kycStatus,
        rejectionReason: null,
        submittedAt: null,
        reviewedAt: null,
      };

  const consentMap = new Map(
    consentsRes.rows.map((r) => [
      r.consent_key,
      {
        granted: Boolean(r.granted),
        policyVersion: String(r.policy_version ?? '2026.1'),
        updatedAt: toIsoSafe(r.updated_at),
      },
    ])
  );
  const consents: SittoIdConsentDto[] = DEFAULT_SITTO_CONSENTS.map((def) => {
    const stored = consentMap.get(def.key);
    return {
      key: def.key,
      title: def.title,
      description: def.description,
      mandatory: def.mandatory,
      granted: def.mandatory ? true : stored ? stored.granted : def.defaultGranted,
      policyVersion: stored?.policyVersion ?? '2026.1',
      dataUsed: def.dataUsed,
      updatedAt: stored?.updatedAt ?? null,
    };
  });

  const thirdPartyGrants: SittoIdThirdPartyGrantDto[] = grantsRes.rows.map((g) => ({
    grantId: String(g.grant_id),
    partnerKey: String(g.partner_key),
    partnerName: String(g.partner_name),
    partnerCategory: String(g.partner_category),
    scopes: Array.isArray(g.scopes_json) ? g.scopes_json.map(String) : [],
    sharedFields: Array.isArray(g.shared_fields_json)
      ? g.shared_fields_json.map(String)
      : [],
    status: g.status,
    grantedAt: toIsoSafe(g.granted_at) ?? new Date().toISOString(),
    lastAccessedAt: toIsoSafe(g.last_accessed_at),
    expiresAt: toIsoSafe(g.expires_at),
    revokedAt: toIsoSafe(g.revoked_at),
    revokedReason: g.revoked_reason ?? null,
  }));

  const pSubRow = personalSubRes.rows[0];
  const personalSubscription: SittoIdAccountSubscriptionDto = pSubRow
    ? {
        planCode: pSubRow.plan_code,
        status: pSubRow.status,
        erpAccessEnabled: Boolean(pSubRow.erp_access_enabled),
        workspacesAccessEnabled: Boolean(pSubRow.workspaces_access_enabled),
        maxErpCompaniesOverride:
          pSubRow.max_erp_companies_override !== null &&
          pSubRow.max_erp_companies_override !== undefined &&
          Number.isInteger(Number(pSubRow.max_erp_companies_override)) &&
          Number(pSubRow.max_erp_companies_override) >= 1
            ? Number(pSubRow.max_erp_companies_override)
            : null,
        validFrom: toIsoSafe(pSubRow.valid_from) ?? extendedAccount.createdAt,
        validUntil: toIsoSafe(pSubRow.valid_until),
        activationChannel: String(pSubRow.activation_channel ?? 'SELF_FREE'),
        notes: String(pSubRow.notes ?? ''),
      }
    : {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
        validFrom: extendedAccount.createdAt,
        validUntil: null,
        activationChannel: 'SELF_FREE',
        notes: 'Identidad personal gratuita: acceso completo a Sitto Workspaces.',
      };

  const [approvedReqRes, erpMembershipsRes] = await Promise.all([
    iamPool
      .query<{ requested_plan: string | null }>(
        `SELECT requested_plan
           FROM iam_erp_access_requests
          WHERE sitto_account_id = $1 AND status = 'APPROVED'
          ORDER BY COALESCE(reviewed_at, updated_at, created_at) DESC
          LIMIT 1`,
        [params.sittoAccountId]
      )
      .catch((err) => {
        const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
        if (code === '42P01') return { rows: [] };
        throw err;
      }),
    iamPool
      .query<{ erp_company_id: string | number }>(
        `SELECT erp_company_id
           FROM iam_erp_memberships_projection
          WHERE sitto_account_id = $1 AND membership_status = 'ACTIVE'
          ORDER BY synced_at DESC
          LIMIT 100`,
        [params.sittoAccountId]
      )
      .catch((err) => {
        const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
        if (code === '42P01') return { rows: [] };
        throw err;
      }),
  ]);

  const approvedErpAccessRequest = approvedReqRes.rows.length > 0;
  const approvedRequestedPlan = approvedReqRes.rows[0]?.requested_plan ?? null;
  const activeErpCompanyIds = erpMembershipsRes.rows
    .map((r) => Number(r.erp_company_id))
    .filter((n) => Number.isInteger(n) && n > 0);

  const entitlements = resolveProductEntitlements({
    accountStatus: extendedAccount.status,
    personal: personalSubscription,
    organizations: orgSubscriptions,
    linkedErpOrgIds: companies
      .filter((c) => Boolean(c.companyId))
      .map((c) => c.orgId),
    approvedErpAccessRequest,
    approvedRequestedPlan,
    activeErpCompanyIds,
  });

  const statusHistory: SittoIdStatusHistoryEntryDto[] = historyRes.rows.map((h) => ({
    historyId: String(h.history_id),
    prevStatus: h.prev_status,
    nextStatus: String(h.next_status),
    reason: String(h.reason ?? ''),
    actorHandle: h.actor_handle ?? null,
    createdAt: toIsoSafe(h.created_at) ?? new Date().toISOString(),
  }));

  const recentSecurityEvents: SittoIdSecurityEventDto[] = auditRes.rows.map((e) => ({
    eventId: String(e.event_id),
    eventType: String(e.event_type),
    ipAddress: e.ip_address ?? null,
    userAgent: e.user_agent ?? null,
    createdAt: toIsoSafe(e.created_at) ?? new Date().toISOString(),
  }));

  return {
    account: extendedAccount,
    profile: fullProfile,
    billing,
    kyc,
    organizations: companies,
    pendingInvites,
    subscriptions: {
      personal: personalSubscription,
      organizations: orgSubscriptions,
    },
    entitlements,
    sessions,
    currentSessionId: params.currentSessionId ?? '',
    consents,
    thirdPartyGrants,
    statusHistory,
    recentSecurityEvents,
  };
}

// ============================================================================
// 2. CUSTOMIZACIÓN DE PERFIL, PREFERENCIAS Y PRIVACIDAD ORGANIZACIONAL
// ============================================================================

export async function updateSittoIdProfileAndPreferences(params: {
  sittoAccountId: string;
  handle?: string;
  fullName?: string;
  locale?: string;
  timezoneIana?: string;
  avatarUrl?: string | null;
  displayTitle?: string;
  avatarAccent?: string;
  coverStyle?: string;
  bio?: string;
  especialidad?: string;
  area?: string;
  equipoNombre?: string;
  zonaPreferida?: ZonaDto;
  horarioHabitual?: string;
  skills?: string[];
  phonePrivate?: string | null;
  privacySettings?: Partial<SittoOrgVisibilitySettings>;
  uiPreferences?: Partial<SittoUiPreferences>;
  notificationPreferences?: Partial<SittoNotificationPreferences>;
  accountSegment?: SittoAccountSegment;
  accountProfiling?: SittoAccountProfiling;
  confirmHandleChange?: boolean;
  clientIp: string | null;
  userAgent: string;
}): Promise<SittoIdFullProfileDto> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const current = await getSittoIdOverview({ sittoAccountId: params.sittoAccountId });

  let nextHandle = current.account.handle;
  let handleChanged = false;
  if (typeof params.handle === 'string') {
    const check = validateIamHandle(params.handle);
    if (!check.ok || check.normalized.length > TEXT_LIMITS.HANDLE_MAX) {
      throw new IamPgServiceError(
        422,
        'IAM_INVALID_HANDLE',
        check.reason ??
          `El @handle debe tener entre ${TEXT_LIMITS.HANDLE_MIN} y ${TEXT_LIMITS.HANDLE_MAX} caracteres.`
      );
    }
    if (check.normalized !== current.account.handle.toLowerCase()) {
      const cooldown = evaluateHandleChangeCooldown(current.account.handleChangedAt);
      if (!cooldown.canChange) {
        throw new IamPgServiceError(
          429,
          'IAM_HANDLE_COOLDOWN',
          `Podés volver a cambiar tu @usuario en ${cooldown.daysRemaining} día(s) (máximo 1 cambio cada ${SITTO_HANDLE_CHANGE_COOLDOWN_DAYS} días).`
        );
      }
      if (params.confirmHandleChange !== true) {
        throw new IamPgServiceError(
          422,
          'IAM_HANDLE_CONFIRM_REQUIRED',
          `Confirmá el cambio de @usuario antes de guardar. No podrás volver a modificarlo durante ${SITTO_HANDLE_CHANGE_COOLDOWN_DAYS} días.`
        );
      }
      const dup = await iamPool.query<{ exists: number }>(
        `SELECT 1 AS exists
           FROM iam_accounts
          WHERE LOWER(handle) = $1
            AND sitto_account_id <> $2
          LIMIT 1`,
        [check.normalized, params.sittoAccountId]
      );
      if (dup.rows.length > 0) {
        throw new IamPgServiceError(
          409,
          'IAM_HANDLE_TAKEN',
          `El usuario @${check.normalized} ya está en uso por otra cuenta.`
        );
      }
      nextHandle = check.normalized;
      handleChanged = true;
    }
  }

  const nextFullName =
    typeof params.fullName === 'string' && params.fullName.trim().length >= 2
      ? params.fullName.trim().slice(0, TEXT_LIMITS.FULL_NAME_MAX)
      : current.account.fullName;

  const nextLocale =
    typeof params.locale === 'string' && params.locale.trim().length >= 2
      ? params.locale.trim().slice(0, 10)
      : current.account.locale;

  const nextTimezone =
    typeof params.timezoneIana === 'string' && params.timezoneIana.trim().length >= 3
      ? params.timezoneIana.trim().slice(0, 60)
      : current.account.timezoneIana;

  let rawAvatarInput = params.avatarUrl;
  if (typeof rawAvatarInput === 'string' && rawAvatarInput.trim().startsWith('data:image/')) {
    const opt = await optimizeAvatarDataUrlServer(rawAvatarInput.trim());
    rawAvatarInput = opt.dataUrl;
  }

  const nextAvatar =
    rawAvatarInput !== undefined
      ? sanitizeAvatarUrl(rawAvatarInput)
      : current.profile.avatarUrl;

  const nextDisplayTitle =
    params.displayTitle !== undefined
      ? params.displayTitle.trim().slice(0, TEXT_LIMITS.DISPLAY_TITLE_MAX)
      : current.profile.displayTitle;

  const nextAvatarAccent =
    params.avatarAccent && /^#[0-9A-Fa-f]{6}$/.test(params.avatarAccent.trim())
      ? params.avatarAccent.trim().toUpperCase()
      : current.profile.avatarAccent;

  const nextCoverStyle =
    params.coverStyle === 'CYPRESS_BAND' ||
    params.coverStyle === 'MOSS_MINIMAL' ||
    params.coverStyle === 'OBSIDIAN_GRID'
      ? params.coverStyle
      : current.profile.coverStyle;

  const nextBio =
    params.bio !== undefined
      ? params.bio.trim().slice(0, TEXT_LIMITS.BIO_MAX)
      : current.profile.bio;
  const nextEspecialidad =
    params.especialidad !== undefined
      ? params.especialidad.trim().slice(0, TEXT_LIMITS.SPECIALTY_MAX) || 'Integrante operativo'
      : current.profile.especialidad;
  const nextArea =
    params.area !== undefined
      ? params.area.trim().slice(0, TEXT_LIMITS.AREA_MAX) || 'Operaciones'
      : current.profile.area;
  const nextEquipo =
    params.equipoNombre !== undefined
      ? params.equipoNombre.trim().slice(0, 120) || 'Equipo Principal'
      : current.profile.equipoNombre;
  const nextZona =
    params.zonaPreferida !== undefined
      ? normalizeZonaSafe(params.zonaPreferida)
      : current.profile.zonaPreferida;
  const nextHorario =
    params.horarioHabitual !== undefined
      ? params.horarioHabitual.trim().slice(0, 60) || '08:00 a 17:00'
      : current.profile.horarioHabitual;
  const nextSkills =
    params.skills !== undefined ? normalizeSkills(params.skills) : current.profile.skills;
  const nextPhone =
    params.phonePrivate !== undefined
      ? params.phonePrivate?.trim().slice(0, TEXT_LIMITS.PHONE_MAX) || null
      : current.profile.phonePrivate;

  const nextPrivacy = normalizeOrgVisibilitySettings({
    ...current.profile.privacySettings,
    ...(params.privacySettings ?? {}),
  });
  const nextUi = normalizeUiPreferences({
    ...current.profile.uiPreferences,
    ...(params.uiPreferences ?? {}),
  });
  const nextNotif = normalizeNotificationPreferences({
    ...current.profile.notificationPreferences,
    ...(params.notificationPreferences ?? {}),
  });

  await iamPool.query(
    `UPDATE iam_accounts
     SET handle = $2,
         full_name = $3,
         avatar_url = $4,
         locale = $5,
         timezone_iana = $6,
         handle_changed_at = CASE WHEN $7::boolean THEN NOW() ELSE handle_changed_at END,
         version = version + 1,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId, nextHandle, nextFullName, nextAvatar, nextLocale, nextTimezone, handleChanged]
  );

  await iamPool.query(
    `INSERT INTO iam_account_profiles (
       sitto_account_id, especialidad, area, equipo_nombre, zona_preferida,
       horario_habitual, avatar_url, display_title, avatar_accent, cover_style,
       bio, skills_json, phone_private, privacy_settings_json,
       ui_preferences_json, notification_preferences_json,
       account_segment, profiling_json, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14::jsonb, $15::jsonb, $16::jsonb, COALESCE($17, 'UNSPECIFIED'), COALESCE($18::jsonb, '{}'::jsonb), NOW())
     ON CONFLICT (sitto_account_id) DO UPDATE
     SET especialidad = EXCLUDED.especialidad,
         area = EXCLUDED.area,
         equipo_nombre = EXCLUDED.equipo_nombre,
         zona_preferida = EXCLUDED.zona_preferida,
         horario_habitual = EXCLUDED.horario_habitual,
         avatar_url = EXCLUDED.avatar_url,
         display_title = EXCLUDED.display_title,
         avatar_accent = EXCLUDED.avatar_accent,
         cover_style = EXCLUDED.cover_style,
         bio = EXCLUDED.bio,
         skills_json = EXCLUDED.skills_json,
         phone_private = EXCLUDED.phone_private,
         privacy_settings_json = EXCLUDED.privacy_settings_json,
         ui_preferences_json = EXCLUDED.ui_preferences_json,
         notification_preferences_json = EXCLUDED.notification_preferences_json,
         account_segment = COALESCE($17, iam_account_profiles.account_segment),
         profiling_json = CASE WHEN $18::jsonb IS NOT NULL THEN $18::jsonb ELSE iam_account_profiles.profiling_json END,
         updated_at = NOW()`,
    [
      params.sittoAccountId,
      nextEspecialidad || 'Integrante operativo',
      nextArea,
      nextEquipo,
      nextZona,
      nextHorario,
      nextAvatar,
      nextDisplayTitle,
      nextAvatarAccent,
      nextCoverStyle,
      nextBio,
      JSON.stringify(nextSkills),
      nextPhone,
      JSON.stringify(nextPrivacy),
      JSON.stringify(nextUi),
      JSON.stringify(nextNotif),
      params.accountSegment !== undefined
        ? normalizeAccountSegment(params.accountSegment)
        : null,
      params.accountProfiling !== undefined
        ? JSON.stringify(sanitizeAccountProfiling(params.accountProfiling))
        : null,
    ]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'PROFILE_UPDATED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  const refreshed = await getSittoIdOverview({ sittoAccountId: params.sittoAccountId });
  return refreshed.profile;
}

// ============================================================================
// 3. FACTURACIÓN PARAGUAY Y KYC CIFRADO
// ============================================================================

export async function upsertMyBillingProfile(params: {
  sittoAccountId: string;
  input: BillingInputPayload;
  clientIp: string | null;
  userAgent: string;
}): Promise<SittoIdBillingDto> {
  await ensureIamOrgSchema();
  const validated = validateParaguayBillingInput(params.input);
  if (!validated.ok) {
    throw new IamPgServiceError(
      400,
      'IAM_INVALID_BILLING',
      validated.error ?? 'Datos de facturación inválidos.'
    );
  }

  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    taxpayer_type: SittoTaxpayerType;
    legal_name: string;
    ruc: string | null;
    ruc_dv: string | null;
    fiscal_address: string;
    city: string;
    department: string;
    country_code: string;
    billing_email: string | null;
    billing_phone: string | null;
    invoice_notes: string;
    updated_at: Date;
  }>(
    `INSERT INTO iam_account_billing (
       sitto_account_id, taxpayer_type, legal_name, ruc, ruc_dv,
       fiscal_address, city, department, country_code,
       billing_email, billing_phone, invoice_notes, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
     ON CONFLICT (sitto_account_id) DO UPDATE
     SET taxpayer_type = EXCLUDED.taxpayer_type,
         legal_name = EXCLUDED.legal_name,
         ruc = EXCLUDED.ruc,
         ruc_dv = EXCLUDED.ruc_dv,
         fiscal_address = EXCLUDED.fiscal_address,
         city = EXCLUDED.city,
         department = EXCLUDED.department,
         country_code = EXCLUDED.country_code,
         billing_email = EXCLUDED.billing_email,
         billing_phone = EXCLUDED.billing_phone,
         invoice_notes = EXCLUDED.invoice_notes,
         updated_at = NOW()
     RETURNING taxpayer_type, legal_name, ruc, ruc_dv, fiscal_address, city,
               department, country_code, billing_email, billing_phone, invoice_notes, updated_at`,
    [
      params.sittoAccountId,
      validated.taxpayerType,
      validated.legalName,
      validated.ruc,
      validated.rucDv,
      validated.fiscalAddress,
      validated.city,
      validated.department,
      validated.countryCode,
      validated.billingEmail,
      validated.billingPhone,
      validated.invoiceNotes,
    ]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'BILLING_UPDATED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { taxpayerType: validated.taxpayerType, hasRuc: Boolean(validated.ruc) },
  });

  const row = res.rows[0];
  return {
    taxpayerType: row.taxpayer_type,
    legalName: row.legal_name,
    ruc: row.ruc,
    rucDv: row.ruc_dv,
    fiscalAddress: row.fiscal_address,
    city: row.city,
    department: row.department,
    countryCode: row.country_code,
    billingEmail: row.billing_email,
    billingPhone: row.billing_phone,
    invoiceNotes: row.invoice_notes,
    updatedAt: toIsoSafe(row.updated_at),
  };
}

export async function submitMyKycVerification(params: {
  sittoAccountId: string;
  documentType: SittoDocumentType;
  documentNumber: string;
  issuingCountry?: string;
  fullLegalName: string;
  birthOrIncorporationDate?: string | null;
  requestedLevel?: SittoKycLevel;
  clientIp: string | null;
  userAgent: string;
}): Promise<SittoIdKycDto> {
  await ensureIamOrgSchema();
  const docNum = (params.documentNumber ?? '').trim();
  const legalName = (params.fullLegalName ?? '').trim();
  if (docNum.length < 5 || docNum.length > 40) {
    throw new IamPgServiceError(
      400,
      'IAM_KYC_INVALID_DOC',
      'Ingresá un número de documento válido (5 a 40 caracteres).'
    );
  }
  if (legalName.length < 3) {
    throw new IamPgServiceError(
      400,
      'IAM_KYC_INVALID_NAME',
      'Ingresá el nombre o razón social legal completo.'
    );
  }

  const docType: SittoDocumentType =
    params.documentType === 'PASAPORTE' || params.documentType === 'RUC_EMPRESA'
      ? params.documentType
      : 'CI_PY';

  const reqLevel: SittoKycLevel =
    params.requestedLevel === 'VERIFIED_BUSINESS'
      ? 'VERIFIED_BUSINESS'
      : 'VERIFIED_IDENTITY';

  const encryptedDoc = encryptSittoIdSecret(docNum);
  const last4 = docNum.replace(/\s+/g, '').slice(-4) || docNum.slice(-4);
  const issuingCountry =
    ((params.issuingCountry ?? 'PY').trim().toUpperCase().slice(0, 2)) || 'PY';
  const cleanDate =
    params.birthOrIncorporationDate && /^\d{4}-\d{2}-\d{2}$/.test(params.birthOrIncorporationDate)
      ? params.birthOrIncorporationDate
      : null;

  const iamPool = getIamPgPool();
  const kycId = generateUuidV7();
  const res = await iamPool.query<{
    kyc_id: string;
    document_type: SittoDocumentType;
    document_last4: string;
    issuing_country: string;
    full_legal_name: string;
    birth_or_incorporation_date: Date | null;
    requested_level: SittoKycLevel;
    status: SittoKycStatus;
    submitted_at: Date;
  }>(
    `INSERT INTO iam_account_kyc (
       kyc_id, sitto_account_id, document_type, document_number_enc, document_last4,
       issuing_country, full_legal_name, birth_or_incorporation_date, requested_level,
       status, rejection_reason, reviewed_by, submitted_at, reviewed_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, 'PENDING_REVIEW', NULL, NULL, NOW(), NULL, NOW())
     ON CONFLICT (sitto_account_id) DO UPDATE
     SET document_type = EXCLUDED.document_type,
         document_number_enc = EXCLUDED.document_number_enc,
         document_last4 = EXCLUDED.document_last4,
         issuing_country = EXCLUDED.issuing_country,
         full_legal_name = EXCLUDED.full_legal_name,
         birth_or_incorporation_date = EXCLUDED.birth_or_incorporation_date,
         requested_level = EXCLUDED.requested_level,
         status = 'PENDING_REVIEW',
         rejection_reason = NULL,
         reviewed_by = NULL,
         submitted_at = NOW(),
         reviewed_at = NULL,
         updated_at = NOW()
     RETURNING kyc_id, document_type, document_last4, issuing_country,
               full_legal_name, birth_or_incorporation_date, requested_level, status, submitted_at`,
    [
      kycId,
      params.sittoAccountId,
      docType,
      encryptedDoc,
      last4,
      issuingCountry,
      legalName.slice(0, 180),
      cleanDate,
      reqLevel,
    ]
  );

  await iamPool.query(
    `UPDATE iam_accounts
     SET kyc_status = 'PENDING_REVIEW', updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'KYC_SUBMITTED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { documentType: docType, requestedLevel: reqLevel },
  });

  const row = res.rows[0];
  return {
    kycId: String(row.kyc_id),
    documentType: row.document_type,
    maskedDocument: maskDocumentNumber(last4),
    issuingCountry: String(row.issuing_country),
    fullLegalName: String(row.full_legal_name),
    birthOrIncorporationDate: cleanDate,
    requestedLevel: row.requested_level,
    status: row.status,
    rejectionReason: null,
    submittedAt: toIsoSafe(row.submitted_at),
    reviewedAt: null,
  };
}

// ============================================================================
// 4. MFA TOTP RFC 6238 + CAMBIO DE CONTRASEÑA + RECUPERACIÓN + VERIFICACIÓN EMAIL
// ============================================================================

export async function enrollMyTotpMfa(params: {
  sittoAccountId: string;
}): Promise<{ secretBase32: string; otpauthUri: string; issuer: string; label: string }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    handle: string;
    primary_email: string;
    mfa_enabled: boolean;
  }>(
    `SELECT handle, primary_email, mfa_enabled
     FROM iam_accounts
     WHERE sitto_account_id = $1 AND status = 'ACTIVE'
     LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta Sitto ID no encontrada.');
  }

  const secretBase32 = generateTotpSecretBase32();
  const encryptedSecret = encryptSittoIdSecret(secretBase32);

  await iamPool.query(
    `UPDATE iam_accounts
     SET mfa_totp_secret_enc = $2,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId, encryptedSecret]
  );

  const issuer = 'Sitto ID';
  const label = `${issuer}:@${accRes.rows[0].handle}`;
  const otpauthUri = `otpauth://totp/${encodeURIComponent(label)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

  return { secretBase32, otpauthUri, issuer, label };
}

export async function confirmMyTotpMfa(params: {
  sittoAccountId: string;
  code: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ mfaEnabled: boolean; recoveryCodes: string[] }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{ mfa_totp_secret_enc: string | null }>(
    `SELECT mfa_totp_secret_enc
     FROM iam_accounts
     WHERE sitto_account_id = $1 AND status = 'ACTIVE'
     LIMIT 1`,
    [params.sittoAccountId]
  );
  const enc = accRes.rows[0]?.mfa_totp_secret_enc;
  if (!enc) {
    throw new IamPgServiceError(
      400,
      'IAM_MFA_NOT_ENROLLED',
      'Iniciá primero el enrolamiento TOTP para generar tu clave secreta.'
    );
  }

  const secretBase32 = decryptSittoIdSecret(enc);
  const valid = await verifyTotpCode(secretBase32, params.code ?? '');
  if (!valid) {
    throw new IamPgServiceError(
      400,
      'IAM_MFA_INVALID_CODE',
      'El código de 6 dígitos no coincide con la hora actual. Verificá tu app autenticadora.'
    );
  }

  const { plainCodes, hashes } = await generateRecoveryCodes(10);
  await iamPool.query(
    `UPDATE iam_accounts
     SET mfa_enabled = TRUE,
         mfa_recovery_hashes = $2::text[],
         mfa_enrolled_at = NOW(),
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId, hashes]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'MFA_ENABLED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  return { mfaEnabled: true, recoveryCodes: plainCodes };
}

export async function disableMyTotpMfa(params: {
  sittoAccountId: string;
  currentPassword: string;
  code: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ mfaEnabled: boolean }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    password_hash: string | null;
    mfa_enabled: boolean;
    mfa_totp_secret_enc: string | null;
    mfa_recovery_hashes: string[];
  }>(
    `SELECT password_hash, mfa_enabled, mfa_totp_secret_enc, mfa_recovery_hashes
     FROM iam_accounts
     WHERE sitto_account_id = $1 AND status = 'ACTIVE'
     LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
  }
  const row = accRes.rows[0];
  const digest = parseStoredPasswordDigest(row.password_hash);
  const pwdOk = digest ? await verifyIamPassword(params.currentPassword ?? '', digest) : false;
  if (!pwdOk) {
    throw new IamPgServiceError(401, 'IAM_INVALID_PASSWORD', 'Tu contraseña actual no es correcta.');
  }

  if (row.mfa_enabled && row.mfa_totp_secret_enc) {
    const secretBase32 = decryptSittoIdSecret(row.mfa_totp_secret_enc);
    const totpOk = await verifyTotpCode(secretBase32, params.code ?? '');
    const recHash = await sha256Hex((params.code ?? '').trim().toUpperCase());
    const recOk = Array.isArray(row.mfa_recovery_hashes) && row.mfa_recovery_hashes.includes(recHash);
    if (!totpOk && !recOk) {
      throw new IamPgServiceError(
        400,
        'IAM_MFA_INVALID_CODE',
        'Ingresá un código TOTP de 6 dígitos o código de respaldo válido para desactivar MFA.'
      );
    }
  }

  await iamPool.query(
    `UPDATE iam_accounts
     SET mfa_enabled = FALSE,
         mfa_totp_secret_enc = NULL,
         mfa_recovery_hashes = '{}',
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'MFA_DISABLED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  return { mfaEnabled: false };
}

export async function verifyLoginMfaChallenge(params: {
  challengeToken: string;
  code: string;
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
  enforceIpSlidingWindow(`mfa:${ipKey}`, 25, 60_000);

  const tokenHash = await sha256Hex((params.challengeToken ?? '').trim());
  const iamPool = getIamPgPool();
  const chRes = await iamPool.query<{
    challenge_id: string;
    sitto_account_id: string;
    attempts: number;
    expires_at: Date;
    consumed_at: Date | null;
    handle: string;
    full_name: string;
    primary_email: string;
    status: string;
    mfa_totp_secret_enc: string | null;
    mfa_recovery_hashes: string[];
  }>(
    `SELECT c.challenge_id, c.sitto_account_id, c.attempts, c.expires_at, c.consumed_at,
            a.handle, a.full_name, a.primary_email, a.status,
            a.mfa_totp_secret_enc, a.mfa_recovery_hashes
     FROM iam_mfa_challenges c
     JOIN iam_accounts a ON a.sitto_account_id = c.sitto_account_id
     WHERE c.token_hash_sha256 = $1
     LIMIT 1`,
    [tokenHash]
  );

  if (chRes.rows.length === 0) {
    throw new IamPgServiceError(
      401,
      'IAM_MFA_CHALLENGE_INVALID',
      'El desafío de verificación MFA no existe o expiró. Volvé a iniciar sesión.'
    );
  }
  const ch = chRes.rows[0];

  if (ch.consumed_at || new Date(ch.expires_at).getTime() <= Date.now()) {
    throw new IamPgServiceError(
      401,
      'IAM_MFA_CHALLENGE_EXPIRED',
      'El código de desafío MFA expiró. Iniciá sesión nuevamente.'
    );
  }

  if (ch.attempts >= 5) {
    throw new IamPgServiceError(
      429,
      'IAM_MFA_TOO_MANY_ATTEMPTS',
      'Demasiados intentos MFA fallidos. Volvé a iniciar sesión.'
    );
  }

  if (normalizeAccountStatus(ch.status) !== 'ACTIVE') {
    const meta = ACCOUNT_STATUS_META[normalizeAccountStatus(ch.status)];
    throw new IamPgServiceError(meta.httpStatus, meta.errorCode, meta.loginMessage);
  }

  const cleanCode = (params.code ?? '').trim();
  const totpValid = ch.mfa_totp_secret_enc
    ? await verifyTotpCode(decryptSittoIdSecret(ch.mfa_totp_secret_enc), cleanCode)
    : false;

  let usedRecoveryHash: string | null = null;
  if (!totpValid && cleanCode.length >= 6) {
    const recHash = await sha256Hex(cleanCode.toUpperCase());
    if (Array.isArray(ch.mfa_recovery_hashes) && ch.mfa_recovery_hashes.includes(recHash)) {
      usedRecoveryHash = recHash;
    }
  }

  if (!totpValid && !usedRecoveryHash) {
    await iamPool.query(
      `UPDATE iam_mfa_challenges SET attempts = attempts + 1 WHERE challenge_id = $1`,
      [ch.challenge_id]
    );
    throw new IamPgServiceError(
      401,
      'IAM_MFA_INVALID_CODE',
      'Código MFA TOTP o de respaldo incorrecto.'
    );
  }

  const accountId = String(ch.sitto_account_id);
  await iamPool.query(
    `UPDATE iam_mfa_challenges SET consumed_at = NOW() WHERE challenge_id = $1`,
    [ch.challenge_id]
  );

  if (usedRecoveryHash) {
    const remaining = (ch.mfa_recovery_hashes ?? []).filter((h) => h !== usedRecoveryHash);
    await iamPool.query(
      `UPDATE iam_accounts
       SET mfa_recovery_hashes = $2::text[],
           failed_login_count = 0,
           locked_until = NULL,
           last_login_at = NOW(),
           last_login_ip = $3::inet,
           updated_at = NOW()
       WHERE sitto_account_id = $1`,
      [accountId, remaining, params.clientIp]
    );
  } else {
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
  }

  await writeSecurityAuditLog({
    sittoAccountId: accountId,
    eventType: usedRecoveryHash ? 'MFA_RECOVERY_USED' : 'MFA_VERIFIED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  await writeSecurityAuditLog({
    sittoAccountId: accountId,
    eventType: 'LOGIN_SUCCESS',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  const profile = await loadAccountProfile(accountId);
  const accountDto: IamAccountDto = {
    sittoAccountId: accountId,
    handle: String(ch.handle),
    fullName: String(ch.full_name),
    email: String(ch.primary_email),
    ...profile,
    mfaEnabled: true,
    lastLoginAt: new Date().toISOString(),
  };

  const { companies, teammates } = await syncAndLoadAccountOrgs(accountId, accountDto);
  if (companies.length > 0) {
    accountDto.rolOperativo = companies[0].roleInCompany;
  }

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

export async function changeMyPassword(params: {
  sittoAccountId: string;
  currentPassword: string;
  newPassword: string;
  revokeOtherSessions?: boolean;
  currentSessionId?: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ revokedOtherSessions: number; initialSetup: boolean }> {
  await ensureIamOrgSchema();
  if (!params.newPassword || params.newPassword.length < 10) {
    throw new IamPgServiceError(
      400,
      'IAM_WEAK_PASSWORD',
      'La nueva contraseña debe tener al menos 10 caracteres.'
    );
  }

  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    handle: string;
    primary_email: string;
    password_hash: string | null;
  }>(
    `SELECT handle, primary_email, password_hash
       FROM iam_accounts
      WHERE sitto_account_id = $1 AND status = 'ACTIVE'
      LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
  }

  const accRow = accRes.rows[0];
  validateStrongPassword(params.newPassword, accRow.handle, accRow.primary_email);

  const digest = parseStoredPasswordDigest(accRow.password_hash);
  const initialSetup = !digest;
  if (!initialSetup && digest) {
    const pwdOk = await verifyIamPassword(params.currentPassword ?? '', digest);
    if (!pwdOk) {
      throw new IamPgServiceError(
        401,
        'IAM_INVALID_PASSWORD',
        'La contraseña actual ingresada es incorrecta.'
      );
    }
  }

  const nextDigest = await hashIamPassword(params.newPassword);
  const nextPhc = `$argon2id$v=19$m=${nextDigest.memoryKiB},t=${nextDigest.iterations},p=${nextDigest.parallelism}$${nextDigest.saltHex}$${nextDigest.hashHex}`;

  await iamPool.query(
    `UPDATE iam_accounts
     SET password_hash = $2,
         password_updated_at = NOW(),
         version = version + 1,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId, nextPhc]
  );

  let revokedOtherSessions = 0;
  if (params.revokeOtherSessions) {
    const revRes = params.currentSessionId
      ? await iamPool.query(
          `UPDATE iam_sessions
           SET revoked_at = NOW()
           WHERE sitto_account_id = $1 AND session_id <> $2 AND revoked_at IS NULL`,
          [params.sittoAccountId, params.currentSessionId]
        )
      : await iamPool.query(
          `UPDATE iam_sessions
           SET revoked_at = NOW()
           WHERE sitto_account_id = $1 AND revoked_at IS NULL`,
          [params.sittoAccountId]
        );
    revokedOtherSessions = revRes.rowCount ?? 0;

    await import('@/modules/administration/erp-governance-pg.service')
      .then((m) =>
        m.revokeAllActiveErpSessionsForAccount(
          params.sittoAccountId,
          'IAM_PASSWORD_CHANGED'
        )
      )
      .catch(() => undefined);
  }

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'PASSWORD_CHANGED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { initialSetup, revokedOtherSessions },
  });

  return { revokedOtherSessions, initialSetup };
}

export async function requestPasswordRecovery(params: {
  identifier: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true; message: string; devRecoveryToken?: string }> {
  await ensureIamOrgSchema();
  const ipKey = params.clientIp ?? 'local';
  enforceIpSlidingWindow(`recovery:${ipKey}`, 15, 60_000);

  const cleanIdent = (params.identifier ?? '').trim().toLowerCase().replace(/^@+/, '');
  if (!cleanIdent) {
    throw new IamPgServiceError(
      400,
      'IAM_IDENTIFIER_REQUIRED',
      'Ingresá tu @usuario o correo registrado.'
    );
  }

  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    sitto_account_id: string;
    primary_email: string;
    status: string;
  }>(
    `SELECT sitto_account_id, primary_email, status
     FROM iam_accounts
     WHERE LOWER(handle) = $1 OR LOWER(primary_email) = $1
     LIMIT 1`,
    [cleanIdent]
  );

  const genericMessage =
    'Si el @usuario o correo existe y es elegible, generamos un token de recuperación válido por 30 minutos.';

  if (accRes.rows.length === 0) {
    await executeDummyPasswordWork('recovery-timing-guard');
    return { ok: true, message: genericMessage };
  }

  const acc = accRes.rows[0];
  const status = normalizeAccountStatus(acc.status);
  if (status === 'SUSPENDED' || status === 'DEACTIVATED' || status === 'DELETED') {
    await executeDummyPasswordWork('recovery-timing-guard');
    return { ok: true, message: genericMessage };
  }

  const rawToken = `REC-${randomBase64Url(18)}`;
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

  await iamPool.query(
    `INSERT INTO iam_action_tokens (
       token_hash_sha256, sitto_account_id, action_type, target_value, expires_at
     ) VALUES ($1, $2, 'RESET_PASSWORD', $3, $4)`,
    [tokenHash, acc.sitto_account_id, acc.primary_email, expiresAt]
  );

  return {
    ok: true,
    message: genericMessage,
    ...(process.env.NODE_ENV !== 'production' ? { devRecoveryToken: rawToken } : {}),
  };
}

export async function confirmPasswordRecovery(params: {
  token: string;
  newPassword: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true; unlockedAccount: boolean }> {
  await ensureIamOrgSchema();
  if (!params.newPassword || params.newPassword.length < 10) {
    throw new IamPgServiceError(
      400,
      'IAM_WEAK_PASSWORD',
      'La nueva contraseña debe tener al menos 10 caracteres.'
    );
  }

  const tokenHash = await sha256Hex((params.token ?? '').trim());
  const iamPool = getIamPgPool();
  const tokRes = await iamPool.query<{
    sitto_account_id: string;
    is_used: boolean;
    expires_at: Date;
    status: string;
  }>(
    `SELECT t.sitto_account_id, t.is_used, t.expires_at, a.status
     FROM iam_action_tokens t
     JOIN iam_accounts a ON a.sitto_account_id = t.sitto_account_id
     WHERE t.token_hash_sha256 = $1 AND t.action_type = 'RESET_PASSWORD'
     LIMIT 1`,
    [tokenHash]
  );

  if (tokRes.rows.length === 0) {
    throw new IamPgServiceError(
      400,
      'IAM_RECOVERY_TOKEN_INVALID',
      'El token de recuperación no es válido.'
    );
  }

  const row = tokRes.rows[0];
  if (row.is_used || new Date(row.expires_at).getTime() <= Date.now()) {
    throw new IamPgServiceError(
      400,
      'IAM_RECOVERY_TOKEN_EXPIRED',
      'El token de recuperación ya fue utilizado o expiró.'
    );
  }

  const nextDigest = await hashIamPassword(params.newPassword);
  const nextPhc = `$argon2id$v=19$m=${nextDigest.memoryKiB},t=${nextDigest.iterations},p=${nextDigest.parallelism}$${nextDigest.saltHex}$${nextDigest.hashHex}`;
  const wasLocked = normalizeAccountStatus(row.status) === 'LOCKED';

  await iamPool.query(
    `UPDATE iam_action_tokens SET is_used = TRUE WHERE token_hash_sha256 = $1`,
    [tokenHash]
  );

  await iamPool.query(
    `UPDATE iam_accounts
     SET password_hash = $2,
         password_updated_at = NOW(),
         failed_login_count = 0,
         locked_until = NULL,
         status = CASE WHEN status = 'LOCKED' THEN 'ACTIVE' ELSE status END,
         version = version + 1,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [row.sitto_account_id, nextPhc]
  );

  await iamPool.query(
    `UPDATE iam_sessions SET revoked_at = NOW() WHERE sitto_account_id = $1 AND revoked_at IS NULL`,
    [row.sitto_account_id]
  );

  await import('@/modules/administration/erp-governance-pg.service')
    .then((m) =>
      m.revokeAllActiveErpSessionsForAccount(
        String(row.sitto_account_id),
        'IAM_PASSWORD_RESET'
      )
    )
    .catch(() => undefined);

  if (wasLocked) {
    await iamPool.query(
      `INSERT INTO iam_account_status_history (
         sitto_account_id, prev_status, next_status, reason, actor_account_id, ip_address
       ) VALUES ($1, 'LOCKED', 'ACTIVE', 'Desbloqueo automático por recuperación de contraseña', $1, $2::inet)`,
      [row.sitto_account_id, params.clientIp]
    );
  }

  await writeSecurityAuditLog({
    sittoAccountId: row.sitto_account_id,
    eventType: 'PASSWORD_RESET',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { unlockedAccount: wasLocked },
  });

  return { ok: true, unlockedAccount: wasLocked };
}

export async function requestEmailVerification(params: {
  sittoAccountId: string;
}): Promise<{ ok: true; devVerifyToken?: string }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{ primary_email: string }>(
    `SELECT primary_email FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
  }

  const rawToken = `EMV-${randomBase64Url(16)}`;
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60_000).toISOString();

  await iamPool.query(
    `INSERT INTO iam_action_tokens (
       token_hash_sha256, sitto_account_id, action_type, target_value, expires_at
     ) VALUES ($1, $2, 'VERIFY_EMAIL', $3, $4)`,
    [tokenHash, params.sittoAccountId, accRes.rows[0].primary_email, expiresAt]
  );

  return {
    ok: true,
    ...(process.env.NODE_ENV !== 'production' ? { devVerifyToken: rawToken } : {}),
  };
}

export async function confirmEmailVerification(params: {
  token: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true; sittoAccountId: string }> {
  await ensureIamOrgSchema();
  const tokenHash = await sha256Hex((params.token ?? '').trim());
  const iamPool = getIamPgPool();
  const tokRes = await iamPool.query<{
    sitto_account_id: string;
    is_used: boolean;
    expires_at: Date;
    status: string;
  }>(
    `SELECT t.sitto_account_id, t.is_used, t.expires_at, a.status
     FROM iam_action_tokens t
     JOIN iam_accounts a ON a.sitto_account_id = t.sitto_account_id
     WHERE t.token_hash_sha256 = $1 AND t.action_type = 'VERIFY_EMAIL'
     LIMIT 1`,
    [tokenHash]
  );

  if (tokRes.rows.length === 0) {
    throw new IamPgServiceError(400, 'IAM_VERIFY_TOKEN_INVALID', 'Token de verificación inválido.');
  }
  const row = tokRes.rows[0];
  if (row.is_used || new Date(row.expires_at).getTime() <= Date.now()) {
    throw new IamPgServiceError(400, 'IAM_VERIFY_TOKEN_EXPIRED', 'Token expirado o ya utilizado.');
  }

  await iamPool.query(
    `UPDATE iam_action_tokens SET is_used = TRUE WHERE token_hash_sha256 = $1`,
    [tokenHash]
  );

  const wasPending = normalizeAccountStatus(row.status) === 'PENDING_VERIFICATION';
  await iamPool.query(
    `UPDATE iam_accounts
     SET is_email_verified = TRUE,
         email_verified_at = NOW(),
         status = CASE WHEN status = 'PENDING_VERIFICATION' THEN 'ACTIVE' ELSE status END,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [row.sitto_account_id]
  );

  if (wasPending) {
    await iamPool.query(
      `INSERT INTO iam_account_status_history (
         sitto_account_id, prev_status, next_status, reason, actor_account_id, ip_address
       ) VALUES ($1, 'PENDING_VERIFICATION', 'ACTIVE', 'Correo electrónico verificado', $1, $2::inet)`,
      [row.sitto_account_id, params.clientIp]
    );
  }

  await writeSecurityAuditLog({
    sittoAccountId: row.sitto_account_id,
    eventType: 'EMAIL_VERIFIED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  return { ok: true, sittoAccountId: String(row.sitto_account_id) };
}

// ============================================================================
// 5. PRIVACIDAD DE DATOS EN 3 EJES: CON NOSOTROS, CON TERCEROS Y ARCO EXPORT
// ============================================================================

export async function updateMyPlatformConsents(params: {
  sittoAccountId: string;
  updates: Partial<Record<SittoConsentKey, boolean>>;
  clientIp: string | null;
  userAgent: string;
}): Promise<SittoIdConsentDto[]> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();

  for (const def of DEFAULT_SITTO_CONSENTS) {
    const requested = params.updates[def.key];
    if (requested === undefined && !def.mandatory) continue;
    const finalGranted = def.mandatory ? true : Boolean(requested);
    await iamPool.query(
      `INSERT INTO iam_account_consents (
         sitto_account_id, consent_key, granted, policy_version, source, ip_address, updated_at
       ) VALUES ($1, $2, $3, '2026.1', 'SITTO_ID_CENTER', $4::inet, NOW())
       ON CONFLICT (sitto_account_id, consent_key) DO UPDATE
       SET granted = EXCLUDED.granted,
           ip_address = EXCLUDED.ip_address,
           updated_at = NOW()`,
      [params.sittoAccountId, def.key, finalGranted, params.clientIp]
    );
  }

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'CONSENT_UPDATED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { keys: Object.keys(params.updates) },
  });

  const ov = await getSittoIdOverview({ sittoAccountId: params.sittoAccountId });
  return ov.consents;
}

export async function createMyThirdPartyGrant(params: {
  sittoAccountId: string;
  partnerKey: string;
  partnerName: string;
  partnerCategory?: string;
  scopes: string[];
  sharedFields: string[];
  clientIp: string | null;
  userAgent: string;
}): Promise<SittoIdThirdPartyGrantDto> {
  await ensureIamOrgSchema();
  const cleanKey = (params.partnerKey ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 80);
  const cleanName = (params.partnerName ?? '').trim().slice(0, 140);
  if (!cleanKey || cleanName.length < 2) {
    throw new IamPgServiceError(
      400,
      'IAM_INVALID_PARTNER',
      'Especificá un identificador y nombre válido para la integración externa.'
    );
  }

  const scopes = Array.isArray(params.scopes)
    ? params.scopes.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
    : ['profile:basic'];
  const sharedFields = Array.isArray(params.sharedFields)
    ? params.sharedFields.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
    : ['handle', 'fullName'];

  const grantId = generateUuidV7();
  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    grant_id: string;
    partner_key: string;
    partner_name: string;
    partner_category: string;
    scopes_json: unknown;
    shared_fields_json: unknown;
    status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
    granted_at: Date;
  }>(
    `INSERT INTO iam_third_party_grants (
       grant_id, sitto_account_id, partner_key, partner_name, partner_category,
       scopes_json, shared_fields_json, status
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, 'ACTIVE')
     RETURNING grant_id, partner_key, partner_name, partner_category,
               scopes_json, shared_fields_json, status, granted_at`,
    [
      grantId,
      params.sittoAccountId,
      cleanKey,
      cleanName,
      (params.partnerCategory ?? 'INTEGRATION').trim().slice(0, 40),
      JSON.stringify(scopes),
      JSON.stringify(sharedFields),
    ]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'THIRD_PARTY_GRANT_CREATED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { partnerKey: cleanKey, scopes },
  });

  const row = res.rows[0];
  return {
    grantId: String(row.grant_id),
    partnerKey: String(row.partner_key),
    partnerName: String(row.partner_name),
    partnerCategory: String(row.partner_category),
    scopes,
    sharedFields,
    status: row.status,
    grantedAt: toIsoSafe(row.granted_at) ?? new Date().toISOString(),
    lastAccessedAt: null,
    expiresAt: null,
    revokedAt: null,
    revokedReason: null,
  };
}

export async function revokeMyThirdPartyGrant(params: {
  sittoAccountId: string;
  grantId: string;
  reason?: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true }> {
  await ensureIamOrgSchema();
  if (!VALID_UUID_RE.test(params.grantId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_GRANT_ID', 'ID de autorización inválido.');
  }

  const iamPool = getIamPgPool();
  const res = await iamPool.query(
    `UPDATE iam_third_party_grants
     SET status = 'REVOKED',
         revoked_at = NOW(),
         revoked_reason = $3
     WHERE grant_id = $1 AND sitto_account_id = $2 AND status = 'ACTIVE'`,
    [
      params.grantId,
      params.sittoAccountId,
      (params.reason ?? 'Revocado por el titular en Centro Sitto ID').slice(0, 160),
    ]
  );

  if ((res.rowCount ?? 0) === 0) {
    throw new IamPgServiceError(
      404,
      'IAM_GRANT_NOT_FOUND',
      'La autorización de tercero no existe o ya fue revocada.'
    );
  }

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'THIRD_PARTY_GRANT_REVOKED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { grantId: params.grantId },
  });

  return { ok: true };
}

export async function exportMyPersonalData(params: {
  sittoAccountId: string;
  currentSessionId?: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  exportedAt: string;
  schemaVersion: string;
  identityCenter: SittoIdOverviewDto;
}> {
  const overview = await getSittoIdOverview({
    sittoAccountId: params.sittoAccountId,
    currentSessionId: params.currentSessionId,
  });

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'DATA_EXPORTED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
  });

  return {
    exportedAt: new Date().toISOString(),
    schemaVersion: 'sitto-id-arco-v1',
    identityCenter: overview,
  };
}

// ============================================================================
// 6. CICLO DE VIDA VOLUNTARIO & GOBERNANZA DE ADMINISTRADOR DE PLATAFORMA
// ============================================================================

export async function deactivateMyAccount(params: {
  sittoAccountId: string;
  currentPassword: string;
  reason?: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true; status: SittoAccountStatus }> {
  await ensureIamOrgSchema();
  const iamPool = getIamPgPool();
  const accRes = await iamPool.query<{
    password_hash: string | null;
    status: string;
  }>(
    `SELECT password_hash, status FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [params.sittoAccountId]
  );
  if (accRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
  }

  const acc = accRes.rows[0];
  const currentStatus = normalizeAccountStatus(acc.status);
  const transition = canTransitionAccountStatus(currentStatus, 'DEACTIVATED', false);
  if (!transition.allowed) {
    throw new IamPgServiceError(409, 'IAM_INVALID_STATUS_TRANSITION', transition.reason ?? 'Transición no permitida.');
  }

  const digest = parseStoredPasswordDigest(acc.password_hash);
  const pwdOk = digest ? await verifyIamPassword(params.currentPassword ?? '', digest) : false;
  if (!pwdOk) {
    throw new IamPgServiceError(401, 'IAM_INVALID_PASSWORD', 'Contraseña incorrecta.');
  }

  const reason =
    (params.reason ?? 'Desactivación voluntaria solicitada por el titular').trim().slice(0, 240);

  await iamPool.query(
    `UPDATE iam_accounts
     SET status = 'DEACTIVATED',
         status_reason = $2,
         status_changed_at = NOW(),
         deactivated_at = NOW(),
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.sittoAccountId, reason]
  );

  await iamPool.query(
    `UPDATE iam_sessions SET revoked_at = NOW() WHERE sitto_account_id = $1 AND revoked_at IS NULL`,
    [params.sittoAccountId]
  );

  await iamPool.query(
    `INSERT INTO iam_account_status_history (
       sitto_account_id, prev_status, next_status, reason, actor_account_id, ip_address
     ) VALUES ($1, $2, 'DEACTIVATED', $3, $1, $4::inet)`,
    [params.sittoAccountId, currentStatus, reason, params.clientIp]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.sittoAccountId,
    eventType: 'ACCOUNT_STATUS_CHANGED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: { prevStatus: currentStatus, nextStatus: 'DEACTIVATED', reason },
  });

  return { ok: true, status: 'DEACTIVATED' };
}

async function assertPlatformAdminActor(actorAccountId: string): Promise<SittoPlatformRole> {
  await ensureIamOrgSchema();
  const res = await getIamPgPool().query<{ platform_role: string; status: string }>(
    `SELECT platform_role, status FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [actorAccountId]
  );
  if (res.rows.length === 0 || normalizeAccountStatus(res.rows[0].status) !== 'ACTIVE') {
    throw new IamPgServiceError(403, 'IAM_FORBIDDEN_PLATFORM_ROLE', 'Acceso denegado.');
  }
  const role = normalizePlatformRole(res.rows[0].platform_role);
  if (role !== 'PLATFORM_ADMIN' && role !== 'PLATFORM_OPERATOR') {
    throw new IamPgServiceError(
      403,
      'IAM_FORBIDDEN_PLATFORM_ROLE',
      'Solo Administradores u Operadores de Plataforma Sitto pueden acceder a esta consola.'
    );
  }
  return role;
}

export async function listPlatformAccounts(params: {
  actorAccountId: string;
  search?: string;
  statusFilter?: string;
  kycFilter?: string;
  limit?: number;
}): Promise<SittoIdPlatformAccountRowDto[]> {
  await assertPlatformAdminActor(params.actorAccountId);
  const limit = Math.min(100, Math.max(1, Number(params.limit ?? 50)));
  const search = (params.search ?? '').trim();
  const statusFilter = (params.statusFilter ?? '').trim().toUpperCase();
  const kycFilter = (params.kycFilter ?? '').trim().toUpperCase();

  const conditions: string[] = ['1=1'];
  const values: unknown[] = [];

  if (search) {
    values.push(`%${search}%`);
    const idx = values.length;
    conditions.push(
      `(a.handle ILIKE $${idx} OR a.full_name ILIKE $${idx} OR a.primary_email ILIKE $${idx})`
    );
  }
  if (statusFilter) {
    values.push(statusFilter);
    conditions.push(`a.status = $${values.length}`);
  }
  if (kycFilter) {
    values.push(kycFilter);
    conditions.push(`a.kyc_status = $${values.length}`);
  }

  values.push(limit);
  const res = await getIamPgPool().query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
    status: string;
    status_reason: string;
    platform_role: string;
    is_email_verified: boolean;
    mfa_enabled: boolean;
    kyc_status: string;
    kyc_level: string;
    account_tier: string;
    plan_code: SittoSubscriptionPlanCode | null;
    plan_status: SittoSubscriptionStatus | null;
    orgs_count: number;
    last_login_at: Date | null;
    created_at: Date;
  }>(
    `SELECT a.sitto_account_id, a.handle, a.full_name, a.primary_email,
            a.status, a.status_reason, a.platform_role, a.is_email_verified,
            a.mfa_enabled, a.kyc_status, a.kyc_level, a.account_tier,
            s.plan_code, s.status AS plan_status,
            COALESCE((
              SELECT COUNT(*)::int FROM iam_organization_members m
              WHERE m.sitto_account_id = a.sitto_account_id AND m.status = 'ACTIVE'
            ), 0) AS orgs_count,
            a.last_login_at, a.created_at
     FROM iam_accounts a
     LEFT JOIN iam_account_subscriptions s ON s.sitto_account_id = a.sitto_account_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY a.created_at DESC
     LIMIT $${values.length}`,
    values
  );

  return res.rows.map((r) => ({
    sittoAccountId: String(r.sitto_account_id),
    handle: String(r.handle),
    fullName: String(r.full_name),
    email: String(r.primary_email),
    status: normalizeAccountStatus(r.status),
    statusReason: String(r.status_reason ?? ''),
    platformRole: normalizePlatformRole(r.platform_role),
    isEmailVerified: Boolean(r.is_email_verified),
    mfaEnabled: Boolean(r.mfa_enabled),
    kycStatus: normalizeKycStatus(r.kyc_status),
    kycLevel: normalizeKycLevel(r.kyc_level),
    accountTier: normalizeAccountTier(r.account_tier),
    planCode: r.plan_code ?? 'FREE',
    planStatus: r.plan_status ?? 'ACTIVE',
    orgsCount: Number(r.orgs_count ?? 0),
    lastLoginAt: toIsoSafe(r.last_login_at),
    createdAt: toIsoSafe(r.created_at) ?? new Date().toISOString(),
  }));
}

export async function adminUpdateAccountStatus(params: {
  actorAccountId: string;
  targetAccountId: string;
  nextStatus: SittoAccountStatus;
  reason: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true; status: SittoAccountStatus }> {
  await assertPlatformAdminActor(params.actorAccountId);
  if (!VALID_UUID_RE.test(params.targetAccountId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_ACCOUNT_ID', 'UUID de cuenta inválido.');
  }
  const cleanReason = (params.reason ?? '').trim().slice(0, 240);
  if (cleanReason.length < 3) {
    throw new IamPgServiceError(
      400,
      'IAM_REASON_REQUIRED',
      'Ingresá un motivo claro para auditar el cambio de estado.'
    );
  }

  const iamPool = getIamPgPool();
  const targetRes = await iamPool.query<{ status: string }>(
    `SELECT status FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
    [params.targetAccountId]
  );
  if (targetRes.rows.length === 0) {
    throw new IamPgServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta objetivo no encontrada.');
  }

  const prevStatus = normalizeAccountStatus(targetRes.rows[0].status);
  const nextStatus = normalizeAccountStatus(params.nextStatus);
  const transition = canTransitionAccountStatus(prevStatus, nextStatus, true);
  if (!transition.allowed) {
    throw new IamPgServiceError(
      409,
      'IAM_INVALID_STATUS_TRANSITION',
      transition.reason ?? 'Transición no permitida.'
    );
  }

  await iamPool.query(
    `UPDATE iam_accounts
     SET status = $2::varchar,
         status_reason = $3,
         status_changed_at = NOW(),
         locked_until = CASE WHEN $2::varchar = 'ACTIVE' THEN NULL ELSE locked_until END,
         failed_login_count = CASE WHEN $2::varchar = 'ACTIVE' THEN 0 ELSE failed_login_count END,
         deactivated_at = CASE WHEN $2::varchar = 'DEACTIVATED' THEN NOW() ELSE deactivated_at END,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.targetAccountId, nextStatus, cleanReason]
  );

  if (nextStatus !== 'ACTIVE') {
    await iamPool.query(
      `UPDATE iam_sessions SET revoked_at = NOW() WHERE sitto_account_id = $1 AND revoked_at IS NULL`,
      [params.targetAccountId]
    );
  }

  await iamPool.query(
    `INSERT INTO iam_account_status_history (
       sitto_account_id, prev_status, next_status, reason, actor_account_id, ip_address
     ) VALUES ($1, $2, $3, $4, $5, $6::inet)`,
    [
      params.targetAccountId,
      prevStatus,
      nextStatus,
      cleanReason,
      params.actorAccountId,
      params.clientIp,
    ]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.targetAccountId,
    eventType: 'ACCOUNT_STATUS_CHANGED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: {
      actorAccountId: params.actorAccountId,
      prevStatus,
      nextStatus,
      reason: cleanReason,
    },
  });

  return { ok: true, status: nextStatus };
}

export async function adminReviewAccountKyc(params: {
  actorAccountId: string;
  targetAccountId: string;
  decision: 'VERIFIED' | 'REJECTED';
  rejectionReason?: string;
  approvedLevel?: SittoKycLevel;
  clientIp: string | null;
  userAgent: string;
}): Promise<{ ok: true; kycStatus: SittoKycStatus; kycLevel: SittoKycLevel }> {
  await assertPlatformAdminActor(params.actorAccountId);
  if (!VALID_UUID_RE.test(params.targetAccountId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_ACCOUNT_ID', 'UUID de cuenta inválido.');
  }

  const decision: 'VERIFIED' | 'REJECTED' =
    params.decision === 'VERIFIED' ? 'VERIFIED' : 'REJECTED';
  const rejectionReason =
    decision === 'REJECTED'
      ? (params.rejectionReason ?? 'Documentación inconsistente o ilegible').trim().slice(0, 240)
      : null;

  const iamPool = getIamPgPool();
  const kycRes = await iamPool.query<{ requested_level: SittoKycLevel }>(
    `SELECT requested_level FROM iam_account_kyc WHERE sitto_account_id = $1 LIMIT 1`,
    [params.targetAccountId]
  );
  if (kycRes.rows.length === 0) {
    throw new IamPgServiceError(
      404,
      'IAM_KYC_NOT_SUBMITTED',
      'La cuenta aún no envió verificación KYC para revisar.'
    );
  }

  const finalLevel: SittoKycLevel =
    decision === 'VERIFIED'
      ? params.approvedLevel ?? kycRes.rows[0].requested_level
      : 'BASIC';

  await iamPool.query(
    `UPDATE iam_account_kyc
     SET status = $2,
         rejection_reason = $3,
         reviewed_by = $4,
         reviewed_at = NOW(),
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.targetAccountId, decision, rejectionReason, params.actorAccountId]
  );

  await iamPool.query(
    `UPDATE iam_accounts
     SET kyc_status = $2,
         kyc_level = $3,
         updated_at = NOW()
     WHERE sitto_account_id = $1`,
    [params.targetAccountId, decision, finalLevel]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.targetAccountId,
    eventType: 'KYC_REVIEWED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: {
      actorAccountId: params.actorAccountId,
      decision,
      kycLevel: finalLevel,
      rejectionReason,
    },
  });

  return { ok: true, kycStatus: decision, kycLevel: finalLevel };
}

export async function getMyProductEntitlements(
  sittoAccountId: string
): Promise<SittoProductEntitlementsDto> {
  const overview = await getSittoIdOverview({ sittoAccountId });
  return overview.entitlements;
}

export async function adminUpdateAccountSubscriptionPlan(params: {
  actorAccountId: string;
  targetAccountId: string;
  planCode: SittoSubscriptionPlanCode;
  status?: SittoSubscriptionStatus;
  maxErpCompaniesOverride?: number | null;
  notes?: string;
  clientIp: string | null;
  userAgent: string;
}): Promise<{
  ok: true;
  planCode: SittoSubscriptionPlanCode;
  status: SittoSubscriptionStatus;
  erpAccessEnabled: boolean;
  maxErpCompaniesOverride: number | null;
}> {
  await assertPlatformAdminActor(params.actorAccountId);
  if (!VALID_UUID_RE.test(params.targetAccountId ?? '')) {
    throw new IamPgServiceError(400, 'IAM_INVALID_ACCOUNT_ID', 'UUID de cuenta inválido.');
  }

  const planCode: SittoSubscriptionPlanCode =
    params.planCode === 'CORE' ||
    params.planCode === 'PRO' ||
    params.planCode === 'ENTERPRISE'
      ? params.planCode
      : 'FREE';
  const status: SittoSubscriptionStatus =
    params.status === 'TRIAL' ||
    params.status === 'PAST_DUE' ||
    params.status === 'SUSPENDED' ||
    params.status === 'CANCELLED'
      ? params.status
      : 'ACTIVE';

  const erpAccessEnabled = isPaidSubscriptionPlan(planCode, status);
  const workspacesAccessEnabled = status !== 'SUSPENDED' && status !== 'CANCELLED';
  const maxErpCompaniesOverride =
    typeof params.maxErpCompaniesOverride === 'number' &&
    Number.isInteger(params.maxErpCompaniesOverride) &&
    params.maxErpCompaniesOverride >= 1
      ? params.maxErpCompaniesOverride
      : null;
  const cleanNotes = (
    params.notes ??
    (erpAccessEnabled
      ? `Plan ${planCode} activo: Sitto ERP y Sitto Workspaces habilitados.`
      : `Plan ${planCode}: acceso restringido a Sitto Workspaces.`)
  )
    .trim()
    .slice(0, 240);

  const subId = generateUuidV7();
  await getIamPgPool().query(
    `INSERT INTO iam_account_subscriptions (
       account_sub_id, sitto_account_id, plan_code, status,
       erp_access_enabled, workspaces_access_enabled, max_erp_companies_override,
       activation_channel, notes, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ADMIN_OVERRIDE', $8, NOW())
     ON CONFLICT (sitto_account_id) DO UPDATE
     SET plan_code = EXCLUDED.plan_code,
         status = EXCLUDED.status,
         erp_access_enabled = EXCLUDED.erp_access_enabled,
         workspaces_access_enabled = EXCLUDED.workspaces_access_enabled,
         max_erp_companies_override = EXCLUDED.max_erp_companies_override,
         activation_channel = 'ADMIN_OVERRIDE',
         notes = EXCLUDED.notes,
         updated_at = NOW()`,
    [
      subId,
      params.targetAccountId,
      planCode,
      status,
      erpAccessEnabled,
      workspacesAccessEnabled,
      maxErpCompaniesOverride,
      cleanNotes,
    ]
  );

  await writeSecurityAuditLog({
    sittoAccountId: params.targetAccountId,
    eventType: 'ACCOUNT_STATUS_CHANGED',
    clientIp: params.clientIp,
    userAgent: params.userAgent,
    metadata: {
      actorAccountId: params.actorAccountId,
      action: 'SET_PLAN',
      planCode,
      status,
      erpAccessEnabled,
      maxErpCompaniesOverride,
    },
  });

  return { ok: true, planCode, status, erpAccessEnabled, maxErpCompaniesOverride };
}
