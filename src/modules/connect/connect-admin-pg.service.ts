import type { Pool, PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import { resolveEffectiveCommission } from '@/modules/connect/connect-commission-domain';
import {
  buildConnectPaginationDto,
  getNatureLabel,
  isValidNatureForKind,
  normalizeListingSpecs,
  RESERVED_CONNECT_SLUGS,
  slugifyConnectValue,
  type ConnectAdminAccountLookupDto,
  type ConnectAdminAllyDto,
  type ConnectAdminAuditEntryDto,
  type ConnectAdminListingDto,
  type ConnectAdminPaginationDto,
  type ConnectCommissionModel,
  type ConnectCoverageMode,
  type ConnectCurrency,
  type ConnectListingKind,
  type ConnectListingStatus,
  type ConnectMediaDto,
  type ConnectPriceUnit,
} from '@/modules/connect/connect-domain';
import { deleteConnectListingMediaBinary } from '@/modules/connect/connect-media-storage.service';
import {
  ConnectPgError,
  ensureConnectPgSchema,
  getConnectPgPool,
} from '@/modules/connect/connect-pg';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_COVERAGE_MODES = new Set<ConnectCoverageMode>([
  'IN_PERSON',
  'HYBRID',
  'REMOTE',
]);
const VALID_CURRENCIES = new Set<ConnectCurrency>(['PYG', 'USD']);
const VALID_PRICE_UNITS = new Set<ConnectPriceUnit>([
  'HORA',
  'DIA',
  'MES',
  'PROYECTO',
  'CONSULTAR',
]);
const VALID_LISTING_STATUSES = new Set<ConnectListingStatus>([
  'DRAFT',
  'PUBLISHED',
  'LOW_VISIBILITY',
  'PAUSED',
  'ARCHIVED',
]);

function isValidUuid(val: string | null | undefined): boolean {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function toIsoString(raw: Date | string | null | undefined): string {
  if (!raw) return '';
  if (raw instanceof Date) return raw.toISOString();
  return String(raw);
}

function sanitizeStringList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .map((item) => item.slice(0, 160))
    .slice(0, 20);
}

function parseJsonStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
}

async function recordAdminAudit(
  db: Pool | PoolClient,
  params: {
    actorLabel: string;
    entityType: string;
    entityId?: string | null;
    action: string;
    payload?: Record<string, unknown>;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO sc_admin_audit_log (
       audit_id, actor_label, entity_type, entity_id, action, payload_json
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      generateUuidV7(),
      params.actorLabel.slice(0, 120),
      params.entityType.slice(0, 32),
      params.entityId ?? null,
      params.action.slice(0, 64),
      JSON.stringify(params.payload ?? {}),
    ]
  );
}

export async function lookupIamAccountsForAlly(
  query: string
): Promise<ConnectAdminAccountLookupDto[]> {
  const clean = String(query ?? '')
    .trim()
    .replace(/^@+/, '');
  if (!clean) return [];

  const iamPool = getIamPgPool();
  if (isValidUuid(clean)) {
    const res = await iamPool.query<{
      sitto_account_id: string;
      full_name: string;
      handle: string;
      primary_email: string;
      status: string;
    }>(
      `SELECT sitto_account_id, full_name, handle, primary_email, status
         FROM iam_accounts
        WHERE sitto_account_id = $1
        LIMIT 1`,
      [clean]
    );
    return res.rows.map((r) => ({
      sittoAccountId: r.sitto_account_id,
      fullName: r.full_name,
      handle: r.handle,
      email: r.primary_email,
      status: r.status,
    }));
  }

  const pattern = `%${clean.toLowerCase()}%`;
  const res = await iamPool.query<{
    sitto_account_id: string;
    full_name: string;
    handle: string;
    primary_email: string;
    status: string;
  }>(
    `SELECT sitto_account_id, full_name, handle, primary_email, status
       FROM iam_accounts
      WHERE LOWER(handle) LIKE $1
         OR LOWER(primary_email) LIKE $1
         OR LOWER(full_name) LIKE $1
      ORDER BY CASE WHEN LOWER(handle) = $2 THEN 0 ELSE 1 END, created_at DESC
      LIMIT 8`,
    [pattern, clean.toLowerCase()]
  );

  return res.rows.map((r) => ({
    sittoAccountId: r.sitto_account_id,
    fullName: r.full_name,
    handle: r.handle,
    email: r.primary_email,
    status: r.status,
  }));
}

async function resolveActiveIamAccount(
  identifier: string
): Promise<ConnectAdminAccountLookupDto> {
  const clean = String(identifier ?? '')
    .trim()
    .replace(/^@+/, '');
  if (!clean) {
    throw new ConnectPgError(
      422,
      'ALLY_SITTO_ID_REQUIRED',
      'Debés indicar la cuenta de Centro Sitto ID (@handle, correo o UUID) responsable del aliado.'
    );
  }

  const iamPool = getIamPgPool();
  const res = isValidUuid(clean)
    ? await iamPool.query<{
        sitto_account_id: string;
        full_name: string;
        handle: string;
        primary_email: string;
        status: string;
      }>(
        `SELECT sitto_account_id, full_name, handle, primary_email, status
           FROM iam_accounts
          WHERE sitto_account_id = $1
          LIMIT 1`,
        [clean]
      )
    : await iamPool.query<{
        sitto_account_id: string;
        full_name: string;
        handle: string;
        primary_email: string;
        status: string;
      }>(
        `SELECT sitto_account_id, full_name, handle, primary_email, status
           FROM iam_accounts
          WHERE LOWER(handle) = LOWER($1)
             OR LOWER(primary_email) = LOWER($1)
          LIMIT 1`,
        [clean]
      );

  if (res.rows.length === 0) {
    throw new ConnectPgError(
      404,
      'ALLY_SITTO_ID_NOT_FOUND',
      `No encontramos ninguna cuenta en Centro Sitto ID para "${identifier}".`
    );
  }

  const row = res.rows[0];
  if (row.status !== 'ACTIVE') {
    throw new ConnectPgError(
      422,
      'ALLY_SITTO_ID_INACTIVE',
      `La cuenta @${row.handle} está en estado ${row.status} y no puede vincularse como aliado activo.`
    );
  }

  return {
    sittoAccountId: row.sitto_account_id,
    fullName: row.full_name,
    handle: row.handle,
    email: row.primary_email,
    status: row.status,
  };
}

async function hydrateOwnerMap(
  accountIds: string[]
): Promise<Map<string, { handle: string; fullName: string }>> {
  const uniqueIds = Array.from(new Set(accountIds.filter(isValidUuid)));
  const map = new Map<string, { handle: string; fullName: string }>();
  if (uniqueIds.length === 0) return map;

  try {
    const res = await getIamPgPool().query<{
      sitto_account_id: string;
      handle: string;
      full_name: string;
    }>(
      `SELECT sitto_account_id, handle, full_name
         FROM iam_accounts
        WHERE sitto_account_id = ANY($1::uuid[])`,
      [uniqueIds]
    );
    for (const r of res.rows) {
      map.set(r.sitto_account_id, { handle: r.handle, fullName: r.full_name });
    }
  } catch {
    // Fallback silencioso si IAM pool no responde
  }
  return map;
}

const VALID_COMMISSION_MODELS = new Set<ConnectCommissionModel>([
  'PERCENTAGE_PER_CLIENT',
  'FIXED_PER_CLIENT',
  'HYBRID_PER_CLIENT',
  'NONE',
]);

function sanitizeCommissionModel(
  raw: unknown,
  fallback: ConnectCommissionModel = 'PERCENTAGE_PER_CLIENT'
): ConnectCommissionModel {
  const clean = String(raw ?? '').trim().toUpperCase() as ConnectCommissionModel;
  if (!clean) return fallback;
  if (!VALID_COMMISSION_MODELS.has(clean)) {
    throw new ConnectPgError(
      422,
      'INVALID_COMMISSION_MODEL',
      'Modelo de comisión inválido.'
    );
  }
  return clean;
}

