'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Cpu,
  History,
  Plus,
  RefreshCw,
  Send,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  fmtMod13DateTime,
  fmtMod13Pyg,
  MOD13_BTN_PRIMARY,
  MOD13_BTN_SECONDARY,
  MOD13_INPUT,
  mod13FetchJson,
  Mod13Notice,
  mod13StopSubmit,
  type Mod13OverviewData,
} from './mod13-client';

export function Mod13OverviewHub() {
  const [data, setData] = useState<Mod13OverviewData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [queueCode, setQueueCode] = useState('');
  const [queueDesc, setQueueDesc] = useState('');
  const [queueEmail, setQueueEmail] = useState('');

  const load = useCallback(async () => {
    try {
      const ov = await mod13FetchJson<Mod13OverviewData>('/api/v1/service/overview');
      setData(ov);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Centro de Servicio.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onSaveQueue = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson('/api/v1/service/setup/queues', {
        method: 'POST',
        body: JSON.stringify({
          queueCode,
          description: queueDesc || queueCode,
          email: queueEmail || undefined,
        }),
      });
      setQueueCode('');
      setQueueDesc('');
      setQueueEmail('');
      setOk('Cola de servicio guardada correctamente.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando cola.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Centro de Servicio Postventa y Configuración SLA
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
          Colas de soporte, estados con pausa automática de reloj SLA y plantillas contractuales.
        </p>
      </div>

      <Mod13Notice error={error} ok={ok} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Llamadas abiertas', val: data ? String(data.kpis.openCalls) : '—' },
          { label: 'Equipos activos', val: data ? String(data.kpis.activeEquipmentCount) : '—' },
          { label: 'Contratos aprobados', val: data ? String(data.kpis.approvedContractsCount) : '—' },
          { label: 'Soluciones KB', val: data ? String(data.kpis.solutionsCount) : '—' },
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
            <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Colas de Soporte Técnico</h3>
            <button type="button" onClick={load} className={MOD13_BTN_SECONDARY}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar</span>
            </button>
          </div>

          <form onSubmit={mod13StopSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              aria-label="Código de cola"
              className={MOD13_INPUT}
              placeholder="Código (ej. COLA-HVAC)"
              value={queueCode}
              onChange={(e) => setQueueCode(e.target.value)}
            />
            <input
              aria-label="Descripción de cola"
              className={MOD13_INPUT}
              placeholder="Descripción operativa"
              value={queueDesc}
              onChange={(e) => setQueueDesc(e.target.value)}
            />
            <input
              aria-label="Correo de cola"
              className={MOD13_INPUT}
              placeholder="Correo notificación"
              value={queueEmail}
              onChange={(e) => setQueueEmail(e.target.value)}
            />
            <button
              type="button"
              disabled={busy || !queueCode.trim()}
              onClick={onSaveQueue}
              className={`${MOD13_BTN_PRIMARY} sm:col-span-3 justify-center`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Registrar cola de servicio</span>
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-left text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Código</th>
                  <th className="py-2 pr-3">Descripción</th>
                  <th className="py-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {(data?.queues ?? []).map((q) => (
                  <tr key={String(q.queue_id)} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{String(q.queue_code)}</td>
                    <td className="py-2 pr-3 text-[var(--studio-body)]">{String(q.description)}</td>
                    <td className="py-2">
                      <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-semibold">
                        {Boolean(q.is_active) ? 'Activa' : 'Inactiva'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Estados de Llamada y Plantillas SLA</h3>
          <div className="space-y-2">
            {(data?.statuses ?? []).map((st) => (
              <div
                key={String(st.status_id)}
                className="flex items-center justify-between px-3 py-2 rounded-[9px] studio-elevated border border-[var(--studio-border)] text-[12.5px]"
              >
                <div>
                  <span className="font-bold text-[var(--studio-ink)]">{String(st.name)}</span>
                  <span className="ml-2 text-[11px] text-[var(--studio-muted)] font-mono">
                    {String(st.status_code)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {Boolean(st.pauses_sla_clock) && (
                    <span className="px-2 py-0.5 rounded-[6px] bg-[#B45309]/15 text-[#B45309] dark:text-[#FCD34D] text-[11px] font-semibold">
                      Pausa reloj SLA
                    </span>
                  )}
                  {Boolean(st.requires_resolution_txt) && (
                    <span className="px-2 py-0.5 rounded-[6px] studio-pill-active text-[11px] font-semibold">
                      Exige resolución
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--studio-border)]">
            <p className="text-[12.5px] font-bold text-[var(--studio-ink)] mb-2">Plantillas de Contrato</p>
            <div className="space-y-1.5">
              {(data?.contractTemplates ?? []).map((tpl) => (
                <div key={String(tpl.template_id)} className="text-[12px] text-[var(--studio-body)] flex justify-between">
                  <span className="font-semibold text-[var(--studio-ink)]">{String(tpl.template_code)}</span>
                  <span>
                    Resp. {String(tpl.response_time_val)}h / Res. {String(tpl.resolution_time_val)}h ({String(tpl.parts_discount_pct)}% repuestos)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function Mod13CallsView() {
  const [calls, setCalls] = useState<Array<Record<string, unknown>>>([]);
  const [overview, setOverview] = useState<Mod13OverviewData | null>(null);
  const [selectedCallId, setSelectedCallId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [callCategory, setCallCategory] = useState<'SALES' | 'PURCHASING'>('SALES');
  const [bpCode, setBpCode] = useState('C-SUR-01');
  const [subject, setSubject] = useState('');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('HIGH');
  const [itemCode, setItemCode] = useState('');
  const [serialNum, setSerialNum] = useState('');

  const [nextStatus, setNextStatus] = useState('PENDING_CUSTOMER');
  const [resolutionText, setResolutionText] = useState('');
  const [expItemCode, setExpItemCode] = useState('');
  const [expWhFrom, setExpWhFrom] = useState('ALM-CENTRAL');
  const [expWhTo, setExpWhTo] = useState('ALM-VAN-TEC18');
  const [expQty, setExpQty] = useState('1');
  const [filterQ, setFilterQ] = useState('');
  const [filterQueueId, setFilterQueueId] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterStatusId, setFilterStatusId] = useState('');
  const [filterTech, setFilterTech] = useState('');

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (filterQ.trim()) qs.set('q', filterQ.trim());
      if (filterQueueId) qs.set('queueId', filterQueueId);
      if (filterPriority) qs.set('priority', filterPriority);
      if (filterStatusId) qs.set('statusId', filterStatusId);
      if (filterTech.trim()) qs.set('technician', filterTech.trim());
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      const [cRes, ov] = await Promise.all([
        mod13FetchJson<{ calls: Array<Record<string, unknown>> }>(`/api/v1/service/calls${qStr}`),
        mod13FetchJson<Mod13OverviewData>('/api/v1/service/overview'),
      ]);
      setCalls(cRes.calls);
      setOverview(ov);
      if (ov.businessPartners.length > 0 && bpCode === 'C-SUR-01') {
        setBpCode(ov.businessPartners[0].bp_code);
      }
      if (ov.items.length > 0 && !itemCode) {
        setItemCode(ov.items[0].item_code);
        setExpItemCode(ov.items[0].item_code);
      }
      if (ov.warehouses.length > 0 && expWhFrom === 'ALM-CENTRAL') {
        const netWh = ov.warehouses.find((w) => w.warehouse_code !== expWhTo) ?? ov.warehouses[0];
        if (netWh) setExpWhFrom(String(netWh.warehouse_code));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando llamadas de servicio.');
    }
  }, [bpCode, expWhFrom, expWhTo, filterPriority, filterQ, filterQueueId, filterStatusId, filterTech, itemCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateCall = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod13FetchJson<{
        call: { call_id: number; call_num: number; contract_id: number | null };
        contractHoldOrExpiredWarning: string | null;
      }>('/api/v1/service/calls', {
        method: 'POST',
        body: JSON.stringify({
          callCategory,
          bpCode,
          subject,
          priority,
          itemCode: itemCode || undefined,
          internalSerialNum: serialNum || undefined,
          autoResolveContract: true,
        }),
      });
      setSubject('');
      setSelectedCallId(Number(res.call.call_id));
      setOk(
        res.contractHoldOrExpiredWarning
          ? `Llamada #${res.call.call_num} creada. Aviso: ${res.contractHoldOrExpiredWarning}`
          : `Llamada #${res.call.call_num} registrada con reloj SLA calculado.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando llamada de servicio.');
    } finally {
      setBusy(false);
    }
  };

  const onTransitionStatus = async (callId: number) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson(`/api/v1/service/calls/${callId}/status`, {
        method: 'POST',
        body: JSON.stringify({ statusCode: nextStatus, resolutionText }),
      });
      setOk(`Estado actualizado a ${nextStatus}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cambiando estado.');
    } finally {
      setBusy(false);
    }
  };

  const onFirstResponse = async (callId: number) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson(`/api/v1/service/calls/${callId}/respond`, { method: 'POST', body: '{}' });
      setOk('Primera respuesta oficial registrada en reloj SLA.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando respuesta.');
    } finally {
      setBusy(false);
    }
  };

  const onVanTransfer = async (callId: number) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson(`/api/v1/service/calls/${callId}/expenses/generate-document`, {
        method: 'POST',
        body: JSON.stringify({
          targetObjType: 67,
          postingDate: new Date().toISOString().slice(0, 10),
          warehouseFrom: expWhFrom,
          warehouseTo: expWhTo,
          lines: [{ itemCode: expItemCode, quantity: expQty, expenseCategory: 'PARTS' }],
        }),
      });
      setOk(`Transferencia a camioneta técnica (${expWhFrom} → ${expWhTo}) contabilizada y vinculada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando transferencia a camioneta.');
    } finally {
      setBusy(false);
    }
  };

  const onConsumePart = async (callId: number) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson(`/api/v1/service/calls/${callId}/expenses/generate-document`, {
        method: 'POST',
        body: JSON.stringify({
          targetObjType: 15,
          postingDate: new Date().toISOString().slice(0, 10),
          warehouseFrom: expWhFrom,
          lines: [
            {
              itemCode: expItemCode,
              warehouseCode: expWhFrom,
              quantity: expQty,
              expenseCategory: 'PARTS',
            },
          ],
        }),
      });
      setOk(`Repuesto ${expItemCode} descontado del inventario real (${expWhFrom}) y vinculado al ticket.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error consumiendo repuesto de inventario.');
    } finally {
      setBusy(false);
    }
  };

  const selectedCall = calls.find((c) => Number(c.call_id) === selectedCallId) ?? calls[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Mesa de Ayuda y Llamadas de Servicio
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
          Resolución automática de contratos SLA, pausa de reloj hábil, visitas técnicas y consumo de repuestos de inventario.
        </p>
      </div>

      <Mod13Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Abrir Nueva Llamada</h3>
        <form onSubmit={mod13StopSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-2.5">
          <select
            aria-label="Categoría de llamada"
            className={MOD13_INPUT}
            value={callCategory}
            onChange={(e) => setCallCategory(e.target.value as 'SALES' | 'PURCHASING')}
          >
            <option value="SALES">Ventas (Cliente)</option>
            <option value="PURCHASING">Compras (Reclamo Proveedor)</option>
          </select>
          <input
            aria-label="Código Socio de Negocio"
            list="mod13-bps-list"
            className={MOD13_INPUT}
            placeholder="Socio de negocio"
            value={bpCode}
            onChange={(e) => setBpCode(e.target.value)}
          />
          <datalist id="mod13-bps-list">
            {(overview?.businessPartners ?? []).map((bp) => (
              <option key={bp.bp_id} value={bp.bp_code}>
                {bp.bp_name}
              </option>
            ))}
          </datalist>
          <datalist id="mod13-items-list">
            {(overview?.items ?? []).map((it) => (
              <option key={it.item_id} value={it.item_code}>
                {it.name}
              </option>
            ))}
          </datalist>
          <datalist id="mod13-warehouses-list">
            {(overview?.warehouses ?? []).map((wh) => (
              <option key={wh.warehouse_id} value={wh.warehouse_code}>
                {wh.name}
              </option>
            ))}
          </datalist>
          <input
            aria-label="Asunto del ticket"
            className={`${MOD13_INPUT} md:col-span-2`}
            placeholder="Asunto de falla o asistencia técnica"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
          <select
            aria-label="Prioridad SLA"
            className={MOD13_INPUT}
            value={priority}
            onChange={(e) => setPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
          >
            <option value="HIGH">Alta (Crítica)</option>
            <option value="MEDIUM">Media</option>
            <option value="LOW">Baja</option>
          </select>
          <input
            aria-label="Número de serie equipo"
            className={MOD13_INPUT}
            placeholder="Nro. Serie (opcional)"
            value={serialNum}
            onChange={(e) => setSerialNum(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || !subject.trim()}
            onClick={onCreateCall}
            className={`${MOD13_BTN_PRIMARY} md:col-span-6 justify-center`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Crear llamada y calcular reloj SLA</span>
          </button>
        </form>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Tickets Registrados ({calls.length})</h3>
            <button type="button" onClick={load} className={MOD13_BTN_SECONDARY}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Recargar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input
              aria-label="Buscar ticket"
              className={MOD13_INPUT}
              placeholder="Buscar asunto, cliente o #..."
              value={filterQ}
              onChange={(e) => setFilterQ(e.target.value)}
            />
            <select
              aria-label="Filtrar por cola"
              className={MOD13_INPUT}
              value={filterQueueId}
              onChange={(e) => setFilterQueueId(e.target.value)}
            >
              <option value="">Todas las colas</option>
              {(overview?.queues ?? []).map((q) => (
                <option key={String(q.queue_id)} value={String(q.queue_id)}>
                  {String(q.description || q.queue_code)}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por prioridad"
              className={MOD13_INPUT}
              value={filterPriority}
              onChange={(e) => setFilterPriority(e.target.value)}
            >
              <option value="">Todas las prioridades</option>
              <option value="HIGH">Alta (Crítica)</option>
              <option value="MEDIUM">Media</option>
              <option value="LOW">Baja</option>
            </select>
            <select
              aria-label="Filtrar por estado"
              className={MOD13_INPUT}
              value={filterStatusId}
              onChange={(e) => setFilterStatusId(e.target.value)}
            >
              <option value="">Todos los estados</option>
              {(overview?.statuses ?? []).map((st) => (
                <option key={String(st.status_id)} value={String(st.status_id)}>
                  {String(st.name)}
                </option>
              ))}
            </select>
            <input
              aria-label="Filtrar por técnico"
              className={MOD13_INPUT}
              placeholder="ID técnico..."
              value={filterTech}
              onChange={(e) => setFilterTech(e.target.value)}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-left text-[var(--studio-muted)]">
                  <th className="py-2 pr-2">Nro.</th>
                  <th className="py-2 pr-2">Asunto / Cliente</th>
                  <th className="py-2 pr-2">Estado / SLA</th>
                  <th className="py-2 pr-2">Vto. Resolución</th>
                  <th className="py-2">Acción</th>
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => {
                  const id = Number(c.call_id);
                  const active = selectedCall && Number(selectedCall.call_id) === id;
                  const isClosed = Boolean(c.is_closed_status);
                  const isPaused = Boolean(c.sla_paused_since);
                  const dueMs = c.resolution_due_at ? new Date(String(c.resolution_due_at)).getTime() : NaN;
                  const isOverdue = !isClosed && !isPaused && Number.isFinite(dueMs) && dueMs < Date.now();
                  const slaBadge = isClosed
                    ? { label: 'Cerrado', cls: 'studio-elevated text-[var(--studio-muted)]' }
                    : isPaused
                      ? { label: 'SLA en pausa', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' }
                      : isOverdue
                        ? { label: 'Vencido', cls: 'bg-[#B42318]/15 text-[#B42318] dark:text-[#FCA5A5]' }
                        : { label: 'En plazo', cls: 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766]' };
                  return (
                    <tr
                      key={id}
                      className={`border-b border-[var(--studio-border)]/60 ${active ? 'bg-[#556D10]/8' : ''}`}
                    >
                      <td className="py-2 pr-2 font-bold font-mono tabular-nums text-[var(--studio-ink)]">#{String(c.call_num)}</td>
                      <td className="py-2 pr-2">
                        <p className="font-semibold text-[var(--studio-ink)]">{String(c.subject)}</p>
                        <p className="text-[11px] text-[var(--studio-muted)]">
                          {String(c.bp_name || c.bp_code)} · {String(c.priority)}
                          {c.technician_emp_id ? ` · Téc #${String(c.technician_emp_id)}` : ''}
                          {c.internal_serial_num ? ` · S/N ${String(c.internal_serial_num)}` : ''}
                        </p>
                      </td>
                      <td className="py-2 pr-2 space-y-1">
                        <span className="inline-block px-2 py-0.5 rounded-[6px] studio-elevated font-semibold text-[11px] mr-1">
                          {String(c.status_name || c.status_code)}
                        </span>
                        <span className={`inline-block px-2 py-0.5 rounded-[6px] font-semibold text-[10.5px] ${slaBadge.cls}`}>
                          {slaBadge.label}
                        </span>
                      </td>
                      <td className="py-2 pr-2 tabular-nums text-[var(--studio-body)]">
                        {fmtMod13DateTime(String(c.resolution_due_at || ''))}
                      </td>
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => setSelectedCallId(id)}
                          className={MOD13_BTN_SECONDARY}
                        >
                          Gestionar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
            <Wrench className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Panel de Gestión SLA y Van Stock</span>
          </h3>
          {selectedCall ? (
            <div className="space-y-3 text-[12.5px]">
              <div className="rounded-[9px] studio-elevated p-3 border border-[var(--studio-border)] space-y-1">
                <p className="font-bold text-[var(--studio-ink)]">
                  Llamada #{String(selectedCall.call_num)} — {String(selectedCall.subject)}
                </p>
                <p className="text-[11.5px] text-[var(--studio-muted)]">
                  Pausa acumulada: <strong className="tabular-nums">{String(selectedCall.total_paused_seconds ?? 0)}s</strong>
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onFirstResponse(Number(selectedCall.call_id))}
                    className={MOD13_BTN_SECONDARY}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Registrar 1ª Respuesta</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Transición de estado (Pausa / Cierre SLA)
                </label>
                <select
                  className={MOD13_INPUT}
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                >
                  {(overview?.statuses ?? []).map((st) => (
                    <option key={String(st.status_code)} value={String(st.status_code)}>
                      {String(st.name)} ({String(st.status_code)})
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  className={MOD13_INPUT}
                  placeholder="Resolución técnica (obligatoria para Cerrada)"
                  value={resolutionText}
                  onChange={(e) => setResolutionText(e.target.value)}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onTransitionStatus(Number(selectedCall.call_id))}
                  className={`${MOD13_BTN_PRIMARY} w-full justify-center`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Aplicar estado</span>
                </button>
              </div>

              <div className="pt-2 border-t border-[var(--studio-border)] space-y-2">
                <p className="text-[12px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                  <span>Repuestos de Inventario y Camioneta Técnica</span>
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    list="mod13-warehouses-list"
                    className={MOD13_INPUT}
                    value={expWhFrom}
                    onChange={(e) => setExpWhFrom(e.target.value)}
                    placeholder="Almacén origen"
                  />
                  <input
                    list="mod13-warehouses-list"
                    className={MOD13_INPUT}
                    value={expWhTo}
                    onChange={(e) => setExpWhTo(e.target.value)}
                    placeholder="Camioneta destino"
                  />
                  <input
                    list="mod13-items-list"
                    className={MOD13_INPUT}
                    value={expItemCode}
                    onChange={(e) => setExpItemCode(e.target.value)}
                    placeholder="Repuesto (catálogo Mod 09)"
                  />
                  <input
                    className={MOD13_INPUT}
                    value={expQty}
                    onChange={(e) => setExpQty(e.target.value)}
                    placeholder="Cantidad"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={busy || !expItemCode.trim()}
                    onClick={() => onConsumePart(Number(selectedCall.call_id))}
                    className={`${MOD13_BTN_PRIMARY} w-full justify-center`}
                  >
                    <span>Consumir repuesto</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || !expItemCode.trim()}
                    onClick={() => onVanTransfer(Number(selectedCall.call_id))}
                    className={`${MOD13_BTN_SECONDARY} w-full justify-center`}
                  >
                    <span>Trasladar a camioneta</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[12.5px] text-[var(--studio-muted)]">Seleccioná una llamada para gestionar su SLA y gastos.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function Mod13EquipmentCardsView() {
  const [cards, setCards] = useState<Array<Record<string, unknown>>>([]);
  const [history, setHistory] = useState<{
    equipment: Record<string, unknown>;
    contracts: Array<Record<string, unknown>>;
    calls: Array<Record<string, unknown>>;
    expenses: Array<Record<string, unknown>>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [itemCode, setItemCode] = useState('IND-001');
  const [bpCode, setBpCode] = useState('C-SUR-01');
  const [serialNum, setSerialNum] = useState('');
  const [warrantyTpl, setWarrantyTpl] = useState('GARANTIA-12M');

  const load = useCallback(async () => {
    try {
      const r = await mod13FetchJson<{ equipmentCards: Array<Record<string, unknown>> }>('/api/v1/service/equipment-cards');
      setCards(r.equipmentCards);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando tarjetas de equipo.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateFromDelivery = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod13FetchJson<{ equipmentCards: Array<Record<string, unknown>>; contractsAffected: Array<unknown> }>(
        '/api/v1/service/equipment-cards',
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'PROCESS_DOC',
            docObjType: 15,
            docEntry: Date.now() % 100000,
            postingDate: '2026-11-22',
            bpCode,
            itemCode,
            serialNumbers: [serialNum],
            warrantyTemplateCode: warrantyTpl || null,
          }),
        }
      );
      setSerialNum('');
      setOk(
        `Tarjeta creada (${res.equipmentCards.length}) y contrato de garantía generado (${res.contractsAffected.length}).`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando tarjeta de equipo.');
    } finally {
      setBusy(false);
    }
  };

  const onInspectHistory = async (eqId: number) => {
    try {
      const h = await mod13FetchJson<NonNullable<typeof history>>(`/api/v1/service/equipment-cards/${eqId}/history`);
      setHistory(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando historial 360°.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Tarjeta de Equipo e Historial 360°
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
          Generación automática desde Entregas y Recepciones serializadas, garantías y trazabilidad completa.
        </p>
      </div>

      <Mod13Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
          <Cpu className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <span>Registrar Equipo Serializado desde Entrega</span>
        </h3>
        <form onSubmit={mod13StopSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input className={MOD13_INPUT} placeholder="Artículo (ej. IND-001)" value={itemCode} onChange={(e) => setItemCode(e.target.value)} />
          <input className={MOD13_INPUT} placeholder="Cliente / Proveedor" value={bpCode} onChange={(e) => setBpCode(e.target.value)} />
          <input className={MOD13_INPUT} placeholder="Nro. Serie (ej. SN-9901)" value={serialNum} onChange={(e) => setSerialNum(e.target.value)} />
          <input className={MOD13_INPUT} placeholder="Plantilla garantía" value={warrantyTpl} onChange={(e) => setWarrantyTpl(e.target.value)} />
          <button
            type="button"
            disabled={busy || !serialNum.trim()}
            onClick={onCreateFromDelivery}
            className={`${MOD13_BTN_PRIMARY} sm:col-span-4 justify-center`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Generar tarjeta de equipo y garantía</span>
          </button>
        </form>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-left text-[var(--studio-muted)]">
                <th className="py-2 pr-2">Nro. Serie</th>
                <th className="py-2 pr-2">Artículo / Socio</th>
                <th className="py-2 pr-2">Tipo</th>
                <th className="py-2 pr-2">Garantía hasta</th>
                <th className="py-2 pr-2">Estado</th>
                <th className="py-2">Historial</th>
              </tr>
            </thead>
            <tbody>
              {cards.map((eq) => (
                <tr key={String(eq.equipment_id)} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-2 font-bold font-mono text-[var(--studio-ink)]">{String(eq.internal_serial_num)}</td>
                  <td className="py-2 pr-2">
                    <p className="font-semibold text-[var(--studio-ink)]">{String(eq.item_name)}</p>
                    <p className="text-[11px] text-[var(--studio-muted)]">{String(eq.bp_code)} — {String(eq.bp_name)}</p>
                  </td>
                  <td className="py-2 pr-2">{String(eq.card_type)}</td>
                  <td className="py-2 pr-2 tabular-nums">{String(eq.warranty_end_date || '—')}</td>
                  <td className="py-2 pr-2">{String(eq.status)}</td>
                  <td className="py-2">
                    <button
                      type="button"
                      onClick={() => onInspectHistory(Number(eq.equipment_id))}
                      className={MOD13_BTN_SECONDARY}
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Ver 360°</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Historial 360° del Equipo</h3>
          {history ? (
            <div className="space-y-2 text-[12px]">
              <p className="font-bold text-[var(--studio-ink)]">
                Serie {String(history.equipment.internal_serial_num)} ({String(history.equipment.status)})
              </p>
              <p className="text-[var(--studio-muted)]">
                Contratos: <strong>{history.contracts.length}</strong> · Llamadas: <strong>{history.calls.length}</strong> · Docs gasto:{' '}
                <strong>{history.expenses.length}</strong>
              </p>
              {history.expenses.map((e) => (
                <div key={`${e.call_id}-${e.line_num}`} className="rounded-[8px] studio-elevated p-2 border border-[var(--studio-border)]">
                  <span>Doc {String(e.doc_obj_type)} #{String(e.doc_num)}</span>
                  <span className="float-right font-bold tabular-nums">{fmtMod13Pyg(String(e.doc_total_lc))} PYG</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-[var(--studio-muted)]">Seleccioná un equipo para inspeccionar su ciclo completo.</p>
          )}
        </section>
      </div>
    </div>
  );
}
