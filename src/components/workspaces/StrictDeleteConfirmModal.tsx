'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface StrictDeleteConfirmModalProps {
  open: boolean;
  entityLabel: 'proyecto' | 'workspace';
  entityName: string;
  consequences: string[];
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (confirmName: string) => void | Promise<void>;
}

export function StrictDeleteConfirmModal({
  open,
  entityLabel,
  entityName,
  consequences,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}: StrictDeleteConfirmModalProps) {
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTyped('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const matches =
    typed.trim().length > 0 &&
    typed.trim().toLowerCase() === entityName.trim().toLowerCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="strict-delete-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="sitto-modal-in w-full max-w-md rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 id="strict-delete-title" className="sitto-h2 text-[var(--studio-ink)]">
                Eliminar {entityLabel}
              </h2>
              <p className="text-xs text-[var(--studio-body)] mt-1">
                Esta acción es permanente y no se puede deshacer.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cancelar eliminación"
            className="w-8 h-8 shrink-0 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="space-y-1.5 text-[12.5px] text-[var(--studio-body)] list-disc pl-5">
          {consequences.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>

        <div className="space-y-1.5">
          <label
            htmlFor="strict-delete-input"
            className="block text-[12px] font-semibold text-[var(--studio-ink)]"
          >
            Escribí{' '}
            <span className="font-mono rounded bg-[var(--studio-elevated)] px-1.5 py-0.5">
              {entityName}
            </span>{' '}
            para confirmar
          </label>
          <input
            id="strict-delete-input"
            ref={inputRef}
            type="text"
            autoComplete="off"
            value={typed}
            disabled={busy}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches && !busy) {
                e.preventDefault();
                void onConfirm(typed.trim());
              }
            }}
            className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-rose-500"
          />
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!matches || busy}
            onClick={() => void onConfirm(typed.trim())}
            className="min-h-[40px] px-4 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-[12.5px] font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {busy ? 'Eliminando...' : 'Eliminar definitivamente'}
          </button>
        </div>
      </div>
    </div>
  );
}
