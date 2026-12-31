import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import { DEFAULT_USD_TO_PYG_RATE } from '@/modules/connect/connect-commission-domain';
import {
  buildOptimizedMailtoUrl,
  buildOptimizedWhatsAppUrl,
  getNatureLabel,
  normalizeListingSpecs,
  type ConnectCatalogFacetsDto,
  type ConnectCatalogResponseDto,
  type ConnectCatalogSort,
  type ConnectContactChannel,
  type ConnectContactChannelResultDto,
  type ConnectCoverageMode,
  type ConnectCurrency,
  type ConnectListingDetailDto,
  type ConnectListingKind,
  type ConnectListingStatus,
  type ConnectListingSummaryDto,
  type ConnectMediaDto,
  type ConnectPriceUnit,
  type ConnectReviewPublicDto,
} from '@/modules/connect/connect-domain';
import {
  ConnectPgError,
  ensureConnectPgSchema,
  getConnectPgPool,
} from '@/modules/connect/connect-pg';

export interface ListPublicConnectParams {
  kind?: string | null;
  nature?: string | null;
  category?: string | null;
  coverageMode?: string | null;
  popularOnly?: boolean;
  minPrice?: number | null;
  maxPrice?: number | null;
  currency?: string | null;
  city?: string | null;
  search?: string | null;
  sort?: string | null;
  limit?: number;
  offset?: number;
}

interface RawListingRow {
  listing_id: string;
  slug: string;
  listing_kind: ConnectListingKind;
  nature: string;
  category: string;
  title: string;
  summary: string;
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
  status: ConnectListingStatus;
  is_popular: boolean;
  score_current: string | number;
  avg_rating: string | number;
  verified_reviews_count: number;
  cover_image_url: string | null;
  ally_id: string;
  owner_account_id?: string | null;
  ally_slug: string;
  ally_display_name: string;
  ally_logo_url: string | null;
  ally_verified_badge: boolean;
  total_count?: number;
}

async function getConfiguredUsdToPygRate(pool: Pool): Promise<number> {
  try {
    const res = await pool.query<{ usd_to_pyg_rate: number | string }>(
      `SELECT usd_to_pyg_rate FROM sc_scoring_config WHERE id = 1 LIMIT 1`
    );
    const parsed = Number(res.rows[0]?.usd_to_pyg_rate);
    if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 50000) {
      return Math.round(parsed);
    }
  } catch {
    // Fallback a DEFAULT_USD_TO_PYG_RATE si la tabla/columna aún no existe
  }
  return DEFAULT_USD_TO_PYG_RATE;
}

async function resolveAllySittoAvatarsMap(
  ownerAccountIds: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(
    new Set(
      ownerAccountIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean)
    )
  );
  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;
  try {
    const res = await getIamPgPool().query<{
      sitto_account_id: string;
      avatar_url: string | null;
    }>(
      `SELECT a.sitto_account_id,
              COALESCE(NULLIF(TRIM(p.avatar_url), ''), NULLIF(TRIM(a.avatar_url), '')) AS avatar_url
         FROM iam_accounts a
         LEFT JOIN iam_account_profiles p ON p.sitto_account_id = a.sitto_account_id
        WHERE a.sitto_account_id = ANY($1::uuid[])`,
      [uniqueIds]
    );
    for (const r of res.rows) {
      if (r.avatar_url && r.avatar_url.trim()) {
        map.set(r.sitto_account_id, r.avatar_url.trim());
      }
    }
  } catch {
    // Fallback limpio si IAM pool no está disponible en pruebas o entorno local
  }
  return map;
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, 30);
}

