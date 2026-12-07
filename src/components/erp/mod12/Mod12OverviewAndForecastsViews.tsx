'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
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

export function Mod12OverviewHub() {
  const [data, setData] = useState<Mod12OverviewData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [intCode, setIntCode] = useState('');
  const [intName, setIntName] = useState('');
  const [intFreq, setIntFreq] = useState<'EVERY_N_DAYS' | 'WEEKLY' | 'MONTHLY'>('EVERY_N_DAYS');
  const [intDays, setIntDays] = useState('10');

  const load = useCallback(async () => {
    try {
      const ov = await mod12FetchJson<Mod12OverviewData>('/api/v1/mrp/overview');
      setData(ov);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Centro MRP.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
          Previsión de Demanda Básica e Inteligente (ObjType 198)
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
