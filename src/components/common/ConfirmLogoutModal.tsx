'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { LogOut, X } from 'lucide-react';
import { executeSittoFullLogout } from '@/lib/sitto-logout';

export function ConfirmLogoutModal({
  open,
  userName,
  userHandle,
  onCancel,
  onConfirmed,
}: {
  open: boolean;
  userName?: string | null;
  userHandle?: string | null;
  onCancel: () => void;
  onConfirmed?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [open, busy, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await executeSittoFullLogout();
      onCancel();
      if (onConfirmed) {
        onConfirmed();
      } else if (typeof window !== 'undefined') {
        window.location.replace('/acceso');
      }
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirmar cierre de sesión"
      onClick={() => {
        if (!busy) onCancel();
      }}
      className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="sitto-modal-in w-full max-w-sm rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-[10px] border border-rose-500/35 bg-rose-500/10 text-[#B42318] dark:text-rose-300 flex items-center justify-center shrink-0">
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)] leading-snug">
                ¿Querés cerrar sesión?
              </h2>
              {(userName || userHandle) && (
                <p className="text-[12px] text-[var(--studio-muted)]">
                  {userName ? `${userName} ` : ''}
                  {userHandle ? (
                    <span className="font-mono text-[var(--studio-body)]">
                      @{userHandle.replace(/^@/, '')}
                    </span>
                  ) : null}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label="Cancelar cierre de sesión"
            onClick={onCancel}
            className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
          Se cerrará tu sesión actual en este dispositivo y volverás a la pantalla inicial.
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:border-[var(--studio-border-strong)] cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className="min-h-[40px] px-4 rounded-[10px] bg-[#B42318] hover:bg-[#991B1B] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busy ? 'Cerrando...' : 'Sí, cerrar sesión'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
