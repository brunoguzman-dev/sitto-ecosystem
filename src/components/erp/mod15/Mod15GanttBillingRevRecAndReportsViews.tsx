'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ErpResponsiveTable, type ErpResponsiveColumn } from '@/components/erp/core/ErpResponsiveTable';

function mod15ReportTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
import { BarChart3, Calculator, GanttChartSquare, Receipt, Scale } from 'lucide-react';
import {
  fmtMod15Num,
  fmtMod15Pyg,
  MOD15_BTN_PRIMARY,
  MOD15_BTN_SECONDARY,
  MOD15_INPUT,
  mod15FetchJson,
  Mod15Notice,
} from './mod15-client';

interface ProjectListRow {
  project_id: number;
  name: string;
  financial_project_code: string | null;
  project_type: string;
}

export function Mod15GanttView() {
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [projectId, setProjectId] = useState('');
  const [gantt, setGantt] = useState<{
    projectDurationDays: number;
    criticalStageIds: number[];
    stages: Array<{
      stageId: number;
      stageOrder: number;
      description: string;
      startDate: string;
      closeDate: string;
      durationDays: number;
      earlyStartDay: number;
      earlyFinishDay: number;
      totalFloatDays: number;
      isCriticalPath: boolean;
      completionPct: string;
    }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadGantt = useCallback(async (pid: string) => {
    if (!pid) return;
    try {
      const res = await mod15FetchJson<typeof gantt>(`/api/v1/projects/${pid}/gantt`);
      setGantt(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error calculando Gantt CPM');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await mod15FetchJson<{ projects: ProjectListRow[] }>('/api/v1/projects');
        setProjects(res.projects);
        if (res.projects[0]) {
          const first = String(res.projects[0].project_id);
          setProjectId(first);
          await loadGantt(first);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error cargando proyectos');
      }
    })();
  }, [loadGantt]);

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={null} />

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="gantt-prj" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Proyecto WBS
            </label>
            <select
              id="gantt-prj"
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                void loadGantt(e.target.value);
              }}
              className={MOD15_INPUT + ' min-w-[260px]'}
            >
              {projects.map((p) => (
                <option key={p.project_id} value={String(p.project_id)}>
                  #{p.project_id} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={() => void loadGantt(projectId)} className={MOD15_BTN_SECONDARY}>
            <GanttChartSquare className="w-3.5 h-3.5 text-[#556D10]" />
            <span>Calcular Ruta Crítica CPM</span>
          </button>
        </div>

        {gantt && (
          <div className="text-[12.5px] font-semibold text-[var(--studio-ink)]">
            Duración Crítica Total: <span className="font-mono">{gantt.projectDurationDays} días</span> ·{' '}
            Etapas Críticas: <span className="font-mono">{gantt.criticalStageIds.length}</span>
          </div>
        )}
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Cronograma Gantt
        </h2>
        <div className="space-y-2.5">
          {(gantt?.stages ?? []).map((st) => {
            const total = Math.max(gantt?.projectDurationDays ?? 1, 1);
            const leftPct = Math.round((st.earlyStartDay / total) * 100);
            const widthPct = Math.max(4, Math.round((st.durationDays / total) * 100));
            return (
              <div key={st.stageId} className="p-3 rounded-[10px] border border-[var(--studio-border)] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-bold text-[var(--studio-ink)]">
                    {st.stageOrder}. {st.description}
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[11.5px]">
                    <span>
                      ES {st.earlyStartDay}d .. EF {st.earlyFinishDay}d ({st.durationDays}d)
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-[6px] border font-semibold ${
                        st.isCriticalPath
                          ? 'bg-[#B42318]/10 border-[#B42318]/40 text-[#B42318] dark:text-[#FCA5A5]'
                          : 'border-[var(--studio-border)] text-[var(--studio-muted)]'
                      }`}
                    >
                      {st.isCriticalPath ? 'Ruta Crítica (Float 0d)' : `Holgura ${st.totalFloatDays}d`}
                    </span>
                  </div>
                </div>
                <div className="w-full h-3 rounded-[6px] bg-[var(--studio-elevated)] relative overflow-hidden">
                  <div
                    className={`h-full rounded-[6px] ${st.isCriticalPath ? 'bg-[#B42318]' : 'bg-[#556D10]'}`}
                    style={{ marginLeft: `${leftPct}%`, width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
          {(gantt?.stages ?? []).length === 0 && (
            <p className="text-[12.5px] text-[var(--studio-muted)]">Sin etapas definidas para este proyecto.</p>
          )}
        </div>
      </section>
    </div>
  );
}

export function Mod15BillingWizardView() {
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [projectId, setProjectId] = useState('');
  const [eligible, setEligible] = useState<{
    milestones: Array<{ stage_id: number; description: string; planned_revenue_lc: string }>;
    linkedDocs: Array<{ link_id: number; doc_category: string; doc_num: number; amount_lc: string; markup_pct: string }>;
    timesheetLines: Array<{
      ts_entry: number;
      line_num: number;
      work_date: string;
      billable_minutes: number;
      employee_name: string;
      hourly_cost_rate_lc: string;
    }>;
  } | null>(null);
  const [selStages, setSelStages] = useState<number[]>([]);
  const [selDocs, setSelDocs] = useState<number[]>([]);
  const [postingDate, setPostingDate] = useState(mod15ReportTodayIso);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadEligible = useCallback(async (pid: string) => {
    if (!pid) return;
    try {
      const res = await mod15FetchJson<typeof eligible>(
        `/api/v1/projects/${pid}/billing/eligible-items`
      );
      setEligible(res);
      setSelStages(res ? res.milestones.map((m) => m.stage_id) : []);
      setSelDocs(res ? res.linkedDocs.map((d) => d.link_id) : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error consultando ítems elegibles');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await mod15FetchJson<{ projects: ProjectListRow[] }>('/api/v1/projects');
        const externals = res.projects.filter((p) => p.project_type === 'EXTERNAL');
        setProjects(externals);
        if (externals[0]) {
          const first = String(externals[0].project_id);
          setProjectId(first);
          await loadEligible(first);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error cargando proyectos externos');
      }
    })();
  }, [loadEligible]);

  const handleBill = async () => {
    if (!projectId) return;
    setError(null);
    setOk(null);
    try {
      const res = await mod15FetchJson<{ invoiceNumber: string; totalLc: string }>(
        `/api/v1/projects/${projectId}/billing/generate`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetObjType: 13,
            postingDate,
            selectedItems: {
              milestoneStageIds: selStages,
              linkedDocumentIds: selDocs,
              timesheetLineKeys: (eligible?.timesheetLines ?? []).map((t) => ({
                tsEntry: t.ts_entry,
                lineNum: t.line_num,
              })),
            },
          }),
        }
      );
      setOk(`Factura ${res.invoiceNumber} emitida por ${fmtMod15Pyg(res.totalLc)} Gs.`);
      await loadEligible(projectId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error facturando proyecto');
    }
  };

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={ok} />

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="bill-prj" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Proyecto Externo Facturable
            </label>
            <select
              id="bill-prj"
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                void loadEligible(e.target.value);
              }}
              className={MOD15_INPUT + ' min-w-[260px]'}
            >
              {projects.map((p) => (
                <option key={p.project_id} value={String(p.project_id)}>
                  #{p.project_id} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bill-date" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Fecha de facturación
            </label>
            <input
              id="bill-date"
              type="date"
              aria-label="Fecha de facturación"
              value={postingDate}
              onChange={(e) => setPostingDate(e.target.value)}
              className={MOD15_INPUT}
            />
          </div>
        </div>

        <button type="button" onClick={() => void handleBill()} className={MOD15_BTN_PRIMARY}>
          <Receipt className="w-3.5 h-3.5" />
          <span>Generar Factura de Venta (13)</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Hitos de Precio Fijo ({eligible?.milestones.length ?? 0})
          </h2>
          {(eligible?.milestones ?? []).map((m) => (
            <label key={m.stage_id} className="flex items-center justify-between p-2 rounded-[8px] border border-[var(--studio-border)] text-[12px] cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selStages.includes(m.stage_id)}
                  onChange={(e) =>
                    setSelStages((prev) =>
                      e.target.checked ? [...prev, m.stage_id] : prev.filter((x) => x !== m.stage_id)
                    )
                  }
                />
                <span>{m.description}</span>
              </span>
              <span className="font-mono font-semibold">{fmtMod15Pyg(m.planned_revenue_lc)}</span>
            </label>
          ))}
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Gastos refacturables ({eligible?.linkedDocs.length ?? 0})
          </h2>
          {(eligible?.linkedDocs ?? []).map((d) => (
            <label key={d.link_id} className="flex items-center justify-between p-2 rounded-[8px] border border-[var(--studio-border)] text-[12px] cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selDocs.includes(d.link_id)}
                  onChange={(e) =>
                    setSelDocs((prev) =>
                      e.target.checked ? [...prev, d.link_id] : prev.filter((x) => x !== d.link_id)
                    )
                  }
                />
                <span>
                  {d.doc_category} #{d.doc_num} (+{fmtMod15Num(d.markup_pct)}%)
                </span>
              </span>
              <span className="font-mono font-semibold">{fmtMod15Pyg(d.amount_lc)}</span>
            </label>
          ))}
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Hojas de Horas Aprobadas ({eligible?.timesheetLines.length ?? 0})
          </h2>
          {(eligible?.timesheetLines ?? []).map((t) => (
            <div key={`${t.ts_entry}-${t.line_num}`} className="p-2 rounded-[8px] border border-[var(--studio-border)] text-[12px] flex justify-between">
              <span>
                {t.employee_name} · {t.work_date}
              </span>
              <span className="font-mono font-semibold">{(t.billable_minutes / 60).toFixed(2)} h</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

export function Mod15RevRecView() {
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [projectId, setProjectId] = useState('');
  const [method, setMethod] = useState<'COST_TO_COST' | 'PHYSICAL_COMPLETION'>('COST_TO_COST');
  const [postingDate, setPostingDate] = useState(mod15ReportTodayIso);
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await mod15FetchJson<{ projects: ProjectListRow[] }>('/api/v1/projects');
        setProjects(res.projects);
        if (res.projects[0]) setProjectId(String(res.projects[0].project_id));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error cargando proyectos');
      }
    })();
  }, []);

  const execute = async (dryRun: boolean) => {
    if (!projectId) return;
    setError(null);
    setOk(null);
    try {
      const res = await mod15FetchJson<Record<string, unknown>>(
        `/api/v1/projects/${projectId}/revenue-recognition`,
        {
          method: 'POST',
          body: JSON.stringify({ postingDate, calcMethod: method, dryRun }),
        }
      );
      setPreview(res);
      if (!dryRun) {
        setOk(`Corrida NIIF 15 contabilizada (Asiento #${String(res.journalEntryId)}).`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en reconocimiento NIIF 15');
    }
  };

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={ok} />

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="rr-prj" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Proyecto
            </label>
            <select id="rr-prj" value={projectId} onChange={(e) => setProjectId(e.target.value)} className={MOD15_INPUT + ' min-w-[240px]'}>
              {projects.map((p) => (
                <option key={p.project_id} value={String(p.project_id)}>
                  #{p.project_id} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rr-method" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Método PoC NIIF 15
            </label>
            <select
              id="rr-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as typeof method)}
              className={MOD15_INPUT}
            >
              <option value="COST_TO_COST">Cost-to-Cost (AC / BAC)</option>
              <option value="PHYSICAL_COMPLETION">Avance Físico Ponderado</option>
            </select>
          </div>
          <div>
            <label htmlFor="rr-date" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Fecha Corte
            </label>
            <input id="rr-date" type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={MOD15_INPUT} />
          </div>
        </div>

        <div className="flex gap-2">
          <button type="button" onClick={() => void execute(true)} className={MOD15_BTN_SECONDARY}>
            <Calculator className="w-3.5 h-3.5" />
            <span>Simular Avance PoC</span>
          </button>
          <button type="button" onClick={() => void execute(false)} className={MOD15_BTN_PRIMARY}>
            <Scale className="w-3.5 h-3.5" />
            <span>Contabilizar NIIF 15</span>
          </button>
        </div>
      </div>

      {preview && (
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Reconocimiento de ingresos
          </h2>
          <pre className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-mono overflow-x-auto text-[var(--studio-body)]">
            {JSON.stringify(preview, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}

export function Mod15ReportsView() {
  const [reportKey, setReportKey] = useState<
    | 'budget-vs-actual'
    | 'stage-analysis'
    | 'open-issues'
    | 'resources-timesheets'
    | 'profitability'
    | 'evm-portfolio'
  >('budget-vs-actual');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (key: typeof reportKey) => {
    setError(null);
    try {
      const res = await mod15FetchJson<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/projects/reports/${key}`
      );
      setRows(res.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando informe');
    }
  }, []);

  useEffect(() => {
    void run(reportKey);
  }, [reportKey, run]);

  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-4">
      <Mod15Notice error={error} ok={null} />

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap gap-2">
        {(
          [
            ['budget-vs-actual', 'Presupuesto vs Costo Real'],
            ['evm-portfolio', 'Portafolio EVM (CPI / SPI)'],
            ['profitability', 'Rentabilidad por Proyecto'],
            ['stage-analysis', 'Análisis de Etapas'],
            ['open-issues', 'Asuntos Abiertos'],
            ['resources-timesheets', 'Horas por Proyecto'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setReportKey(k)}
            className={`px-3 py-1.5 min-h-[40px] rounded-[8px] text-[12px] font-semibold border cursor-pointer transition-colors ${
              reportKey === k
                ? 'studio-pill-active'
                : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#495F08] dark:text-[#B4D927]" />
          <span>Resultados ({rows.length} filas)</span>
        </h2>

        {reportKey === 'budget-vs-actual' ? (
          <ErpResponsiveTable
            rows={rows}
            rowKey={(r, i) => String(r.projectId ?? i)}
            emptyText="Sin proyectos registrados para analizar presupuesto vs costo real."
            mobileTitle={(r) => (
              <span className="font-medium text-[var(--studio-ink)]">
                {String(r.name ?? '')}
              </span>
            )}
            mobileSubtitle={(r) => (
              <span className="font-mono text-[11px] tabular-nums">
                {String(r.financialProjectCode ?? '—')} · Costo real: {fmtMod15Pyg(r.totalActualCostLc as number)} Gs.
              </span>
            )}
            mobileBadge={(r) => (
              <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border border-[var(--studio-border)]">
                {String(r.healthStatus ?? 'ON_TRACK')}
              </span>
            )}
            columns={[
              {
                key: 'project',
                header: 'Proyecto',
                cellClassName: 'font-medium text-[var(--studio-ink)]',
                render: (r) => (
                  <>
                    <span className="font-mono text-[11px] text-[var(--studio-muted)] mr-1.5">
                      {String(r.financialProjectCode ?? '')}
                    </span>
                    {String(r.name ?? '')}
                  </>
                ),
              },
              {
                key: 'plannedCost',
                header: 'Presup. Costo',
                cellClassName: 'font-mono tabular-nums',
                render: (r) => `${fmtMod15Pyg(r.plannedCostLc as number)} Gs.`,
              },
              {
                key: 'purchasesCost',
                header: 'Compras',
                hideOnMobile: true,
                cellClassName: 'font-mono tabular-nums',
                render: (r) => `${fmtMod15Pyg(r.purchasesCostLc as number)} Gs.`,
              },
              {
                key: 'stockProd',
                header: 'Stock / Prod.',
                hideOnMobile: true,
                cellClassName: 'font-mono tabular-nums',
                render: (r) =>
                  `${fmtMod15Pyg(Number(r.stockCostLc ?? 0) + Number(r.productionCostLc ?? 0))} Gs.`,
              },
              {
                key: 'laborHours',
                header: 'Horas HH',
                hideOnMobile: true,
                cellClassName: 'font-mono tabular-nums',
                render: (r) => `${fmtMod15Pyg(r.laborHoursCostLc as number)} Gs.`,
              },
              {
                key: 'totalActual',
                header: 'Costo Real Total',
                cellClassName: 'font-mono tabular-nums font-semibold text-[var(--studio-ink)]',
                render: (r) => `${fmtMod15Pyg(r.totalActualCostLc as number)} Gs.`,
              },
              {
                key: 'variance',
                header: 'Desviación',
                cellClassName: 'font-mono tabular-nums',
                render: (r) => `${fmtMod15Pyg(Number(r.costVarianceLc ?? 0))} Gs.`,
              },
              {
                key: 'invoicedRev',
                header: 'Ingreso Fact.',
                cellClassName: 'font-mono tabular-nums',
                render: (r) => `${fmtMod15Pyg(r.invoicedRevenueLc as number)} Gs.`,
              },
              {
                key: 'margin',
                header: 'Margen %',
                cellClassName: 'font-mono font-bold text-[#495F08] dark:text-[#B4D927] tabular-nums',
                render: (r) => `${fmtMod15Num(r.grossMarginPct as number)}%`,
              },
              {
                key: 'status',
                header: 'Estado',
                render: (r) => (
                  <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border border-[var(--studio-border)]">
                    {String(r.healthStatus ?? 'ON_TRACK')}
                  </span>
                ),
              },
            ]}
          />
        ) : (
          <ErpResponsiveTable
            rows={rows}
            rowKey={(_, i) => i}
            emptyText="Sin datos registrados para este informe."
            mobileTitle={(r) => (
              <span className="font-mono text-[12px] text-[var(--studio-ink)]">
                {cols.length > 0 && r[cols[0]] !== undefined && r[cols[0]] !== null
                  ? String(r[cols[0]])
                  : 'Registro'}
              </span>
            )}
            columns={cols.map(
              (c): ErpResponsiveColumn<Record<string, unknown>> => ({
                key: c,
                header: c,
                cellClassName: 'font-mono text-[11.5px] whitespace-nowrap tabular-nums',
                render: (r) => (r[c] === null || r[c] === undefined ? '—' : String(r[c])),
              })
            )}
          />
        )}
      </section>
    </div>
  );
}
