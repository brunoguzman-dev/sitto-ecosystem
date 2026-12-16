import {
  buildConnectPaginationDto,
  CONNECT_COMMISSION_MODEL_LABELS,
  getNatureLabel,
  type ConnectAdminPaginationDto,
  type ConnectCommissionModel,
  type ConnectConfirmationStatus,
  type ConnectCurrency,
  type ConnectEffectiveCommissionDto,
  type ConnectListingKind,
  type ConnectListingStatus,
  type ConnectPriceUnit,
} from '@/modules/connect/connect-domain';

export const DEFAULT_USD_TO_PYG_RATE = 7800;

export interface AllyCommissionConfig {
  commissionModel: ConnectCommissionModel;
  commissionPct: number;
  commissionFixedAmount: number;
  commissionCurrency: ConnectCurrency;
}

export interface ListingCommissionOverride {
  commissionModel: ConnectCommissionModel | null;
  commissionPct: number | null;
  commissionFixedAmount: number | null;
  currency?: ConnectCurrency;
}

export function resolveEffectiveCommission(
  ally: AllyCommissionConfig,
  listing: ListingCommissionOverride
): ConnectEffectiveCommissionDto {
  const hasOverride =
    listing.commissionModel !== null ||
    listing.commissionPct !== null ||
    listing.commissionFixedAmount !== null;

  if (!hasOverride) {
    return {
      model: ally.commissionModel,
      pct: ally.commissionPct,
      fixedAmount: ally.commissionFixedAmount,
      currency: ally.commissionCurrency,
      isInherited: true,
    };
  }

  return {
    model: listing.commissionModel ?? ally.commissionModel,
    pct:
      listing.commissionPct !== null
        ? listing.commissionPct
        : ally.commissionPct,
    fixedAmount:
      listing.commissionFixedAmount !== null
        ? listing.commissionFixedAmount
        : ally.commissionFixedAmount,
    currency: ally.commissionCurrency,
    isInherited: false,
  };
}

export function toPygAmount(
  amount: number,
  currency: ConnectCurrency,
  usdToPygRate = DEFAULT_USD_TO_PYG_RATE
): number {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (currency === 'USD') {
    return Math.round(safeAmount * Math.max(1, usdToPygRate));
  }
  return Math.round(safeAmount);
}

export function computeCommissionPerClient(params: {
  listingPriceAmount: number;
  listingCurrency: ConnectCurrency;
  effective: ConnectEffectiveCommissionDto;
  usdToPygRate?: number;
}): { unitAmountPyg: number } {
  const rate = params.usdToPygRate ?? DEFAULT_USD_TO_PYG_RATE;
  const { model, pct, fixedAmount, currency } = params.effective;

  if (model === 'NONE') {
    return { unitAmountPyg: 0 };
  }

  const pricePyg = toPygAmount(
    params.listingPriceAmount,
    params.listingCurrency,
    rate
  );
  const fixedPyg = toPygAmount(fixedAmount, currency, rate);
  const safePct = Math.max(0, Math.min(100, Number(pct) || 0));
  const pctPart = pricePyg * (safePct / 100);

  if (model === 'PERCENTAGE_PER_CLIENT') {
    return { unitAmountPyg: Math.round(pctPart) };
  }
  if (model === 'FIXED_PER_CLIENT') {
    return { unitAmountPyg: Math.round(fixedPyg) };
  }
  return { unitAmountPyg: Math.round(fixedPyg + pctPart) };
}

export function formatCommissionRuleShort(
  effective: Pick<
    ConnectEffectiveCommissionDto,
    'model' | 'pct' | 'fixedAmount' | 'currency'
  >
): string {
  const fmtMoney = (amt: number, cur: ConnectCurrency) =>
    cur === 'USD'
      ? `USD ${Math.round(amt)}`
      : `Gs. ${new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 }).format(Math.round(amt))}`;

  if (effective.model === 'NONE') {
    return 'Sin comisión (0%)';
  }
  if (effective.model === 'PERCENTAGE_PER_CLIENT') {
    return `${Number(effective.pct.toFixed(2))}% / cliente`;
  }
  if (effective.model === 'FIXED_PER_CLIENT') {
    return `${fmtMoney(effective.fixedAmount, effective.currency)} / cliente`;
  }
  return `${fmtMoney(effective.fixedAmount, effective.currency)} + ${Number(effective.pct.toFixed(2))}% / cliente`;
}