function sanitizeCommissionPct(raw: unknown, fallback = 10): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    throw new ConnectPgError(
      422,
      'INVALID_COMMISSION_PCT',
      'El porcentaje de comisión debe estar entre 0 y 100%.'
    );
  }
  return Math.round(num * 100) / 100;
}

function sanitizeCommissionFixed(raw: unknown, fallback = 0): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    throw new ConnectPgError(
      422,
      'INVALID_COMMISSION_FIXED',
      'El monto fijo de comisión debe ser mayor o igual a 0.'
    );
  }
  return Math.trunc(num);
}

interface RawAllyRow {
  ally_id: string;
  owner_account_id: string;
  slug: string;
  display_name: string;
  legal_name: string;
  logo_url: string | null;
  bio: string;
  city: string;
  zone: string;
  whatsapp_e164: string;
  contact_email: string;
  website_url: string | null;
  verified_badge: boolean;
  commission_model?: ConnectCommissionModel | null;
  commission_pct?: string | number | null;
  commission_fixed_amount?: string | number | null;
  commission_currency?: ConnectCurrency | null;
  status: 'ACTIVE' | 'SUSPENDED';
  listings_count: number;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapAdminAlly(
  r: RawAllyRow,
  owners: Map<string, { handle: string; fullName: string }>
): ConnectAdminAllyDto {
  const owner = owners.get(r.owner_account_id);
  const rawModel = String(r.commission_model ?? 'PERCENTAGE_PER_CLIENT')
    .trim()
    .toUpperCase() as ConnectCommissionModel;
  const commissionModel = VALID_COMMISSION_MODELS.has(rawModel)
    ? rawModel
    : 'PERCENTAGE_PER_CLIENT';
  const commissionCurrency: ConnectCurrency =
    r.commission_currency === 'USD' ? 'USD' : 'PYG';

  return {
    allyId: r.ally_id,
    ownerAccountId: r.owner_account_id,
    ownerHandle: owner?.handle ?? 'desconocido',
    ownerFullName: owner?.fullName ?? 'Cuenta no encontrada',
    slug: r.slug,
    displayName: r.display_name,
    legalName: r.legal_name,
    logoUrl: r.logo_url ?? null,
    bio: r.bio,
    city: r.city,
    zone: r.zone,
    whatsappE164: r.whatsapp_e164,
    contactEmail: r.contact_email,
    websiteUrl: r.website_url ?? null,
    verifiedBadge: Boolean(r.verified_badge),
    commissionModel,
    commissionPct: Number(r.commission_pct ?? 10),
    commissionFixedAmount: Number(r.commission_fixed_amount ?? 0),
    commissionCurrency,
    status: r.status,
    listingsCount: Number(r.listings_count ?? 0),
    createdAt: toIsoString(r.created_at),
    updatedAt: toIsoString(r.updated_at),
  };
}

export async function listAdminConnectAlliesPaged(params?: {
  search?: string;
  status?: string;
  commissionModel?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: ConnectAdminAllyDto[]; pagination: ConnectAdminPaginationDto }> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const limit = Math.min(Math.max(1, Math.trunc(params?.limit ?? 15)), 50);
  const offset = Math.max(0, Math.trunc(params?.offset ?? 0));

  const clauses: string[] = [];
  const values: unknown[] = [];

  if (params?.status === 'ACTIVE' || params?.status === 'SUSPENDED') {
    values.push(params.status);
    clauses.push(`a.status = $${values.length}`);
  }
  const commUpper = params?.commissionModel?.trim().toUpperCase() as ConnectCommissionModel;
  if (commUpper && VALID_COMMISSION_MODELS.has(commUpper)) {
    values.push(commUpper);
    clauses.push(`a.commission_model = $${values.length}`);
  }
  if (params?.search?.trim()) {
    values.push(`%${params.search.trim()}%`);
    const p = `$${values.length}`;
    clauses.push(
      `(a.display_name ILIKE ${p} OR a.legal_name ILIKE ${p} OR a.slug ILIKE ${p} OR a.city ILIKE ${p})`
    );
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limitParamIdx = values.length + 1;
  const offsetParamIdx = values.length + 2;

  const [countRes, res] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM sc_allies a ${whereSql}`,
      values
    ),
    pool.query<RawAllyRow>(
      `SELECT a.*,
              (SELECT COUNT(*)::int FROM sc_listings l WHERE l.ally_id = a.ally_id) AS listings_count
         FROM sc_allies a
        ${whereSql}
        ORDER BY a.updated_at DESC, a.created_at DESC
        LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
      [...values, limit, offset]
    ),
  ]);

  const totalCount = Number(countRes.rows[0]?.total ?? 0);
  const owners = await hydrateOwnerMap(res.rows.map((r) => r.owner_account_id));
  return {
    items: res.rows.map((r) => mapAdminAlly(r, owners)),
    pagination: buildConnectPaginationDto(totalCount, limit, offset),
  };
}

export async function listAdminConnectAllies(params?: {
  search?: string;
  status?: string;
}): Promise<ConnectAdminAllyDto[]> {
  const { items } = await listAdminConnectAlliesPaged({
    ...params,
    limit: 50,
    offset: 0,
  });
  return items;
}

export interface CreateConnectAllyInput {
  ownerIdentifier: string;
  displayName: string;
  legalName?: string;
  slug?: string;
  logoUrl?: string | null;
  bio?: string;
  city?: string;
  zone?: string;
  whatsappE164?: string;
  contactEmail?: string;
  websiteUrl?: string | null;
  verifiedBadge?: boolean;
  commissionModel?: ConnectCommissionModel;
  commissionPct?: number;
  commissionFixedAmount?: number;
  commissionCurrency?: ConnectCurrency;
  status?: 'ACTIVE' | 'SUSPENDED';
}

export async function createConnectAlly(
  input: CreateConnectAllyInput,
  actorLabel: string
): Promise<ConnectAdminAllyDto> {
  await ensureConnectPgSchema();
  const displayName = String(input.displayName ?? '').trim();
  if (displayName.length < 2) {
    throw new ConnectPgError(
      422,
      'INVALID_ALLY_NAME',
      'El nombre visible del aliado debe tener al menos 2 caracteres.'
    );
  }

  const owner = await resolveActiveIamAccount(input.ownerIdentifier);
  const whatsapp = String(input.whatsappE164 ?? '').trim();
  const contactEmail = String(input.contactEmail ?? '').trim();
  const hasPhone = whatsapp.replace(/\D+/g, '').length >= 8;
  const hasMail = contactEmail.includes('@');
  if (!hasPhone && !hasMail) {
    throw new ConnectPgError(
      422,
      'ALLY_CONTACT_REQUIRED',
      'Indicá al menos un canal privado de contacto (WhatsApp o correo electrónico).'
    );
  }

  const baseSlug = slugifyConnectValue(input.slug?.trim() || displayName);
  const allyId = generateUuidV7();
  const finalSlug = input.slug?.trim()
    ? baseSlug
    : `${baseSlug}-${allyId.slice(-4)}`;

  const pool = getConnectPgPool();
  const status = input.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
  const commissionModel = sanitizeCommissionModel(input.commissionModel, 'PERCENTAGE_PER_CLIENT');
  const commissionPct = sanitizeCommissionPct(input.commissionPct, 10);
  const commissionFixedAmount = sanitizeCommissionFixed(input.commissionFixedAmount, 0);
  const commissionCurrency: ConnectCurrency =
    String(input.commissionCurrency ?? 'PYG').trim().toUpperCase() === 'USD'
      ? 'USD'
      : 'PYG';

  const res = await pool.query<RawAllyRow>(
    `INSERT INTO sc_allies (
       ally_id, owner_account_id, slug, display_name, legal_name,
       logo_url, bio, city, zone, whatsapp_e164, contact_email,
       website_url, verified_badge, commission_model, commission_pct,
       commission_fixed_amount, commission_currency, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING *, 0::int AS listings_count`,
    [
      allyId,
      owner.sittoAccountId,
      finalSlug,
      displayName.slice(0, 140),
      String(input.legalName ?? '').trim().slice(0, 180),
      input.logoUrl?.trim() || null,
      String(input.bio ?? '').trim(),
      String(input.city ?? 'Asunción').trim().slice(0, 80) || 'Asunción',
      String(input.zone ?? 'Central').trim().slice(0, 80),
      whatsapp.slice(0, 32),
      contactEmail.slice(0, 180),
      input.websiteUrl?.trim() || null,
      input.verifiedBadge ?? true,
      commissionModel,
      commissionPct,
      commissionFixedAmount,
      commissionCurrency,
      status,
    ]
  );

  await recordAdminAudit(pool, {
    actorLabel,
    entityType: 'ALLY',
    entityId: allyId,
    action: 'CREATE_ALLY',
    payload: {
      slug: finalSlug,
      displayName,
      ownerAccountId: owner.sittoAccountId,
      ownerHandle: owner.handle,
      commissionModel,
      commissionPct,
      commissionFixedAmount,
      commissionCurrency,
    },
  });

  const owners = new Map<string, { handle: string; fullName: string }>([
    [owner.sittoAccountId, { handle: owner.handle, fullName: owner.fullName }],
  ]);
  return mapAdminAlly(res.rows[0], owners);
}

