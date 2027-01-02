'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  FileCheck2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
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
import { ErpResponsiveTable } from '@/components/erp/core/ErpResponsiveTable';

function mod13AddDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function Mod13ContractsView() {
  const [contracts, setContracts] = useState<Array<Record<string, unknown>>>([]);
  const [bps, setBps] = useState<Mod13OverviewData['businessPartners']>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [contractType, setContractType] = useState<'CUSTOMER' | 'ITEM_GROUP' | 'SERIAL_NUMBER'>('CUSTOMER');
  const [bpCode, setBpCode] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => mod13AddDaysIso(365));
  const [partsDiscountPct, setPartsDiscountPct] = useState('100');
  const [laborDiscountPct, setLaborDiscountPct] = useState('50');

  const load = useCallback(async () => {
    try {
      const [r, ov] = await Promise.all([
        mod13FetchJson<{ contracts: Array<Record<string, unknown>> }>('/api/v1/service/contracts'),
        mod13FetchJson<Mod13OverviewData>('/api/v1/service/overview'),
      ]);
      setContracts(r.contracts);
      setBps(ov.businessPartners);
      if (ov.businessPartners.length > 0 && !bpCode) {
        setBpCode(ov.businessPartners[0].bp_code);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando contratos de servicio.');
    }
  }, [bpCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateContract = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson('/api/v1/service/contracts', {
        method: 'POST',
        body: JSON.stringify({
          contractType,
          contractClass: 'REGULAR',
          status: 'APPROVED',
          bpCode,
          description: description || `Contrato ${contractType}`,
          startDate,
          endDate,
          isRenewalEnabled: true,
          responseTimeVal: 4,
          resolutionTimeVal: 12,
          includeParts: true,
          includeLabor: true,
          includeTravel: false,
          partsDiscountPct: Number(partsDiscountPct),
          laborDiscountPct: Number(laborDiscountPct),
          travelDiscountPct: 0,
        }),
      });
      setDescription('');
      setOk('Contrato de servicio SLA creado y aprobado.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando contrato.');
    } finally {
      setBusy(false);
    }
  };

  const onAction = async (contractId: number, action: 'approve' | 'hold' | 'terminate' | 'renew') => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson(`/api/v1/service/contracts/${contractId}/${action}`, {
        method: 'POST',
        body: '{}',
      });
      setOk(`Acción '${action}' ejecutada sobre contrato #${contractId}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error actualizando contrato.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Contratos de servicio
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
          Cobertura por equipo, rubro o cliente en repuestos, mano de obra y traslados.
        </p>
      </div>

      <Mod13Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
          <FileCheck2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <span>Nuevo Contrato SLA</span>
        </h3>
        <form onSubmit={mod13StopSubmit} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <select
            className={MOD13_INPUT}
            value={contractType}
            onChange={(e) => setContractType(e.target.value as 'CUSTOMER' | 'ITEM_GROUP' | 'SERIAL_NUMBER')}
          >
            <option value="CUSTOMER">Por Cliente</option>
            <option value="ITEM_GROUP">Por Grupo de Artículos</option>
            <option value="SERIAL_NUMBER">Por Número de Serie</option>
          </select>
          <input list="mod13-contract-bps" className={MOD13_INPUT} placeholder="Código cliente" value={bpCode} onChange={(e) => setBpCode(e.target.value)} />
          <datalist id="mod13-contract-bps">
            {bps.map((b) => (
              <option key={b.bp_id} value={b.bp_code}>
                {b.bp_name}
              </option>
            ))}
          </datalist>
          <input className={MOD13_INPUT} placeholder="Descripción del contrato" value={description} onChange={(e) => setDescription(e.target.value)} />
          <input className={MOD13_INPUT} placeholder="% Repuestos" value={partsDiscountPct} onChange={(e) => setPartsDiscountPct(e.target.value)} />
          <input className={MOD13_INPUT} placeholder="% Mano Obra" value={laborDiscountPct} onChange={(e) => setLaborDiscountPct(e.target.value)} />
          <input type="date" aria-label="Inicio contrato" className={MOD13_INPUT} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <input type="date" aria-label="Fin contrato" className={MOD13_INPUT} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <button
            type="button"
            disabled={busy || !bpCode.trim()}
            onClick={onCreateContract}
            className={`${MOD13_BTN_PRIMARY} sm:col-span-3 justify-center`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Crear y aprobar contrato SLA</span>
          </button>
        </form>
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <ErpResponsiveTable
          rows={contracts}
          rowKey={(c) => Number(c.contract_id)}
          emptyText="Sin contratos de servicio registrados."
          mobileTitle={(c) => `#${String(c.contract_num)} · ${String(c.bp_name)}`}
          mobileSubtitle={(c) => `${String(c.contract_type)} · ${String(c.start_date)} → ${String(c.end_date)}`}
          mobileBadge={(c) => (
            <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-semibold">
              {String(c.status)}
            </span>
          )}
          mobileActions={(c) => {
            const id = Number(c.contract_id);
            return (
              <>
                <button type="button" onClick={() => onAction(id, 'hold')} className={MOD13_BTN_SECONDARY}>Retener</button>
                <button type="button" onClick={() => onAction(id, 'approve')} className={MOD13_BTN_SECONDARY}>Aprobar</button>
                <button type="button" onClick={() => onAction(id, 'renew')} className={MOD13_BTN_SECONDARY}>Renovar</button>
              </>
            );
          }}
          columns={[
            { key: 'num', header: 'Nro.', hideOnMobile: true, cellClassName: 'font-bold tabular-nums', render: (c) => `#${String(c.contract_num)}` },
            {
              key: 'bp',
              header: 'Cliente / Alcance',
              hideOnMobile: true,
              render: (c) => (
                <div>
                  <p className="font-semibold text-[var(--studio-ink)]">{String(c.bp_name)}</p>
                  <p className="text-[11px] text-[var(--studio-muted)]">{String(c.contract_type)} · {String(c.contract_class)}</p>
                </div>
              ),
            },
            { key: 'vig', header: 'Vigencia', cellClassName: 'tabular-nums', render: (c) => `${String(c.start_date)} → ${String(c.end_date)}` },
            { key: 'cov', header: 'Cobertura %', cellClassName: 'tabular-nums', render: (c) => `Rep ${String(c.parts_discount_pct)}% / MO ${String(c.labor_discount_pct)}%` },
            { key: 'st', header: 'Estado', hideOnMobile: true, cellClassName: 'font-semibold', render: (c) => String(c.status) },
            {
              key: 'act',
              header: 'Ciclo de vida',
              hideOnMobile: true,
              render: (c) => {
                const id = Number(c.contract_id);
                return (
                  <div className="flex flex-wrap gap-1">
                    <button type="button" onClick={() => onAction(id, 'hold')} className={MOD13_BTN_SECONDARY}>Retener</button>
                    <button type="button" onClick={() => onAction(id, 'approve')} className={MOD13_BTN_SECONDARY}>Aprobar</button>
                    <button type="button" onClick={() => onAction(id, 'renew')} className={MOD13_BTN_SECONDARY}>Renovar</button>
                  </div>
                );
              },
            },
          ]}
        />
      </section>
    </div>
  );
}

