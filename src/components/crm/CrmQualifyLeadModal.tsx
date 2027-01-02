'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  validateLeadQualificationInput,
  type CrmLeadFiscalMode,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

export function CrmQualifyLeadModal() {
  const { overview, qualifyLeadBp, setQualifyLeadBp, qualifyLead } = useCrmContext();
  const [fiscalMode, setFiscalMode] = useState<CrmLeadFiscalMode>('INNOMINADO');
  const [taxId, setTaxId] = useState('');
  const [promoteToCustomer, setPromoteToCustomer] = useState(false);
  const [stageDefId, setStageDefId] = useState<number>(0);
  const [closingDate, setClosingDate] = useState(
    new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10)
  );
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'PYG' | 'USD'>('PYG');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const salesStages = (overview?.catalogs.stages ?? [])
    .filter((s) => s.isSalesStage && !s.isCancelled)
    .sort((a, b) => a.stageNum - b.stageNum);

  useEffect(() => {
    if (!qualifyLeadBp) return;
    const initialMode: CrmLeadFiscalMode = qualifyLeadBp.taxId ? 'RUC' : 'INNOMINADO';
    setFiscalMode(initialMode);
    setTaxId(qualifyLeadBp.taxId ?? '');
    setPromoteToCustomer(initialMode !== 'INNOMINADO');
    const defaultStage = salesStages[1]?.stageDefId ?? salesStages[0]?.stageDefId ?? 0;
    setStageDefId(defaultStage);
    const linkedOpp = overview?.opportunities.find(
      (o) => o.bpId === qualifyLeadBp.bpId && o.status === 'OPEN'
    );
    setAmount(linkedOpp?.potentialAmtDoc ?? '');
    setCurrency(linkedOpp?.currencyCode === 'USD' ? 'USD' : 'PYG');
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qualifyLeadBp?.bpId]);

  useEffect(() => {
    if (!qualifyLeadBp) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setQualifyLeadBp(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [qualifyLeadBp, setQualifyLeadBp]);

  if (!qualifyLeadBp) return null;

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const linkedOpp = overview?.opportunities.find(
      (o) => o.bpId === qualifyLeadBp.bpId && o.status === 'OPEN'
    );
    const payload = {
      opportunityId: linkedOpp?.oppId ?? null,
      fiscalDocType: fiscalMode,
      taxId: fiscalMode === 'INNOMINADO' ? null : taxId,
      promoteToCustomer,
      stageDefId: stageDefId || null,
      predictedClosingDate: closingDate,
      estimatedAmount: amount,
      currencyCode: currency,
    };
    const check = validateLeadQualificationInput(payload);
    if (!check.ok) {
      setErr(check.error ?? 'Revisá los datos de calificación.');
      return;
    }

    setErr(null);
    setSaving(true);
    const ok = await qualifyLead(qualifyLeadBp.bpId, payload);
    setSaving(false);
    if (ok) {
      setQualifyLeadBp(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-qualify-title"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) setQualifyLeadBp(null);
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto mt-2.5 shrink-0"
        />
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--studio-border)]">
          <div className="min-w-0">
            <h2 id="crm-qualify-title" className="text-[17px] font-bold text-[var(--studio-ink)]">
              Calificar prospecto
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)] truncate">
              {qualifyLeadBp.bpName}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setQualifyLeadBp(null)}
            aria-label="Cerrar calificación"
            className="min-w-[40px] min-h-[40px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer shrink-0"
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

          <div className="space-y-2">
            <span className={CRM_LABEL}>Documento fiscal (opcional ahora)</span>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'INNOMINADO', label: 'Sin doc.' },
                { id: 'CI', label: 'Cédula (CI)' },
                { id: 'RUC', label: 'RUC (Mod 11)' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setFiscalMode(opt.id);
                    setPromoteToCustomer(opt.id === 'RUC' || opt.id === 'CI');
                  }}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-[9px] text-[12px] font-semibold border transition-colors cursor-pointer ${
                    fiscalMode === opt.id
                      ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                      : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)] hover:border-[#6E8B14]/60'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {fiscalMode !== 'INNOMINADO' && (
              <input
                type="text"
                placeholder={fiscalMode === 'RUC' ? '80012345-6' : '4567890'}
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                className={`${CRM_INPUT} font-mono`}
                aria-label={fiscalMode === 'RUC' ? 'Número de RUC' : 'Número de Cédula'}
              />
            )}
            <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={promoteToCustomer}
                onChange={(e) => setPromoteToCustomer(e.target.checked)}
              />
              <span>Promover a Cliente (habilita presupuestos y facturación)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crm-qf-stage" className={CRM_LABEL}>
                Etapa en Pipeline
              </label>
              <select
                id="crm-qf-stage"
                value={stageDefId}
                onChange={(e) => setStageDefId(Number(e.target.value))}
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
              <label htmlFor="crm-qf-date" className={CRM_LABEL}>
                Cierre estimado
              </label>
              <input
                id="crm-qf-date"
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                className={`${CRM_INPUT} tabular-nums`}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="crm-qf-amount" className={CRM_LABEL}>
                Monto estimado
              </label>
              <input
                id="crm-qf-amount"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="6500000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${CRM_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="crm-qf-cur" className={CRM_LABEL}>
                Moneda
              </label>
              <select
                id="crm-qf-cur"
                value={currency}
                onChange={(e) => setCurrency(e.target.value === 'USD' ? 'USD' : 'PYG')}
                className={CRM_INPUT}
              >
                <option value="PYG">Gs.</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center sm:justify-end gap-2 pt-3 border-t border-[var(--studio-border)]">
            <button
              type="button"
              onClick={() => setQualifyLeadBp(null)}
              className={CRM_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={CRM_BTN_PRIMARY}>
              {saving ? 'Calificando...' : 'Calificar y abrir Pipeline'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
