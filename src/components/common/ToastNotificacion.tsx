'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Info,
  X,
} from 'lucide-react';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export type SittoToastTone = 'success' | 'warning' | 'error' | 'info';

export interface SittoToastPayload {
  id?: string;
  titulo: string;
  mensaje?: string;
  nivel?: SittoToastTone;
  codigoReferencia?: string;
  copyValue?: string;
  accionEtiqueta?: string;
  onAction?: () => void;
  durationMs?: number;
}

const SITTO_TOAST_EVENT = 'sitto:plane-toast';

export function emitSittoToast(payload: SittoToastPayload) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<SittoToastPayload>(SITTO_TOAST_EVENT, {
      detail: {
        ...payload,
        id: payload.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    })
  );
}

export function ToastNotificacion() {
  const {
    toastActivo,
    cerrarToast,
    marcarNotificacionLeida,
    navegarDesdeNotificacion,
  } = useSittoOpsStore();

  const [imperativeToast, setImperativeToast] = useState<SittoToastPayload | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const dismissImperative = useCallback(() => {
    setImperativeToast(null);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<SittoToastPayload>;
      if (!custom.detail) return;
      setImperativeToast(custom.detail);
      setCopiedId(null);
    };
    window.addEventListener(SITTO_TOAST_EVENT, handler);
    return () => window.removeEventListener(SITTO_TOAST_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!toastActivo) return;
    const timer = setTimeout(() => {
      cerrarToast();
    }, 5200);
    return () => clearTimeout(timer);
  }, [toastActivo, cerrarToast]);

  useEffect(() => {
    if (!imperativeToast) return;
    const timer = setTimeout(() => {
      dismissImperative();
    }, imperativeToast.durationMs ?? 4800);
    return () => clearTimeout(timer);
  }, [imperativeToast, dismissImperative]);

  const activeImperative = imperativeToast;
  const activeStore = !activeImperative ? toastActivo : null;

  if (!activeImperative && !activeStore) return null;

  const tone: SittoToastTone = activeImperative
    ? activeImperative.nivel ?? 'success'
    : activeStore?.nivel === 'CRITICA_VINO'
    ? 'error'
    : activeStore?.nivel === 'OPERATIVA_OLIVA'
    ? 'success'
    : 'info';

  const id = activeImperative?.id ?? activeStore?.id ?? 'toast';
  const titulo = activeImperative?.titulo ?? activeStore?.titulo ?? '';
  const mensaje = activeImperative?.mensaje ?? activeStore?.mensaje ?? '';
  const codigo = activeImperative?.codigoReferencia ?? activeStore?.codigoReferencia;
  const copyTarget = activeImperative?.copyValue ?? codigo;
  const actionLabel =
    activeImperative?.accionEtiqueta ??
    (activeStore ? activeStore.accionEtiqueta || 'Ver' : undefined);

  const handleClose = () => {
    if (activeImperative) {
      dismissImperative();
    } else if (activeStore) {
      marcarNotificacionLeida(activeStore.id);
      cerrarToast();
    }
  };

  const handleAction = () => {
    if (activeImperative) {
      activeImperative.onAction?.();
      dismissImperative();
    } else if (activeStore) {
      navegarDesdeNotificacion(activeStore);
      cerrarToast();
    }
  };

  const handleCopy = async () => {
    if (!copyTarget) return;
    try {
      await navigator.clipboard?.writeText(copyTarget);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      // Silencio seguro si el portapapeles no está disponible en el entorno actual.
    }
  };

  const statusMeta =
    tone === 'error'
      ? {
          icon: AlertTriangle,
          badgeClass: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
          label: 'Atención',
        }
      : tone === 'warning'
      ? {
          icon: AlertTriangle,
          badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
          label: 'Advertencia',
        }
      : tone === 'info'
      ? {
          icon: Info,
          badgeClass: 'bg-[#6E8B14]/12 text-[#4E640C] dark:text-[#B4D927] border-[#6E8B14]/25',
          label: 'Información',
        }
      : {
          icon: CheckCircle2,
          badgeClass: 'bg-[#6E8B14]/12 text-[#4E640C] dark:text-[#B4D927] border-[#6E8B14]/25',
          label: 'Confirmado',
        };

  const StatusIcon = statusMeta.icon;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] lg:bottom-5 right-3.5 sm:right-5 z-50 w-[calc(100%-1.75rem)] max-w-[360px] rounded-[10px] bg-[var(--studio-surface)] text-[var(--studio-ink)] border border-[var(--studio-border)] shadow-xl p-3.5 animate-fade-up"
    >
      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 w-7 h-7 rounded-[7px] border flex items-center justify-center shrink-0 ${statusMeta.badgeClass}`}
          aria-hidden="true"
        >
          <StatusIcon className="w-4 h-4" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[13px] font-semibold text-[var(--studio-ink)] leading-snug">
              {titulo}
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] rounded-[6px] p-1 -mt-0.5 -mr-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
              aria-label="Cerrar notificación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {mensaje && (
            <p className="text-[12px] text-[var(--studio-muted)] mt-0.5 leading-snug line-clamp-2">
              {mensaje}
            </p>
          )}

          {(codigo || copyTarget || actionLabel) && (
            <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[var(--studio-border)]">
              <div className="flex items-center gap-1.5 min-w-0">
                {codigo && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[11px] font-semibold text-[var(--studio-body)] truncate">
                    {codigo}
                  </span>
                )}
                {copyTarget && (
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] border border-transparent hover:border-[var(--studio-border)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                    aria-label="Copiar referencia"
                  >
                    {copiedId === id ? (
                      <>
                        <Check className="w-3 h-3 text-[#6E8B14] dark:text-[#B4D927]" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copiar</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {actionLabel && (activeImperative?.onAction || activeStore) && (
                <button
                  type="button"
                  onClick={handleAction}
                  className="px-2.5 py-1 rounded-[6px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[11px] font-semibold cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                >
                  {actionLabel}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