export function Mod13SolutionsView() {
  const [solutions, setSolutions] = useState<Array<Record<string, unknown>>>([]);
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('PUBLISH');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [subject, setSubject] = useState('');
  const [symptom, setSymptom] = useState('');
  const [description, setDescription] = useState('');
  const [solStatus, setSolStatus] = useState<'PUBLISH' | 'REVIEW' | 'INTERNAL'>('PUBLISH');

  const load = useCallback(async () => {
    try {
      const url = searchQ.trim()
        ? `/api/v1/service/solutions/search?q=${encodeURIComponent(searchQ)}&status=${encodeURIComponent(statusFilter)}`
        : `/api/v1/service/solutions${statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ''}`;
      const r = await mod13FetchJson<{ solutions: Array<Record<string, unknown>> }>(url);
      setSolutions(r.solutions);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error consultando base de conocimientos.');
    }
  }, [searchQ, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const onSaveSolution = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod13FetchJson('/api/v1/service/solutions', {
        method: 'POST',
        body: JSON.stringify({ solutionCode: code, status: solStatus, subject, symptom, description }),
      });
      setCode('');
      setSubject('');
      setSymptom('');
      setDescription('');
      setOk('Artículo de solución indexado en tsvector español.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando solución.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Base de conocimiento
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
          Búsqueda de fallas y soluciones por síntoma o código de error.
        </p>
      </div>

      <Mod13Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-2.5" />
          <input
            aria-label="Buscar en base de conocimientos"
            className={`${MOD13_INPUT} pl-9`}
            placeholder="Buscar síntoma o falla (ej. compresor sobrecalentamiento E-402)"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
        </div>
        <select
          className={`${MOD13_INPUT} sm:w-48`}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="PUBLISH">Solo Publicadas (PUBLISH)</option>
          <option value="REVIEW">En Revisión (REVIEW)</option>
          <option value="INTERNAL">Internas (INTERNAL)</option>
        </select>
        <button type="button" onClick={load} className={MOD13_BTN_PRIMARY}>
          <span>Buscar Full-Text</span>
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2.5">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Resultados ({solutions.length})</span>
          </h3>
          {solutions.map((s) => (
            <div key={String(s.solution_id)} className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[13px] text-[var(--studio-ink)]">
                  {String(s.solution_code)} · {String(s.subject)}
                </span>
                <span className="px-2 py-0.5 rounded-[6px] studio-card border border-[var(--studio-border)] text-[11px] font-semibold">
                  {String(s.status)} · Usos: {String(s.usage_count ?? 0)}
                </span>
              </div>
              <p className="text-[12px] text-[var(--studio-body)]">
                <strong>Síntoma:</strong> {String(s.symptom)}
              </p>
              <p className="text-[12px] text-[var(--studio-muted)]">{String(s.description)}</p>
            </div>
          ))}
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2.5">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Nueva solución</h3>
          <form onSubmit={mod13StopSubmit} className="space-y-2">
            <input className={MOD13_INPUT} placeholder="Código (ej. SOL-E402)" value={code} onChange={(e) => setCode(e.target.value)} />
            <select className={MOD13_INPUT} value={solStatus} onChange={(e) => setSolStatus(e.target.value as 'PUBLISH' | 'REVIEW' | 'INTERNAL')}>
              <option value="PUBLISH">Publicada</option>
              <option value="REVIEW">En Revisión</option>
              <option value="INTERNAL">Uso Interno</option>
            </select>
            <input className={MOD13_INPUT} placeholder="Asunto" value={subject} onChange={(e) => setSubject(e.target.value)} />
            <textarea rows={2} className={MOD13_INPUT} placeholder="Síntoma reportado" value={symptom} onChange={(e) => setSymptom(e.target.value)} />
            <textarea rows={3} className={MOD13_INPUT} placeholder="Procedimiento paso a paso" value={description} onChange={(e) => setDescription(e.target.value)} />
            <button
              type="button"
              disabled={busy || !code.trim() || !subject.trim()}
              onClick={onSaveSolution}
              className={`${MOD13_BTN_PRIMARY} w-full justify-center`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Guardar solución</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

export function Mod13MonitorView() {
  const [monitor, setMonitor] = useState<{
    referenceTimeIso: string;
    openCalls: Array<Record<string, unknown>>;
    alertsOutbox: Array<Record<string, unknown>>;
    expiringContracts: Array<Record<string, unknown>>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const m = await mod13FetchJson<NonNullable<typeof monitor>>('/api/v1/service/monitor');
      setMonitor(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Monitor SLA.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRunEscalation = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const r = await mod13FetchJson<{ escalatedCount: number }>('/api/v1/service/monitor', {
        method: 'POST',
        body: '{}',
      });
      setOk(`Monitor ejecutado: ${r.escalatedCount} escalaciones SLA emitidas al supervisor de cola.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando escalación SLA.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Monitor SLA</span>
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
            Control de tickets abiertos en riesgo de vencimiento y escalaciones.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={onRunEscalation} className={MOD13_BTN_PRIMARY}>
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Ejecutar Escalación SLA</span>
        </button>
      </div>

      <Mod13Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Llamadas Abiertas en Seguimiento</h3>
          <div className="space-y-2">
            {(monitor?.openCalls ?? []).map((c) => (
              <div key={String(c.call_id)} className="rounded-[9px] studio-elevated p-3 border border-[var(--studio-border)] flex items-center justify-between gap-2 text-[12px]">
                <div>
                  <p className="font-bold text-[var(--studio-ink)]">#{String(c.call_num)} · {String(c.subject)}</p>
                  <p className="text-[var(--studio-muted)]">
                    Cola: {String(c.queue_code || '—')} · Vence: {fmtMod13DateTime(String(c.resolution_due_at || ''))}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-[6px] studio-card border border-[var(--studio-border)] font-bold text-[11px]">
                  {String(c.slaHealth)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Alertas SLA</h3>
          <div className="space-y-2">
            {(monitor?.alertsOutbox ?? []).map((a) => (
              <div key={String(a.outbox_id)} className="rounded-[9px] studio-elevated p-3 border border-[var(--studio-border)] text-[12px]">
                <div className="flex justify-between">
                  <span className="font-bold text-[#B42318] dark:text-[#FCA5A5]">
                    {String(a.alert_type)} ({String(a.priority)})
                  </span>
                  <span className="text-[11px] text-[var(--studio-muted)]">Usuario #{String(a.target_user_id)}</span>
                </div>
                <p className="text-[var(--studio-ink)] mt-1">{String(a.message)}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

const REPORT_TYPES = [
  { id: 'by-queue', label: 'Llamadas por Cola' },
  { id: 'mttr', label: 'MTTR y Respuesta Media' },
  { id: 'sla-compliance', label: 'Cumplimiento SLA (%)' },
  { id: 'expiring-contracts', label: 'Contratos por Vencer' },
  { id: 'profitability', label: 'Rentabilidad de Servicio' },
] as const;

export function Mod13ReportsView() {
  const [reportType, setReportType] = useState<string>('by-queue');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod13FetchJson<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/service/reports/${reportType}`
      );
      setRows(r.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando informe de servicio.');
    }
  }, [reportType]);

  useEffect(() => {
    void load();
  }, [load]);

  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Informes de servicio</span>
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
            Tickets por cola, tiempos promedio de respuesta, cumplimiento SLA y margen.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className={MOD13_INPUT}
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
          >
            {REPORT_TYPES.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={load}
            aria-label="Actualizar informe de servicio"
            className={MOD13_BTN_SECONDARY}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <Mod13Notice error={error} ok={null} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <ErpResponsiveTable
          rows={rows}
          rowKey={(_r, idx) => idx}
          emptyText="Sin filas registradas para el criterio seleccionado."
          mobileTitle={(r) => (cols[0] && r[cols[0]] !== undefined ? String(r[cols[0]]) : 'Registro')}
          mobileSubtitle={(r) =>
            cols
              .slice(1, 3)
              .map((c) => `${c}: ${c.endsWith('_lc') ? fmtMod13Pyg(String(r[c] ?? 0)) : String(r[c] ?? '—')}`)
              .join(' · ')
          }
          columns={cols.map((c) => ({
            key: c,
            header: c,
            cellClassName: 'tabular-nums text-[var(--studio-ink)]',
            render: (r: Record<string, unknown>) => (c.endsWith('_lc') ? fmtMod13Pyg(String(r[c] ?? 0)) : String(r[c] ?? '—')),
          }))}
        />
      </section>
    </div>
  );
}
