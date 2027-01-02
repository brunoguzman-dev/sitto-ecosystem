'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import { formatCrmMoney } from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_SECONDARY, CRM_CARD, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

interface CrmSqlReportResponse {
  summary?: {
    totalCount: number;
    openCount: number;
    wonCount: number;
    lostCount: number;
    winRatePct: string;
    avgTicketLc: string;
    avgClosingDays: number;
    wonPotentialLc: string;
    totalOpenPotentialLc: string;
    totalOpenWeightedLc: string;
  };
  stages?: Array<{
    stageName: string;
    stageNum: number;
    count: number;
    potentialLc: string;
    weightedLc: string;
    sharePct: string;
  }>;
  monthlyForecast?: Array<{
    month: string;
    count: number;
    potentialLc: string;
    weightedLc: string;
  }>;
  byInfoSource?: Array<{
    sourceName: string;
    count: number;
    wonCount: number;
  }>;
  bySalesperson?: Array<{
    salespersonId: number | null;
    salespersonName: string;
    totalCount: number;
    openCount: number;
    wonCount: number;
    lostCount: number;
    potentialLc: string;
    weightedLc: string;
    winRatePct: string;
  }>;
}

export function CrmInsightsView() {
  const { overview, loading, isLocalFallback } = useCrmContext();
  const [salespersonId, setSalespersonId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [rateMode, setRateMode] = useState<'HISTORICAL' | 'CURRENT'>('HISTORICAL');
  const [sqlReport, setSqlReport] = useState<CrmSqlReportResponse | null>(null);
  const [fetchingReport, setFetchingReport] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!overview) return;
    let active = true;
    if (isLocalFallback) {
      setSqlReport(null);
      return;
    }
    setFetchingReport(true);
    void sittoErpFetch<CrmSqlReportResponse>('/api/v1/crm/reports/PIPELINE', {
      method: 'POST',
      body: JSON.stringify({
        oppType: 'SALES',
        rateMode,
        ...(salespersonId ? { salespersonId: Number(salespersonId) } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      }),
    })
      .then((res) => {
        if (active) setSqlReport(res);
      })
      .catch(() => {
        if (active) setSqlReport(null);
      })
      .finally(() => {
        if (active) setFetchingReport(false);
      });
    return () => {
      active = false;
    };
  }, [dateFrom, dateTo, isLocalFallback, overview, rateMode, refreshTick, salespersonId]);

  const fallbackStats = useMemo(() => {
    const teamMap = new Map<number, string>(
      (overview?.teamMembers ?? []).map((t) => [t.userId, t.fullName])
    );
    const opps = (overview?.opportunities ?? []).filter((o) => {
      if (o.oppType !== 'SALES') return false;
      if (salespersonId && o.salespersonId !== Number(salespersonId)) return false;
      if (dateFrom && o.startDate < dateFrom) return false;
      if (dateTo && o.startDate > dateTo) return false;
      return true;
    });
    const open = opps.filter((o) => o.status === 'OPEN');
    const won = opps.filter((o) => o.status === 'WON');
    const lost = opps.filter((o) => o.status === 'LOST');

    const activePotential = open.reduce((s, o) => s + (Number(o.potentialAmtLc) || 0), 0);
    const activeWeighted = open.reduce((s, o) => s + (Number(o.weightedAmtLc) || 0), 0);
    const closedCount = won.length + lost.length;
    const winRate = closedCount > 0 ? Math.round((won.length / closedCount) * 100) : 0;
    const avgTicket = open.length > 0 ? Math.round(activePotential / open.length) : 0;

    const salesStages = [...(overview?.catalogs.stages ?? [])]
      .filter((s) => s.isSalesStage && !s.isCancelled)
      .sort((a, b) => a.stageNum - b.stageNum);

    const stages = salesStages.map((st) => {
      const stOpps = open.filter((o) => o.currentStageDefId === st.stageDefId);
      const amount = stOpps.reduce((s, o) => s + (Number(o.potentialAmtLc) || 0), 0);
      return { stageName: st.name, count: stOpps.length, potentialLc: String(amount) };
    });

    const spBuckets = new Map<
      number,
      { totalCount: number; openCount: number; wonCount: number; lostCount: number; potentialLc: number; weightedLc: number }
    >();
    for (const o of opps) {
      const key = o.salespersonId ?? 0;
      const cur = spBuckets.get(key) ?? {
        totalCount: 0,
        openCount: 0,
        wonCount: 0,
        lostCount: 0,
        potentialLc: 0,
        weightedLc: 0,
      };
      cur.totalCount += 1;
      if (o.status === 'OPEN') {
        cur.openCount += 1;
        cur.potentialLc += Number(o.potentialAmtLc) || 0;
        cur.weightedLc += Number(o.weightedAmtLc) || 0;
      } else if (o.status === 'WON') {
        cur.wonCount += 1;
      } else {
        cur.lostCount += 1;
      }
      spBuckets.set(key, cur);
    }

    return {
      activePotential,
      activeWeighted,
      winRate,
      avgTicket,
      wonCount: won.length,
      lostCount: lost.length,
      stages,
      bySalesperson: Array.from(spBuckets.entries()).map(([spId, b]) => ({
        salespersonId: spId > 0 ? spId : null,
        salespersonName: spId > 0 ? teamMap.get(spId) ?? `Vendedor #${spId}` : 'Sin asignar',
        ...b,
        potentialLc: String(b.potentialLc),
        weightedLc: String(b.weightedLc),
        winRatePct:
          b.wonCount + b.lostCount > 0
            ? ((b.wonCount / (b.wonCount + b.lostCount)) * 100).toFixed(1)
            : '0.0',
      })),
    };
  }, [dateFrom, dateTo, overview, salespersonId]);

  const activePotential = sqlReport?.summary
    ? Number(sqlReport.summary.totalOpenPotentialLc || 0)
    : fallbackStats.activePotential;
  const activeWeighted = sqlReport?.summary
    ? Number(sqlReport.summary.totalOpenWeightedLc || 0)
    : fallbackStats.activeWeighted;
  const winRate = sqlReport?.summary
    ? Number(sqlReport.summary.winRatePct || 0)
    : fallbackStats.winRate;
  const wonCount = sqlReport?.summary?.wonCount ?? fallbackStats.wonCount;
  const lostCount = sqlReport?.summary?.lostCount ?? fallbackStats.lostCount;
  const avgTicket = sqlReport?.summary
    ? Number(sqlReport.summary.avgTicketLc || 0)
    : fallbackStats.avgTicket;
  const funnelRows = sqlReport?.stages?.length ? sqlReport.stages : fallbackStats.stages;
  const maxAmount = Math.max(1, ...funnelRows.map((f) => Number(f.potentialLc || 0)));
  const bySalesperson = sqlReport?.bySalesperson ?? fallbackStats.bySalesperson;
  const monthlyForecast = sqlReport?.monthlyForecast ?? [];
  const byInfoSource = sqlReport?.byInfoSource ?? [];

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
        <div className="space-y-1">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
            Resultados
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)]">
            {sqlReport
              ? 'Métricas SQL consolidadas sobre todo el historial comercial (sin límite de 100).'
              : 'Embudo de conversión y pronóstico comercial en guaraníes.'}
          </p>
        </div>
        {!isLocalFallback && (
          <button
            type="button"
            disabled={fetchingReport}
            onClick={() => setRefreshTick((t) => t + 1)}
            className={`${CRM_BTN_SECONDARY} self-start sm:self-auto`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetchingReport ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Actualizar</span>
          </button>
        )}
      </div>

      {/* Filtros SQL */}
      <div className={`${CRM_CARD} p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3`}>
        <div>
          <label htmlFor="crm-ins-sp" className={CRM_LABEL}>
            Vendedor
          </label>
          <select
            id="crm-ins-sp"
            value={salespersonId}
            onChange={(e) => setSalespersonId(e.target.value)}
            className={CRM_INPUT}
          >
            <option value="">Todo el equipo</option>
            {(overview?.teamMembers ?? []).map((tm) => (
              <option key={tm.userId} value={tm.userId}>
                {tm.fullName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="crm-ins-from" className={CRM_LABEL}>
            Desde
          </label>
          <input
            id="crm-ins-from"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`${CRM_INPUT} tabular-nums`}
          />
        </div>
        <div>
          <label htmlFor="crm-ins-to" className={CRM_LABEL}>
            Hasta
          </label>
          <input
            id="crm-ins-to"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={`${CRM_INPUT} tabular-nums`}
          />
        </div>
        <div>
          <label htmlFor="crm-ins-rate" className={CRM_LABEL}>
            Cotización FX
          </label>
          <select
            id="crm-ins-rate"
            value={rateMode}
            onChange={(e) => setRateMode(e.target.value === 'CURRENT' ? 'CURRENT' : 'HISTORICAL')}
            className={CRM_INPUT}
          >
            <option value="HISTORICAL">Histórica de operación</option>
            <option value="CURRENT">Tipo de cambio vigente</option>
          </select>
        </div>
      </div>

      {/* 4 KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Pipeline activo</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight break-words">
            {formatCrmMoney(activePotential, 'PYG')}
          </div>
        </div>
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Ponderado</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight break-words">
            {formatCrmMoney(activeWeighted, 'PYG')}
          </div>
        </div>
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Tasa de cierre</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight">
            {Math.round(winRate)}%
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums block">
            {wonCount} ganadas · {lostCount} perdidas
          </span>
        </div>
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Ticket promedio</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight break-words">
            {formatCrmMoney(avgTicket, 'PYG')}
          </div>
        </div>
      </div>

      {/* Embudo por etapa */}
      <section className={`${CRM_CARD} p-5 space-y-4`}>
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Embudo por etapa comercial
        </h2>
        <div className="space-y-3">
          {funnelRows.map((row) => {
            const amount = Number(row.potentialLc || 0);
            const pct = Math.max(4, Math.round((amount / maxAmount) * 100));
            return (
              <div key={row.stageName} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[var(--studio-ink)]">
                    {row.stageName}{' '}
                    <span className="text-[var(--studio-muted)] font-normal tabular-nums">
                      ({row.count})
                    </span>
                  </span>
                  <span className="font-bold tabular-nums text-[var(--studio-ink)]">
                    {formatCrmMoney(amount, 'PYG')}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#6E8B14] dark:bg-[#B4D927] transition-all duration-300"
                    style={{ width: `${amount > 0 ? pct : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Rendimiento por vendedor */}
      {bySalesperson.length > 0 && (
        <section className={`${CRM_CARD} p-4 sm:p-5 space-y-3`}>
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Rendimiento por vendedor
          </h2>
          <div className="md:hidden space-y-2">
            {bySalesperson.map((sp) => (
              <div
                key={sp.salespersonId ?? sp.salespersonName}
                className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-[var(--studio-ink)] truncate">
                    {sp.salespersonName}
                  </span>
                  <span className="text-[12px] font-bold tabular-nums text-[#495F08] dark:text-[#B4D927]">
                    {sp.winRatePct}% cierre
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12px] text-[var(--studio-muted)] tabular-nums">
                  <span>{sp.openCount} abiertas · {sp.wonCount} ganadas</span>
                  <span className="font-semibold text-[var(--studio-ink)]">
                    {formatCrmMoney(sp.potentialLc, 'PYG')}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-[13px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[12px] text-[var(--studio-muted)]">
                  <th className="py-2 pr-4 font-semibold">Vendedor</th>
                  <th className="py-2 px-3 font-semibold text-right">Abiertas</th>
                  <th className="py-2 px-3 font-semibold text-right">Ganadas</th>
                  <th className="py-2 px-3 font-semibold text-right">Perdidas</th>
                  <th className="py-2 px-3 font-semibold text-right">Tasa cierre</th>
                  <th className="py-2 pl-3 font-semibold text-right">Potencial abierto</th>
                </tr>
              </thead>
              <tbody>
                {bySalesperson.map((sp) => (
                  <tr
                    key={sp.salespersonId ?? sp.salespersonName}
                    className="border-b border-[var(--studio-border)]/70 last:border-b-0"
                  >
                    <td className="py-2.5 pr-4 font-semibold text-[var(--studio-ink)]">
                      {sp.salespersonName}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{sp.openCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{sp.wonCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{sp.lostCount}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {sp.winRatePct}%
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums font-bold text-[var(--studio-ink)]">
                      {formatCrmMoney(sp.potentialLc, 'PYG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {(monthlyForecast.length > 0 || byInfoSource.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {monthlyForecast.length > 0 && (
            <section className={`${CRM_CARD} p-4 sm:p-5 space-y-3`}>
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Pronóstico mensual de cierre
              </h2>
              <div className="space-y-2">
                {monthlyForecast.slice(0, 6).map((m) => (
                  <div
                    key={m.month}
                    className="flex items-center justify-between gap-2 text-[13px] py-1.5 border-b border-[var(--studio-border)]/60 last:border-b-0 tabular-nums"
                  >
                    <span className="font-mono text-[var(--studio-ink)]">
                      {m.month} <span className="text-[var(--studio-muted)]">({m.count})</span>
                    </span>
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {formatCrmMoney(m.weightedLc, 'PYG')} pond.
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {byInfoSource.length > 0 && (
            <section className={`${CRM_CARD} p-4 sm:p-5 space-y-3`}>
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Canales de origen
              </h2>
              <div className="space-y-2">
                {byInfoSource.map((s) => (
                  <div
                    key={s.sourceName}
                    className="flex items-center justify-between gap-2 text-[13px] py-1.5 border-b border-[var(--studio-border)]/60 last:border-b-0 tabular-nums"
                  >
                    <span className="font-semibold text-[var(--studio-ink)]">{s.sourceName}</span>
                    <span className="text-[var(--studio-muted)]">
                      {s.count} negocios · {s.wonCount} ganados
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
