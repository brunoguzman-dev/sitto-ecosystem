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
  mod10AddDaysIso,
  mod10FetchJson,
  mod10TodayIso,
  type Mod10OverviewData,
} from './mod10-client';
import { ErpResponsiveTable } from '@/components/erp/core/ErpResponsiveTable';

// ----------------------------------------------------------------------------
// 3. /erp/resources/capacities — Matriz Diaria, Fijar, Ajustar, Simular, WIP
// ----------------------------------------------------------------------------
export function Mod10ResourceCapacitiesView() {
  const [overview, setOverview] = useState<Mod10OverviewData | null>(null);
  const [capacities, setCapacities] = useState<Array<Record<string, unknown>>>([]);
  const [ledger, setLedger] = useState<Array<Record<string, unknown>>>([]);
  const [resourceCode, setResourceCode] = useState('');
  const [warehouseCode, setWarehouseCode] = useState('');
  const [dateFrom, setDateFrom] = useState(() => mod10TodayIso());
  const [dateTo, setDateTo] = useState(() => mod10AddDaysIso(10));
  const [overwriteOverrides, setOverwriteOverrides] = useState(false);

  // Ajuste puntual / Avería
  const [adjDate, setAdjDate] = useState(() => mod10TodayIso());
  const [adjInternalCap, setAdjInternalCap] = useState('4');
  const [adjRemarks, setAdjRemarks] = useState('Mantenimiento preventivo / calibración');

  // Simulador / Reserva (Commit) / Consumo WIP
  const [requiredQty, setRequiredQty] = useState('12');
  const [allocMethod, setAllocMethod] = useState<'START_DATE_FORWARD' | 'END_DATE_BACKWARD' | 'ON_START_DATE' | 'ON_END_DATE'>('START_DATE_FORWARD');
  const [prodOrderEntry, setProdOrderEntry] = useState('');
  const [consumeDate, setConsumeDate] = useState(() => mod10TodayIso());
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
      if (!warehouseCode && ov.warehouses?.length) {
        setWarehouseCode(ov.warehouses[0].warehouseCode);
      }
      if (!prodOrderEntry && ov.openOrders?.length) {
        setProdOrderEntry(String(ov.openOrders[0].docEntry));
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando capacidades.', ok: null });
    }
  }, [prodOrderEntry, resourceCode, warehouseCode]);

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
            warehouseCode: warehouseCode || undefined,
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
            warehouseCode: warehouseCode || undefined,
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
      const orderNum = Number(prodOrderEntry);
      if (commit && (!Number.isFinite(orderNum) || orderNum <= 0)) {
        setNotice({ error: 'Seleccioná una Orden de Fabricación válida para reservar.', ok: null });
        return;
      }
      const res = await mod10FetchJson<NonNullable<typeof simResult> & { totalAllocated: string }>(
        endpoint,
        {
          method: 'POST',
          body: JSON.stringify({
            resourceCode,
            warehouseCode: warehouseCode || undefined,
            requiredQty,
            startDate: dateFrom,
            endDate: dateTo,
            allocMethod,
            sourceDocEntry: orderNum > 0 ? orderNum : 1,
          }),
        }
      );
      setSimResult(res);
      setNotice({
        error: null,
        ok: commit
          ? `Capacidad reservada para Orden #${orderNum} (${res.allocations.length} días asignados).`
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
          warehouseCode: warehouseCode || undefined,
          postingDate: consumeDate,
          consumedQty: consumeQty,
          prodOrderEntry: Number(prodOrderEntry) > 0 ? Number(prodOrderEntry) : null,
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
          Capacidad diaria
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Generá la capacidad disponible, aplicá ajustes y registrá reservas o consumos.
        </p>
      </div>

      <Mod10Notice error={notice.error} ok={notice.ok} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center gap-2">
            <CalendarCog className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              1. Generar capacidad diaria
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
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
              <span>Almacén / Planta</span>
              <select value={warehouseCode} onChange={(e) => setWarehouseCode(e.target.value)} className={MOD10_INPUT}>
                {(overview?.warehouses ?? []).map((w) => (
                  <option key={w.warehouseCode} value={w.warehouseCode}>
                    {w.warehouseCode} — {w.name}
                  </option>
                ))}
                {(!overview?.warehouses || overview.warehouses.length === 0) && (
                  <option value="">Almacén principal</option>
                )}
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
              2. Ajustes y paradas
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
            3. Reservas y consumo en planta
          </h3>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 items-end">
          <label className="space-y-1 text-[12px] font-semibold col-span-2 md:col-span-1">
            <span>Orden Fab.</span>
            {overview?.openOrders?.length ? (
              <select value={prodOrderEntry} onChange={(e) => setProdOrderEntry(e.target.value)} className={MOD10_INPUT}>
                <option value="">-- Elegir orden --</option>
                {overview.openOrders.map((o) => (
                  <option key={o.docEntry} value={String(o.docEntry)}>
                    OF #{o.docNum} · {o.parentItemCode}
                  </option>
                ))}
              </select>
            ) : (
              <input type="number" placeholder="Nro. interno" value={prodOrderEntry} onChange={(e) => setProdOrderEntry(e.target.value)} className={MOD10_INPUT} />
            )}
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
              <p className="text-[#B42318] dark:text-[#FCA5A5] font-bold">{simResult.capacityOverloadWarning}</p>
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
          Matriz de capacidad
        </h3>
        <div className="max-h-80 overflow-y-auto">
          <ErpResponsiveTable
            rows={capacities}
            rowKey={(c) => `${String(c.resource_id)}-${String(c.warehouse_code)}-${String(c.capacity_date)}`}
            emptyText="Sin registros de capacidad en el rango."
            mobileTitle={(c) => `${String(c.resource_code)} · ${String(c.capacity_date)}`}
            mobileSubtitle={(c) => `Int ${fmtMod10Num(String(c.internal_cap))} · Comp ${fmtMod10Num(String(c.committed_cap))} · Cons ${fmtMod10Num(String(c.consumed_cap))}`}
            mobileBadge={(c) => {
              const avail = Number(c.available_cap ?? 0);
              return (
                <span className={`font-mono text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full border ${avail < 0 ? 'border-[#B42318]/40 text-[#B42318] dark:text-[#FCA5A5]' : 'border-[var(--studio-border)] text-[#495F08] dark:text-[#D9F99D]'}`}>
                  Disp. {fmtMod10Num(avail)}
                </span>
              );
            }}
            columns={[
              {
                key: 'date',
                header: 'Fecha',
                hideOnMobile: true,
                cellClassName: 'tabular-nums font-mono',
                render: (c) => String(c.capacity_date),
              },
              {
                key: 'res',
                header: 'Recurso',
                hideOnMobile: true,
                cellClassName: 'font-semibold',
                render: (c) => String(c.resource_code),
              },
              {
                key: 'int',
                header: 'Interna',
                align: 'right',
                cellClassName: 'tabular-nums',
                render: (c) => fmtMod10Num(String(c.internal_cap)),
              },
              {
                key: 'com',
                header: 'Comprometida',
                align: 'right',
                cellClassName: 'tabular-nums',
                render: (c) => fmtMod10Num(String(c.committed_cap)),
              },
              {
                key: 'con',
                header: 'Consumida',
                align: 'right',
                cellClassName: 'tabular-nums',
                render: (c) => fmtMod10Num(String(c.consumed_cap)),
              },
              {
                key: 'avail',
                header: 'Disponible',
                align: 'right',
                cellClassName: 'tabular-nums font-bold',
                render: (c) => {
                  const avail = Number(c.available_cap ?? 0);
                  return (
                    <span className={avail < 0 ? 'text-[#B42318] dark:text-[#FCA5A5]' : 'text-[#495F08] dark:text-[#D9F99D]'}>
                      {fmtMod10Num(avail)}
                    </span>
                  );
                },
              },
              {
                key: 'single',
                header: 'Single Run / Estado',
                align: 'right',
                cellClassName: 'text-[11px] tabular-nums',
                render: (c) =>
                  `${fmtMod10Num(String(c.single_run_cap))}${Boolean(c.is_holiday) ? ' · Feriado' : ''}${Boolean(c.is_manual_override) ? ' · Override' : ''}`,
              },
            ]}
          />
        </div>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Historial de capacidad</h3>
        </div>
        <div className="max-h-72 overflow-y-auto">
          <ErpResponsiveTable
            rows={ledger.slice(0, 30)}
            rowKey={(l) => String(l.ledger_id)}
            emptyText="Sin movimientos en el historial."
            mobileTitle={(l) => `${String(l.resource_code)} · ${String(l.action_type)}`}
            mobileSubtitle={(l) => `${String(l.capacity_date)} · Δ ${fmtMod10Num(String(l.delta_internal))}/${fmtMod10Num(String(l.delta_committed))}/${fmtMod10Num(String(l.delta_consumed))}`}
            columns={[
              {
                key: 'date',
                header: 'Fecha',
                cellClassName: 'font-mono tabular-nums',
                render: (l) => String(l.capacity_date),
              },
              {
                key: 'res',
                header: 'Recurso',
                cellClassName: 'font-semibold',
                render: (l) => String(l.resource_code),
              },
              {
                key: 'act',
                header: 'Acción',
                cellClassName: 'font-mono',
                render: (l) => String(l.action_type),
              },
              {
                key: 'delta',
                header: 'Δ Int / Comp / Cons',
                align: 'right',
                cellClassName: 'font-mono tabular-nums',
                render: (l) =>
                  `${fmtMod10Num(String(l.delta_internal))} / ${fmtMod10Num(String(l.delta_committed))} / ${fmtMod10Num(String(l.delta_consumed))}`,
              },
              {
                key: 'wip',
                header: 'Costo WIP PYG',
                align: 'right',
                cellClassName: 'tabular-nums',
                render: (l) => (Number(l.total_cost_lc ?? 0) > 0 ? `Gs. ${fmtMod10Pyg(String(l.total_cost_lc))}` : '-'),
              },
            ]}
          />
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
          Informes de recursos
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Uso de capacidad instalada, sobrecargas y comparación contra lo planificado.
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

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        {tab === 'utilization' && (
          <ErpResponsiveTable
            rows={(report?.rows as Array<Record<string, unknown>>) ?? []}
            rowKey={(r) => String(r.resource_code)}
            emptyText="Sin datos de utilización."
            mobileTitle={(r) => `${String(r.resource_code)} — ${String(r.resource_name)}`}
            mobileSubtitle={(r) => `${String(r.resource_type)} · Cons. ${fmtMod10Num(String(r.consumed_cap))}`}
            mobileBadge={(r) => (
              <span className="font-mono text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full border border-[var(--studio-border)]">
                {String(r.utilization_pct)}%
              </span>
            )}
            columns={[
              { key: 'res', header: 'Recurso', cellClassName: 'font-semibold', render: (r) => `${String(r.resource_code)} — ${String(r.resource_name)}` },
              { key: 'type', header: 'Tipo', render: (r) => String(r.resource_type) },
              { key: 'int', header: 'Cap. Interna', align: 'right', cellClassName: 'tabular-nums', render: (r) => fmtMod10Num(String(r.internal_cap)) },
              { key: 'com', header: 'Comprometida', align: 'right', cellClassName: 'tabular-nums', render: (r) => fmtMod10Num(String(r.committed_cap)) },
              { key: 'con', header: 'Consumida', align: 'right', cellClassName: 'tabular-nums', render: (r) => fmtMod10Num(String(r.consumed_cap)) },
              { key: 'pct', header: '% Utilización', align: 'right', cellClassName: 'tabular-nums font-bold', render: (r) => `${String(r.utilization_pct)}%` },
            ]}
          />
        )}

        {tab === 'bottlenecks' && (
          <div className="space-y-3">
            <h3 className="text-[14px] font-bold">Sobrecargas y alertas</h3>
            <ErpResponsiveTable
              rows={(report?.overloadedSlots as Array<Record<string, unknown>>) ?? []}
              rowKey={(s, idx) => `${String(s.capacity_date)}-${String(s.resource_code)}-${idx}`}
              emptyText="Sin sobrecargas registradas."
              mobileTitle={(s) => `${String(s.resource_code)} · ${String(s.capacity_date)}`}
              mobileBadge={(s) => (
                <span className="font-mono text-[11px] font-bold tabular-nums text-[#B42318] dark:text-[#FCA5A5]">
                  Déficit {fmtMod10Num(String(s.available_cap))}
                </span>
              )}
              columns={[
                { key: 'date', header: 'Fecha', cellClassName: 'font-mono tabular-nums', render: (s) => String(s.capacity_date) },
                { key: 'res', header: 'Recurso', cellClassName: 'font-semibold', render: (s) => String(s.resource_code) },
                { key: 'int', header: 'Interna', align: 'right', cellClassName: 'tabular-nums', render: (s) => fmtMod10Num(String(s.internal_cap)) },
                { key: 'com', header: 'Comprometida', align: 'right', cellClassName: 'tabular-nums', render: (s) => fmtMod10Num(String(s.committed_cap)) },
                { key: 'def', header: 'Déficit', align: 'right', cellClassName: 'tabular-nums font-bold text-[#B42318] dark:text-[#FCA5A5]', render: (s) => fmtMod10Num(String(s.available_cap)) },
              ]}
            />
          </div>
        )}

        {tab === 'cost-absorption' && (
          <ErpResponsiveTable
            rows={(report?.rows as Array<Record<string, unknown>>) ?? []}
            rowKey={(r) => String(r.resource_code)}
            emptyText="Sin eventos de absorción WIP."
            mobileTitle={(r) => `${String(r.resource_code)} — ${String(r.resource_name)}`}
            mobileSubtitle={(r) => `${String(r.consume_events)} emisiones · ${fmtMod10Num(String(r.total_qty_consumed))} u.`}
            columns={[
              { key: 'res', header: 'Recurso', cellClassName: 'font-semibold', render: (r) => `${String(r.resource_code)} — ${String(r.resource_name)}` },
              { key: 'ev', header: 'Emisiones', align: 'right', cellClassName: 'tabular-nums', render: (r) => String(r.consume_events) },
              { key: 'qty', header: 'Cantidad Consumida', align: 'right', cellClassName: 'tabular-nums', render: (r) => fmtMod10Num(String(r.total_qty_consumed)) },
              { key: 'wip', header: 'Absorbido a WIP (PYG)', align: 'right', cellClassName: 'tabular-nums font-bold', render: (r) => `Gs. ${fmtMod10Pyg(String(r.total_wip_absorbed_lc))}` },
            ]}
          />
        )}

        {tab === 'planned-vs-actual' && (
          <ErpResponsiveTable
            rows={(report?.rows as Array<Record<string, unknown>>) ?? []}
            rowKey={(r, i) => `${String(r.source_doc_entry)}-${String(r.resource_code)}-${i}`}
            emptyText="Sin comparativo planificado vs. consumido."
            mobileTitle={(r) => `OF-${String(r.source_doc_entry)} · ${String(r.resource_code)}`}
            mobileSubtitle={(r) => `Plan ${fmtMod10Num(String(r.planned_qty))} / Cons ${fmtMod10Num(String(r.actual_consumed_qty))}`}
            columns={[
              { key: 'of', header: 'Orden Fab. #', cellClassName: 'font-mono font-bold tabular-nums', render: (r) => `OF-${String(r.source_doc_entry)}` },
              { key: 'res', header: 'Recurso', render: (r) => String(r.resource_code) },
              { key: 'plan', header: 'Planificado', align: 'right', cellClassName: 'tabular-nums', render: (r) => fmtMod10Num(String(r.planned_qty)) },
              { key: 'act', header: 'Consumido', align: 'right', cellClassName: 'tabular-nums', render: (r) => fmtMod10Num(String(r.actual_consumed_qty)) },
              { key: 'wip', header: 'Costo WIP PYG', align: 'right', cellClassName: 'tabular-nums font-bold', render: (r) => `Gs. ${fmtMod10Pyg(String(r.total_cost_lc))}` },
            ]}
          />
        )}
      </section>
    </div>
  );
}
