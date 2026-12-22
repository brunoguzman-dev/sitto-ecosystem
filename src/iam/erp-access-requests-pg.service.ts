import { generateUuidV7 } from '@/iam/crypto';
import {
  getIamPgPool,
  IamPgServiceError,
  writeSecurityAuditLog,
} from '@/iam/iam-postgres.service';
import type {
  SittoSubscriptionPlanCode,
  SittoSubscriptionStatus,
} from '@/iam/sitto-id-domain';
import { validateParaguayRuc } from '@/lib/paraguay-catalog-2026';

const VALID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_REQUEST_STATUSES: ReadonlySet<string> = new Set([
  'PENDING',
  'APPROVED',
  'REJECTED',
]);

const VALID_SUBSCRIPTION_PLANS: ReadonlySet<string> = new Set([
  'FREE',
  'CORE',
  'PRO',
  'ENTERPRISE',
]);

const VALID_SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set([
  'ACTIVE',
  'TRIAL',
  'PAST_DUE',
  'SUSPENDED',
  'CANCELLED',
]);

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

function normalizePagination(
  pageInput?: unknown,
  pageSizeInput?: unknown
): { page: number; pageSize: number; offset: number } {
  const rawPage = Number(pageInput);
  const rawSize = Number(pageSizeInput);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1
      ? Math.min(Math.floor(rawSize), MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

export type ErpAccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ErpAccessRequestDto {
  requestId: string;
  sittoAccountId: string;
  companyName: string;
  taxId: string | null;
  teamSize: string | null;
  requestedPlan: SittoSubscriptionPlanCode;
  notes: string;
  status: ErpAccessRequestStatus;
  reviewedByNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalAdminErpRequestRow extends ErpAccessRequestDto {
  accountHandle: string;
  accountFullName: string;
  accountEmail: string;
  currentPlanCode: string;
  currentPlanStatus: string;
  currentErpAccessEnabled: boolean;
}

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureErpAccessRequestsSchema(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const pool = getIamPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS iam_erp_access_requests (
          request_id       UUID PRIMARY KEY,
          sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
          company_name     VARCHAR(160) NOT NULL,
          tax_id           VARCHAR(32),
          team_size        VARCHAR(32),
          requested_plan   VARCHAR(25) NOT NULL DEFAULT 'CORE',
          notes            TEXT NOT NULL DEFAULT '',
          status           VARCHAR(24) NOT NULL DEFAULT 'PENDING',
          reviewed_by_note TEXT,
          reviewed_at      TIMESTAMPTZ,
          created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_iam_erp_req_account_status
          ON iam_erp_access_requests (sitto_account_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_iam_erp_req_status_created
          ON iam_erp_access_requests (status, created_at DESC);
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

function mapRequestRow(row: Record<string, unknown>): ErpAccessRequestDto {
  const toIso = (val: unknown): string | null => {
    if (!val) return null;
    if (val instanceof Date) return val.toISOString();
    return String(val);
  };
  return {
    requestId: String(row.request_id),
    sittoAccountId: String(row.sitto_account_id),
    companyName: String(row.company_name),
    taxId: row.tax_id ? String(row.tax_id) : null,
    teamSize: row.team_size ? String(row.team_size) : null,
    requestedPlan: String(row.requested_plan || 'CORE').toUpperCase() as SittoSubscriptionPlanCode,
    notes: String(row.notes ?? ''),
    status: String(row.status || 'PENDING').toUpperCase() as ErpAccessRequestStatus,
    reviewedByNote: row.reviewed_by_note ? String(row.reviewed_by_note) : null,
    reviewedAt: toIso(row.reviewed_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

export async function getLatestErpAccessRequestForAccount(
  sittoAccountId: string
): Promise<ErpAccessRequestDto | null> {
  await ensureErpAccessRequestsSchema();
  const pool = getIamPgPool();
  const res = await pool.query(
    `SELECT *
       FROM iam_erp_access_requests
      WHERE sitto_account_id = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [sittoAccountId]
  );
  if (res.rows.length === 0) return null;
  return mapRequestRow(res.rows[0] as Record<string, unknown>);
}

export async function submitErpAccessRequest(params: {
  sittoAccountId: string;
  companyName: string;
  taxId?: string | null;
  teamSize?: string | null;
  requestedPlan?: string | null;
  notes?: string | null;
}): Promise<ErpAccessRequestDto> {
  await ensureErpAccessRequestsSchema();

  const companyName = String(params.companyName ?? '').trim().slice(0, 160);
  if (companyName.length < 2) {
    throw new IamPgServiceError(
      422,
      'ERP_REQ_INVALID_COMPANY',
      'Ingresá el nombre o razón social de tu empresa (mínimo 2 caracteres).'
    );
  }

  let cleanTaxId: string | null = null;
  const rawTaxId = String(params.taxId ?? '').trim();
  if (rawTaxId) {
    if (/^\d{5,9}-\d$/.test(rawTaxId)) {
      const check = validateParaguayRuc(rawTaxId);
      if (!check.valid) {
        throw new IamPgServiceError(
          422,
          'ERP_REQ_INVALID_RUC',
          check.error ?? 'El RUC ingresado no supera la validación Módulo 11.'
        );
      }
      cleanTaxId = check.formatted;
    } else {
      cleanTaxId = rawTaxId.slice(0, 32);
    }
  }

  const teamSize = params.teamSize ? String(params.teamSize).trim().slice(0, 32) : null;
  const rawPlan = String(params.requestedPlan ?? 'CORE').trim().toUpperCase();
  const requestedPlan: SittoSubscriptionPlanCode =
    rawPlan === 'PRO' || rawPlan === 'ENTERPRISE' || rawPlan === 'FREE'
      ? (rawPlan as SittoSubscriptionPlanCode)
      : 'CORE';
  const notes = String(params.notes ?? '').trim().slice(0, 1200);

  const pool = getIamPgPool();
  const existing = await pool.query<{ request_id: string }>(
    `SELECT request_id
       FROM iam_erp_access_requests
      WHERE sitto_account_id = $1
        AND status = 'PENDING'
      ORDER BY created_at DESC
      LIMIT 1`,
    [params.sittoAccountId]
  );

  if (existing.rows.length > 0) {
    const upd = await pool.query(
      `UPDATE iam_erp_access_requests
          SET company_name = $2,
              tax_id = $3,
              team_size = $4,
              requested_plan = $5,
              notes = $6,
              updated_at = NOW()
        WHERE request_id = $1
        RETURNING *`,
      [
        existing.rows[0].request_id,
        companyName,
        cleanTaxId,
        teamSize,
        requestedPlan,
        notes,
      ]
    );
    return mapRequestRow(upd.rows[0] as Record<string, unknown>);
  }

  const requestId = generateUuidV7();
  const ins = await pool.query(
    `INSERT INTO iam_erp_access_requests (
       request_id, sitto_account_id, company_name, tax_id,
       team_size, requested_plan, notes, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING')
     RETURNING *`,
    [
      requestId,
      params.sittoAccountId,
      companyName,
      cleanTaxId,
      teamSize,
      requestedPlan,
      notes,
    ]
  );
  return mapRequestRow(ins.rows[0] as Record<string, unknown>);
}

export async function listGlobalAdminErpRequests(params: {
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{
  items: GlobalAdminErpRequestRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  await ensureErpAccessRequestsSchema();
  const pool = getIamPgPool();
  const { page, pageSize, offset } = normalizePagination(
    params.page,
    params.pageSize
  );

  const conditions: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (
    params.status &&
    params.status !== 'ALL' &&
    VALID_REQUEST_STATUSES.has(params.status)
  ) {
    conditions.push(`r.status = $${idx}`);
    values.push(params.status);
    idx += 1;
  }

  const q = params.search?.trim();
  if (q) {
    conditions.push(
      `(r.company_name ILIKE $${idx} OR a.handle ILIKE $${idx} OR a.primary_email ILIKE $${idx} OR COALESCE(r.tax_id, '') ILIKE $${idx})`
    );
    values.push(`%${q}%`);
    idx += 1;
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRes = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
       FROM iam_erp_access_requests r
       JOIN iam_accounts a ON a.sitto_account_id = r.sitto_account_id
       ${whereSql}`,
    values
  );
  const total = Number(countRes.rows[0]?.total ?? 0);

  const listValues = [...values, pageSize, offset];
  const rowsRes = await pool.query<Record<string, unknown>>(
    `SELECT r.*,
            a.handle AS account_handle,
            a.full_name AS account_full_name,
            a.primary_email AS account_email,
            COALESCE(s.plan_code, 'FREE') AS current_plan_code,
            COALESCE(s.status, 'ACTIVE') AS current_plan_status,
            COALESCE(s.erp_access_enabled, FALSE) AS current_erp_access_enabled
       FROM iam_erp_access_requests r
       JOIN iam_accounts a ON a.sitto_account_id = r.sitto_account_id
       LEFT JOIN iam_account_subscriptions s ON s.sitto_account_id = r.sitto_account_id
       ${whereSql}
       ORDER BY (r.status = 'PENDING') DESC, r.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
    listValues
  );

  return {
    items: rowsRes.rows.map((row) => ({
      ...mapRequestRow(row),
      accountHandle: String(row.account_handle ?? ''),
      accountFullName: String(row.account_full_name ?? ''),
      accountEmail: String(row.account_email ?? ''),
      currentPlanCode: String(row.current_plan_code ?? 'FREE'),
      currentPlanStatus: String(row.current_plan_status ?? 'ACTIVE'),
      currentErpAccessEnabled: Boolean(row.current_erp_access_enabled),
    })),
    total,
    page,
    pageSize,
  };
}

export async function reviewGlobalAdminErpRequest(params: {
  requestId: string;
  decision: 'APPROVED' | 'REJECTED';
  planCode?: SittoSubscriptionPlanCode;
  planStatus?: SittoSubscriptionStatus;
  erpAccessEnabled?: boolean;
  reviewNote?: string | null;
}): Promise<ErpAccessRequestDto> {
  await ensureErpAccessRequestsSchema();

  if (!VALID_UUID_RE.test(params.requestId ?? '')) {
    throw new IamPgServiceError(400, 'ERP_REQ_INVALID_ID', 'ID de solicitud inválido.');
  }

  const pool = getIamPgPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existingRes = await client.query(
      `SELECT * FROM iam_erp_access_requests WHERE request_id = $1 FOR UPDATE`,
      [params.requestId]
    );
    if (existingRes.rows.length === 0) {
      throw new IamPgServiceError(404, 'ERP_REQ_NOT_FOUND', 'Solicitud no encontrada.');
    }
    const existing = mapRequestRow(existingRes.rows[0] as Record<string, unknown>);
    const cleanNote = params.reviewNote
      ? String(params.reviewNote).trim().slice(0, 500)
      : params.decision === 'APPROVED'
        ? 'Acceso ERP aprobado desde consola administrativa local.'
        : 'Solicitud rechazada por administración.';

    const updatedRes = await client.query(
      `UPDATE iam_erp_access_requests
          SET status = $2,
              reviewed_by_note = $3,
              reviewed_at = NOW(),
              updated_at = NOW()
        WHERE request_id = $1
        RETURNING *`,
      [params.requestId, params.decision, cleanNote]
    );

    if (params.decision === 'APPROVED') {
      const targetPlan: SittoSubscriptionPlanCode =
        params.planCode && VALID_SUBSCRIPTION_PLANS.has(params.planCode)
          ? params.planCode
          : existing.requestedPlan;
      const targetStatus: SittoSubscriptionStatus =
        params.planStatus && VALID_SUBSCRIPTION_STATUSES.has(params.planStatus)
          ? params.planStatus
          : 'ACTIVE';
      const enableErp =
        params.erpAccessEnabled !== undefined ? Boolean(params.erpAccessEnabled) : true;

      await client.query(
        `INSERT INTO iam_account_subscriptions (
           account_sub_id, sitto_account_id, plan_code, status,
           erp_access_enabled, workspaces_access_enabled,
           activation_channel, notes, updated_at
         ) VALUES ($1, $2, $3, $4, $5, TRUE, 'ADMIN_OVERRIDE', $6, NOW())
         ON CONFLICT (sitto_account_id) DO UPDATE
         SET plan_code = EXCLUDED.plan_code,
             status = EXCLUDED.status,
             erp_access_enabled = EXCLUDED.erp_access_enabled,
             workspaces_access_enabled = TRUE,
             activation_channel = 'ADMIN_OVERRIDE',
             notes = EXCLUDED.notes,
             updated_at = NOW()`,
        [
          generateUuidV7(),
          existing.sittoAccountId,
          targetPlan,
          targetStatus,
          enableErp,
          cleanNote.slice(0, 240),
        ]
      );
    }

    await client.query('COMMIT');

    await writeSecurityAuditLog({
      sittoAccountId: existing.sittoAccountId,
      eventType: 'ACCOUNT_STATUS_CHANGED',
      clientIp: null,
      userAgent: 'global-admin-local',
      metadata: {
        action: params.decision === 'APPROVED' ? 'ERP_ACCESS_APPROVED' : 'ERP_ACCESS_REJECTED',
        requestId: params.requestId,
        note: cleanNote,
      },
    }).catch(() => undefined);

    return mapRequestRow(updatedRes.rows[0] as Record<string, unknown>);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