export interface ConnectAnalyticsAllyRowDto {
  allyId: string;
  displayName: string;
  city: string;
  status: 'ACTIVE' | 'SUSPENDED';
  commissionModel: ConnectCommissionModel;
  commissionPct: number;
  commissionFixedAmount: number;
  commissionCurrency: ConnectCurrency;
  listingsCount: number;
  contactsCount: number;
  pendingCount: number;
  verifiedCount: number;
  expiredCount: number;
  confirmationRatePct: number;
  confirmedRevenuePyg: number;
  pendingRevenuePyg: number;
  avgCommissionPerClientPyg: number;
  revenueSharePct: number;
}

export interface ConnectAnalyticsListingRowDto {
  listingId: string;
  allyId: string;
  allyDisplayName: string;
  slug: string;
  title: string;
  listingKind: ConnectListingKind;
  natureLabel: string;
  currency: ConnectCurrency;
  priceAmount: number;
  priceUnit: ConnectPriceUnit;
  status: ConnectListingStatus;
  commissionModel: ConnectCommissionModel | null;
  commissionPct: number | null;
  commissionFixedAmount: number | null;
  effectiveCommission: ConnectEffectiveCommissionDto;
  contactsCount: number;
  pendingCount: number;
  verifiedCount: number;
  expiredCount: number;
  confirmationRatePct: number;
  unitCommissionPyg: number;
  confirmedRevenuePyg: number;
  pendingRevenuePyg: number;
}

export interface ConnectAnalyticsTimeBucketDto {
  bucketKey: string;
  label: string;
  contactsCount: number;
  verifiedCount: number;
  pendingCount: number;
  confirmedRevenuePyg: number;
  pendingRevenuePyg: number;
}

export interface ConnectAdminAnalyticsDto {
  generatedAt: string;
  daysWindow: number | null;
  usdToPygRate: number;
  summary: {
    totalConfirmedRevenuePyg: number;
    totalPendingRevenuePyg: number;
    totalContacts: number;
    totalVerifiedClients: number;
    totalPendingClients: number;
    totalExpiredClients: number;
    globalConfirmationRatePct: number;
    avgCommissionPerClientPyg: number;
    topAllyName: string | null;
    topAllyRevenuePyg: number;
    topAllySharePct: number;
  };
  byKind: {
    SERVICE: { verifiedCount: number; revenuePyg: number };
    SPACE: { verifiedCount: number; revenuePyg: number };
  };
  byCommissionModel: Array<{
    model: ConnectCommissionModel;
    label: string;
    listingsCount: number;
    verifiedCount: number;
    revenuePyg: number;
  }>;
  timeline: ConnectAnalyticsTimeBucketDto[];
  topAlliesChart: ConnectAnalyticsAllyRowDto[];
  allies: ConnectAnalyticsAllyRowDto[];
  alliesPagination: ConnectAdminPaginationDto;
  listings: ConnectAnalyticsListingRowDto[];
  listingsPagination: ConnectAdminPaginationDto;
}

export interface AnalyticsInputAlly extends AllyCommissionConfig {
  allyId: string;
  displayName: string;
  city: string;
  status: 'ACTIVE' | 'SUSPENDED';
}

export interface AnalyticsInputListing extends ListingCommissionOverride {
  listingId: string;
  allyId: string;
  slug: string;
  title: string;
  listingKind: ConnectListingKind;
  nature: string;
  currency: ConnectCurrency;
  priceAmount: number;
  priceUnit: ConnectPriceUnit;
  status: ConnectListingStatus;
}

export interface AnalyticsInputContact {
  listingId: string;
  allyId: string;
  createdAt: Date | string;
}

export interface AnalyticsInputConfirmation {
  listingId: string;
  allyId: string;
  status: ConnectConfirmationStatus;
  eventDate: Date | string;
}

