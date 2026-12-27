'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  PY_QUICK_CITIES,
  validateQuickLeadInput,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

export function CrmQuickLeadDrawer() {
  const { quickLeadOpen, setQuickLeadOpen, createQuickLead } = useCrmContext();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [city, setCity] = useState('Asunción');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'PYG' | 'USD'>('PYG');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!quickLeadOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setQuickLeadOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [quickLeadOpen, setQuickLeadOpen]);

  if (!quickLeadOpen) return null;

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const looksLikeEmail = contact.includes('@');
    const payload = {
      contactOrCompanyName: name,
      phone: looksLikeEmail ? null : contact,
      email: looksLikeEmail ? contact : null,
      city,
      estimatedAmount: amount,
      currencyCode: currency,
      notes,
      createOpportunity: true,
    };
    const check = validateQuickLeadInput(payload);
    if (!check.ok) {
      setErr(check.error ?? 'Revisá los campos obligatorios.');
      return;
    }

    setErr(null);
    setSaving(true);
    const ok = await createQuickLead(payload);
    setSaving(false);
    if (ok) {
      setName('');
      setContact('');
      setCity('Asunción');
      setAmount('');
      setCurrency('PYG');
      setNotes('');
      setQuickLeadOpen(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:justify-end bg-black/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-quick-lead-title"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) setQuickLeadOpen(false);
      }}
    >
      <div className="w-full sm:max-w-md h-auto max-h-[92dvh] sm:h-full bg-[var(--studio-surface)] border-t sm:border-t-0 sm:border-l border-[var(--studio-border)] rounded-t-[18px] sm:rounded-none flex flex-col overflow-hidden">
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto mt-2.5 shrink-0"
        />
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--studio-border)]">
          <h2 id="crm-quick-lead-title" className="text-[17px] font-bold text-[var(--studio-ink)]">
            Nuevo prospecto
          </h2>
          <button
            type="button"
            onClick={() => setQuickLeadOpen(false)}
            aria-label="Cerrar nuevo prospecto"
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
            <label htmlFor="crm-ql-name" className={CRM_LABEL}>
              Nombre o comercio *
            </label>
            <input
              id="crm-ql-name"
              type="text"
              required
              autoFocus
              placeholder="Ej. Distribuidora Central"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={CRM_INPUT}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crm-ql-contact" className={CRM_LABEL}>
                Teléfono o correo *
              </label>
              <input
                id="crm-ql-contact"
                type="text"
                required
                placeholder="0981 555 010"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className={CRM_INPUT}
              />
            </div>
            <div>
              <label htmlFor="crm-ql-city" className={CRM_LABEL}>
                Ciudad (PY)
              </label>
              <select
                id="crm-ql-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={CRM_INPUT}
              >
                {PY_QUICK_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="crm-ql-amount" className={CRM_LABEL}>
                Monto estimado (opcional)
              </label>
              <input
                id="crm-ql-amount"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="4500000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${CRM_INPUT} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="crm-ql-currency" className={CRM_LABEL}>
                Moneda
              </label>
              <select
                id="crm-ql-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value === 'USD' ? 'USD' : 'PYG')}
                className={CRM_INPUT}
              >
                <option value="PYG">Gs.</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="crm-ql-notes" className={CRM_LABEL}>
              Nota breve
            </label>
            <textarea
              id="crm-ql-notes"
              rows={3}
              placeholder="Consulta recibida por Instagram, recomendación o detalle clave..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`${CRM_INPUT} min-h-[84px] resize-y`}
            />
          </div>

          <p className="text-[12px] text-[var(--studio-muted)] leading-relaxed">
            No necesitás RUC para registrar un prospecto. Podrás completarlo recién al calificar o facturar.
          </p>

          <div className="grid grid-cols-2 sm:flex items-center sm:justify-end gap-2 pt-3 border-t border-[var(--studio-border)]">
            <button
              type="button"
              onClick={() => setQuickLeadOpen(false)}
              className={CRM_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={CRM_BTN_PRIMARY}>
              {saving ? 'Guardando...' : 'Guardar prospecto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
