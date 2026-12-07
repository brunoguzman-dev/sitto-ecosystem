'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  Check,
  Clock,
  Download,
  Lock,
  Plus,
  RefreshCw,
  Repeat,
  Target,
} from 'lucide-react';
import type {
  CrmActivityDto,
  CrmCampaignDto,
  CrmOpportunityDto,
  CrmSetupCatalogsDto,
  CrmTargetGroupDto,
} from '@/modules/crm/mod03-shared';
import {
  MOD03_BTN_PRIMARY,
  MOD03_BTN_SECONDARY,
  MOD03_INPUT,
  Mod03Notice,
  mod03FetchJson,
  mod03StopSubmit,
} from './mod03-client';

interface BpMini {
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: string;
}

interface OverviewPayload {
  catalogs: CrmSetupCatalogsDto;
  opportunities: CrmOpportunityDto[];
  activities: CrmActivityDto[];
  targetGroups: CrmTargetGroupDto[];
  campaigns: CrmCampaignDto[];
  businessPartners: BpMini[];
}

export function Mod03OverviewHub() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [oppName, setOppName] = useState('Implementación Suministros Corporativos');
  const [oppType, setOppType] = useState<'SALES' | 'PURCHASING'>('SALES');
  const [bpId, setBpId] = useState<number>(0);
  const [potentialAmt, setPotentialAmt] = useState('45000000');
  const [currencyCode, setCurrencyCode] = useState('PYG');
  const [newSourceName, setNewSourceName] = useState('');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const res = await mod03FetchJson<OverviewPayload>('/api/v1/crm/overview');
      setData(res);
      if (res.businessPartners.length > 0 && bpId === 0) {
        const match = res.businessPartners.find((b) =>
          oppType === 'SALES' ? ['CUSTOMER', 'LEAD'].includes(b.bpType) : b.bpType === 'VENDOR'
        );
        if (match) setBpId(match.bpId);
      }
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'No se pudo cargar el Centro CRM.',
        ok: null,
      });
    }
  }, [bpId, oppType]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateOpp = async () => {
    setNotice({ error: null, ok: null });
    try {
      const stages = (data?.catalogs.stages ?? []).filter((s) =>
        oppType === 'SALES' ? s.isSalesStage : s.isPurchasingStage
      );
      const res = await mod03FetchJson<{ opportunity: CrmOpportunityDto }>(
        '/api/v1/crm/opportunities',
        {
          method: 'POST',
          body: JSON.stringify({
            oppType,
            name: oppName,
            bpId,
            currencyCode,
            potentialAmtDoc: potentialAmt,
            grossProfitPct: '28',
            initialStage: stages[0] ? { stageDefId: stages[0].stageDefId } : undefined,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Oportunidad #${res.opportunity.oppNum} creada (${res.opportunity.closingPct}% ponderación).`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando oportunidad.',
        ok: null,
      });
    }
  };

  const handleAdvanceNextStage = async (opp: CrmOpportunityDto) => {
    setNotice({ error: null, ok: null });
    try {
      const compatibleStages = (data?.catalogs.stages ?? []).filter((s) =>
        opp.oppType === 'SALES' ? s.isSalesStage : s.isPurchasingStage
      );
      const curIdx = compatibleStages.findIndex((s) => s.stageDefId === opp.currentStageDefId);
      const nextStage = compatibleStages[curIdx + 1] ?? compatibleStages[compatibleStages.length - 1];
      if (!nextStage) return;

      const res = await mod03FetchJson<{ opportunity: CrmOpportunityDto }>(
        `/api/v1/crm/opportunities/${opp.oppId}/stages`,
        {
          method: 'POST',
          headers: { 'If-Match': String(opp.version) },
          body: JSON.stringify({
            stageDefId: nextStage.stageDefId,
            expectedVersion: opp.version,
            remarks: `Avance a ${nextStage.name}`,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Oportunidad #${opp.oppNum} avanzada a ${nextStage.name} (${res.opportunity.closingPct}%).`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error avanzando etapa.',
        ok: null,
      });
    }
  };

  const handleCloseOpp = async (opp: CrmOpportunityDto, status: 'WON' | 'LOST') => {
    setNotice({ error: null, ok: null });
    try {
      const reasons = data?.catalogs.reasons ?? [];
      await mod03FetchJson(`/api/v1/crm/opportunities/${opp.oppId}/close`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          reasonIds: status === 'LOST' && reasons[0] ? [reasons[0].reasonId] : undefined,
        }),
      });
      setNotice({
        error: null,
        ok: `Oportunidad #${opp.oppNum} cerrada como ${status === 'WON' ? 'GANADA' : 'PERDIDA'}.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al cerrar oportunidad.',
        ok: null,
      });
    }
  };

  const handleAddSource = async () => {
    if (!newSourceName.trim()) return;
    setNotice({ error: null, ok: null });
    try {
      await mod03FetchJson('/api/v1/crm/setup/info-sources', {
        method: 'POST',
        body: JSON.stringify({ name: newSourceName.trim() }),
      });
      setNewSourceName('');
      setNotice({ error: null, ok: 'Fuente de información agregada.' });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error agregando catálogo.',
        ok: null,
      });
    }
  };

  const opps = data?.opportunities ?? [];
  const openActivities = (data?.activities ?? []).filter((a) => !a.isClosed).length;
  const activeCampaigns = (data?.campaigns ?? []).filter((c) => c.status !== 'CANCELLED').length;

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Actividades abiertas</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {openActivities}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Oportunidades</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {opps.length}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Grupos objetivo</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {data?.targetGroups.length ?? 0}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Campañas CRM</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {activeCampaigns}
          </p>
        </div>
      </div>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Gestión Comercial y Pipeline CRM
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Registra oportunidades de Venta o Compra vinculadas al Socio de Negocio, avanza etapas con control de concurrencia y visualiza ponderados exactos.
            </p>
          </div>
          <Link href="/erp/crm/reports" className={MOD03_BTN_SECONDARY}>
            Ver Analítica y ROI <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <form
          onSubmit={(e) => {
            mod03StopSubmit(e);
            void handleCreateOpp();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Tipo</label>
            <select
              value={oppType}
              onChange={(e) => setOppType(e.target.value as 'SALES' | 'PURCHASING')}
              className={MOD03_INPUT}
            >
              <option value="SALES">Venta (SALES)</option>
              <option value="PURCHASING">Compra (PURCHASING)</option>
            </select>
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Nombre</label>
            <input
              value={oppName}
              onChange={(e) => setOppName(e.target.value)}
              className={MOD03_INPUT}
            />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Socio de Negocio
            </label>
            <select
              value={bpId}
              onChange={(e) => setBpId(Number(e.target.value))}
              className={MOD03_INPUT}
            >
              {(data?.businessPartners ?? []).map((b) => (
                <option key={b.bpId} value={b.bpId}>
                  {b.bpCode} — {b.bpName} ({b.bpType})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Potencial ({currencyCode})
            </label>
            <input
              value={potentialAmt}
              onChange={(e) => setPotentialAmt(e.target.value)}
              className={`${MOD03_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-1 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Mon.</label>
            <select
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value)}
              className={MOD03_INPUT}
            >
              <option value="PYG">PYG</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <div className="md:col-span-1">
            <button type="submit" className={`${MOD03_BTN_PRIMARY} w-full justify-center`}>
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>

        {opps.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                  <th className="py-2 px-2">#</th>
                  <th className="py-2 px-2">Oportunidad</th>
                  <th className="py-2 px-2">Socio</th>
                  <th className="py-2 px-2">Estado</th>
                  <th className="py-2 px-2">% Cierre</th>
                  <th className="py-2 px-2">Ponderado (Gs.)</th>
                  <th className="py-2 px-2">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {opps.slice(0, 8).map((o) => (
                  <tr key={o.oppId} className="border-b border-[var(--studio-border)]/45">
                    <td className="py-2 px-2 font-mono">{o.oppNum}</td>
                    <td className="py-2 px-2 font-semibold text-[var(--studio-ink)]">{o.name}</td>
                    <td className="py-2 px-2 text-[var(--studio-muted)]">{o.bpName}</td>
                    <td className="py-2 px-2 font-mono font-bold">{o.status}</td>
                    <td className="py-2 px-2 font-mono tabular-nums">
                      {Number(o.closingPct).toFixed(0)}%
                    </td>
                    <td className="py-2 px-2 font-mono tabular-nums">
                      {Number(o.weightedAmtLc).toLocaleString('es-PY')}
                    </td>
                    <td className="py-2 px-2">
                      {o.status === 'OPEN' && (
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => handleAdvanceNextStage(o)}
                            className={MOD03_BTN_SECONDARY}
                          >
                            <Target className="w-3 h-3" /> Avanzar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCloseOpp(o, 'WON')}
                            className={MOD03_BTN_SECONDARY}
                          >
                            Ganada
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCloseOpp(o, 'LOST')}
                            className={MOD03_BTN_SECONDARY}
                          >
                            Perdida
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Definiciones CRM (Etapas, Fuentes de Información y Motivos)
          </h3>
          <div className="flex gap-2">
            <input
              value={newSourceName}
              onChange={(e) => setNewSourceName(e.target.value)}
              placeholder="Nueva fuente (ej. LinkedIn)"
              className={`${MOD03_INPUT} max-w-[210px]`}
            />
            <button type="button" onClick={handleAddSource} className={MOD03_BTN_SECONDARY}>
              <Plus className="w-3.5 h-3.5" /> Agregar fuente
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
          <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] space-y-1">
            <p className="font-bold text-[var(--studio-ink)]">Etapas de Venta / Compra</p>
            <p className="text-[var(--studio-muted)]">
              {(data?.catalogs.stages ?? [])
                .map((s) => `${s.name} (${Number(s.defaultClosingPct).toFixed(0)}%)`)
                .join(' · ') || 'Cargando...'}
            </p>
          </div>
          <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] space-y-1">
            <p className="font-bold text-[var(--studio-ink)]">Fuentes de Información</p>
            <p className="text-[var(--studio-muted)]">
              {(data?.catalogs.infoSources ?? []).map((s) => s.name).join(' · ') || 'Cargando...'}
            </p>
          </div>
          <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] space-y-1">
            <p className="font-bold text-[var(--studio-ink)]">Motivos Ganada / Perdida</p>
            <p className="text-[var(--studio-muted)]">
              {(data?.catalogs.reasons ?? []).map((r) => r.name).join(' · ') || 'Cargando...'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

export function Mod03ActivitiesScreen() {
  const [activities, setActivities] = useState<CrmActivityDto[]>([]);
  const [bps, setBps] = useState<BpMini[]>([]);
  const [actionType, setActionType] = useState<'PHONE_CALL' | 'MEETING' | 'TASK' | 'NOTE'>(
    'MEETING'
  );
  const [bpId, setBpId] = useState<string>('');
  const [notes, setNotes] = useState('Reunión comercial de seguimiento');
  const [startDatetime, setStartDatetime] = useState('2026-11-24T10:00:00-03:00');
  const [endDatetime, setEndDatetime] = useState('2026-11-24T11:00:00-03:00');
  const [isPersonal, setIsPersonal] = useState(false);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [recurrencePattern, setRecurrencePattern] = useState<'NONE' | 'WEEKLY' | 'MONTHLY'>(
    'NONE'
  );
  const [maxOccurrences, setMaxOccurrences] = useState(4);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const ov = await mod03FetchJson<{
        activities: CrmActivityDto[];
        businessPartners: BpMini[];
      }>('/api/v1/crm/overview');
      setActivities(ov.activities);
      setBps(ov.businessPartners);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando actividades.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod03FetchJson<{
        activities: CrmActivityDto[];
        conflicts: number[];
      }>('/api/v1/crm/activities', {
        method: 'POST',
        body: JSON.stringify({
          actionType,
          bpId: bpId ? Number(bpId) : null,
          isPersonal,
          startDatetime,
          endDatetime,
          reminderEnabled,
          reminderQty: 15,
          reminderUnit: 'MINUTES',
          notes,
          recurrence:
            recurrencePattern !== 'NONE'
              ? {
                  patternType: recurrencePattern,
                  intervalValue: 1,
                  endType: 'AFTER_OCCURRENCES',
                  maxOccurrences,
                }
              : undefined,
        }),
      });
      setNotice({
        error: null,
        ok: `Creada(s) ${res.activities.length} actividad(es)${
          res.conflicts.length > 0
            ? ` · Aviso: solapamiento con ${res.conflicts.length} actividad(es)`
            : ''
        }.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando actividad.',
        ok: null,
      });
    }
  };

  const handleClose = async (activityId: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod03FetchJson(`/api/v1/crm/activities/${activityId}/close`, { method: 'POST' });
      setNotice({ error: null, ok: `Actividad #${activityId} completada.` });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cerrando actividad.',
        ok: null,
      });
    }
  };

  const handleSnooze = async (activityId: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod03FetchJson(`/api/v1/crm/activities/${activityId}/snooze`, {
        method: 'POST',
        body: JSON.stringify({ minutes: 15 }),
      });
      setNotice({ error: null, ok: `Recordatorio de actividad #${activityId} pospuesto 15 min.` });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error al posponer recordatorio.',
        ok: null,
      });
    }
  };

  const handleRunReminders = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod03FetchJson<{ dispatchedCount: number }>(
        '/api/v1/crm/activities/reminders/run',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice({
        error: null,
        ok: `Worker de recordatorios ejecutado: ${res.dispatchedCount} notificación(es) enviadas.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error procesando recordatorios.',
        ok: null,
      });
    }
  };

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Gestión de Actividades, Recurrencia y Recordatorios
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Planificá llamadas, reuniones, tareas y seguimientos vinculados a Socios, Oportunidades y Documentos con privacidad opcional.
            </p>
          </div>
          <button type="button" onClick={handleRunReminders} className={MOD03_BTN_SECONDARY}>
            <BellRing className="w-3.5 h-3.5" /> Procesar recordatorios vencidos
          </button>
        </div>

        <form
          onSubmit={(e) => {
            mod03StopSubmit(e);
            void handleCreate();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Acción</label>
            <select
              value={actionType}
              onChange={(e) =>
                setActionType(e.target.value as 'PHONE_CALL' | 'MEETING' | 'TASK' | 'NOTE')
              }
              className={MOD03_INPUT}
            >
              <option value="MEETING">Reunión</option>
              <option value="PHONE_CALL">Llamada telefónica</option>
              <option value="TASK">Tarea</option>
              <option value="NOTE">Nota</option>
            </select>
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Socio de Negocio
            </label>
            <select
              value={bpId}
              onChange={(e) => setBpId(e.target.value)}
              className={MOD03_INPUT}
            >
              <option value="">(Sin socio específico)</option>
              {bps.map((b) => (
                <option key={b.bpId} value={b.bpId}>
                  {b.bpCode} — {b.bpName}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Asunto / Notas
            </label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={MOD03_INPUT} />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Recurrencia
            </label>
            <div className="flex gap-1.5">
              <select
                value={recurrencePattern}
                onChange={(e) =>
                  setRecurrencePattern(e.target.value as 'NONE' | 'WEEKLY' | 'MONTHLY')
                }
                className={MOD03_INPUT}
              >
                <option value="NONE">Única vez</option>
                <option value="WEEKLY">Semanal</option>
                <option value="MONTHLY">Mensual</option>
              </select>
              {recurrencePattern !== 'NONE' && (
                <input
                  type="number"
                  min={2}
                  max={52}
                  value={maxOccurrences}
                  onChange={(e) => setMaxOccurrences(Number(e.target.value))}
                  aria-label="Cantidad de ocurrencias"
                  className={`${MOD03_INPUT} max-w-[72px] font-mono`}
                />
              )}
            </div>
          </div>

          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Inicio ISO
            </label>
            <input
              value={startDatetime}
              onChange={(e) => setStartDatetime(e.target.value)}
              className={`${MOD03_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Fin ISO</label>
            <input
              value={endDatetime}
              onChange={(e) => setEndDatetime(e.target.value)}
              className={`${MOD03_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-2 flex flex-col gap-1 text-[12px] text-[var(--studio-muted)]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isPersonal}
                onChange={(e) => setIsPersonal(e.target.checked)}
              />
              Actividad personal
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={reminderEnabled}
                onChange={(e) => setReminderEnabled(e.target.checked)}
              />
              Recordatorio 15m
            </label>
          </div>
          <div className="md:col-span-2">
            <button type="submit" className={`${MOD03_BTN_PRIMARY} w-full justify-center`}>
              <Plus className="w-3.5 h-3.5" /> Registrar
            </button>
          </div>
        </form>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Lista de Actividades ({activities.length})
        </h3>
        <div className="space-y-2">
          {activities.length === 0 ? (
            <p className="text-[13px] text-[var(--studio-muted)]">
              No hay actividades registradas aún para esta sociedad.
            </p>
          ) : (
            activities.map((a) => (
              <div
                key={a.activityId}
                className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#556D10]/12 text-[#3B4D0B] dark:text-[#D9F99D] text-[10px] font-mono font-bold">
                      {a.actionType}
                    </span>
                    {a.isPersonal && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--studio-muted)]">
                        <Lock className="w-3 h-3" /> Personal
                      </span>
                    )}
                    {a.recurrenceId && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--studio-muted)]">
                        <Repeat className="w-3 h-3" /> Serie #{a.recurrenceId} (#{a.recurrenceSeqNum})
                      </span>
                    )}
                    <span className="text-[11px] font-mono text-[var(--studio-muted)]">
                      {a.startDatetime.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-[13px] font-bold text-[var(--studio-ink)] truncate">
                    {a.notes || `Actividad #${a.activityId}`}
                  </p>
                  <p className="text-[11px] text-[var(--studio-muted)]">
                    Socio: {a.bpName ?? 'Sin socio'} · Estado:{' '}
                    {a.isClosed ? 'Completada' : 'Abierta'}
                  </p>
                </div>

                {!a.isClosed && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSnooze(a.activityId)}
                      className={MOD03_BTN_SECONDARY}
                    >
                      <Clock className="w-3.5 h-3.5" /> Posponer 15m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClose(a.activityId)}
                      className={MOD03_BTN_PRIMARY}
                    >
                      <Check className="w-3.5 h-3.5" /> Completar
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

export function Mod03CalendarScreen() {
  const [events, setEvents] = useState<
    Array<{
      activityId: number;
      title: string;
      actionType: string;
      startDatetime: string;
      endDatetime: string;
      isPersonal: boolean;
      isMaskedPersonal: boolean;
      location: string | null;
      bpName: string | null;
    }>
  >([]);
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2026-12-31');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ fromDate, toDate });
      const res = await mod03FetchJson<{ events: typeof events }>(
        `/api/v1/crm/calendar?${qs.toString()}`
      );
      setEvents(res.events);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando agenda CRM.',
        ok: null,
      });
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportIcs = () => {
    const qs = new URLSearchParams({ fromDate, toDate, format: 'ICS' });
    window.open(`/api/v1/crm/calendar?${qs.toString()}`, '_blank');
  };

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Calendario Comercial y Agenda de Equipo (RFC 5545)
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Visualizá reuniones y llamadas filtradas por rango; las actividades personales de terceros se protegen automáticamente como bloques &ldquo;Ocupado&rdquo;.
            </p>
          </div>
          <button type="button" onClick={exportIcs} className={MOD03_BTN_SECONDARY}>
            <Download className="w-3.5 h-3.5" /> Exportar calendario (.ics)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
          <div className="sm:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Desde</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className={MOD03_INPUT}
            />
          </div>
          <div className="sm:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Hasta</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className={MOD03_INPUT}
            />
          </div>
          <div>
            <button type="button" onClick={load} className={`${MOD03_BTN_PRIMARY} w-full justify-center`}>
              <RefreshCw className="w-3.5 h-3.5" /> Actualizar
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {events.length === 0 ? (
            <div className="p-4 rounded-[10px] border border-[var(--studio-border)] text-[13px] text-[var(--studio-muted)] flex items-center gap-2">
              <CalendarClock className="w-4 h-4" /> Sin eventos en el rango seleccionado.
            </div>
          ) : (
            events.map((ev) => (
              <div
                key={ev.activityId}
                className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <p className="text-[13px] font-bold text-[var(--studio-ink)]">{ev.title}</p>
                  <p className="text-[11.5px] text-[var(--studio-muted)] font-mono">
                    {ev.startDatetime.slice(0, 16).replace('T', ' ')} al{' '}
                    {ev.endDatetime.slice(0, 16).replace('T', ' ')}
                    {ev.location ? ` · ${ev.location}` : ''}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px] font-mono font-bold">
                  {ev.isMaskedPersonal ? 'PRIVADO' : ev.actionType}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
