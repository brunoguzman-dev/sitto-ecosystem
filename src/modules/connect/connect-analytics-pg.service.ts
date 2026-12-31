import {
  buildConnectAuditAnalytics,
  DEFAULT_USD_TO_PYG_RATE,
  type AnalyticsInputAlly,
  type AnalyticsInputConfirmation,
  type AnalyticsInputContact,
  type AnalyticsInputListing,
  type ConnectAdminAnalyticsDto,
} from '@/modules/connect/connect-commission-domain';
import type {
  ConnectCommissionModel,
  ConnectConfirmationStatus,
  ConnectCurrency,
  ConnectListingKind,
  ConnectListingStatus,
  ConnectPriceUnit,
} from '@/modules/connect/connect-domain';
import { ensureConnectPgSchema, getConnectPgPool } from '@/modules/connect/connect-pg';

export interface GetAdminConnectAnalyticsParams {
  days?: number | null;
  kind?: ConnectListingKind | null;
  allyId?: string | null;
  commissionModel?: ConnectCommissionModel | null;
  usdToPygRate?: number;
  alliesLimit?: number;
  alliesOffset?: number;
  listingsLimit?: number;
  listingsOffset?: number;
}

export async function getAdminConnectAnalytics(
  params?: GetAdminConnectAnalyticsParams
): Promise<ConnectAdminAnalyticsDto> {
  await ensureConnectPgSchema();
  const pool = getConnectPgPool();

  const daysWindow =
    params?.days !== undefined &&
    params.days !== null &&
    Number.isFinite(params.days) &&
    params.days > 0
      ? Math.min(3650, Math.trunc(params.days))
      : null;

  let configuredUsdToPygRate = DEFAULT_USD_TO_PYG_RATE;
  if (
    params?.usdToPygRate === undefined ||
    !Number.isFinite(params.usdToPygRate)
  ) {
    try {
      const cfgRes = await pool.query<{ usd_to_pyg_rate: number | string }>(
        `SELECT usd_to_pyg_rate FROM sc_scoring_config WHERE id = 1 LIMIT 1`
      );
      const r = Number(cfgRes.rows[0]?.usd_to_pyg_rate);
      if (Number.isFinite(r) && r >= 1000 && r <= 50000) {
        configuredUsdToPygRate = Math.round(r);
      }
    } catch {
      // fallback a DEFAULT_USD_TO_PYG_RATE si la columna aún no existe en entornos mock
    }
  }

  const usdToPygRate =
    params?.usdToPygRate !== undefined &&
    Number.isFinite(params.usdToPygRate) &&
    params.usdToPygRate >= 1000 &&
    params.usdToPygRate <= 50000
      ? Math.round(params.usdToPygRate)
      : configuredUsdToPygRate;

  const cutoffIso = daysWindow
    ? new Date(Date.now() - daysWindow * 86_400_000).toISOString()
    : null;

  const [alliesRes, listingsRes, contactsRes, confirmationsRes] =
    await Promise.all([
      pool.query<{
        ally_id: string;
        display_name: string;
        city: string;
        status: 'ACTIVE' | 'SUSPENDED';
        commission_model: ConnectCommissionModel | null;
        commission_pct: string | number | null;
        commission_fixed_amount: string | number | null;
        commission_currency: ConnectCurrency | null;
      }>(
        `SELECT ally_id, display_name, city, status,
                commission_model, commission_pct,
                commission_fixed_amount, commission_currency
           FROM sc_allies
          ORDER BY created_at DESC
          LIMIT 2000`
      ),
      pool.query<{
        listing_id: string;
        ally_id: string;
        slug: string;
        title: string;
        listing_kind: ConnectListingKind;
        nature: string;
        currency: ConnectCurrency;
        price_amount: string | number;
        price_unit: ConnectPriceUnit;
        status: ConnectListingStatus;
        commission_model: ConnectCommissionModel | null;
        commission_pct: string | number | null;
        commission_fixed_amount: string | number | null;
      }>(
        `SELECT listing_id, ally_id, slug, title, listing_kind, nature,
                currency, price_amount, price_unit, status,
                commission_model, commission_pct, commission_fixed_amount
           FROM sc_listings
          ORDER BY created_at DESC
          LIMIT 2000`
      ),
      cutoffIso
        ? pool.query<{
            listing_id: string;
            ally_id: string;
            created_at: Date | string;
          }>(
            `SELECT listing_id, ally_id, created_at
               FROM sc_contact_events
              WHERE created_at >= $1::timestamptz
              ORDER BY created_at DESC
              LIMIT 25000`,
            [cutoffIso]
          )
        : pool.query<{
            listing_id: string;
            ally_id: string;
            created_at: Date | string;
          }>(`SELECT listing_id, ally_id, created_at FROM sc_contact_events ORDER BY created_at DESC LIMIT 25000`),
      cutoffIso
        ? pool.query<{
            listing_id: string;
            ally_id: string;
            status: ConnectConfirmationStatus;
            event_date: Date | string;
          }>(
            `SELECT listing_id, ally_id, status,
                    COALESCE(ally_confirmed_at, created_at) AS event_date
               FROM sc_confirmations
              WHERE COALESCE(ally_confirmed_at, created_at) >= $1::timestamptz
              ORDER BY event_date DESC
              LIMIT 25000`,
            [cutoffIso]
          )
        : pool.query<{
            listing_id: string;
            ally_id: string;
            status: ConnectConfirmationStatus;
            event_date: Date | string;
          }>(
            `SELECT listing_id, ally_id, status,
                    COALESCE(ally_confirmed_at, created_at) AS event_date
               FROM sc_confirmations
              ORDER BY event_date DESC
              LIMIT 25000`
          ),
    ]);

  const allies: AnalyticsInputAlly[] = alliesRes.rows.map((r) => ({
    allyId: r.ally_id,
    displayName: r.display_name,
    city: r.city,
    status: r.status,
    commissionModel: r.commission_model ?? 'PERCENTAGE_PER_CLIENT',
    commissionPct: Number(r.commission_pct ?? 10),
    commissionFixedAmount: Number(r.commission_fixed_amount ?? 0),
    commissionCurrency: r.commission_currency === 'USD' ? 'USD' : 'PYG',
  }));

  const listings: AnalyticsInputListing[] = listingsRes.rows.map((r) => ({
    listingId: r.listing_id,
    allyId: r.ally_id,
    slug: r.slug,
    title: r.title,
    listingKind: r.listing_kind,
    nature: r.nature,
    currency: r.currency,
    priceAmount: Number(r.price_amount ?? 0),
    priceUnit: r.price_unit,
    status: r.status,
    commissionModel: r.commission_model ?? null,
    commissionPct:
      r.commission_pct !== null && r.commission_pct !== undefined
        ? Number(r.commission_pct)
        : null,
    commissionFixedAmount:
      r.commission_fixed_amount !== null && r.commission_fixed_amount !== undefined
        ? Number(r.commission_fixed_amount)
        : null,
  }));

  const contacts: AnalyticsInputContact[] = contactsRes.rows.map((r) => ({
    listingId: r.listing_id,
    allyId: r.ally_id,
    createdAt: r.created_at,
  }));

  const confirmations: AnalyticsInputConfirmation[] = confirmationsRes.rows.map(
    (r) => ({
      listingId: r.listing_id,
      allyId: r.ally_id,
      status: r.status,
      eventDate: r.event_date,
    })
  );

  return buildConnectAuditAnalytics({
    allies,
    listings,
    contacts,
    confirmations,
    daysWindow,
    usdToPygRate,
    filterKind: params?.kind ?? null,
    filterAllyId: params?.allyId ?? null,
    filterCommissionModel: params?.commissionModel ?? null,
    alliesLimit: params?.alliesLimit ?? 15,
    alliesOffset: params?.alliesOffset ?? 0,
    listingsLimit: params?.listingsLimit ?? 15,
    listingsOffset: params?.listingsOffset ?? 0,
  });
}
