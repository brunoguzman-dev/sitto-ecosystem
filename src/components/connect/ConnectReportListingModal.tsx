'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  CONNECT_REPORT_DETAILS_MAX,
  CONNECT_REPORT_REASONS,
} from '@/modules/connect/connect-domain';

export interface ConnectReportListingModalProps {
  open: boolean;
  slug: string;
  kindLabel: 'espacio' | 'servicio';
  onClose: () => void;
}

export function ConnectReportListingModal({
  open,
  slug,
  kindLabel,
  onClose,
}: ConnectReportListingModalProps) {
  const [reasonCode, setReasonCode] = useState('INFO_INCORRECTA');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReasonCode('INFO_INCORRECTA');
    setDetails('');
    setError(null);
    setNeedsAuth(false);
    setDone(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/connect/listings/${encodeURIComponent(slug)}/report`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reasonCode, details }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (res.status === 401) {
        setNeedsAuth(true);
        throw new Error('Iniciá sesión con tu Sitto ID para enviar un reporte.');
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'No pudimos enviar el reporte.');
      }
      setDone(true);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Reporte enviado',
        mensaje: 'Gracias. El equipo de Sitto lo revisará.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos enviar el reporte.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-report-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="sitto-modal-in w-full max-w-md rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="connect-report-title" className="sitto-h2 text-[var(--studio-ink)]">
              Reportar {kindLabel}
            </h2>
            <p className="text-xs text-[var(--studio-body)] mt-1">
              Contanos qué pasa para que podamos revisarlo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reporte"
            className="w-10 h-10 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--studio-body)]">
              Recibimos tu reporte. Si hace falta, el equipo de Sitto se contactará con vos.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] w-full rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] px-4 text-sm font-semibold text-white cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-[var(--studio-ink)] mb-1">
                Motivo
              </legend>
              {CONNECT_REPORT_REASONS.map((r) => (
                <label
                  key={r.code}
                  className="flex items-center gap-2.5 min-h-[36px] text-[13px] text-[var(--studio-body)] cursor-pointer"
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={r.code}
                    checked={reasonCode === r.code}
                    onChange={() => setReasonCode(r.code)}
                    className="accent-[#6E8B14]"
                  />
                  <span>{r.label}</span>
                </label>
              ))}
            </fieldset>

            <div className="space-y-1">
              <label
                htmlFor="connect-report-details"
                className="text-xs font-semibold text-[var(--studio-ink)]"
              >
                Detalles {reasonCode === 'OTRO' ? '(obligatorio)' : '(opcional)'}
              </label>
              <textarea
                id="connect-report-details"
                value={details}
                maxLength={CONNECT_REPORT_DETAILS_MAX}
                onChange={(e) => setDetails(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 py-2 text-[13px] text-[var(--studio-ink)]"
              />
              <p className="text-[11px] text-[var(--studio-muted)] text-right tabular-nums">
                {details.length}/{CONNECT_REPORT_DETAILS_MAX}
              </p>
            </div>

            {error && (
              <div role="alert" className="space-y-2">
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  {error}
                </p>
                {needsAuth && (
                  <Link
                    href={`/acceso?next=${encodeURIComponent(`/connect/${slug}`)}`}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] px-3.5 text-xs font-semibold text-white"
                  >
                    Iniciar sesión con Sitto ID
                  </Link>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-3.5 rounded-lg border border-[var(--studio-border)] text-sm font-semibold text-[var(--studio-body)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Enviando...' : 'Enviar reporte'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
