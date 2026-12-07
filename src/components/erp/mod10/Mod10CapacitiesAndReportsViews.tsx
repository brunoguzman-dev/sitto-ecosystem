'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarCog,
  Flame,
  Gauge,
  Play,
  Sliders,
} from 'lucide-react';
import {
  MOD10_BTN_PRIMARY,
  MOD10_BTN_SECONDARY,
  MOD10_INPUT,
  Mod10Notice,
  fmtMod10Num,
  fmtMod10Pyg,
  mod10FetchJson,
  type Mod10OverviewData,
} from './mod10-client';

// ----------------------------------------------------------------------------
// 3. /erp/resources/capacities — Matriz Diaria, Fijar, Ajustar, Simular, WIP
// ----------------------------------------------------------------------------
export function Mod10ResourceCapacitiesView() {
  const [overview, setOverview] = useState<Mod10OverviewData | null>(null);
  const [capacities, setCapacities] = useState<Array<Record<string, unknown>>>([]);
  const [ledger, setLedger] = useState<Array<Record<string, unknown>>>([]);
  const [resourceCode, setResourceCode] = useState('MAQ-CNC-01');
  const [dateFrom, setDateFrom] = useState('2026-11-20');
  const [dateTo, setDateTo] = useState('2026-11-30');
  const [overwriteOverrides, setOverwriteOverrides] = useState(false);

  // Ajuste puntual / Avería
  const [adjDate, setAdjDate] = useState('2026-11-25');
  const [adjInternalCap, setAdjInternalCap] = useState('4');
  const [adjRemarks, setAdjRemarks] = useState('Mantenimiento preventivo / calibración');

  // Simulador / Reserva (Commit) / Consumo WIP
  const [requiredQty, setRequiredQty] = useState('12');
  const [allocMethod, setAllocMethod] = useState<'START_DATE_FORWARD' | 'END_DATE_BACKWARD' | 'ON_START_DATE' | 'ON_END_DATE'>('START_DATE_FORWARD');
  const [prodOrderEntry, setProdOrderEntry] = useState('2021');
  const [consumeDate, setConsumeDate] = useState('2026-11-21');
  const [consumeQty, setConsumeQty] = useState('3.5');
  const [simResult, setSimResult] = useState<{
    allocations: Array<{ capacityDate: string; allocatedQty: string; overloadQty: string }>;
    capacityOverloadWarning: string | null;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, capRes, ledRes] = await Promise.all([
        mod10FetchJson<Mod10OverviewData>('/api/v1/resources/overview'),
        mod10FetchJson<{ capacities: Array<Record<string, unknown>> }>('/api/v1/resources/capacities'),
        mod10FetchJson<{ ledger: Array<Record<string, unknown>> }>('/api/v1/resources/capacities/ledger'),
      ]);
      setOverview(ov);
      setCapacities(capRes.capacities);
      setLedger(ledRes.ledger);
      if (ov.resources.length && !ov.resources.some((r) => String(r.resource_code) === resourceCode)) {
        setResourceCode(String(ov.resources[0].resource_code));
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando capacidades.', ok: null });
    }
  }, [resourceCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const generateInternal = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod10FetchJson<{ daysUpdated: number; daysSkippedOverride: number }>(
        '/api/v1/resources/capacities/set-daily-internal',
        {
          method: 'POST',
          body: JSON.stringify({
            resourceCodes: [resourceCode],
            warehouseCode: 'ALM-PLANTA-01',
            dateFrom,
            dateTo,
            overwriteManualOverrides: overwriteOverrides,
            applyHolidays: true,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Calendario generado: ${res.daysUpdated} días actualizados (${res.daysSkippedOverride} overrides manuales preservados).`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error fijando capacidades.', ok: null });
    }
  };

  const adjustCapacity = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod10FetchJson<{ adjustedDays: number; overloadAlertsTriggered: unknown[] }>(
        '/api/v1/resources/capacities/adjust',
        {
          method: 'POST',
          body: JSON.stringify({
            resourceCode,
            warehouseCode: 'ALM-PLANTA-01',
            dateFrom: adjDate,
            dateTo: adjDate,
            adjustmentMode: 'SET_ABSOLUTE',
            newInternalCap: adjInternalCap,
            newSingleRunCap: adjInternalCap,
            markAsManualOverride: true,
            remarks: adjRemarks,
          }),
        }
      );
      setNotice({
        error: res.overloadAlertsTriggered.length ? `Capacidad ajustada con ${res.overloadAlertsTriggered.length} alerta(s) de sobrecarga emitida(s).` : null,
        ok: res.overloadAlertsTriggered.length === 0 ? `Ajuste manual aplicado en ${adjDate} (protegido contra regeneración).` : null,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error ajustando capacidad.', ok: null });
    }
  };

  const simulateOrCommit = async (commit: boolean) => {
    setNotice({ error: null, ok: null });
    try {
      const endpoint = commit
        ? '/api/v1/resources/capacities/commit'
        : '/api/v1/resources/capacities/simulate-allocation';
      const res = await mod10FetchJson<NonNullable<typeof simResult> & { totalAllocated: string }>(
        endpoint,
        {
          method: 'POST',
          body: JSON.stringify({
            resourceCode,
            warehouseCode: 'ALM-PLANTA-01',
            requiredQty,
            startDate: dateFrom,
            endDate: dateTo,
            allocMethod,
            sourceDocEntry: Number(prodOrderEntry),
          }),
        }
      );
      setSimResult(res);
      setNotice({
        error: null,
        ok: commit
          ? `Capacidad reservada para Orden #${prodOrderEntry} (${res.allocations.length} días asignados).`
          : `Simulación calculada (${res.allocations.length} días).`,
      });
      if (commit) await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error asignando capacidad.', ok: null });
    }
  };

  const consumeWip = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod10FetchJson<{
        consumedQty: string;
        releasedCommittedQty: string;
        wipDebitLc: string;
        journalEntryId: number | null;
      }>('/api/v1/resources/capacities/consume', {
        method: 'POST',
        body: JSON.stringify({
          resourceCode,
          warehouseCode: 'ALM-PLANTA-01',
          postingDate: consumeDate,
          consumedQty: consumeQty,
          prodOrderEntry: Number(prodOrderEntry),
        }),
      });
      setNotice({
        error: null,
        ok: `Consumo WIP contabilizado: ${fmtMod10Num(res.consumedQty)} u. (liberado FIFO: ${fmtMod10Num(res.releasedCommittedQty)}), DR WIP Gs. ${fmtMod10Pyg(res.wipDebitLc)}, Asiento #${res.journalEntryId ?? '-'}.`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error consumiendo capacidad.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Matriz Diaria de Capacidad, Reservas (4 Métodos) y Absorción WIP
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Genera capacidades desde reglas semanales + feriados, aplica ajustes de planta protegidos, simula/compromete cargas y consume recursos directo a WIP contable.
        </p>
      </div>

      <Mod10Notice error={notice.error} ok={notice.ok} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center gap-2">
            <CalendarCog className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              1. Fijar Capacidades Internas Diarias desde Reglas + Feriados
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Recurso</span>
              <select value={resourceCode} onChange={(e) => setResourceCode(e.target.value)} className={MOD10_INPUT}>
                {(overview?.resources ?? []).map((r) => (
                  <option key={String(r.resource_id)} value={String(r.resource_code)}>
                    {String(r.resource_code)} — {String(r.resource_name)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Desde</span>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={MOD10_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Hasta</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={MOD10_INPUT} />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-[12px] font-semibold cursor-pointer">
              <input type="checkbox" checked={overwriteOverrides} onChange={(e) => setOverwriteOverrides(e.target.checked)} />
              <span>Sobrescribir Overrides Manuales</span>
            </label>
            <button type="button" onClick={() => void generateInternal()} className={MOD10_BTN_PRIMARY}>
              <Play className="w-4 h-4" />
              <span>Fijar Capacidad Diaria</span>
            </button>
          </div>
        </section>

        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              2. Ajuste Manual / Parada por Avería (Override Protegido)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Fecha</span>
              <input type="date" value={adjDate} onChange={(e) => setAdjDate(e.target.value)} className={MOD10_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Nueva Cap. Interna</span>
              <input type="number" step="0.5" value={adjInternalCap} onChange={(e) => setAdjInternalCap(e.target.value)} className={MOD10_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Motivo</span>
              <input value={adjRemarks} onChange={(e) => setAdjRemarks(e.target.value)} className={MOD10_INPUT} />
            </label>
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => void adjustCapacity()} className={MOD10_BTN_SECONDARY}>
              <span>Aplicar Ajuste Manual</span>
            </button>
          </div>
        </section>
      </div>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center gap-2">
          <Gauge className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
            3. Simulador, Compromiso de Capacidad y Emisión Real a WIP (ObjType 60/202)
          </h3>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 items-end">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Orden Fab. #</span>
            <input type="number" value={prodOrderEntry} onChange={(e) => setProdOrderEntry(e.target.value)} className={MOD10_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Cant. Reservar</span>
            <input type="number" step="0.5" value={requiredQty} onChange={(e) => setRequiredQty(e.target.value)} className={MOD10_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
            <span>Método Asignación</span>
            <select value={allocMethod} onChange={(e) => setAllocMethod(e.target.value as typeof allocMethod)} className={MOD10_INPUT}>
              <option value="START_DATE_FORWARD">Inicio Adelante (START_DATE_FORWARD)</option>
              <option value="END_DATE_BACKWARD">Fin Atrás (END_DATE_BACKWARD)</option>
              <option value="ON_START_DATE">En Fecha Inicio (ON_START_DATE)</option>
              <option value="ON_END_DATE">En Fecha Fin (ON_END_DATE)</option>
            </select>
          </label>
          <button type="button" onClick={() => void simulateOrCommit(false)} className={MOD10_BTN_SECONDARY}>
            <span>Simular</span>
          </button>
          <button type="button" onClick={() => void simulateOrCommit(true)} className={MOD10_BTN_PRIMARY}>
            <span>Comprometer</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end border-t border-[var(--studio-border)] pt-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Fecha Consumo Real</span>
            <input type="date" value={consumeDate} onChange={(e) => setConsumeDate(e.target.value)} className={MOD10_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Cantidad Consumida</span>
            <input type="number" step="0.5" value={consumeQty} onChange={(e) => setConsumeQty(e.target.value)} className={MOD10_INPUT} />
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <button type="button" onClick={() => void consumeWip()} className={MOD10_BTN_PRIMARY}>
              <Flame className="w-4 h-4" />
              <span>Consumir Recurso y Postear WIP</span>
            </button>
          </div>
        </div>

        {simResult && (
          <div className="rounded-[10px] studio-elevated p-3 text-[12px] space-y-1">
            {simResult.capacityOverloadWarning && (
              <p className="text-[#B42318] font-bold">{simResult.capacityOverloadWarning}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {simResult.allocations.map((a) => (
                <span key={a.capacityDate} className="px-2.5 py-1 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] font-mono">
                  {a.capacityDate}: +{fmtMod10Num(a.allocatedQty)}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Matriz Diaria de Capacidades (Interna · Comprometida · Consumida · Disponible)
        </h3>
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Recurso</th>
                <th className="py-2 pr-3 text-right">Interna</th>
                <th className="py-2 pr-3 text-right">Comprometida</th>
                <th className="py-2 pr-3 text-right">Consumida</th>
                <th className="py-2 pr-3 text-right">Disponible</th>
                <th className="py-2 text-right">Single Run / Estado</th>
              </tr>
            </thead>
            <tbody>
              {capacities.map((c) => {
                const avail = Number(c.available_cap ?? 0);
                return (
                  <tr key={`${c.resource_id}-${c.warehouse_code}-${c.capacity_date}`} className="border-b border-[var(--studio-border)]/40">
                    <td className="py-1.5 pr-3 tabular-nums font-mono">{String(c.capacity_date)}</td>
                    <td className="py-1.5 pr-3 font-semibold">{String(c.resource_code)}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmtMod10Num(String(c.internal_cap))}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmtMod10Num(String(c.committed_cap))}</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">{fmtMod10Num(String(c.consumed_cap))}</td>
                    <td className={`py-1.5 pr-3 text-right tabular-nums font-bold ${avail < 0 ? 'text-[#B42318]' : 'text-[#556D10] dark:text-[#D9F99D]'}`}>
                      {fmtMod10Num(avail)}
                    </td>
                    <td className="py-1.5 text-right text-[11px]">
                      {fmtMod10Num(String(c.single_run_cap))} {Boolean(c.is_holiday) ? '· Feriado' : ''} {Boolean(c.is_manual_override) ? '· Override' : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Libro Ledger de Capacidad (ObjType 291)</h3>
        </div>
        <div className="overflow-x-auto max-h-56 overflow-y-auto">
          <table className="w-full text-[11.5px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-1.5 pr-2">Fecha</th>
                <th className="py-1.5 pr-2">Recurso</th>
                <th className="py-1.5 pr-2">Acción</th>
                <th className="py-1.5 pr-2 text-right">Δ Int / Comp / Cons</th>
                <th className="py-1.5 text-right">Costo WIP PYG</th>
              </tr>
            </thead>
            <tbody>
              {ledger.slice(0, 30).map((l) => (
                <tr key={String(l.ledger_id)} className="border-b border-[var(--studio-border)]/40">
                  <td className="py-1.5 pr-2 font-mono">{String(l.capacity_date)}</td>
                  <td className="py-1.5 pr-2 font-semibold">{String(l.resource_code)}</td>
                  <td className="py-1.5 pr-2 font-mono">{String(l.action_type)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                    {fmtMod10Num(String(l.delta_internal))} / {fmtMod10Num(String(l.delta_committed))} / {fmtMod10Num(String(l.delta_consumed))}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {Number(l.total_cost_lc ?? 0) > 0 ? `Gs. ${fmtMod10Pyg(String(l.total_cost_lc))}` : '-'}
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

// ----------------------------------------------------------------------------
// 4. /erp/resources/reports — Informes de Recursos (4 Vistas Analíticas)
// ----------------------------------------------------------------------------
export function Mod10ResourceReportsView() {
  const [tab, setTab] = useState<'utilization' | 'bottlenecks' | 'cost-absorption' | 'planned-vs-actual'>('utilization');
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async (t: typeof tab) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod10FetchJson<Record<string, unknown>>(`/api/v1/resources/reports/${t}`);
      setReport(res);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando reporte.', ok: null });
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [load, tab]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Informes de Recursos (Utilización, Cuellos de Botella, Absorción WIP)
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Análisis operativo y contable en tiempo real sobre uso de capacidad instalada, sobrecargas y desvío planificado vs. consumido.
        </p>
      </div>

      <Mod10Notice error={notice.error} ok={notice.ok} />

      <div className="flex flex-wrap gap-2">
        {([
          { id: 'utilization', label: 'Utilización por Recurso' },
          { id: 'bottlenecks', label: 'Cuellos de Botella y Alertas' },
          { id: 'cost-absorption', label: 'Absorción WIP Estándar' },
          { id: 'planned-vs-actual', label: 'Planificado vs. Consumido' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
              tab === t.id
                ? 'bg-[#556D10] text-white border-[#556D10]'
                : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] overflow-x-auto">
        {tab === 'utilization' && (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Recurso</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3 text-right">Cap. Interna</th>
                <th className="py-2 pr-3 text-right">Comprometida</th>
                <th className="py-2 pr-3 text-right">Consumida</th>
                <th className="py-2 text-right">% Utilización</th>
              </tr>
            </thead>
            <tbody>
              {((report?.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                <tr key={String(r.resource_code)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{String(r.resource_code)} — {String(r.resource_name)}</td>
                  <td className="py-2 pr-3">{String(r.resource_type)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(r.internal_cap))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(r.committed_cap))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(r.consumed_cap))}</td>
                  <td className="py-2 text-right tabular-nums font-bold">{String(r.utilization_pct)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'bottlenecks' && (
          <div className="space-y-3">
            <h3 className="text-[14px] font-bold">Slots en Sobrecarga (available &lt; 0) y Alertas Emitidas</h3>
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <th className="py-2 pr-3">Fecha</th>
                  <th className="py-2 pr-3">Recurso</th>
                  <th className="py-2 pr-3 text-right">Interna</th>
                  <th className="py-2 pr-3 text-right">Comprometida</th>
                  <th className="py-2 text-right">Déficit</th>
                </tr>
              </thead>
              <tbody>
                {((report?.overloadedSlots as Array<Record<string, unknown>>) ?? []).map((s, idx) => (
                  <tr key={idx} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 font-mono">{String(s.capacity_date)}</td>
                    <td className="py-2 pr-3 font-semibold">{String(s.resource_code)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(s.internal_cap))}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(s.committed_cap))}</td>
                    <td className="py-2 text-right tabular-nums font-bold text-[#B42318]">{fmtMod10Num(String(s.available_cap))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'cost-absorption' && (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Recurso</th>
                <th className="py-2 pr-3 text-right">Emisiones</th>
                <th className="py-2 pr-3 text-right">Cantidad Consumida</th>
                <th className="py-2 text-right">Absorbido a WIP (PYG)</th>
              </tr>
            </thead>
            <tbody>
              {((report?.rows as Array<Record<string, unknown>>) ?? []).map((r) => (
                <tr key={String(r.resource_code)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{String(r.resource_code)} — {String(r.resource_name)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{String(r.consume_events)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(r.total_qty_consumed))}</td>
                  <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtMod10Pyg(String(r.total_wip_absorbed_lc))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'planned-vs-actual' && (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Orden Fab. #</th>
                <th className="py-2 pr-3">Recurso</th>
                <th className="py-2 pr-3 text-right">Planificado</th>
                <th className="py-2 pr-3 text-right">Consumido</th>
                <th className="py-2 text-right">Costo WIP PYG</th>
              </tr>
            </thead>
            <tbody>
              {((report?.rows as Array<Record<string, unknown>>) ?? []).map((r, i) => (
                <tr key={i} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">OF-{String(r.source_doc_entry)}</td>
                  <td className="py-2 pr-3">{String(r.resource_code)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(r.planned_qty))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod10Num(String(r.actual_consumed_qty))}</td>
                  <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtMod10Pyg(String(r.total_cost_lc))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
