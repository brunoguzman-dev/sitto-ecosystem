'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Briefcase,
  Building2,
  Check,
  DollarSign,
  Download,
  Edit3,
  RefreshCw,
  RotateCcw,
  Search,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  ConnectPaginationControls,
  type PaginationViewMode,
} from '@/components/connect/ConnectPaginationControls';
import {
  DEFAULT_USD_TO_PYG_RATE,
  formatCommissionRuleShort,
  type ConnectAdminAnalyticsDto,
  type ConnectAnalyticsAllyRowDto,
  type ConnectAnalyticsListingRowDto,
} from '@/modules/connect/connect-commission-domain';
import {
  CONNECT_COMMISSION_MODEL_LABELS,
  formatConnectPrice,
  type ConnectAdminAuditEntryDto,
  type ConnectAdminPaginationDto,
  type ConnectCommissionModel,
  type ConnectCurrency,
  type ConnectListingKind,
} from '@/modules/connect/connect-domain';

export interface ConnectAdminAuditAnalyticsProps {
  adminHeaders: Record<string, string>;
  auditEntries: ConnectAdminAuditEntryDto[];
  onCommissionUpdated: () => Promise<void>;
}

type AllyChartMetric = 'REVENUE' | 'VERIFIED' | 'RATE';
type AnalyticsSubTab = 'ALLIES' | 'LISTINGS' | 'LOG';
type AllySortKey =
  | 'displayName'
  | 'contactsCount'
  | 'verifiedCount'
  | 'confirmationRatePct'
  | 'confirmedRevenuePyg'
  | 'pendingRevenuePyg';
type ListingSortKey =
  | 'title'
  | 'priceAmount'
  | 'verifiedCount'
  | 'unitCommissionPyg'
  | 'confirmedRevenuePyg';

function formatGs(amount: number): string {
  return `Gs. ${new Intl.NumberFormat('es-PY', { maximumFractionDigits: 0 }).format(Math.round(amount))}`;
}

