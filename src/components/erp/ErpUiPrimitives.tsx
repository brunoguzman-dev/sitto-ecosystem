'use client';

// ============================================================================
// SITTO ERP — PRIMITIVAS UI Y HOOK DE FEEDBACK COMPARTIDOS (DRY)
// Elimina duplicación de estado vacío Zero-Seed, banners de feedback,
// tarjetas de carga y barras de pestañas en los 6 paneles modulares ERP.
// ============================================================================

import React, { useCallback, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

export const ERP_BTN_PRIMARY =
  'min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-[13px] font-bold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer';

export const ERP_BTN_SECONDARY =
  'min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[var(--studio-ink)] text-[13px] font-semibold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer';

export const ERP_BTN_DANGER =
  'min-h-[40px] px-3.5 py-2 rounded-[10px] border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-200 text-[13px] font-semibold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer';

export const ERP_INPUT =
  'w-full min-h-[40px] rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 py-2 text-[16px] sm:text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export const ERP_CARD =
  'rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4';

export const ERP_LABEL =
  'block text-[12px] font-medium text-[var(--studio-muted)] mb-1';

export interface ErpFeedbackMensaje {
  tipo: 'ok' | 'error';
  texto: string;
}

/**
 * Hook compartido para ejecutar acciones asíncronas ERP con feedback de estado
 * y refresco automático de datos.
 */
export function useErpFeedback() {
  const [mensaje, setMensaje] = useState<ErpFeedbackMensaje | null>(null);

  const ejecutarConFeedback = useCallback(
    async (
      fn: () => Promise<void>,
      exito: string,
      onRefresh?: () => Promise<void>,
      fallbackError = 'Error al ejecutar operación.'
    ) => {
      setMensaje(null);
      try {
        await fn();
        setMensaje((prev) => prev ?? { tipo: 'ok', texto: exito });
        if (onRefresh) {
          await onRefresh();
        }
      } catch (err) {
        setMensaje({
          tipo: 'error',
          texto: err instanceof Error ? err.message : fallbackError,
        });
      }
    },
    []
  );

  return { mensaje, setMensaje, ejecutarConFeedback };
}

export function ErpEmptyTenantCard({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <section className="p-6 rounded-[16px] studio-card text-center space-y-2">
      <p className="text-[15px] font-bold text-[var(--studio-ink)]">{title}</p>
      <p className="text-[13px] text-[var(--studio-muted)] max-w-lg mx-auto">
        {description}
      </p>
    </section>
  );
}

export function ErpFeedbackBanner({
  mensaje,
  onClose,
}: {
  mensaje: ErpFeedbackMensaje | null;
  onClose: () => void;
}) {
  if (!mensaje) return null;
  return (
    <div
      role="status"
      className={`p-3.5 rounded-[12px] border text-[13px] font-semibold flex items-center justify-between gap-3 ${
        mensaje.tipo === 'ok'
          ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]'
          : 'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200'
      }`}
    >
      <span className="inline-flex items-center gap-2 min-w-0">
        {mensaje.tipo === 'ok' ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{mensaje.texto}</span>
      </span>
      <button
        type="button"
        onClick={onClose}
        className="text-xs underline cursor-pointer shrink-0 hover:opacity-80"
      >
        Cerrar
      </button>
    </div>
  );
}

export function ErpLoadingCard({ text }: { text: string }) {
  return (
    <div
      role="status"
      className="p-6 rounded-[16px] studio-card space-y-3 w-full sitto-fade-up"
    >
      <div className="inline-flex items-center gap-2.5 text-[13px] text-[var(--studio-muted)]">
        <Loader2 className="w-4 h-4 animate-spin text-[#495F08] dark:text-[#CBE766] shrink-0" aria-hidden="true" />
        <span>{text}</span>
      </div>
      <div className="space-y-2 pt-0.5">
        <div className="h-3.5 w-2/3 rounded-[6px] sitto-skeleton" />
        <div className="h-3.5 w-1/2 rounded-[6px] sitto-skeleton" />
      </div>
    </div>
  );
}

export function ErpSubTabs<T extends string>({
  tabs,
  active,
  onSelect,
}: {
  tabs: readonly { id: T; label: string }[];
  active: T;
  onSelect: (id: T) => void;
}) {
  return (
    <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar gap-1.5 p-1.5 rounded-[12px] studio-card">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onSelect(tab.id)}
          aria-pressed={active === tab.id}
          className={`min-h-[40px] px-3.5 py-2 rounded-[9px] text-[12px] font-bold shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
            active === tab.id
              ? 'studio-pill-active border'
              : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)] border border-transparent'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
