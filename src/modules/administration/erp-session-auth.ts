import type { NextRequest } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { getMyProductEntitlements } from '@/iam/sitto-id-center-pg.service';
import {
  assertBranchAndPosAllowed,
  type ErpDataScope,
  type ErpPermissionCode,
  ErpRbacError,
  type ErpRoleCode,
  resolveEffectivePermissions,
  resolveErpLandingRoute,
} from './erp-rbac-domain';
import {
  countOwnedErpCompaniesByAccount,
  listMyErpCompanies,
  type ErpMemberCompanySummary,
  validateErpSessionByToken,
} from './erp-governance-pg.service';
import { getMod01Pool } from './mod01-postgres.service';
import { Mod01ApiError } from './mod01-shared';

type IamSessionResolution = Awaited<ReturnType<typeof resolveDbSessionFromRequest>>;

export const SITTO_ERP_SESSION_COOKIE = 'sitto_erp_session';

export function buildErpSessionCookieOptions(maxAgeSec = 12 * 3600) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSec,
  };
}

export interface ErpCookieSessionContext {
  companyId: number;
  userId: number;
  branchId: number | null;
  posRegister: string | null;
  sittoAccountId: string;
  erpSessionId: string | null;
  roleCode: ErpRoleCode;
  isPrimaryOwner: boolean;
  dataScope: ErpDataScope;
  allowedBranchIds: number[];
  allowedPosRegisters: string[];
  effectivePermissions: ErpPermissionCode[];
  sessionEpoch: number;
  landingRoute: string;
  authorizedCompanyIds: number[];
  session: IamSessionResolution;
}

export interface ErpCookieIdentity {
  sittoAccountId: string;
  session: IamSessionResolution;
  effectivePlanCode: string;
  canCreateErpCompany: boolean;
  maxErpCompanies: number;
  maxErpCompaniesOverride: number | null;
  ownedErpCompaniesCount: number;
  remainingErpCompanySlots: number;
  canAccessErp: boolean;
  erpAccess: boolean;
  erpBlockedReason: string | null;
  authorizedCompanies: ErpMemberCompanySummary[];
}

function parsePositiveInt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Resuelve la identidad autenticada vía cookie Sitto ID y verifica entitlements duales:
 * - `canCreateErpCompany`: plan pago o solicitud `iam_erp_access_requests` aprobada.
 * - `canAccessErp`: `canCreateErpCompany` O al menos una membresía activa en `adm_users`
 *   (incluso si la cuenta personal es FREE).
 * Cero acoplamiento ni joins con `iam_organizations`.
 */
export async function resolveErpCookieIdentity(
  req: NextRequest,
  options?: { allowUnenrolledForInvite?: boolean }
): Promise<ErpCookieIdentity | null> {
  let session: IamSessionResolution;
  try {
    session = await resolveDbSessionFromRequest(req);
  } catch {
    return null;
  }

  const sittoAccountId = session.account.sittoAccountId;
  const [entitlements, authorizedCompanies, ownedErpCompaniesCount] = await Promise.all([
    getMyProductEntitlements(sittoAccountId),
    listMyErpCompanies(sittoAccountId).catch((err) => {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === '42P01' || code === '42703') return [] as ErpMemberCompanySummary[];
      throw err;
    }),
    countOwnedErpCompaniesByAccount(sittoAccountId).catch((err) => {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code === '42P01' || code === '42703') return 0;
      throw err;
    }),
  ]);

  const canCreateErpCompany = Boolean(entitlements.canCreateErpCompany);
  const maxErpCompanies = Number(entitlements.maxErpCompanies ?? 0);
  const maxErpCompaniesOverride = entitlements.maxErpCompaniesOverride ?? null;
  const remainingErpCompanySlots = Math.max(0, maxErpCompanies - ownedErpCompaniesCount);
  const canAccessErp = Boolean(
    entitlements.canAccessErp || authorizedCompanies.length > 0
  );

  if (!canAccessErp && !options?.allowUnenrolledForInvite) {
    throw new Mod01ApiError(
      403,
      'ERP_SUBSCRIPTION_REQUIRED',
      entitlements.erpBlockedReason ??
        'Tu cuenta requiere aprobación/suscripción para crear una empresa o una invitación activa para unirte.'
    );
  }

  return {
    sittoAccountId,
    session,
    effectivePlanCode: entitlements.effectivePlanCode,
    canCreateErpCompany,
    maxErpCompanies,
    maxErpCompaniesOverride,
    ownedErpCompaniesCount,
    remainingErpCompanySlots,
    canAccessErp,
    erpAccess: canAccessErp,
    erpBlockedReason: canAccessErp ? null : entitlements.erpBlockedReason,
    authorizedCompanies,
  };
}

/**
 * Resuelve el contexto tenant/usuario/RBAC del ERP a partir de:
 * 1. Cookie HttpOnly `sitto_erp_session` validada contra PostgreSQL (`adm_erp_sessions` + `session_epoch`).
 * 2. Fallback únicamente cuando NO hay cookie `sitto_erp_session` pero la cuenta Sitto ID tiene
 *    membresía activa (rechazando cualquier `x-company-id` / `?companyId=` hacia otra empresa).
 * Nunca confía en `x-user-id`, `x-viewer-user-id` ni `x-sitto-rpt-*`.
 */
