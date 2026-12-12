'use client';

import React, { useMemo, useState } from 'react';
import { FileCheck2, Receipt, ShieldCheck } from 'lucide-react';
import {
  validateParaguayBillingInput,
  type SittoDocumentType,
  type SittoIdOverviewDto,
  type SittoKycLevel,
  type SittoTaxpayerType,
} from '@/iam/sitto-id-domain';
import { sittoIdFetch } from '@/lib/sitto-id-client';
import {
  FIELD_INPUT_CLS,
  FIELD_LABEL_CLS,
  formatIsoDateTime,
  SittoIdFeedbackBanner,
  SittoIdKycBadge,
} from './SittoIdUiHelpers';

const TAXPAYER_OPTIONS: { id: SittoTaxpayerType; label: string }[] = [
  { id: 'NO_CONTRIBUYENTE', label: 'No contribuyente (Consumidor final)' },
  { id: 'PERSONA_FISICA', label: 'Persona Física (Contribuyente PY)' },
  { id: 'PERSONA_JURIDICA', label: 'Persona Jurídica (Empresa S.A. / S.R.L. / EAS)' },
];

export function SittoIdBillingKycPanel({
  overview,
  onReload,
}: {
  overview: SittoIdOverviewDto;
  onReload: () => Promise<void>;
}) {
  const b = overview.billing;
  const k = overview.kyc;

  // Facturación Paraguay
  const [taxpayerType, setTaxpayerType] = useState<SittoTaxpayerType>(b.taxpayerType);
  const [legalName, setLegalName] = useState(b.legalName);
  const [ruc, setRuc] = useState(b.ruc ?? '');
  const [fiscalAddress, setFiscalAddress] = useState(b.fiscalAddress);
  const [city, setCity] = useState(b.city || 'Asunción');
  const [department, setDepartment] = useState(b.department || 'Capital');
  const [billingEmail, setBillingEmail] = useState(b.billingEmail ?? overview.account.email);
  const [billingPhone, setBillingPhone] = useState(b.billingPhone ?? '');
  const [invoiceNotes, setInvoiceNotes] = useState(b.invoiceNotes);
  const [savingBill, setSavingBill] = useState(false);

  // Verificación KYC
  const [docType, setDocType] = useState<SittoDocumentType>(k.documentType ?? 'CI_PY');
  const [docNumber, setDocNumber] = useState('');
  const [kycLegalName, setKycLegalName] = useState(
    k.fullLegalName || overview.account.fullName
  );
  const [birthDate, setBirthDate] = useState(k.birthOrIncorporationDate ?? '');
  const [requestedLevel, setRequestedLevel] = useState<SittoKycLevel>(
    k.requestedLevel === 'VERIFIED_BUSINESS'
      ? 'VERIFIED_BUSINESS'
      : 'VERIFIED_IDENTITY'
  );
  const [savingKyc, setSavingKyc] = useState(false);

  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  const liveBillingValidation = useMemo(
    () =>
      validateParaguayBillingInput({
        taxpayerType,
        legalName,
        ruc,
        fiscalAddress,
        city,
        department,
        billingEmail,
        billingPhone,
        invoiceNotes,
      }),
    [
      taxpayerType,
      legalName,
      ruc,
      fiscalAddress,
      city,
      department,
      billingEmail,
      billingPhone,
      invoiceNotes,
    ]
  );

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!liveBillingValidation.ok) {
      setFeedback({
        tipo: 'err',
        texto: liveBillingValidation.error ?? 'Verificá los datos fiscales.',
      });
      return;
    }

    setSavingBill(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/billing', {
        method: 'PUT',
        body: JSON.stringify({
          taxpayerType,
          legalName,
          ruc: ruc.trim() || null,
          fiscalAddress,
          city,
          department,
          countryCode: 'PY',
          billingEmail: billingEmail.trim() || null,
          billingPhone: billingPhone.trim() || null,
          invoiceNotes,
        }),
      });
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Datos de facturación personal/empresarial validados y guardados en Sitto ID.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo guardar facturación.',
      });
    } finally {
      setSavingBill(false);
    }
  };

  const handleSubmitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingKyc(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/kyc', {
        method: 'POST',
        body: JSON.stringify({
          documentType: docType,
          documentNumber: docNumber,
          issuingCountry: 'PY',
          fullLegalName: kycLegalName,
          birthOrIncorporationDate: birthDate || null,
          requestedLevel,
        }),
      });
      setDocNumber('');
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto:
          'Verificación KYC enviada con cifrado AES-256-GCM. Un Administrador de Plataforma Sitto revisará tu solicitud.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo enviar la verificación KYC.',
      });
    } finally {
      setSavingKyc(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
          Facturación Paraguay y Verificación KYC
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Configurá tus datos fiscales (validación RUC Módulo 11) y el estado de verificación documental de identidad.
        </p>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Facturación Personal / Empresarial */}
        <form
          onSubmit={handleSaveBilling}
          className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Datos de Facturación</span>
            </h2>
            {b.updatedAt && (
              <span className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                Act.: {formatIsoDateTime(b.updatedAt)}
              </span>
            )}
          </div>

          <div>
            <label htmlFor="id-bill-type" className={FIELD_LABEL_CLS}>
              Condición tributaria
            </label>
            <select
              id="id-bill-type"
              value={taxpayerType}
              onChange={(e) => setTaxpayerType(e.target.value as SittoTaxpayerType)}
              className={FIELD_INPUT_CLS}
            >
              {TAXPAYER_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-bill-legal" className={FIELD_LABEL_CLS}>
                Nombre o Razón Social
              </label>
              <input
                id="id-bill-legal"
                type="text"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Ej. Grupo Industrial Sur S.A."
                className={FIELD_INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="id-bill-ruc" className={FIELD_LABEL_CLS}>
                RUC Paraguay (BASE-DV)
              </label>
              <input
                id="id-bill-ruc"
                type="text"
                disabled={taxpayerType === 'NO_CONTRIBUYENTE'}
                value={ruc}
                onChange={(e) => setRuc(e.target.value)}
                placeholder="80091234-9"
                className={`${FIELD_INPUT_CLS} font-mono disabled:opacity-50`}
              />
            </div>
          </div>

          {ruc.trim().length > 0 && (
            <div
              className={`px-3 py-2 rounded-[9px] border text-[11.5px] font-medium ${
                liveBillingValidation.ok
                  ? 'border-[#6E8B14]/40 bg-[#B4D927]/12 text-[#3B4F08] dark:text-[#CBE766]'
                  : 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
              }`}
            >
              {liveBillingValidation.ok
                ? `RUC verificado Módulo 11 (${liveBillingValidation.ruc}, DV ${liveBillingValidation.rucDv}).`
                : liveBillingValidation.error}
            </div>
          )}

          <div>
            <label htmlFor="id-bill-addr" className={FIELD_LABEL_CLS}>
              Dirección fiscal
            </label>
            <input
              id="id-bill-addr"
              type="text"
              value={fiscalAddress}
              onChange={(e) => setFiscalAddress(e.target.value)}
              placeholder="Avda. España 1234 c/ Brasil"
              className={FIELD_INPUT_CLS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-bill-city" className={FIELD_LABEL_CLS}>
                Ciudad
              </label>
              <input
                id="id-bill-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={FIELD_INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="id-bill-dept" className={FIELD_LABEL_CLS}>
                Departamento
              </label>
              <input
                id="id-bill-dept"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className={FIELD_INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="id-bill-email" className={FIELD_LABEL_CLS}>
                Correo para comprobantes
              </label>
              <input
                id="id-bill-email"
                type="email"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                className={FIELD_INPUT_CLS}
              />
            </div>
            <div>
              <label htmlFor="id-bill-phone" className={FIELD_LABEL_CLS}>
                Teléfono de facturación
              </label>
              <input
                id="id-bill-phone"
                type="tel"
                value={billingPhone}
                onChange={(e) => setBillingPhone(e.target.value)}
                placeholder="+595 21 000 000"
                className={FIELD_INPUT_CLS}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingBill}
            className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
          >
            {savingBill ? 'Guardando...' : 'Guardar datos de facturación'}
          </button>
        </form>

        {/* Verificación KYC */}
        <form
          onSubmit={handleSubmitKyc}
          className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Verificación de Identidad (KYC)</span>
            </h2>
            <SittoIdKycBadge status={k.status} />
          </div>

          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5 space-y-1.5 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--studio-muted)]">Nivel alcanzado</span>
              <span className="font-mono font-semibold text-[var(--studio-ink)]">
                {overview.account.kycLevel}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--studio-muted)]">Documento registrado</span>
              <span className="font-mono text-[var(--studio-ink)]">
                {k.documentType ? `${k.documentType} (${k.maskedDocument})` : 'Ninguno enviado'}
              </span>
            </div>
            {k.submittedAt && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--studio-muted)]">Último envío</span>
                <span className="text-[var(--studio-body)] tabular-nums">
                  {formatIsoDateTime(k.submittedAt)}
                </span>
              </div>
            )}
            {k.rejectionReason && (
              <p className="text-[#B42318] dark:text-rose-300 font-medium pt-1">
                Observación de revisión: {k.rejectionReason}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-kyc-doctype" className={FIELD_LABEL_CLS}>
                Tipo documental
              </label>
              <select
                id="id-kyc-doctype"
                value={docType}
                onChange={(e) => setDocType(e.target.value as SittoDocumentType)}
                className={FIELD_INPUT_CLS}
              >
                <option value="CI_PY">Cédula de Identidad Civil (PY)</option>
                <option value="PASAPORTE">Pasaporte</option>
                <option value="RUC_EMPRESA">Constancia RUC Empresarial</option>
              </select>
            </div>

            <div>
              <label htmlFor="id-kyc-level" className={FIELD_LABEL_CLS}>
                Nivel solicitado
              </label>
              <select
                id="id-kyc-level"
                value={requestedLevel}
                onChange={(e) => setRequestedLevel(e.target.value as SittoKycLevel)}
                className={FIELD_INPUT_CLS}
              >
                <option value="VERIFIED_IDENTITY">Identidad Personal Verificada</option>
                <option value="VERIFIED_BUSINESS">Representación Empresarial Verificada</option>
              </select>
            </div>

            <div>
              <label htmlFor="id-kyc-docnum" className={FIELD_LABEL_CLS}>
                Número de documento (cifrado AES-256-GCM)
              </label>
              <input
                id="id-kyc-docnum"
                type="text"
                required
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="Ej. 4582190"
                className={`${FIELD_INPUT_CLS} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="id-kyc-date" className={FIELD_LABEL_CLS}>
                Fecha nacimiento o constitución
              </label>
              <input
                id="id-kyc-date"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className={`${FIELD_INPUT_CLS} tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="id-kyc-name" className={FIELD_LABEL_CLS}>
              Nombre completo o Razón Social según documento
            </label>
            <input
              id="id-kyc-name"
              type="text"
              required
              value={kycLegalName}
              onChange={(e) => setKycLegalName(e.target.value)}
              className={FIELD_INPUT_CLS}
            />
          </div>

          <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 text-[11.5px] text-[var(--studio-muted)] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#6E8B14] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              El número documental completo se cifra con AES-256-GCM antes de guardarse en PostgreSQL; solo se exponen los últimos 4 caracteres en pantalla.
            </span>
          </div>

          <button
            type="submit"
            disabled={savingKyc}
            className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
          >
            {savingKyc ? 'Enviando KYC...' : 'Enviar verificación KYC'}
          </button>
        </form>
      </div>
    </div>
  );
}