function formatCompactGs(amount: number): string {
  if (amount >= 1_000_000) {
    return `₲${(amount / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (amount >= 1000) {
    return `₲${Math.round(amount / 1000)}k`;
  }
  return `₲${Math.round(amount)}`;
}

function csvEscape(val: unknown): string {
  const raw = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function ConnectAdminAuditAnalytics({
  adminHeaders,
  auditEntries,
  onCommissionUpdated,
}: ConnectAdminAuditAnalyticsProps) {
  const [daysWindow, setDaysWindow] = useState<'30' | '90' | '365' | 'all'>('90');
  const [kindFilter, setKindFilter] = useState<'ALL' | ConnectListingKind>('ALL');
  const [allyFilter, setAllyFilter] = useState<string>('');
  const [modelFilter, setModelFilter] = useState<'ALL' | ConnectCommissionModel>('ALL');
  const [usdRateInput, setUsdRateInput] = useState<string>(
    String(DEFAULT_USD_TO_PYG_RATE)
  );

  const [analytics, setAnalytics] = useState<ConnectAdminAnalyticsDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Paginación tabla aliados analítica
  const [alliesPageMode, setAlliesPageMode] = useState<PaginationViewMode>('PAGES');
  const [alliesLimit, setAlliesLimit] = useState<number>(15);
  const [alliesOffset, setAlliesOffset] = useState<number>(0);

  // Paginación tabla ofertas analítica
  const [listingsPageMode, setListingsPageMode] = useState<PaginationViewMode>('PAGES');
  const [listingsLimit, setListingsLimit] = useState<number>(15);
  const [listingsOffset, setListingsOffset] = useState<number>(0);

  // Paginación bitácora sc_admin_audit_log
  const [logMode, setLogMode] = useState<PaginationViewMode>('PAGES');
  const [logLimit, setLogLimit] = useState<number>(15);
  const [logOffset, setLogOffset] = useState<number>(0);
  const [logItems, setLogItems] = useState<ConnectAdminAuditEntryDto[]>(auditEntries);
  const [logPagination, setLogPagination] = useState<ConnectAdminPaginationDto>({
    limit: 15,
    offset: 0,
    totalCount: auditEntries.length,
    page: 1,
    totalPages: 1,
    hasMore: false,
  });
  const [logLoading, setLogLoading] = useState<boolean>(false);

  const [chartMetric, setChartMetric] = useState<AllyChartMetric>('REVENUE');
  const [hoveredBucketIdx, setHoveredBucketIdx] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<AnalyticsSubTab>('ALLIES');
  const [tableSearch, setTableSearch] = useState<string>('');

  const [allySort, setAllySort] = useState<{
    key: AllySortKey;
    dir: 'asc' | 'desc';
  }>({ key: 'confirmedRevenuePyg', dir: 'desc' });
  const [listingSort, setListingSort] = useState<{
    key: ListingSortKey;
    dir: 'asc' | 'desc';
  }>({ key: 'confirmedRevenuePyg', dir: 'desc' });

  // Edición inline de comisión de aliado
  const [editingAllyId, setEditingAllyId] = useState<string | null>(null);
  const [allyCommModel, setAllyCommModel] = useState<ConnectCommissionModel>(
    'PERCENTAGE_PER_CLIENT'
  );
  const [allyCommPct, setAllyCommPct] = useState<string>('10');
  const [allyCommFixed, setAllyCommFixed] = useState<string>('0');
  const [allyCommCurrency, setAllyCommCurrency] = useState<ConnectCurrency>('PYG');
  const [savingRow, setSavingRow] = useState<boolean>(false);

  // Edición inline de override de comisión por servicio/oferta
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [listCommMode, setListCommMode] = useState<
    'INHERIT' | ConnectCommissionModel
  >('INHERIT');
  const [listCommPct, setListCommPct] = useState<string>('10');
  const [listCommFixed, setListCommFixed] = useState<string>('0');

  const fetchAnalytics = useCallback(
    async (opts?: {
      appendAllies?: boolean;
      appendListings?: boolean;
      nextAlliesOffset?: number;
      nextListingsOffset?: number;
    }) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const effAlliesOffset = opts?.nextAlliesOffset ?? alliesOffset;
        const effListingsOffset = opts?.nextListingsOffset ?? listingsOffset;

        const qs = new URLSearchParams();
        qs.set('days', daysWindow);
        if (kindFilter !== 'ALL') qs.set('kind', kindFilter);
        if (allyFilter) qs.set('allyId', allyFilter);
        if (modelFilter !== 'ALL') qs.set('commissionModel', modelFilter);
        qs.set('alliesLimit', String(alliesLimit));
        qs.set('alliesOffset', String(effAlliesOffset));
        qs.set('listingsLimit', String(listingsLimit));
        qs.set('listingsOffset', String(effListingsOffset));
        const parsedUsd = Number(usdRateInput);
        if (Number.isFinite(parsedUsd) && parsedUsd >= 1000 && parsedUsd <= 50000) {
          qs.set('usdRate', String(Math.round(parsedUsd)));
        }

        const res = await fetch(`/api/v1/connect/admin/analytics?${qs.toString()}`, {
          headers: adminHeaders,
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          analytics?: ConnectAdminAnalyticsDto;
        };
        if (!res.ok || !json.ok || !json.analytics) {
          throw new Error(json.error ?? 'No se pudieron cargar las métricas de auditoría.');
        }
        const incoming = json.analytics;
        setAnalytics((prev) => {
          if (!prev || (!opts?.appendAllies && !opts?.appendListings)) {
            return incoming;
          }
          return {
            ...incoming,
            allies: opts.appendAllies
              ? [
                  ...prev.allies,
                  ...incoming.allies.filter(
                    (a) => !prev.allies.some((p) => p.allyId === a.allyId)
                  ),
                ]
              : incoming.allies,
            listings: opts.appendListings
              ? [
                  ...prev.listings,
                  ...incoming.listings.filter(
                    (l) => !prev.listings.some((p) => p.listingId === l.listingId)
                  ),
                ]
              : incoming.listings,
          };
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Error inesperado al cargar análisis de auditoría.'
        );
      } finally {
        setLoading(false);
      }
    },
    [
      adminHeaders,
      daysWindow,
      kindFilter,
      allyFilter,
      modelFilter,
      usdRateInput,
      alliesLimit,
      alliesOffset,
      listingsLimit,
      listingsOffset,
    ]
  );

  const fetchAuditLog = useCallback(
    async (opts?: { append?: boolean; nextOffset?: number }) => {
      setLogLoading(true);
      try {
        const effOffset = opts?.nextOffset ?? logOffset;
        const qs = new URLSearchParams();
        qs.set('limit', String(logLimit));
        qs.set('offset', String(effOffset));
        if (tableSearch.trim()) qs.set('search', tableSearch.trim());
        const res = await fetch(`/api/v1/connect/admin/audit?${qs.toString()}`, {
          headers: adminHeaders,
          cache: 'no-store',
        });
        const json = (await res.json()) as {
          ok?: boolean;
          entries?: ConnectAdminAuditEntryDto[];
          pagination?: ConnectAdminPaginationDto;
        };
        if (res.ok && json.ok && json.entries) {
          setLogItems((prev) =>
            opts?.append
              ? [
                  ...prev,
                  ...json.entries!.filter(
                    (e) => !prev.some((p) => p.auditId === e.auditId)
                  ),
                ]
              : json.entries!
          );
          if (json.pagination) setLogPagination(json.pagination);
        }
      } finally {
        setLogLoading(false);
      }
    },
    [adminHeaders, logLimit, logOffset, tableSearch]
  );

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    if (subTab === 'LOG') {
      void fetchAuditLog();
    }
  }, [subTab, fetchAuditLog]);

  const startInlineEditAlly = (row: ConnectAnalyticsAllyRowDto) => {
    setEditingAllyId(row.allyId);
    setAllyCommModel(row.commissionModel);
    setAllyCommPct(String(row.commissionPct));
    setAllyCommFixed(String(row.commissionFixedAmount));
    setAllyCommCurrency(row.commissionCurrency);
  };

  const saveInlineAllyCommission = async (allyId: string) => {
    setSavingRow(true);
    try {
      const res = await fetch(`/api/v1/connect/admin/allies/${allyId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...adminHeaders,
        },
        body: JSON.stringify({
          commissionModel: allyCommModel,
          commissionPct: Number(allyCommPct || 0),
          commissionFixedAmount: Math.trunc(Number(allyCommFixed || 0)),
          commissionCurrency: allyCommCurrency,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'No se pudo actualizar la comisión del aliado.');
      }
      setEditingAllyId(null);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Comisión actualizada',
        mensaje: 'El esquema comercial por cliente atendido fue guardado.',
      });
      await Promise.all([fetchAnalytics(), onCommissionUpdated()]);
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al guardar comisión',
        mensaje: err instanceof Error ? err.message : 'Error inesperado.',
      });
    } finally {
      setSavingRow(false);
    }
  };

  const startInlineEditListing = (row: ConnectAnalyticsListingRowDto) => {
    setEditingListingId(row.listingId);
    if (row.effectiveCommission.isInherited) {
      setListCommMode('INHERIT');
    } else {
      setListCommMode(row.effectiveCommission.model);
    }
    setListCommPct(String(row.effectiveCommission.pct));
    setListCommFixed(String(row.effectiveCommission.fixedAmount));
  };

  const saveInlineListingCommission = async (listingId: string) => {
    setSavingRow(true);
    try {
      const payload =
        listCommMode === 'INHERIT'
          ? {
              commissionModel: null,
              commissionPct: null,
              commissionFixedAmount: null,
            }
          : {
              commissionModel: listCommMode,
              commissionPct: Number(listCommPct || 0),
              commissionFixedAmount: Math.trunc(Number(listCommFixed || 0)),
            };

      const res = await fetch(`/api/v1/connect/admin/listings/${listingId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...adminHeaders,
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'No se pudo actualizar la comisión de la oferta.');
      }
      setEditingListingId(null);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Acuerdo del servicio guardado',
        mensaje:
          listCommMode === 'INHERIT'
            ? 'La oferta volvió a heredar la comisión del aliado.'
            : 'Se aplicó una comisión específica para esta oferta.',
      });
      await Promise.all([fetchAnalytics(), onCommissionUpdated()]);
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al guardar oferta',
        mensaje: err instanceof Error ? err.message : 'Error inesperado.',
      });
    } finally {
      setSavingRow(false);
    }
  };

  const toggleAllySort = (key: AllySortKey) => {
    setAllySort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'displayName' ? 'asc' : 'desc' }
    );
  };

  const toggleListingSort = (key: ListingSortKey) => {
    setListingSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: key === 'title' ? 'asc' : 'desc' }
    );
  };

  const sortedAllies = useMemo(() => {
    if (!analytics) return [];
    const q = tableSearch.trim().toLowerCase();
    const filtered = analytics.allies.filter(
      (a) =>
        !q ||
        a.displayName.toLowerCase().includes(q) ||
        a.city.toLowerCase().includes(q)
    );
    return [...filtered].sort((a, b) => {
      const mul = allySort.dir === 'asc' ? 1 : -1;
      if (allySort.key === 'displayName') {
        return mul * a.displayName.localeCompare(b.displayName);
      }
      return mul * ((a[allySort.key] as number) - (b[allySort.key] as number));
    });
  }, [analytics, tableSearch, allySort]);

  const sortedListings = useMemo(() => {
    if (!analytics) return [];
    const q = tableSearch.trim().toLowerCase();
    const filtered = analytics.listings.filter(
      (l) =>
        !q ||
        l.title.toLowerCase().includes(q) ||
        l.allyDisplayName.toLowerCase().includes(q) ||
        l.natureLabel.toLowerCase().includes(q)
    );
    return [...filtered].sort((a, b) => {
      const mul = listingSort.dir === 'asc' ? 1 : -1;
      if (listingSort.key === 'title') {
        return mul * a.title.localeCompare(b.title);
      }
      return mul * ((a[listingSort.key] as number) - (b[listingSort.key] as number));
    });
  }, [analytics, tableSearch, listingSort]);

  const filteredLog = logItems;

  const allyChartRows = useMemo(() => {
    if (!analytics) return [];
    const source = analytics.topAlliesChart ?? analytics.allies;
    const rows = [...source].sort((a, b) => {
      if (chartMetric === 'VERIFIED') return b.verifiedCount - a.verifiedCount;
      if (chartMetric === 'RATE') return b.confirmationRatePct - a.confirmationRatePct;
      return b.confirmedRevenuePyg - a.confirmedRevenuePyg;
    });
    return rows.slice(0, 8);
  }, [analytics, chartMetric]);

  const maxChartValue = useMemo(() => {
    if (allyChartRows.length === 0) return 1;
    const vals = allyChartRows.map((r) =>
      chartMetric === 'VERIFIED'
        ? r.verifiedCount
        : chartMetric === 'RATE'
          ? r.confirmationRatePct
          : r.confirmedRevenuePyg
    );
    return Math.max(1, ...vals);
  }, [allyChartRows, chartMetric]);

  const handleExportCsv = () => {
    if (!analytics) return;
    const rows: string[] = [];
    if (subTab === 'LISTINGS') {
      rows.push(
        [
          'Servicio/Espacio',
          'Tipo',
          'Aliado',
          'Tarifa Base',
          'Origen Comisión',
          'Acuerdo',
          'Contactos',
          'Confirmados',
          'Pendientes',
          'Comisión/Cliente (Gs.)',
          'Ingresos Confirmados (Gs.)',
        ]
          .map(csvEscape)
          .join(',')
      );
      sortedListings.forEach((l) => {
        rows.push(
          [
            l.title,
            l.listingKind,
            l.allyDisplayName,
            formatConnectPrice(l.priceAmount, l.currency, l.priceUnit),
            l.effectiveCommission.isInherited ? 'Heredada' : 'Acuerdo propio',
            formatCommissionRuleShort(l.effectiveCommission),
            l.contactsCount,
            l.verifiedCount,
            l.pendingCount,
            l.unitCommissionPyg,
            l.confirmedRevenuePyg,
          ]
            .map(csvEscape)
            .join(',')
        );
      });
    } else {
      rows.push(
        [
          'Aliado',
          'Ciudad',
          'Esquema Comisión',
          'Ofertas',
          'Contactos',
          'Confirmados',
          'Pendientes',
          'Tasa (%)',
          'Ingresos Confirmados (Gs.)',
          'Pendiente por Confirmar (Gs.)',
          'Participación (%)',
        ]
          .map(csvEscape)
          .join(',')
      );
      sortedAllies.forEach((a) => {
        rows.push(
          [
            a.displayName,
            a.city,
            formatCommissionRuleShort({
              model: a.commissionModel,
              pct: a.commissionPct,
              fixedAmount: a.commissionFixedAmount,
              currency: a.commissionCurrency,
            }),
            a.listingsCount,
            a.contactsCount,
            a.verifiedCount,
            a.pendingCount,
            a.confirmationRatePct,
            a.confirmedRevenuePyg,
            a.pendingRevenuePyg,
            a.revenueSharePct,
          ]
            .map(csvEscape)
            .join(',')
        );
      });
    }

    const blob = new Blob([`\uFEFF${rows.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitto-connect-auditoria-${subTab.toLowerCase()}-${daysWindow}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const timeline = analytics?.timeline ?? [];
  const timelineMaxVerified = Math.max(
    1,
    ...timeline.map((t) => t.verifiedCount + t.pendingCount)
  );
  const timelineMaxRevenue = Math.max(
    1,
    ...timeline.map((t) => t.confirmedRevenuePyg)
  );

  const kindTotalRev =
    (analytics?.byKind.SERVICE.revenuePyg ?? 0) +
    (analytics?.byKind.SPACE.revenuePyg ?? 0);
  const serviceSharePct =
    kindTotalRev > 0
      ? Math.round(((analytics?.byKind.SERVICE.revenuePyg ?? 0) / kindTotalRev) * 100)
      : 0;
  const spaceSharePct = kindTotalRev > 0 ? 100 - serviceSharePct : 0;

  return (
    <div className="space-y-4">
      {/* Barra de filtros estratégicos */}
      <section className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Ventana temporal */}
            <div
              role="group"
              aria-label="Ventana temporal de auditoría"
              className="inline-flex rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5"
            >
              {(
                [
                  { id: '30', label: '30d' },
                  { id: '90', label: '90d' },
                  { id: '365', label: '1 año' },
                  { id: 'all', label: 'Todo' },
                ] as const
              ).map((win) => (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => setDaysWindow(win.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    daysWindow === win.id
                      ? 'bg-[#6E8B14] text-white'
                      : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  {win.label}
                </button>
              ))}
            </div>

            {/* Tipo */}
            <select
              aria-label="Filtrar por tipo de oferta"
              value={kindFilter}
              onChange={(e) =>
                setKindFilter(e.target.value as 'ALL' | ConnectListingKind)
              }
              className="h-8 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
            >
              <option value="ALL">Servicios y Espacios</option>
              <option value="SERVICE">Solo Servicios</option>
              <option value="SPACE">Solo Espacios</option>
            </select>

            {/* Esquema de comisión */}
            <select
              aria-label="Filtrar por esquema de comisión"
              value={modelFilter}
              onChange={(e) =>
                setModelFilter(e.target.value as 'ALL' | ConnectCommissionModel)
              }
              className="h-8 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
            >
              <option value="ALL">Todos los esquemas</option>
              <option value="PERCENTAGE_PER_CLIENT">% por cliente atendido</option>
              <option value="FIXED_PER_CLIENT">Fijo por cliente</option>
              <option value="HYBRID_PER_CLIENT">Híbrido (fijo + %)</option>
              <option value="NONE">Sin comisión</option>
            </select>

            {/* Filtro rápido aliado */}
            {allyFilter && (
              <button
                type="button"
                onClick={() => setAllyFilter('')}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#6E8B14] bg-[#6E8B14]/12 text-xs font-semibold text-[#495F08] dark:text-[#B4D927]"
              >
                <span>
                  Aliado:{' '}
                  {analytics?.allies.find((a) => a.allyId === allyFilter)
                    ?.displayName ?? 'Seleccionado'}
                </span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="audit-usd-rate"
              className="text-[11px] text-[var(--studio-muted)] inline-flex items-center gap-1.5"
            >
              <span>USD→Gs.</span>
              <input
                id="audit-usd-rate"
                type="number"
                min={1000}
                max={50000}
                value={usdRateInput}
                onChange={(e) => setUsdRateInput(e.target.value)}
                className="w-20 h-8 px-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs font-semibold text-[var(--studio-ink)] tabular-nums"
              />
            </label>

            <button
              type="button"
              onClick={() => void fetchAnalytics()}
              disabled={loading}
              aria-label="Actualizar métricas"
              className="h-8 px-2.5 rounded-lg border border-[var(--studio-border)] hover:border-[#6E8B14] text-xs font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!analytics}
              className="h-8 px-3 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {/* 4 KPIs ejecutivos */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
            <span>Ingresos confirmados</span>
            <DollarSign className="w-4 h-4 text-[#495F08] dark:text-[#B4D927]" />
          </div>
          <p className="text-lg sm:text-xl font-bold text-[var(--studio-ink)] tabular-nums mt-1.5">
            {formatGs(analytics?.summary.totalConfirmedRevenuePyg ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] tabular-nums mt-1">
            + {formatGs(analytics?.summary.totalPendingRevenuePyg ?? 0)} en espera
          </p>
        </div>

        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
            <span>Clientes atendidos</span>
            <Users className="w-4 h-4 text-[#495F08] dark:text-[#B4D927]" />
          </div>
          <p className="text-lg sm:text-xl font-bold text-[var(--studio-ink)] tabular-nums mt-1.5">
            {analytics?.summary.totalVerifiedClients ?? 0} confirmados
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] tabular-nums mt-1">
            {analytics?.summary.totalContacts ?? 0} contactos ·{' '}
            {analytics?.summary.globalConfirmationRatePct ?? 0}% efectividad
          </p>
        </div>

        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
            <span>Comisión promedio</span>
            <TrendingUp className="w-4 h-4 text-[#495F08] dark:text-[#B4D927]" />
          </div>
          <p className="text-lg sm:text-xl font-bold text-[var(--studio-ink)] tabular-nums mt-1.5">
            {formatGs(analytics?.summary.avgCommissionPerClientPyg ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-1">
            Por cliente atendido verificado
          </p>
        </div>

        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
            <span>Aliado líder en beneficios</span>
            <BarChart3 className="w-4 h-4 text-[#495F08] dark:text-[#B4D927]" />
          </div>
          <p className="text-sm sm:text-base font-bold text-[var(--studio-ink)] truncate mt-1.5">
            {analytics?.summary.topAllyName ?? 'Sin confirmaciones aún'}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] tabular-nums mt-1">
            {analytics?.summary.topAllyName
              ? `${formatGs(analytics.summary.topAllyRevenuePyg)} (${analytics.summary.topAllySharePct}% del total)`
              : 'Esperando primera doble confirmación'}
          </p>
        </div>
      </section>

      {/* Gráficos dinámicos */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Gráfico 1: Ranking de Aliados (interactivo) */}
        <div className="lg:col-span-7 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="sitto-h2 text-[var(--studio-ink)]">
                Beneficios por aliado y comisión acordada
              </h2>
              <p className="text-[11px] text-[var(--studio-muted)]">
                Hacé clic en un aliado para filtrar la vista completa.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5 text-[11px]">
              {(
                [
                  { id: 'REVENUE', label: 'Ingresos' },
                  { id: 'VERIFIED', label: 'Clientes' },
                  { id: 'RATE', label: 'Efectividad' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setChartMetric(m.id)}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                    chartMetric === m.id
                      ? 'bg-[#6E8B14] text-white'
                      : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {allyChartRows.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--studio-muted)]">
              No hay aliados para los filtros seleccionados.
            </p>
          ) : (
            <div className="space-y-2.5">
              {allyChartRows.map((row) => {
                const value =
                  chartMetric === 'VERIFIED'
                    ? row.verifiedCount
                    : chartMetric === 'RATE'
                      ? row.confirmationRatePct
                      : row.confirmedRevenuePyg;
                const widthPct =
                  value > 0 ? Math.max(4, Math.round((value / maxChartValue) * 100)) : 0;
                const isSelected = allyFilter === row.allyId;

                return (
                  <button
                    key={row.allyId}
                    type="button"
                    onClick={() =>
                      setAllyFilter((prev) =>
                        prev === row.allyId ? '' : row.allyId
                      )
                    }
                    className={`w-full text-left rounded-lg p-2 border transition-colors ${
                      isSelected
                        ? 'border-[#6E8B14] bg-[#6E8B14]/8'
                        : 'border-transparent hover:border-[var(--studio-border)] hover:bg-[var(--studio-canvas)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-[var(--studio-ink)] truncate">
                          {row.displayName}
                        </span>
                        <span className="text-[11px] text-[var(--studio-muted)] shrink-0">
                          {formatCommissionRuleShort({
                            model: row.commissionModel,
                            pct: row.commissionPct,
                            fixedAmount: row.commissionFixedAmount,
                            currency: row.commissionCurrency,
                          })}
                        </span>
                      </div>
                      <span className="font-semibold text-[var(--studio-ink)] tabular-nums shrink-0">
                        {chartMetric === 'VERIFIED'
                          ? `${row.verifiedCount} cliente(s)`
                          : chartMetric === 'RATE'
                            ? `${row.confirmationRatePct}%`
                            : formatGs(row.confirmedRevenuePyg)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#6E8B14] transition-all duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Gráfico 2 + 3: Evolución temporal y Composición */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="sitto-h2 text-[var(--studio-ink)]">
                Evolución de clientes e ingresos
              </h2>
              <span className="text-[11px] text-[var(--studio-muted)]">
                {daysWindow !== 'all' && Number(daysWindow) <= 90
                  ? 'Por semana'
                  : 'Por mes'}
              </span>
            </div>

            {timeline.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--studio-muted)]">
                Sin actividad de contactos o confirmaciones en esta ventana.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="h-40 flex items-end gap-1.5 pt-4 pb-1 px-1 border-b border-[var(--studio-border)]">
                  {timeline.map((bucket, idx) => {
                    const verH = Math.round(
                      (bucket.verifiedCount / timelineMaxVerified) * 100
                    );
                    const penH = Math.round(
                      (bucket.pendingCount / timelineMaxVerified) * 100
                    );
                    const revDotPct = Math.round(
                      (bucket.confirmedRevenuePyg / timelineMaxRevenue) * 100
                    );
                    const isHovered = hoveredBucketIdx === idx;

                    return (
                      <div
                        key={bucket.bucketKey}
                        onMouseEnter={() => setHoveredBucketIdx(idx)}
                        onMouseLeave={() => setHoveredBucketIdx(null)}
                        className="relative flex-1 h-full flex flex-col justify-end items-center group cursor-pointer"
                      >
                        <div className="w-full max-w-[26px] h-full flex flex-col justify-end gap-0.5">
                          {bucket.pendingCount > 0 && (
                            <div
                              className="w-full rounded-t bg-[var(--studio-border-strong)] transition-all"
                              style={{ height: `${Math.max(4, penH)}%` }}
                            />
                          )}
                          <div
                            className={`w-full rounded-t transition-all ${
                              isHovered
                                ? 'bg-[#495F08] dark:bg-[#B4D927]'
                                : 'bg-[#6E8B14]'
                            }`}
                            style={{
                              height: `${bucket.verifiedCount > 0 ? Math.max(8, verH) : 2}%`,
                              opacity: bucket.verifiedCount > 0 ? 1 : 0.25,
                            }}
                          />
                        </div>
                        <span
                          aria-hidden="true"
                          title={formatGs(bucket.confirmedRevenuePyg)}
                          className="absolute w-2 h-2 rounded-full bg-[#143D2E] dark:bg-[#B4D927] border border-[var(--studio-surface)] pointer-events-none"
                          style={{ bottom: `${Math.min(92, Math.max(4, revDotPct))}%` }}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--studio-muted)] tabular-nums">
                  <span>{timeline[0]?.label}</span>
                  <span>
                    {hoveredBucketIdx !== null && timeline[hoveredBucketIdx]
                      ? `${timeline[hoveredBucketIdx].label}: ${timeline[hoveredBucketIdx].verifiedCount} conf. · ${formatCompactGs(timeline[hoveredBucketIdx].confirmedRevenuePyg)}`
                      : 'Pasá el cursor sobre una barra para ver detalle'}
                  </span>
                  <span>{timeline[timeline.length - 1]?.label}</span>
                </div>
              </div>
            )}
          </div>

          {/* Composición por tipo y esquema */}
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3">
            <h2 className="sitto-h2 text-[var(--studio-ink)]">
              Distribución de beneficios
            </h2>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="inline-flex items-center gap-1 text-[var(--studio-ink)]">
                  <Briefcase className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927]" />
                  Servicios ({serviceSharePct}%)
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--studio-ink)]">
                  <Building2 className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
                  Espacios ({spaceSharePct}%)
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden flex">
                <div
                  className="bg-[#6E8B14] h-full transition-all"
                  style={{ width: `${serviceSharePct}%` }}
                />
                <div
                  className="bg-[#143D2E] dark:bg-[#3A404B] h-full transition-all"
                  style={{ width: `${spaceSharePct}%` }}
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--studio-border)] text-xs">
              {(analytics?.byCommissionModel ?? []).map((item) => (
                <div
                  key={item.model}
                  className="py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="text-[var(--studio-body)] truncate">
                    {item.label}{' '}
                    <span className="text-[var(--studio-muted)] tabular-nums">
                      ({item.listingsCount})
                    </span>
                  </span>
                  <span className="font-semibold text-[var(--studio-ink)] tabular-nums shrink-0">
                    {formatGs(item.revenuePyg)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Sub-navegación de tablas dinámicas + buscador */}
      <section className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <div className="p-3 border-b border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'ALLIES',
                  label: `Rentabilidad por Aliado (${analytics?.alliesPagination.totalCount ?? sortedAllies.length})`,
                },
                {
                  id: 'LISTINGS',
                  label: `Comisiones por Servicio (${analytics?.listingsPagination.totalCount ?? sortedListings.length})`,
                },
                {
                  id: 'LOG',
                  label: `Bitácora (${logPagination.totalCount || filteredLog.length})`,
                },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  subTab === t.id
                    ? 'bg-[var(--studio-active-bg)] text-[var(--studio-active-ink)]'
                    : 'text-[var(--studio-body)] hover:bg-[var(--studio-canvas)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Filtrar tabla..."
              aria-label="Filtrar tabla de auditoría"
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
            />
          </div>
        </div>

        {/* TABLA 1: RENTABILIDAD POR ALIADO */}
        {subTab === 'ALLIES' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-muted)]">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleAllySort('displayName')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Aliado</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold">Comisión pactada</th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleAllySort('contactsCount')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Contactos</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleAllySort('verifiedCount')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Confirmados</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleAllySort('confirmationRatePct')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Tasa</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleAllySort('confirmedRevenuePyg')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Ingreso confirmado</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleAllySort('pendingRevenuePyg')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Pendiente</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">Acuerdo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {sortedAllies.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-6 px-3 text-center text-[var(--studio-muted)]"
                    >
                      Sin aliados que coincidan con los filtros actuales.
                    </td>
                  </tr>
                ) : (
                  sortedAllies.map((row) => (
                    <React.Fragment key={row.allyId}>
                      <tr className="hover:bg-[var(--studio-canvas)]/60">
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-[var(--studio-ink)]">
                            {row.displayName}
                          </p>
                          <p className="text-[11px] text-[var(--studio-muted)]">
                            {row.city} · {row.listingsCount} oferta(s)
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--studio-body)] tabular-nums">
                          <span className="inline-flex items-center rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--studio-ink)]">
                            {formatCommissionRuleShort({
                              model: row.commissionModel,
                              pct: row.commissionPct,
                              fixedAmount: row.commissionFixedAmount,
                              currency: row.commissionCurrency,
                            })}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--studio-body)]">
                          {row.contactsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[var(--studio-ink)]">
                          {row.verifiedCount}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--studio-body)]">
                          {row.confirmationRatePct}%
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#495F08] dark:text-[#B4D927]">
                          {formatGs(row.confirmedRevenuePyg)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--studio-muted)]">
                          {formatGs(row.pendingRevenuePyg)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              editingAllyId === row.allyId
                                ? setEditingAllyId(null)
                                : startInlineEditAlly(row)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--studio-border)] hover:border-[#6E8B14] px-2 py-1 text-[11px] font-semibold text-[var(--studio-ink)]"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Editar</span>
                          </button>
                        </td>
                      </tr>

                      {editingAllyId === row.allyId && (
                        <tr className="bg-[var(--studio-canvas)]">
                          <td colSpan={8} className="p-3">
                            <div className="flex flex-wrap items-end gap-2.5">
                              <div>
                                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                  Esquema por cliente atendido
                                </label>
                                <select
                                  value={allyCommModel}
                                  onChange={(e) =>
                                    setAllyCommModel(
                                      e.target.value as ConnectCommissionModel
                                    )
                                  }
                                  className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                                >
                                  {(
                                    Object.keys(
                                      CONNECT_COMMISSION_MODEL_LABELS
                                    ) as ConnectCommissionModel[]
                                  ).map((m) => (
                                    <option key={m} value={m}>
                                      {CONNECT_COMMISSION_MODEL_LABELS[m]}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              {(allyCommModel === 'PERCENTAGE_PER_CLIENT' ||
                                allyCommModel === 'HYBRID_PER_CLIENT') && (
                                <div>
                                  <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                    Porcentaje (%)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={allyCommPct}
                                    onChange={(e) => setAllyCommPct(e.target.value)}
                                    className="w-24 h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                  />
                                </div>
                              )}

                              {(allyCommModel === 'FIXED_PER_CLIENT' ||
                                allyCommModel === 'HYBRID_PER_CLIENT') && (
                                <>
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                      Monto fijo / cliente
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={allyCommFixed}
                                      onChange={(e) =>
                                        setAllyCommFixed(e.target.value)
                                      }
                                      className="w-28 h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                      Moneda fijo
                                    </label>
                                    <select
                                      value={allyCommCurrency}
                                      onChange={(e) =>
                                        setAllyCommCurrency(
                                          e.target.value as ConnectCurrency
                                        )
                                      }
                                      className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                                    >
                                      <option value="PYG">PYG</option>
                                      <option value="USD">USD</option>
                                    </select>
                                  </div>
                                </>
                              )}

                              <button
                                type="button"
                                disabled={savingRow}
                                onClick={() =>
                                  void saveInlineAllyCommission(row.allyId)
                                }
                                className="h-8 px-3 rounded-md bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Guardar acuerdo</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingAllyId(null)}
                                className="h-8 px-2.5 rounded-md border border-[var(--studio-border)] text-xs text-[var(--studio-body)]"
                              >
                                Cancelar
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
            {analytics && (
              <div className="p-3 pt-0">
                <ConnectPaginationControls
                  pagination={analytics.alliesPagination}
                  loadedCount={analytics.allies.length}
                  mode={alliesPageMode}
                  onModeChange={(nextMode) => {
                    setAlliesPageMode(nextMode);
                    setAlliesOffset(0);
                  }}
                  onPageChange={(nextPage) =>
                    setAlliesOffset((nextPage - 1) * alliesLimit)
                  }
                  onLoadMore={() => {
                    const nextOff = alliesOffset + alliesLimit;
                    setAlliesOffset(nextOff);
                    void fetchAnalytics({
                      appendAllies: true,
                      nextAlliesOffset: nextOff,
                    });
                  }}
                  onLimitChange={(nextLim) => {
                    setAlliesLimit(nextLim);
                    setAlliesOffset(0);
                  }}
                  loading={loading}
                  itemLabel="aliados"
                />
              </div>
            )}
          </div>
        )}

        {/* TABLA 2: COMISIONES POR SERVICIO / OFERTA */}
        {subTab === 'LISTINGS' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-muted)]">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleListingSort('title')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Servicio / Espacio</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleListingSort('priceAmount')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Tarifa base</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold">Comisión aplicada</th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleListingSort('verifiedCount')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Confirmados</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleListingSort('unitCommissionPyg')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Comisión / cliente</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleListingSort('confirmedRevenuePyg')}
                      className="inline-flex items-center gap-1 hover:text-[var(--studio-ink)]"
                    >
                      <span>Ingreso total</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right">Ajustar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {sortedListings.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-6 px-3 text-center text-[var(--studio-muted)]"
                    >
                      No hay ofertas para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  sortedListings.map((row) => (
                    <React.Fragment key={row.listingId}>
                      <tr className="hover:bg-[var(--studio-canvas)]/60">
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-[var(--studio-ink)]">
                            {row.title}
                          </p>
                          <p className="text-[11px] text-[var(--studio-muted)]">
                            {row.allyDisplayName} ·{' '}
                            {row.listingKind === 'SPACE' ? 'Espacio' : 'Servicio'} ·{' '}
                            {row.natureLabel}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--studio-body)] whitespace-nowrap">
                          {formatConnectPrice(
                            row.priceAmount,
                            row.currency,
                            row.priceUnit
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--studio-ink)] tabular-nums">
                              {formatCommissionRuleShort(row.effectiveCommission)}
                            </span>
                            <span
                              className={`text-[10.5px] font-semibold ${
                                row.effectiveCommission.isInherited
                                  ? 'text-[var(--studio-muted)]'
                                  : 'text-[#495F08] dark:text-[#B4D927]'
                              }`}
                            >
                              {row.effectiveCommission.isInherited
                                ? 'Heredada'
                                : 'Acuerdo propio'}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[var(--studio-ink)]">
                          {row.verifiedCount}{' '}
                          <span className="font-normal text-[var(--studio-muted)]">
                            / {row.contactsCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--studio-body)] whitespace-nowrap">
                          {formatGs(row.unitCommissionPyg)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#495F08] dark:text-[#B4D927] whitespace-nowrap">
                          {formatGs(row.confirmedRevenuePyg)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              editingListingId === row.listingId
                                ? setEditingListingId(null)
                                : startInlineEditListing(row)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--studio-border)] hover:border-[#6E8B14] px-2 py-1 text-[11px] font-semibold text-[var(--studio-ink)]"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Ajustar</span>
                          </button>
                        </td>
                      </tr>

                      {editingListingId === row.listingId && (
                        <tr className="bg-[var(--studio-canvas)]">
                          <td colSpan={7} className="p-3">
                            <div className="flex flex-wrap items-end gap-2.5">
                              <div>
                                <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                  Regla para esta oferta
                                </label>
                                <select
                                  value={listCommMode}
                                  onChange={(e) =>
                                    setListCommMode(
                                      e.target.value as
                                        | 'INHERIT'
                                        | ConnectCommissionModel
                                    )
                                  }
                                  className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                                >
                                  <option value="INHERIT">
                                    Heredar acuerdo del aliado
                                  </option>
                                  {(
                                    Object.keys(
                                      CONNECT_COMMISSION_MODEL_LABELS
                                    ) as ConnectCommissionModel[]
                                  ).map((m) => (
                                    <option key={m} value={m}>
                                      {CONNECT_COMMISSION_MODEL_LABELS[m]}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              {(listCommMode === 'PERCENTAGE_PER_CLIENT' ||
                                listCommMode === 'HYBRID_PER_CLIENT') && (
                                <div>
                                  <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                    Porcentaje (%)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    step="0.5"
                                    value={listCommPct}
                                    onChange={(e) => setListCommPct(e.target.value)}
                                    className="w-24 h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                  />
                                </div>
                              )}

                              {(listCommMode === 'FIXED_PER_CLIENT' ||
                                listCommMode === 'HYBRID_PER_CLIENT') && (
                                <div>
                                  <label className="block text-[10.5px] font-semibold text-[var(--studio-muted)] mb-1">
                                    Monto fijo / cliente
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={listCommFixed}
                                    onChange={(e) =>
                                      setListCommFixed(e.target.value)
                                    }
                                    className="w-28 h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                  />
                                </div>
                              )}

                              <button
                                type="button"
                                disabled={savingRow}
                                onClick={() =>
                                  void saveInlineListingCommission(row.listingId)
                                }
                                className="h-8 px-3 rounded-md bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Guardar</span>
                              </button>

                              {!row.effectiveCommission.isInherited && (
                                <button
                                  type="button"
                                  disabled={savingRow}
                                  onClick={() => {
                                    setListCommMode('INHERIT');
                                  }}
                                  className="h-8 px-2.5 rounded-md border border-[var(--studio-border)] text-xs text-[var(--studio-ink)] inline-flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Usar regla del aliado</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => setEditingListingId(null)}
                                className="h-8 px-2.5 rounded-md border border-[var(--studio-border)] text-xs text-[var(--studio-body)]"
                              >
                                Cancelar
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
            {analytics && (
              <div className="p-3 pt-0">
                <ConnectPaginationControls
                  pagination={analytics.listingsPagination}
                  loadedCount={analytics.listings.length}
                  mode={listingsPageMode}
                  onModeChange={(nextMode) => {
                    setListingsPageMode(nextMode);
                    setListingsOffset(0);
                  }}
                  onPageChange={(nextPage) =>
                    setListingsOffset((nextPage - 1) * listingsLimit)
                  }
                  onLoadMore={() => {
                    const nextOff = listingsOffset + listingsLimit;
                    setListingsOffset(nextOff);
                    void fetchAnalytics({
                      appendListings: true,
                      nextListingsOffset: nextOff,
                    });
                  }}
                  onLimitChange={(nextLim) => {
                    setListingsLimit(nextLim);
                    setListingsOffset(0);
                  }}
                  loading={loading}
                  itemLabel="servicios y espacios"
                />
              </div>
            )}
          </div>
        )}

        {/* TABLA 3: BITÁCORA DE AUDITORÍA */}
        {subTab === 'LOG' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-muted)]">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">Fecha</th>
                  <th className="py-2.5 px-3 font-semibold">Actor</th>
                  <th className="py-2.5 px-3 font-semibold">Acción</th>
                  <th className="py-2.5 px-3 font-semibold">Entidad</th>
                  <th className="py-2.5 px-3 font-semibold">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {filteredLog.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-6 px-3 text-center text-[var(--studio-muted)]"
                    >
                      Sin eventos registrados en sc_admin_audit_log.
                    </td>
                  </tr>
                ) : (
                  filteredLog.map((ev) => (
                    <tr key={ev.auditId}>
                      <td className="py-2 px-3 tabular-nums text-[var(--studio-muted)] whitespace-nowrap">
                        {new Date(ev.createdAt).toLocaleString('es-PY')}
                      </td>
                      <td className="py-2 px-3 font-mono text-[var(--studio-ink)]">
                        {ev.actorLabel}
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-[#495F08] dark:text-[#B4D927]">
                        {ev.action}
                      </td>
                      <td className="py-2 px-3 text-[var(--studio-body)]">
                        {ev.entityType}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[var(--studio-muted)] max-w-md truncate">
                        {JSON.stringify(ev.payload)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div className="p-3 pt-0">
              <ConnectPaginationControls
                pagination={logPagination}
                loadedCount={logItems.length}
                mode={logMode}
                onModeChange={(nextMode) => {
                  setLogMode(nextMode);
                  setLogOffset(0);
                }}
                onPageChange={(nextPage) =>
                  setLogOffset((nextPage - 1) * logLimit)
                }
                onLoadMore={() => {
                  const nextOff = logOffset + logLimit;
                  setLogOffset(nextOff);
                  void fetchAuditLog({ append: true, nextOffset: nextOff });
                }}
                onLimitChange={(nextLim) => {
                  setLogLimit(nextLim);
                  setLogOffset(0);
                }}
                loading={logLoading}
                itemLabel="eventos"
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
