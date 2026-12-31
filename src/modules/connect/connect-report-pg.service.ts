import { generateUuidV7 } from '@/iam/crypto';
import {
  CONNECT_REPORT_DETAILS_MAX,
  isValidConnectReportReason,
  isValidUuid,
} from '@/modules/connect/connect-domain';
import {
  ConnectPgError,
  ensureConnectPgSchema,
  getConnectPgPool,
} from '@/modules/connect/connect-pg';

export interface CreateConnectListingReportParams {
  slug: string;
  reasonCode: string;
  details?: string;
  reporterAccountId?: string | null;
  reporterHandle?: string | null;
  clientIp?: string | null;
}

export async function createConnectListingReport(
  params: CreateConnectListingReportParams
): Promise<{ reportId: string }> {
  await ensureConnectPgSchema();

  const reasonCode = String(params.reasonCode ?? '')
    .trim()
    .toUpperCase();
  if (!isValidConnectReportReason(reasonCode)) {
    throw new ConnectPgError(
      422,
      'INVALID_REPORT_REASON',
      'Elegí un motivo válido para el reporte.'
    );
  }
  const details = String(params.details ?? '')
    .trim()
    .slice(0, CONNECT_REPORT_DETAILS_MAX);
  if (reasonCode === 'OTRO' && details.length < 10) {
    throw new ConnectPgError(
      422,
      'REPORT_DETAILS_REQUIRED',
      'Contanos brevemente qué ocurre (mínimo 10 caracteres).'
    );
  }

  const slug = String(params.slug ?? '').trim();
  const pool = getConnectPgPool();
  const listingRes = await pool.query<{ listing_id: string; title: string }>(
    `SELECT listing_id, title FROM sc_listings
      WHERE slug = $1 AND status IN ('PUBLISHED', 'LOW_VISIBILITY')
      LIMIT 1`,
    [slug]
  );
  const listing = listingRes.rows[0];
  if (!listing) {
    throw new ConnectPgError(404, 'LISTING_NOT_FOUND', 'La oferta ya no está disponible.');
  }

  // Anti-spam básico: máx. 5 reportes por IP/cuenta y oferta cada 24 h.
  const dupRes = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
       FROM sc_listing_reports
      WHERE listing_id = $1
        AND created_at > NOW() - INTERVAL '24 hours'
        AND (
          ($2::uuid IS NOT NULL AND reporter_account_id = $2::uuid)
          OR ($3::text IS NOT NULL AND client_ip = $3::text)
        )`,
    [listing.listing_id, params.reporterAccountId ?? null, params.clientIp ?? null]
  );
  if ((dupRes.rows[0]?.total ?? 0) >= 5) {
    throw new ConnectPgError(
      429,
      'REPORT_RATE_LIMITED',
      'Ya enviaste varios reportes para esta oferta. Nuestro equipo los está revisando.'
    );
  }

  const reportId = generateUuidV7();
  await pool.query(
    `INSERT INTO sc_listing_reports (
       report_id, listing_id, reporter_account_id, reporter_handle,
       reason_code, details, status, client_ip
     ) VALUES ($1, $2, $3, $4, $5, $6, 'OPEN', $7)`,
    [
      reportId,
      listing.listing_id,
      params.reporterAccountId ?? null,
      params.reporterHandle ?? null,
      reasonCode,
      details,
      params.clientIp ?? null,
    ]
  );

  await pool
    .query(
      `INSERT INTO sc_admin_audit_log (
         audit_id, actor_label, entity_type, entity_id, action, payload_json
       ) VALUES ($1, $2, 'LISTING', $3, 'REPORT_CREATED', $4::jsonb)`,
      [
        generateUuidV7(),
        params.reporterHandle ? `@${params.reporterHandle}` : 'visitante',
        listing.listing_id,
        JSON.stringify({ reportId, reasonCode, slug }),
      ]
    )
    .catch(() => {});

  return { reportId };
}

export type ConnectReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

export interface ConnectAdminReportDto {
  reportId: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  allyName: string;
  reporterAccountId: string | null;
  reporterHandle: string | null;
  reasonCode: string;
  details: string;
  status: ConnectReportStatus;
  createdAt: string;
}

export async function listAdminConnectListingReports(params?: {
  status?: ConnectReportStatus | 'ALL';
  limit?: number;
  offset?: number;
}): Promise<{ items: ConnectAdminReportDto[]; totalCount: number }> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const limit = Math.min(Math.max(1, Math.trunc(params?.limit ?? 30)), 100);
  const offset = Math.max(0, Math.trunc(params?.offset ?? 0));
  const statusFilter =
    params?.status && params.status !== 'ALL' ? params.status : null;

  const whereSql = statusFilter ? `WHERE r.status = $1` : '';
  const countParams = statusFilter ? [statusFilter] : [];
  const dataParams = statusFilter
    ? [statusFilter, limit, offset]
    : [limit, offset];
  const limitIdx = statusFilter ? '$2' : '$1';
  const offsetIdx = statusFilter ? '$3' : '$2';

  const [cntRes, rowsRes] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM sc_listing_reports r ${whereSql}`,
      countParams
    ),
    pool.query<{
      report_id: string;
      listing_id: string;
      listing_slug: string;
      listing_title: string;
      ally_name: string;
      reporter_account_id: string | null;
      reporter_handle: string | null;
      reason_code: string;
      details: string;
      status: ConnectReportStatus;
      created_at: Date | string;
    }>(
      `SELECT r.report_id, r.listing_id, l.slug AS listing_slug, l.title AS listing_title,
              a.display_name AS ally_name, r.reporter_account_id, r.reporter_handle,
              r.reason_code, r.details, r.status, r.created_at
         FROM sc_listing_reports r
         JOIN sc_listings l ON l.listing_id = r.listing_id
         JOIN sc_allies a ON a.ally_id = l.ally_id
        ${whereSql}
        ORDER BY CASE r.status WHEN 'OPEN' THEN 0 WHEN 'RESOLVED' THEN 1 ELSE 2 END,
                 r.created_at DESC
        LIMIT ${limitIdx} OFFSET ${offsetIdx}`,
      dataParams
    ),
  ]);

  return {
    totalCount: Number(cntRes.rows[0]?.total ?? 0),
    items: rowsRes.rows.map((r) => ({
      reportId: r.report_id,
      listingId: r.listing_id,
      listingSlug: r.listing_slug,
      listingTitle: r.listing_title,
      allyName: r.ally_name,
      reporterAccountId: r.reporter_account_id,
      reporterHandle: r.reporter_handle,
      reasonCode: r.reason_code,
      details: r.details,
      status: r.status,
      createdAt:
        r.created_at instanceof Date
          ? r.created_at.toISOString()
          : String(r.created_at),
    })),
  };
}

