'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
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

interface QueuedToastItem {
  id: string;
  titulo: string;
  mensaje: string;
  tone: SittoToastTone;
  codigo?: string;
  copyTarget?: string;
  actionLabel?: string;
  durationMs: number;
  source: 'IMPERATIVE' | 'STORE';
  onAction?: () => void;
}

const SITTO_TOAST_EVENT = 'sitto:plane-toast';
const MAX_VISIBLE_TOASTS = 3;
const DEDUP_WINDOW_MS = 800;

export function emitSittoToast(payload: SittoToastPayload) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<SittoToastPayload>(SITTO_TOAST_EVENT, {
      detail: {
        ...payload,
        id:
          payload.id ??
          `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
    })
  );
}

function getToneMeta(tone: SittoToastTone) {
  if (tone === 'error') {
    return {
      icon: AlertTriangle,
      badgeClass:
        'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
    };
  }
  if (tone === 'warning') {
    return {
      icon: AlertTriangle,
      badgeClass:
        'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
    };
  }
  if (tone === 'info') {
    return {
      icon: Info,
      badgeClass:
        'bg-[#6E8B14]/12 text-[#4E640C] dark:text-[#B4D927] border-[#6E8B14]/25',
    };
  }
  return {
    icon: CheckCircle2,
    badgeClass:
      'bg-[#6E8B14]/12 text-[#4E640C] dark:text-[#B4D927] border-[#6E8B14]/25',
  };
}

function ToastCard({
  item,
  copiedId,
  onCopy,
  onClose,
  onAction,
}: {
  item: QueuedToastItem;
  copiedId: string | null;
  onCopy: (id: string, target: string) => void;
  onClose: (item: QueuedToastItem) => void;
  onAction: (item: QueuedToastItem) => void;
}) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => {
      onClose(item);
    }, item.durationMs);
    return () => clearTimeout(timer);
  }, [paused, item, onClose]);

  const statusMeta = getToneMeta(item.tone);
  const StatusIcon = statusMeta.icon;

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto w-full rounded-[12px] bg-[var(--studio-surface)]/95 backdrop-blur-md text-[var(--studio-ink)] border border-[var(--studio-border)] shadow-xl p-3 animate-fade-up transition-all"
    >
      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 w-6 h-6 rounded-[7px] border flex items-center justify-center shrink-0 ${statusMeta.badgeClass}`}
          aria-hidden="true"
        >
          <StatusIcon className="w-3.5 h-3.5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[12.5px] font-semibold text-[var(--studio-ink)] leading-snug">
              {item.titulo}
            </p>
            <button
              type="button"
              onClick={() => onClose(item)}
              className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] rounded-[6px] p-1 -mt-0.5 -mr-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
              aria-label="Cerrar notificación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {item.mensaje && (
            <p className="text-[11.5px] text-[var(--studio-muted)] mt-0.5 leading-snug line-clamp-2">
              {item.mensaje}
            </p>
          )}

          {(item.codigo || item.copyTarget || item.actionLabel) && (
            <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-[var(--studio-border)]">
              <div className="flex items-center gap-1.5 min-w-0">
                {item.codigo && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[10.5px] font-semibold text-[var(--studio-body)] truncate">
                    {item.codigo}
                  </span>
                )}
                {item.copyTarget && (
                  <button
                    type="button"
                    onClick={() => onCopy(item.id, item.copyTarget!)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10.5px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] border border-transparent hover:border-[var(--studio-border)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                    aria-label="Copiar referencia"
                  >
                    {copiedId === item.id ? (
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

              {item.actionLabel && (item.onAction || item.source === 'STORE') && (
                <button
                  type="button"
                  onClick={() => onAction(item)}
                  className="px-2.5 py-1 rounded-[6px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[11px] font-semibold cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                >
                  {item.actionLabel}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ToastNotificacion() {
  const toastActivo = useSittoOpsStore((s) => s.toastActivo);
  const cerrarToast = useSittoOpsStore((s) => s.cerrarToast);
  const marcarNotificacionLeida = useSittoOpsStore(
    (s) => s.marcarNotificacionLeida
  );
  const navegarDesdeNotificacion = useSittoOpsStore(
    (s) => s.navegarDesdeNotificacion
  );

  const [queue, setQueue] = useState<QueuedToastItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const lastDedupRef = useRef<{ sig: string; at: number } | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<SittoToastPayload>;
      const detail = custom.detail;
      if (!detail || !detail.titulo) return;

      const sig = `${detail.nivel ?? 'success'}|${detail.titulo}|${detail.mensaje ?? ''}`;
      const now = Date.now();
      if (
        lastDedupRef.current &&
        lastDedupRef.current.sig === sig &&
        now - lastDedupRef.current.at < DEDUP_WINDOW_MS
      ) {
        return;
      }
      lastDedupRef.current = { sig, at: now };

      const tone: SittoToastTone = detail.nivel ?? 'success';
      const defaultDuration = tone === 'error' ? 5000 : 3800;

      const nextItem: QueuedToastItem = {
        id: detail.id ?? `toast-${now}-${Math.random().toString(36).slice(2, 7)}`,
        titulo: detail.titulo,
        mensaje: detail.mensaje ?? '',
        tone,
        codigo: detail.codigoReferencia,
        copyTarget: detail.copyValue ?? detail.codigoReferencia,
        actionLabel: detail.accionEtiqueta,
        durationMs: detail.durationMs ?? defaultDuration,
        source: 'IMPERATIVE',
        onAction: detail.onAction,
      };

      setQueue((prev) => [...prev.slice(-(MAX_VISIBLE_TOASTS - 1)), nextItem]);
    };

    window.addEventListener(SITTO_TOAST_EVENT, handler);
    return () => window.removeEventListener(SITTO_TOAST_EVENT, handler);
  }, []);

  const handleClose = useCallback(
    (item: QueuedToastItem) => {
      if (item.source === 'IMPERATIVE') {
        setQueue((prev) => prev.filter((q) => q.id !== item.id));
      } else if (toastActivo) {
        marcarNotificacionLeida(toastActivo.id);
        cerrarToast();
      }
    },
    [toastActivo, marcarNotificacionLeida, cerrarToast]
  );

  const handleAction = useCallback(
    (item: QueuedToastItem) => {
      if (item.source === 'IMPERATIVE') {
        item.onAction?.();
        setQueue((prev) => prev.filter((q) => q.id !== item.id));
      } else if (toastActivo) {
        navegarDesdeNotificacion(toastActivo);
        cerrarToast();
      }
    },
    [toastActivo, navegarDesdeNotificacion, cerrarToast]
  );

  const handleCopy = useCallback(async (id: string, target: string) => {
    try {
      await navigator.clipboard?.writeText(target);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      // Silencio seguro si el portapapeles no está disponible en el entorno actual.
    }
  }, []);

  const visibleItems: QueuedToastItem[] = [...queue];
  if (toastActivo && visibleItems.length < MAX_VISIBLE_TOASTS) {
    const storeTone: SittoToastTone =
      toastActivo.nivel === 'CRITICA_VINO'
        ? 'error'
        : toastActivo.nivel === 'OPERATIVA_OLIVA'
        ? 'success'
        : 'info';
    visibleItems.push({
      id: toastActivo.id,
      titulo: toastActivo.titulo,
      mensaje: toastActivo.mensaje,
      tone: storeTone,
      codigo: toastActivo.codigoReferencia,
      copyTarget: toastActivo.codigoReferencia,
      actionLabel: toastActivo.accionEtiqueta || 'Ver',
      durationMs: 4800,
      source: 'STORE',
    });
  }

  if (visibleItems.length === 0) return null;

  return (
    <div
      aria-label="Notificaciones del sistema"
      className="print:hidden pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] lg:bottom-5 right-3.5 sm:right-5 z-50 w-[calc(100%-1.75rem)] max-w-[360px] flex flex-col gap-2"
    >
      {visibleItems.map((item) => (
        <ToastCard
          key={item.id}
          item={item}
          copiedId={copiedId}
          onCopy={handleCopy}
          onClose={handleClose}
          onAction={handleAction}
        />
      ))}
    </div>
  );
}
