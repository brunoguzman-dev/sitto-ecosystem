'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Kanban,
  List,
  MessageCircle,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  CRM_DEFAULT_KANBAN_LIMIT,
  CRM_DEFAULT_PAGE_SIZE,
  buildWhatsAppCommercialUrl,
  computeOpportunityNextActivity,
  formatCrmMoney,
  groupOpportunitiesByStage,
  paginateCrmItems,
  type CrmPipelineFilterState,
} from '@/modules/crm/crm-standalone-domain';
import type { CrmOpportunityDto } from '@/modules/crm/mod03-shared';
import { useCrmContext } from './CrmContextProvider';
import {
  CRM_BTN_PRIMARY,
  CRM_BTN_SECONDARY,
  CRM_CARD,
  CRM_INPUT,
  trafficLightBadgeClass,
} from './crm-ui-styles';

type ViewMode = 'kanban' | 'list';

export function CrmPipelineView() {
  const {
    overview,
    loading,
    error,
    isLocalFallback,
    reload,
    setSelectedOppId,
    setQuickLeadOpen,
    openNewOpportunityModal,
    advanceStage,
  } = useCrmContext();

  const [viewMode, setViewMode] = useState<ViewMode>('kanban');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'OPEN' | 'WON' | 'LOST' | 'ALL'>('OPEN');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | 'PYG' | 'USD'>('ALL');
  const [lightFilter, setLightFilter] = useState<'ALL' | 'OVERDUE' | 'TODAY'>('ALL');
  const [salespersonFilter, setSalespersonFilter] = useState<number | 'ALL'>('ALL');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleCountByStage, setVisibleCountByStage] = useState<Record<number, number>>({});
  const [activeMobileStageId, setActiveMobileStageId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [serverListPaged, setServerListPaged] = useState<{
    items: CrmOpportunityDto[];
    page: number;
    totalItems: number;
    totalPages: number;
  } | null>(null);

  const filters: CrmPipelineFilterState = useMemo(
    () => ({
      search,
      status: statusFilter,
      currency: currencyFilter,
      trafficLight: lightFilter,
      salespersonId: salespersonFilter,
    }),
    [search, statusFilter, currencyFilter, lightFilter, salespersonFilter]
  );

  const activeFilterCount =
    (statusFilter !== 'OPEN' ? 1 : 0) +
    (currencyFilter !== 'ALL' ? 1 : 0) +
    (lightFilter !== 'ALL' ? 1 : 0) +
    (salespersonFilter !== 'ALL' ? 1 : 0);

  const bpPhoneById = useMemo(
    () =>
      new Map<number, string | null>(
        (overview?.businessPartners ?? []).map((b) => [b.bpId, b.phone ?? null])
      ),
    [overview?.businessPartners]
  );

  useEffect(() => {
    let active = true;
    if (
      viewMode !== 'list' ||
      isLocalFallback ||
      !overview ||
      currencyFilter !== 'ALL' ||
      lightFilter !== 'ALL'
    ) {
      setServerListPaged(null);
      return;
    }
    const params = new URLSearchParams({
      oppType: 'SALES',
      page: String(page),
      pageSize: String(CRM_DEFAULT_PAGE_SIZE),
    });
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (salespersonFilter !== 'ALL') params.set('salespersonId', String(salespersonFilter));
    if (search.trim()) params.set('search', search.trim());

    void sittoErpFetch<{
      opportunities: CrmOpportunityDto[];
      totalCount: number;
      page: number;
      totalPages: number;
    }>(`/api/v1/crm/opportunities?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        setServerListPaged({
          items: res.opportunities ?? [],
          page: res.page ?? page,
          totalItems: res.totalCount ?? 0,
          totalPages: Math.max(1, res.totalPages ?? 1),
        });
      })
      .catch(() => {
        if (active) setServerListPaged(null);
      });
    return () => {
      active = false;
    };
  }, [
    viewMode,
    isLocalFallback,
    overview,
    page,
    statusFilter,
    salespersonFilter,
    search,
    currencyFilter,
    lightFilter,
  ]);

  const columns = useMemo(() => {
    if (!overview) return [];
    return groupOpportunitiesByStage(
      overview.opportunities,
      overview.catalogs.stages,
      filters,
      visibleCountByStage,
      CRM_DEFAULT_KANBAN_LIMIT,
      overview.activities
    );
  }, [overview, filters, visibleCountByStage]);

  const allFilteredOpps = useMemo(() => columns.flatMap((c) => c.items), [columns]);
  const localPagedList = useMemo(
    () => paginateCrmItems(allFilteredOpps, page, CRM_DEFAULT_PAGE_SIZE),
    [allFilteredOpps, page]
  );
  const pagedList = serverListPaged ?? localPagedList;

  const totals = useMemo(() => {
    const potential = allFilteredOpps.reduce(
      (sum, o) => sum + (Number(o.potentialAmtLc || o.potentialAmtDoc) || 0),
      0
    );
    const weighted = allFilteredOpps.reduce(
      (sum, o) => sum + (Number(o.weightedAmtLc || o.weightedAmtDoc) || 0),
      0
    );
    return { potential, weighted, count: allFilteredOpps.length };
  }, [allFilteredOpps]);

  const mobileColumn = useMemo(() => {
    if (columns.length === 0) return null;
    if (activeMobileStageId !== null) {
      const found = columns.find((c) => c.stage.stageDefId === activeMobileStageId);
      if (found) return found;
    }
    return columns[0];
  }, [columns, activeMobileStageId]);

  const salesStages = useMemo(
    () =>
      (overview?.catalogs.stages ?? [])
        .filter((s) => s.isSalesStage && !s.isCancelled)
        .sort((a, b) => a.stageNum - b.stageNum),
    [overview]
  );

  if (loading && !overview) {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true">
        <div className="h-9 w-56 rounded-[8px] bg-[var(--studio-elevated)]" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className={`${CRM_CARD} h-64`} />
          ))}
        </div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className={`${CRM_CARD} p-6 space-y-3 max-w-lg`}>
        <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">Pipeline comercial</h1>
        <p className="text-[13.5px] text-[var(--studio-body)]">{error}</p>
        <button type="button" onClick={() => void reload()} className={CRM_BTN_PRIMARY}>
          Reintentar
        </button>
      </div>
    );
  }

  const showMoreForStage = (stageDefId: number) => {
    setVisibleCountByStage((prev) => ({
      ...prev,
      [stageDefId]: (prev[stageDefId] ?? CRM_DEFAULT_KANBAN_LIMIT) + CRM_DEFAULT_KANBAN_LIMIT,
    }));
  };

  return (
    <div className="space-y-4">
      {/* Encabezado limpio sin eyebrow */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
        <div className="space-y-1">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
            Pipeline comercial
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[var(--studio-muted)] tabular-nums">
            <span>{viewMode === 'list' && serverListPaged ? pagedList.totalItems : totals.count} oportunidades</span>
            <span>Total: {formatCrmMoney(totals.potential, 'PYG')}</span>
            <span>Ponderado: {formatCrmMoney(totals.weighted, 'PYG')}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openNewOpportunityModal(null)}
            className={CRM_BTN_SECONDARY}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Oportunidad</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickLeadOpen(true)}
            className={CRM_BTN_PRIMARY}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Prospecto</span>
          </button>
        </div>
      </div>

      {/* Toolbar en 1 línea (UX-04) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Buscar oportunidad o cliente..."
            aria-label="Buscar oportunidades"
            className={`${CRM_INPUT} pl-9`}
          />
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          className={`${CRM_BTN_SECONDARY} shrink-0 min-h-[40px]`}
          aria-label="Abrir filtros"
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">Filtros</span>
          {activeFilterCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#6E8B14] text-white text-[11px] font-bold tabular-nums leading-none">
              {activeFilterCount}
            </span>
          )}
        </button>

        <div
          className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5 shrink-0"
          role="group"
          aria-label="Cambiar vista"
        >
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            aria-pressed={viewMode === 'kanban'}
            aria-label="Vista Kanban"
            className={`min-h-[34px] min-w-[34px] px-2.5 rounded-[7px] inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
              viewMode === 'kanban'
                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Kanban</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            aria-label="Vista Lista"
            className={`min-h-[34px] min-w-[34px] px-2.5 rounded-[7px] inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
              viewMode === 'list'
                ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Lista</span>
          </button>
        </div>
      </div>

      {/* Vista Kanban */}
      {viewMode === 'kanban' && overview && (
        <>
          {/* Móvil (<768px): chips deslizables + tarjetas táctiles */}
          <div className="md:hidden space-y-3">
            <div className="flex gap-2 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 -mx-1 px-1">
              {columns.map((col) => {
                const isSelected = mobileColumn?.stage.stageDefId === col.stage.stageDefId;
                return (
                  <button
                    key={col.stage.stageDefId}
                    type="button"
                    onClick={() => setActiveMobileStageId(col.stage.stageDefId)}
                    className={`shrink-0 snap-start min-h-[40px] px-3.5 rounded-full border text-[12.5px] font-semibold whitespace-nowrap tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                        : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
                    }`}
                  >
                    {col.stage.name} ({col.totalCount})
                  </button>
                );
              })}
            </div>

            {mobileColumn && (
              <div className="space-y-2.5">
                <div className="text-[12.5px] font-semibold text-[var(--studio-muted)] tabular-nums">
                  Total etapa: {formatCrmMoney(mobileColumn.potentialTotalLc, 'PYG')}
                </div>
                {mobileColumn.visibleItems.length === 0 ? (
                  <div className={`${CRM_CARD} p-6 text-center text-[13px] text-[var(--studio-muted)]`}>
                    Sin oportunidades en esta etapa.
                  </div>
                ) : (
                  mobileColumn.visibleItems.map((opp) => {
                    const nextAct = computeOpportunityNextActivity(opp, overview.activities);
                    return (
                      <article
                        key={opp.oppId}
                        className={`${CRM_CARD} p-4 space-y-2.5`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedOppId(opp.oppId)}
                          className="w-full text-left space-y-1.5 cursor-pointer min-h-[44px] rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-[14.5px] font-semibold text-[var(--studio-ink)] leading-snug">
                              {opp.name}
                            </div>
                            <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums shrink-0 pt-0.5">
                              {Math.round(Number(opp.closingPct))}%
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[12.5px]">
                            <span className="text-[var(--studio-muted)] truncate">{opp.bpName}</span>
                            <span className="font-bold tabular-nums text-[var(--studio-ink)] shrink-0">
                              {formatCrmMoney(opp.potentialAmtDoc, opp.currencyCode)}
                            </span>
                          </div>
                        </button>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]/70">
                          <div className="inline-flex items-center gap-1.5 min-w-0">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold tabular-nums ${trafficLightBadgeClass(
                                nextAct.trafficLight
                              )}`}
                            >
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              <span>{nextAct.label}</span>
                            </span>
                            {(() => {
                              const waUrl = buildWhatsAppCommercialUrl(bpPhoneById.get(opp.bpId));
                              if (!waUrl) return null;
                              return (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`WhatsApp a ${opp.bpName}`}
                                  className="min-w-[32px] min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center text-[#495F08] dark:text-[#B4D927] hover:border-[#6E8B14]"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                </a>
                              );
                            })()}
                          </div>
                          {opp.status === 'OPEN' && salesStages.length > 1 && (
                            <select
                              aria-label={`Mover etapa de ${opp.name}`}
                              value={opp.currentStageDefId ?? ''}
                              onChange={(e) => {
                                const nextId = Number(e.target.value);
                                if (nextId > 0 && nextId !== opp.currentStageDefId) {
                                  void advanceStage(opp.oppId, nextId);
                                }
                              }}
                              className="min-h-[40px] max-w-[155px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-1 text-[16px] sm:text-[12px] font-medium text-[var(--studio-ink)] cursor-pointer focus:outline-none focus:border-[#6E8B14]"
                            >
                              {salesStages.map((st) => (
                                <option key={st.stageDefId} value={st.stageDefId}>
                                  {st.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
                {mobileColumn.hasMore && (
                  <button
                    type="button"
                    onClick={() => showMoreForStage(mobileColumn.stage.stageDefId)}
                    className={`${CRM_BTN_SECONDARY} w-full`}
                  >
                    Mostrar más ({mobileColumn.items.length - mobileColumn.visibleItems.length})
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Desktop (>=768px): columnas Kanban paginadas (8 iniciales) */}
          <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 items-start">
            {columns.map((col) => (
              <section
                key={col.stage.stageDefId}
                aria-label={col.stage.name}
                className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/45 p-3 space-y-2.5 min-h-[260px]"
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="min-w-0">
                    <h2 className="text-[13.5px] font-bold text-[var(--studio-ink)] truncate">
                      {col.stage.name}
                    </h2>
                    <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                      {formatCrmMoney(col.potentialTotalLc, 'PYG')}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] font-bold tabular-nums text-[var(--studio-ink)]">
                    {col.totalCount}
                  </span>
                </div>

                <div className="space-y-2">
                  {col.visibleItems.length === 0 ? (
                    <div className="rounded-[11px] border border-dashed border-[var(--studio-border)] p-4 text-center text-[12px] text-[var(--studio-muted)]">
                      Sin oportunidades
                    </div>
                  ) : (
                    col.visibleItems.map((opp) => {
                      const nextAct = computeOpportunityNextActivity(opp, overview.activities);
                      return (
                        <article
                          key={opp.oppId}
                          className={`${CRM_CARD} p-3.5 space-y-2 hover:border-[#6E8B14]/65 transition-colors`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedOppId(opp.oppId)}
                            className="w-full text-left space-y-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40 rounded-[6px]"
                          >
                            <div className="text-[13.5px] font-semibold text-[var(--studio-ink)] leading-snug line-clamp-2">
                              {opp.name}
                            </div>
                            <div className="text-[12px] text-[var(--studio-muted)] truncate">
                              {opp.bpName}
                            </div>
                            <div className="text-[14px] font-bold tabular-nums text-[var(--studio-ink)] pt-0.5">
                              {formatCrmMoney(opp.potentialAmtDoc, opp.currencyCode)}
                            </div>
                          </button>

                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--studio-border)]/70">
                            <div className="inline-flex items-center gap-1 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums ${trafficLightBadgeClass(
                                  nextAct.trafficLight
                                )}`}
                              >
                                <Clock className="w-3 h-3" aria-hidden="true" />
                                <span>{nextAct.label}</span>
                              </span>
                              {(() => {
                                const waUrl = buildWhatsAppCommercialUrl(bpPhoneById.get(opp.bpId));
                                if (!waUrl) return null;
                                return (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    aria-label={`WhatsApp a ${opp.bpName}`}
                                    className="w-6 h-6 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center text-[#495F08] dark:text-[#B4D927] hover:border-[#6E8B14]"
                                  >
                                    <MessageCircle className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                );
                              })()}
                            </div>
                            {opp.status === 'OPEN' && salesStages.length > 1 && (
                              <select
                                aria-label={`Mover etapa de ${opp.name}`}
                                value={opp.currentStageDefId ?? ''}
                                onChange={(e) => {
                                  const nextId = Number(e.target.value);
                                  if (nextId > 0 && nextId !== opp.currentStageDefId) {
                                    void advanceStage(opp.oppId, nextId);
                                  }
                                }}
                                className="max-w-[105px] rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-1.5 py-0.5 text-[16px] sm:text-[11px] text-[var(--studio-body)] cursor-pointer focus:outline-none focus:border-[#6E8B14]"
                              >
                                {salesStages.map((st) => (
                                  <option key={st.stageDefId} value={st.stageDefId}>
                                    {st.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                {col.hasMore && (
                  <button
                    type="button"
                    onClick={() => showMoreForStage(col.stage.stageDefId)}
                    className={`${CRM_BTN_SECONDARY} w-full min-h-[34px] text-[12px]`}
                  >
                    Mostrar más ({col.items.length - col.visibleItems.length})
                  </button>
                )}
              </section>
            ))}
          </div>
        </>
      )}

      {/* Vista Lista / Tabla paginada (20 filas) */}
      {viewMode === 'list' && overview && (
        <div className="space-y-3">
          {/* Móvil (<768px): tarjetas de 3 líneas */}
          <div className="md:hidden space-y-2.5">
            {pagedList.items.length === 0 ? (
              <div className={`${CRM_CARD} p-6 text-center text-[13px] text-[var(--studio-muted)]`}>
                No hay oportunidades que coincidan con tus filtros.
              </div>
            ) : (
              pagedList.items.map((opp) => {
                const nextAct = computeOpportunityNextActivity(opp, overview.activities);
                const stageName =
                  salesStages.find((s) => s.stageDefId === opp.currentStageDefId)?.name ?? 'Sin etapa';
                return (
                  <button
                    key={opp.oppId}
                    type="button"
                    onClick={() => setSelectedOppId(opp.oppId)}
                    className={`${CRM_CARD} w-full text-left p-4 space-y-1.5 cursor-pointer`}
                  >
                    <div className="text-[14px] font-semibold text-[var(--studio-ink)] truncate">
                      {opp.name}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="text-[var(--studio-muted)] truncate">{opp.bpName}</span>
                      <span className="font-bold tabular-nums text-[var(--studio-ink)] shrink-0">
                        {formatCrmMoney(opp.potentialAmtDoc, opp.currencyCode)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="text-[var(--studio-body)]">{stageName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full border font-semibold tabular-nums ${trafficLightBadgeClass(
                          nextAct.trafficLight
                        )}`}
                      >
                        {nextAct.label}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Desktop (>=768px): tabla limpia */}
          <div className={`hidden md:block ${CRM_CARD} overflow-x-auto`}>
            <table className="w-full text-[13px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)] text-[12px]">
                  <th className="py-3 px-4 font-semibold">Oportunidad</th>
                  <th className="py-3 px-4 font-semibold">Cliente</th>
                  <th className="py-3 px-4 font-semibold">Etapa</th>
                  <th className="py-3 px-4 font-semibold text-right">Monto</th>
                  <th className="py-3 px-4 font-semibold">Cierre est.</th>
                  <th className="py-3 px-4 font-semibold">Seguimiento</th>
                </tr>
              </thead>
              <tbody>
                {pagedList.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[var(--studio-muted)]">
                      No hay oportunidades que coincidan con tus filtros.
                    </td>
                  </tr>
                ) : (
                  pagedList.items.map((opp) => {
                    const nextAct = computeOpportunityNextActivity(opp, overview.activities);
                    const stageName =
                      salesStages.find((s) => s.stageDefId === opp.currentStageDefId)?.name ??
                      'Sin etapa';
                    return (
                      <tr
                        key={opp.oppId}
                        tabIndex={0}
                        role="button"
                        onClick={() => setSelectedOppId(opp.oppId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedOppId(opp.oppId);
                          }
                        }}
                        className="border-b border-[var(--studio-border)]/70 last:border-b-0 hover:bg-[var(--studio-elevated)]/60 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6E8B14]"
                      >
                        <td className="py-3 px-4 font-semibold text-[var(--studio-ink)]">
                          {opp.name}
                        </td>
                        <td className="py-3 px-4 text-[var(--studio-body)]">{opp.bpName}</td>
                        <td className="py-3 px-4 text-[var(--studio-body)]">{stageName}</td>
                        <td className="py-3 px-4 text-right font-bold tabular-nums text-[var(--studio-ink)] whitespace-nowrap">
                          {formatCrmMoney(opp.potentialAmtDoc, opp.currencyCode)}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-[var(--studio-muted)] whitespace-nowrap">
                          {opp.predictedClosingDate}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11.5px] font-semibold tabular-nums ${trafficLightBadgeClass(
                              nextAct.trafficLight
                            )}`}
                          >
                            {nextAct.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {pagedList.totalPages > 1 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[var(--studio-muted)] tabular-nums">
              <span>
                Página {pagedList.page} de {pagedList.totalPages} ({pagedList.totalItems} registros)
              </span>
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={pagedList.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={CRM_BTN_SECONDARY}
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  disabled={pagedList.page >= pagedList.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className={CRM_BTN_SECONDARY}
                >
                  <span>Siguiente</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Sheet / Modal de Filtros (UX-04) */}
      {filtersOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Filtros del pipeline"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setFiltersOpen(false);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4">
            <div
              aria-hidden="true"
              className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
            />
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Filtros</h2>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label="Cerrar filtros"
                className="min-w-[40px] min-h-[40px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="crm-f-status" className="block text-[12px] font-semibold text-[var(--studio-body)] mb-1">
                  Estado
                </label>
                <select
                  id="crm-f-status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as 'OPEN' | 'WON' | 'LOST' | 'ALL');
                    setPage(1);
                  }}
                  className={CRM_INPUT}
                >
                  <option value="OPEN">Abiertas</option>
                  <option value="WON">Ganadas</option>
                  <option value="LOST">Perdidas</option>
                  <option value="ALL">Todas</option>
                </select>
              </div>
              <div>
                <label htmlFor="crm-f-currency" className="block text-[12px] font-semibold text-[var(--studio-body)] mb-1">
                  Moneda
                </label>
                <select
                  id="crm-f-currency"
                  value={currencyFilter}
                  onChange={(e) => {
                    setCurrencyFilter(e.target.value as 'ALL' | 'PYG' | 'USD');
                    setPage(1);
                  }}
                  className={CRM_INPUT}
                >
                  <option value="ALL">Todas</option>
                  <option value="PYG">Guaraníes (Gs.)</option>
                  <option value="USD">Dólares (USD)</option>
                </select>
              </div>
              {(overview?.teamMembers ?? []).length > 0 && (
                <div>
                  <label htmlFor="crm-f-salesperson" className="block text-[12px] font-semibold text-[var(--studio-body)] mb-1">
                    Vendedor asignado
                  </label>
                  <select
                    id="crm-f-salesperson"
                    value={salespersonFilter === 'ALL' ? 'ALL' : String(salespersonFilter)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setSalespersonFilter(v === 'ALL' ? 'ALL' : Number(v));
                      setPage(1);
                    }}
                    className={CRM_INPUT}
                  >
                    <option value="ALL">Todo el equipo</option>
                    {(overview?.teamMembers ?? []).map((tm) => (
                      <option key={tm.userId} value={tm.userId}>
                        {tm.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="crm-f-light" className="block text-[12px] font-semibold text-[var(--studio-body)] mb-1">
                  Seguimiento
                </label>
                <select
                  id="crm-f-light"
                  value={lightFilter}
                  onChange={(e) => {
                    setLightFilter(e.target.value as 'ALL' | 'OVERDUE' | 'TODAY');
                    setPage(1);
                  }}
                  className={CRM_INPUT}
                >
                  <option value="ALL">Cualquiera</option>
                  <option value="OVERDUE">Con actividad vencida</option>
                  <option value="TODAY">Para hoy</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]">
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('OPEN');
                  setCurrencyFilter('ALL');
                  setLightFilter('ALL');
                  setSalespersonFilter('ALL');
                  setPage(1);
                }}
                className={CRM_BTN_SECONDARY}
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className={CRM_BTN_PRIMARY}
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
