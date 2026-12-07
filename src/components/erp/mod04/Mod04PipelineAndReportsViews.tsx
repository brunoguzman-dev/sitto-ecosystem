'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Download,
  Filter,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  MOD04_BTN_PRIMARY,
  MOD04_BTN_SECONDARY,
  MOD04_INPUT,
  Mod04Notice,
  mod04FetchJson,
} from './mod04-client';

interface PipelineReportResponse {
  reportType: string;
  rateMode: 'HISTORICAL' | 'CURRENT';
  summary: {
    totalCount: number;
    openCount: number;
    wonCount: number;
    lostCount: number;
    salesCount: number;
    purchasingCount: number;
    winRatePct: string;
    avgTicketLc: string;
    avgClosingDays: number;
    wonPotentialLc: string;
    totalOpenPotentialLc: string;
    totalOpenWeightedLc: string;
  };
  stages: Array<{
    stageName: string;
    stageNum: number;
    count: number;
    potentialLc: string;
    weightedLc: string;
    sharePct: string;
  }>;
  monthlyForecast: Array<{
    month: string;
    count: number;
    potentialLc: string;
    weightedLc: string;
  }>;
  byInfoSource: Array<{
    sourceName: string;
    count: number;
    wonCount: number;
  }>;
  wonLostAnalysis: {
    byReason: Array<{
      reasonName: string;
      status: string;
      count: number;
      potentialLc: string;
    }>;
    byWinnerCompetitor: Array<{
      competitorName: string;
      count: number;
      lostPotentialLc: string;
    }>;
  };
  rows: Array<{
    oppId: number;
    oppNum: number;
    oppType: string;
    name: string;
    bpName: string;
    status: string;
    stageName: string;
    currencyCode: string;
    closingPct: string;
    potentialLc: string;
    weightedLc: string;
    predictedClosingDate: string;
    wonLostReason: string | null;
    winnerCompetitor: string | null;
  }>;
}

