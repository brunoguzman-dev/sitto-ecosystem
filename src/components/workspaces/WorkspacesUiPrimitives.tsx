'use client';

// ============================================================================
// SITTO WORKSPACES — PRIMITIVAS UI Y HOOK DE FEEDBACK (DESACOPLADO DE ERP)
// Sigue la estética Obsidian Dark Studio / Crisp Light (DESIGN.md).
// ============================================================================

import React, { useCallback, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

export interface WorkspaceFeedbackMensaje {
  tipo: 'ok' | 'error';
  texto: string;
}

export function useWorkspaceFeedback() {
  const [mensaje, setMensaje] = useState<WorkspaceFeedbackMensaje | null>(null);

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

export function WorkspaceEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="relative overflow-hidden p-6 rounded-[16px] studio-card text-center space-y-2.5">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-45"
      />
      <div className="relative space-y-2.5">
        <p className="text-[15px] font-bold text-[var(--studio-ink)]">{title}</p>
        <p className="text-[13px] text-[var(--studio-muted)] max-w-lg mx-auto">
          {description}
        </p>
        {action && <div className="pt-1 flex justify-center">{action}</div>}
      </div>
    </section>
  );
}

export function WorkspaceFeedbackBanner({
  mensaje,
  onClose,
}: {
  mensaje: WorkspaceFeedbackMensaje | null;
  onClose: () => void;
}) {
  if (!mensaje) return null;
  const esOk = mensaje.tipo === 'ok';
  return (
    <div
      role="status"
      className={`p-3.5 rounded-[12px] border text-[13px] font-semibold flex items-center justify-between gap-3 ${
        esOk
          ? 'bg-[#ECF4CE] border-[#C5DE7A] text-[#495F08] dark:bg-[#19210E] dark:border-[#364720] dark:text-[#DDF38B]'
          : 'bg-[#FEE4E2] border-[#FDA29B] text-[#B42318] dark:bg-[#291416] dark:border-[#5E2829] dark:text-[#FECACA]'
      }`}
    >
      <span className="inline-flex items-center gap-2 min-w-0">
        {esOk ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0" />
        )}
        <span>{mensaje.texto}</span>
      </span>
      <button
        type="button"
        onClick={onClose}
        className="text-xs underline cursor-pointer shrink-0"
      >
        Cerrar
      </button>
    </div>
  );
}

export function WorkspaceLoadingCard({ text }: { text: string }) {
  return (
    <div
      role="status"
      className="p-6 rounded-[16px] studio-card space-y-3 sitto-fade-up"
    >
      <div className="flex items-center gap-2.5 text-[13px] text-[var(--studio-muted)]">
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

export function WorkspaceSubTabs<T extends string>({
  tabs,
  active,
  onSelect,
}: {
  tabs: readonly { id: T; label: string }[];
  active: T;
  onSelect: (id: T) => void;
}) {
  return (
    <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar gap-1.5 p-1.5 rounded-[14px] studio-card">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onSelect(tab.id)}
          aria-pressed={active === tab.id}
          className={`min-h-[38px] px-3.5 py-2 rounded-[9px] text-[12px] font-bold shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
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
