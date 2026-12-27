'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  LayoutDashboard,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import type {
  AiInteractionDto,
  AnomalyItemDto,
  DashboardDto,
  DashboardRenderWidgetResult,
  KpiDto,
  KpiEvalDto,
  PyExecutiveAnalyticsSuite,
  SemanticModelDto,
} from '@/modules/reporting/reporting-shared';
import {
  MOD16_BTN_PRIMARY,
  MOD16_BTN_SECONDARY,
  MOD16_INPUT,
  Mod16HorizontalBars,
  Mod16Notice,
  mod16FetchJson,
  mod16StopSubmit,
} from './mod16-client';

export function Mod16DashboardsScreen() {
  const [dashboards, setDashboards] = useState<DashboardDto[]>([]);
  const [selectedDashId, setSelectedDashId] = useState<number>(0);
  const [renderedWidgets, setRenderedWidgets] = useState<DashboardRenderWidgetResult[]>([]);
  const [evaluatedKpis, setEvaluatedKpis] = useState<KpiEvalDto[]>([]);
  const [kpis, setKpis] = useState<KpiDto[]>([]);
  const [pySuite, setPySuite] = useState<PyExecutiveAnalyticsSuite | null>(null);
  const [pyFromDate, setPyFromDate] = useState(() => `${new Date().toISOString().slice(0, 8)}01`);
  const [pyToDate, setPyToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pyTab, setPyTab] = useState<
    | 'SEMAPHORE'
    | 'PNL'
    | 'CASHFLOW'
    | 'MARGIN'
    | 'AGING'
    | 'ABC'
    | 'PROD'
  >('SEMAPHORE');

  // KPI Designer form
  const [kpiCode, setKpiCode] = useState('KPI_CUSTOM_AR');
  const [kpiName, setKpiName] = useState('Cartera Activa de Clientes');
  const [modelCode, setModelCode] = useState('SEM_SALES_ANALYSIS');
  const [measureField, setMeasureField] = useState('total_lc');
  const [goalValue, setGoalValue] = useState('50000000');

  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const renderDash = useCallback(async (dashId: number) => {
    try {
      const res = await mod16FetchJson<{
        dashboard: DashboardDto;
        widgets: DashboardRenderWidgetResult[];
      }>(`/api/v1/reporting/dashboards/${dashId}/render`, { method: 'POST' });
      setRenderedWidgets(res.widgets);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error renderizando dashboard.',
        ok: null,
      });
    }
  }, []);

  const loadPyExecutive = useCallback(async (fromD: string, toD: string) => {
    try {
      const suite = await mod16FetchJson<PyExecutiveAnalyticsSuite>(
        `/api/v1/reporting/executive-py?fromDate=${encodeURIComponent(fromD)}&toDate=${encodeURIComponent(toD)}&asOfDate=${encodeURIComponent(toD)}`
      );
      setPySuite(suite);
    } catch {
      // Silencioso en SSR o empresa sin inicializar; mantiene cockpit operativo
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [dRes, kRes] = await Promise.all([
        mod16FetchJson<{ dashboards: DashboardDto[] }>('/api/v1/reporting/dashboards'),
        mod16FetchJson<{ kpis: KpiDto[]; evaluated: KpiEvalDto[] }>('/api/v1/reporting/kpis'),
      ]);
      setDashboards(dRes.dashboards);
      setKpis(kRes.kpis);
      setEvaluatedKpis(kRes.evaluated);
      if (dRes.dashboards.length > 0 && selectedDashId === 0) {
        const firstId = dRes.dashboards[0].dashboardId;
        setSelectedDashId(firstId);
        await renderDash(firstId);
      }
      await loadPyExecutive(pyFromDate, pyToDate);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando KPIs y dashboards.',
        ok: null,
      });
    }
  }, [loadPyExecutive, pyFromDate, pyToDate, renderDash, selectedDashId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateKpi = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<{ kpi: KpiDto; evaluation: KpiEvalDto }>(
        '/api/v1/reporting/kpis',
        {
          method: 'POST',
          body: JSON.stringify({
            code: kpiCode,
            name: kpiName,
            semanticModelCode: modelCode,
            valueMeasureField: measureField,
            valueAggregation: 'SUM',
            goalValue,
            goalDirection: 'HIGHER_IS_BETTER',
            unitFormat: 'CURRENCY',
          }),
        }
      );
      setNotice({
        error: null,
        ok: `KPI ${res.kpi.code} evaluado con precisión decimal: ${res.evaluation.currentValue} (${res.evaluation.statusLight}).`,
      });
      await loadAll();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando KPI.',
        ok: null,
      });
    }
  };

  const fmtPyg = (n: number | undefined | null) =>
    Math.round(Number(n ?? 0)).toLocaleString('es-PY');

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#6E8B14]" />
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              BI Gerencial Paraguay 2026 (Datos Reales SQL)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="BI Fecha Desde"
              type="date"
              value={pyFromDate}
              onChange={(e) => setPyFromDate(e.target.value)}
              className={`${MOD16_INPUT} !w-auto tabular-nums`}
            />
            <input
              aria-label="BI Fecha Hasta"
              type="date"
              value={pyToDate}
              onChange={(e) => setPyToDate(e.target.value)}
              className={`${MOD16_INPUT} !w-auto tabular-nums`}
            />
            <button
              type="button"
              onClick={() => void loadPyExecutive(pyFromDate, pyToDate)}
              className={`${MOD16_BTN_SECONDARY} min-h-[40px]`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar BI</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['SEMAPHORE', 'Semáforo Fiscal DNIT'],
              ['PNL', 'P&G Comparativo'],
              ['CASHFLOW', 'Cashflow 30/60/90d'],
              ['MARGIN', 'Margen Bruto'],
              ['AGING', 'Aging CxC/CxP'],
              ['ABC', 'ABC Inventario'],
              ['PROD', 'Producción WIP'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPyTab(k)}
              className={`px-3 py-1.5 min-h-[40px] rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
                pyTab === k
                  ? 'studio-pill-active'
                  : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {pySuite && pyTab === 'SEMAPHORE' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px] tabular-nums">
              <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                <div className="text-[var(--studio-muted)]">Estado Global</div>
                <div className="text-[15px] font-bold text-[var(--studio-ink)]">
                  {pySuite.fiscalSemaphore.overallStatus}
                </div>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                <div className="text-[var(--studio-muted)]">Vencimiento Form. 120 IVA</div>
                <div className="font-mono font-semibold text-[var(--studio-ink)]">
                  {pySuite.fiscalSemaphore.nextForm120DueDate}
                </div>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                <div className="text-[var(--studio-muted)]">Vencimiento REI IPS</div>
                <div className="font-mono font-semibold text-[var(--studio-ink)]">
                  {pySuite.fiscalSemaphore.ipsDueDate}
                </div>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                <div className="text-[var(--studio-muted)]">Timbrados / SIFEN Pend.</div>
                <div className="font-mono font-semibold text-[var(--studio-ink)]">
                  {pySuite.fiscalSemaphore.metrics.timbradosTotal} vig. /{' '}
                  {pySuite.fiscalSemaphore.metrics.sifenPendingBatchCount} pend.
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              {pySuite.fiscalSemaphore.alerts.map((a, idx) => (
                <div
                  key={`${a.area}-${idx}`}
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-2 text-[12.5px]"
                >
                  <span className="text-[var(--studio-ink)]">{a.message}</span>
                  <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--studio-border)]">
                    {a.area} · {a.severity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {pySuite && pyTab === 'PNL' && (
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Rubro P&G</th>
                  <th className="px-3 py-2 font-semibold">Actual Gs.</th>
                  <th className="px-3 py-2 font-semibold">Anterior Gs.</th>
                  <th className="px-3 py-2 font-semibold">Variación Gs.</th>
                  <th className="px-3 py-2 font-semibold">Variación %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] tabular-nums">
                {pySuite.pnlComparative.rows.map((r) => (
                  <tr key={r.lineCode}>
                    <td className="px-3 py-2 font-medium text-[var(--studio-ink)]">{r.label}</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(r.currentLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(r.previousLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(r.varianceLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{r.variancePct.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pySuite && pyTab === 'CASHFLOW' && (
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Tramo</th>
                  <th className="px-3 py-2 font-semibold">Cobros CxC</th>
                  <th className="px-3 py-2 font-semibold">Pagos CxP</th>
                  <th className="px-3 py-2 font-semibold">Nómina + IPS</th>
                  <th className="px-3 py-2 font-semibold">Flujo Neto</th>
                  <th className="px-3 py-2 font-semibold">Saldo Proyectado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] tabular-nums">
                {pySuite.cashflowForecast.buckets.map((b) => (
                  <tr key={b.bucketCode}>
                    <td className="px-3 py-2 font-medium text-[var(--studio-ink)]">{b.label}</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(b.arInflowLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(b.apOutflowLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(b.payrollOutflowLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono font-semibold">{fmtPyg(b.netCashflowLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono font-bold text-[#6E8B14]">
                      {fmtPyg(b.projectedClosingCashLc)} Gs.
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pySuite && pyTab === 'MARGIN' && (
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Producto</th>
                  <th className="px-3 py-2 font-semibold">Cant.</th>
                  <th className="px-3 py-2 font-semibold">Venta Neta</th>
                  <th className="px-3 py-2 font-semibold">Costo CMV</th>
                  <th className="px-3 py-2 font-semibold">Utilidad Bruta</th>
                  <th className="px-3 py-2 font-semibold">Margen %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] tabular-nums">
                {pySuite.grossMargin.byProduct.map((p) => (
                  <tr key={p.itemCode}>
                    <td className="px-3 py-2 text-[var(--studio-ink)]">
                      <span className="font-mono text-[11px] text-[var(--studio-muted)] mr-1.5">{p.itemCode}</span>
                      {p.description}
                    </td>
                    <td className="px-3 py-2 font-mono">{p.qtySold}</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(p.netSalesLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(p.cogsLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono font-semibold">{fmtPyg(p.grossProfitLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono font-bold text-[#6E8B14]">{p.marginPct.toFixed(2)}%</td>
                  </tr>
                ))}
                {pySuite.grossMargin.byProduct.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-[var(--studio-muted)]">
                      Sin ventas registradas en el rango seleccionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {pySuite && pyTab === 'AGING' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px] tabular-nums">
            <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[var(--studio-muted)]">Total CxC / Vencido</div>
              <div className="font-mono font-bold text-[var(--studio-ink)]">
                {fmtPyg(pySuite.aging.summary.totalReceivablesLc)} Gs. ({fmtPyg(pySuite.aging.summary.overdueReceivablesLc)} venc.)
              </div>
            </div>
            <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[var(--studio-muted)]">Total CxP / Vencido</div>
              <div className="font-mono font-bold text-[var(--studio-ink)]">
                {fmtPyg(pySuite.aging.summary.totalPayablesLc)} Gs. ({fmtPyg(pySuite.aging.summary.overduePayablesLc)} venc.)
              </div>
            </div>
            <div className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[var(--studio-muted)]">Posición Neta Corto Plazo</div>
              <div className="font-mono font-bold text-[#6E8B14]">
                {fmtPyg(pySuite.aging.summary.netPositionLc)} Gs.
              </div>
            </div>
          </div>
        )}

        {pySuite && pyTab === 'ABC' && (
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">SKU</th>
                  <th className="px-3 py-2 font-semibold">Stock Valorizado</th>
                  <th className="px-3 py-2 font-semibold">Salidas COGS</th>
                  <th className="px-3 py-2 font-semibold">Rotación</th>
                  <th className="px-3 py-2 font-semibold">DIO (días)</th>
                  <th className="px-3 py-2 font-semibold">Clase ABC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] tabular-nums">
                {pySuite.inventoryAbc.rows.map((r) => (
                  <tr key={r.itemId}>
                    <td className="px-3 py-2 text-[var(--studio-ink)]">
                      <span className="font-mono text-[11px] text-[var(--studio-muted)] mr-1.5">{r.itemCode}</span>
                      {r.itemName}
                    </td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(r.stockValueLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(r.cogsOutLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono">{r.turnoverRatio.toFixed(2)}x</td>
                    <td className="px-3 py-2 font-mono">{r.dioDays} d</td>
                    <td className="px-3 py-2 font-mono font-bold">{r.abcClass}</td>
                  </tr>
                ))}
                {pySuite.inventoryAbc.rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-[var(--studio-muted)]">
                      Sin artículos en inventario para clasificar ABC.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {pySuite && pyTab === 'PROD' && (
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Orden</th>
                  <th className="px-3 py-2 font-semibold">Producto</th>
                  <th className="px-3 py-2 font-semibold">Plan / Comp.</th>
                  <th className="px-3 py-2 font-semibold">Yield %</th>
                  <th className="px-3 py-2 font-semibold">Costo Insumo</th>
                  <th className="px-3 py-2 font-semibold">Varianza</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)] tabular-nums">
                {pySuite.productionVariance.rows.map((o) => (
                  <tr key={o.docEntry}>
                    <td className="px-3 py-2 font-mono">{o.docNumFormatted}</td>
                    <td className="px-3 py-2 text-[var(--studio-ink)]">{o.parentItemName}</td>
                    <td className="px-3 py-2 font-mono">{o.plannedQty} / {o.completedQty}</td>
                    <td className="px-3 py-2 font-mono">{o.yieldPct.toFixed(2)}%</td>
                    <td className="px-3 py-2 font-mono">{fmtPyg(o.inputCostLc)} Gs.</td>
                    <td className="px-3 py-2 font-mono font-semibold">{fmtPyg(o.totalVarianceLc)} Gs.</td>
                  </tr>
                ))}
                {pySuite.productionVariance.rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-[var(--studio-muted)]">
                      Sin órdenes de fabricación registradas en el rango.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutDashboard className="w-4 h-4 text-[#556D10]" />
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Cockpit Ejecutivo y Diseñador de KPIs (Pervasive Analytics)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Seleccionar Dashboard"
              value={selectedDashId}
              onChange={(e) => {
                const id = Number(e.target.value);
                setSelectedDashId(id);
                void renderDash(id);
              }}
              className={MOD16_INPUT}
            >
              {dashboards.map((d) => (
                <option key={d.dashboardId} value={d.dashboardId}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
            {selectedDashId > 0 && (
              <button
                type="button"
                onClick={() => renderDash(selectedDashId)}
                className={MOD16_BTN_SECONDARY}
              >
                Actualizar
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {evaluatedKpis.map((k) => {
            const dotColor =
              k.statusLight === 'GREEN'
                ? 'bg-[#556D10]'
                : k.statusLight === 'RED'
                  ? 'bg-[#B42318]'
                  : 'bg-[#B45309]';
            return (
              <div
                key={k.kpiId}
                className="rounded-[11px] p-3.5 border border-[var(--studio-border)] bg-[var(--studio-surface)] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--studio-muted)]">
                    {k.name}
                  </span>
                  <span className={`w-2.5 h-2.5 rounded-full ${dotColor}`} title={k.statusLight} />
                </div>
                <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
                  {k.unitFormat === 'CURRENCY'
                    ? `Gs. ${Number(k.currentValue).toLocaleString('es-PY')}`
                    : k.currentValue}
                </p>
                <p className="text-[11px] text-[var(--studio-muted)] font-mono">
                  {k.code} · Meta {k.goalValue ?? '-'} {k.deltaPct ? `· Δ ${k.deltaPct}%` : ''}
                </p>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {renderedWidgets.map((w) => {
            if (w.kpiEval) return null;
            const rows = w.rows ?? [];
            const cols = w.columns ?? [];
            const labelKey = cols[0] ?? 'label';
            const valKey = cols[cols.length - 1] ?? 'val';
            const chartItems = rows.slice(0, 6).map((r) => ({
              label: String(r[labelKey] ?? '-'),
              value: Number(r[valKey] ?? 0),
            }));
            return (
              <div key={w.widgetId} className="space-y-3">
                <Mod16HorizontalBars title={w.title} items={chartItems} />
              </div>
            );
          })}
        </div>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Definir Nuevo KPI sobre Modelo Semántico ({kpis.length} activos)
          </h3>
          <Activity className="w-4 h-4 text-[var(--studio-muted)]" />
        </div>
        <form
          onSubmit={(e) => {
            mod16StopSubmit(e);
            void handleCreateKpi();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Código</label>
            <input
              value={kpiCode}
              onChange={(e) => setKpiCode(e.target.value)}
              className={`${MOD16_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Nombre</label>
            <input
              value={kpiName}
              onChange={(e) => setKpiName(e.target.value)}
              className={MOD16_INPUT}
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Modelo Semántico
            </label>
            <select
              value={modelCode}
              onChange={(e) => {
                setModelCode(e.target.value);
                if (e.target.value === 'SEM_GL_BALANCES') setMeasureField('debit_lc');
                else if (e.target.value === 'SEM_INVENTORY_STATUS') setMeasureField('inventory_value_lc');
                else if (e.target.value === 'SEM_BP_RECEIVABLES') setMeasureField('open_receivables_lc');
                else setMeasureField('total_lc');
              }}
              className={MOD16_INPUT}
            >
              <option value="SEM_SALES_ANALYSIS">Ventas y Facturación</option>
              <option value="SEM_GL_BALANCES">Libro Mayor y Costos</option>
              <option value="SEM_INVENTORY_STATUS">Inventario Valorizado</option>
              <option value="SEM_BP_RECEIVABLES">Cuentas por Cobrar/Pagar</option>
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Meta PYG</label>
            <input
              value={goalValue}
              onChange={(e) => setGoalValue(e.target.value)}
              className={`${MOD16_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-2">
            <button type="submit" className={`${MOD16_BTN_PRIMARY} w-full justify-center`}>
              <Plus className="w-3.5 h-3.5" /> Crear KPI
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function Mod16PivotScreen() {
  const [models, setModels] = useState<SemanticModelDto[]>([]);
  const [modelCode, setModelCode] = useState('SEM_SALES_ANALYSIS');
  const [rowDim, setRowDim] = useState('bp_name');
  const [colDim, setColDim] = useState('currency_code');
  const [measureField, setMeasureField] = useState('total_lc');
  const [agg, setAgg] = useState<'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX'>('SUM');
  const [pivotData, setPivotData] = useState<{
    columns: string[];
    rows: Array<Record<string, unknown>>;
    grandTotal: string;
    rowCount: number;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const activeModel = models.find((m) => m.modelCode === modelCode) ?? models[0];

  const runPivot = useCallback(
    async (
      mCode = modelCode,
      rDim = rowDim,
      cDim = colDim,
      mField = measureField,
      a = agg
    ) => {
      setNotice({ error: null, ok: null });
      try {
        const res = await mod16FetchJson<NonNullable<typeof pivotData>>(
          `/api/v1/reporting/semantic-models/${encodeURIComponent(mCode)}/pivot`,
          {
            method: 'POST',
            body: JSON.stringify({
              rowDimensions: [rDim].filter(Boolean),
              colDimension: cDim === 'NONE' ? null : cDim,
              measureField: mField,
              agg: a,
            }),
          }
        );
        setPivotData(res);
      } catch (e) {
        setNotice({
          error: e instanceof Error ? e.message : 'Error ejecutando análisis Pivot.',
          ok: null,
        });
      }
    },
    [agg, colDim, measureField, modelCode, rowDim]
  );

  useEffect(() => {
    mod16FetchJson<{ models: SemanticModelDto[] }>('/api/v1/reporting/semantic-models')
      .then((d) => {
        setModels(d.models);
        if (d.models.length > 0) {
          const first = d.models[0];
          setModelCode(first.modelCode);
          const d0 = first.dimensions[0]?.field ?? 'bp_name';
          const m0 = first.measures[0]?.field ?? 'total_lc';
          setRowDim(d0);
          setColDim('NONE');
          setMeasureField(m0);
          void runPivot(first.modelCode, d0, 'NONE', m0, 'SUM');
        }
      })
      .catch(() => undefined);
  }, [runPivot]);

  const handleModelChange = (nextCode: string) => {
    setModelCode(nextCode);
    const nextModel = models.find((m) => m.modelCode === nextCode);
    if (nextModel) {
      const d0 = nextModel.dimensions[0]?.field ?? '';
      const m0 = nextModel.measures[0]?.field ?? '';
      setRowDim(d0);
      setColDim('NONE');
      setMeasureField(m0);
      void runPivot(nextCode, d0, 'NONE', m0, agg);
    }
  };

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Análisis Interactivo Multidimensional (Pivot / Cubos)
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Agrupaciones dinámicas con validación automática de monotonicidad monetaria (no suma PYG + USD).
            </p>
          </div>
          <Table2 className="w-4 h-4 text-[#556D10]" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Modelo Semántico
            </label>
            <select
              value={modelCode}
              onChange={(e) => handleModelChange(e.target.value)}
              className={MOD16_INPUT}
            >
              {models.map((m) => (
                <option key={m.modelCode} value={m.modelCode}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Dimensión Fila
            </label>
            <select
              value={rowDim}
              onChange={(e) => setRowDim(e.target.value)}
              className={MOD16_INPUT}
            >
              {(activeModel?.dimensions ?? []).map((d) => (
                <option key={d.field} value={d.field}>
                  {d.label} ({d.field})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Dimensión Columna
            </label>
            <select
              value={colDim}
              onChange={(e) => setColDim(e.target.value)}
              className={MOD16_INPUT}
            >
              <option value="NONE">(Sin columna)</option>
              {(activeModel?.dimensions ?? []).map((d) => (
                <option key={d.field} value={d.field}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Medida</label>
            <select
              value={measureField}
              onChange={(e) => setMeasureField(e.target.value)}
              className={MOD16_INPUT}
            >
              {(activeModel?.measures ?? []).map((m) => (
                <option key={m.field} value={m.field}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 flex gap-1.5">
            <select
              aria-label="Agregación"
              value={agg}
              onChange={(e) =>
                setAgg(e.target.value as 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX')
              }
              className={MOD16_INPUT}
            >
              <option value="SUM">SUM</option>
              <option value="AVG">AVG</option>
              <option value="COUNT">COUNT</option>
              <option value="MAX">MAX</option>
              <option value="MIN">MIN</option>
            </select>
            <button
              type="button"
              onClick={() => runPivot()}
              className={MOD16_BTN_PRIMARY}
            >
              <Play className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {pivotData && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
                Tabla Pivot ({pivotData.rows.length} grupos)
              </h3>
              <span className="text-[12px] font-mono font-bold text-[#556D10] dark:text-[#D9F99D]">
                Total General: {Number(pivotData.grandTotal).toLocaleString('es-PY')}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                    {pivotData.columns.map((c) => (
                      <th key={c} className="py-2 px-2.5 font-semibold whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pivotData.rows.map((r, i) => (
                    <tr key={i} className="border-b border-[var(--studio-border)]/45">
                      {pivotData.columns.map((c) => (
                        <td
                          key={c}
                          className="py-1.5 px-2.5 font-mono text-[12px] tabular-nums whitespace-nowrap"
                        >
                          {String(r[c] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5">
            <Mod16HorizontalBars
              title="Distribución visual por grupo"
              items={pivotData.rows.map((r) => ({
                label: String(r[rowDim] ?? r[pivotData.columns[0]] ?? '-'),
                value: Number(r.metric_val ?? r.measure_value ?? 0),
              }))}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function Mod16AiCopilotScreen() {
  const [prompt, setPrompt] = useState('Top clientes por facturación total en PYG');
  const [history, setHistory] = useState<AiInteractionDto[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyItemDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const loadHistory = useCallback(async () => {
    try {
      const res = await mod16FetchJson<{ history: AiInteractionDto[] }>(
        '/api/v1/reporting/ai/ask'
      );
      setHistory(res.history);
    } catch {
      // ignore initial history load error
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const askPrompt = async (textOverride?: string) => {
    const q = (textOverride ?? prompt).trim();
    if (!q) return;
    setBusy(true);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<{ interaction: AiInteractionDto }>(
        '/api/v1/reporting/ai/ask',
        {
          method: 'POST',
          body: JSON.stringify({ prompt: q }),
        }
      );
      setHistory((prev) => [res.interaction, ...prev]);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error consultando al Copiloto IA.',
        ok: null,
      });
    } finally {
      setBusy(false);
    }
  };

  const runScan = async () => {
    setBusy(true);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod16FetchJson<{ scannedAt: string; anomalies: AnomalyItemDto[] }>(
        '/api/v1/reporting/ai/anomaly-scan',
        { method: 'POST' }
      );
      setAnomalies(res.anomalies);
      setNotice({
        error: null,
        ok: `Escáner determinístico completado (${res.anomalies.length} hallazgos).`,
      });
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error ejecutando escáner de anomalías.',
        ok: null,
      });
    } finally {
      setBusy(false);
    }
  };

  const suggestions = [
    'Top clientes por facturación total en PYG',
    'Saldos pendientes de clientes en cartera',
    'Valorización actual de inventario por artículo',
    'Balance de cuentas contables con movimientos',
  ];

  return (
    <div className="space-y-5">
      <Mod16Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-[#556D10]" />
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Copiloto IA Analítico (NL2SQL Determinístico & Auditado)
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={runScan}
            className={MOD16_BTN_SECONDARY}
          >
            <ShieldAlert className="w-3.5 h-3.5" /> Ejecutar Escáner de Anomalías
          </button>
        </div>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Los cálculos numéricos nunca provienen del modelo de lenguaje: cada pregunta genera una consulta SQL validada por el sandbox de 7 barreras y ejecutada sobre PostgreSQL en modo solo lectura.
        </p>

        <form
          onSubmit={(e) => {
            mod16StopSubmit(e);
            void askPrompt();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Consultá sobre ventas, cartera por cobrar, inventario o cuentas contables..."
            className={`${MOD16_INPUT} flex-1 min-w-[240px]`}
          />
          <button type="submit" disabled={busy} className={MOD16_BTN_PRIMARY}>
            <Send className="w-3.5 h-3.5" /> {busy ? 'Analizando...' : 'Consultar'}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setPrompt(s);
                void askPrompt(s);
              }}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-ink)] hover:border-[#556D10] cursor-pointer"
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      {anomalies.length > 0 && (
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2.5">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
            Alertas y Anomalías Detectadas
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {anomalies.map((a, i) => (
              <div
                key={i}
                className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-[var(--studio-ink)]">{a.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      a.severity === 'HIGH'
                        ? 'bg-[#B42318]/15 text-[#B42318] dark:text-[#FCA5A5]'
                        : 'bg-[#B45309]/15 text-[#B45309] dark:text-[#FCD34D]'
                    }`}
                  >
                    {a.severity}
                  </span>
                </div>
                <p className="text-[12px] text-[var(--studio-muted)]">{a.detail}</p>
                <p className="text-[11px] font-mono text-[var(--studio-ink)]">
                  Ref: {a.referenceCode} · {a.metricValue}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="space-y-4">
        {history.map((item) => {
          const rows = item.deterministicData ?? [];
          const cols = rows.length > 0 ? Object.keys(rows[0]) : [];
          return (
            <article
              key={item.interactionId}
              className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                  &ldquo;{item.userPrompt}&rdquo;
                </p>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold ${
                    item.astValidationPassed
                      ? 'bg-[#556D10]/15 text-[#3B4D0B] dark:text-[#D9F99D]'
                      : 'bg-[#B42318]/15 text-[#B42318] dark:text-[#FCA5A5]'
                  }`}
                >
                  {item.astValidationPassed ? 'AST VERIFICADO' : 'BLOQUEADO'} ·{' '}
                  {item.executionTimeMs} ms
                </span>
              </div>

              <p className="text-[13px] text-[var(--studio-ink)] whitespace-pre-line">
                {item.assistantResponseMd}
              </p>

              {item.generatedSql && (
                <pre className="p-2.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[11px] font-mono text-[var(--studio-muted)] overflow-x-auto">
                  {item.generatedSql}
                </pre>
              )}

              {rows.length > 0 && (
                <div className="overflow-x-auto max-h-[260px]">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                        {cols.map((c) => (
                          <th key={c} className="py-1.5 px-2 font-semibold whitespace-nowrap">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, ri) => (
                        <tr key={ri} className="border-b border-[var(--studio-border)]/40">
                          {cols.map((c) => (
                            <td key={c} className="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap">
                              {String(r[c] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
