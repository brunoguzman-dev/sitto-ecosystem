'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import { SittoBotDefenseField, useSittoBotDefense } from '@/components/common/SittoBotDefenseField';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { SITTO_OFFICIAL_CHANNELS } from '@/config/sitto-ecosystem';
import {
  buildAllyApplicationDetailLines,
  buildAllyOnboardingMailtoUrl,
  CONNECT_COVERAGE_LABELS,
  CONNECT_SERVICE_NATURES,
  CONNECT_SPACE_NATURES,
  getNatureLabel,
  SITTO_CONNECT_ONBOARDING_EMAIL,
  type ConnectCoverageMode,
  type ConnectCurrency,
  type ConnectListingKind,
} from '@/modules/connect/connect-domain';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export interface ConnectAllyOnboardingModalProps {
  open: boolean;
  onClose: () => void;
}

const MIN_NOTES_LENGTH = 20;
const STEP_LABELS = ['Negocio', 'Oferta y tarifa', 'Detalles', 'Revisión'] as const;
const PRICE_UNITS = ['por hora', 'por día', 'por mes', 'por proyecto', 'por sesión'] as const;
const SPACE_AMENITIES = [
  'Wi-Fi',
  'Aire acondicionado',
  'Café',
  'Proyector / TV',
  'Estacionamiento',
  'Enchufes',
  'Pizarra',
  'Recepción',
] as const;

function isValidEmailFormat(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val.trim());
}

const inputBase =
  'w-full h-10 px-3 rounded-lg border bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none';
const labelBase = 'block text-[11px] font-semibold text-[var(--studio-body)] mb-1';

function fieldCls(hasError: boolean): string {
  return `${inputBase} ${
    hasError
      ? 'border-red-500 focus:border-red-500'
      : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
  }`;
}