export async function updateConnectAlly(
  allyId: string,
  input: Partial<CreateConnectAllyInput>,
  actorLabel: string
): Promise<ConnectAdminAllyDto> {
  if (!isValidUuid(allyId)) {
    throw new ConnectPgError(400, 'INVALID_ALLY_ID', 'ID de aliado inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const currentRes = await pool.query<RawAllyRow>(
    `SELECT a.*,
            (SELECT COUNT(*)::int FROM sc_listings l WHERE l.ally_id = a.ally_id) AS listings_count
       FROM sc_allies a
      WHERE a.ally_id = $1
      LIMIT 1`,
    [allyId]
  );
  if (currentRes.rows.length === 0) {
    throw new ConnectPgError(404, 'ALLY_NOT_FOUND', 'No encontramos ese aliado.');
  }
  const curr = currentRes.rows[0];

  let nextOwnerId = curr.owner_account_id;
  if (input.ownerIdentifier !== undefined && input.ownerIdentifier.trim()) {
    const owner = await resolveActiveIamAccount(input.ownerIdentifier);
    nextOwnerId = owner.sittoAccountId;
  }

  const nextDisplayName =
    input.displayName !== undefined
      ? String(input.displayName).trim()
      : curr.display_name;
  if (nextDisplayName.length < 2) {
    throw new ConnectPgError(
      422,
      'INVALID_ALLY_NAME',
      'El nombre visible del aliado debe tener al menos 2 caracteres.'
    );
  }

  const nextWhatsapp =
    input.whatsappE164 !== undefined
      ? String(input.whatsappE164).trim()
      : curr.whatsapp_e164;
  const nextEmail =
    input.contactEmail !== undefined
      ? String(input.contactEmail).trim()
      : curr.contact_email;
  if (nextWhatsapp.replace(/\D+/g, '').length < 8 && !nextEmail.includes('@')) {
    throw new ConnectPgError(
      422,
      'ALLY_CONTACT_REQUIRED',
      'El aliado debe conservar al menos un WhatsApp o correo válido.'
    );
  }

  const nextStatus =
    input.status === 'ACTIVE' || input.status === 'SUSPENDED'
      ? input.status
      : curr.status;

  const currModel = sanitizeCommissionModel(
    curr.commission_model,
    'PERCENTAGE_PER_CLIENT'
  );
  const currPct = Number(curr.commission_pct ?? 10);
  const currFixed = Number(curr.commission_fixed_amount ?? 0);
  const currCommCurrency: ConnectCurrency =
    curr.commission_currency === 'USD' ? 'USD' : 'PYG';

  const nextCommissionModel =
    input.commissionModel !== undefined
      ? sanitizeCommissionModel(input.commissionModel, currModel)
      : currModel;
  const nextCommissionPct =
    input.commissionPct !== undefined
      ? sanitizeCommissionPct(input.commissionPct, currPct)
      : currPct;
  const nextCommissionFixed =
    input.commissionFixedAmount !== undefined
      ? sanitizeCommissionFixed(input.commissionFixedAmount, currFixed)
      : currFixed;
  const nextCommissionCurrency: ConnectCurrency =
    input.commissionCurrency !== undefined
      ? String(input.commissionCurrency).trim().toUpperCase() === 'USD'
        ? 'USD'
        : 'PYG'
      : currCommCurrency;

  const updated = await pool.query<RawAllyRow>(
    `UPDATE sc_allies
        SET owner_account_id = $2,
            display_name = $3,
            legal_name = $4,
            logo_url = $5,
            bio = $6,
            city = $7,
            zone = $8,
            whatsapp_e164 = $9,
            contact_email = $10,
            website_url = $11,
            verified_badge = $12,
            commission_model = $13,
            commission_pct = $14,
            commission_fixed_amount = $15,
            commission_currency = $16,
            status = $17,
            updated_at = NOW()
      WHERE ally_id = $1
      RETURNING *, $18::int AS listings_count`,
    [
      allyId,
      nextOwnerId,
      nextDisplayName.slice(0, 140),
      input.legalName !== undefined
        ? String(input.legalName).trim().slice(0, 180)
        : curr.legal_name,
      input.logoUrl !== undefined ? input.logoUrl?.trim() || null : curr.logo_url,
      input.bio !== undefined ? String(input.bio).trim() : curr.bio,
      input.city !== undefined
        ? String(input.city).trim().slice(0, 80) || curr.city
        : curr.city,
      input.zone !== undefined ? String(input.zone).trim().slice(0, 80) : curr.zone,
      nextWhatsapp.slice(0, 32),
      nextEmail.slice(0, 180),
      input.websiteUrl !== undefined
        ? input.websiteUrl?.trim() || null
        : curr.website_url,
      input.verifiedBadge !== undefined
        ? Boolean(input.verifiedBadge)
        : curr.verified_badge,
      nextCommissionModel,
      nextCommissionPct,
      nextCommissionFixed,
      nextCommissionCurrency,
      nextStatus,
      curr.listings_count,
    ]
  );

  const commissionChanged =
    nextCommissionModel !== currModel ||
    nextCommissionPct !== currPct ||
    nextCommissionFixed !== currFixed ||
    nextCommissionCurrency !== currCommCurrency;

  await recordAdminAudit(pool, {
    actorLabel,
    entityType: 'ALLY',
    entityId: allyId,
    action:
      nextStatus !== curr.status
        ? 'SET_ALLY_STATUS'
        : commissionChanged
          ? 'UPDATE_ALLY_COMMISSION'
          : 'UPDATE_ALLY',
    payload: {
      previousStatus: curr.status,
      nextStatus,
      displayName: nextDisplayName,
      commissionModel: nextCommissionModel,
      commissionPct: nextCommissionPct,
      commissionFixedAmount: nextCommissionFixed,
      commissionCurrency: nextCommissionCurrency,
    },
  });

  const owners = await hydrateOwnerMap([nextOwnerId]);
  return mapAdminAlly(updated.rows[0], owners);
}

interface RawAdminListingRow {
  listing_id: string;
  ally_id: string;
  slug: string;
  listing_kind: ConnectListingKind;
  nature: string;
  category: string;
  title: string;
  summary: string;
  description: string;
  requirements_json: unknown;
  conditions_json: unknown;
  amenities_json: unknown;
  specs_json?: unknown;
  coverage_mode: ConnectCoverageMode;
  city: string;
  zone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  currency: ConnectCurrency;
  price_amount: string | number;
  price_unit: ConnectPriceUnit;
  capacity: number | null;
  commission_model?: ConnectCommissionModel | null;
  commission_pct?: string | number | null;
  commission_fixed_amount?: string | number | null;
  status: ConnectListingStatus;
  is_popular: boolean;
  score_current: string | number;
  avg_rating: string | number;
  verified_reviews_count: number;
  published_at: Date | string | null;
  updated_at: Date | string;
  ally_slug: string;
  ally_display_name: string;
  ally_logo_url: string | null;
  ally_verified_badge: boolean;
  ally_commission_model?: ConnectCommissionModel | null;
  ally_commission_pct?: string | number | null;
  ally_commission_fixed_amount?: string | number | null;
  ally_commission_currency?: ConnectCurrency | null;
  contact_events_count: number;
}

async function fetchMediaMapByListingIds(
  pool: Pool | PoolClient,
  listingIds: string[]
): Promise<Map<string, ConnectMediaDto[]>> {
  const map = new Map<string, ConnectMediaDto[]>();
  if (listingIds.length === 0) return map;

  const mediaRes = await pool.query<{
    media_id: string;
    listing_id: string;
    public_url: string;
    alt_text: string;
    sort_order: number;
    is_cover: boolean;
  }>(
    `SELECT media_id, listing_id, public_url, alt_text, sort_order, is_cover
       FROM sc_listing_media
      WHERE listing_id = ANY($1::uuid[])
      ORDER BY is_cover DESC, sort_order ASC, created_at ASC`,
    [listingIds]
  );

  for (const m of mediaRes.rows) {
    const arr = map.get(m.listing_id) ?? [];
    arr.push({
      mediaId: m.media_id,
      publicUrl: m.public_url,
      altText: m.alt_text,
      sortOrder: Number(m.sort_order ?? 0),
      isCover: Boolean(m.is_cover),
    });
    map.set(m.listing_id, arr);
  }
  return map;
}

function mapAdminListing(
  r: RawAdminListingRow,
  mediaList: ConnectMediaDto[]
): ConnectAdminListingDto {
  const natureLabel = getNatureLabel(r.nature);
  const requirements = parseJsonStringList(r.requirements_json);
  const conditions = parseJsonStringList(r.conditions_json);
  const amenities = parseJsonStringList(r.amenities_json);
  const cap =
    r.capacity !== null && r.capacity !== undefined ? Number(r.capacity) : null;
  const { serviceSpecs, spaceSpecs } = normalizeListingSpecs({
    listingKind: r.listing_kind,
    rawSpecs: r.specs_json,
    coverageMode: r.coverage_mode,
    city: r.city,
    zone: r.zone,
    natureLabel,
    capacity: cap,
    requirements,
    conditions,
    amenities,
  });

  const allyCommissionModel = sanitizeCommissionModel(
    r.ally_commission_model,
    'PERCENTAGE_PER_CLIENT'
  );
  const allyCommissionPct = Number(r.ally_commission_pct ?? 10);
  const allyCommissionFixed = Number(r.ally_commission_fixed_amount ?? 0);
  const allyCommissionCurrency: ConnectCurrency =
    r.ally_commission_currency === 'USD' ? 'USD' : 'PYG';

  const listingCommModel =
    r.commission_model && VALID_COMMISSION_MODELS.has(r.commission_model)
      ? r.commission_model
      : null;
  const listingCommPct =
    r.commission_pct !== null && r.commission_pct !== undefined
      ? Number(r.commission_pct)
      : null;
  const listingCommFixed =
    r.commission_fixed_amount !== null && r.commission_fixed_amount !== undefined
      ? Number(r.commission_fixed_amount)
      : null;

  const effectiveCommission = resolveEffectiveCommission(
    {
      commissionModel: allyCommissionModel,
      commissionPct: allyCommissionPct,
      commissionFixedAmount: allyCommissionFixed,
      commissionCurrency: allyCommissionCurrency,
    },
    {
      commissionModel: listingCommModel,
      commissionPct: listingCommPct,
      commissionFixedAmount: listingCommFixed,
      currency: r.currency,
    }
  );

  return {
    listingId: r.listing_id,
    slug: r.slug,
    listingKind: r.listing_kind,
    nature: r.nature,
    natureLabel,
    category: r.category,
    title: r.title,
    summary: r.summary,
    description: r.description,
    requirements,
    conditions,
    amenities,
    serviceSpecs,
    spaceSpecs,
    coverageMode: r.coverage_mode,
    city: r.city,
    zone: r.zone,
    address: r.address,
    lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : null,
    lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : null,
    currency: r.currency,
    priceAmount: Number(r.price_amount ?? 0),
    priceUnit: r.price_unit,
    capacity: cap,
    commissionModel: listingCommModel,
    commissionPct: listingCommPct,
    commissionFixedAmount: listingCommFixed,
    effectiveCommission,
    status: r.status,
    isPopular: Boolean(r.is_popular),
    scoreCurrent: Number(r.score_current ?? 0),
    avgRating: Number(r.avg_rating ?? 0),
    verifiedReviewsCount: Number(r.verified_reviews_count ?? 0),
    coverImageUrl: mediaList[0]?.publicUrl ?? null,
    media: mediaList,
    contactEventsCount: Number(r.contact_events_count ?? 0),
    publishedAt: r.published_at ? toIsoString(r.published_at) : null,
    updatedAt: toIsoString(r.updated_at),
    ally: {
      allyId: r.ally_id,
      slug: r.ally_slug,
      displayName: r.ally_display_name,
      logoUrl: r.ally_logo_url ?? null,
      verifiedBadge: Boolean(r.ally_verified_badge),
    },
  };
}

async function getAdminListingById(
  pool: Pool | PoolClient,
  listingId: string
): Promise<ConnectAdminListingDto> {
  const res = await pool.query<RawAdminListingRow>(
    `SELECT l.*,
            a.slug AS ally_slug,
            a.display_name AS ally_display_name,
            a.logo_url AS ally_logo_url,
            a.verified_badge AS ally_verified_badge,
            a.commission_model AS ally_commission_model,
            a.commission_pct AS ally_commission_pct,
            a.commission_fixed_amount AS ally_commission_fixed_amount,
            a.commission_currency AS ally_commission_currency,
            (SELECT COUNT(*)::int FROM sc_contact_events ce WHERE ce.listing_id = l.listing_id) AS contact_events_count
       FROM sc_listings l
       JOIN sc_allies a ON a.ally_id = l.ally_id
      WHERE l.listing_id = $1
      LIMIT 1`,
    [listingId]
  );
  if (res.rows.length === 0) {
    throw new ConnectPgError(404, 'LISTING_NOT_FOUND', 'No encontramos esa oferta.');
  }
  const mediaMap = await fetchMediaMapByListingIds(pool, [listingId]);
  return mapAdminListing(res.rows[0], mediaMap.get(listingId) ?? []);
}

export async function listAdminConnectListingsPaged(params?: {
  status?: string;
  kind?: string;
  nature?: string;
  category?: string;
  allyId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: ConnectAdminListingDto[]; pagination: ConnectAdminPaginationDto }> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const limit = Math.min(Math.max(1, Math.trunc(params?.limit ?? 15)), 50);
  const offset = Math.max(0, Math.trunc(params?.offset ?? 0));

  const clauses: string[] = [];
  const values: unknown[] = [];

  const statusUpper = params?.status?.trim().toUpperCase();
  if (statusUpper && VALID_LISTING_STATUSES.has(statusUpper as ConnectListingStatus)) {
    values.push(statusUpper);
    clauses.push(`l.status = $${values.length}`);
  }
  const kindUpper = params?.kind?.trim().toUpperCase();
  if (kindUpper === 'SERVICE' || kindUpper === 'SPACE') {
    values.push(kindUpper);
    clauses.push(`l.listing_kind = $${values.length}`);
  }
  const natureUpper = params?.nature?.trim().toUpperCase();
  if (natureUpper) {
    values.push(natureUpper);
    clauses.push(`l.nature = $${values.length}`);
  }
  if (params?.category?.trim()) {
    values.push(`%${params.category.trim()}%`);
    clauses.push(`l.category ILIKE $${values.length}`);
  }
  if (isValidUuid(params?.allyId)) {
    values.push(params!.allyId!.trim());
    clauses.push(`l.ally_id = $${values.length}`);
  }
  if (params?.search?.trim()) {
    values.push(`%${params.search.trim()}%`);
    const p = `$${values.length}`;
    clauses.push(
      `(l.title ILIKE ${p} OR l.slug ILIKE ${p} OR l.category ILIKE ${p} OR l.city ILIKE ${p} OR a.display_name ILIKE ${p})`
    );
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limitParamIdx = values.length + 1;
  const offsetParamIdx = values.length + 2;

  const [countRes, res] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        ${whereSql}`,
      values
    ),
    pool.query<RawAdminListingRow>(
      `SELECT l.*,
              a.slug AS ally_slug,
              a.display_name AS ally_display_name,
              a.logo_url AS ally_logo_url,
              a.verified_badge AS ally_verified_badge,
              a.commission_model AS ally_commission_model,
              a.commission_pct AS ally_commission_pct,
              a.commission_fixed_amount AS ally_commission_fixed_amount,
              a.commission_currency AS ally_commission_currency,
              (SELECT COUNT(*)::int FROM sc_contact_events ce WHERE ce.listing_id = l.listing_id) AS contact_events_count
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        ${whereSql}
        ORDER BY l.updated_at DESC, l.created_at DESC
        LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
      [...values, limit, offset]
    ),
  ]);

  const totalCount = Number(countRes.rows[0]?.total ?? 0);
  const mediaMap = await fetchMediaMapByListingIds(
    pool,
    res.rows.map((r) => r.listing_id)
  );
  return {
    items: res.rows.map((r) =>
      mapAdminListing(r, mediaMap.get(r.listing_id) ?? [])
    ),
    pagination: buildConnectPaginationDto(totalCount, limit, offset),
  };
}

