'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  Mail,
  Sparkles,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { SITTO_ADMIN_SUBSCRIPTION_EMAIL, buildSubscriptionRequestEmail } from '@/lib/sitto-subscription-mail';
import { SITTO_PRICING_PLANS } from '@/lib/sitto-pricing-catalog';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export interface WorkspacesPlanUpgradeModalProps {
  open: boolean;
  reason: string;
  limitKind?: 'PROJECTS' | 'SEATS' | 'GENERAL';
  orgName?: string | null;
  orgId?: string | null;
  companyCode?: string | null;
  planCode?: string | null;
  usedSeats?: number | null;
  seatLimit?: number | null;
  activeProjects?: number | null;
  maxProjects?: number | null;
  onClose: () => void;
}

export function WorkspacesPlanUpgradeModal({
  open,
  reason,
  limitKind = 'GENERAL',
  orgName,
  orgId,
  companyCode,
  planCode,
  usedSeats,
  seatLimit,
  activeProjects,
  maxProjects,
  onClose,
}: WorkspacesPlanUpgradeModalProps) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const [copied, setCopied] = useState(false);
  const [requestedPlan, setRequestedPlan] = useState<'CORE' | 'PRO' | 'ENTERPRISE'>('PRO');
  const [contactPhone, setContactPhone] = useState('');

  const mailPayload = useMemo(
    () =>
      buildSubscriptionRequestEmail({
        orgName,
        orgId,
        companyCode,
        currentPlan: planCode,
        requestedPlan,
        usedSeats,
        seatLimit,
        activeProjects,
        maxProjects,
        accountId:
          sesionAuthActiva?.sittoAccountId ?? sesionAuthActiva?.usuarioId ?? null,
        accountHandle: sesionAuthActiva?.username ?? null,
        accountName: sesionAuthActiva?.nombre ?? null,
        accountEmail: sesionAuthActiva?.email ?? null,
        contactPhone,
        limitKind,
        reason,
      }),
    [
      activeProjects,
      companyCode,
      contactPhone,
      limitKind,
      maxProjects,
      orgId,
      orgName,
      planCode,
      reason,
      requestedPlan,
      seatLimit,
      sesionAuthActiva,
      usedSeats,
    ]
  );

  if (!open) return null;

  const title =
    limitKind === 'PROJECTS'
      ? 'Límite de proyectos alcanzado'
      : limitKind === 'SEATS'
        ? 'Límite de asientos alcanzado'
        : 'Suscripción requerida para ampliar funciones';

  const handleOpenGmail = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard
        .writeText(`${mailPayload.subject}\n\n${mailPayload.body}`)
        .catch(() => undefined);
    }
    if (typeof window !== 'undefined') {
      window.open(mailPayload.gmailUrl, '_blank', 'noopener,noreferrer');
    }
    emitSittoToast({
      nivel: 'info',
      titulo: 'Solicitud preparada en Gmail',
      mensaje: `Destinatario: ${SITTO_ADMIN_SUBSCRIPTION_EMAIL}`,
    });
  };

  const handleCopySummary = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard
        .writeText(`${mailPayload.subject}\n\n${mailPayload.body}`)
        .catch(() => undefined);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
    emitSittoToast({
      nivel: 'success',
      titulo: 'Datos copiados',
      mensaje: `Pegá el mensaje hacia ${SITTO_ADMIN_SUBSCRIPTION_EMAIL}.`,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-[18px] border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--studio-border)] bg-[var(--studio-rail)] flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-[10px] bg-[#6E8B14]/15 border border-[#6E8B14]/35 text-[#495F08] dark:text-[#CBE766] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="sitto-h2 text-[var(--studio-ink)] truncate">
                {title}
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)] truncate">
                Para aumentar tus capacidades necesitás habilitar una suscripción activa.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar aviso de suscripción"
            className="w-8 h-8 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-body)] leading-relaxed">
            {reason}
          </div>

          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-4 space-y-2.5">
            <p className="text-[12.5px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Qué habilita la suscripción (CORE / PRO / ENTERPRISE)</span>
            </p>
            <ul className="space-y-1.5 text-[12px] text-[var(--studio-body)]">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" aria-hidden="true" />
                <span>Mayor cupo de proyectos activos y tableros simultáneos por organización.</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" aria-hidden="true" />
                <span>Ampliación de asientos de equipo para sumar más colaboradores con Sitto ID.</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" aria-hidden="true" />
                <span>Activación directa enviando tu solicitud por correo a {SITTO_ADMIN_SUBSCRIPTION_EMAIL}.</span>
              </li>
            </ul>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ws-upgrade-plan-select"
                className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1"
              >
                Plan solicitado
              </label>
              <select
                id="ws-upgrade-plan-select"
                value={requestedPlan}
                onChange={(e) =>
                  setRequestedPlan(e.target.value as 'CORE' | 'PRO' | 'ENTERPRISE')
                }
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] font-semibold text-[var(--studio-ink)]"
              >
                {SITTO_PRICING_PLANS.filter((p) => p.planCode !== 'FREE').map((p) => (
                  <option key={p.planCode} value={p.planCode}>
                    {p.planCode} · Gs. {p.pricePerSeatPyg.toLocaleString('es-PY')}/asiento ({p.maxErpCompanies === 1 ? '1 empresa' : `${p.maxErpCompanies}+ emp.`}, {p.seatLimit} asientos)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="ws-upgrade-phone"
                className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1"
              >
                Teléfono de contacto
              </label>
              <input
                id="ws-upgrade-phone"
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+595 9XX XXX XXX"
                className="w-full min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)]"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleOpenGmail}
              className="flex-1 min-h-[42px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Mail className="w-4 h-4" aria-hidden="true" />
              <span>Solicitar suscripción por Gmail</span>
            </button>
            <a
              href={mailPayload.mailtoUrl}
              className="min-h-[42px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>App de correo</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--studio-border)] text-[11.5px]">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="inline-flex items-center gap-1.5 text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer font-medium"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Datos copiados' : 'Copiar asunto y datos'}</span>
            </button>

            <Link
              href="/id?seccion=SUBSCRIPTIONS"
              onClick={onClose}
              className="font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline inline-flex items-center gap-1"
            >
              <span>Ver estado en Sitto ID</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
