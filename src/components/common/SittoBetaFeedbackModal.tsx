'use client';

import React, { useEffect, useState } from 'react';
import { Bug, Flag, Lightbulb, X } from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';

export type BetaFeedbackType = 'BUG' | 'SUGGESTION' | 'USER_REPORT';

export interface SittoBetaFeedbackModalProps {
  open: boolean;
  initialType?: BetaFeedbackType;
  initialTargetHandle?: string;
  onClose: () => void;
}

const USER_REPORT_REASONS = [
  'Suplantación de identidad',
  'Spam o mensajes abusivos',
  'Contenido inapropiado',
  'Otro motivo',
] as const;

export function SittoBetaFeedbackModal({
  open,
  initialType = 'BUG',
  initialTargetHandle = '',
  onClose,
}: SittoBetaFeedbackModalProps) {
  const [reportType, setReportType] = useState<BetaFeedbackType>(initialType);
  const [targetHandle, setTargetHandle] = useState(initialTargetHandle);
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReportType(initialType);
    setTargetHandle(initialTargetHandle.replace(/^@+/, ''));
    setSubject(initialType === 'USER_REPORT' ? USER_REPORT_REASONS[0] : '');
    setDetails('');
    setError(null);
    setDone(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, initialType, initialTargetHandle, busy, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const pageUrl =
        typeof window !== 'undefined' ? window.location.pathname + window.location.search : '';
      const res = await fetch('/api/v1/feedback/reports', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportType,
          targetHandle: reportType === 'USER_REPORT' ? targetHandle : undefined,
          pageUrl,
          subject,
          details,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? 'No pudimos enviar tu reporte.');
      }
      setDone(true);
      emitSittoToast({
        nivel: 'success',
        titulo:
          reportType === 'BUG'
            ? 'Bug reportado'
            : reportType === 'SUGGESTION'
              ? 'Sugerencia enviada'
              : 'Usuario reportado',
        mensaje: 'Gracias por ayudarnos a mejorar Sitto durante la etapa Beta.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos enviar tu reporte.');
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';
  const labelCls = 'block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="beta-feedback-title"
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onClick={() => !busy && onClose()}
    >
      <div
        className="sitto-modal-in w-full max-w-md rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="beta-feedback-title" className="sitto-h2 text-[var(--studio-ink)]">
              Feedback y reportes Beta
            </h2>
            <p className="text-xs text-[var(--studio-body)] mt-1">
              Reportá errores, enviá ideas de mejora o denunciá una cuenta.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Cerrar feedback"
            className="w-8 h-8 shrink-0 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)]">
          {(
            [
              { id: 'BUG', label: 'Bug', Icon: Bug },
              { id: 'SUGGESTION', label: 'Sugerencia', Icon: Lightbulb },
              { id: 'USER_REPORT', label: 'Usuario', Icon: Flag },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = reportType === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setReportType(id);
                  setError(null);
                  setDone(false);
                  if (id === 'USER_REPORT' && !subject) {
                    setSubject(USER_REPORT_REASONS[0]);
                  } else if (id !== 'USER_REPORT' && USER_REPORT_REASONS.includes(subject as never)) {
                    setSubject('');
                  }
                }}
                className={`min-h-[34px] px-2 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] border border-[var(--studio-border)]'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {done ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--studio-body)]">
              Recibimos tu envío. Nuestro equipo lo revisará a la brevedad.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] w-full rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-sm font-semibold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {reportType === 'USER_REPORT' && (
              <div>
                <label htmlFor="fb-target-handle" className={labelCls}>
                  Usuario a reportar (@handle) *
                </label>
                <input
                  id="fb-target-handle"
                  type="text"
                  required
                  value={targetHandle}
                  maxLength={60}
                  onChange={(e) =>
                    setTargetHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))
                  }
                  placeholder="ej. usuario.ejemplo"
                  className={`${inputCls} font-mono`}
                />
              </div>
            )}

            <div>
              <label htmlFor="fb-subject" className={labelCls}>
                {reportType === 'USER_REPORT'
                  ? 'Motivo *'
                  : reportType === 'BUG'
                    ? 'Resumen del error *'
                    : 'Título de tu sugerencia *'}
              </label>
              {reportType === 'USER_REPORT' ? (
                <select
                  id="fb-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className={inputCls}
                >
                  {USER_REPORT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="fb-subject"
                  type="text"
                  required
                  value={subject}
                  maxLength={160}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={
                    reportType === 'BUG'
                      ? 'Ej. No guarda la etiqueta al editar tarea'
                      : 'Ej. Exportar resumen semanal en CSV'
                  }
                  className={inputCls}
                />
              )}
            </div>

            <div>
              <label htmlFor="fb-details" className={labelCls}>
                Detalle *
              </label>
              <textarea
                id="fb-details"
                required
                rows={4}
                maxLength={1500}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={
                  reportType === 'BUG'
                    ? 'Contanos qué estabas haciendo y qué pasó en pantalla.'
                    : reportType === 'SUGGESTION'
                      ? 'Describí qué te gustaría mejorar o agregar en Sitto.'
                      : 'Describí qué ocurrió para que podamos revisarlo.'
                }
                className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
              <p className="text-[11px] text-[var(--studio-muted)] text-right tabular-nums mt-1">
                {details.length}/1500
              </p>
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-body)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Enviando...' : 'Enviar'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
