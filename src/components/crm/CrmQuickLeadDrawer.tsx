'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  PY_QUICK_CITIES,
  validateQuickLeadInput,
  type CrmDuplicateMatchDto,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

const OTHER_CITY_VALUE = '__OTHER__';

export function CrmQuickLeadDrawer() {
  const { overview, quickLeadOpen, setQuickLeadOpen, createQuickLead, setSelectedOppId } =
    useCrmContext();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [cityPreset, setCityPreset] = useState('Asunción');
  const [customCity, setCustomCity] = useState('');
  const [infoSourceId, setInfoSourceId] = useState('');
  const [salespersonId, setSalespersonId] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'PYG' | 'USD'>('PYG');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<CrmDuplicateMatchDto[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setErr(null);
    setDuplicates([]);
    if (!quickLeadOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setQuickLeadOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [quickLeadOpen, setQuickLeadOpen]);

  if (!quickLeadOpen) return null;

  const resolvedCity =
    cityPreset === OTHER_CITY_VALUE ? customCity.trim() || null : cityPreset;

  const submitPayload = async (allowDuplicate: boolean) => {
    const payload = {
      contactOrCompanyName: name,
      phone: phone.trim() || null,
      email: email.trim() || null,
      city: resolvedCity,
      infoSourceId: infoSourceId ? Number(infoSourceId) : null,
      salespersonId: salespersonId ? Number(salespersonId) : null,
      estimatedAmount: amount,
      currencyCode: currency,
      notes,
      createOpportunity: true,
      allowDuplicate,
    };
    const check = validateQuickLeadInput(payload);
    if (!check.ok) {
      setErr(check.error ?? 'Revisá los campos obligatorios.');
      return;
    }

    setErr(null);
    setDuplicates([]);
    setSaving(true);
    const result = await createQuickLead(payload);
    setSaving(false);

    if (result.ok) {
      setName('');
      setPhone('');
      setEmail('');
      setCityPreset('Asunción');
      setCustomCity('');
      setInfoSourceId('');
      setSalespersonId('');
      setAmount('');
      setCurrency('PYG');
      setNotes('');
      setDuplicates([]);
      setQuickLeadOpen(false);
      return;
    }

    if (result.duplicates && result.duplicates.length > 0) {
      setDuplicates(result.duplicates);
      return;
    }

    if (result.error) {
      setErr(result.error);
    }
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    await submitPayload(false);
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

          {duplicates.length > 0 && (
            <div
              role="alert"
              className="rounded-[12px] p-3.5 border border-[#FEC84B]/80 dark:border-amber-500/40 bg-[#FFFAEB] dark:bg-amber-950/40 space-y-2.5"
            >
              <div className="flex items-start gap-2 text-[12.5px] font-semibold text-[#B54708] dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Ya existe un contacto con datos similares:</span>
              </div>
              <ul className="space-y-1 text-[12px] text-[var(--studio-ink)]">
                {duplicates.map((d) => {
                  const existingOpp = overview?.opportunities.find(
                    (o) => o.bpId === d.bpId && o.status === 'OPEN'
                  );
                  return (
                    <li key={`${d.bpId}-${d.matchField}`} className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">{d.bpName}</span>
                      <div className="inline-flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                          {d.matchedValue}
                        </span>
                        {existingOpp && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuickLeadOpen(false);
                              setSelectedOppId(existingOpp.oppId);
                            }}
                            className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                          >
                            Abrir ficha
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void submitPayload(true)}
                  className={CRM_BTN_PRIMARY}
                >
                  Crear igualmente
                </button>
                <button
                  type="button"
                  onClick={() => setDuplicates([])}
                  className={CRM_BTN_SECONDARY}
                >
                  Revisar datos
                </button>
              </div>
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
              <label htmlFor="crm-ql-phone" className={CRM_LABEL}>
                Teléfono / WhatsApp
              </label>
              <input
                id="crm-ql-phone"
                type="tel"
                placeholder="0981 555 010"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={CRM_INPUT}
              />
            </div>
            <div>
              <label htmlFor="crm-ql-email" className={CRM_LABEL}>
                Correo electrónico
              </label>
              <input
                id="crm-ql-email"
                type="email"
                placeholder="compras@comercio.com.py"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={CRM_INPUT}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crm-ql-city" className={CRM_LABEL}>
                Ciudad (PY)
              </label>
              <select
                id="crm-ql-city"
                value={cityPreset}
                onChange={(e) => setCityPreset(e.target.value)}
                className={CRM_INPUT}
              >
                {PY_QUICK_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value={OTHER_CITY_VALUE}>Otra ciudad...</option>
              </select>
            </div>
            <div>
              <label htmlFor="crm-ql-source" className={CRM_LABEL}>
                Canal de origen
              </label>
              <select
                id="crm-ql-source"
                value={infoSourceId}
                onChange={(e) => setInfoSourceId(e.target.value)}
                className={CRM_INPUT}
              >
                <option value="">Sin especificar</option>
                {(overview?.catalogs.infoSources ?? []).map((src) => (
                  <option key={src.sourceId} value={src.sourceId}>
                    {src.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {cityPreset === OTHER_CITY_VALUE && (
            <div>
              <label htmlFor="crm-ql-custom-city" className={CRM_LABEL}>
                Escribí la ciudad o localidad
              </label>
              <input
                id="crm-ql-custom-city"
                type="text"
                placeholder="Ej. Minga Guazú"
                value={customCity}
                onChange={(e) => setCustomCity(e.target.value)}
                className={CRM_INPUT}
              />
            </div>
          )}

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

          {(overview?.teamMembers ?? []).length > 0 && (
            <div>
              <label htmlFor="crm-ql-salesperson" className={CRM_LABEL}>
                Vendedor asignado
              </label>
              <select
                id="crm-ql-salesperson"
                value={salespersonId}
                onChange={(e) => setSalespersonId(e.target.value)}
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
            Ingresá al menos teléfono o correo. No necesitás RUC para registrar un prospecto.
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
