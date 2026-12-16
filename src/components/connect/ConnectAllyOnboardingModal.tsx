'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Building2,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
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

  const cleanHandle = (sesionAuthActiva?.username ?? '').trim().replace(/^@+/, '');
  const hasActiveSittoId = cleanHandle.length >= 2;
  const isReady = hasActiveSittoId && businessName.trim().length >= 2;

  const whatsappUrl = useMemo(() => {
    if (!isReady) return '#';
    return buildAllyOnboardingWhatsAppUrl({
      sittoWhatsapp: process.env.NEXT_PUBLIC_SITTO_WHATSAPP_NUMBER,
      businessName,
      kind,
      category,
      city,
      sittoHandle: cleanHandle,
      contactPhone,
    });
  }, [
    isReady,
    businessName,
    kind,
    category,
    city,
    cleanHandle,
    contactPhone,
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
      notes,
    });
  }, [isReady, businessName, kind, category, city, cleanHandle, contactEmail, notes]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-onboarding-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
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
              Postularme como aliado en Sitto Connect
            </h2>
            <p className="text-xs text-[var(--studio-body)] mt-1">
              El equipo de Sitto verifica tu oferta y gestiona su publicación en el catálogo auditado.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar postulación de aliado"
            className="w-8 h-8 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 flex items-start gap-2.5 text-xs text-[var(--studio-body)]">
          <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#B4D927] shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p>
              <strong>Requisito obligatorio:</strong> necesitás tener una sesión activa en{' '}
              <strong>Centro Sitto ID</strong> para enviar tu postulación y confirmar atenciones desde Sitto Connect.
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
              className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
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
              className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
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
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="Ej. Estudio Contable Guaraní"
                className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
            </div>
            <div>
              <label
                htmlFor="onb-handle"
                className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
              >
                Tu usuario en Centro Sitto ID *
              </label>
              <div className="relative">
                <input
                  id="onb-handle"
                  type="text"
                  readOnly
                  aria-readonly="true"
                  value={hasActiveSittoId ? `@${cleanHandle}` : ''}
                  placeholder="Requiere iniciar sesión en Sitto ID"
                  className="w-full h-9 pl-3 pr-8 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-xs font-mono text-[var(--studio-ink)] placeholder:font-sans placeholder:text-[var(--studio-muted)] cursor-not-allowed select-all focus:outline-none"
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
                Rubro o modalidad
              </label>
              <input
                id="onb-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={
                  kind === 'SPACE'
                    ? 'Ej. Coworking, Sala de reuniones'
                    : 'Ej. Contabilidad SET, Ingeniería'
                }
                className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
            </div>
            <div>
              <label
                htmlFor="onb-city"
                className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
              >
                Ciudad / Cobertura
              </label>
              <input
                id="onb-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ej. Asunción, Remoto Nacional"
                className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="onb-phone"
                className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
              >
                WhatsApp comercial
              </label>
              <input
                id="onb-phone"
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="0981 000 000"
                className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
              />
            </div>
            <div>
              <label
                htmlFor="onb-email"
                className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
              >
                Correo comercial
              </label>
              <input
                id="onb-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="contacto@empresa.com.py"
                className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="onb-notes"
              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
            >
              Descripción breve y tarifas de referencia
            </label>
            <textarea
              id="onb-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contanos qué servicio o espacio ofrecés y tu tarifa aproximada en Gs. o USD."
              className="w-full p-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--studio-border)] space-y-2.5">
          {!hasActiveSittoId ? (
            <p className="text-[11px] text-[var(--studio-muted)]">
              Iniciá sesión con tu cuenta de Centro Sitto ID para habilitar el envío de tu postulación.
            </p>
          ) : (
            !isReady && (
              <p className="text-[11px] text-[var(--studio-muted)]">
                Completá el nombre comercial para generar tu mensaje de postulación.
              </p>
            )
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <a
              href={whatsappUrl}
              target={isReady ? '_blank' : undefined}
              rel={isReady ? 'noopener noreferrer' : undefined}
              aria-disabled={!isReady}
              onClick={(e) => {
                if (!isReady) e.preventDefault();
              }}
              className={`min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                isReady
                  ? 'bg-[#6E8B14] hover:bg-[#5E7810] text-white'
                  : 'bg-[var(--studio-elevated)] text-[var(--studio-muted)] cursor-not-allowed'
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span>Enviar por WhatsApp</span>
            </a>
            <a
              href={mailtoUrl}
              aria-disabled={!isReady}
              onClick={(e) => {
                if (!isReady) e.preventDefault();
              }}
              className={`min-h-[42px] px-3.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                isReady
                  ? 'border-[var(--studio-border)] hover:border-[#6E8B14] text-[var(--studio-ink)] bg-[var(--studio-surface)]'
                  : 'border-[var(--studio-border)] text-[var(--studio-muted)] bg-[var(--studio-elevated)] cursor-not-allowed'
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
      </div>
    </div>
  );
}
