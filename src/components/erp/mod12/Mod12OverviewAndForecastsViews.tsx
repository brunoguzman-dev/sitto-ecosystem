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
import { ErpResponsiveTable } from '@/components/erp/core/ErpResponsiveTable';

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
              Reposición rápida
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
              Detectá faltantes por stock mínimo y generá órdenes en un clic.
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

        <ErpResponsiveTable
          rows={visibleRules}
          rowKey={(r) => r.itemId}
          emptyText="No hay artículos que requieran reposición con el filtro actual."
          mobileTitle={(r) => `${r.itemCode} — ${r.itemName}`}
          mobileSubtitle={(r) => `Stock ${fmtMod12Num(r.inStockQty)} / Disp. ${fmtMod12Num(r.availableQty)} ${r.uomCode} · Mín ${fmtMod12Num(r.minStockQty)}`}
          mobileBadge={(r) => (
            <span
              className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold ${
                r.routeType === 'MAKE'
                  ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766]'
                  : 'studio-elevated text-[var(--studio-ink)] border border-[var(--studio-border)]'
              }`}
            >
              {r.routeType === 'MAKE' ? 'Fabricar' : 'Comprar'}
            </span>
          )}
          mobileActions={(r) => {
            const qtyVal = customQtys[r.itemCode] ?? String(r.suggestedQty || 1);
            return (
              <div className="flex flex-wrap items-center gap-2 w-full">
                <label className="inline-flex items-center gap-1.5 text-[12px]">
                  <input
                    type="checkbox"
                    aria-label={`Seleccionar ${r.itemCode}`}
                    checked={Boolean(selectedCodes[r.itemCode])}
                    onChange={(e) =>
                      setSelectedCodes((prev) => ({ ...prev, [r.itemCode]: e.target.checked }))
                    }
                  />
                  <span>Incluir</span>
                </label>
                <input
                  aria-label={`Cantidad para ${r.itemCode}`}
                  type="number"
                  min={0}
                  value={qtyVal}
                  onChange={(e) =>
                    setCustomQtys((prev) => ({ ...prev, [r.itemCode]: e.target.value }))
                  }
                  className={`${MOD12_INPUT} w-24 text-right tabular-nums py-1`}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void executeReplenish([r])}
                  className={MOD12_BTN_SECONDARY}
                >
                  <span>Reponer</span>
                </button>
              </div>
            );
          }}
          columns={[
            {
              key: 'sel',
              header: 'Sel.',
              hideOnMobile: true,
              render: (r) => (
                <input
                  type="checkbox"
                  aria-label={`Seleccionar ${r.itemCode}`}
                  checked={Boolean(selectedCodes[r.itemCode])}
                  onChange={(e) =>
                    setSelectedCodes((prev) => ({ ...prev, [r.itemCode]: e.target.checked }))
                  }
                />
              ),
            },
            {
              key: 'item',
              header: 'Artículo',
              hideOnMobile: true,
              render: (r) => (
                <div>
                  <p className="font-semibold text-[var(--studio-ink)]">{r.itemName}</p>
                  <p className="text-[11px] font-mono text-[var(--studio-muted)]">
                    {r.itemCode} · {r.warehouseCode}
                  </p>
                </div>
              ),
            },
            {
              key: 'stock',
              header: 'Stock / Disp.',
              align: 'right',
              cellClassName: 'tabular-nums',
              render: (r) => `${fmtMod12Num(r.inStockQty)} / ${fmtMod12Num(r.availableQty)} ${r.uomCode}`,
            },
            {
              key: 'minmax',
              header: 'Mín. / Máx.',
              align: 'right',
              cellClassName: 'tabular-nums text-[var(--studio-muted)]',
              render: (r) => `${fmtMod12Num(r.minStockQty)} / ${fmtMod12Num(r.maxStockQty)}`,
            },
            {
              key: 'qty',
              header: 'Cant. a reponer',
              align: 'right',
              hideOnMobile: true,
              render: (r) => {
                const qtyVal = customQtys[r.itemCode] ?? String(r.suggestedQty || 1);
                return (
                  <input
                    aria-label={`Cantidad para ${r.itemCode}`}
                    type="number"
                    min={0}
                    value={qtyVal}
                    onChange={(e) =>
                      setCustomQtys((prev) => ({ ...prev, [r.itemCode]: e.target.value }))
                    }
                    className={`${MOD12_INPUT} w-28 text-right tabular-nums py-1`}
                  />
                );
              },
            },
            {
              key: 'route',
              header: 'Ruta',
              hideOnMobile: true,
              render: (r) => (
                <span
                  className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold ${
                    r.routeType === 'MAKE'
                      ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766]'
                      : 'studio-elevated text-[var(--studio-ink)] border border-[var(--studio-border)]'
                  }`}
                >
                  {r.routeType === 'MAKE' ? 'Fabricar' : 'Comprar'}
                </span>
              ),
            },
            {
              key: 'act',
              header: 'Acción',
              align: 'right',
              hideOnMobile: true,
              render: (r) => (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void executeReplenish([r])}
                  className={MOD12_BTN_SECONDARY}
                >
                  <span>Reponer</span>
                </button>
              ),
            },
          ]}
        />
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
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Intervalos de pedido</h2>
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

          <ErpResponsiveTable
            rows={data?.intervals ?? []}
            rowKey={(iv) => String(iv.interval_id)}
            emptyText="Sin intervalos configurados."
            mobileTitle={(iv) => `${String(iv.code)} — ${String(iv.name)}`}
            mobileSubtitle={(iv) => `${String(iv.frequency_type)} · ${String(iv.interval_days ?? '—')} días`}
            columns={[
              { key: 'code', header: 'Código', cellClassName: 'font-bold text-[var(--studio-ink)]', render: (iv) => String(iv.code) },
              { key: 'name', header: 'Descripción', render: (iv) => String(iv.name) },
              { key: 'freq', header: 'Frecuencia', render: (iv) => String(iv.frequency_type) },
              { key: 'days', header: 'Días', align: 'right', cellClassName: 'tabular-nums', render: (iv) => String(iv.interval_days ?? '—') },
            ]}
          />
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Depósitos incluidos</h2>
          <ErpResponsiveTable
            rows={data?.warehouses ?? []}
            rowKey={(w) => String(w.warehouse_code ?? w.warehouse_id)}
            emptyText="Sin almacenes registrados."
            mobileTitle={(w) => `${String(w.warehouse_code)} — ${String(w.name)}`}
            mobileSubtitle={(w) => (w.is_nettable ? 'Neteable en MRP' : 'Excluido (No Neteable)')}
            columns={[
              { key: 'code', header: 'Código', cellClassName: 'font-bold text-[var(--studio-ink)]', render: (w) => String(w.warehouse_code) },
              { key: 'name', header: 'Almacén', render: (w) => String(w.name) },
              {
                key: 'net',
                header: 'Planificable',
                cellClassName: 'font-medium',
                render: (w) => (w.is_nettable ? 'Neteable en MRP' : 'Excluido (No Neteable)'),
              },
            ]}
          />
        </section>
      </div>
    </div>
  );
}

