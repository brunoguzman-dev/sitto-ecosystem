import type { Pool, PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { DEFAULT_USD_TO_PYG_RATE } from '@/modules/connect/connect-commission-domain';
import type {
  ConnectListingKind,
  ConnectListingStatus,
  ConnectScoringConfigDto,
  ConnectScoringPhase,
  ConnectScoringRecalcSummaryDto,
} from '@/modules/connect/connect-domain';
import {
  ConnectPgError,
  ensureConnectPgSchema,
  getConnectPgPool,
} from '@/modules/connect/connect-pg';
import {
  evaluateConnectListingBatch,
  type ListingScoringInput,
} from '@/modules/connect/connect-scoring-domain';

interface RawScoringConfigRow {
  active_phase: ConnectScoringPhase;
  w_verified_30d: string | number;
  w_verified_60d: string | number;
  w_expired_60d: string | number;
  popular_top_pct: string | number;
  inactivity_days_p1: number;
  consecutive_expired_limit: number;
  phase2_min_verified: number;
  phase2_min_confirm_rate: string | number;
  phase2_low_vis_rate: string | number;
  phase2_inactivity_days: number;
  confirm_window_days: number;
  usd_to_pyg_rate?: number | string | null;
  updated_at: Date | string;
}

function mapScoringConfig(r: RawScoringConfigRow): ConnectScoringConfigDto {
  const rawRate = Number(r.usd_to_pyg_rate ?? DEFAULT_USD_TO_PYG_RATE);
  const usdToPygRate =
    Number.isFinite(rawRate) && rawRate >= 1000 && rawRate <= 50000
      ? Math.round(rawRate)
      : DEFAULT_USD_TO_PYG_RATE;
  return {
    activePhase: r.active_phase,
    wVerified30d: Number(r.w_verified_30d),
    wVerified60d: Number(r.w_verified_60d),
    wExpired60d: Number(r.w_expired_60d),
    popularTopPct: Number(r.popular_top_pct),
    inactivityDaysP1: Number(r.inactivity_days_p1),
    consecutiveExpiredLimit: Number(r.consecutive_expired_limit),
    phase2MinVerified: Number(r.phase2_min_verified),
    phase2MinConfirmRate: Number(r.phase2_min_confirm_rate),
    phase2LowVisRate: Number(r.phase2_low_vis_rate),
    phase2InactivityDays: Number(r.phase2_inactivity_days),
    confirmWindowDays: Number(r.confirm_window_days),
    usdToPygRate,
    updatedAt:
      r.updated_at instanceof Date
        ? r.updated_at.toISOString()
        : String(r.updated_at),
  };
}

export async function getConnectScoringConfig(): Promise<ConnectScoringConfigDto> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  await pool.query(`INSERT INTO sc_scoring_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  const res = await pool.query<RawScoringConfigRow>(
    `SELECT * FROM sc_scoring_config WHERE id = 1 LIMIT 1`
  );
  return mapScoringConfig(res.rows[0]);
}

export async function updateConnectScoringConfig(
  input: Partial<Omit<ConnectScoringConfigDto, 'updatedAt'>>,
  actorLabel: string
): Promise<ConnectScoringConfigDto> {
  const current = await getConnectScoringConfig();

  const activePhase =
    input.activePhase !== undefined
      ? (String(input.activePhase).trim().toUpperCase() as ConnectScoringPhase)
      : current.activePhase;
  if (activePhase !== 'PHASE_1_MVP' && activePhase !== 'PHASE_2_SCALE') {
    throw new ConnectPgError(
      422,
      'INVALID_SCORING_PHASE',
      'Fase de scoring inválida (PHASE_1_MVP o PHASE_2_SCALE).'
    );
  }

  const clampNum = (
    val: unknown,
    fallback: number,
    min: number,
    max: number
  ): number => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new ConnectPgError(
        422,
        'INVALID_SCORING_PARAM',
        `Parámetro de scoring fuera de rango [${min}, ${max}].`
      );
    }
    return n;
  };

  const wVerified30d = clampNum(input.wVerified30d, current.wVerified30d, 0, 100);
  const wVerified60d = clampNum(input.wVerified60d, current.wVerified60d, 0, 100);
  const wExpired60d = clampNum(input.wExpired60d, current.wExpired60d, 0, 100);
  const popularTopPct = clampNum(input.popularTopPct, current.popularTopPct, 1, 100);
  const inactivityDaysP1 = Math.trunc(
    clampNum(input.inactivityDaysP1, current.inactivityDaysP1, 1, 365)
  );
  const consecutiveExpiredLimit = Math.trunc(
    clampNum(
      input.consecutiveExpiredLimit,
      current.consecutiveExpiredLimit,
      1,
      50
    )
  );
  const phase2MinVerified = Math.trunc(
    clampNum(input.phase2MinVerified, current.phase2MinVerified, 1, 500)
  );
  const phase2MinConfirmRate = clampNum(
    input.phase2MinConfirmRate,
    current.phase2MinConfirmRate,
    1,
    100
  );
  const phase2LowVisRate = clampNum(
    input.phase2LowVisRate,
    current.phase2LowVisRate,
    0,
    100
  );
  const phase2InactivityDays = Math.trunc(
    clampNum(input.phase2InactivityDays, current.phase2InactivityDays, 1, 365)
  );
  const confirmWindowDays = Math.trunc(
    clampNum(input.confirmWindowDays, current.confirmWindowDays, 1, 60)
  );
  const usdToPygRate = Math.round(
    clampNum(input.usdToPygRate, current.usdToPygRate, 1000, 50000)
  );

  const pool = getConnectPgPool();
  const res = await pool.query<RawScoringConfigRow>(
    `UPDATE sc_scoring_config
        SET active_phase = $1,
            w_verified_30d = $2,
            w_verified_60d = $3,
            w_expired_60d = $4,
            popular_top_pct = $5,
            inactivity_days_p1 = $6,
            consecutive_expired_limit = $7,
            phase2_min_verified = $8,
            phase2_min_confirm_rate = $9,
            phase2_low_vis_rate = $10,
            phase2_inactivity_days = $11,
            confirm_window_days = $12,
            usd_to_pyg_rate = $13,
            updated_at = NOW()
      WHERE id = 1
      RETURNING *`,
    [
      activePhase,
      wVerified30d,
      wVerified60d,
      wExpired60d,
      popularTopPct,
      inactivityDaysP1,
      consecutiveExpiredLimit,
      phase2MinVerified,
      phase2MinConfirmRate,
      phase2LowVisRate,
      phase2InactivityDays,
      confirmWindowDays,
      usdToPygRate,
    ]
  );

  await pool.query(
    `INSERT INTO sc_admin_audit_log (
       audit_id, actor_label, entity_type, entity_id, action, payload_json
     ) VALUES ($1, $2, 'SCORING_CONFIG', NULL, 'UPDATE_SCORING_CONFIG', $3::jsonb)`,
    [
      generateUuidV7(),
      actorLabel.slice(0, 120),
      JSON.stringify({
        activePhase,
        wVerified30d,
        wVerified60d,
        wExpired60d,
        popularTopPct,
        confirmWindowDays,
        usdToPygRate,
      }),
    ]
  );

  return mapScoringConfig(res.rows[0]);
}

export async function expireOverdueConfirmations(
  db: Pool | PoolClient,
  now: Date = new Date()
): Promise<number> {
  const res = await db.query(
    `UPDATE sc_confirmations
        SET status = 'EXPIRED',
            magic_token_hash = NULL,
            updated_at = NOW()
      WHERE status = 'PENDING_ALLY'
        AND expires_at < $1`,
    [now]
  );
  return res.rowCount ?? 0;
}

export async function refreshListingRatingAggregates(
  db: Pool | PoolClient,
  listingId: string
): Promise<{ avgRating: number; verifiedReviewsCount: number }> {
  const res = await db.query<{
    avg_rating: string | number;
    cnt: number;
  }>(
    `SELECT COALESCE(ROUND(AVG(rating)::numeric, 2), 0) AS avg_rating,
            COUNT(*)::int AS cnt
       FROM sc_reviews
      WHERE listing_id = $1
        AND is_public = TRUE`,
    [listingId]
  );
  const avgRating = Number(res.rows[0]?.avg_rating ?? 0);
  const verifiedReviewsCount = Number(res.rows[0]?.cnt ?? 0);

  await db.query(
    `UPDATE sc_listings
        SET avg_rating = $2,
            verified_reviews_count = $3,
            updated_at = NOW()
      WHERE listing_id = $1`,
    [listingId, avgRating, verifiedReviewsCount]
  );

  return { avgRating, verifiedReviewsCount };
}

export async function recalculateConnectScoring(options?: {
  now?: Date;
  actorLabel?: string;
}): Promise<ConnectScoringRecalcSummaryDto> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();
  const now = options?.now ?? new Date();

  const expiredConfirmations = await expireOverdueConfirmations(pool, now);
  const config = await getConnectScoringConfig();

  const listingsRes = await pool.query<{
    listing_id: string;
    listing_kind: ConnectListingKind;
    category: string;
    status: ConnectListingStatus;
    last_verified_at: Date | string | null;
    published_at: Date | string | null;
    created_at: Date | string;
  }>(
    `SELECT listing_id, listing_kind, category, status,
            last_verified_at, published_at, created_at
       FROM sc_listings
      WHERE status IN ('PUBLISHED', 'LOW_VISIBILITY')`
  );

  if (listingsRes.rows.length === 0) {
    return {
      activePhase: config.activePhase,
      expiredConfirmations,
      evaluatedListings: 0,
      popularListings: 0,
      lowVisibilityListings: 0,
      restoredListings: 0,
    };
  }

  const listingIds = listingsRes.rows.map((r) => r.listing_id);
  const confRes = await pool.query<{
    listing_id: string;
    status: 'VERIFIED' | 'EXPIRED';
    ally_confirmed_at: Date | string | null;
    expires_at: Date | string;
    created_at: Date | string;
  }>(
    `SELECT listing_id, status, ally_confirmed_at, expires_at, created_at
       FROM sc_confirmations
      WHERE listing_id = ANY($1::uuid[])
        AND status IN ('VERIFIED', 'EXPIRED')
      ORDER BY created_at DESC`,
    [listingIds]
  );

  const cutoff30d = new Date(now.getTime() - 30 * 86_400_000);
  const cutoff60d = new Date(now.getTime() - 60 * 86_400_000);

  const groupedConf = new Map<string, typeof confRes.rows>();
  for (const row of confRes.rows) {
    const arr = groupedConf.get(row.listing_id) ?? [];
    arr.push(row);
    groupedConf.set(row.listing_id, arr);
  }

  const toDate = (v: Date | string | null | undefined): Date | null => {
    if (!v) return null;
    return v instanceof Date ? v : new Date(v);
  };

  const inputs: ListingScoringInput[] = [];
  const computedCounters = new Map<
    string,
    {
      verified30d: number;
      verified60d: number;
      expired60d: number;
      consecutiveExpiredCount: number;
      lastVerifiedAt: Date | null;
    }
  >();

  for (const l of listingsRes.rows) {
    const rows = groupedConf.get(l.listing_id) ?? [];
    let verified30d = 0;
    let verified60d = 0;
    let expired60d = 0;
    let verifiedTotal = 0;
    let expiredTotal = 0;
    let consecutiveExpiredCount = 0;
    let streakBroken = false;
    let latestVerified: Date | null = toDate(l.last_verified_at);
    const last5Statuses: Array<'VERIFIED' | 'EXPIRED'> = [];

    for (const c of rows) {
      if (last5Statuses.length < 5) {
        last5Statuses.push(c.status);
      }
      if (!streakBroken) {
        if (c.status === 'EXPIRED') {
          consecutiveExpiredCount += 1;
        } else {
          streakBroken = true;
        }
      }

      if (c.status === 'VERIFIED') {
        verifiedTotal += 1;
        const verDate = toDate(c.ally_confirmed_at) ?? toDate(c.created_at) ?? now;
        if (!latestVerified || verDate.getTime() > latestVerified.getTime()) {
          latestVerified = verDate;
        }
        if (verDate.getTime() >= cutoff30d.getTime()) {
          verified30d += 1;
        }
        if (verDate.getTime() >= cutoff60d.getTime()) {
          verified60d += 1;
        }
      } else {
        expiredTotal += 1;
        const expDate = toDate(c.expires_at) ?? toDate(c.created_at) ?? now;
        if (expDate.getTime() >= cutoff60d.getTime()) {
          expired60d += 1;
        }
      }
    }

    inputs.push({
      listingId: l.listing_id,
      listingKind: l.listing_kind,
      category: l.category,
      status: l.status,
      verified30d,
      verified60d,
      expired60d,
      verifiedTotal,
      expiredTotal,
      consecutiveExpiredCount,
      last5Statuses,
      lastVerifiedAt: latestVerified,
      publishedAt: toDate(l.published_at),
      createdAt: toDate(l.created_at) ?? now,
    });
    computedCounters.set(l.listing_id, {
      verified30d,
      verified60d,
      expired60d,
      consecutiveExpiredCount,
      lastVerifiedAt: latestVerified,
    });
  }

  const evaluations = evaluateConnectListingBatch(inputs, config, now);
  const inputById = new Map(inputs.map((i) => [i.listingId, i]));

  let popularListings = 0;
  let lowVisibilityListings = 0;
  let restoredListings = 0;

  const updListingIds: string[] = [];
  const updScores: number[] = [];
  const updV30: number[] = [];
  const updV60: number[] = [];
  const updE60: number[] = [];
  const updConsecExp: number[] = [];
  const updPopular: boolean[] = [];
  const updLastVer: Array<Date | null> = [];
  const updStatus: ConnectListingStatus[] = [];

  for (const ev of evaluations) {
    if (ev.isPopular) popularListings += 1;
    if (ev.nextStatus === 'LOW_VISIBILITY') lowVisibilityListings += 1;
    const prevStatus = inputById.get(ev.listingId)?.status;
    if (prevStatus === 'LOW_VISIBILITY' && ev.nextStatus === 'PUBLISHED') {
      restoredListings += 1;
    }

    const counters = computedCounters.get(ev.listingId)!;
    updListingIds.push(ev.listingId);
    updScores.push(ev.scoreCurrent);
    updV30.push(counters.verified30d);
    updV60.push(counters.verified60d);
    updE60.push(counters.expired60d);
    updConsecExp.push(counters.consecutiveExpiredCount);
    updPopular.push(ev.isPopular);
    updLastVer.push(counters.lastVerifiedAt);
    updStatus.push(ev.nextStatus);
  }

  if (updListingIds.length > 0) {
    await pool.query(
      `UPDATE sc_listings l
          SET score_current = v.score_current,
              verified_30d = v.verified_30d,
              verified_60d = v.verified_60d,
              expired_60d = v.expired_60d,
              consecutive_expired_count = v.consecutive_expired_count,
              is_popular = v.is_popular,
              last_verified_at = v.last_verified_at,
              status = v.next_status,
              updated_at = NOW()
         FROM UNNEST(
           $1::uuid[],
           $2::numeric[],
           $3::int[],
           $4::int[],
           $5::int[],
           $6::int[],
           $7::boolean[],
           $8::timestamptz[],
           $9::varchar[]
         ) AS v(
           listing_id,
           score_current,
           verified_30d,
           verified_60d,
           expired_60d,
           consecutive_expired_count,
           is_popular,
           last_verified_at,
           next_status
         )
        WHERE l.listing_id = v.listing_id`,
      [
        updListingIds,
        updScores,
        updV30,
        updV60,
        updE60,
        updConsecExp,
        updPopular,
        updLastVer,
        updStatus,
      ]
    );
  }

  const summary: ConnectScoringRecalcSummaryDto = {
    activePhase: config.activePhase,
    expiredConfirmations,
    evaluatedListings: evaluations.length,
    popularListings,
    lowVisibilityListings,
    restoredListings,
  };

  if (options?.actorLabel) {
    await pool.query(
      `INSERT INTO sc_admin_audit_log (
         audit_id, actor_label, entity_type, entity_id, action, payload_json
       ) VALUES ($1, $2, 'SCORING', NULL, 'RECALCULATE_SCORING', $3::jsonb)`,
      [generateUuidV7(), options.actorLabel.slice(0, 120), JSON.stringify(summary)]
    );
  }

  return summary;
}
