'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PackageCheck, Plus, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react';
import {
  fmtMod12Num,
  fmtMod12Pyg,
  MOD12_BTN_PRIMARY,
  MOD12_BTN_SECONDARY,
  MOD12_INPUT,
  mod12FetchJson,
  Mod12Notice,
  mod12StopSubmit,
  type Mod12OverviewData,
} from './mod12-client';

interface Mod12ReplenishRule {
  itemId: number;
  itemCode: string;
  itemName: string;
  uomCode: string;
  warehouseCode: string;
  inStockQty: number;
  committedQty: number;
  orderedQty: number;
  availableQty: number;
  minStockQty: number;
  reorderPointQty: number;
  maxStockQty: number;
  shortageQty: number;
  suggestedQty: number;
  needsReplenishment: boolean;
  routeType: 'MAKE' | 'BUY';
  unitCostLc: number;
  estimatedTotalLc: number;
  preferredVendorCode: string | null;
}

interface Mod12ReplenishData {
  summary: {
    totalEvaluated: number;
    itemsBelowMin: number;
    buyCount: number;
    makeCount: number;
    estimatedSpendLc: number;
  };
  rules: Mod12ReplenishRule[];
}

export function Mod12OverviewHub() {
  const [data, setData] = useState<Mod12OverviewData | null>(null);
  const [replenish, setReplenish] = useState<Mod12ReplenishData | null>(null);
  const [onlyBelowMin, setOnlyBelowMin] = useState(true);
  const [repSearch, setRepSearch] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<Record<string, boolean>>({});
  const [customQtys, setCustomQtys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [intCode, setIntCode] = useState('');
  const [intName, setIntName] = useState('');
  const [intFreq, setIntFreq] = useState<'EVERY_N_DAYS' | 'WEEKLY' | 'MONTHLY'>('EVERY_N_DAYS');
  const [intDays, setIntDays] = useState('10');

  const load = useCallback(async () => {
    try {
      const [ov, rep] = await Promise.all([
        mod12FetchJson<Mod12OverviewData>('/api/v1/mrp/overview'),
        mod12FetchJson<Mod12ReplenishData>('/api/v1/mrp/replenishment'),
      ]);
      setData(ov);
      setReplenish(rep);
      setSelectedCodes((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const next: Record<string, boolean> = {};
        for (const r of rep.rules) {
          if (r.needsReplenishment) next[r.itemCode] = true;
        }
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Centro MRP.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const executeReplenish = async (targetRules: Mod12ReplenishRule[]) => {
    const lines = targetRules
      .map((r) => {
        const qty = Number(customQtys[r.itemCode] ?? r.suggestedQty ?? 0);
        return {
          itemCode: r.itemCode,
          warehouseCode: r.warehouseCode,
          quantity: qty,
          routeType: r.routeType,
          vendorBpCode: r.preferredVendorCode,
        };
      })
      .filter((l) => l.quantity > 0);
    if (!lines.length) {
      setError('Seleccioná al menos un artículo con cantidad mayor a cero para reponer.');
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod12FetchJson<{
        totalCreated: number;
        productionOrdersCreated: Array<{ docNum: number }>;
        purchaseOrdersCreated: Array<{ docNum: number }>;
      }>('/api/v1/mrp/replenishment', {
        method: 'POST',
        body: JSON.stringify({ lines }),
      });
      setOk(
        `Reposición ejecutada: ${res.productionOrdersCreated.length} orden(es) de producción y ${res.purchaseOrdersCreated.length} orden(es)/solicitud(es) de compra generadas.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando reposición rápida.');
    } finally {
      setBusy(false);
    }
  };

  const visibleRules = (replenish?.rules ?? []).filter((r) => {
    if (onlyBelowMin && !r.needsReplenishment) return false;
    if (!repSearch.trim()) return true;
    const q = repSearch.trim().toLowerCase();
    return r.itemCode.toLowerCase().includes(q) || r.itemName.toLowerCase().includes(q);
  });

  const selectedRules = visibleRules.filter((r) => selectedCodes[r.itemCode]);

  const onSaveInterval = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod12FetchJson('/api/v1/mrp/setup/order-intervals', {
        method: 'POST',
        body: JSON.stringify({
          code: intCode,
          name: intName || intCode,
          frequencyType: intFreq,
          intervalDays: Number(intDays) || 7,
        }),
      });
      setIntCode('');
      setIntName('');
      setOk('Intervalo de pedido guardado.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando intervalo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod12Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Reposición rápida (Reglas de stock mínimo real)
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
              Detecta faltantes desde tu catálogo de Inventario y genera órdenes de compra o fabricación en un clic.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || selectedRules.length === 0}
            onClick={() => void executeReplenish(selectedRules)}
            className={MOD12_BTN_PRIMARY}
          >
            <PackageCheck className="w-4 h-4" />
            <span>Generar órdenes seleccionadas ({selectedRules.length})</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Bajo stock mínimo', val: replenish ? String(replenish.summary.itemsBelowMin) : '—' },
            { label: 'Para comprar', val: replenish ? String(replenish.summary.buyCount) : '—' },
            { label: 'Para fabricar', val: replenish ? String(replenish.summary.makeCount) : '—' },
            { label: 'Inversión estimada (PYG)', val: replenish ? fmtMod12Pyg(replenish.summary.estimatedSpendLc) : '—' },
          ].map((k) => (
            <div key={k.label} className="studio-elevated rounded-[10px] p-3 border border-[var(--studio-border)]">
              <p className="text-[11.5px] text-[var(--studio-muted)] font-medium">{k.label}</p>
              <p className="text-[18px] font-bold text-[var(--studio-ink)] tabular-nums mt-0.5">{k.val}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-3" />
            <input
              aria-label="Filtrar artículos para reposición"
              value={repSearch}
              onChange={(e) => setRepSearch(e.target.value)}
              placeholder="Buscar por código o nombre..."
              className={`${MOD12_INPUT} pl-8`}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setOnlyBelowMin(true)}
              className={onlyBelowMin ? MOD12_BTN_PRIMARY : MOD12_BTN_SECONDARY}
            >
              Solo bajo mínimo
            </button>
            <button
              type="button"
              onClick={() => setOnlyBelowMin(false)}
              className={!onlyBelowMin ? MOD12_BTN_PRIMARY : MOD12_BTN_SECONDARY}
            >
              Todos los artículos
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] studio-elevated text-[var(--studio-muted)]">
                <th className="py-2 px-3 w-8">Sel.</th>
                <th className="py-2 px-3">Artículo</th>
                <th className="py-2 px-3 text-right">Stock / Disp.</th>
                <th className="py-2 px-3 text-right">Mín. / Máx.</th>
                <th className="py-2 px-3 text-right">Cant. a reponer</th>
                <th className="py-2 px-3">Ruta</th>
                <th className="py-2 px-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {visibleRules.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[var(--studio-muted)]">
                    No hay artículos que requieran reposición con el filtro actual.
                  </td>
                </tr>
              ) : (
                visibleRules.map((r) => {
                  const qtyVal = customQtys[r.itemCode] ?? String(r.suggestedQty || 1);
                  return (
                    <tr key={r.itemId} className="border-b border-[var(--studio-border)] last:border-0">
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${r.itemCode}`}
                          checked={Boolean(selectedCodes[r.itemCode])}
                          onChange={(e) =>
                            setSelectedCodes((prev) => ({ ...prev, [r.itemCode]: e.target.checked }))
                          }
                        />
                      </td>
                      <td className="py-2 px-3">
                        <p className="font-semibold text-[var(--studio-ink)]">{r.itemName}</p>
                        <p className="text-[11px] font-mono text-[var(--studio-muted)]">
                          {r.itemCode} · {r.warehouseCode}
                        </p>
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {fmtMod12Num(r.inStockQty)} / {fmtMod12Num(r.availableQty)} {r.uomCode}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-[var(--studio-muted)]">
                        {fmtMod12Num(r.minStockQty)} / {fmtMod12Num(r.maxStockQty)}
                      </td>
                      <td className="py-2 px-3 text-right w-28">
                        <input
                          aria-label={`Cantidad para ${r.itemCode}`}
                          type="number"
                          min={0}
                          value={qtyVal}
                          onChange={(e) =>
                            setCustomQtys((prev) => ({ ...prev, [r.itemCode]: e.target.value }))
                          }
                          className={`${MOD12_INPUT} text-right tabular-nums py-1`}
                        />
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold ${
                            r.routeType === 'MAKE'
                              ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766]'
                              : 'studio-elevated text-[var(--studio-ink)] border border-[var(--studio-border)]'
                          }`}
                        >
                          {r.routeType === 'MAKE' ? 'Fabricar' : 'Comprar'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void executeReplenish([r])}
                          className={MOD12_BTN_SECONDARY}
                        >
                          <span>Reponer</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Previsiones activas', val: data ? String(data.kpis.forecastsCount) : '—' },
          { label: 'Escenarios MRP', val: data ? String(data.kpis.scenariosCount) : '—' },
          { label: 'Recomendaciones abiertas', val: data ? String(data.kpis.openRecommendationsCount) : '—' },
          { label: 'Compra proyectada (PYG)', val: data ? fmtMod12Pyg(data.kpis.projectedSpendLc) : '—' },
        ].map((k) => (
          <div key={k.label} className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
            <p className="text-[12px] text-[var(--studio-muted)] font-medium">{k.label}</p>
            <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums mt-1">{k.val}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Intervalos de Pedido (POQ)</h2>
            <button type="button" onClick={load} className={MOD12_BTN_SECONDARY}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar</span>
            </button>
          </div>

          <form onSubmit={mod12StopSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input value={intCode} onChange={(e) => setIntCode(e.target.value)} placeholder="Código" className={MOD12_INPUT} />
            <input value={intName} onChange={(e) => setIntName(e.target.value)} placeholder="Nombre" className={MOD12_INPUT} />
            <select
              value={intFreq}
              onChange={(e) => setIntFreq(e.target.value as 'EVERY_N_DAYS' | 'WEEKLY' | 'MONTHLY')}
              className={MOD12_INPUT}
            >
              <option value="EVERY_N_DAYS">Cada N días</option>
              <option value="WEEKLY">Semanal</option>
              <option value="MONTHLY">Mensual</option>
            </select>
            <div className="flex gap-1.5">
              <input value={intDays} onChange={(e) => setIntDays(e.target.value)} type="number" min={1} className={MOD12_INPUT} />
              <button type="button" disabled={busy || !intCode.trim()} onClick={onSaveInterval} className={MOD12_BTN_PRIMARY}>
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar</span>
              </button>
            </div>
          </form>

          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Código</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Descripción</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Frecuencia</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Días</th>
                </tr>
              </thead>
              <tbody>
                {(data?.intervals ?? []).map((iv) => (
                  <tr key={String(iv.interval_id)} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-3 font-bold text-[var(--studio-ink)]">{String(iv.code)}</td>
                    <td className="py-2 px-3">{String(iv.name)}</td>
                    <td className="py-2 px-3">{String(iv.frequency_type)}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{String(iv.interval_days ?? '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Almacenes en Alcance MRP</h2>
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Código</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Almacén</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Planificable</th>
                </tr>
              </thead>
              <tbody>
                {(data?.warehouses ?? []).map((w) => (
                  <tr key={String(w.warehouse_id)} className="border-b border-[var(--studio-border)] last:border-0">
                    <td className="py-2 px-3 font-bold text-[var(--studio-ink)]">{String(w.warehouse_code)}</td>
                    <td className="py-2 px-3">{String(w.name)}</td>
                    <td className="py-2 px-3 font-medium">
                      {w.is_nettable ? 'Neteable en MRP' : 'Excluido (No Neteable)'}
                    </td>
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

export function Mod12ForecastsView() {
  const [forecasts, setForecasts] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [code, setCode] = useState('FCT-MANUAL-01');
  const [name, setName] = useState('Previsión Comercial Nov-Dic 2026');
  const [itemCode, setItemCode] = useState('IND-001');
  const [fctDate, setFctDate] = useState('2026-12-01');
  const [qty, setQty] = useState('15');
  const [method, setMethod] = useState<'INTELLIGENT_TESM' | 'INTELLIGENT_LRDTS'>('INTELLIGENT_TESM');

  const load = useCallback(async () => {
    try {
      const res = await mod12FetchJson<{ forecasts: Array<Record<string, unknown>> }>('/api/v1/mrp/forecasts');
      setForecasts(res.forecasts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando previsiones.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateManual = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod12FetchJson('/api/v1/mrp/forecasts', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name,
          forecastMethod: 'BASIC',
          viewBucket: 'MONTHLY',
          startDate: '2026-11-01',
          endDate: '2027-01-31',
          lines: [{ itemCode, forecastDate: fctDate, quantity: qty }],
        }),
      });
      setOk(`Previsión ${code} guardada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando previsión.');
    } finally {
      setBusy(false);
    }
  };

  const onGenerateIntelligent = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const demoHist = Array.from({ length: 24 }, (_, idx) => {
        const y = idx < 12 ? 2025 : 2026;
        const m = String((idx % 12) + 1).padStart(2, '0');
        const seasonalBoost = idx % 12 === 11 ? 35 : 0;
        return { date: `${y}-${m}-01`, qty: 10 + idx + seasonalBoost };
      });
      const res = await mod12FetchJson<{ stats: { accuracyMapePct: number } }>(
        '/api/v1/mrp/forecasts/generate-intelligent',
        {
          method: 'POST',
          body: JSON.stringify({
            code: `${code}-AI`,
            name: `${name} (Estadístico)`,
            itemCode,
            method,
            horizonBuckets: 6,
            historicalSeries: demoHist,
          }),
        }
      );
      setOk(`Previsión Inteligente (${method}) generada con MAPE = ${res.stats.accuracyMapePct}%.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando previsión estadística.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod12Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Previsión de Demanda Básica e Inteligente
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Código</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Nombre</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Artículo</label>
            <input value={itemCode} onChange={(e) => setItemCode(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Fecha Bucket</label>
            <input type="date" value={fctDate} onChange={(e) => setFctDate(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad</label>
            <input value={qty} onChange={(e) => setQty(e.target.value)} className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Modelo Estadístico</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'INTELLIGENT_TESM' | 'INTELLIGENT_LRDTS')}
              className={MOD12_INPUT}
            >
              <option value="INTELLIGENT_TESM">Suavizamiento Exponencial Triple (TESM)</option>
              <option value="INTELLIGENT_LRDTS">Regresión Tendencia Amortiguada (LRDTS)</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={onCreateManual} className={MOD12_BTN_PRIMARY}>
            <Plus className="w-4 h-4" />
            <span>Guardar Previsión Manual</span>
          </button>
          <button type="button" disabled={busy} onClick={onGenerateIntelligent} className={MOD12_BTN_SECONDARY}>
            <Sparkles className="w-4 h-4" />
            <span>Generar Previsión Inteligente (6 meses)</span>
          </button>
        </div>
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Previsiones Registradas ({forecasts.length})</h2>
        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] studio-elevated">
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Código</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Nombre</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Método</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Líneas</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">MAPE %</th>
                <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {forecasts.map((f) => (
                <tr key={String(f.forecast_id)} className="border-b border-[var(--studio-border)] last:border-0">
                  <td className="py-2 px-3 font-bold text-[var(--studio-ink)]">{String(f.code)}</td>
                  <td className="py-2 px-3">{String(f.name)}</td>
                  <td className="py-2 px-3">{String(f.forecast_method)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{((f.lines as unknown[]) ?? []).length}</td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    {f.accuracy_mape_pct !== null && f.accuracy_mape_pct !== undefined
                      ? fmtMod12Num(f.accuracy_mape_pct as string)
                      : '—'}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await mod12FetchJson(`/api/v1/mrp/forecasts?forecastId=${Number(f.forecast_id)}`, {
                          method: 'DELETE',
                        });
                        await load();
                      }}
                      className="text-[#B42318] p-1"
                      aria-label="Eliminar previsión"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