export async function resolveErpSessionContextFromCookie(
  req: NextRequest
): Promise<ErpCookieSessionContext | null> {
  const identity = await resolveErpCookieIdentity(req);
  if (!identity) return null;

  const explicitCompanyId =
    parsePositiveInt(req.headers.get('x-company-id')) ??
    parsePositiveInt(req.nextUrl.searchParams.get('companyId'));
  const explicitBranchId = parsePositiveInt(req.headers.get('x-branch-id'));

  const erpSessionToken = req.cookies.get(SITTO_ERP_SESSION_COOKIE)?.value?.trim();
  if (erpSessionToken) {
    const validated = await validateErpSessionByToken({
      plainToken: erpSessionToken,
      sittoAccountId: identity.sittoAccountId,
    });

    if (explicitCompanyId !== null && explicitCompanyId !== validated.companyId) {
      throw new Mod01ApiError(
        403,
        'TENANT_SPOOFING_BLOCKED',
        'El identificador de empresa solicitado no coincide con tu sesión ERP activa.'
      );
    }

    if (explicitBranchId !== null) {
      try {
        assertBranchAndPosAllowed({
          allowedBranchIds: validated.allowedBranchIds,
          branchId: explicitBranchId,
        });
      } catch (err) {
        if (err instanceof ErpRbacError) {
          throw new Mod01ApiError(err.statusCode, err.code, err.message);
        }
        throw err;
      }
    }

    return {
      companyId: validated.companyId,
      userId: validated.userId,
      branchId: explicitBranchId ?? validated.branchId,
      posRegister: validated.posRegister,
      sittoAccountId: identity.sittoAccountId,
      erpSessionId: validated.erpSessionId,
      roleCode: validated.roleCode,
      isPrimaryOwner: validated.isPrimaryOwner,
      dataScope: validated.dataScope,
      allowedBranchIds: validated.allowedBranchIds,
      allowedPosRegisters: validated.allowedPosRegisters,
      effectivePermissions: validated.effectivePermissions,
      sessionEpoch: validated.sessionEpoch,
      landingRoute: validated.landingRoute,
      authorizedCompanyIds: identity.authorizedCompanies.map((c) => c.companyId),
      session: identity.session,
    };
  }

  // En operación real exigimos sesión explícita 1 a 1 emitida desde el Portal Curado (/erp/gate).
  if (process.env.VITEST !== 'true') {
    throw new Mod01ApiError(
      401,
      'ERP_PORTAL_LOGIN_REQUIRED',
      'Ingresá a tu empresa desde el Portal de Acceso ERP (/erp/gate) con tus credenciales asignadas.'
    );
  }

  const authorized = identity.authorizedCompanies;
  if (authorized.length === 0) {
    throw new Mod01ApiError(
      404,
      'COMPANY_NOT_PROVISIONED',
      'Aún no tenés una sociedad ERP activa. Creá tu empresa o canjeá una invitación desde el Gate ERP.'
    );
  }

  let chosen = authorized[0];
  if (explicitCompanyId !== null) {
    const matched = authorized.find((c) => c.companyId === explicitCompanyId);
    if (!matched) {
      throw new Mod01ApiError(
        403,
        'TENANT_SPOOFING_BLOCKED',
        'Tu cuenta no tiene permisos sobre la sociedad solicitada.'
      );
    }
    chosen = matched;
  }

  if (explicitBranchId !== null) {
    try {
      assertBranchAndPosAllowed({
        allowedBranchIds: chosen.allowedBranchIds,
        branchId: explicitBranchId,
      });
    } catch (err) {
      if (err instanceof ErpRbacError) {
        throw new Mod01ApiError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  // Resolver overrides vigentes desde adm_user_permission_overrides bajo RLS
  let effectivePermissions = resolveEffectivePermissions(chosen.roleCode, []);
  try {
    const erpPool = getMod01Pool();
    const client = await erpPool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE erp_app_user');
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(chosen.companyId),
      ]);
      const ovRes = await client.query<{ permission_code: string; effect: 'GRANT' | 'DENY' }>(
        `SELECT permission_code, effect
           FROM adm_user_permission_overrides
          WHERE company_id = $1 AND user_id = $2
          LIMIT 100`,
        [chosen.companyId, chosen.userId]
      );
      await client.query('COMMIT');
      effectivePermissions = resolveEffectivePermissions(
        chosen.roleCode,
        ovRes.rows.map((r) => ({
          permissionCode: String(r.permission_code),
          effect: r.effect === 'DENY' ? 'DENY' : 'GRANT',
        }))
      );
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
    } finally {
      client.release();
    }
  } catch {
    // Fallback al rol base si overrides aún no existen
  }

  return {
    companyId: chosen.companyId,
    userId: chosen.userId,
    branchId: explicitBranchId ?? chosen.defaultBranchId,
    posRegister: null,
    sittoAccountId: identity.sittoAccountId,
    erpSessionId: null,
    roleCode: chosen.roleCode,
    isPrimaryOwner: chosen.isPrimaryOwner,
    dataScope: chosen.dataScope,
    allowedBranchIds: chosen.allowedBranchIds,
    allowedPosRegisters: chosen.allowedPosRegisters,
    effectivePermissions,
    sessionEpoch: chosen.sessionEpoch,
    landingRoute: resolveErpLandingRoute(chosen.roleCode),
    authorizedCompanyIds: authorized.map((c) => c.companyId),
    session: identity.session,
  };
}