export function ConnectAllyOnboardingModal({
  open,
  onClose,
}: ConnectAllyOnboardingModalProps) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const allyBot = useSittoBotDefense('ALLY_ONBOARDING', open);
  const [botVerified, setBotVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const verifyAllyBot = async (): Promise<boolean> => {
    if (verifying) return false;
    setVerifying(true);
    try {
      await allyBot.ensureToken();
      const p = allyBot.buildPayload();
      const res = await fetch('/api/v1/security/bot-challenge', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: 'ALLY_ONBOARDING',
          token: p.botToken,
          honeypot: p.botHoneypot,
          answer: p.botAnswer,
          signals: p.botSignals,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
        challenge?: { token: string; requireInteractive: boolean; prompt?: string };
      };
      if (res.ok && data.ok) {
        setBotVerified(true);
        return true;
      }
      if (data.code === 'BOT_CHALLENGE_REQUIRED' && data.challenge) {
        allyBot.applyServerChallenge(data.challenge);
      } else {
        allyBot.afterSubmit();
      }
      emitSittoToast({
        nivel: 'error',
        titulo: 'Verificación de seguridad',
        mensaje: data.error ?? 'No pudimos verificar tu postulación. Intentá de nuevo.',
      });
      return false;
    } catch {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Verificación de seguridad',
        mensaje: 'Error de red. Revisá tu conexión e intentá de nuevo.',
      });
      return false;
    } finally {
      setVerifying(false);
    }
  };

  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [attempted, setAttempted] = useState<Record<number, boolean>>({});

  // Paso 1 — Negocio
  const [businessName, setBusinessName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [ruc, setRuc] = useState('');
  const [city, setCity] = useState('Asunción');
  const [zone, setZone] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  // Paso 2 — Oferta y tarifa
  const [kind, setKind] = useState<ConnectListingKind>('SERVICE');
  const [nature, setNature] = useState('');
  const [offerTitle, setOfferTitle] = useState('');
  const [coverageMode, setCoverageMode] = useState<ConnectCoverageMode>('IN_PERSON');
  const [address, setAddress] = useState('');
  const [currency, setCurrency] = useState<ConnectCurrency>('PYG');
  const [priceAmount, setPriceAmount] = useState('');
  const [priceUnit, setPriceUnit] = useState<string>(PRICE_UNITS[0]);
  const [ivaIncluded, setIvaIncluded] = useState(true);

  // Paso 3 — Detalles
  const [notes, setNotes] = useState('');
  const [coverage, setCoverage] = useState('');
  const [responseTime, setResponseTime] = useState('');
  const [estimatedDuration, setEstimatedDuration] = useState('');
  const [deliverables, setDeliverables] = useState('');
  const [exclusions, setExclusions] = useState('');
  const [spaceMode, setSpaceMode] = useState('');
  const [capacityMax, setCapacityMax] = useState('');
  const [wifiMbps, setWifiMbps] = useState('');
  const [schedule, setSchedule] = useState('');
  const [minimumConsumption, setMinimumConsumption] = useState('');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [rules, setRules] = useState('');

  const [submittedChannel, setSubmittedChannel] = useState<'EMAIL' | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const cleanHandle = (sesionAuthActiva?.username ?? '').trim().replace(/^@+/, '');
  const hasActiveSittoId = cleanHandle.length >= 2;
  const phoneDigits = contactPhone.replace(/\D+/g, '');
  const natures = kind === 'SPACE' ? CONNECT_SPACE_NATURES : CONNECT_SERVICE_NATURES;

  const valid = useMemo(
    () => ({
      sittoId: hasActiveSittoId,
      businessName: businessName.trim().length >= 2,
      city: city.trim().length >= 2,
      contactPhone: phoneDigits.length >= 8,
      contactEmail: isValidEmailFormat(contactEmail),
      nature: nature.length > 0,
      offerTitle: offerTitle.trim().length >= 4,
      address: coverageMode === 'REMOTE' || address.trim().length >= 4,
      notes: notes.trim().length >= MIN_NOTES_LENGTH,
      coverage: kind === 'SPACE' || coverage.trim().length >= 2,
      deliverables: kind === 'SPACE' || deliverables.trim().length >= 3,
      capacityMax: kind === 'SERVICE' || Number(capacityMax) > 0,
      schedule: kind === 'SERVICE' || schedule.trim().length >= 3,
    }),
    [
      hasActiveSittoId,
      businessName,
      city,
      phoneDigits,
      contactEmail,
      nature,
      offerTitle,
      coverageMode,
      address,
      notes,
      kind,
      coverage,
      deliverables,
      capacityMax,
      schedule,
    ]
  );

  const stepFields: Record<number, Array<keyof typeof valid>> = {
    0: ['sittoId', 'businessName', 'city', 'contactPhone', 'contactEmail'],
    1: ['nature', 'offerTitle', 'address'],
    2: ['notes', 'coverage', 'deliverables', 'capacityMax', 'schedule'],
    3: [],
  };

  const stepOk = (s: number) => stepFields[s].every((k) => valid[k]);
  const allOk = stepOk(0) && stepOk(1) && stepOk(2);
  const showErr = (s: number, k: keyof typeof valid) => Boolean(attempted[s] && !valid[k]);

  const natureLabel = nature ? getNatureLabel(nature) : '';

  const detailLines = useMemo(
    () =>
      buildAllyApplicationDetailLines({
        kind,
        legalName,
        ruc,
        zone,
        offerTitle,
        natureLabel,
        coverageMode,
        address,
        currency,
        priceAmount,
        priceUnit,
        ivaIncluded,
        coverage,
        responseTime,
        estimatedDuration,
        deliverables,
        exclusions,
        spaceMode,
        capacityMax,
        wifiMbps,
        schedule,
        minimumConsumption,
        amenities,
        rules,
      }),
    [
      kind,
      legalName,
      ruc,
      zone,
      offerTitle,
      natureLabel,
      coverageMode,
      address,
      currency,
      priceAmount,
      priceUnit,
      ivaIncluded,
      coverage,
      responseTime,
      estimatedDuration,
      deliverables,
      exclusions,
      spaceMode,
      capacityMax,
      wifiMbps,
      schedule,
      minimumConsumption,
      amenities,
      rules,
    ]
  );

  const mailtoUrl = useMemo(() => {
    if (!allOk) return '#';
    return buildAllyOnboardingMailtoUrl({
      businessName,
      kind,
      category: natureLabel,
      city,
      sittoHandle: cleanHandle,
      contactEmail,
      notes: `${notes.trim()}\nTeléfono comercial: ${contactPhone.trim()}`,
      detailLines,
    });
  }, [allOk, businessName, kind, natureLabel, city, cleanHandle, contactEmail, contactPhone, notes, detailLines]);

  const plainSummaryText = useMemo(() => {
    const kindLabel = kind === 'SPACE' ? 'Espacio Privado' : 'Servicio Profesional';
    return [
      `Postulación Connect — ${businessName.trim()}`,
      `Tipo: ${kindLabel} (${natureLabel})`,
      `Ciudad: ${city.trim()}`,
      `Centro ID: @${cleanHandle}`,
      `Teléfono comercial: ${contactPhone.trim()}`,
      `Correo comercial: ${contactEmail.trim()}`,
      `Descripción: ${notes.trim()}`,
      ...detailLines,
    ].join('\n');
  }, [businessName, kind, natureLabel, city, cleanHandle, contactPhone, contactEmail, notes, detailLines]);

  if (!open) return null;

  const goNext = async () => {
    setAttempted((p) => ({ ...p, [step]: true }));
    if (!stepOk(step)) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Faltan datos obligatorios',
        mensaje: 'Revisá los campos marcados antes de continuar.',
      });
      return;
    }
    if (step === 2 && !botVerified) {
      const ok = await verifyAllyBot();
      if (!ok) return;
    }
    setStep((s) => Math.min(3, s + 1) as 0 | 1 | 2 | 3);
  };

  const goBack = () => setStep((s) => Math.max(0, s - 1) as 0 | 1 | 2 | 3);

  const handleSend = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!allOk) {
      e.preventDefault();
      emitSittoToast({
        nivel: 'error',
        titulo: 'Postulación incompleta',
        mensaje: 'Volvé a los pasos anteriores y completá los campos obligatorios.',
      });
      return;
    }
    if (!botVerified) {
      e.preventDefault();
      emitSittoToast({
        nivel: 'error',
        titulo: 'Verificación de seguridad pendiente',
        mensaje: 'Volvé al paso anterior y presioná Siguiente para verificar tu postulación.',
      });
      return;
    }
    setSubmittedChannel('EMAIL');
    emitSittoToast({
      nivel: 'success',
      titulo: 'Solicitud preparada',
      mensaje: 'Se abrió tu correo con la postulación lista.',
    });
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(plainSummaryText);
      setCopiedSummary(true);
      emitSittoToast({ nivel: 'info', titulo: 'Resumen de postulación copiado' });
      window.setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleResetAndClose = () => {
    setSubmittedChannel(null);
    setAttempted({});
    setBotVerified(false);
    setStep(0);
    onClose();
  };

  const errText = (msg: string) => <p className="mt-1 text-[10.5px] text-red-500">{msg}</p>;

  const toggleAmenity = (a: string) =>
    setAmenities((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const kindLabel = kind === 'SPACE' ? 'Espacio Privado' : 'Servicio Profesional';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={handleResetAndClose}
    >
      <div
        className="sitto-modal-in w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="connect-onboarding-title" className="sitto-h2 text-[var(--studio-ink)]">
              {submittedChannel ? 'Postulación lista para revisión' : 'Sumarme como aliado'}
            </h2>
            <p className="text-xs text-[var(--studio-body)] mt-1">
              {submittedChannel
                ? 'Nuestro equipo auditará tu oferta y se contactará por tus canales registrados.'
                : 'Completá los pasos para que el equipo de Sitto evalúe tu oferta.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Cerrar postulación de aliado"
            className="sitto-motion-btn w-8 h-8 shrink-0 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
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
                  Solicitud generada vía correo electrónico
                </p>
                <p className="text-[var(--studio-body)] leading-relaxed">
                  Si la ventana externa no se abrió, podés volver a abrir el enlace o copiar el
                  resumen. Las fotos y el logotipo se coordinan después de la aprobación.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--studio-ink)] truncate">
                  {businessName.trim()}
                </span>
                <span className="font-mono text-[11px] text-[#495F08] dark:text-[#B4D927]">
                  @{cleanHandle}
                </span>
              </div>
              <p className="text-[var(--studio-muted)]">
                {kindLabel} · {natureLabel} · {city.trim()}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href={mailtoUrl}
                className="sitto-motion-btn min-h-[40px] px-3.5 py-2 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Volver a abrir correo</span>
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
                onClick={() => {
                  setSubmittedChannel(null);
                  setStep(3);
                }}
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
            {/* Indicador de pasos */}
            <ol className="flex items-center gap-1.5" aria-label="Progreso de la postulación">
              {STEP_LABELS.map((label, i) => (
                <li key={label} className="flex-1 min-w-0">
                  <div
                    className={`h-1 rounded-full transition-colors ${
                      i <= step ? 'bg-[#6E8B14] dark:bg-[#B4D927]' : 'bg-[var(--studio-elevated)]'
                    }`}
                  />
                  <p
                    className={`mt-1 truncate text-[10.5px] font-semibold tabular-nums ${
                      i === step ? 'text-[var(--studio-ink)]' : 'text-[var(--studio-muted)]'
                    }`}
                  >
                    {i + 1}. {label}
                  </p>
                </li>
              ))}
            </ol>

            {step === 0 && (
              <div className="space-y-3 sitto-panel-in">
                <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 flex items-start gap-2.5 text-xs text-[var(--studio-body)]">
                  <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#B4D927] shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p>
                      Necesitás una sesión activa en <strong>Centro ID</strong> para postularte.
                    </p>
                    {!hasActiveSittoId && (
                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          href="/acceso?next=%2Fconnect"
                          className="font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
                        >
                          Iniciar sesión
                        </Link>
                        <Link
                          href="/acceso?tab=registro&next=%2Fconnect"
                          className="font-semibold text-[var(--studio-ink)] hover:underline"
                        >
                          Crear cuenta
                        </Link>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="onb-handle" className={labelBase}>
                    Tu usuario en Centro ID *
                  </label>
                  <div className="relative">
                    <input
                      id="onb-handle"
                      type="text"
                      readOnly
                      aria-readonly="true"
                      value={hasActiveSittoId ? `@${cleanHandle}` : ''}
                      placeholder="Requiere iniciar sesión"
                      className={`${fieldCls(showErr(0, 'sittoId'))} pr-8 font-mono bg-[var(--studio-elevated)] cursor-not-allowed`}
                    />
                    <Lock
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onb-business" className={labelBase}>
                      Nombre comercial *
                    </label>
                    <input
                      id="onb-business"
                      type="text"
                      value={businessName}
                      maxLength={80}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Ej. Estudio Contable Guaraní"
                      className={fieldCls(showErr(0, 'businessName'))}
                    />
                    {showErr(0, 'businessName') && errText('Ingresá el nombre comercial.')}
                  </div>
                  <div>
                    <label htmlFor="onb-legal" className={labelBase}>
                      Razón social
                    </label>
                    <input
                      id="onb-legal"
                      type="text"
                      value={legalName}
                      maxLength={120}
                      onChange={(e) => setLegalName(e.target.value)}
                      className={fieldCls(false)}
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-ruc" className={labelBase}>
                      RUC
                    </label>
                    <input
                      id="onb-ruc"
                      type="text"
                      value={ruc}
                      maxLength={20}
                      onChange={(e) => setRuc(e.target.value)}
                      placeholder="80012345-6"
                      className={`${fieldCls(false)} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-city" className={labelBase}>
                      Ciudad *
                    </label>
                    <input
                      id="onb-city"
                      type="text"
                      value={city}
                      maxLength={60}
                      onChange={(e) => setCity(e.target.value)}
                      className={fieldCls(showErr(0, 'city'))}
                    />
                    {showErr(0, 'city') && errText('Indicá la ciudad.')}
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="onb-zone" className={labelBase}>
                      Barrio / Zona
                    </label>
                    <input
                      id="onb-zone"
                      type="text"
                      value={zone}
                      maxLength={60}
                      onChange={(e) => setZone(e.target.value)}
                      placeholder="Ej. Villa Morra"
                      className={fieldCls(false)}
                    />
                  </div>
                  <div>
                    <label htmlFor="onb-phone" className={labelBase}>
                      Teléfono de contacto *
                    </label>
                    <input
                      id="onb-phone"
                      type="tel"
                      value={contactPhone}
                      maxLength={24}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="0981 000 000"
                      className={`${fieldCls(showErr(0, 'contactPhone'))} tabular-nums`}
                    />
                    {showErr(0, 'contactPhone') && errText('Ingresá un número válido (mín. 8 dígitos).')}
                  </div>
                  <div>
                    <label htmlFor="onb-email" className={labelBase}>
                      Correo comercial *
                    </label>
                    <input
                      id="onb-email"
                      type="email"
                      value={contactEmail}
                      maxLength={120}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="contacto@empresa.com.py"
                      className={fieldCls(showErr(0, 'contactEmail'))}
                    />
                    {showErr(0, 'contactEmail') && errText('Ingresá un correo válido.')}
                  </div>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-3 sitto-panel-in">
                <div className="grid grid-cols-2 gap-2">
                  {(['SERVICE', 'SPACE'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setKind(k);
                        setNature('');
                      }}
                      className={`sitto-motion-btn min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                        kind === k
                          ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927]'
                          : 'border-[var(--studio-border)] text-[var(--studio-body)]'
                      }`}
                    >
                      {k === 'SERVICE' ? 'Servicio Profesional' : 'Espacio Privado'}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="onb-nature" className={labelBase}>
                      {kind === 'SPACE' ? 'Tipo de espacio *' : 'Rubro *'}
                    </label>
                    <select
                      id="onb-nature"
                      value={nature}
                      onChange={(e) => setNature(e.target.value)}
                      className={fieldCls(showErr(1, 'nature'))}
                    >
                      <option value="">Elegí una opción</option>
                      {natures.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                    </select>
                    {showErr(1, 'nature') && errText('Elegí el rubro.')}
                  </div>
                  <div>
                    <label htmlFor="onb-mode" className={labelBase}>
                      Modalidad
                    </label>
                    <select
                      id="onb-mode"
                      value={coverageMode}
                      onChange={(e) => setCoverageMode(e.target.value as ConnectCoverageMode)}
                      className={fieldCls(false)}
                    >
                      {(Object.keys(CONNECT_COVERAGE_LABELS) as ConnectCoverageMode[]).map((m) => (
                        <option key={m} value={m}>
                          {CONNECT_COVERAGE_LABELS[m]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="onb-title" className={labelBase}>
                      Título de la oferta *
                    </label>
                    <input
                      id="onb-title"
                      type="text"
                      value={offerTitle}
                      maxLength={120}
                      onChange={(e) => setOfferTitle(e.target.value)}
                      placeholder="Ej. Constitución de empresas en 10 días"
                      className={fieldCls(showErr(1, 'offerTitle'))}
                    />
                    {showErr(1, 'offerTitle') && errText('Escribí un título de al menos 4 caracteres.')}
                  </div>
                  {coverageMode !== 'REMOTE' && (
                    <div className="sm:col-span-2">
                      <label htmlFor="onb-address" className={labelBase}>
                        Dirección *
                      </label>
                      <input
                        id="onb-address"
                        type="text"
                        value={address}
                        maxLength={160}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Calle y número, referencia"
                        className={fieldCls(showErr(1, 'address'))}
                      />
                      {showErr(1, 'address') && errText('Indicá la dirección del local.')}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--studio-border)] p-3 space-y-3">
                  <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                    Tarifa referencial (opcional)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <select
                      aria-label="Moneda"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value as ConnectCurrency)}
                      className={fieldCls(false)}
                    >
                      <option value="PYG">Gs.</option>
                      <option value="USD">USD</option>
                    </select>
                    <input
                      aria-label="Monto"
                      inputMode="numeric"
                      value={priceAmount}
                      maxLength={12}
                      onChange={(e) => setPriceAmount(e.target.value.replace(/[^\d.,]/g, ''))}
                      placeholder="Monto"
                      className={`${fieldCls(false)} tabular-nums sm:col-span-2`}
                    />
                    <select
                      aria-label="Unidad de cobro"
                      value={priceUnit}
                      onChange={(e) => setPriceUnit(e.target.value)}
                      className={fieldCls(false)}
                    >
                      {PRICE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[var(--studio-body)] min-h-[32px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ivaIncluded}
                      onChange={(e) => setIvaIncluded(e.target.checked)}
                      className="accent-[#6E8B14]"
                    />
                    <span>IVA incluido</span>
                  </label>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-3 sitto-panel-in">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="onb-notes" className={labelBase}>
                      Descripción de la oferta *
                    </label>
                    <span
                      className={`text-[10.5px] tabular-nums ${
                        valid.notes
                          ? 'text-[#495F08] dark:text-[#B4D927]'
                          : 'text-[var(--studio-muted)]'
                      }`}
                    >
                      {notes.trim().length}/{MIN_NOTES_LENGTH} mín.
                    </span>
                  </div>
                  <textarea
                    id="onb-notes"
                    rows={3}
                    value={notes}
                    maxLength={600}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Qué ofrecés, para quién y qué te diferencia."
                    className={`w-full p-2.5 rounded-lg border bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none ${
                      showErr(2, 'notes')
                        ? 'border-red-500'
                        : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                    }`}
                  />
                  {showErr(2, 'notes') && errText(`Sumá al menos ${MIN_NOTES_LENGTH} caracteres.`)}
                </div>

                {kind === 'SERVICE' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="onb-coverage" className={labelBase}>
                        Cobertura *
                      </label>
                      <input
                        id="onb-coverage"
                        value={coverage}
                        maxLength={100}
                        onChange={(e) => setCoverage(e.target.value)}
                        placeholder="Ej. Asunción y Gran Asunción"
                        className={fieldCls(showErr(2, 'coverage'))}
                      />
                      {showErr(2, 'coverage') && errText('Indicá la cobertura.')}
                    </div>
                    <div>
                      <label htmlFor="onb-response" className={labelBase}>
                        Tiempo de respuesta
                      </label>
                      <input
                        id="onb-response"
                        value={responseTime}
                        maxLength={60}
                        onChange={(e) => setResponseTime(e.target.value)}
                        placeholder="Ej. Menos de 24 h hábiles"
                        className={fieldCls(false)}
                      />
                    </div>
                    <div>
                      <label htmlFor="onb-duration" className={labelBase}>
                        Duración estimada
                      </label>
                      <input
                        id="onb-duration"
                        value={estimatedDuration}
                        maxLength={60}
                        onChange={(e) => setEstimatedDuration(e.target.value)}
                        placeholder="Ej. 10 a 15 días hábiles"
                        className={fieldCls(false)}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="onb-deliv" className={labelBase}>
                        Entregables principales *
                      </label>
                      <textarea
                        id="onb-deliv"
                        rows={2}
                        value={deliverables}
                        maxLength={400}
                        onChange={(e) => setDeliverables(e.target.value)}
                        placeholder="Separados por coma o línea"
                        className={`w-full p-2.5 rounded-lg border bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none ${
                          showErr(2, 'deliverables')
                            ? 'border-red-500'
                            : 'border-[var(--studio-border)] focus:border-[#6E8B14]'
                        }`}
                      />
                      {showErr(2, 'deliverables') && errText('Listá al menos un entregable.')}
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="onb-excl" className={labelBase}>
                        Qué no incluye
                      </label>
                      <input
                        id="onb-excl"
                        value={exclusions}
                        maxLength={200}
                        onChange={(e) => setExclusions(e.target.value)}
                        className={fieldCls(false)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="onb-spacemode" className={labelBase}>
                        Formato del espacio
                      </label>
                      <input
                        id="onb-spacemode"
                        value={spaceMode}
                        maxLength={80}
                        onChange={(e) => setSpaceMode(e.target.value)}
                        placeholder="Ej. Hot desk / Sala de reuniones"
                        className={fieldCls(false)}
                      />
                    </div>
                    <div>
                      <label htmlFor="onb-capacity" className={labelBase}>
                        Capacidad máxima *
                      </label>
                      <input
                        id="onb-capacity"
                        inputMode="numeric"
                        value={capacityMax}
                        maxLength={4}
                        onChange={(e) => setCapacityMax(e.target.value.replace(/\D/g, ''))}
                        className={`${fieldCls(showErr(2, 'capacityMax'))} tabular-nums`}
                      />
                      {showErr(2, 'capacityMax') && errText('Indicá la capacidad.')}
                    </div>
                    <div>
                      <label htmlFor="onb-schedule" className={labelBase}>
                        Horario *
                      </label>
                      <input
                        id="onb-schedule"
                        value={schedule}
                        maxLength={100}
                        onChange={(e) => setSchedule(e.target.value)}
                        placeholder="Lun-Vie 08:00-20:00"
                        className={fieldCls(showErr(2, 'schedule'))}
                      />
                      {showErr(2, 'schedule') && errText('Indicá el horario.')}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="onb-wifi" className={labelBase}>
                          Wi-Fi (Mbps)
                        </label>
                        <input
                          id="onb-wifi"
                          inputMode="numeric"
                          value={wifiMbps}
                          maxLength={5}
                          onChange={(e) => setWifiMbps(e.target.value.replace(/\D/g, ''))}
                          className={`${fieldCls(false)} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label htmlFor="onb-minc" className={labelBase}>
                          Consumo mín. (Gs.)
                        </label>
                        <input
                          id="onb-minc"
                          inputMode="numeric"
                          value={minimumConsumption}
                          maxLength={9}
                          onChange={(e) => setMinimumConsumption(e.target.value.replace(/\D/g, ''))}
                          className={`${fieldCls(false)} tabular-nums`}
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <p className={labelBase}>Equipamiento confirmado</p>
                      <div className="flex flex-wrap gap-1.5">
                        {SPACE_AMENITIES.map((a) => {
                          const active = amenities.includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              aria-pressed={active}
                              onClick={() => toggleAmenity(a)}
                              className={`sitto-motion-btn min-h-[32px] px-2.5 rounded-full border text-[11.5px] font-semibold cursor-pointer ${
                                active
                                  ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927]'
                                  : 'border-[var(--studio-border)] text-[var(--studio-body)]'
                              }`}
                            >
                              {a}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="onb-rules" className={labelBase}>
                        Reglas del espacio
                      </label>
                      <input
                        id="onb-rules"
                        value={rules}
                        maxLength={200}
                        onChange={(e) => setRules(e.target.value)}
                        className={fieldCls(false)}
                      />
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-[var(--studio-muted)]">
                  Las fotos y el logotipo se coordinan después de aprobar tu postulación.
                </p>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3 sitto-panel-in">
                <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] divide-y divide-[var(--studio-border)] text-xs">
                  <div className="p-3 space-y-0.5">
                    <p className="font-semibold text-[var(--studio-ink)]">{businessName.trim()}</p>
                    <p className="text-[var(--studio-muted)]">
                      @{cleanHandle} · {city.trim()}
                      {zone.trim() ? ` · ${zone.trim()}` : ''}
                    </p>
                    <p className="text-[var(--studio-muted)] tabular-nums">
                      {contactPhone.trim()} · {contactEmail.trim()}
                    </p>
                  </div>
                  <div className="p-3 space-y-0.5">
                    <p className="font-semibold text-[var(--studio-ink)]">{offerTitle.trim()}</p>
                    <p className="text-[var(--studio-muted)]">
                      {kindLabel} · {natureLabel} · {CONNECT_COVERAGE_LABELS[coverageMode]}
                    </p>
                    <p className="text-[var(--studio-muted)] tabular-nums">
                      {priceAmount.trim()
                        ? `${currency === 'USD' ? 'USD' : 'Gs.'} ${priceAmount.trim()} ${priceUnit} · ${
                            ivaIncluded ? 'IVA incluido' : '+ IVA'
                          }`
                        : 'Tarifa a consultar'}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="text-[var(--studio-body)] whitespace-pre-line">{notes.trim()}</p>
                  </div>
                </div>

                {!allOk && (
                  <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Volvé a los pasos anteriores para completar los datos obligatorios.</span>
                  </p>
                )}

                <div className="space-y-2">
                  <div className="flex flex-col items-stretch gap-1">
                    <a
                      href={mailtoUrl}
                      aria-disabled={!allOk}
                      onClick={handleSend}
                      className={`sitto-motion-btn min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                        allOk
                          ? 'bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950'
                          : 'bg-[var(--studio-elevated)] text-[var(--studio-muted)] cursor-pointer opacity-80'
                      }`}
                    >
                      <Mail className="w-4 h-4" />
                      <span>Enviar en email</span>
                    </a>
                    <span className="text-[10.5px] text-center text-[var(--studio-muted)] font-mono">
                      {SITTO_CONNECT_ONBOARDING_EMAIL}
                    </span>
                  </div>
                  <div className="flex items-center justify-center gap-4 text-[11px] text-[var(--studio-body)]">
                    <a
                      href={SITTO_OFFICIAL_CHANNELS.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[var(--studio-ink)] font-medium"
                    >
                      Instagram (@{SITTO_OFFICIAL_CHANNELS.instagramHandle})
                    </a>
                    <a
                      href={SITTO_OFFICIAL_CHANNELS.linkedinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[var(--studio-ink)] font-medium"
                    >
                      LinkedIn
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  disabled={!allOk}
                  className="text-xs font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedSummary ? 'Resumen copiado' : 'Copiar resumen estructurado'}</span>
                </button>
              </div>
            )}

            {step === 2 && (
              <SittoBotDefenseField
                honeypot={allyBot.botHoneypot}
                onHoneypotChange={allyBot.setBotHoneypot}
                requireInteractive={allyBot.requireInteractive}
                prompt={allyBot.prompt}
                answer={allyBot.botAnswer}
                onAnswerChange={allyBot.setBotAnswer}
              />
            )}

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--studio-border)]">
              <button
                type="button"
                onClick={goBack}
                disabled={step === 0}
                className="sitto-motion-btn min-h-[40px] px-3.5 rounded-lg border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-body)] inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Atrás</span>
              </button>
              {step < 3 && (
                <button
                  type="button"
                  onClick={goNext}
                  className="sitto-motion-btn min-h-[40px] px-4 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Siguiente</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
