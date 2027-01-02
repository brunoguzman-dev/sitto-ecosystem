'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Clock, MessageCircle, Plus } from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  CRM_DEFAULT_PAGE_SIZE,
  buildWhatsAppCommercialUrl,
  classifyActivityTrafficLight,
  formatShortDateEsPy,
} from '@/modules/crm/crm-standalone-domain';
import type { CrmActivityDto } from '@/modules/crm/mod03-shared';
import { useCrmContext } from './CrmContextProvider';
import {
  CRM_BTN_PRIMARY,
  CRM_BTN_SECONDARY,
  CRM_CARD,
  CRM_INPUT,
  CRM_LABEL,
  trafficLightBadgeClass,
} from './crm-ui-styles';

function actionLabel(type: CrmActivityDto['actionType']): string {
  switch (type) {
    case 'PHONE_CALL':
      return 'Llamada';
    case 'MEETING':
      return 'Reunión';
    case 'TASK':
      return 'Tarea';
    case 'NOTE':
      return 'Nota';
    default:
      return 'Seguimiento';
  }
}

export function CrmActivitiesView() {
  const {
    overview,
    loading,
    isLocalFallback,
    createActivity,
    closeActivity,
    snoozeActivity,
    setSelectedOppId,
  } = useCrmContext();
  const [showClosed, setShowClosed] = useState(false);
  const [formOpenMobile, setFormOpenMobile] = useState(false);
  const [mobileBucket, setMobileBucket] = useState<'ALL' | 'OVERDUE' | 'TODAY' | 'UPCOMING'>('ALL');
  const [actionType, setActionType] = useState<'PHONE_CALL' | 'MEETING' | 'TASK'>('PHONE_CALL');
  const [bpId, setBpId] = useState<string>('');
  const [assignedUserId, setAssignedUserId] = useState<string>('');
  const [filterUserId, setFilterUserId] = useState<string>('');
  const [page, setPage] = useState(1);
  const [pagedServer, setPagedServer] = useState<{
    activities: CrmActivityDto[];
    totalCount: number;
    page: number;
    totalPages: number;
  } | null>(null);
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 3600000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    if (isLocalFallback || !overview) {
      setPagedServer(null);
      return;
    }
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(CRM_DEFAULT_PAGE_SIZE),
    });
    if (filterUserId) params.set('assignedUserId', filterUserId);
    if (!showClosed) params.set('onlyOpen', 'true');

    void sittoErpFetch<{
      activities: CrmActivityDto[];
      totalCount: number;
      page: number;
      totalPages: number;
    }>(`/api/v1/crm/activities?${params.toString()}`)
      .then((res) => {
        if (active) setPagedServer(res);
      })
      .catch(() => {
        if (active) setPagedServer(null);
      });

    return () => {
      active = false;
    };
  }, [filterUserId, isLocalFallback, overview, page, showClosed]);

  const bpPhoneById = useMemo(
    () =>
      new Map<number, string | null>(
        (overview?.businessPartners ?? []).map((b) => [b.bpId, b.phone ?? null])
      ),
    [overview?.businessPartners]
  );

  const commercialPartners = useMemo(
    () => (overview?.businessPartners ?? []).filter((b) => b.bpType.toUpperCase() !== 'VENDOR'),
    [overview?.businessPartners]
  );

  const grouped = useMemo(() => {
    const baseList = pagedServer?.activities ?? overview?.activities ?? [];
    const list =
      pagedServer || !filterUserId
        ? baseList
        : baseList.filter((a) => a.assignedUserId === Number(filterUserId));
    const overdue: CrmActivityDto[] = [];
    const today: CrmActivityDto[] = [];
    const upcoming: CrmActivityDto[] = [];
    const closed: CrmActivityDto[] = [];

    for (const act of list) {
      const light = classifyActivityTrafficLight(act);
      if (light === 'OVERDUE') overdue.push(act);
      else if (light === 'TODAY') today.push(act);
      else if (light === 'CLOSED') closed.push(act);
      else upcoming.push(act);
    }

    const byDateAsc = (a: CrmActivityDto, b: CrmActivityDto) =>
      new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime();

    return {
      overdue: overdue.sort(byDateAsc),
      today: today.sort(byDateAsc),
      upcoming: upcoming.sort(byDateAsc),
      closed,
    };
  }, [overview, pagedServer, filterUserId]);

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!notes.trim()) return;
    setSaving(true);
    const iso = new Date(when).toISOString();
    const ok = await createActivity({
      actionType,
      assignedUserId: assignedUserId ? Number(assignedUserId) : null,
      bpId: bpId ? Number(bpId) : null,
      startDatetime: iso,
      endDatetime: iso,
      notes: notes.trim(),
    });
    setSaving(false);
    if (ok) {
      setNotes('');
      setBpId('');
      setFormOpenMobile(false);
    }
  };

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  const renderGroup = (
    title: string,
    light: 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'CLOSED',
    items: CrmActivityDto[]
  ) => (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
          <span>{title}</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${trafficLightBadgeClass(
              light
            )}`}
          >
            {items.length}
          </span>
        </h2>
      </div>

      {items.length === 0 ? (
        <div className={`${CRM_CARD} p-4 text-[12.5px] text-[var(--studio-muted)]`}>
          Sin actividades en este bloque.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((act) => {
            const rawPhone = act.phone ?? (act.bpId ? bpPhoneById.get(act.bpId) : null);
            const waUrl = buildWhatsAppCommercialUrl(rawPhone);
            return (
            <article
              key={act.activityId}
              className={`${CRM_CARD} p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums ${trafficLightBadgeClass(
                      light
                    )}`}
                  >
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    <span>{formatShortDateEsPy(act.startDatetime)}</span>
                  </span>
                  <span className="text-[12px] font-semibold text-[var(--studio-muted)]">
                    {actionLabel(act.actionType)}
                  </span>
                  {act.bpName && (
                    <span className="text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
                      · {act.bpName}
                    </span>
                  )}
                </div>
                <p className="text-[13.5px] text-[var(--studio-ink)]">
                  {act.notes || 'Seguimiento comercial'}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                {waUrl && (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Escribir por WhatsApp a ${act.bpName || 'contacto'}`}
                    className={`${CRM_BTN_SECONDARY} min-h-[40px] sm:min-h-[34px] text-[12px]`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                )}
                {act.linkedDocEntry && (
                  <button
                    type="button"
                    onClick={() => setSelectedOppId(act.linkedDocEntry)}
                    className={`${CRM_BTN_SECONDARY} min-h-[40px] sm:min-h-[34px] text-[12px]`}
                  >
                    Ver ficha
                  </button>
                )}
                {!act.isClosed && (
                  <>
                    <button
                      type="button"
                      onClick={() => void snoozeActivity(act.activityId, act)}
                      className={`${CRM_BTN_SECONDARY} min-h-[40px] sm:min-h-[34px] text-[12px]`}
                    >
                      +1 día
                    </button>
                    <button
                      type="button"
                      onClick={() => void closeActivity(act.activityId)}
                      className={`${CRM_BTN_PRIMARY} min-h-[40px] sm:min-h-[34px] px-3 text-[12px] ${
                        act.linkedDocEntry ? 'col-span-2 sm:col-span-1' : ''
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Hecha</span>
                    </button>
                  </>
                )}
              </div>
            </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
        <div className="space-y-1">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
            Agenda y seguimiento
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)] tabular-nums">
            {grouped.overdue.length} vencida{grouped.overdue.length === 1 ? '' : 's'} ·{' '}
            {grouped.today.length} para hoy · {grouped.upcoming.length} próxima
            {grouped.upcoming.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(overview?.teamMembers ?? []).length > 0 && (
            <select
              aria-label="Filtrar agenda por vendedor"
              value={filterUserId}
              onChange={(e) => {
                setFilterUserId(e.target.value);
                setPage(1);
              }}
              className={`${CRM_INPUT} w-auto min-h-[40px] sm:min-h-[36px] text-[12.5px]`}
            >
              <option value="">Todo el equipo</option>
              {(overview?.teamMembers ?? []).map((tm) => (
                <option key={tm.userId} value={tm.userId}>
                  {tm.fullName}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setFormOpenMobile((v) => !v)}
            aria-expanded={formOpenMobile}
            className={`${CRM_BTN_PRIMARY} sm:hidden`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{formOpenMobile ? 'Ocultar' : 'Agendar'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowClosed((v) => !v)}
            className={CRM_BTN_SECONDARY}
          >
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showClosed ? 'Ocultar hechas' : `Hechas (${grouped.closed.length})`}</span>
          </button>
        </div>
      </div>

      {/* Formulario rápido en línea (colapsable en móvil para priorizar vencidas/hoy) */}
      <form
        onSubmit={handleSubmit}
        className={`${CRM_CARD} p-4 ${
          formOpenMobile ? 'grid' : 'hidden sm:grid'
        } grid-cols-1 sm:grid-cols-2 ${
          (overview?.teamMembers ?? []).length > 0 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
        } gap-3 items-end`}
      >
        <div>
          <label htmlFor="crm-act-type" className={CRM_LABEL}>
            Tipo
          </label>
          <select
            id="crm-act-type"
            value={actionType}
            onChange={(e) => setActionType(e.target.value as 'PHONE_CALL' | 'MEETING' | 'TASK')}
            className={CRM_INPUT}
          >
            <option value="PHONE_CALL">Llamada</option>
            <option value="MEETING">Reunión</option>
            <option value="TASK">Tarea</option>
          </select>
        </div>
        <div>
          <label htmlFor="crm-act-bp" className={CRM_LABEL}>
            Cliente / Prospecto
          </label>
          <select
            id="crm-act-bp"
            value={bpId}
            onChange={(e) => setBpId(e.target.value)}
            className={CRM_INPUT}
          >
            <option value="">General</option>
            {commercialPartners.map((b) => (
              <option key={b.bpId} value={b.bpId}>
                {b.bpName}
              </option>
            ))}
          </select>
        </div>
        {(overview?.teamMembers ?? []).length > 0 && (
          <div>
            <label htmlFor="crm-act-user" className={CRM_LABEL}>
              Responsable
            </label>
            <select
              id="crm-act-user"
              value={assignedUserId}
              onChange={(e) => setAssignedUserId(e.target.value)}
              className={CRM_INPUT}
            >
              <option value="">Asignarme a mí</option>
              {(overview?.teamMembers ?? []).map((tm) => (
                <option key={tm.userId} value={tm.userId}>
                  {tm.fullName}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="crm-act-when" className={CRM_LABEL}>
            Fecha y hora
          </label>
          <input
            id="crm-act-when"
            type="datetime-local"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            className={`${CRM_INPUT} tabular-nums`}
          />
        </div>
        <div>
          <label htmlFor="crm-act-notes" className={CRM_LABEL}>
            Qué hacer
          </label>
          <input
            id="crm-act-notes"
            type="text"
            required
            placeholder="Ej. Llamar para cerrar fecha"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={CRM_INPUT}
          />
        </div>
        <button type="submit" disabled={saving} className={CRM_BTN_PRIMARY}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'Agendando...' : 'Agendar'}</span>
        </button>
      </form>

      {/* Píldoras rápidas de enfoque en móvil */}
      <div className="flex sm:hidden gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
        {(
          [
            { id: 'ALL', label: 'Todas' },
            { id: 'OVERDUE', label: `Vencidas (${grouped.overdue.length})` },
            { id: 'TODAY', label: `Hoy (${grouped.today.length})` },
            { id: 'UPCOMING', label: `Próximas (${grouped.upcoming.length})` },
          ] as const
        ).map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setMobileBucket(b.id)}
            className={`shrink-0 min-h-[38px] px-3.5 rounded-full border text-[12px] font-semibold whitespace-nowrap tabular-nums cursor-pointer transition-colors ${
              mobileBucket === b.id
                ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>

      <div className="space-y-5">
        {grouped.overdue.length > 0 &&
          (mobileBucket === 'ALL' || mobileBucket === 'OVERDUE') &&
          renderGroup('Vencidas', 'OVERDUE', grouped.overdue)}
        {(mobileBucket === 'ALL' || mobileBucket === 'TODAY') &&
          renderGroup('Para hoy', 'TODAY', grouped.today)}
        {(mobileBucket === 'ALL' || mobileBucket === 'UPCOMING') &&
          renderGroup('Próximas', 'UPCOMING', grouped.upcoming)}
        {showClosed && renderGroup('Completadas', 'CLOSED', grouped.closed)}
      </div>

      {pagedServer && pagedServer.totalPages > 1 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[var(--studio-muted)] tabular-nums">
          <span>
            Página {pagedServer.page} de {pagedServer.totalPages} ({pagedServer.totalCount} actividades)
          </span>
          <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagedServer.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={CRM_BTN_SECONDARY}
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={pagedServer.page >= pagedServer.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className={CRM_BTN_SECONDARY}
            >
              <span>Siguiente</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
