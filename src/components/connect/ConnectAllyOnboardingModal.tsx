'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { resolveWhatsAppExternalUrl } from '@/components/connect/connect-ui-helpers';
import {
  buildAllyOnboardingMailtoUrl,
  buildAllyOnboardingWhatsAppUrl,
  SITTO_CONNECT_ONBOARDING_EMAIL,
  type ConnectListingKind,
} from '@/modules/connect/connect-domain';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export interface ConnectAllyOnboardingModalProps {
  open: boolean;
  onClose: () => void;
}

const MIN_NOTES_LENGTH = 20;

function isValidEmailFormat(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val.trim());
}

export function ConnectAllyOnboardingModal({
  open,
  onClose,
}: ConnectAllyOnboardingModalProps) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [businessName, setBusinessName] = useState('');
  const [kind, setKind] = useState<ConnectListingKind>('SERVICE');
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('Asunción');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [notes, setNotes] = useState('');

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [submittedChannel, setSubmittedChannel] = useState<'WHATSAPP' | 'EMAIL' | null>(
    null
  );
  const [copiedSummary, setCopiedSummary] = useState(false);

  const cleanHandle = (sesionAuthActiva?.username ?? '').trim().replace(/^@+/, '');
  const hasActiveSittoId = cleanHandle.length >= 2;
  const phoneDigits = contactPhone.replace(/\D+/g, '');

  const fieldValidity = useMemo(
    () => ({
      sittoId: hasActiveSittoId,
      businessName: businessName.trim().length >= 2,
      category: category.trim().length >= 2,
      city: city.trim().length >= 2,
      contactPhone: phoneDigits.length >= 8,
      contactEmail: isValidEmailFormat(contactEmail),
      notes: notes.trim().length >= MIN_NOTES_LENGTH,
    }),
    [hasActiveSittoId, businessName, category, city, phoneDigits, contactEmail, notes]
  );

  const completedCount = useMemo(
    () => Object.values(fieldValidity).filter(Boolean).length,
    [fieldValidity]
  );
  const totalRequired = 7;
  const progressPct = Math.round((completedCount / totalRequired) * 100);
  const isReady = completedCount === totalRequired;

  const showError = (key: keyof typeof fieldValidity): boolean =>
    Boolean(!fieldValidity[key] && (attemptedSubmit || touched[key]));

  const whatsappUrl = useMemo(() => {
    if (!isReady) return '#';
    const baseWa = buildAllyOnboardingWhatsAppUrl({
      sittoWhatsapp: process.env.NEXT_PUBLIC_SITTO_WHATSAPP_NUMBER,
      businessName,
      kind,
      category,
      city,
      sittoHandle: cleanHandle,
      contactPhone,
      contactEmail,
      notes,
    });
    return resolveWhatsAppExternalUrl(baseWa);
  }, [
    isReady,
    businessName,
    kind,
    category,
    city,
    cleanHandle,
    contactPhone,
    contactEmail,
    notes,
  ]);

  const mailtoUrl = useMemo(() => {
    if (!isReady) return '#';
    return buildAllyOnboardingMailtoUrl({
      businessName,
      kind,
      category,
      city,
      sittoHandle: cleanHandle,
      contactEmail,
      notes: `${notes.trim()}\nWhatsApp comercial: ${contactPhone.trim()}`,
    });
  }, [
    isReady,
    businessName,
    kind,
    category,
    city,
    cleanHandle,
    contactEmail,
    contactPhone,
    notes,
  ]);

  const plainSummaryText = useMemo(() => {
    const kindLabel =
      kind === 'SPACE' ? 'Espacio Privado' : 'Servicio Profesional';
    return [
      `Postulación Sitto Connect — ${businessName.trim()}`,
      `Modalidad: ${kindLabel} (${category.trim()})`,
      `Ciudad / Cobertura: ${city.trim()}`,
      `Centro ID: @${cleanHandle}`,
      `WhatsApp comercial: ${contactPhone.trim()}`,
      `Correo comercial: ${contactEmail.trim()}`,
      `Descripción y tarifas: ${notes.trim()}`,
    ].join('\n');
  }, [businessName, kind, category, city, cleanHandle, contactPhone, contactEmail, notes]);

  if (!open) return null;

  const handleAttemptSend = (
    e: React.MouseEvent<HTMLAnchorElement>,
    channel: 'WHATSAPP' | 'EMAIL'
  ) => {
    if (!isReady) {
      e.preventDefault();
      setAttemptedSubmit(true);
      emitSittoToast({
        nivel: 'error',
        titulo: 'Faltan datos obligatorios',
        mensaje: `Completá los ${totalRequired - completedCount} campo(s) pendiente(s) antes de enviar.`,
      });
      return;
    }

    setSubmittedChannel(channel);
    emitSittoToast({
      nivel: 'success',
      titulo: 'Solicitud preparada',
      mensaje:
        channel === 'WHATSAPP'
          ? 'Se abrió WhatsApp con tu postulación completa.'
          : 'Se abrió tu cliente de correo con la postulación lista.',
    });
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(plainSummaryText);
      setCopiedSummary(true);
      emitSittoToast({
        nivel: 'info',
        titulo: 'Resumen de postulación copiado',
      });
      window.setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleResetAndClose = () => {
    setSubmittedChannel(null);
    setAttemptedSubmit(false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={handleResetAndClose}
    >
      <div
        className="sitto-modal-in w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--studio-border)]">
          <div>
            <h2
              id="connect-onboarding-title"
              className="sitto-h2 text-[var(--studio-ink)]"
            >
              {submittedChannel
                ? 'Postulación lista para revisión'
                : 'Postularme como aliado en Sitto Connect'}
            </h2>
            <p className="text-xs text-[var(--studio-body)] mt-1">
              {submittedChannel
                ? 'Nuestro equipo auditará tu oferta y se contactará por tus canales registrados.'
                : 'Completá todos los campos requeridos para que el equipo de Sitto evalúe tu oferta.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Cerrar postulación de aliado"
            className="sitto-motion-btn w-8 h-8 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submittedChannel ? (
          <div className="sitto-panel-in space-y-4">
            <div className="rounded-xl border border-[#6E8B14]/40 bg-[#6E8B14]/10 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#495F08] dark:text-[#B4D927] shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-bold text-[var(--studio-ink)]">
                  Solicitud generada vía{' '}
                  {submittedChannel === 'WHATSAPP' ? 'WhatsApp' : 'Correo electrónico'}
                </p>
                <p className="text-[var(--studio-body)] leading-relaxed">
                  Si la ventana externa no se abrió o necesitás reenviar tu solicitud, podés volver a abrir el enlace o copiar el texto completo abajo.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--studio-ink)] truncate">
                  {businessName.trim()}
                </span>
                <span className="font-mono text-[11px] text-[#495F08] dark:text-[#B4D927]">
                  @{cleanHandle}
                </span>
              </div>
              <p className="text-[var(--studio-muted)]">
                {kind === 'SPACE' ? 'Espacio Privado' : 'Servicio Profesional'} ·{' '}
                {category.trim()} · {city.trim()}
              </p>
              <p className="text-[var(--studio-body)] whitespace-pre-line border-t border-[var(--studio-border)] pt-2">
                {notes.trim()}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={submittedChannel === 'WHATSAPP' ? whatsappUrl : mailtoUrl}
                target={submittedChannel === 'WHATSAPP' ? '_blank' : undefined}
                rel={submittedChannel === 'WHATSAPP' ? 'noopener noreferrer' : undefined}
                className="sitto-motion-btn min-h-[40px] px-3.5 py-2 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>
                  {submittedChannel === 'WHATSAPP'
                    ? 'Volver a abrir WhatsApp'
                    : 'Volver a abrir correo'}
                </span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="sitto-motion-btn min-h-[40px] px-3.5 py-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-xs font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedSummary ? (
                  <Check className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
                )}
                <span>{copiedSummary ? 'Copiado' : 'Copiar resumen'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]">
              <button
                type="button"
                onClick={() => setSubmittedChannel(null)}
                className="text-xs font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer"
              >
                Editar datos
              </button>
              <button
                type="button"
                onClick={handleResetAndClose}
                className="sitto-motion-btn min-h-[36px] px-3.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
              >
                Finalizar
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Barra de progreso de completitud */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[var(--studio-body)] tabular-nums">
                  Progreso de postulación: {completedCount} de {totalRequired} requeridos
                </span>
                <span className="font-semibold tabular-nums text-[#495F08] dark:text-[#B4D927]">
                  {progressPct}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#6E8B14] dark:bg-[#B4D927] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 flex items-start gap-2.5 text-xs text-[var(--studio-body)]">
              <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#B4D927] shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <p>
                  <strong>Requisito obligatorio:</strong> necesitás tener una sesión activa en{' '}
                  <strong>Centro ID</strong> para enviar tu postulación y confirmar atenciones desde Connect.
                </p>
                {!hasActiveSittoId && (
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      href="/acceso?next=%2Fconnect"
                      className="inline-flex items-center gap-1 font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Iniciar sesión</span>
                    </Link>
                    <Link
                      href="/acceso?tab=registro&next=%2Fconnect"
                      className="inline-flex items-center gap-1 font-semibold text-[var(--studio-ink)] hover:underline"
                    >
                      <span>Crear cuenta</span>
                    </Link>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setKind('SERVICE')}
                  className={`sitto-motion-btn min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    kind === 'SERVICE'
                      ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927]'
                      : 'border-[var(--studio-border)] text-[var(--studio-body)]'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>Servicio Profesional</span>
                </button>
                <button
                  type="button"
                  onClick={() => setKind('SPACE')}
                  className={`sitto-motion-btn min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    kind === 'SPACE'
                      ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927]'
                      : 'border-[var(--studio-border)] text-[var(--studio-body)]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Espacio Privado</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="onb-business"
                    className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    Nombre comercial / Estudio *
                  </label>
                  <input
                    id="onb-business"
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    onBlur={() => setTouched((p) => ({ ...p, businessName: true }))}
                    placeholder="Ej. Estudio Contable Guaraní"
                    className={`w-full h-9 px-3 rounded-lg border bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none ${
                      showError('businessName')
                        ? 'border-red-500 focus:border-red-500'
                        : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                    }`}
                  />
                  {showError('businessName') && (
                    <p className="mt-1 text-[10.5px] text-red-500">
                      Ingresá el nombre comercial (mín. 2 caracteres).
                    </p>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="onb-handle"
                    className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    Tu usuario en Centro ID *
                  </label>
                  <div className="relative">
                    <input
                      id="onb-handle"
                      type="text"
                      readOnly
                      aria-readonly="true"
                      value={hasActiveSittoId ? `@${cleanHandle}` : ''}
                      placeholder="Requiere iniciar sesión en Centro ID"
                      className={`w-full h-9 pl-3 pr-8 rounded-lg border bg-[var(--studio-elevated)] text-xs font-mono text-[var(--studio-ink)] placeholder:font-sans placeholder:text-[var(--studio-muted)] cursor-not-allowed select-all focus:outline-none ${
                        showError('sittoId')
                          ? 'border-red-500'
                          : 'border-[var(--studio-border)]'
                      }`}
                    />
                    <Lock
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="onb-category"
                    className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    Rubro o modalidad *
                  </label>
                  <input
                    id="onb-category"
                    type="text"
                    required
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    onBlur={() => setTouched((p) => ({ ...p, category: true }))}
                    placeholder={
                      kind === 'SPACE'
                        ? 'Ej. Coworking, Sala de reuniones'
                        : 'Ej. Contabilidad SET, Ingeniería'
                    }
                    className={`w-full h-9 px-3 rounded-lg border bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none ${
                      showError('category')
                        ? 'border-red-500 focus:border-red-500'
                        : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                    }`}
                  />
                  {showError('category') && (
                    <p className="mt-1 text-[10.5px] text-red-500">
                      Indicá el rubro o tipo de espacio.
                    </p>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="onb-city"
                    className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    Ciudad / Cobertura *
                  </label>
                  <input
                    id="onb-city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    onBlur={() => setTouched((p) => ({ ...p, city: true }))}
                    placeholder="Ej. Asunción, Remoto Nacional"
                    className={`w-full h-9 px-3 rounded-lg border bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none ${
                      showError('city')
                        ? 'border-red-500 focus:border-red-500'
                        : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                    }`}
                  />
                  {showError('city') && (
                    <p className="mt-1 text-[10.5px] text-red-500">
                      Indicá la ciudad o cobertura.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="onb-phone"
                    className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    WhatsApp comercial *
                  </label>
                  <input
                    id="onb-phone"
                    type="tel"
                    required
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    onBlur={() => setTouched((p) => ({ ...p, contactPhone: true }))}
                    placeholder="0981 000 000"
                    className={`w-full h-9 px-3 rounded-lg border bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] tabular-nums focus:outline-none ${
                      showError('contactPhone')
                        ? 'border-red-500 focus:border-red-500'
                        : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                    }`}
                  />
                  {showError('contactPhone') && (
                    <p className="mt-1 text-[10.5px] text-red-500">
                      Ingresá un número válido (mín. 8 dígitos).
                    </p>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="onb-email"
                    className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    Correo comercial *
                  </label>
                  <input
                    id="onb-email"
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    onBlur={() => setTouched((p) => ({ ...p, contactEmail: true }))}
                    placeholder="contacto@empresa.com.py"
                    className={`w-full h-9 px-3 rounded-lg border bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none ${
                      showError('contactEmail')
                        ? 'border-red-500 focus:border-red-500'
                        : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                    }`}
                  />
                  {showError('contactEmail') && (
                    <p className="mt-1 text-[10.5px] text-red-500">
                      Ingresá un correo electrónico válido.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="onb-notes"
                    className="block text-[11px] font-semibold text-[var(--studio-body)]"
                  >
                    Descripción detallada y tarifas de referencia *
                  </label>
                  <span
                    className={`text-[10.5px] tabular-nums ${
                      fieldValidity.notes
                        ? 'text-[#495F08] dark:text-[#B4D927]'
                        : 'text-[var(--studio-muted)]'
                    }`}
                  >
                    {notes.trim().length}/{MIN_NOTES_LENGTH} mín.
                  </span>
                </div>
                <textarea
                  id="onb-notes"
                  required
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => setTouched((p) => ({ ...p, notes: true }))}
                  placeholder="Describí qué ofrecés, qué incluye, horarios o plazos y tu tarifa aproximada en Gs. o USD."
                  className={`w-full p-2.5 rounded-lg border bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none ${
                    showError('notes')
                      ? 'border-red-500 focus:border-red-500'
                      : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                  }`}
                />
                {showError('notes') && (
                  <p className="mt-1 text-[10.5px] text-red-500">
                    Sumá al menos {MIN_NOTES_LENGTH} caracteres describiendo tu oferta y tarifa.
                  </p>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--studio-border)] space-y-2.5">
              {!hasActiveSittoId ? (
                <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Iniciá sesión con tu cuenta de Centro ID para habilitar el envío.
                  </span>
                </p>
              ) : (
                !isReady && (
                  <p className="text-[11px] text-[var(--studio-muted)]">
                    Completá todos los campos con asterisco (*) para habilitar el envío.
                  </p>
                )
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={whatsappUrl}
                  target={isReady ? '_blank' : undefined}
                  rel={isReady ? 'noopener noreferrer' : undefined}
                  aria-disabled={!isReady}
                  onClick={(e) => handleAttemptSend(e, 'WHATSAPP')}
                  className={`sitto-motion-btn min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                    isReady
                      ? 'bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950'
                      : 'bg-[var(--studio-elevated)] text-[var(--studio-muted)] cursor-pointer opacity-80'
                  }`}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Enviar por WhatsApp</span>
                </a>
                <a
                  href={mailtoUrl}
                  aria-disabled={!isReady}
                  onClick={(e) => handleAttemptSend(e, 'EMAIL')}
                  className={`sitto-motion-btn min-h-[42px] px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                    isReady
                      ? 'border-[var(--studio-border)] hover:border-[#6E8B14] text-[var(--studio-ink)] bg-[var(--studio-surface)]'
                      : 'border-[var(--studio-border)] text-[var(--studio-muted)] bg-[var(--studio-elevated)] cursor-pointer opacity-80'
                  }`}
                >
                  <Mail className="w-4 h-4 text-[#495F08] dark:text-[#B4D927]" />
                  <span>Enviar en email</span>
                </a>
              </div>
              <p className="text-[11px] text-[var(--studio-muted)] text-center sm:text-right">
                Destinatario de correo:{' '}
                <span className="font-mono text-[var(--studio-body)]">
                  {SITTO_CONNECT_ONBOARDING_EMAIL}
                </span>
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}