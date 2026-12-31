'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ACCOUNT_STATUS_META,
  type SittoAccountStatus,
  type SittoKycStatus,
} from '@/iam/sitto-id-domain';

export function SittoIdStatusBadge({ status }: { status: SittoAccountStatus }) {
  const meta = ACCOUNT_STATUS_META[status];
  const cls =
    meta.tone === 'ok'
      ? 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
      : meta.tone === 'warn'
        ? 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300'
        : meta.tone === 'err'
          ? 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
          : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]';

  const Icon =
    meta.tone === 'ok'
      ? CheckCircle2
      : status === 'LOCKED'
        ? Lock
        : meta.tone === 'warn'
          ? Clock
          : ShieldAlert;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border text-[11px] font-semibold ${cls}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function SittoIdKycBadge({ status }: { status: SittoKycStatus }) {
  const map: Record<
    SittoKycStatus,
    { label: string; cls: string }
  > = {
    VERIFIED: {
      label: 'KYC Verificado',
      cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
    },
    PENDING_REVIEW: {
      label: 'KYC en revisión',
      cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
    },
    REJECTED: {
      label: 'KYC rechazado',
      cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
    },
    UNVERIFIED: {
      label: 'KYC sin verificar',
      cls: 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]',
    },
  };
  const meta = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border text-[11px] font-semibold ${meta.cls}`}
    >
      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function SittoIdFeedbackBanner({
  feedback,
  onDismiss,
}: {
  feedback: { tipo: 'ok' | 'err'; texto: string } | null;
  onDismiss: () => void;
}) {
  if (!feedback) return null;
  const isOk = feedback.tipo === 'ok';
  return (
    <div
      role="status"
      className={`rounded-[12px] border px-4 py-3 flex items-center justify-between gap-3 text-[12.5px] font-medium ${
        isOk
          ? 'border-[#6E8B14]/45 bg-[#B4D927]/12 text-[#3B4F08] dark:text-[#DDF38B]'
          : 'border-rose-500/45 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
      }`}
    >
      <span className="flex items-center gap-2 min-w-0">
        {isOk ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span>{feedback.texto}</span>
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar notificación"
        className="p-1 rounded-[6px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function formatIsoDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Sin registro';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin registro';
  return d.toLocaleString('es-PY', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export const FIELD_INPUT_CLS =
  'w-full min-h-[42px] sm:min-h-[40px] px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13.5px] sm:text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14] focus:ring-2 focus:ring-[#6E8B14]/20 transition-colors';

export const FIELD_LABEL_CLS =
  'block text-[12px] font-medium text-[var(--studio-body)] mb-1.5';
