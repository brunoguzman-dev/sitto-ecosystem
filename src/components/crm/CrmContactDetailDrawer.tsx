'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  buildWhatsAppCommercialUrl,
  type CrmBusinessPartnerSummaryDto,
  type CrmContactPersonDto,
  type CrmLeadFiscalMode,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

type ContactDetailTab = 'datos' | 'personas';

export function CrmContactDetailDrawer({
  bp,
  onClose,
}: {
  bp: CrmBusinessPartnerSummaryDto | null;
  onClose: () => void;
}) {
  const { updateContact, openNewOpportunityModal, isLocalFallback } = useCrmContext();
  const [tab, setTab] = useState<ContactDetailTab>('datos');

  const [bpName, setBpName] = useState('');
  const [bpType, setBpType] = useState<'LEAD' | 'CUSTOMER'>('LEAD');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [fiscalDocType, setFiscalDocType] = useState<CrmLeadFiscalMode>('INNOMINADO');
  const [taxId, setTaxId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [savingBp, setSavingBp] = useState(false);

  const [persons, setPersons] = useState<CrmContactPersonDto[]>([]);
  const [loadingPersons, setLoadingPersons] = useState(false);
  const [personName, setPersonName] = useState('');
  const [personRole, setPersonRole] = useState('');
  const [personPhone, setPersonPhone] = useState('');
  const [personEmail, setPersonEmail] = useState('');
  const [personDefault, setPersonDefault] = useState(false);
  const [savingPerson, setSavingPerson] = useState(false);

  const loadPersons = useCallback(
    async (targetBpId: number) => {
      if (isLocalFallback) {
        setPersons([]);
        return;
      }
      try {
        setLoadingPersons(true);
        const res = await sittoErpFetch<{ persons: CrmContactPersonDto[] }>(
          `/api/v1/crm/contacts/${targetBpId}/persons`
        );
        setPersons(res.persons ?? []);
      } catch {
        setPersons([]);
      } finally {
        setLoadingPersons(false);
      }
    },
    [isLocalFallback]
  );

  const [vendorErr, setVendorErr] = useState<string | null>(null);

  useEffect(() => {
    if (!bp) return;
    setTab('datos');
    setVendorErr(null);
    setBpName(bp.bpName);
    setBpType(
      bp.bpType.toUpperCase() === 'CUSTOMER'
        ? 'CUSTOMER'
        : bp.bpType.toUpperCase() === 'VENDOR'
          ? 'CUSTOMER'
          : 'LEAD'
    );
    setPhone(bp.phone ?? '');
    setEmail(bp.email ?? '');
    setCity(bp.pyCityName ?? '');
    const initialDoc: CrmLeadFiscalMode = !bp.taxId
      ? 'INNOMINADO'
      : bp.taxId.includes('-')
        ? 'RUC'
        : 'CI';
    setFiscalDocType(initialDoc);
    setTaxId(bp.taxId ?? '');
    setRemarks(bp.remarks ?? '');
    void loadPersons(bp.bpId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bp?.bpId, loadPersons]);

  useEffect(() => {
    if (!bp) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [bp, onClose]);

  if (!bp) return null;

  const isVendorPartner = bp.bpType.toUpperCase() === 'VENDOR';
  const waUrl = buildWhatsAppCommercialUrl(phone || bp.phone);

  const handleSaveContact = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (isVendorPartner) {
      setVendorErr('Los Proveedores ERP solo pueden editarse desde Finanzas / Socios de Negocio.');
      return;
    }
    setSavingBp(true);
    const ok = await updateContact(bp.bpId, {
      bpName: bpName.trim(),
      bpType,
      phone: phone.trim() || null,
      email: email.trim() || null,
      city: city.trim() || null,
      taxDocType: fiscalDocType,
      taxId: fiscalDocType === 'INNOMINADO' ? '' : taxId.trim() || null,
      remarks: remarks.trim() || null,
    });
    setSavingBp(false);
    if (ok) {
      onClose();
    }
  };

  const handleAddPerson = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (personName.trim().length < 2) return;
    if (isLocalFallback) {
      emitSittoToast({
        titulo: 'Disponible con base de datos conectada',
        nivel: 'info',
      });
      return;
    }
    try {
      setSavingPerson(true);
      await sittoErpFetch(`/api/v1/crm/contacts/${bp.bpId}/persons`, {
        method: 'POST',
        body: JSON.stringify({
          fullName: personName.trim(),
          position: personRole.trim() || null,
          phone: personPhone.trim() || null,
          email: personEmail.trim() || null,
          isDefault: personDefault,
        }),
      });
      setPersonName('');
      setPersonRole('');
      setPersonPhone('');
      setPersonEmail('');
      setPersonDefault(false);
      await loadPersons(bp.bpId);
      emitSittoToast({ titulo: 'Persona de contacto agregada', nivel: 'success' });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo agregar el contacto',
        mensaje: err instanceof Error ? err.message : 'Revisá los datos.',
        nivel: 'error',
      });
    } finally {
      setSavingPerson(false);
    }
  };

  const handleDeletePerson = async (contactId: number) => {
    if (isLocalFallback) return;
    try {
      await sittoErpFetch(`/api/v1/crm/contacts/${bp.bpId}/persons/${contactId}`, {
        method: 'DELETE',
      });
      setPersons((prev) => prev.filter((p) => p.contactId !== contactId));
      emitSittoToast({ titulo: 'Persona de contacto removida', nivel: 'info' });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo remover',
        mensaje: err instanceof Error ? err.message : 'Intentá nuevamente.',
        nivel: 'error',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-contact-detail-title"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <aside className="w-full sm:max-w-lg h-full bg-[var(--studio-surface)] border-l-0 sm:border-l border-[var(--studio-border)] flex flex-col overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[var(--studio-border)] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2
                id="crm-contact-detail-title"
                className="text-[18px] font-bold text-[var(--studio-ink)] truncate"
              >
                {bp.bpName}
              </h2>
              <p className="text-[12.5px] font-mono text-[var(--studio-muted)]">
                {bp.bpCode} · {bp.taxId || 'Sin documento'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ficha del contacto"
              className="min-w-[40px] min-h-[40px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isVendorPartner}
              onClick={() => {
                onClose();
                openNewOpportunityModal(bp.bpId);
              }}
              className={`${CRM_BTN_PRIMARY} min-h-[36px] px-3 text-[12px]`}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nueva oportunidad</span>
            </button>
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`${CRM_BTN_SECONDARY} min-h-[36px] px-3 text-[12px]`}
              >
                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>WhatsApp</span>
              </a>
            )}
          </div>

          <div className="flex gap-1.5 pt-1" role="tablist" aria-label="Secciones del contacto">
            {(
              [
                { id: 'datos', label: 'Datos generales' },
                { id: 'personas', label: `Personas (${persons.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`min-h-[36px] px-3.5 rounded-[8px] text-[12.5px] font-semibold transition-colors cursor-pointer ${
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

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
          {tab === 'datos' && (
            <form onSubmit={handleSaveContact} className="space-y-3.5">
              <div>
                <label htmlFor="crm-cd-name" className={CRM_LABEL}>
                  Nombre o razón social *
                </label>
                <input
                  id="crm-cd-name"
                  type="text"
                  required
                  value={bpName}
                  onChange={(e) => setBpName(e.target.value)}
                  className={CRM_INPUT}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="crm-cd-type" className={CRM_LABEL}>
                    Clasificación
                  </label>
                  <select
                    id="crm-cd-type"
                    value={bpType}
                    onChange={(e) =>
                      setBpType(e.target.value === 'CUSTOMER' ? 'CUSTOMER' : 'LEAD')
                    }
                    className={CRM_INPUT}
                  >
                    <option value="LEAD">Prospecto</option>
                    <option value="CUSTOMER">Cliente</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="crm-cd-city" className={CRM_LABEL}>
                    Ciudad (PY)
                  </label>
                  <input
                    id="crm-cd-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Asunción"
                    className={CRM_INPUT}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="crm-cd-phone" className={CRM_LABEL}>
                    Teléfono / WhatsApp
                  </label>
                  <input
                    id="crm-cd-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={CRM_INPUT}
                  />
                </div>
                <div>
                  <label htmlFor="crm-cd-email" className={CRM_LABEL}>
                    Correo electrónico
                  </label>
                  <input
                    id="crm-cd-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={CRM_INPUT}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="crm-cd-doc-type" className={CRM_LABEL}>
                    Tipo de documento
                  </label>
                  <select
                    id="crm-cd-doc-type"
                    value={fiscalDocType}
                    onChange={(e) =>
                      setFiscalDocType(e.target.value as CrmLeadFiscalMode)
                    }
                    className={CRM_INPUT}
                  >
                    <option value="INNOMINADO">Sin documento</option>
                    <option value="CI">Cédula (CI)</option>
                    <option value="RUC">RUC (Módulo 11)</option>
                  </select>
                </div>
                {fiscalDocType !== 'INNOMINADO' && (
                  <div>
                    <label htmlFor="crm-cd-tax" className={CRM_LABEL}>
                      {fiscalDocType === 'RUC' ? 'Número de RUC' : 'Número de Cédula'}
                    </label>
                    <input
                      id="crm-cd-tax"
                      type="text"
                      value={taxId}
                      onChange={(e) => setTaxId(e.target.value)}
                      className={`${CRM_INPUT} font-mono`}
                    />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="crm-cd-notes" className={CRM_LABEL}>
                  Notas comerciales
                </label>
                <textarea
                  id="crm-cd-notes"
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className={`${CRM_INPUT} min-h-[80px] resize-y`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
                {vendorErr && (
                  <p className="text-[12px] text-red-700 dark:text-red-400 mr-auto self-center">
                    {vendorErr}
                  </p>
                )}
                <button type="button" onClick={onClose} className={CRM_BTN_SECONDARY}>
                  Cancelar
                </button>
                <button type="submit" disabled={savingBp} className={CRM_BTN_PRIMARY}>
                  {savingBp ? 'Guardando...' : 'Guardar contacto'}
                </button>
              </div>
            </form>
          )}

          {tab === 'personas' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddPerson}
                className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-4 space-y-3"
              >
                <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Agregar persona de contacto B2B
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="crm-cp-name" className={CRM_LABEL}>
                      Nombre completo *
                    </label>
                    <input
                      id="crm-cp-name"
                      type="text"
                      required
                      placeholder="Ej. María González"
                      value={personName}
                      onChange={(e) => setPersonName(e.target.value)}
                      className={CRM_INPUT}
                    />
                  </div>
                  <div>
                    <label htmlFor="crm-cp-role" className={CRM_LABEL}>
                      Cargo / Área
                    </label>
                    <input
                      id="crm-cp-role"
                      type="text"
                      placeholder="Ej. Encargada de Compras"
                      value={personRole}
                      onChange={(e) => setPersonRole(e.target.value)}
                      className={CRM_INPUT}
                    />
                  </div>
                  <div>
                    <label htmlFor="crm-cp-phone" className={CRM_LABEL}>
                      Teléfono / WhatsApp
                    </label>
                    <input
                      id="crm-cp-phone"
                      type="tel"
                      placeholder="0982 111 222"
                      value={personPhone}
                      onChange={(e) => setPersonPhone(e.target.value)}
                      className={CRM_INPUT}
                    />
                  </div>
                  <div>
                    <label htmlFor="crm-cp-email" className={CRM_LABEL}>
                      Correo
                    </label>
                    <input
                      id="crm-cp-email"
                      type="email"
                      placeholder="maria@empresa.com.py"
                      value={personEmail}
                      onChange={(e) => setPersonEmail(e.target.value)}
                      className={CRM_INPUT}
                    />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={personDefault}
                    onChange={(e) => setPersonDefault(e.target.checked)}
                  />
                  <span>Marcar como contacto principal</span>
                </label>
                <div>
                  <button type="submit" disabled={savingPerson} className={CRM_BTN_PRIMARY}>
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>{savingPerson ? 'Guardando...' : 'Agregar contacto'}</span>
                  </button>
                </div>
              </form>

              {loadingPersons ? (
                <p className="text-[13px] text-[var(--studio-muted)] py-4 text-center">
                  Cargando personas de contacto...
                </p>
              ) : persons.length === 0 ? (
                <p className="text-[13px] text-[var(--studio-muted)] py-4 text-center">
                  Todavía no registraste referentes internos para esta empresa.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {persons.map((p) => {
                    const pWa = buildWhatsAppCommercialUrl(p.mobilePhone || p.phone);
                    return (
                      <div
                        key={p.contactId}
                        className="rounded-[12px] border border-[var(--studio-border)] p-3.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13.5px] font-bold text-[var(--studio-ink)]">
                              {p.fullName}
                            </span>
                            {p.isDefault && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#C5DE7A] dark:border-[#6E8B14]/45 bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[11px] font-semibold text-[#243016] dark:text-[#CBE766]">
                                <UserCheck className="w-3 h-3" aria-hidden="true" />
                                <span>Principal</span>
                              </span>
                            )}
                          </div>
                          {p.position && (
                            <p className="inline-flex items-center gap-1.5 text-[12px] text-[var(--studio-muted)]">
                              <Briefcase className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{p.position}</span>
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-3 text-[12px]">
                            {(p.mobilePhone || p.phone) && (
                              <span className="inline-flex items-center gap-1.5 font-mono text-[var(--studio-ink)]">
                                <Phone className="w-3 h-3 text-[var(--studio-muted)]" aria-hidden="true" />
                                <span>{p.mobilePhone || p.phone}</span>
                              </span>
                            )}
                            {pWa && (
                              <a
                                href={pWa}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                              >
                                <MessageCircle className="w-3 h-3" aria-hidden="true" />
                                <span>WhatsApp</span>
                              </a>
                            )}
                            {p.email && (
                              <a
                                href={`mailto:${p.email}`}
                                className="inline-flex items-center gap-1 text-[var(--studio-body)] hover:underline truncate"
                              >
                                <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>{p.email}</span>
                              </a>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeletePerson(p.contactId)}
                          aria-label={`Quitar a ${p.fullName}`}
                          className="min-w-[36px] min-h-[36px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[#B42318] hover:bg-[#FEF3F2] dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
