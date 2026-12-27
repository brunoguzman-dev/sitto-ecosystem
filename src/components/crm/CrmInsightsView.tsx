'use client';

import React, { useMemo } from 'react';
import { formatCrmMoney } from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_CARD } from './crm-ui-styles';

export function CrmInsightsView() {
  const { overview, loading } = useCrmContext();

  const stats = useMemo(() => {
    const opps = (overview?.opportunities ?? []).filter((o) => o.oppType === 'SALES');
    const open = opps.filter((o) => o.status === 'OPEN');
    const won = opps.filter((o) => o.status === 'WON');
    const lost = opps.filter((o) => o.status === 'LOST');

    const activePotential = open.reduce((s, o) => s + (Number(o.potentialAmtLc) || 0), 0);
    const activeWeighted = open.reduce((s, o) => s + (Number(o.weightedAmtLc) || 0), 0);
    const closedCount = won.length + lost.length;
    const winRate = closedCount > 0 ? Math.round((won.length / closedCount) * 100) : 0;
    const avgTicket =
      open.length > 0 ? Math.round(activePotential / open.length) : 0;

    const salesStages = [...(overview?.catalogs.stages ?? [])]
      .filter((s) => s.isSalesStage && !s.isCancelled)
      .sort((a, b) => a.stageNum - b.stageNum);

    const funnel = salesStages.map((st) => {
      const stOpps = open.filter((o) => o.currentStageDefId === st.stageDefId);
      const amount = stOpps.reduce((s, o) => s + (Number(o.potentialAmtLc) || 0), 0);
      return { stage: st, count: stOpps.length, amount };
    });

    const maxAmount = Math.max(1, ...funnel.map((f) => f.amount));

    return {
      activePotential,
      activeWeighted,
      winRate,
      avgTicket,
      wonCount: won.length,
      lostCount: lost.length,
      funnel,
      maxAmount,
    };
  }, [overview]);

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
          Resultados
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Embudo de conversión y pronóstico comercial en guaraníes.
        </p>
      </div>

      {/* 4 KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Pipeline activo</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight break-words">
            {formatCrmMoney(stats.activePotential, 'PYG')}
          </div>
        </div>
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Ponderado</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight break-words">
            {formatCrmMoney(stats.activeWeighted, 'PYG')}
          </div>
        </div>
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Tasa de cierre</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight">
            {stats.winRate}%
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums block">
            {stats.wonCount} ganadas · {stats.lostCount} perdidas
          </span>
        </div>
        <div className={`${CRM_CARD} p-3.5 sm:p-4 space-y-1 min-w-0`}>
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Ticket promedio</span>
          <div className="text-[16px] sm:text-[22px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight break-words">
            {formatCrmMoney(stats.avgTicket, 'PYG')}
          </div>
        </div>
      </div>

      {/* Embudo por etapa */}
      <section className={`${CRM_CARD} p-5 space-y-4`}>
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Embudo por etapa comercial
        </h2>
        <div className="space-y-3">
          {stats.funnel.map((row) => {
            const pct = Math.max(4, Math.round((row.amount / stats.maxAmount) * 100));
            return (
              <div key={row.stage.stageDefId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-semibold text-[var(--studio-ink)]">
                    {row.stage.name}{' '}
                    <span className="text-[var(--studio-muted)] font-normal tabular-nums">
                      ({row.count})
                    </span>
                  </span>
                  <span className="font-bold tabular-nums text-[var(--studio-ink)]">
                    {formatCrmMoney(row.amount, 'PYG')}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#6E8B14] dark:bg-[#B4D927] transition-all duration-300"
                    style={{ width: `${row.amount > 0 ? pct : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
