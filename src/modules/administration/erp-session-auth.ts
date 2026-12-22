import type { NextRequest } from 'next/server';
import {
  getIamPgPool,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';

type IamSessionResolution = Awaited<ReturnType<typeof resolveDbSessionFromRequest>>;
import { getMyProductEntitlements } from '@/iam/sitto-id-center-pg.service';
import { getMod01Pool } from './mod01-postgres.service';
import { Mod01ApiError } from './mod01-shared';

export interface ErpCookieSessionContext {
  companyId: number;
  userId: number;
  branchId: number | null;
  sittoAccountId: string;
  authorizedCompanyIds: number[];
  session: IamSessionResolution;
}

export interface ErpCookieIdentity {
  sittoAccountId: string;
  session: IamSessionResolution;
  erpAccess: boolean;
  erpBlockedReason: string | null;
  authorizedCompanies: Array<{
    companyId: number;
    userId: number;
    branchId: number | null;
  }>;
}

function parsePositiveInt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Resuelve la identidad autenticada vía cookie Sitto ID y verifica
 * entitlements reales de acceso a Sitto ERP.
 * Retorna `null` si no existe cookie de sesión válida.
 */
export async function resolveErpCookieIdentity(
  req: NextRequest
): Promise<ErpCookieIdentity | null> {
  let session: IamSessionResolution;
  try {
    session = await resolveDbSessionFromRequest(req);
  } catch {
    return null;
  }

  const sittoAccountId = session.account.sittoAccountId;
  const entitlements = await getMyProductEntitlements(sittoAccountId);
  if (!entitlements.erpAccess) {
    throw new Mod01ApiError(
      403,
      'ERP_SUBSCRIPTION_REQUIRED',
      entitlements.erpBlockedReason ??
        'Tu cuenta requiere aprobación y suscripción activa para operar Sitto ERP.'
    );
  }

  const authorizedCompanies: Array<{
    companyId: number;
    userId: number;
    branchId: number | null;
  }> = [];

  try {
    const erpPool = getMod01Pool();
    const res = await erpPool.query<{
      company_id: number;
      user_id: number;
      default_branch_id: number | null;
    }>(
      `SELECT company_id, user_id, default_branch_id
         FROM adm_users
        WHERE sitto_account_id = $1
          AND is_active = TRUE
        ORDER BY company_id ASC, user_id ASC`,
      [sittoAccountId]
    );
    for (const row of res.rows) {
      authorizedCompanies.push({
        companyId: Number(row.company_id),
        userId: Number(row.user_id),
        branchId:
          row.default_branch_id !== null && row.default_branch_id !== undefined
            ? Number(row.default_branch_id)
            : null,
      });
    }
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code !== '42P01' && code !== '42703') {
      throw err;
    }
  }

  return {
    sittoAccountId,
    session,
    erpAccess: true,
    erpBlockedReason: null,
    authorizedCompanies,
  };
}

/**
 * Provisiona de forma segura la sociedad real del usuario en `adm_companies` / `adm_users`
 * si ya tiene una organización IAM activa pero aún no tenía fila en `adm_companies`.
 * No crea datos demo ficticios.
 */
async function ensureLinkedErpCompanyForOrg(
  identity: ErpCookieIdentity
): Promise<{ companyId: number; userId: number; branchId: number | null } | null> {
  const firstOrg = identity.session.companies[0];
  if (!firstOrg) return null;

  const erpPool = getMod01Pool();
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
      [firstOrg.companyCode, firstOrg.legalName, firstOrg.taxId ?? '80012345-0']
    );
    const companyId = Number(cRes.rows[0].company_id);

    await client.query(`SELECT set_config('app.current_company_id', $1, true)`, [
      String(companyId),
    ]);

    const uRes = await client.query<{ user_id: number; default_branch_id: number | null }>(
      `INSERT INTO adm_users (
         company_id, user_code, full_name, email, password_hash,
         is_superuser, is_active, sitto_account_id, sitto_handle_cached, linked_at
       ) VALUES ($1, $2, $3, $4, NULL, TRUE, TRUE, $5, $6, NOW())
       ON CONFLICT (company_id, user_code) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           email = EXCLUDED.email,
           is_active = TRUE,
           sitto_account_id = EXCLUDED.sitto_account_id,
           sitto_handle_cached = EXCLUDED.sitto_handle_cached,
           linked_at = NOW()
       RETURNING user_id, default_branch_id`,
      [
        companyId,
        identity.session.account.handle.slice(0, 40),
        identity.session.account.fullName.slice(0, 120),
        identity.session.account.email,
        identity.sittoAccountId,
        identity.session.account.handle.slice(0, 60),
      ]
    );

    const userId = Number(uRes.rows[0].user_id);
    const branchId =
      uRes.rows[0].default_branch_id !== null &&
      uRes.rows[0].default_branch_id !== undefined
        ? Number(uRes.rows[0].default_branch_id)
        : null;

    await client.query('COMMIT');

    await getIamPgPool()
      .query(
        `UPDATE iam_organizations
            SET erp_company_id = $2
          WHERE org_id = $1 AND erp_company_id IS NULL`,
        [firstOrg.orgId, companyId]
      )
      .catch(() => undefined);

    return { companyId, userId, branchId };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code === '42P01' || code === '42703' || code === '23502') {
      return null;
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Resuelve el contexto tenant/usuario ERP a partir de la cookie Sitto ID.
 * Bloquea cualquier intento de spoofing de `x-company-id` hacia empresas ajenas.
 */
export async function resolveErpSessionContextFromCookie(
  req: NextRequest
): Promise<ErpCookieSessionContext | null> {
  const identity = await resolveErpCookieIdentity(req);
  if (!identity) return null;

  let authorized = identity.authorizedCompanies;
  if (authorized.length === 0) {
    const provisioned = await ensureLinkedErpCompanyForOrg(identity);
    if (provisioned) {
      authorized = [provisioned];
    }
  }

  if (authorized.length === 0) {
    throw new Mod01ApiError(
      404,
      'COMPANY_NOT_PROVISIONED',
      'Aún no tenés una sociedad ERP creada. Creá tu empresa desde el Gate de Sitto ERP.'
    );
  }

  const explicitCompanyId =
    parsePositiveInt(req.headers.get('x-company-id')) ??
    parsePositiveInt(req.nextUrl.searchParams.get('companyId'));
  const explicitBranchId = parsePositiveInt(req.headers.get('x-branch-id'));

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

  return {
    companyId: chosen.companyId,
    userId: chosen.userId,
    branchId: explicitBranchId ?? chosen.branchId,
    sittoAccountId: identity.sittoAccountId,
    authorizedCompanyIds: authorized.map((c) => c.companyId),
    session: identity.session,
  };
}

/**
 * Enlaza la cuenta autenticada (cookie Sitto ID) como superusuario de una empresa ERP
 * recién creada desde `POST /api/v1/admin/companies`.
 */
export async function linkCookieAccountToCreatedCompany(params: {
  companyId: number;
  adminUserId: number;
  sittoAccountId: string;
  handle: string;
}): Promise<void> {
  try {
    await getMod01Pool().query(
      `UPDATE adm_users
          SET sitto_account_id = $3,
              sitto_handle_cached = $4,
              linked_at = NOW()
        WHERE company_id = $1 AND user_id = $2`,
      [params.companyId, params.adminUserId, params.sittoAccountId, params.handle.slice(0, 60)]
    );
  } catch {
    // Columnas opcionales en esquemas antiguos
  }
}