function mapSummaryRow(r: RawListingRow): ConnectListingSummaryDto {
  return {
    listingId: r.listing_id,
    slug: r.slug,
    listingKind: r.listing_kind,
    nature: r.nature,
    natureLabel: getNatureLabel(r.nature),
    category: r.category,
    title: r.title,
    summary: r.summary,
    coverageMode: r.coverage_mode,
    city: r.city,
    zone: r.zone,
    address: r.address,
    lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : null,
    lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : null,
    currency: r.currency,
    priceAmount: Number(r.price_amount ?? 0),
    priceUnit: r.price_unit,
    capacity: r.capacity !== null && r.capacity !== undefined ? Number(r.capacity) : null,
    status: r.status,
    isPopular: Boolean(r.is_popular),
    scoreCurrent: Number(r.score_current ?? 0),
    avgRating: Number(r.avg_rating ?? 0),
    verifiedReviewsCount: Number(r.verified_reviews_count ?? 0),
    coverImageUrl: r.cover_image_url ?? null,
    ally: {
      allyId: r.ally_id,
      slug: r.ally_slug,
      displayName: r.ally_display_name,
      logoUrl: r.ally_logo_url ?? null,
      verifiedBadge: Boolean(r.ally_verified_badge),
    },
  };
}

export async function listPublicConnectListings(
  params: ListPublicConnectParams = {}
): Promise<ConnectCatalogResponseDto> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const usdToPygRate = await getConfiguredUsdToPygRate(pool);

  const baseClauses: string[] = [
    `l.status IN ('PUBLISHED', 'LOW_VISIBILITY')`,
    `a.status = 'ACTIVE'`,
  ];
  const baseValues: unknown[] = [];

  if (params.search && params.search.trim()) {
    baseValues.push(`%${params.search.trim()}%`);
    const p = `$${baseValues.length}`;
    baseClauses.push(
      `(l.title ILIKE ${p} OR l.summary ILIKE ${p} OR l.category ILIKE ${p} OR l.city ILIKE ${p} OR l.zone ILIKE ${p} OR a.display_name ILIKE ${p})`
    );
  }

  if (params.city && params.city.trim()) {
    baseValues.push(params.city.trim());
    baseClauses.push(`LOWER(l.city) = LOWER($${baseValues.length})`);
  }

  const currencyNorm = params.currency?.trim().toUpperCase();
  if (currencyNorm === 'PYG' || currencyNorm === 'USD') {
    baseValues.push(currencyNorm);
    baseClauses.push(`l.currency = $${baseValues.length}`);
  }

  const hasMinPrice =
    params.minPrice !== null &&
    params.minPrice !== undefined &&
    Number.isFinite(Number(params.minPrice)) &&
    Number(params.minPrice) >= 0;
  const hasMaxPrice =
    params.maxPrice !== null &&
    params.maxPrice !== undefined &&
    Number.isFinite(Number(params.maxPrice)) &&
    Number(params.maxPrice) > 0;

  let priceExprSql = 'l.price_amount';
  if ((hasMinPrice || hasMaxPrice) && currencyNorm !== 'USD') {
    baseValues.push(usdToPygRate);
    const rateIdx = baseValues.length;
    priceExprSql = `(CASE WHEN UPPER(l.currency) = 'USD' THEN ROUND(l.price_amount::numeric * $${rateIdx})::bigint ELSE l.price_amount END)`;
  }

  if (hasMinPrice) {
    baseValues.push(Math.trunc(Number(params.minPrice)));
    baseClauses.push(`${priceExprSql} >= $${baseValues.length}`);
  }

  if (hasMaxPrice) {
    baseValues.push(Math.trunc(Number(params.maxPrice)));
    baseClauses.push(`${priceExprSql} <= $${baseValues.length}`);
  }

  if (params.popularOnly) {
    baseClauses.push(`l.is_popular = TRUE`);
  }

  const kindUpper = params.kind?.trim().toUpperCase();
  const kindVal =
    kindUpper === 'SERVICE' || kindUpper === 'SPACE' ? kindUpper : null;
  const natureVal = params.nature?.trim() ? params.nature.trim().toUpperCase() : null;
  const categoryVal = params.category?.trim() ? params.category.trim() : null;
  const coverageUpper = params.coverageMode?.trim().toUpperCase();
  const coverageVal =
    coverageUpper === 'IN_PERSON' ||
    coverageUpper === 'HYBRID' ||
    coverageUpper === 'REMOTE'
      ? coverageUpper
      : null;

  const buildScopedWhere = (omit?: 'kind' | 'nature' | 'category' | 'coverage') => {
    const clauses = [...baseClauses];
    const values = [...baseValues];
    if (omit !== 'kind' && kindVal) {
      values.push(kindVal);
      clauses.push(`l.listing_kind = $${values.length}`);
    }
    if (omit !== 'nature' && natureVal) {
      values.push(natureVal);
      clauses.push(`UPPER(l.nature) = $${values.length}`);
    }
    if (omit !== 'category' && categoryVal) {
      values.push(categoryVal);
      clauses.push(`LOWER(l.category) = LOWER($${values.length})`);
    }
    if (omit !== 'coverage' && coverageVal) {
      values.push(coverageVal);
      clauses.push(`l.coverage_mode = $${values.length}`);
    }
    return { whereSql: clauses.join(' AND '), values };
  };

  const fullFilter = buildScopedWhere();
  const kindFacetScope = buildScopedWhere('kind');
  const natureFacetScope = buildScopedWhere('nature');
  const categoryFacetScope = buildScopedWhere('category');
  const coverageFacetScope = buildScopedWhere('coverage');

  const sortUpper = params.sort?.trim().toUpperCase();
  const sortMode: ConnectCatalogSort =
    sortUpper === 'PRICE_ASC' ||
    sortUpper === 'PRICE_DESC' ||
    sortUpper === 'RECENT'
      ? sortUpper
      : 'POPULAR';

  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 48)), 100);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));

  const rowsValues = [...fullFilter.values, limit, offset];
  const limitIdx = fullFilter.values.length + 1;
  const offsetIdx = fullFilter.values.length + 2;

  let orderBySql = `CASE l.status WHEN 'PUBLISHED' THEN 0 ELSE 1 END, l.is_popular DESC, l.score_current DESC, l.avg_rating DESC, l.updated_at DESC`;
  if (sortMode === 'PRICE_ASC' || sortMode === 'PRICE_DESC') {
    rowsValues.push(usdToPygRate);
    const sortRateIdx = rowsValues.length;
    const normSortExpr =
      currencyNorm === 'USD'
        ? 'l.price_amount'
        : `(CASE WHEN UPPER(l.currency) = 'USD' THEN ROUND(l.price_amount::numeric * $${sortRateIdx})::bigint ELSE l.price_amount END)`;
    orderBySql =
      sortMode === 'PRICE_ASC'
        ? `CASE l.status WHEN 'PUBLISHED' THEN 0 ELSE 1 END, ${normSortExpr} ASC, l.updated_at DESC`
        : `CASE l.status WHEN 'PUBLISHED' THEN 0 ELSE 1 END, ${normSortExpr} DESC, l.updated_at DESC`;
  } else if (sortMode === 'RECENT') {
    orderBySql = `CASE l.status WHEN 'PUBLISHED' THEN 0 ELSE 1 END, COALESCE(l.published_at, l.created_at) DESC`;
  }

  const [
    rowsRes,
    kindRes,
    categoryRes,
    natureRes,
    coverageRes,
    summaryCountsRes,
  ] = await Promise.all([
    pool.query<RawListingRow>(
      `SELECT l.listing_id, l.slug, l.listing_kind, l.nature, l.category,
              l.title, l.summary, l.coverage_mode, l.city, l.zone, l.address,
              l.lat, l.lng, l.currency, l.price_amount, l.price_unit, l.capacity,
              l.status, l.is_popular, l.score_current, l.avg_rating,
              l.verified_reviews_count,
              (SELECT m.public_url
                 FROM sc_listing_media m
                WHERE m.listing_id = l.listing_id
                ORDER BY m.is_cover DESC, m.sort_order ASC
                LIMIT 1) AS cover_image_url,
              a.ally_id, a.owner_account_id, a.slug AS ally_slug, a.display_name AS ally_display_name,
              a.logo_url AS ally_logo_url, a.verified_badge AS ally_verified_badge,
              COUNT(*) OVER()::int AS total_count
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        WHERE ${fullFilter.whereSql}
        ORDER BY ${orderBySql}
        LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      rowsValues
    ),
    pool.query<{ listing_kind: ConnectListingKind; cnt: number }>(
      `SELECT l.listing_kind, COUNT(*)::int AS cnt
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        WHERE ${kindFacetScope.whereSql}
        GROUP BY 1`,
      kindFacetScope.values
    ),
    pool.query<{ category: string; cnt: number }>(
      `SELECT l.category, COUNT(*)::int AS cnt
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        WHERE ${categoryFacetScope.whereSql}
        GROUP BY 1
        ORDER BY cnt DESC, l.category ASC`,
      categoryFacetScope.values
    ),
    pool.query<{ nature: string; cnt: number }>(
      `SELECT l.nature, COUNT(*)::int AS cnt
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        WHERE ${natureFacetScope.whereSql}
        GROUP BY 1
        ORDER BY cnt DESC, l.nature ASC`,
      natureFacetScope.values
    ),
    pool.query<{ coverage_mode: ConnectCoverageMode; cnt: number }>(
      `SELECT l.coverage_mode, COUNT(*)::int AS cnt
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        WHERE ${coverageFacetScope.whereSql}
        GROUP BY 1`,
      coverageFacetScope.values
    ),
    pool.query<{ popular_cnt: number; geo_cnt: number; remote_cnt: number }>(
      `SELECT COUNT(*) FILTER (WHERE l.is_popular = TRUE)::int AS popular_cnt,
              COUNT(*) FILTER (WHERE l.lat IS NOT NULL AND l.lng IS NOT NULL)::int AS geo_cnt,
              COUNT(*) FILTER (WHERE l.coverage_mode = 'REMOTE' OR l.lat IS NULL OR l.lng IS NULL)::int AS remote_cnt
         FROM sc_listings l
         JOIN sc_allies a ON a.ally_id = l.ally_id
        WHERE ${fullFilter.whereSql}`,
      fullFilter.values
    ),
  ]);

  const byKind: Record<ConnectListingKind, number> = { SERVICE: 0, SPACE: 0 };
  for (const r of kindRes.rows) {
    if (r.listing_kind === 'SERVICE' || r.listing_kind === 'SPACE') {
      byKind[r.listing_kind] = Number(r.cnt ?? 0);
    }
  }

  const byCoverage: Record<ConnectCoverageMode, number> = {
    IN_PERSON: 0,
    HYBRID: 0,
    REMOTE: 0,
  };
  for (const r of coverageRes.rows) {
    if (r.coverage_mode in byCoverage) {
      byCoverage[r.coverage_mode] = Number(r.cnt ?? 0);
    }
  }

  const summaryCounts = summaryCountsRes.rows[0];
  const facets: ConnectCatalogFacetsDto = {
    byKind,
    byCategory: categoryRes.rows.map((r) => ({
      category: r.category,
      count: Number(r.cnt ?? 0),
    })),
    byNature: natureRes.rows.map((r) => ({
      nature: r.nature,
      label: getNatureLabel(r.nature),
      count: Number(r.cnt ?? 0),
    })),
    byCoverage,
    popularCount: Number(summaryCounts?.popular_cnt ?? 0),
    geoCount: Number(summaryCounts?.geo_cnt ?? 0),
    remoteCount: Number(summaryCounts?.remote_cnt ?? 0),
  };

  const allyAvatarsMap = await resolveAllySittoAvatarsMap(
    rowsRes.rows.map((r) => r.owner_account_id)
  );
  const items = rowsRes.rows.map((r) =>
    mapSummaryRow({
      ...r,
      ally_logo_url:
        (r.owner_account_id ? allyAvatarsMap.get(r.owner_account_id) : null) ??
        r.ally_logo_url ??
        null,
    })
  );
  const totalCount =
    rowsRes.rows.length > 0 ? Number(rowsRes.rows[0].total_count ?? items.length) : 0;

  return { items, totalCount, facets };
}

export async function getPublicConnectListingBySlug(
  slug: string
): Promise<ConnectListingDetailDto | null> {
  const cleanSlug = String(slug ?? '').trim();
  if (!cleanSlug) return null;

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const listingRes = await pool.query<
    RawListingRow & {
      description: string;
      requirements_json: unknown;
      conditions_json: unknown;
      amenities_json: unknown;
      specs_json: unknown;
      ally_legal_name: string;
      ally_bio: string;
      ally_city: string;
      ally_zone: string;
      ally_website_url: string | null;
      has_whatsapp: boolean;
      has_email: boolean;
    }
  >(
    `SELECT l.listing_id, l.slug, l.listing_kind, l.nature, l.category,
            l.title, l.summary, l.description, l.requirements_json,
            l.conditions_json, l.amenities_json, l.specs_json, l.coverage_mode, l.city, l.zone,
            l.address, l.lat, l.lng, l.currency, l.price_amount, l.price_unit,
            l.capacity, l.status, l.is_popular, l.score_current, l.avg_rating,
            l.verified_reviews_count,
            a.ally_id, a.owner_account_id, a.slug AS ally_slug, a.display_name AS ally_display_name,
            a.legal_name AS ally_legal_name, a.logo_url AS ally_logo_url,
            a.bio AS ally_bio, a.city AS ally_city, a.zone AS ally_zone,
            a.website_url AS ally_website_url, a.verified_badge AS ally_verified_badge,
            (LENGTH(TRIM(a.whatsapp_e164)) >= 6) AS has_whatsapp,
            (POSITION('@' IN a.contact_email) > 1) AS has_email
       FROM sc_listings l
       JOIN sc_allies a ON a.ally_id = l.ally_id
      WHERE l.slug = $1
        AND l.status IN ('PUBLISHED', 'LOW_VISIBILITY')
        AND a.status = 'ACTIVE'
      LIMIT 1`,
    [cleanSlug]
  );

  if (listingRes.rows.length === 0) return null;
  const row = listingRes.rows[0];

  const [allyAvatarsMap, mediaRes, reviewsRes] = await Promise.all([
    resolveAllySittoAvatarsMap([row.owner_account_id]),
    pool.query<{
      media_id: string;
      public_url: string;
      alt_text: string;
      sort_order: number;
      is_cover: boolean;
    }>(
      `SELECT media_id, public_url, alt_text, sort_order, is_cover
         FROM sc_listing_media
        WHERE listing_id = $1
        ORDER BY is_cover DESC, sort_order ASC, created_at ASC`,
      [row.listing_id]
    ),
    pool.query<{
      review_id: string;
      rating: number;
      comment: string;
      client_account_id: string;
      created_at: Date | string;
    }>(
      `SELECT review_id, rating, comment, client_account_id, created_at
         FROM sc_reviews
        WHERE listing_id = $1
          AND is_public = TRUE
        ORDER BY created_at DESC
        LIMIT 5`,
      [row.listing_id]
    ),
  ]);

  const media: ConnectMediaDto[] = mediaRes.rows.map((m) => ({
    mediaId: m.media_id,
    publicUrl: m.public_url,
    altText: m.alt_text || row.title,
    sortOrder: Number(m.sort_order ?? 0),
    isCover: Boolean(m.is_cover),
  }));

  const reviewerIds = Array.from(
    new Set(reviewsRes.rows.map((rv) => rv.client_account_id))
  );
  const authorMap = new Map<string, { fullName: string; handle: string }>();
  if (reviewerIds.length > 0) {
    try {
      const accRes = await getIamPgPool().query<{
        sitto_account_id: string;
        full_name: string;
        handle: string;
      }>(
        `SELECT sitto_account_id, full_name, handle
           FROM iam_accounts
          WHERE sitto_account_id = ANY($1::uuid[])`,
        [reviewerIds]
      );
      for (const acc of accRes.rows) {
        authorMap.set(acc.sitto_account_id, {
          fullName: acc.full_name,
          handle: acc.handle,
        });
      }
    } catch {
      // Fallback limpio si IAM pool no está disponible
    }
  }

  const reviews: ConnectReviewPublicDto[] = reviewsRes.rows.map((rv) => {
    const author = authorMap.get(rv.client_account_id);
    return {
      reviewId: rv.review_id,
      rating: Number(rv.rating),
      comment: rv.comment,
      authorName: author?.fullName ?? 'Usuario Sitto',
      authorHandle: author?.handle ?? 'usuario',
      createdAt:
        rv.created_at instanceof Date
          ? rv.created_at.toISOString()
          : String(rv.created_at),
    };
  });

  const base = mapSummaryRow({
    ...row,
    cover_image_url: media[0]?.publicUrl ?? null,
  });
  const requirements = parseStringArray(row.requirements_json);
  const conditions = parseStringArray(row.conditions_json);
  const amenities = parseStringArray(row.amenities_json);
  const { serviceSpecs, spaceSpecs } = normalizeListingSpecs({
    listingKind: row.listing_kind,
    rawSpecs: row.specs_json,
    coverageMode: row.coverage_mode,
    city: row.city,
    zone: row.zone,
    natureLabel: base.natureLabel,
    capacity: base.capacity,
    requirements,
    conditions,
    amenities,
  });

  return {
    ...base,
    description: row.description ?? '',
    requirements,
    conditions,
    amenities,
    serviceSpecs,
    spaceSpecs,
    media,
    reviews,
    hasWhatsapp: Boolean(row.has_whatsapp),
    hasEmail: Boolean(row.has_email),
    ally: {
      allyId: row.ally_id,
      slug: row.ally_slug,
      displayName: row.ally_display_name,
      legalName: row.ally_legal_name,
      logoUrl:
        (row.owner_account_id
          ? allyAvatarsMap.get(row.owner_account_id)
          : null) ??
        row.ally_logo_url ??
        null,
      bio: row.ally_bio ?? '',
      city: row.ally_city ?? row.city,
      zone: row.ally_zone ?? row.zone,
      websiteUrl: row.ally_website_url ?? null,
      verifiedBadge: Boolean(row.ally_verified_badge),
    },
  };
}

export async function listPublicConnectListingReviews(params: {
  slug: string;
  limit?: number;
  offset?: number;
}): Promise<{
  reviews: ConnectReviewPublicDto[];
  totalCount: number;
  hasMore: boolean;
  limit: number;
  offset: number;
}> {
  const cleanSlug = String(params.slug ?? '').trim();
  if (!cleanSlug) {
    throw new ConnectPgError(400, 'INVALID_SLUG', 'Oferta inválida.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 5)), 30);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));

  const listingRes = await pool.query<{ listing_id: string }>(
    `SELECT l.listing_id
       FROM sc_listings l
       JOIN sc_allies a ON a.ally_id = l.ally_id
      WHERE l.slug = $1
        AND l.status IN ('PUBLISHED', 'LOW_VISIBILITY')
        AND a.status = 'ACTIVE'
      LIMIT 1`,
    [cleanSlug]
  );
  if (listingRes.rows.length === 0) {
    throw new ConnectPgError(404, 'LISTING_NOT_FOUND', 'Oferta no encontrada.');
  }
  const listingId = listingRes.rows[0].listing_id;

  const [rowsRes, countRes] = await Promise.all([
    pool.query<{
      review_id: string;
      rating: number;
      comment: string;
      client_account_id: string;
      created_at: Date | string;
    }>(
      `SELECT review_id, rating, comment, client_account_id, created_at
         FROM sc_reviews
        WHERE listing_id = $1
          AND is_public = TRUE
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3`,
      [listingId, limit, offset]
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
         FROM sc_reviews
        WHERE listing_id = $1
          AND is_public = TRUE`,
      [listingId]
    ),
  ]);

  const reviewerIds = Array.from(
    new Set(rowsRes.rows.map((rv) => rv.client_account_id))
  );
  const authorMap = new Map<string, { fullName: string; handle: string }>();
  if (reviewerIds.length > 0) {
    try {
      const accRes = await getIamPgPool().query<{
        sitto_account_id: string;
        full_name: string;
        handle: string;
      }>(
        `SELECT sitto_account_id, full_name, handle
           FROM iam_accounts
          WHERE sitto_account_id = ANY($1::uuid[])`,
        [reviewerIds]
      );
      for (const acc of accRes.rows) {
        authorMap.set(acc.sitto_account_id, {
          fullName: acc.full_name,
          handle: acc.handle,
        });
      }
    } catch {
      // Fallback limpio
    }
  }

  const totalCount = Number(countRes.rows[0]?.cnt ?? 0);
  const reviews: ConnectReviewPublicDto[] = rowsRes.rows.map((rv) => {
    const author = authorMap.get(rv.client_account_id);
    return {
      reviewId: rv.review_id,
      rating: Number(rv.rating),
      comment: rv.comment,
      authorName: author?.fullName ?? 'Usuario Sitto',
      authorHandle: author?.handle ?? 'usuario',
      createdAt:
        rv.created_at instanceof Date
          ? rv.created_at.toISOString()
          : String(rv.created_at),
    };
  });

  return {
    reviews,
    totalCount,
    hasMore: offset + reviews.length < totalCount,
    limit,
    offset,
  };
}