export async function listAdminConnectListings(params?: {
  status?: string;
  kind?: string;
  allyId?: string;
  search?: string;
}): Promise<ConnectAdminListingDto[]> {
  const { items } = await listAdminConnectListingsPaged({
    ...params,
    limit: 50,
    offset: 0,
  });
  return items;
}

export interface UpsertConnectListingInput {
  allyId?: string;
  listingKind?: ConnectListingKind;
  nature?: string;
  category?: string;
  title?: string;
  slug?: string;
  summary?: string;
  description?: string;
  requirements?: string[];
  conditions?: string[];
  amenities?: string[];
  specs?: Record<string, unknown>;
  coverageMode?: ConnectCoverageMode;
  city?: string;
  zone?: string;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  currency?: ConnectCurrency;
  priceAmount?: number;
  priceUnit?: ConnectPriceUnit;
  capacity?: number | null;
  commissionModel?: ConnectCommissionModel | null;
  commissionPct?: number | null;
  commissionFixedAmount?: number | null;
  status?: ConnectListingStatus;
  isPopular?: boolean;
}

function validateCoordinates(
  latInput: unknown,
  lngInput: unknown,
  coverageMode: ConnectCoverageMode
): { lat: number | null; lng: number | null } {
  const hasLat = latInput !== null && latInput !== undefined && latInput !== '';
  const hasLng = lngInput !== null && lngInput !== undefined && lngInput !== '';
  if (!hasLat && !hasLng) {
    return { lat: null, lng: null };
  }
  if (coverageMode === 'REMOTE' && (!hasLat || !hasLng)) {
    return { lat: null, lng: null };
  }
  if (!hasLat || !hasLng) {
    throw new ConnectPgError(
      422,
      'INVALID_COORDINATES',
      'Ingresá tanto latitud como longitud para posicionar el pin en el mapa.'
    );
  }
  const lat = Number(latInput);
  const lng = Number(lngInput);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    throw new ConnectPgError(
      422,
      'INVALID_COORDINATES',
      'Coordenadas fuera de rango válido (lat [-90, 90], lng [-180, 180]).'
    );
  }
  return { lat, lng };
}

