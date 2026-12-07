'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Coffee,
  KeyRound,
  LogOut,
  MapPin,
  QrCode,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { formatearGuaranies } from '@/lib/formatters';
import type {
  CafeWalkInVisitDto,
  ReservationStatus,
  SpaceReservationDto,
} from '@/modules/workspaces/workspaces-reservations-pg.service';
import { WorkspacesQrPassCard } from './WorkspacesQrPassCard';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';
import { WorkspacesWalletPanel } from './WorkspacesWalletPanel';

export interface WorkspacesReservationsPanelProps {
  onBalanceChanged?: () => void;
  onNavigateExplore?: () => void;
}

const RESERVATION_STATUS_BADGE: Record<
  ReservationStatus,
  { label: string; cls: string }
> = {
  CONFIRMED: {
    label: 'Confirmada (Garantía retenida)',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  CHECKED_IN: {
    label: 'Check-in en sede',
    cls: 'border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[#495F08] dark:text-[#CBE766]',
  },
  COMPLETED: {
    label: 'Completada y liquidada',
    cls: 'border-slate-500/30 bg-slate-500/10 text-[var(--studio-muted)]',
  },
  CANCELLED: {
    label: 'Cancelada (Garantía liberada)',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
  NO_SHOW: {
    label: 'Inasistencia',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
};

export function WorkspacesReservationsPanel({
  onBalanceChanged,
  onNavigateExplore,
}: WorkspacesReservationsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();

  const [mode, setMode] = useState<'LOADING' | 'PG' | 'LOCAL'>('LOADING');
  const [reservations, setReservations] = useState<SpaceReservationDto[]>([]);
  const [walkins, setWalkins] = useState<CafeWalkInVisitDto[]>([]);
  const [busy, setBusy] = useState(false);

  // Validador rápido Check-In QR + PIN
  const [quickPassCode, setQuickPassCode] = useState('');
  const [quickPin, setQuickPin] = useState('');
  const [expandedQrPassId, setExpandedQrPassId] = useState<string | null>(null);
  const [rowPins, setRowPins] = useState<Record<string, string>>({});
  const [walkinRefSpend, setWalkinRefSpend] = useState<Record<string, string>>(
    {}
  );

  const loadData = useCallback(async () => {
    try {
      const [rsvRes, wkRes] = await Promise.all([
        fetch('/api/v1/workspaces/reservations', {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch('/api/v1/workspaces/walkin', {
          credentials: 'include',
          cache: 'no-store',
        }),
      ]);
      if (rsvRes.status === 401 || wkRes.status === 401) {
        setMode('LOCAL');
        return;
      }
      const rsvData = await rsvRes.json().catch(() => ({}));
      const wkData = await wkRes.json().catch(() => ({}));
      if (!rsvRes.ok) {
        setMode('LOCAL');
        return;
      }
      setMode('PG');
      setReservations(
        Array.isArray(rsvData?.reservations) ? rsvData.reservations : []
      );
      setWalkins(Array.isArray(wkData?.visits) ? wkData.visits : []);
    } catch {
      setMode('LOCAL');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCheckIn = async (passCode: string, pin: string) => {
    if (!passCode.trim() || !pin.trim()) {
      setMensaje({
        tipo: 'error',
        texto: 'Ingresa código de pase / QR y el PIN de 6 dígitos.',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/v1/workspaces/checkin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CHECK_IN',
          passCode: passCode.trim(),
          pin: pin.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo validar el check-in.',
        });
        return;
      }
      setQuickPassCode('');
      setQuickPin('');
      setMensaje({
        tipo: 'ok',
        texto: `Check-in confirmado para ${data.reservation.spaceName} (${data.reservation.reservationCode}).`,
      });
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOutAttendee = async (attendeeId: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/workspaces/checkin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_OUT', attendeeId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo registrar el check-out.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto:
          data.reservation.status === 'COMPLETED'
            ? 'Check-out completo y garantía liquidada en Sitto Wallet.'
            : 'Check-out del asistente registrado.',
      });
      await loadData();
      onBalanceChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelReservation = async (reservationId: string) => {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/workspaces/reservations/${reservationId}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'CANCEL',
            reason: 'Cancelado desde panel de reservas',
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo cancelar la reserva.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto: 'Reserva cancelada y saldo retenido liberado a tu Sitto Wallet.',
      });
      await loadData();
      onBalanceChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOutWalkIn = async (visitId: string) => {
    setBusy(true);
    try {
      const consumed = Number(walkinRefSpend[visitId] || 0);
      const res = await fetch('/api/v1/workspaces/walkin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CHECK_OUT',
          visitId,
          consumedRefPyg: Number.isFinite(consumed) && consumed >= 0 ? consumed : 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo cerrar la visita walk-in.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto: `Check-out en ${data.visit.spaceName} completado.`,
      });
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'LOADING') {
    return (
      <WorkspaceLoadingCard text="Cargando reservas nominales y pases QR..." />
    );
  }

  if (mode === 'LOCAL') {
    return (
      <WorkspacesWalletPanel
        activeTab="RESERVAS_ASIENTOS"
        hideInternalSubTabs={true}
      />
    );
  }

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Validador Rápido Check-in QR + PIN */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleCheckIn(quickPassCode, quickPin);
        }}
        className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-5">
          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
            Validar Check-in por Código de Pase o QR
          </label>
          <input
            type="text"
            value={quickPassCode}
            onChange={(e) => setQuickPassCode(e.target.value)}
            placeholder="Ej. PASS-A1B2C3D4 o SITTO-PASS|..."
            className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 font-mono text-xs text-[var(--studio-ink)]"
          />
        </div>
        <div className="md:col-span-3">
          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
            PIN de 6 dígitos
          </label>
          <input
            type="text"
            maxLength={6}
            value={quickPin}
            onChange={(e) => setQuickPin(e.target.value.replace(/\D/g, ''))}
            placeholder="6 dígitos"
            className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 font-mono text-xs text-[var(--studio-ink)] tabular-nums tracking-widest"
          />
        </div>
        <div className="md:col-span-4 flex gap-2">
          <button
            type="submit"
            disabled={busy || !quickPassCode.trim() || quickPin.length !== 6}
            className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6E8B14] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Validar Check-in
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Actualizar reservas"
            className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>

      {/* Reservas Nominales con Sitto Wallet */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <CalendarCheck className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            Reservas Nominales con Sitto Wallet ({reservations.length})
          </h2>
          {onNavigateExplore && (
            <button
              type="button"
              onClick={onNavigateExplore}
              className="text-xs font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
            >
              + Nueva reserva en mapa
            </button>
          )}
        </div>

        {reservations.length === 0 ? (
          <WorkspaceEmptyState
            title="Aún no tienes reservas registradas"
            description="Explora los Coworkings, Oficinas Privadas y espacios verificados en Asunción y Central para reservar con Sitto Wallet."
          />
        ) : (
          <div className="space-y-3">
            {reservations.map((r) => {
              const badge = RESERVATION_STATUS_BADGE[r.status];
              return (
                <div
                  key={r.reservationId}
                  className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                          {r.reservationCode}
                        </span>
                        <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                          {r.spaceName}
                        </h3>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--studio-muted)] inline-flex flex-wrap items-center gap-1.5">
                        <MapPin className="h-3 w-3 text-[#495F08] dark:text-[#CBE766]" />
                        <span>{r.spaceZone}</span>
                        <span className="tabular-nums">· {r.scheduledDate}</span>
                        <span className="tabular-nums">
                          · {r.startTime}–{r.endTime}
                        </span>
                        <span className="tabular-nums">· {r.seatsCount} puestos</span>
                        <span>· {r.walletLabel}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--studio-ink)] tabular-nums">
                        {formatearGuaranies(r.totalPyg)}
                      </span>
                      {r.canCancel && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCancelReservation(r.reservationId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-[#B42318] dark:text-rose-300 hover:bg-rose-500/10"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancelar y liberar
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Lista de Asistentes Nominales y Pases */}
                  <div className="space-y-2 pt-2 border-t border-[var(--studio-border)]">
                    {r.attendees.map((att) => {
                      const showQr = expandedQrPassId === att.attendeeId;
                      return (
                        <div
                          key={att.attendeeId}
                          className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-[var(--studio-ink)]">
                                  {att.guestName}
                                </span>
                                {att.handle && (
                                  <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766]">
                                    @{att.handle}
                                  </span>
                                )}
                                <span className="rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--studio-muted)] tabular-nums">
                                  {att.passCode}
                                </span>
                                <span className="text-[10px] font-semibold text-[var(--studio-muted)]">
                                  · {att.status}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedQrPassId(showQr ? null : att.attendeeId)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14]"
                              >
                                <QrCode className="h-3 w-3 text-[#495F08] dark:text-[#CBE766]" />
                                {showQr ? 'Ocultar QR' : 'Ver pase QR'}
                              </button>

                              {att.status === 'ASSIGNED' &&
                                (r.status === 'CONFIRMED' ||
                                  r.status === 'CHECKED_IN') && (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      maxLength={6}
                                      value={rowPins[att.attendeeId] ?? ''}
                                      onChange={(e) =>
                                        setRowPins((prev) => ({
                                          ...prev,
                                          [att.attendeeId]: e.target.value.replace(
                                            /\D/g,
                                            ''
                                          ),
                                        }))
                                      }
                                      placeholder="PIN 6d"
                                      aria-label={`PIN check-in ${att.passCode}`}
                                      className="w-20 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 font-mono text-[11px] text-[var(--studio-ink)] tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      disabled={
                                        busy ||
                                        (rowPins[att.attendeeId] ?? '').length !== 6
                                      }
                                      onClick={() =>
                                        void handleCheckIn(
                                          att.passCode,
                                          rowPins[att.attendeeId] ?? ''
                                        )
                                      }
                                      className="rounded-lg bg-[#6E8B14] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
                                    >
                                      Check-in
                                    </button>
                                  </div>
                                )}

                              {att.status === 'CHECKED_IN' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleCheckOutAttendee(att.attendeeId)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#243016] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#194d3a]"
                                >
                                  <LogOut className="h-3 w-3" />
                                  Check-out y Liquidar
                                </button>
                              )}

                              {att.status === 'CHECKED_OUT' && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Completado
                                </span>
                              )}
                            </div>
                          </div>

                          {showQr && (
                            <WorkspacesQrPassCard
                              passCode={att.passCode}
                              qrPayload={att.qrPayload}
                              guestName={att.guestName}
                              spaceName={r.spaceName}
                              scheduleLabel={`${r.scheduledDate} · ${r.startTime}–${r.endTime}`}
                              statusLabel={att.status}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Visitas Walk-In en Cafeterías sin Wallet */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold text-[var(--studio-ink)] flex items-center gap-2">
          <Coffee className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
          Visitas Walk-In en Cafeterías (Sin Sitto Wallet) ({walkins.length})
        </h2>

        {walkins.length === 0 ? (
          <p className="text-xs text-[var(--studio-muted)] studio-card rounded-2xl border border-[var(--studio-border)] p-4">
            Aún no registraste visitas walk-in en cafeterías work-friendly.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {walkins.map((w) => (
              <div
                key={w.visitId}
                className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                      {w.passCode}
                    </span>
                    <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                      {w.spaceName}
                    </h3>
                    <p className="text-xs text-[var(--studio-muted)]">
                      {w.spaceZone} · {w.benefitApplied}
                    </p>
                  </div>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                      w.status === 'CHECKED_IN'
                        ? 'border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[#556D10] dark:text-[#CBE766]'
                        : 'border-[var(--studio-border)] text-[var(--studio-muted)]'
                    }`}
                  >
                    {w.status === 'CHECKED_IN' ? 'Activa' : 'Cerrada'}
                  </span>
                </div>

                {w.status === 'CHECKED_IN' ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      value={walkinRefSpend[w.visitId] ?? ''}
                      onChange={(e) =>
                        setWalkinRefSpend((prev) => ({
                          ...prev,
                          [w.visitId]: e.target.value,
                        }))
                      }
                      placeholder="Consumo ref. Gs. (opc.)"
                      className="flex-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)] tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCheckOutWalkIn(w.visitId)}
                      className="rounded-lg bg-[#243016] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#194d3a]"
                    >
                      Check-out
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                    Consumo declarado: {formatearGuaranies(w.consumedRefPyg)}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