const MONTH_SHORT_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function getBucketInfo(
  rawDate: Date | string,
  granularity: 'WEEK' | 'MONTH'
): { bucketKey: string; label: string } {
  const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (Number.isNaN(d.getTime())) {
    return { bucketKey: '0000-00', label: 'Sin fecha' };
  }

  if (granularity === 'MONTH') {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const label = `${MONTH_SHORT_ES[m]} ${String(y).slice(-2)}`;
    return { bucketKey: key, label };
  }

  // Inicio de semana ISO (lunes UTC)
  const copy = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = copy.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setUTCDate(copy.getUTCDate() + diff);
  const y = copy.getUTCFullYear();
  const m = copy.getUTCMonth();
  const dom = copy.getUTCDate();
  const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(dom).padStart(2, '0')}`;
  const label = `${String(dom).padStart(2, '0')} ${MONTH_SHORT_ES[m]}`;
  return { bucketKey: key, label };
}

export function buildConnectAuditAnalytics(params: {
  allies: AnalyticsInputAlly[];
  listings: AnalyticsInputListing[];
  contacts: AnalyticsInputContact[];
  confirmations: AnalyticsInputConfirmation[];
  daysWindow: number | null;
  usdToPygRate?: number;
  filterKind?: ConnectListingKind | null;
  filterAllyId?: string | null;
  filterCommissionModel?: ConnectCommissionModel | null;
  alliesLimit?: number;
  alliesOffset?: number;
  listingsLimit?: number;
  listingsOffset?: number;
  now?: Date;
}): ConnectAdminAnalyticsDto {
  const usdToPygRate = params.usdToPygRate ?? DEFAULT_USD_TO_PYG_RATE;
  const allyMap = new Map(params.allies.map((a) => [a.allyId, a]));

  const filteredListings = params.listings.filter((l) => {
    if (params.filterKind && l.listingKind !== params.filterKind) return false;
    if (params.filterAllyId && l.allyId !== params.filterAllyId) return false;
    const ally = allyMap.get(l.allyId);
    if (!ally) return false;
    const eff = resolveEffectiveCommission(ally, l);
    if (params.filterCommissionModel && eff.model !== params.filterCommissionModel) {
      return false;
    }
    return true;
  });

  const allowedListingIds = new Set(filteredListings.map((l) => l.listingId));
  const listingMetrics = new Map<
    string,
    {
      row: ConnectAnalyticsListingRowDto;
      contactsCount: number;
      pendingCount: number;
      verifiedCount: number;
      expiredCount: number;
    }
  >();

  for (const l of filteredListings) {
    const ally = allyMap.get(l.allyId)!;
    const effective = resolveEffectiveCommission(ally, l);
    const { unitAmountPyg } = computeCommissionPerClient({
      listingPriceAmount: l.priceAmount,
      listingCurrency: l.currency,
      effective,
      usdToPygRate,
    });

    listingMetrics.set(l.listingId, {
      row: {
        listingId: l.listingId,
        allyId: l.allyId,
        allyDisplayName: ally.displayName,
        slug: l.slug,
        title: l.title,
        listingKind: l.listingKind,
        natureLabel: getNatureLabel(l.nature),
        currency: l.currency,
        priceAmount: l.priceAmount,
        priceUnit: l.priceUnit,
        status: l.status,
        commissionModel: l.commissionModel,
        commissionPct: l.commissionPct,
        commissionFixedAmount: l.commissionFixedAmount,
        effectiveCommission: effective,
        contactsCount: 0,
        pendingCount: 0,
        verifiedCount: 0,
        expiredCount: 0,
        confirmationRatePct: 0,
        unitCommissionPyg: unitAmountPyg,
        confirmedRevenuePyg: 0,
        pendingRevenuePyg: 0,
      },
      contactsCount: 0,
      pendingCount: 0,
      verifiedCount: 0,
      expiredCount: 0,
    });
  }

  const granularity: 'WEEK' | 'MONTH' =
    params.daysWindow !== null && params.daysWindow <= 90 ? 'WEEK' : 'MONTH';
  const timelineMap = new Map<string, ConnectAnalyticsTimeBucketDto>();

  const ensureBucket = (rawDate: Date | string) => {
    const info = getBucketInfo(rawDate, granularity);
    let bucket = timelineMap.get(info.bucketKey);
    if (!bucket) {
      bucket = {
        bucketKey: info.bucketKey,
        label: info.label,
        contactsCount: 0,
        verifiedCount: 0,
        pendingCount: 0,
        confirmedRevenuePyg: 0,
        pendingRevenuePyg: 0,
      };
      timelineMap.set(info.bucketKey, bucket);
    }
    return bucket;
  };

  for (const c of params.contacts) {
    if (!allowedListingIds.has(c.listingId)) continue;
    const entry = listingMetrics.get(c.listingId);
    if (!entry) continue;
    entry.contactsCount += 1;
    const bucket = ensureBucket(c.createdAt);
    bucket.contactsCount += 1;
  }

  for (const conf of params.confirmations) {
    if (!allowedListingIds.has(conf.listingId)) continue;
    const entry = listingMetrics.get(conf.listingId);
    if (!entry) continue;
    const bucket = ensureBucket(conf.eventDate);

    if (conf.status === 'VERIFIED') {
      entry.verifiedCount += 1;
      bucket.verifiedCount += 1;
      bucket.confirmedRevenuePyg += entry.row.unitCommissionPyg;
    } else if (conf.status === 'PENDING_ALLY') {
      entry.pendingCount += 1;
      bucket.pendingCount += 1;
      bucket.pendingRevenuePyg += entry.row.unitCommissionPyg;
    } else if (conf.status === 'EXPIRED') {
      entry.expiredCount += 1;
    }
  }

  const listingsOut: ConnectAnalyticsListingRowDto[] = [];
  const allyAgg = new Map<
    string,
    {
      ally: AnalyticsInputAlly;
      listingsCount: number;
      contactsCount: number;
      pendingCount: number;
      verifiedCount: number;
      expiredCount: number;
      confirmedRevenuePyg: number;
      pendingRevenuePyg: number;
    }
  >();

  for (const ally of params.allies) {
    if (params.filterAllyId && ally.allyId !== params.filterAllyId) continue;
    if (
      params.filterCommissionModel &&
      ally.commissionModel !== params.filterCommissionModel &&
      !filteredListings.some((l) => l.allyId === ally.allyId)
    ) {
      continue;
    }
    allyAgg.set(ally.allyId, {
      ally,
      listingsCount: 0,
      contactsCount: 0,
      pendingCount: 0,
      verifiedCount: 0,
      expiredCount: 0,
      confirmedRevenuePyg: 0,
      pendingRevenuePyg: 0,
    });
  }

  const byKind = {
    SERVICE: { verifiedCount: 0, revenuePyg: 0 },
    SPACE: { verifiedCount: 0, revenuePyg: 0 },
  };

  const modelOrder: ConnectCommissionModel[] = [
    'PERCENTAGE_PER_CLIENT',
    'FIXED_PER_CLIENT',
    'HYBRID_PER_CLIENT',
    'NONE',
  ];
  const byModelMap = new Map<
    ConnectCommissionModel,
    { listingsCount: number; verifiedCount: number; revenuePyg: number }
  >(
    modelOrder.map((m) => [
      m,
      { listingsCount: 0, verifiedCount: 0, revenuePyg: 0 },
    ])
  );

  let totalConfirmedRevenuePyg = 0;
  let totalPendingRevenuePyg = 0;
  let totalContacts = 0;
  let totalVerifiedClients = 0;
  let totalPendingClients = 0;
  let totalExpiredClients = 0;

  for (const entry of Array.from(listingMetrics.values())) {
    const resolvedTotal =
      entry.verifiedCount + entry.pendingCount + entry.expiredCount;
    const confirmationRatePct =
      resolvedTotal > 0
        ? Math.round((entry.verifiedCount / resolvedTotal) * 1000) / 10
        : 0;
    const confirmedRevenuePyg =
      entry.verifiedCount * entry.row.unitCommissionPyg;
    const pendingRevenuePyg =
      entry.pendingCount * entry.row.unitCommissionPyg;

    const row: ConnectAnalyticsListingRowDto = {
      ...entry.row,
      contactsCount: entry.contactsCount,
      pendingCount: entry.pendingCount,
      verifiedCount: entry.verifiedCount,
      expiredCount: entry.expiredCount,
      confirmationRatePct,
      confirmedRevenuePyg,
      pendingRevenuePyg,
    };
    listingsOut.push(row);

    totalConfirmedRevenuePyg += confirmedRevenuePyg;
    totalPendingRevenuePyg += pendingRevenuePyg;
    totalContacts += entry.contactsCount;
    totalVerifiedClients += entry.verifiedCount;
    totalPendingClients += entry.pendingCount;
    totalExpiredClients += entry.expiredCount;

    byKind[row.listingKind].verifiedCount += entry.verifiedCount;
    byKind[row.listingKind].revenuePyg += confirmedRevenuePyg;

    const modelEntry = byModelMap.get(row.effectiveCommission.model);
    if (modelEntry) {
      modelEntry.listingsCount += 1;
      modelEntry.verifiedCount += entry.verifiedCount;
      modelEntry.revenuePyg += confirmedRevenuePyg;
    }

    const aAgg = allyAgg.get(row.allyId);
    if (aAgg) {
      aAgg.listingsCount += 1;
      aAgg.contactsCount += entry.contactsCount;
      aAgg.pendingCount += entry.pendingCount;
      aAgg.verifiedCount += entry.verifiedCount;
      aAgg.expiredCount += entry.expiredCount;
      aAgg.confirmedRevenuePyg += confirmedRevenuePyg;
      aAgg.pendingRevenuePyg += pendingRevenuePyg;
    }
  }

  listingsOut.sort(
    (a, b) =>
      b.confirmedRevenuePyg - a.confirmedRevenuePyg ||
      b.verifiedCount - a.verifiedCount ||
      b.contactsCount - a.contactsCount
  );

  const alliesOut: ConnectAnalyticsAllyRowDto[] = Array.from(allyAgg.values())
    .map((agg) => {
      const denom = agg.verifiedCount + agg.pendingCount + agg.expiredCount;
      const confirmationRatePct =
        denom > 0 ? Math.round((agg.verifiedCount / denom) * 1000) / 10 : 0;
      const avgCommissionPerClientPyg =
        agg.verifiedCount > 0
          ? Math.round(agg.confirmedRevenuePyg / agg.verifiedCount)
          : 0;
      const revenueSharePct =
        totalConfirmedRevenuePyg > 0
          ? Math.round((agg.confirmedRevenuePyg / totalConfirmedRevenuePyg) * 1000) / 10
          : 0;

      return {
        allyId: agg.ally.allyId,
        displayName: agg.ally.displayName,
        city: agg.ally.city,
        status: agg.ally.status,
        commissionModel: agg.ally.commissionModel,
        commissionPct: agg.ally.commissionPct,
        commissionFixedAmount: agg.ally.commissionFixedAmount,
        commissionCurrency: agg.ally.commissionCurrency,
        listingsCount: agg.listingsCount,
        contactsCount: agg.contactsCount,
        pendingCount: agg.pendingCount,
        verifiedCount: agg.verifiedCount,
        expiredCount: agg.expiredCount,
        confirmationRatePct,
        confirmedRevenuePyg: agg.confirmedRevenuePyg,
        pendingRevenuePyg: agg.pendingRevenuePyg,
        avgCommissionPerClientPyg,
        revenueSharePct,
      };
    })
    .sort(
      (a, b) =>
        b.confirmedRevenuePyg - a.confirmedRevenuePyg ||
        b.verifiedCount - a.verifiedCount ||
        b.contactsCount - a.contactsCount ||
        a.displayName.localeCompare(b.displayName)
    );

  const globalDenom =
    totalVerifiedClients + totalPendingClients + totalExpiredClients;
  const globalConfirmationRatePct =
    globalDenom > 0
      ? Math.round((totalVerifiedClients / globalDenom) * 1000) / 10
      : 0;
  const avgCommissionPerClientPyg =
    totalVerifiedClients > 0
      ? Math.round(totalConfirmedRevenuePyg / totalVerifiedClients)
      : 0;

  const topAlly = alliesOut.find((a) => a.confirmedRevenuePyg > 0) ?? null;

  const timeline = Array.from(timelineMap.values()).sort((a, b) =>
    a.bucketKey.localeCompare(b.bucketKey)
  );

  const alliesOffset = Math.max(0, Math.trunc(params.alliesOffset ?? 0));
  const alliesLimit =
    params.alliesLimit !== undefined && params.alliesLimit > 0
      ? Math.min(50, Math.trunc(params.alliesLimit))
      : Math.max(1, alliesOut.length);
  const pagedAllies = alliesOut.slice(alliesOffset, alliesOffset + alliesLimit);
  const alliesPagination = buildConnectPaginationDto(
    alliesOut.length,
    alliesLimit,
    alliesOffset
  );

  const listingsOffset = Math.max(0, Math.trunc(params.listingsOffset ?? 0));
  const listingsLimit =
    params.listingsLimit !== undefined && params.listingsLimit > 0
      ? Math.min(50, Math.trunc(params.listingsLimit))
      : Math.max(1, listingsOut.length);
  const pagedListings = listingsOut.slice(
    listingsOffset,
    listingsOffset + listingsLimit
  );
  const listingsPagination = buildConnectPaginationDto(
    listingsOut.length,
    listingsLimit,
    listingsOffset
  );

  return {
    generatedAt: (params.now ?? new Date()).toISOString(),
    daysWindow: params.daysWindow,
    usdToPygRate,
    summary: {
      totalConfirmedRevenuePyg,
      totalPendingRevenuePyg,
      totalContacts,
      totalVerifiedClients,
      totalPendingClients,
      totalExpiredClients,
      globalConfirmationRatePct,
      avgCommissionPerClientPyg,
      topAllyName: topAlly?.displayName ?? null,
      topAllyRevenuePyg: topAlly?.confirmedRevenuePyg ?? 0,
      topAllySharePct: topAlly?.revenueSharePct ?? 0,
    },
    byKind,
    byCommissionModel: modelOrder.map((m) => ({
      model: m,
      label: CONNECT_COMMISSION_MODEL_LABELS[m],
      ...(byModelMap.get(m) ?? {
        listingsCount: 0,
        verifiedCount: 0,
        revenuePyg: 0,
      }),
    })),
    timeline,
    topAlliesChart: alliesOut.slice(0, 8),
    allies: pagedAllies,
    alliesPagination,
    listings: pagedListings,
    listingsPagination,
  };
}