export async function registerContactAndRevealChannels(params: {
  slug: string;
  clientAccountId: string;
  clientName: string;
  clientHandle: string;
  channel: ConnectContactChannel;
}): Promise<ConnectContactChannelResultDto> {
  const cleanSlug = String(params.slug ?? '').trim();
  if (!cleanSlug) {
    throw new ConnectPgError(400, 'INVALID_SLUG', 'Oferta inválida.');
  }
  if (params.channel !== 'WHATSAPP' && params.channel !== 'EMAIL') {
    throw new ConnectPgError(422, 'INVALID_CHANNEL', 'Canal de contacto inválido.');
  }

  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const res = await pool.query<{
    listing_id: string;
    title: string;
    ally_id: string;
    owner_account_id: string;
    display_name: string;
    whatsapp_e164: string;
    contact_email: string;
  }>(
    `SELECT l.listing_id, l.title, a.ally_id, a.owner_account_id, a.display_name, a.whatsapp_e164, a.contact_email
       FROM sc_listings l
       JOIN sc_allies a ON a.ally_id = l.ally_id
      WHERE l.slug = $1
        AND l.status IN ('PUBLISHED', 'LOW_VISIBILITY')
        AND a.status = 'ACTIVE'
      LIMIT 1`,
    [cleanSlug]
  );

  if (res.rows.length === 0) {
    throw new ConnectPgError(
      404,
      'LISTING_NOT_FOUND',
      'La oferta solicitada no está disponible en Sitto Connect.'
    );
  }

  const row = res.rows[0];
  if (row.owner_account_id === params.clientAccountId) {
    throw new ConnectPgError(
      403,
      'SELF_CONTACT_FORBIDDEN',
      'No podés generar un contacto o confirmación sobre tu propia oferta.'
    );
  }

  const rateRes = await pool.query<{
    hourly_total: number;
    listing_24h_total: number;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour')::int AS hourly_total,
       COUNT(*) FILTER (WHERE listing_id = $2 AND created_at > NOW() - INTERVAL '24 hours')::int AS listing_24h_total
       FROM sc_contact_events
      WHERE client_account_id = $1`,
    [params.clientAccountId, row.listing_id]
  );
  if (
    Number(rateRes.rows[0]?.hourly_total ?? 0) >= 15 ||
    Number(rateRes.rows[0]?.listing_24h_total ?? 0) >= 3
  ) {
    throw new ConnectPgError(
      429,
      'CONTACT_RATE_LIMITED',
      'Registraste demasiados contactos recientes. Esperá unos minutos antes de generar otro.'
    );
  }
  const contactEventId = generateUuidV7();
  const attributionCode = `SC-${randomBytes(3).toString('hex').toUpperCase()}`;

  const whatsappUrl = buildOptimizedWhatsAppUrl({
    whatsappE164: row.whatsapp_e164,
    listingTitle: row.title,
    allyName: row.display_name,
    clientName: params.clientName,
    clientHandle: params.clientHandle,
    attributionCode,
  });

  const mailtoUrl = buildOptimizedMailtoUrl({
    contactEmail: row.contact_email,
    listingTitle: row.title,
    allyName: row.display_name,
    clientName: params.clientName,
    clientHandle: params.clientHandle,
    attributionCode,
  });

  const launchUrl = params.channel === 'WHATSAPP' ? whatsappUrl : mailtoUrl;
  if (!launchUrl) {
    throw new ConnectPgError(
      422,
      'CHANNEL_UNAVAILABLE',
      `Este aliado no tiene configurado un canal de ${
        params.channel === 'WHATSAPP' ? 'WhatsApp' : 'correo electrónico'
      } activo.`
    );
  }

  await pool.query(
    `INSERT INTO sc_contact_events (
       contact_event_id, listing_id, ally_id, client_account_id, channel, attribution_code
     ) VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      contactEventId,
      row.listing_id,
      row.ally_id,
      params.clientAccountId,
      params.channel,
      attributionCode,
    ]
  );

  return {
    contactEventId,
    attributionCode,
    channel: params.channel,
    launchUrl,
    whatsappUrl,
    mailtoUrl,
  };
}
