'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

export function CrmNewOpportunityModal() {
  const {
    overview,
    isLocalFallback,
    newOppOpen,
    newOppBpId,
    closeNewOpportunityModal,
    createOpportunity,
  } = useCrmContext();

  const [bpId, setBpId] = useState<string>('');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'PYG' | 'USD'>('PYG');
  const [stageDefId, setStageDefId] = useState<string>('');
  const [closingDate, setClosingDate] = useState(() =>
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  );
  const [infoSourceId, setInfoSourceId] = useState('');
  const [salespersonId, setSalespersonId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const salesStages = (overview?.catalogs.stages ?? [])
    .filter((s) => s.isSalesStage && !s.isCancelled)
    .sort((a, b) => a.stageNum - b.stageNum);
  const partners = (overview?.businessPartners ?? []).filter(
    (p) => p.bpType.toUpperCase() !== 'VENDOR'
  );
  const teamMembers = overview?.teamMembers ?? [];
  const [fallbackPartner, setFallbackPartner] = useState<{
    bpId: number;
    bpName: string;
    bpType: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (!newOppOpen || !newOppBpId) {
      setFallbackPartner(null);
      return;
    }
    if (partners.some((p) => p.bpId === newOppBpId)) {
      setFallbackPartner(null);
      return;
    }
    if (isLocalFallback) return;
    void sittoErpFetch<{
      contacts: Array<{ bpId: number; bpName: string; bpType: string }>;
    }>(`/api/v1/crm/contacts?page=1&pageSize=100`)
      .then((res) => {
        if (!active) return;
        const found = (res.contacts ?? []).find((c) => c.bpId === newOppBpId);
        if (found) setFallbackPartner(found);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isLocalFallback, newOppBpId, newOppOpen, partners]);

  useEffect(() => {
    if (!newOppOpen) return;
    setBpId(newOppBpId ? String(newOppBpId) : partners[0] ? String(partners[0].bpId) : '');
    setName('');
    setAmount('');
    setCurrency('PYG');
    setStageDefId(salesStages[0] ? String(salesStages[0].stageDefId) : '');
    setClosingDate(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
    setInfoSourceId('');
    setSalespersonId('');
    setRemarks('');
    setErr(null);

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') closeNewOpportunityModal();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newOppOpen, newOppBpId]);

  if (!newOppOpen || !overview) return null;

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const numBpId = Number(bpId);
    if (!Number.isInteger(numBpId) || numBpId <= 0) {
      setErr('Seleccioná un cliente o prospecto.');
      return;
    }
    if (name.trim().length < 2) {
      setErr('Ingresá el nombre de la oportunidad.');
      return;
    }

    setErr(null);
    setSaving(true);
    const ok = await createOpportunity({
      bpId: numBpId,
      name: name.trim(),
      potentialAmtDoc: amount || '0',
      currencyCode: currency,
      stageDefId: stageDefId ? Number(stageDefId) : null,
      predictedClosingDate: closingDate,
      infoSourceId: infoSourceId ? Number(infoSourceId) : null,
      salespersonId: salespersonId ? Number(salespersonId) : null,
      remarks: remarks.trim() || null,
    });
    setSaving(false);
    if (ok) {
      closeNewOpportunityModal();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-new-opp-title"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) closeNewOpportunityModal();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto mt-2.5 shrink-0"
        />
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--studio-border)]">
          <h2 id="crm-new-opp-title" className="text-[17px] font-bold text-[var(--studio-ink)]">
            Nueva oportunidad
          </h2>
          <button
            type="button"
            onClick={closeNewOpportunityModal}
            aria-label="Cerrar nueva oportunidad"
            className="min-w-[40px] min-h-[40px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-4">
          {err && (
            <div
              role="alert"
              className="rounded-[10px] px-3.5 py-2.5 text-[12.5px] font-medium border border-[#FDA29B] dark:border-rose-500/40 bg-[#FEF3F2] dark:bg-rose-950/50 text-[#B42318] dark:text-rose-200"
            >
              {err}
            </div>
          )}

          <div>
            <label htmlFor="crm-no-bp" className={CRM_LABEL}>
              Cliente / Prospecto *
            </label>
            <select
              id="crm-no-bp"
              required
              value={bpId}
              onChange={(e) => setBpId(e.target.value)}
              className={CRM_INPUT}
            >
              <option value="">Seleccioná un contacto...</option>
              {partners.map((p) => (
                <option key={p.bpId} value={p.bpId}>
                  {p.bpName} ({p.bpType === 'LEAD' ? 'Prospecto' : 'Cliente'})
                </option>
              ))}
              {fallbackPartner && (
                <option value={fallbackPartner.bpId}>
                  {fallbackPartner.bpName} (
                  {fallbackPartner.bpType.toUpperCase() === 'LEAD' ? 'Prospecto' : 'Cliente'})
                </option>
              )}
            </select>
          </div>

          <div>
            <label htmlFor="crm-no-name" className={CRM_LABEL}>
              Título del negocio *
            </label>
            <input
              id="crm-no-name"
              type="text"
              required
              placeholder="Ej. Renovación anual de flota o servicio"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={CRM_INPUT}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="crm-no-amt" className={CRM_LABEL}>
                Monto estimado
              </label>
              <input
                id="crm-no-amt"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="12000000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${CRM_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="crm-no-cur" className={CRM_LABEL}>
                Moneda
              </label>
              <select
                id="crm-no-cur"
                value={currency}
                onChange={(e) => setCurrency(e.target.value === 'USD' ? 'USD' : 'PYG')}
                className={CRM_INPUT}
              >
                <option value="PYG">Gs.</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crm-no-stage" className={CRM_LABEL}>
                Etapa inicial
              </label>
              <select
                id="crm-no-stage"
                value={stageDefId}
                onChange={(e) => setStageDefId(e.target.value)}
                className={CRM_INPUT}
              >
                {salesStages.map((s) => (
                  <option key={s.stageDefId} value={s.stageDefId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="crm-no-close" className={CRM_LABEL}>
                Cierre estimado
              </label>
              <input
                id="crm-no-close"
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                className={`${CRM_INPUT} tabular-nums`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crm-no-src" className={CRM_LABEL}>
                Canal de origen
              </label>
              <select
                id="crm-no-src"
                value={infoSourceId}
                onChange={(e) => setInfoSourceId(e.target.value)}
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
            <div>
              <label htmlFor="crm-no-salesperson" className={CRM_LABEL}>
                Vendedor asignado
              </label>
              <select
                id="crm-no-salesperson"
                value={salespersonId}
                onChange={(e) => setSalespersonId(e.target.value)}
                className={CRM_INPUT}
              >
                <option value="">Asignarme a mí</option>
                {teamMembers.map((tm) => (
                  <option key={tm.userId} value={tm.userId}>
                    {tm.fullName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="crm-no-notes" className={CRM_LABEL}>
              Notas
            </label>
            <textarea
              id="crm-no-notes"
              rows={2}
              placeholder="Alcance, plazos o condiciones..."
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className={`${CRM_INPUT} min-h-[68px] resize-y`}
            />
          </div>

          <div className="grid grid-cols-2 sm:flex items-center sm:justify-end gap-2 pt-3 border-t border-[var(--studio-border)]">
            <button
              type="button"
              onClick={closeNewOpportunityModal}
              className={CRM_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={CRM_BTN_PRIMARY}>
              {saving ? 'Creando...' : 'Crear oportunidad'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