function validateListingSlug(rawSlug: string): string {
  const clean = slugifyConnectValue(rawSlug).slice(0, 120);
  if (!clean || RESERVED_CONNECT_SLUGS.has(clean)) {
    throw new ConnectPgError(
      422,
      'RESERVED_SLUG',
      `El identificador "${clean || rawSlug}" está reservado o es inválido. Elegí otro slug.`
    );
  }
  return clean;
}

export async function createConnectListing(
  input: UpsertConnectListingInput,
  actorLabel: string
): Promise<ConnectAdminListingDto> {
  await ensureConnectPgSchema();
  const allyId = input.allyId?.trim() ?? '';
  if (!isValidUuid(allyId)) {
    throw new ConnectPgError(
      422,
      'INVALID_ALLY_ID',
      'Seleccioná un aliado válido para publicar la oferta.'
    );
  }

  const kind = String(input.listingKind ?? '').trim().toUpperCase() as ConnectListingKind;
  if (kind !== 'SERVICE' && kind !== 'SPACE') {
    throw new ConnectPgError(
      422,
      'INVALID_LISTING_KIND',
      'Indicá si la oferta es SERVICE o SPACE.'
    );
  }

  const nature = String(input.nature ?? '').trim().toUpperCase();
  if (!isValidNatureForKind(kind, nature)) {
    throw new ConnectPgError(
      422,
      'INVALID_LISTING_NATURE',
      `La naturaleza "${nature}" no corresponde al tipo ${kind}.`
    );
  }

  const title = String(input.title ?? '').trim();
  if (title.length < 3) {
    throw new ConnectPgError(
      422,
      'INVALID_LISTING_TITLE',
      'El título de la oferta debe tener al menos 3 caracteres.'
    );
  }

  const category = String(input.category ?? '').trim() || getNatureLabel(nature);
  const coverageMode = (String(input.coverageMode ?? 'IN_PERSON')
    .trim()
    .toUpperCase()) as ConnectCoverageMode;
  if (!VALID_COVERAGE_MODES.has(coverageMode)) {
    throw new ConnectPgError(422, 'INVALID_COVERAGE_MODE', 'Modalidad inválida.');
  }

  const currency = (String(input.currency ?? 'PYG')
    .trim()
    .toUpperCase()) as ConnectCurrency;
  if (!VALID_CURRENCIES.has(currency)) {
    throw new ConnectPgError(422, 'INVALID_CURRENCY', 'Moneda inválida (PYG o USD).');
  }

  const priceUnit = (String(input.priceUnit ?? 'PROYECTO')
    .trim()
    .toUpperCase()) as ConnectPriceUnit;
  if (!VALID_PRICE_UNITS.has(priceUnit)) {
    throw new ConnectPgError(422, 'INVALID_PRICE_UNIT', 'Unidad de tarifa inválida.');
  }

  const priceAmount = Math.max(0, Math.trunc(Number(input.priceAmount ?? 0) || 0));
  const capacity =
    input.capacity !== null && input.capacity !== undefined && Number(input.capacity) > 0
      ? Math.trunc(Number(input.capacity))
      : null;

  const status = (String(input.status ?? 'DRAFT')
    .trim()
    .toUpperCase()) as ConnectListingStatus;
  if (!VALID_LISTING_STATUSES.has(status)) {
    throw new ConnectPgError(422, 'INVALID_LISTING_STATUS', 'Estado inválido.');
  }

  const { lat, lng } = validateCoordinates(input.lat, input.lng, coverageMode);
  const listingId = generateUuidV7();
  const requestedSlug = input.slug?.trim();
  const slug = validateListingSlug(
    requestedSlug ? requestedSlug : `${title}-${listingId.slice(-4)}`
  );

  const pool = getConnectPgPool();
  const allyCheck = await pool.query<{ ally_id: string }>(
    `SELECT ally_id FROM sc_allies WHERE ally_id = $1 LIMIT 1`,
    [allyId]
  );
  if (allyCheck.rows.length === 0) {
    throw new ConnectPgError(404, 'ALLY_NOT_FOUND', 'El aliado seleccionado no existe.');
  }

  const requirementsList = sanitizeStringList(input.requirements);
  const conditionsList = sanitizeStringList(input.conditions);
  const amenitiesList = sanitizeStringList(input.amenities);
  const cityVal = String(input.city ?? 'Asunción').trim().slice(0, 80) || 'Asunción';
  const zoneVal = String(input.zone ?? '').trim().slice(0, 80);
  const normalizedSpecs = normalizeListingSpecs({
    listingKind: kind,
    rawSpecs: input.specs,
    coverageMode,
    city: cityVal,
    zone: zoneVal,
    natureLabel: getNatureLabel(nature),
    capacity,
    requirements: requirementsList,
    conditions: conditionsList,
    amenities: amenitiesList,
  });
  const storedSpecs =
    kind === 'SERVICE' ? normalizedSpecs.serviceSpecs : normalizedSpecs.spaceSpecs;

  const listCommissionModel =
    input.commissionModel !== undefined && input.commissionModel !== null
      ? sanitizeCommissionModel(input.commissionModel)
      : null;
  const listCommissionPct =
    input.commissionPct !== undefined && input.commissionPct !== null
      ? sanitizeCommissionPct(input.commissionPct, 10)
      : null;
  const listCommissionFixed =
    input.commissionFixedAmount !== undefined &&
    input.commissionFixedAmount !== null
      ? sanitizeCommissionFixed(input.commissionFixedAmount, 0)
      : null;

  await pool.query(
    `INSERT INTO sc_listings (
       listing_id, ally_id, slug, listing_kind, nature, category,
       title, summary, description, requirements_json, conditions_json, amenities_json,
       specs_json, coverage_mode, city, zone, address, lat, lng,
       currency, price_amount, price_unit, capacity,
       commission_model, commission_pct, commission_fixed_amount,
       status, is_popular, published_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb,
       $13::jsonb, $14, $15, $16, $17, $18, $19,
       $20, $21, $22, $23,
       $24, $25, $26,
       $27, $28, $29
     )`,
    [
      listingId,
      allyId,
      slug,
      kind,
      nature,
      category.slice(0, 64),
      title.slice(0, 160),
      String(input.summary ?? '').trim().slice(0, 280),
      String(input.description ?? '').trim(),
      JSON.stringify(requirementsList),
      JSON.stringify(conditionsList),
      JSON.stringify(amenitiesList),
      JSON.stringify(storedSpecs ?? {}),
      coverageMode,
      cityVal,
      zoneVal,
      String(input.address ?? '').trim().slice(0, 240),
      lat,
      lng,
      currency,
      priceAmount,
      priceUnit,
      capacity,
      listCommissionModel,
      listCommissionPct,
      listCommissionFixed,
      status,
      Boolean(input.isPopular),
      status === 'PUBLISHED' ? new Date() : null,
    ]
  );

  await recordAdminAudit(pool, {
    actorLabel,
    entityType: 'LISTING',
    entityId: listingId,
    action: 'CREATE_LISTING',
    payload: { slug, title, kind, nature, status },
  });

  return getAdminListingById(pool, listingId);
}