export async function updateAdminConnectListingReportStatus(params: {
  reportId: string;
  status: ConnectReportStatus;
  resolutionNotes?: string;
  actorLabel: string;
}): Promise<{ reportId: string; status: ConnectReportStatus }> {
  if (!isValidUuid(params.reportId)) {
    throw new ConnectPgError(400, 'INVALID_REPORT_ID', 'ID de reporte inválido.');
  }
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const upd = await pool.query<{
    report_id: string;
    listing_id: string;
    status: ConnectReportStatus;
  }>(
    `UPDATE sc_listing_reports
        SET status = $2
      WHERE report_id = $1
      RETURNING report_id, listing_id, status`,
    [params.reportId, params.status]
  );
  if (upd.rows.length === 0) {
    throw new ConnectPgError(404, 'REPORT_NOT_FOUND', 'Reporte no encontrado.');
  }
  const row = upd.rows[0];
  await pool
    .query(
      `INSERT INTO sc_admin_audit_log (
         audit_id, actor_label, entity_type, entity_id, action, payload_json
       ) VALUES ($1, $2, 'LISTING', $3, 'REPORT_MODERATED', $4::jsonb)`,
      [
        generateUuidV7(),
        params.actorLabel.slice(0, 120),
        row.listing_id,
        JSON.stringify({
          reportId: row.report_id,
          status: row.status,
          resolutionNotes: (params.resolutionNotes ?? '').trim().slice(0, 500),
        }),
      ]
    )
    .catch(() => {});
  return { reportId: row.report_id, status: row.status };
}
