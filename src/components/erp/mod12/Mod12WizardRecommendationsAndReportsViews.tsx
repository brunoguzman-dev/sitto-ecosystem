'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckSquare,
  GitBranch,
  Play,
} from 'lucide-react';
import {
  fmtMod12Num,
  MOD12_BTN_PRIMARY,
  MOD12_INPUT,
  mod12FetchJson,
  Mod12Notice,
  type Mod12OverviewData,
} from './mod12-client';

export function Mod12WizardView() {
  const [scenarios, setScenarios] = useState<Array<Record<string, unknown>>>([]);
  const [forecasts, setForecasts] = useState<Array<Record<string, unknown>>>([]);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);
  const [pegging, setPegging] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [name, setName] = useState('Escenario MRP Mensual');
  const [startDate, setStartDate] = useState('2026-11-15');
  const [endDate, setEndDate] = useState('2027-01-31');
  const [runScope, setRunScope] = useState<'BY_COMPANY' | 'BY_WAREHOUSE'>('BY_COMPANY');
  const [policy, setPolicy] = useState<'MIN_LEVEL' | 'MIN_AND_MAX' | 'MAX_LEVEL' | 'NONE'>('MIN_LEVEL');
  const [forecastId, setForecastId] = useState('');
  const [transferFirst, setTransferFirst] = useState(true);

  const loadRunArtifacts = useCallback(async (runId: number) => {
    const [resR, pegR] = await Promise.all([
      mod12FetchJson<{ results: Array<Record<string, unknown>> }>(`/api/v1/mrp/runs/${runId}/results`),
      mod12FetchJson<{ pegging: Array<Record<string, unknown>> }>(`/api/v1/mrp/runs/${runId}/pegging`),
    ]);
    setResults(resR.results);
    setPegging(pegR.pegging);
    setActiveRunId(runId);
  }, []);

  const load = useCallback(async () => {
    try {
      const ov = await mod12FetchJson<Mod12OverviewData>('/api/v1/mrp/overview');
      setScenarios(ov.scenarios);
      setForecasts(ov.forecasts);
      const firstRun = ov.kpis.lastRunId;
      if (firstRun && !activeRunId) {
        await loadRunArtifacts(firstRun);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando escenarios MRP.');
    }
  }, [activeRunId, loadRunArtifacts]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSaveAndRun = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const scRes = await mod12FetchJson<{ scenario: Record<string, unknown> }>('/api/v1/mrp/scenarios', {
        method: 'POST',
        body: JSON.stringify({
          name,
          startDate,
          endDate,
          runScope,
          inventoryLevelPolicy: policy,
          forecastId: forecastId ? Number(forecastId) : null,
          considerWhseTransferFirst: transferFirst,
          autoIncludeBomComponents: true,
        }),
      });
      const scId = Number(scRes.scenario.scenario_id);
      const runRes = await mod12FetchJson<{
        run: Record<string, unknown>;
        results: Array<Record<string, unknown>>;
        pegging: Array<Record<string, unknown>>;
      }>(`/api/v1/mrp/scenarios/${scId}/run`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setActiveRunId(Number(runRes.run.run_id));
      setResults(runRes.results);
      setPegging(runRes.pegging);
      setOk(
        `Corrida #${String(runRes.run.run_id)} completada: ${String(runRes.run.recommendations_count)} recomendaciones y profundidad BOM ${String(runRes.run.max_bom_depth)}.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando asistente MRP.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod12Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Asistente MRP en 6 Pasos — Configuración de Escenario
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Nombre del Escenario</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Inicio Horizonte</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Fin Horizonte</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Alcance</label>
            <select value={runScope} onChange={(e) => setRunScope(e.target.value as 'BY_COMPANY' | 'BY_WAREHOUSE')} className={MOD12_INPUT}>
              <option value="BY_COMPANY">Por Compañía (Consolidado)</option>
              <option value="BY_WAREHOUSE">Por Almacén</option>
            </select>
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Política Stock Seguridad</label>
            <select
              value={policy}
              onChange={(e) => setPolicy(e.target.value as 'MIN_LEVEL' | 'MIN_AND_MAX' | 'MAX_LEVEL' | 'NONE')}
              className={MOD12_INPUT}
            >
              <option value="MIN_LEVEL">Stock Mínimo</option>
              <option value="MIN_AND_MAX">Mínimo y Máximo</option>
              <option value="MAX_LEVEL">Nivel Máximo</option>
              <option value="NONE">Sin stock de seguridad</option>
            </select>
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Previsión Vinculada</label>
            <select value={forecastId} onChange={(e) => setForecastId(e.target.value)} className={MOD12_INPUT}>
              <option value="">Sin previsión externa</option>
              {forecasts.map((f) => (
                <option key={String(f.forecast_id)} value={String(f.forecast_id)}>
                  {String(f.code)} — {String(f.name)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-ink)] cursor-pointer">
            <input type="checkbox" checked={transferFirst} onChange={(e) => setTransferFirst(e.target.checked)} />
            <span>Priorizar traslado entre almacenes antes de comprar</span>
          </label>
          <button type="button" disabled={busy} onClick={onSaveAndRun} className={MOD12_BTN_PRIMARY}>
            <Play className="w-4 h-4" />
            <span>Guardar y Ejecutar Motor MRP</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Matriz de Resultados MRP {activeRunId ? `(Corrida #${activeRunId})` : ''}
            </h2>
            <span className="text-[12px] text-[var(--studio-muted)]">{scenarios.length} escenario(s)</span>
          </div>
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)]">Artículo (LLC)</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)]">Fecha</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)] text-right">Inicial</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)] text-right">Demanda</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)] text-right">Rec.</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)] text-right">Final</th>
                </tr>
              </thead>
              <tbody>
                {results.slice(0, 25).map((r) => (
                  <tr key={String(r.result_id)} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-2.5 font-bold">
                      {String(r.item_code)} (N{String(r.low_level_code)})
                    </td>
                    <td className="py-2 px-2.5 tabular-nums">{String(r.bucket_date).slice(0, 10)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{fmtMod12Num(r.opening_stock_qty as string)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{fmtMod12Num(r.gross_demand_qty as string)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums font-bold">
                      {fmtMod12Num(r.recommended_receipt_qty as string)}
                    </td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{fmtMod12Num(r.closing_stock_qty as string)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#556D10]" />
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Trazabilidad Pegging Demanda / Oferta</h2>
          </div>
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)]">Artículo</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)]">Flujo / Origen</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)]">Fecha</th>
                  <th className="py-2 px-2.5 font-semibold text-[var(--studio-muted)] text-right">Cantidad</th>
                </tr>
              </thead>
              <tbody>
                {pegging.slice(0, 25).map((p) => (
                  <tr key={String(p.pegging_id)} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-2.5 font-bold">{String(p.item_code)}</td>
                    <td className="py-2 px-2.5">
                      {String(p.flow_direction)} · {String(p.source_type)}
                    </td>
                    <td className="py-2 px-2.5 tabular-nums">{String(p.event_date).slice(0, 10)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{fmtMod12Num(p.quantity as string)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function Mod12RecommendationsView() {
  const [runId, setRunId] = useState<number | null>(null);
  const [recs, setRecs] = useState<Array<Record<string, unknown>>>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [consMode, setConsMode] = useState<'CONSOLIDATE_PO_BY_VENDOR' | 'CONSOLIDATE_PO_BY_VENDOR_AND_DATE' | 'ONE_DOC_PER_RECOMMENDATION'>('CONSOLIDATE_PO_BY_VENDOR');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const ov = await mod12FetchJson<Mod12OverviewData>('/api/v1/mrp/overview');
      const rId = ov.kpis.lastRunId;
      if (rId) {
        setRunId(rId);
        const recRes = await mod12FetchJson<{ recommendations: Array<Record<string, unknown>> }>(
          `/api/v1/mrp/runs/${rId}/recommendations`
        );
        setRecs(recRes.recommendations);
        setSelectedIds(
          recRes.recommendations
            .filter((r) => r.status === 'RECOMMENDED' || r.status === 'SELECTED')
            .map((r) => Number(r.recommendation_id))
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando recomendaciones MRP.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onConvert = async () => {
    if (!runId || selectedIds.length === 0) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod12FetchJson<{
        convertedCount: number;
        purchaseOrdersCreated: unknown[];
        productionOrdersCreated: unknown[];
        transferRequestsCreated: unknown[];
      }>(`/api/v1/mrp/runs/${runId}/recommendations/convert`, {
        method: 'POST',
        body: JSON.stringify({
          recommendationIds: selectedIds,
          poConsolidationMode: consMode,
          continueOnError: true,
        }),
      });
      setOk(
        `Conversión masiva completada: ${res.convertedCount} recomendaciones -> ${res.purchaseOrdersCreated.length} PO(s), ${res.productionOrdersCreated.length} Orden(es) de Fabricación, ${res.transferRequestsCreated.length} Traslado(s).`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error convirtiendo recomendaciones.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod12Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Recomendaciones de Pedido (ObjType 199){runId ? ` · Corrida #${runId}` : ''}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={consMode}
              onChange={(e) =>
                setConsMode(
                  e.target.value as
                    | 'CONSOLIDATE_PO_BY_VENDOR'
                    | 'CONSOLIDATE_PO_BY_VENDOR_AND_DATE'
                    | 'ONE_DOC_PER_RECOMMENDATION'
                )
              }
              className="px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px]"
            >
              <option value="CONSOLIDATE_PO_BY_VENDOR">Consolidar PO por Proveedor</option>
              <option value="CONSOLIDATE_PO_BY_VENDOR_AND_DATE">Consolidar PO por Proveedor y Fecha</option>
              <option value="ONE_DOC_PER_RECOMMENDATION">Un documento por línea</option>
            </select>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={onConvert}
              className={MOD12_BTN_PRIMARY}
            >
              <CheckSquare className="w-4 h-4" />
              <span>Convertir ({selectedIds.length}) a Documentos Reales</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] studio-elevated">
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Sel.</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Tipo Orden</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Artículo</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Almacén</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Cantidad</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Emisión / Entrega</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Estado</th>
              </tr>
            </thead>
            <tbody>
              {recs.map((r) => {
                const rid = Number(r.recommendation_id);
                const checked = selectedIds.includes(rid);
                const canConvert = r.status === 'RECOMMENDED' || r.status === 'SELECTED';
                return (
                  <tr key={rid} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-3">
                      <input
                        type="checkbox"
                        disabled={!canConvert}
                        checked={checked}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, rid] : prev.filter((id) => id !== rid)
                          )
                        }
                      />
                    </td>
                    <td className="py-2 px-3 font-semibold">{String(r.order_type)}</td>
                    <td className="py-2 px-3 font-bold text-[var(--studio-ink)]">{String(r.item_code)}</td>
                    <td className="py-2 px-3">
                      {r.from_warehouse_code
                        ? `${String(r.from_warehouse_code)} -> ${String(r.warehouse_code)}`
                        : String(r.warehouse_code)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{fmtMod12Num(r.user_adjusted_qty as string)}</td>
                    <td className="py-2 px-3 tabular-nums">
                      {String(r.release_date).slice(0, 10)} / {String(r.due_date).slice(0, 10)}
                    </td>
                    <td className="py-2 px-3 font-medium">
                      {String(r.status)}
                      {r.exception_code ? ` (${String(r.exception_code)})` : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function Mod12ReportsView() {
  const [reportType, setReportType] = useState<
    'exceptions' | 'forecast-accuracy' | 'projected-spend' | 'capacity-preview'
  >('exceptions');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);

  const runReport = useCallback(async () => {
    setError(null);
    try {
      const res = await mod12FetchJson<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/mrp/reports/${reportType}`
      );
      setRows(res.rows ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando informe MRP.');
    }
  }, [reportType]);

  useEffect(() => {
    void runReport();
  }, [runReport]);

  const cols = rows.length > 0 ? Object.keys(rows[0]).slice(0, 7) : [];

  return (
    <div className="space-y-4">
      <Mod12Notice error={error} ok={null} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Informe MRP</label>
            <select
              value={reportType}
              onChange={(e) =>
                setReportType(
                  e.target.value as
                    | 'exceptions'
                    | 'forecast-accuracy'
                    | 'projected-spend'
                    | 'capacity-preview'
                )
              }
              className={MOD12_INPUT}
            >
              <option value="exceptions">Excepciones y Retrasos de Emisión</option>
              <option value="forecast-accuracy">Precisión de Previsiones (MAPE)</option>
              <option value="projected-spend">Proyección de Compras por Proveedor</option>
              <option value="capacity-preview">Carga Proyectada de Planta</option>
            </select>
          </div>
          <div>
            <button type="button" onClick={runReport} className={MOD12_BTN_PRIMARY}>
              <BarChart3 className="w-4 h-4" />
              <span>Consultar Informe</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] studio-elevated">
                {cols.map((c) => (
                  <th key={c} className="py-2 px-3 font-semibold text-[var(--studio-muted)]">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx} className="border-b border-[var(--studio-border)] last:border-0">
                  {cols.map((c) => (
                    <td key={c} className="py-2 px-3 tabular-nums text-[var(--studio-ink)]">
                      {r[c] === null || r[c] === undefined ? '—' : String(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={Math.max(1, cols.length)} className="py-4 px-3 text-center text-[var(--studio-muted)]">
                    Sin excepciones o registros para este informe.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