export async function updateConnectListing(
  listingId: string,
  input: UpsertConnectListingInput,
  actorLabel: string
): Promise<ConnectAdminListingDto> {
  if (!isValidUuid(listingId)) {
    throw new ConnectPgError(400, 'INVALID_LISTING_ID', 'ID de oferta inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const existing = await getAdminListingById(pool, listingId);

  const nextAllyId =
    input.allyId && isValidUuid(input.allyId)
      ? input.allyId.trim()
      : existing.ally.allyId;

  const nextKind =
    input.listingKind !== undefined
      ? (String(input.listingKind).trim().toUpperCase() as ConnectListingKind)
      : existing.listingKind;
  if (nextKind !== 'SERVICE' && nextKind !== 'SPACE') {
    throw new ConnectPgError(422, 'INVALID_LISTING_KIND', 'Tipo de oferta inválido.');
  }

  const nextNature =
    input.nature !== undefined
      ? String(input.nature).trim().toUpperCase()
      : existing.nature;
  if (!isValidNatureForKind(nextKind, nextNature)) {
    throw new ConnectPgError(
      422,
      'INVALID_LISTING_NATURE',
      `La naturaleza "${nextNature}" no corresponde al tipo ${nextKind}.`
    );
  }

  const nextTitle =
    input.title !== undefined ? String(input.title).trim() : existing.title;
  if (nextTitle.length < 3) {
    throw new ConnectPgError(
      422,
      'INVALID_LISTING_TITLE',
      'El título debe tener al menos 3 caracteres.'
    );
  }

  const nextSlug =
    input.slug !== undefined && input.slug.trim() !== existing.slug
      ? validateListingSlug(input.slug)
      : existing.slug;

  const nextCoverage =
    input.coverageMode !== undefined
      ? (String(input.coverageMode).trim().toUpperCase() as ConnectCoverageMode)
      : existing.coverageMode;
  if (!VALID_COVERAGE_MODES.has(nextCoverage)) {
    throw new ConnectPgError(422, 'INVALID_COVERAGE_MODE', 'Modalidad inválida.');
  }

  const nextCurrency =
    input.currency !== undefined
      ? (String(input.currency).trim().toUpperCase() as ConnectCurrency)
      : existing.currency;
  if (!VALID_CURRENCIES.has(nextCurrency)) {
    throw new ConnectPgError(422, 'INVALID_CURRENCY', 'Moneda inválida.');
  }

  const nextPriceUnit =
    input.priceUnit !== undefined
      ? (String(input.priceUnit).trim().toUpperCase() as ConnectPriceUnit)
      : existing.priceUnit;
  if (!VALID_PRICE_UNITS.has(nextPriceUnit)) {
    throw new ConnectPgError(422, 'INVALID_PRICE_UNIT', 'Unidad de tarifa inválida.');
  }

  const nextPriceAmount =
    input.priceAmount !== undefined
      ? Math.max(0, Math.trunc(Number(input.priceAmount) || 0))
      : existing.priceAmount;

  const nextCapacity =
    input.capacity !== undefined
      ? input.capacity !== null && Number(input.capacity) > 0
        ? Math.trunc(Number(input.capacity))
        : null
      : existing.capacity;

  const nextStatus =
    input.status !== undefined
      ? (String(input.status).trim().toUpperCase() as ConnectListingStatus)
      : existing.status;
  if (!VALID_LISTING_STATUSES.has(nextStatus)) {
    throw new ConnectPgError(422, 'INVALID_LISTING_STATUS', 'Estado inválido.');
  }

  const coords =
    input.lat !== undefined || input.lng !== undefined
      ? validateCoordinates(input.lat, input.lng, nextCoverage)
      : { lat: existing.lat, lng: existing.lng };

  const nextRequirements =
    input.requirements !== undefined
      ? sanitizeStringList(input.requirements)
      : existing.requirements;
  const nextConditions =
    input.conditions !== undefined
      ? sanitizeStringList(input.conditions)
      : existing.conditions;
  const nextAmenities =
    input.amenities !== undefined
      ? sanitizeStringList(input.amenities)
      : existing.amenities;
  const nextCity = (
    input.city !== undefined
      ? String(input.city).trim() || existing.city
      : existing.city
  ).slice(0, 80);
  const nextZone = (
    input.zone !== undefined ? String(input.zone).trim() : existing.zone
  ).slice(0, 80);
  const rawSpecsForMerge =
    input.specs !== undefined
      ? input.specs
      : nextKind === 'SERVICE'
        ? existing.serviceSpecs
        : existing.spaceSpecs;
  const nextNormalizedSpecs = normalizeListingSpecs({
    listingKind: nextKind,
    rawSpecs: rawSpecsForMerge,
    coverageMode: nextCoverage,
    city: nextCity,
    zone: nextZone,
    natureLabel: getNatureLabel(nextNature),
    capacity: nextCapacity,
    requirements: nextRequirements,
    conditions: nextConditions,
    amenities: nextAmenities,
  });
  const nextStoredSpecs =
    nextKind === 'SERVICE'
      ? nextNormalizedSpecs.serviceSpecs
      : nextNormalizedSpecs.spaceSpecs;

  const nextCommissionModel =
    input.commissionModel === undefined
      ? existing.commissionModel
      : input.commissionModel === null
        ? null
        : sanitizeCommissionModel(input.commissionModel);
  const nextCommissionPct =
    input.commissionPct === undefined
      ? existing.commissionPct
      : input.commissionPct === null
        ? null
        : sanitizeCommissionPct(input.commissionPct, 10);
  const nextCommissionFixed =
    input.commissionFixedAmount === undefined
      ? existing.commissionFixedAmount
      : input.commissionFixedAmount === null
        ? null
        : sanitizeCommissionFixed(input.commissionFixedAmount, 0);

  await pool.query(
    `UPDATE sc_listings
        SET ally_id = $2,
            slug = $3,
            listing_kind = $4,
            nature = $5,
            category = $6,
            title = $7,
            summary = $8,
            description = $9,
            requirements_json = $10::jsonb,
            conditions_json = $11::jsonb,
            amenities_json = $12::jsonb,
            specs_json = $13::jsonb,
            coverage_mode = $14,
            city = $15,
            zone = $16,
            address = $17,
            lat = $18,
            lng = $19,
            currency = $20,
            price_amount = $21,
            price_unit = $22,
            capacity = $23,
            commission_model = $24,
            commission_pct = $25,
            commission_fixed_amount = $26,
            status = $27,
            is_popular = $28,
            published_at = CASE
              WHEN $27::varchar = 'PUBLISHED' THEN COALESCE(published_at, NOW())
              ELSE published_at
            END,
            updated_at = NOW()
      WHERE listing_id = $1`,
    [
      listingId,
      nextAllyId,
      nextSlug,
      nextKind,
      nextNature,
      (input.category !== undefined
        ? String(input.category).trim()
        : existing.category
      ).slice(0, 64),
      nextTitle.slice(0, 160),
      (input.summary !== undefined
        ? String(input.summary).trim()
        : existing.summary
      ).slice(0, 280),
      input.description !== undefined
        ? String(input.description).trim()
        : existing.description,
      JSON.stringify(nextRequirements),
      JSON.stringify(nextConditions),
      JSON.stringify(nextAmenities),
      JSON.stringify(nextStoredSpecs ?? {}),
      nextCoverage,
      nextCity,
      nextZone,
      (input.address !== undefined
        ? String(input.address).trim()
        : existing.address
      ).slice(0, 240),
      coords.lat,
      coords.lng,
      nextCurrency,
      nextPriceAmount,
      nextPriceUnit,
      nextCapacity,
      nextCommissionModel,
      nextCommissionPct,
      nextCommissionFixed,
      nextStatus,
      input.isPopular !== undefined
        ? Boolean(input.isPopular)
        : existing.isPopular,
    ]
  );

  const listingCommissionChanged =
    nextCommissionModel !== existing.commissionModel ||
    nextCommissionPct !== existing.commissionPct ||
    nextCommissionFixed !== existing.commissionFixedAmount;

  await recordAdminAudit(pool, {
    actorLabel,
    entityType: 'LISTING',
    entityId: listingId,
    action:
      nextStatus !== existing.status
        ? 'SET_LISTING_STATUS'
        : listingCommissionChanged
          ? 'UPDATE_LISTING_COMMISSION'
          : 'UPDATE_LISTING',
    payload: {
      previousStatus: existing.status,
      nextStatus,
      slug: nextSlug,
      title: nextTitle,
      commissionModel: nextCommissionModel,
      commissionPct: nextCommissionPct,
      commissionFixedAmount: nextCommissionFixed,
    },
  });

  return getAdminListingById(pool, listingId);
}

export async function deleteDraftConnectListing(
  listingId: string,
  actorLabel: string
): Promise<void> {
  if (!isValidUuid(listingId)) {
    throw new ConnectPgError(400, 'INVALID_LISTING_ID', 'ID de oferta inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const existing = await getAdminListingById(pool, listingId);

  if (existing.status !== 'DRAFT' || existing.contactEventsCount > 0) {
    throw new ConnectPgError(
      409,
      'LISTING_CANNOT_DELETE',
      'Solo se pueden eliminar borradores sin contactos; usá Archivar.'
    );
  }

  const mediaRes = await pool.query<{ storage_path: string }>(
    `SELECT storage_path FROM sc_listing_media WHERE listing_id = $1`,
    [listingId]
  );

  await pool.query(`DELETE FROM sc_listings WHERE listing_id = $1`, [listingId]);

  for (const row of mediaRes.rows) {
    await deleteConnectListingMediaBinary(row.storage_path);
  }

  await recordAdminAudit(pool, {
    actorLabel,
    entityType: 'LISTING',
    entityId: listingId,
    action: 'DELETE_LISTING',
    payload: { slug: existing.slug, title: existing.title },
  });
}

export async function addConnectListingMedia(
  params: {
    listingId: string;
    mediaId?: string;
    storagePath: string;
    publicUrl: string;
    altText?: string;
    isCover?: boolean;
  },
  actorLabel: string
): Promise<ConnectMediaDto> {
  if (!isValidUuid(params.listingId)) {
    throw new ConnectPgError(400, 'INVALID_LISTING_ID', 'ID de oferta inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const listingRes = await client.query<{ listing_id: string; title: string }>(
      `SELECT listing_id, title FROM sc_listings WHERE listing_id = $1 LIMIT 1`,
      [params.listingId]
    );
    if (listingRes.rows.length === 0) {
      throw new ConnectPgError(404, 'LISTING_NOT_FOUND', 'La oferta no existe.');
    }

    const statsRes = await client.query<{ cnt: number; max_sort: number | null }>(
      `SELECT COUNT(*)::int AS cnt, MAX(sort_order)::int AS max_sort
         FROM sc_listing_media
        WHERE listing_id = $1`,
      [params.listingId]
    );
    const existingCount = Number(statsRes.rows[0]?.cnt ?? 0);
    const nextSort =
      statsRes.rows[0]?.max_sort !== null && statsRes.rows[0]?.max_sort !== undefined
        ? Number(statsRes.rows[0].max_sort) + 1
        : 0;
    const isCover = Boolean(params.isCover) || existingCount === 0;

    if (isCover) {
      await client.query(
        `UPDATE sc_listing_media SET is_cover = FALSE WHERE listing_id = $1`,
        [params.listingId]
      );
    }

    const mediaId = isValidUuid(params.mediaId)
      ? params.mediaId
      : generateUuidV7();
    const cleanAlt =
      String(params.altText ?? '').trim().slice(0, 180) ||
      listingRes.rows[0].title;

    const inserted = await client.query<{
      media_id: string;
      public_url: string;
      alt_text: string;
      sort_order: number;
      is_cover: boolean;
    }>(
      `INSERT INTO sc_listing_media (
         media_id, listing_id, storage_path, public_url, alt_text, sort_order, is_cover
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING media_id, public_url, alt_text, sort_order, is_cover`,
      [
        mediaId,
        params.listingId,
        params.storagePath,
        params.publicUrl,
        cleanAlt,
        nextSort,
        isCover,
      ]
    );

    await recordAdminAudit(client, {
      actorLabel,
      entityType: 'MEDIA',
      entityId: mediaId,
      action: 'UPLOAD_MEDIA',
      payload: {
        listingId: params.listingId,
        storagePath: params.storagePath,
        isCover,
      },
    });

    await client.query('COMMIT');
    const row = inserted.rows[0];
    return {
      mediaId: row.media_id,
      publicUrl: row.public_url,
      altText: row.alt_text,
      sortOrder: Number(row.sort_order ?? 0),
      isCover: Boolean(row.is_cover),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function updateConnectListingMedia(
  params: {
    listingId: string;
    mediaId: string;
    isCover?: boolean;
    sortOrder?: number;
    altText?: string;
  },
  actorLabel: string
): Promise<ConnectMediaDto> {
  if (!isValidUuid(params.listingId) || !isValidUuid(params.mediaId)) {
    throw new ConnectPgError(400, 'INVALID_MEDIA_ID', 'Identificador inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const currRes = await client.query<{
      media_id: string;
      public_url: string;
      alt_text: string;
      sort_order: number;
      is_cover: boolean;
    }>(
      `SELECT media_id, public_url, alt_text, sort_order, is_cover
         FROM sc_listing_media
        WHERE media_id = $1 AND listing_id = $2
        LIMIT 1`,
      [params.mediaId, params.listingId]
    );
    if (currRes.rows.length === 0) {
      throw new ConnectPgError(404, 'MEDIA_NOT_FOUND', 'Imagen no encontrada.');
    }
    const curr = currRes.rows[0];

    if (params.isCover === true) {
      await client.query(
        `UPDATE sc_listing_media SET is_cover = FALSE WHERE listing_id = $1`,
        [params.listingId]
      );
    }

    const updated = await client.query<{
      media_id: string;
      public_url: string;
      alt_text: string;
      sort_order: number;
      is_cover: boolean;
    }>(
      `UPDATE sc_listing_media
          SET is_cover = $3,
              sort_order = $4,
              alt_text = $5
        WHERE media_id = $1 AND listing_id = $2
        RETURNING media_id, public_url, alt_text, sort_order, is_cover`,
      [
        params.mediaId,
        params.listingId,
        params.isCover !== undefined ? Boolean(params.isCover) : curr.is_cover,
        params.sortOrder !== undefined
          ? Math.max(0, Math.trunc(Number(params.sortOrder) || 0))
          : curr.sort_order,
        params.altText !== undefined
          ? String(params.altText).trim().slice(0, 180)
          : curr.alt_text,
      ]
    );

    await recordAdminAudit(client, {
      actorLabel,
      entityType: 'MEDIA',
      entityId: params.mediaId,
      action: 'UPDATE_MEDIA',
      payload: {
        listingId: params.listingId,
        isCover: updated.rows[0].is_cover,
        sortOrder: updated.rows[0].sort_order,
      },
    });

    await client.query('COMMIT');
    const r = updated.rows[0];
    return {
      mediaId: r.media_id,
      publicUrl: r.public_url,
      altText: r.alt_text,
      sortOrder: Number(r.sort_order ?? 0),
      isCover: Boolean(r.is_cover),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteConnectListingMedia(
  params: { listingId: string; mediaId: string },
  actorLabel: string
): Promise<void> {
  if (!isValidUuid(params.listingId) || !isValidUuid(params.mediaId)) {
    throw new ConnectPgError(400, 'INVALID_MEDIA_ID', 'Identificador inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const client = await pool.connect();
  let storagePathToDelete = '';

  try {
    await client.query('BEGIN');
    const delRes = await client.query<{
      storage_path: string;
      is_cover: boolean;
    }>(
      `DELETE FROM sc_listing_media
        WHERE media_id = $1 AND listing_id = $2
        RETURNING storage_path, is_cover`,
      [params.mediaId, params.listingId]
    );
    if (delRes.rows.length === 0) {
      throw new ConnectPgError(404, 'MEDIA_NOT_FOUND', 'Imagen no encontrada.');
    }
    storagePathToDelete = delRes.rows[0].storage_path;

    if (delRes.rows[0].is_cover) {
      await client.query(
        `UPDATE sc_listing_media
            SET is_cover = TRUE
          WHERE media_id = (
            SELECT media_id
              FROM sc_listing_media
             WHERE listing_id = $1
             ORDER BY sort_order ASC, created_at ASC
             LIMIT 1
          )`,
        [params.listingId]
      );
    }

    await recordAdminAudit(client, {
      actorLabel,
      entityType: 'MEDIA',
      entityId: params.mediaId,
      action: 'DELETE_MEDIA',
      payload: { listingId: params.listingId },
    });

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (storagePathToDelete) {
    await deleteConnectListingMediaBinary(storagePathToDelete);
  }
}

export async function listAdminConnectAuditLogPaged(params?: {
  entityType?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ items: ConnectAdminAuditEntryDto[]; pagination: ConnectAdminPaginationDto }> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const limit = Math.min(Math.max(1, Math.trunc(params?.limit ?? 20)), 100);
  const offset = Math.max(0, Math.trunc(params?.offset ?? 0));

  const clauses: string[] = [];
  const values: unknown[] = [];

  if (params?.entityType?.trim()) {
    values.push(params.entityType.trim().toUpperCase());
    clauses.push(`entity_type = $${values.length}`);
  }
  if (params?.search?.trim()) {
    values.push(`%${params.search.trim()}%`);
    const p = `$${values.length}`;
    clauses.push(
      `(actor_label ILIKE ${p} OR action ILIKE ${p} OR entity_type ILIKE ${p} OR payload_json::text ILIKE ${p})`
    );
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limitParamIdx = values.length + 1;
  const offsetParamIdx = values.length + 2;

  const [countRes, res] = await Promise.all([
    pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM sc_admin_audit_log ${whereSql}`,
      values
    ),
    pool.query<{
      audit_id: string;
      actor_label: string;
      entity_type: string;
      entity_id: string | null;
      action: string;
      payload_json: Record<string, unknown> | null;
      created_at: Date | string;
    }>(
      `SELECT audit_id, actor_label, entity_type, entity_id, action, payload_json, created_at
         FROM sc_admin_audit_log
        ${whereSql}
        ORDER BY created_at DESC
        LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}`,
      [...values, limit, offset]
    ),
  ]);

  const totalCount = Number(countRes.rows[0]?.total ?? 0);
  return {
    items: res.rows.map((r) => ({
      auditId: r.audit_id,
      actorLabel: r.actor_label,
      entityType: r.entity_type,
      entityId: r.entity_id,
      action: r.action,
      payload: r.payload_json ?? {},
      createdAt: toIsoString(r.created_at),
    })),
    pagination: buildConnectPaginationDto(totalCount, limit, offset),
  };
}

export async function listAdminConnectAuditLog(
  limit = 50
): Promise<ConnectAdminAuditEntryDto[]> {
  const { items } = await listAdminConnectAuditLogPaged({ limit, offset: 0 });
  return items;
}