export function Mod04PipelineFunnelScreen() {
  const [rateMode, setRateMode] = useState<'HISTORICAL' | 'CURRENT'>('HISTORICAL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'SALES' | 'PURCHASING'>('ALL');
  const [data, setData] = useState<PipelineReportResponse | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async (mode = rateMode) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod04FetchJson<PipelineReportResponse>(
        '/api/v1/crm/reports/stage-analysis',
        {
          method: 'POST',
          body: JSON.stringify({ rateMode: mode }),
        }
      );
      setData(res);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando embudo de oportunidades.',
        ok: null,
      });
    }
  }, [rateMode]);

  useEffect(() => {
    void load('HISTORICAL');
  }, [load]);

  const filteredRows = useMemo(() => {
    const all = (data?.rows ?? []).filter((r) => r.status === 'OPEN');
    if (typeFilter === 'ALL') return all;
    return all.filter((r) => r.oppType === typeFilter);
  }, [data, typeFilter]);

  const groupedByStage = useMemo(() => {
    const map = new Map<string, typeof filteredRows>();
    for (const r of filteredRows) {
      const list = map.get(r.stageName) ?? [];
      list.push(r);
      map.set(r.stageName, list);
    }
    return Array.from(map.entries());
  }, [filteredRows]);

  const stageBars = data?.stages ?? [];
  const maxStagePotential = Math.max(
    1,
    ...stageBars.map((s) => Number(s.potentialLc || 0))
  );

  return (
    <div className="space-y-5">
      <Mod04Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Embudo de Oportunidades (Pipeline Comercial y de Compras)
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Visualizá la progresión por etapa ponderada en Guaraníes con conversión multimoneda histórica o vigente.
            </p>
          </div>
          <Filter className="w-4 h-4 text-[#556D10]" />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filtrar por tipo de oportunidad"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'SALES' | 'PURCHASING')}
            className={`${MOD04_INPUT} max-w-[220px]`}
          >
            <option value="ALL">Todas (Ventas y Compras)</option>
            <option value="SALES">Solo Ventas (SALES)</option>
            <option value="PURCHASING">Solo Compras (PURCHASING)</option>
          </select>

          <select
            aria-label="Modo de tipo de cambio"
            value={rateMode}
            onChange={(e) => {
              const m = e.target.value as 'HISTORICAL' | 'CURRENT';
              setRateMode(m);
              void load(m);
            }}
            className={`${MOD04_INPUT} max-w-[240px]`}
          >
            <option value="HISTORICAL">Tasa Histórica de Oportunidad</option>
            <option value="CURRENT">Tasa Vigente de Hoy</option>
          </select>

          <button type="button" onClick={() => load()} className={MOD04_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>

        {stageBars.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-[var(--studio-border)]">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              Embudo Potencial vs. Ponderado por Etapa
            </h3>
            {stageBars.map((st) => {
              const potPct = Math.max(
                4,
                Math.min(100, Math.round((Number(st.potentialLc) / maxStagePotential) * 100))
              );
              const wPct = Math.max(
                2,
                Math.min(100, Math.round((Number(st.weightedLc) / maxStagePotential) * 100))
              );
              return (
                <div key={st.stageName} className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {st.stageName} ({st.count})
                    </span>
                    <span className="font-mono text-[var(--studio-muted)] tabular-nums">
                      Pot: Gs. {Number(st.potentialLc).toLocaleString('es-PY')} · Pond: Gs.{' '}
                      {Number(st.weightedLc).toLocaleString('es-PY')} ({st.sharePct}%)
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-[var(--studio-border)]/45 overflow-hidden">
                    <svg width="100%" height="12" role="img" aria-label={st.stageName}>
                      <rect x="0" y="0" width={`${potPct}%`} height="12" rx="6" fill="#9CA3AF" />
                      <rect x="0" y="0" width={`${wPct}%`} height="12" rx="6" fill="#556D10" />
                    </svg>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {groupedByStage.length === 0 ? (
          <div className="md:col-span-3 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] text-[13px] text-[var(--studio-muted)]">
            No hay oportunidades abiertas para el filtro actual.
          </div>
        ) : (
          groupedByStage.map(([stName, cards]) => (
            <div
              key={stName}
              className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">{stName}</h3>
                <span className="px-2 py-0.5 rounded bg-[#556D10]/15 text-[#3B4D0B] dark:text-[#D9F99D] text-[10px] font-mono font-bold">
                  {cards.length}
                </span>
              </div>
              <div className="space-y-2">
                {cards.map((c) => (
                  <Link
                    key={c.oppId}
                    href="/erp/opportunities/manage"
                    className="block p-3 rounded-[10px] bg-[var(--studio-surface)] border border-[var(--studio-border)] hover:border-[#556D10] space-y-1"
                  >
                    <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                      #{c.oppNum} · {c.name}
                    </p>
                    <p className="text-[11.5px] text-[var(--studio-muted)]">{c.bpName}</p>
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span>{Number(c.closingPct).toFixed(0)}% · {c.currencyCode}</span>
                      <span className="font-bold text-[#556D10] dark:text-[#D9F99D]">
                        Gs. {Number(c.weightedLc).toLocaleString('es-PY')}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}

export function Mod04OpportunitiesReportsScreen() {
  const [reportType, setReportType] = useState<
    'forecast-over-time' | 'stage-analysis' | 'statistics' | 'won-lost'
  >('forecast-over-time');
  const [rateMode, setRateMode] = useState<'HISTORICAL' | 'CURRENT'>('HISTORICAL');
  const [report, setReport] = useState<PipelineReportResponse | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const run = useCallback(async (typeOverride = reportType, rMode = rateMode) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod04FetchJson<PipelineReportResponse>(
        `/api/v1/crm/reports/${typeOverride}`,
        {
          method: 'POST',
          body: JSON.stringify({ rateMode: rMode }),
        }
      );
      setReport(res);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error generando informe de oportunidades.',
        ok: null,
      });
    }
  }, [rateMode, reportType]);

  useEffect(() => {
    void run('forecast-over-time', 'HISTORICAL');
  }, [run]);

  const exportCsv = () => {
    if (!report || report.rows.length === 0) return;
    const cols = [
      'oppNum',
      'oppType',
      'name',
      'bpName',
      'status',
      'stageName',
      'currencyCode',
      'closingPct',
      'potentialLc',
      'weightedLc',
      'predictedClosingDate',
    ] as const;
    const header = cols.join(',');
    const lines = report.rows.map((r) =>
      cols.map((c) => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const blob = new Blob([`\uFEFF${header}\n${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oportunidades_${reportType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Mod04Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Informes de Oportunidades (Previsión, Etapas, Estadísticas y Ganadas/Perdidas)
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Métricas exactas de embudo comercial y compras calculadas sobre PostgreSQL con conmutador multimoneda.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={exportCsv} className={MOD04_BTN_SECONDARY}>
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </button>
            <BarChart3 className="w-4 h-4 text-[#556D10] self-center" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-6 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Tipo de Informe
            </label>
            <select
              value={reportType}
              onChange={(e) => {
                const next = e.target.value as typeof reportType;
                setReportType(next);
                void run(next, rateMode);
              }}
              className={MOD04_INPUT}
            >
              <option value="forecast-over-time">Previsión de Oportunidades en el Tiempo</option>
              <option value="stage-analysis">Análisis de Etapas del Embudo</option>
              <option value="statistics">Estadísticas (Éxito, Ticket y Ciclo Medio)</option>
              <option value="won-lost">Oportunidades Ganadas y Perdidas (Motivos / Competidor)</option>
            </select>
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Valuación Multimoneda
            </label>
            <select
              value={rateMode}
              onChange={(e) => {
                const m = e.target.value as 'HISTORICAL' | 'CURRENT';
                setRateMode(m);
                void run(reportType, m);
              }}
              className={MOD04_INPUT}
            >
              <option value="HISTORICAL">Tasa Histórica de cada Oportunidad</option>
              <option value="CURRENT">Tasa Vigente de Hoy</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={() => run()}
              className={`${MOD04_BTN_PRIMARY} w-full justify-center`}
            >
              <Play className="w-3.5 h-3.5" /> Generar
            </button>
          </div>
        </div>
      </section>

      {report && (
        <div className="space-y-4">
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="studio-card rounded-[11px] p-3.5 border border-[var(--studio-border)]">
              <p className="text-[11px] text-[var(--studio-muted)]">Abiertas / Ganadas / Perdidas</p>
              <p className="text-[16px] font-bold font-mono">
                {report.summary.openCount} / {report.summary.wonCount} / {report.summary.lostCount}
              </p>
            </div>
            <div className="studio-card rounded-[11px] p-3.5 border border-[var(--studio-border)]">
              <p className="text-[11px] text-[var(--studio-muted)]">Tasa de Éxito</p>
              <p className="text-[16px] font-bold font-mono">{report.summary.winRatePct}%</p>
            </div>
            <div className="studio-card rounded-[11px] p-3.5 border border-[var(--studio-border)]">
              <p className="text-[11px] text-[var(--studio-muted)]">Ticket Promedio (Gs.)</p>
              <p className="text-[16px] font-bold font-mono tabular-nums">
                {Number(report.summary.avgTicketLc).toLocaleString('es-PY')}
              </p>
            </div>
            <div className="studio-card rounded-[11px] p-3.5 border border-[var(--studio-border)]">
              <p className="text-[11px] text-[var(--studio-muted)]">Duración Media Cierre</p>
              <p className="text-[16px] font-bold font-mono">
                {report.summary.avgClosingDays} días
              </p>
            </div>
          </section>

          {reportType === 'forecast-over-time' && (
            <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2.5">
              <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
                Previsión Mensual de Cierres Abiertos
              </h3>
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                    <th className="py-1.5 px-2">Mes Previsto</th>
                    <th className="py-1.5 px-2">Cantidad</th>
                    <th className="py-1.5 px-2">Potencial (Gs.)</th>
                    <th className="py-1.5 px-2">Ponderado (Gs.)</th>
                  </tr>
                </thead>
                <tbody>
                  {report.monthlyForecast.map((m) => (
                    <tr key={m.month} className="border-b border-[var(--studio-border)]/45">
                      <td className="py-1.5 px-2 font-mono font-bold">{m.month}</td>
                      <td className="py-1.5 px-2 font-mono">{m.count}</td>
                      <td className="py-1.5 px-2 font-mono tabular-nums">{m.potentialLc}</td>
                      <td className="py-1.5 px-2 font-mono tabular-nums font-bold">
                        {m.weightedLc}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {reportType === 'won-lost' && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2">
                <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
                  Por Motivo de Cierre
                </h3>
                {report.wonLostAnalysis.byReason.length === 0 ? (
                  <p className="text-[12px] text-[var(--studio-muted)]">Sin motivos registrados.</p>
                ) : (
                  report.wonLostAnalysis.byReason.map((r) => (
                    <div key={r.reasonName} className="flex justify-between text-[12.5px]">
                      <span>
                        {r.reasonName} ({r.status})
                      </span>
                      <span className="font-mono">
                        {r.count} · Gs. {Number(r.potentialLc).toLocaleString('es-PY')}
                      </span>
                    </div>
                  ))
                )}
              </div>
              <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2">
                <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
                  Por Competidor Ganador (Perdidas)
                </h3>
                {report.wonLostAnalysis.byWinnerCompetitor.length === 0 ? (
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    Sin pérdidas frente a competidores registradas.
                  </p>
                ) : (
                  report.wonLostAnalysis.byWinnerCompetitor.map((c) => (
                    <div key={c.competitorName} className="flex justify-between text-[12.5px]">
                      <span>{c.competitorName}</span>
                      <span className="font-mono">
                        {c.count} · Gs. {Number(c.lostPotentialLc).toLocaleString('es-PY')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2.5">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              Detalle Completo ({report.rows.length} oportunidades)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                    <th className="py-1.5 px-2">#</th>
                    <th className="py-1.5 px-2">Oportunidad</th>
                    <th className="py-1.5 px-2">Socio</th>
                    <th className="py-1.5 px-2">Etapa</th>
                    <th className="py-1.5 px-2">Estado</th>
                    <th className="py-1.5 px-2">Potencial (Gs.)</th>
                    <th className="py-1.5 px-2">Ponderado (Gs.)</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.oppId} className="border-b border-[var(--studio-border)]/45">
                      <td className="py-1.5 px-2 font-mono">{r.oppNum}</td>
                      <td className="py-1.5 px-2 font-semibold">{r.name}</td>
                      <td className="py-1.5 px-2">{r.bpName}</td>
                      <td className="py-1.5 px-2">{r.stageName}</td>
                      <td className="py-1.5 px-2 font-mono font-bold">{r.status}</td>
                      <td className="py-1.5 px-2 font-mono tabular-nums">{r.potentialLc}</td>
                      <td className="py-1.5 px-2 font-mono tabular-nums">{r.weightedLc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
