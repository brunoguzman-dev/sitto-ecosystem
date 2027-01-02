'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';
import {
  buildWhatsAppCommercialUrl,
  classifyActivityTrafficLight,
  computeOpportunityNextActivity,
  formatCrmMoney,
  formatShortDateEsPy,
} from '@/modules/crm/crm-standalone-domain';
import type { CrmOpportunityDto } from '@/modules/crm/mod03-shared';
import { useCrmContext } from './CrmContextProvider';
import {
  CRM_BTN_PRIMARY,
  CRM_BTN_SECONDARY,
  CRM_INPUT,
  CRM_LABEL,
  trafficLightBadgeClass,
} from './crm-ui-styles';

type PeekTab = 'resumen' | 'seguimiento' | 'documentos';

export function CrmOpportunitySidePeek() {
  const {
    overview,
    isLocalFallback,
    selectedOppId,
    setSelectedOppId,
    advanceStage,
    updateOpportunity,
    closeOpportunity,
    reopenOpportunity,
    convertToQuotation,
    createWorkspaceProjectFromOpp,
    createActivity,
    closeActivity,
    setQualifyLeadBp,
  } = useCrmContext();

  const [tab, setTab] = useState<PeekTab>('resumen');
  const [includeBudgetInWs, setIncludeBudgetInWs] = useState(false);
  const [actType, setActType] = useState<'PHONE_CALL' | 'MEETING' | 'TASK'>('PHONE_CALL');
  const [actWhen, setActWhen] = useState(() => {
    const d = new Date(Date.now() + 2 * 3600000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [actNotes, setActNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [editName, setEditName] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCurrency, setEditCurrency] = useState<'PYG' | 'USD'>('PYG');
  const [editClosingDate, setEditClosingDate] = useState('');
  const [editSourceId, setEditSourceId] = useState<string>('');
  const [editSalespersonId, setEditSalespersonId] = useState<string>('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [converting, setConverting] = useState(false);

  const [lostConfirmOpen, setLostConfirmOpen] = useState(false);
  const [lostReasonId, setLostReasonId] = useState<string>('');
  const [lostRemarks, setLostRemarks] = useState('');
  const [closingOpp, setClosingOpp] = useState(false);
  const [fetchedOpp, setFetchedOpp] = useState<CrmOpportunityDto | null>(null);

  const overviewOpp = overview?.opportunities.find((o) => o.oppId === selectedOppId) ?? null;
  const opp =
    overviewOpp ?? (fetchedOpp && fetchedOpp.oppId === selectedOppId ? fetchedOpp : null);

  useEffect(() => {
    let active = true;
    if (!selectedOppId || overviewOpp || isLocalFallback) {
      return;
    }
    void sittoErpFetch<{ opportunity: CrmOpportunityDto }>(
      `/api/v1/crm/opportunities/${selectedOppId}`
    )
      .then((res) => {
        if (active && res.opportunity) {
          setFetchedOpp(res.opportunity);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isLocalFallback, overviewOpp, selectedOppId]);

  const bp = overview?.businessPartners.find((b) => b.bpId === opp?.bpId) ?? null;
  const salesStages = (overview?.catalogs.stages ?? [])
    .filter((s) => s.isSalesStage && !s.isCancelled)
    .sort((a, b) => a.stageNum - b.stageNum);
  const lossReasons = (overview?.catalogs.reasons ?? []).filter(
    (r) => r.isActive && r.applicableStatus !== 'WON'
  );
  const erpEnabled = isSittoErpRouteAccessible();

  useEffect(() => {
    if (!opp) return;
    setTab('resumen');
    setEditMode(false);
    setEditName(opp.name);
    setEditAmount(String(opp.potentialAmtDoc ?? '0'));
    setEditCurrency(opp.currencyCode === 'USD' ? 'USD' : 'PYG');
    setEditClosingDate(opp.predictedClosingDate);
    setEditSourceId(opp.infoSourceId ? String(opp.infoSourceId) : '');
    setEditSalespersonId(opp.salespersonId ? String(opp.salespersonId) : '');
    setEditNotes(opp.remarks ?? '');
    setLostConfirmOpen(false);
    setLostRemarks('');
    const firstLossReason = (overview?.catalogs.reasons ?? []).find(
      (r) => r.isActive && r.applicableStatus !== 'WON'
    );
    setLostReasonId(firstLossReason ? String(firstLossReason.reasonId) : '');

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setSelectedOppId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opp?.oppId]);

  if (!opp || !overview) return null;

  const waUrl = buildWhatsAppCommercialUrl(bp?.phone);

  const handleSaveEdit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editName.trim()) return;
    setSavingEdit(true);
    const ok = await updateOpportunity(opp.oppId, {
      name: editName.trim(),
      potentialAmtDoc: editAmount || '0',
      currencyCode: editCurrency,
      predictedClosingDate: editClosingDate,
      infoSourceId: editSourceId ? Number(editSourceId) : null,
      salespersonId: editSalespersonId ? Number(editSalespersonId) : null,
      remarks: editNotes.trim() || null,
      expectedVersion: opp.version,
    });
    setSavingEdit(false);
    if (ok) {
      setEditMode(false);
    }
  };

  const handleConfirmLost = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const parsedReason = lostReasonId ? Number(lostReasonId) : null;
    if (lossReasons.length > 0 && !parsedReason) return;
    setClosingOpp(true);
    const ok = await closeOpportunity(
      opp.oppId,
      'LOST',
      parsedReason,
      lostRemarks.trim() || null
    );
    setClosingOpp(false);
    if (ok) {
      setLostConfirmOpen(false);
    }
  };

  const linkedActivities = overview.activities
    .filter(
      (a) =>
        (a.linkedDocEntry !== null && a.linkedDocEntry === opp.oppId) ||
        (a.bpId !== null && a.bpId === opp.bpId)
    )
    .sort((a, b) => {
      if (a.isClosed !== b.isClosed) return a.isClosed ? 1 : -1;
      return new Date(a.startDatetime).getTime() - new Date(b.startDatetime).getTime();
    });

  const nextAct = computeOpportunityNextActivity(opp, overview.activities);

  const handleCreateActivity = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!actNotes.trim()) return;
    setBusy(true);
    const iso = new Date(actWhen).toISOString();
    const ok = await createActivity({
      actionType: actType,
      bpId: opp.bpId,
      linkedDocEntry: opp.oppId,
      startDatetime: iso,
      endDatetime: iso,
      notes: actNotes.trim(),
    });
    setBusy(false);
    if (ok) setActNotes('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-peek-title"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) setSelectedOppId(null);
      }}
    >
      <aside className="w-full sm:max-w-xl h-full bg-[var(--studio-surface)] border-l-0 sm:border-l border-[var(--studio-border)] flex flex-col overflow-hidden">
        {/* Encabezado */}
        <div className="p-4 sm:p-5 border-b border-[var(--studio-border)] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2
                id="crm-peek-title"
                className="text-[18px] font-bold text-[var(--studio-ink)] leading-snug"
              >
                {opp.name}
              </h2>
              <p className="text-[13px] text-[var(--studio-muted)] truncate">
                {opp.bpName} ·{' '}
                <span className="font-mono text-[12px]">{opp.bpCode}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedOppId(null)}
              aria-label="Cerrar detalle de oportunidad"
              className="min-w-[40px] min-h-[40px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[20px] font-bold tabular-nums text-[var(--studio-ink)]">
              {formatCrmMoney(opp.potentialAmtDoc, opp.currencyCode)}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11.5px] font-semibold tabular-nums ${trafficLightBadgeClass(
                nextAct.trafficLight
              )}`}
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              <span>{nextAct.label}</span>
            </span>
            {opp.status !== 'OPEN' && (
              <span
                className={`px-2 py-0.5 rounded-full border text-[11.5px] font-semibold ${
                  opp.status === 'WON'
                    ? trafficLightBadgeClass('CLOSED')
                    : trafficLightBadgeClass('OVERDUE')
                }`}
              >
                {opp.status === 'WON' ? 'Ganada' : 'Perdida'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label htmlFor="crm-peek-stage" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Etapa
              </label>
              <select
                id="crm-peek-stage"
                value={opp.currentStageDefId ?? ''}
                disabled={opp.status !== 'OPEN'}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  if (nextId > 0) void advanceStage(opp.oppId, nextId);
                }}
                className={`${CRM_INPUT} min-h-[36px] py-1.5 text-[12.5px]`}
              >
                {salesStages.map((s) => (
                  <option key={s.stageDefId} value={s.stageDefId}>
                    {s.name} ({Math.round(Number(s.defaultClosingPct))}%)
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col justify-end text-[12px] text-[var(--studio-muted)]">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cierre estimado: {opp.predictedClosingDate}</span>
              </span>
              <span className="tabular-nums mt-1">
                Ponderado: {formatCrmMoney(opp.weightedAmtLc, 'PYG')}
              </span>
            </div>
          </div>

          {/* 3 pestañas máximas (UX-03) */}
          <div className="flex gap-1.5 pt-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Secciones de la oportunidad">
            {(
              [
                { id: 'resumen', label: 'Resumen' },
                { id: 'seguimiento', label: `Seguimiento (${linkedActivities.length})` },
                { id: 'documentos', label: 'Documentos' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`shrink-0 whitespace-nowrap min-h-[40px] sm:min-h-[36px] px-3.5 rounded-[8px] text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)] border border-[var(--studio-border)]'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)] border border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Cuerpo */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-[max(1.75rem,env(safe-area-inset-bottom,0px))] space-y-5">
          {tab === 'resumen' && (
            <>
              <section className="space-y-2.5">
                <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Datos del contacto
                </h3>
                <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-4 space-y-2 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">Tipo</span>
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {bp?.bpType === 'LEAD' ? 'Prospecto' : 'Cliente'}
                    </span>
                  </div>
                  {bp?.phone && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[var(--studio-muted)]">
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Teléfono</span>
                      </span>
                      <div className="inline-flex items-center gap-2">
                        <a
                          href={`tel:${bp.phone.replace(/\s+/g, '')}`}
                          className="font-mono text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                        >
                          {bp.phone}
                        </a>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Escribir por WhatsApp a ${bp.bpName}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766]"
                          >
                            <MessageCircle className="w-3 h-3" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                  {bp?.email && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[var(--studio-muted)]">
                        <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Correo</span>
                      </span>
                      <a
                        href={`mailto:${bp.email}`}
                        className="text-[var(--studio-ink)] hover:text-[#6E8B14] hover:underline truncate"
                      >
                        {bp.email}
                      </a>
                    </div>
                  )}
                  {bp?.pyCityName && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[var(--studio-muted)]">
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ciudad</span>
                      </span>
                      <span className="text-[var(--studio-ink)]">{bp.pyCityName}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">RUC / CI</span>
                    <span className="font-mono text-[12.5px] text-[var(--studio-ink)]">
                      {bp?.taxId ?? 'Pendiente'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--studio-muted)]">Vendedor</span>
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {(overview.teamMembers ?? []).find((t) => t.userId === opp.salespersonId)
                        ?.fullName ??
                        (opp.salespersonId ? `Usuario #${opp.salespersonId}` : 'Sin asignar')}
                    </span>
                  </div>
                </div>
                {bp?.bpType === 'LEAD' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOppId(null);
                      setQualifyLeadBp(bp);
                    }}
                    className={CRM_BTN_SECONDARY}
                  >
                    Completar RUC y calificar prospecto
                  </button>
                )}
              </section>

              <section className="space-y-3 border-t border-[var(--studio-border)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                    Detalles y notas
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditMode((v) => !v)}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{editMode ? 'Cancelar edición' : 'Editar oportunidad'}</span>
                  </button>
                </div>

                {editMode ? (
                  <form
                    onSubmit={handleSaveEdit}
                    className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-4 space-y-3"
                  >
                    <div>
                      <label htmlFor="crm-edit-opp-name" className={CRM_LABEL}>
                        Nombre de oportunidad *
                      </label>
                      <input
                        id="crm-edit-opp-name"
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className={CRM_INPUT}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="col-span-2">
                        <label htmlFor="crm-edit-opp-amt" className={CRM_LABEL}>
                          Monto estimado
                        </label>
                        <input
                          id="crm-edit-opp-amt"
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          className={`${CRM_INPUT} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label htmlFor="crm-edit-opp-cur" className={CRM_LABEL}>
                          Moneda
                        </label>
                        <select
                          id="crm-edit-opp-cur"
                          value={editCurrency}
                          onChange={(e) =>
                            setEditCurrency(e.target.value === 'USD' ? 'USD' : 'PYG')
                          }
                          className={CRM_INPUT}
                        >
                          <option value="PYG">Gs.</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="crm-edit-opp-close" className={CRM_LABEL}>
                          Cierre estimado
                        </label>
                        <input
                          id="crm-edit-opp-close"
                          type="date"
                          value={editClosingDate}
                          onChange={(e) => setEditClosingDate(e.target.value)}
                          className={`${CRM_INPUT} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label htmlFor="crm-edit-opp-src" className={CRM_LABEL}>
                          Canal de origen
                        </label>
                        <select
                          id="crm-edit-opp-src"
                          value={editSourceId}
                          onChange={(e) => setEditSourceId(e.target.value)}
                          className={CRM_INPUT}
                        >
                          <option value="">Sin especificar</option>
                          {(overview.catalogs.infoSources ?? []).map((src) => (
                            <option key={src.sourceId} value={src.sourceId}>
                              {src.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {(overview.teamMembers ?? []).length > 0 && (
                      <div>
                        <label htmlFor="crm-edit-opp-sp" className={CRM_LABEL}>
                          Vendedor asignado
                        </label>
                        <select
                          id="crm-edit-opp-sp"
                          value={editSalespersonId}
                          onChange={(e) => setEditSalespersonId(e.target.value)}
                          className={CRM_INPUT}
                        >
                          <option value="">Sin asignar</option>
                          {(overview.teamMembers ?? []).map((tm) => (
                            <option key={tm.userId} value={tm.userId}>
                              {tm.fullName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label htmlFor="crm-edit-opp-notes" className={CRM_LABEL}>
                        Notas
                      </label>
                      <textarea
                        id="crm-edit-opp-notes"
                        rows={3}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        className={`${CRM_INPUT} min-h-[76px] resize-y`}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditMode(false)}
                        className={CRM_BTN_SECONDARY}
                      >
                        Cancelar
                      </button>
                      <button type="submit" disabled={savingEdit} className={CRM_BTN_PRIMARY}>
                        {savingEdit ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="text-[13px] text-[var(--studio-body)] leading-relaxed whitespace-pre-line">
                    {opp.remarks || 'Sin notas registradas para esta oportunidad.'}
                  </p>
                )}
              </section>

              {opp.status === 'OPEN' ? (
                <section className="space-y-3 border-t border-[var(--studio-border)] pt-4">
                  <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={closingOpp}
                      onClick={async () => {
                        setClosingOpp(true);
                        await closeOpportunity(opp.oppId, 'WON');
                        setClosingOpp(false);
                      }}
                      className={CRM_BTN_PRIMARY}
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>Marcar ganada</span>
                    </button>
                    <button
                      type="button"
                      disabled={closingOpp}
                      onClick={() => setLostConfirmOpen((v) => !v)}
                      className={CRM_BTN_SECONDARY}
                    >
                      <XCircle className="w-4 h-4" aria-hidden="true" />
                      <span>Marcar perdida</span>
                    </button>
                  </div>

                  {lostConfirmOpen && (
                    <form
                      onSubmit={handleConfirmLost}
                      className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/45 p-4 space-y-3"
                    >
                      <p className="text-[12.5px] font-semibold text-[var(--studio-ink)]">
                        Indicá el motivo de pérdida
                      </p>
                      {lossReasons.length > 0 ? (
                        <div>
                          <label htmlFor="crm-lost-reason" className={CRM_LABEL}>
                            Motivo *
                          </label>
                          <select
                            id="crm-lost-reason"
                            required
                            value={lostReasonId}
                            onChange={(e) => setLostReasonId(e.target.value)}
                            className={CRM_INPUT}
                          >
                            {lossReasons.map((r) => (
                              <option key={r.reasonId} value={r.reasonId}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <p className="text-[12px] text-[var(--studio-muted)]">
                          No hay motivos cargados en{' '}
                          <Link href="/crm/settings" className="underline text-[#495F08] dark:text-[#CBE766]">
                            Ajustes CRM
                          </Link>
                          . Cargá al menos un motivo para registrar cierres como perdida.
                        </p>
                      )}
                      <div>
                        <label htmlFor="crm-lost-remarks" className={CRM_LABEL}>
                          Observación (opcional)
                        </label>
                        <input
                          id="crm-lost-remarks"
                          type="text"
                          placeholder="Ej. Eligió pago en 6 cuotas sin interés"
                          value={lostRemarks}
                          onChange={(e) => setLostRemarks(e.target.value)}
                          className={CRM_INPUT}
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setLostConfirmOpen(false)}
                          className={CRM_BTN_SECONDARY}
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={closingOpp || (lossReasons.length > 0 && !lostReasonId)}
                          className={CRM_BTN_PRIMARY}
                        >
                          {closingOpp ? 'Cerrando...' : 'Confirmar cierre'}
                        </button>
                      </div>
                    </form>
                  )}
                </section>
              ) : (
                <section className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--studio-border)] pt-4">
                  <span className="text-[12.5px] text-[var(--studio-muted)]">
                    Cierre registrado el {opp.actualClosingDate ?? opp.predictedClosingDate}
                  </span>
                  <button
                    type="button"
                    onClick={() => void reopenOpportunity(opp.oppId)}
                    className={CRM_BTN_SECONDARY}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Reabrir oportunidad</span>
                  </button>
                </section>
              )}
            </>
          )}

          {tab === 'seguimiento' && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateActivity}
                className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="crm-peek-act-type" className={CRM_LABEL}>
                      Tipo
                    </label>
                    <select
                      id="crm-peek-act-type"
                      value={actType}
                      onChange={(e) =>
                        setActType(e.target.value as 'PHONE_CALL' | 'MEETING' | 'TASK')
                      }
                      className={CRM_INPUT}
                    >
                      <option value="PHONE_CALL">Llamada</option>
                      <option value="MEETING">Reunión</option>
                      <option value="TASK">Tarea</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="crm-peek-act-when" className={CRM_LABEL}>
                      Fecha y hora
                    </label>
                    <input
                      id="crm-peek-act-when"
                      type="datetime-local"
                      value={actWhen}
                      onChange={(e) => setActWhen(e.target.value)}
                      className={`${CRM_INPUT} tabular-nums`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="crm-peek-act-notes" className={CRM_LABEL}>
                    Descripción
                  </label>
                  <input
                    id="crm-peek-act-notes"
                    type="text"
                    required
                    placeholder="Ej. Confirmar presupuesto enviado"
                    value={actNotes}
                    onChange={(e) => setActNotes(e.target.value)}
                    className={CRM_INPUT}
                  />
                </div>
                <button type="submit" disabled={busy} className={CRM_BTN_PRIMARY}>
                  {busy ? 'Guardando...' : 'Agendar seguimiento'}
                </button>
              </form>

              <div className="space-y-2">
                {linkedActivities.length === 0 ? (
                  <p className="text-[13px] text-[var(--studio-muted)] py-4 text-center">
                    Todavía no hay actividades vinculadas a esta oportunidad.
                  </p>
                ) : (
                  linkedActivities.map((act) => {
                    const light = classifyActivityTrafficLight(act);
                    return (
                      <div
                        key={act.activityId}
                        className="rounded-[12px] border border-[var(--studio-border)] p-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums ${trafficLightBadgeClass(
                                light
                              )}`}
                            >
                              {light === 'OVERDUE'
                                ? 'Vencida'
                                : light === 'TODAY'
                                  ? 'Hoy'
                                  : light === 'CLOSED'
                                    ? 'Hecha'
                                    : formatShortDateEsPy(act.startDatetime)}
                            </span>
                            <span className="text-[12px] font-semibold text-[var(--studio-muted)]">
                              {act.actionType === 'PHONE_CALL'
                                ? 'Llamada'
                                : act.actionType === 'MEETING'
                                  ? 'Reunión'
                                  : 'Tarea'}
                            </span>
                          </div>
                          <p className="text-[13px] text-[var(--studio-ink)]">
                            {act.notes || 'Seguimiento comercial'}
                          </p>
                        </div>
                        {!act.isClosed && (
                          <button
                            type="button"
                            onClick={() => void closeActivity(act.activityId)}
                            className={CRM_BTN_SECONDARY}
                          >
                            Listo
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'documentos' && (
            <div className="space-y-4">
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <FileText className="w-4 h-4 mt-0.5 text-[#495F08] dark:text-[#CBE766] shrink-0" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                      Presupuesto comercial
                    </p>
                    <p className="text-[12.5px] text-[var(--studio-muted)] leading-relaxed">
                      Convertí esta oportunidad en un presupuesto dentro de Sitto ERP manteniendo la trazabilidad comercial.
                    </p>
                  </div>
                </div>
                {opp.linkedFinalDocEntry ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#6E8B14]/35 bg-[#6E8B14]/10 text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                      Presupuesto #{opp.linkedFinalDocEntry} ya generado
                    </span>
                    {erpEnabled && (
                      <Link
                        href="/erp/sales/quotations"
                        className={CRM_BTN_PRIMARY}
                      >
                        <span>Ver Presupuesto</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                ) : erpEnabled ? (
                  <button
                    type="button"
                    disabled={converting}
                    onClick={async () => {
                      if (converting) return;
                      setConverting(true);
                      try {
                        await convertToQuotation(opp.oppId);
                      } finally {
                        setConverting(false);
                      }
                    }}
                    className={CRM_BTN_PRIMARY}
                  >
                    <span>
                      {converting ? 'Generando presupuesto...' : 'Crear presupuesto en ERP'}
                    </span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                ) : (
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    La integración directa con presupuestos se activa al habilitar Sitto ERP en tu sociedad.
                  </p>
                )}
              </div>

              {opp.linkedFinalDocEntry && (
                <div className="rounded-[12px] border border-[var(--studio-border)] p-3.5 flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-mono text-[var(--studio-ink)]">
                    Documento #{opp.linkedFinalDocEntry}
                  </span>
                  {erpEnabled && (
                    <Link
                      href="/erp/sales/quotations"
                      className="text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                    >
                      Ver en Ventas
                    </Link>
                  )}
                </div>
              )}

              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                    Proyecto operativo en Workspace
                  </p>
                  <p className="text-[12.5px] text-[var(--studio-muted)] leading-relaxed">
                    Coordiná la entrega con tu equipo en un tablero Kanban sin exponer datos fiscales ni contables.
                  </p>
                </div>

                {opp.projectCode ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="font-mono text-[12.5px] font-semibold text-[var(--studio-ink)]">
                      {opp.projectCode}
                    </span>
                    <Link
                      href="/workspaces"
                      className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                    >
                      <span>Abrir en Workspace</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <label className="inline-flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeBudgetInWs}
                        onChange={(e) => setIncludeBudgetInWs(e.target.checked)}
                      />
                      <span>Incluir monto estimado como presupuesto del proyecto</span>
                    </label>
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          void createWorkspaceProjectFromOpp(opp.oppId, {
                            includeBudget: includeBudgetInWs,
                          })
                        }
                        className={CRM_BTN_SECONDARY}
                      >
                        <span>Crear proyecto en Workspace</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