function mod12TodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function mod12AddDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function Mod12ForecastsView() {
  const [forecasts, setForecasts] = useState<Array<Record<string, unknown>>>([]);
  const [items, setItems] = useState<Mod12OverviewData['items']>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [fctDate, setFctDate] = useState(() => mod12TodayIso());
  const [qty, setQty] = useState('15');
  const [method, setMethod] = useState<'INTELLIGENT_TESM' | 'INTELLIGENT_LRDTS'>('INTELLIGENT_TESM');

  const load = useCallback(async () => {
    try {
      const [res, ov] = await Promise.all([
        mod12FetchJson<{ forecasts: Array<Record<string, unknown>> }>('/api/v1/mrp/forecasts'),
        mod12FetchJson<Mod12OverviewData>('/api/v1/mrp/overview'),
      ]);
      setForecasts(res.forecasts);
      setItems(ov.items);
      if (ov.items.length > 0) {
        setItemCode((prev) => prev || String(ov.items[0].item_code));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando previsiones.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateManual = async () => {
    const cleanCode = code.trim() || `FCT-${mod12TodayIso().replace(/-/g, '')}`;
    const cleanName = name.trim() || `Previsión ${itemCode || 'Demanda'}`;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod12FetchJson('/api/v1/mrp/forecasts', {
        method: 'POST',
        body: JSON.stringify({
          code: cleanCode,
          name: cleanName,
          forecastMethod: 'BASIC',
          viewBucket: 'MONTHLY',
          startDate: fctDate || mod12TodayIso(),
          endDate: mod12AddDaysIso(90),
          lines: [{ itemCode, forecastDate: fctDate, quantity: qty }],
        }),
      });
      setOk(`Previsión ${cleanCode} guardada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando previsión.');
    } finally {
      setBusy(false);
    }
  };

  const onGenerateIntelligent = async () => {
    const cleanCode = code.trim() || `FCT-${mod12TodayIso().replace(/-/g, '')}`;
    const cleanName = name.trim() || `Previsión Estadística ${itemCode}`;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod12FetchJson<{ stats: { accuracyMapePct: number } }>(
        '/api/v1/mrp/forecasts/generate-intelligent',
        {
          method: 'POST',
          body: JSON.stringify({
            code: `${cleanCode}-AI`,
            name: `${cleanName} (Estadístico)`,
            itemCode,
            method,
            horizonBuckets: 6,
            startDate: fctDate || mod12TodayIso(),
          }),
        }
      );
      setOk(`Previsión Inteligente (${method}) generada desde historial real con MAPE = ${res.stats.accuracyMapePct}%.`);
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
          Previsión de demanda
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Código</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ej. FCT-MENSUAL" className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Nombre</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la previsión" className={MOD12_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Artículo</label>
            {items.length > 0 ? (
              <select aria-label="Artículo de previsión" value={itemCode} onChange={(e) => setItemCode(e.target.value)} className={MOD12_INPUT}>
                {items.map((it) => (
                  <option key={String(it.item_id ?? it.item_code)} value={String(it.item_code)}>
                    {String(it.item_code)} — {String(it.name)}
                  </option>
                ))}
              </select>
            ) : (
              <input value={itemCode} onChange={(e) => setItemCode(e.target.value)} placeholder="Código de artículo" className={MOD12_INPUT} />
            )}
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
          <button type="button" disabled={busy || !itemCode.trim()} onClick={onCreateManual} className={MOD12_BTN_PRIMARY}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Guardar Previsión Manual</span>
          </button>
          <button type="button" disabled={busy || !itemCode.trim()} onClick={onGenerateIntelligent} className={MOD12_BTN_SECONDARY}>
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>Generar Previsión Inteligente (6 meses)</span>
          </button>
        </div>
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] tabular-nums">Previsiones Registradas ({forecasts.length})</h2>
        <ErpResponsiveTable
          rows={forecasts}
          rowKey={(f) => String(f.forecast_id)}
          emptyText="Sin previsiones registradas."
          mobileTitle={(f) => `${String(f.code)} — ${String(f.name)}`}
          mobileSubtitle={(f) => `${String(f.forecast_method)} · ${((f.lines as unknown[]) ?? []).length} línea(s)`}
          mobileBadge={(f) => (
            <span className="font-mono text-[11px] tabular-nums px-2 py-0.5 rounded-full border border-[var(--studio-border)]">
              MAPE{' '}
              {f.accuracy_mape_pct !== null && f.accuracy_mape_pct !== undefined
                ? `${fmtMod12Num(f.accuracy_mape_pct as string)}%`
                : '—'}
            </span>
          )}
          mobileActions={(f) => (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                await mod12FetchJson(`/api/v1/mrp/forecasts?forecastId=${Number(f.forecast_id)}`, {
                  method: 'DELETE',
                });
                await load();
              }}
              className="text-[#B42318] dark:text-[#FCA5A5] p-1 min-h-[40px] inline-flex items-center gap-1 text-[12px] font-semibold"
              aria-label="Eliminar previsión"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Eliminar</span>
            </button>
          )}
          columns={[
            { key: 'code', header: 'Código', hideOnMobile: true, cellClassName: 'font-bold text-[var(--studio-ink)]', render: (f) => String(f.code) },
            { key: 'name', header: 'Nombre', hideOnMobile: true, render: (f) => String(f.name) },
            { key: 'method', header: 'Método', render: (f) => String(f.forecast_method) },
            { key: 'lines', header: 'Líneas', align: 'right', cellClassName: 'tabular-nums', render: (f) => ((f.lines as unknown[]) ?? []).length },
            {
              key: 'mape',
              header: 'MAPE %',
              align: 'right',
              cellClassName: 'tabular-nums',
              render: (f) =>
                f.accuracy_mape_pct !== null && f.accuracy_mape_pct !== undefined
                  ? fmtMod12Num(f.accuracy_mape_pct as string)
                  : '—',
            },
            {
              key: 'act',
              header: 'Acción',
              align: 'right',
              hideOnMobile: true,
              render: (f) => (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await mod12FetchJson(`/api/v1/mrp/forecasts?forecastId=${Number(f.forecast_id)}`, {
                      method: 'DELETE',
                    });
                    await load();
                  }}
                  className="text-[#B42318] dark:text-[#FCA5A5] p-1"
                  aria-label="Eliminar previsión"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
