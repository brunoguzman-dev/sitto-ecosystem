'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Briefcase,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Coffee,
  Layers,
  List as ListIcon,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  Users,
  Wallet,
  Wifi,
} from 'lucide-react';
import {
  SITTO_MANAGED_SPACES,
  WORKSPACE_CATEGORY_META,
  type SittoManagedSpaceProfile,
  type WorkspacePublicCategory,
} from '@/data/sitto-workspaces-network';
import { formatearGuaranies } from '@/lib/formatters';
import type { ProjectSummaryDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import type {
  CafeWalkInVisitDto,
  IssuedPassWithPinDto,
  SpaceReservationDto,
} from '@/modules/workspaces/workspaces-reservations-pg.service';
import type { WalletAccountDto } from '@/modules/workspaces/workspaces-wallet-pg.service';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

const SittoWorkspacesMap = dynamic(
  () => import('./SittoWorkspacesMap').then((m) => m.SittoWorkspacesMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[360px] w-full rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] flex items-center justify-center text-xs text-[var(--studio-muted)]">
        Cargando mapa interactivo...
      </div>
    ),
  }
);

const WorkspacesQrPassCard = dynamic(
  () => import('./WorkspacesQrPassCard').then((m) => m.WorkspacesQrPassCard),
  {
    ssr: false,
    loading: () => <WorkspaceLoadingCard text="Generando pase QR Sitto..." />,
  }
);

type FiltroCategoria = 'TODOS' | WorkspacePublicCategory;

const FILTER_TABS: { id: FiltroCategoria; label: string }[] = [
  { id: 'TODOS', label: 'Todos' },
  { id: 'COWORKINGS', label: 'Coworkings' },
  { id: 'OFICINAS_PRIVADAS', label: 'Oficinas Privadas' },
  { id: 'CAFETERIAS', label: 'Cafeterías' },
  { id: 'OTROS', label: 'Otros' },
];

interface AttendeeDraft {
  mode: 'HANDLE' | 'GUEST';
  handle: string;
  guestName: string;
  guestEmail: string;
}

interface SittoWorkspacesExplorerProps {
  onRequestAuth: () => void;
  onNavigateSection?: (sec: 'RESERVAS_ASIENTOS' | 'WALLET') => void;
  onBalanceChanged?: () => void;
}

function renderCategoryIcon(cat: WorkspacePublicCategory) {
  if (cat === 'CAFETERIAS') return <Coffee className="w-3.5 h-3.5" />;
  if (cat === 'OFICINAS_PRIVADAS') return <Briefcase className="w-3.5 h-3.5" />;
  if (cat === 'OTROS') return <MapPin className="w-3.5 h-3.5" />;
  return <Layers className="w-3.5 h-3.5" />;
}

export function SittoWorkspacesExplorer({
  onRequestAuth,
  onNavigateSection,
  onBalanceChanged,
}: SittoWorkspacesExplorerProps) {
  const { sesionAuthActiva } = useSittoOpsStore();
  const { mensaje, setMensaje } = useWorkspaceFeedback();

  const [categoria, setCategoria] = useState<FiltroCategoria>('TODOS');
  const [busqueda, setBusqueda] = useState('');
  const [soloSinWallet, setSoloSinWallet] = useState(false);
  const [mobileView, setMobileView] = useState<'LISTA' | 'MAPA'>('LISTA');

  const [spaces, setSpaces] = useState<SittoManagedSpaceProfile[]>(
    SITTO_MANAGED_SPACES
  );
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>(
    SITTO_MANAGED_SPACES[0]?.id ?? ''
  );
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);

  const [pgAuthenticated, setPgAuthenticated] = useState(false);
  const [wallets, setWallets] = useState<WalletAccountDto[]>([]);
  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [walkins, setWalkins] = useState<CafeWalkInVisitDto[]>([]);

  // Reserva nominal
  const [showReserveForm, setShowReserveForm] = useState(false);
  const [rsvDate, setRsvDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [rsvStart, setRsvStart] = useState('09:00');
  const [rsvEnd, setRsvEnd] = useState('17:00');
  const [rsvRateType, setRsvRateType] = useState('');
  const [rsvSeats, setRsvSeats] = useState(1);
  const [rsvWalletId, setRsvWalletId] = useState('');
  const [rsvProjectId, setRsvProjectId] = useState('');
  const [attendeesDraft, setAttendeesDraft] = useState<AttendeeDraft[]>([
    { mode: 'HANDLE', handle: '', guestName: '', guestEmail: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const [lastBookingResult, setLastBookingResult] = useState<{
    reservation: SpaceReservationDto;
    issuedPasses: IssuedPassWithPinDto[];
  } | null>(null);

  const syncAll = useCallback(async () => {
    try {
      const catRes = await fetch('/api/v1/workspaces/catalog', {
        cache: 'no-store',
      });
      const catJson = await catRes.json().catch(() => ({}));
      if (catRes.ok && Array.isArray(catJson?.spaces) && catJson.spaces.length > 0) {
        setSpaces(catJson.spaces);
      }
    } catch {
      // Mantiene catálogo base
    }

    try {
      const [walRes, wkRes, projRes] = await Promise.all([
        fetch('/api/v1/workspaces/wallet', {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch('/api/v1/workspaces/walkin', {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch('/api/v1/workspaces/projects', {
          credentials: 'include',
          cache: 'no-store',
        }),
      ]);

      if (walRes.status === 401) {
        setPgAuthenticated(false);
        setWallets([]);
        setWalkins([]);
        setProjects([]);
        return;
      }

      const walData = await walRes.json().catch(() => ({}));
      const wkData = await wkRes.json().catch(() => ({}));
      const projData = await projRes.json().catch(() => ({}));

      if (walRes.ok && walData?.dashboard?.wallets) {
        setPgAuthenticated(true);
        const activeWals = (walData.dashboard.wallets as WalletAccountDto[]).filter(
          (w) => w.status === 'ACTIVE'
        );
        setWallets(activeWals);
        setRsvWalletId((prev) =>
          prev && activeWals.some((w) => w.walletId === prev)
            ? prev
            : activeWals[0]?.walletId ?? ''
        );
      }
      if (wkRes.ok && Array.isArray(wkData?.visits)) {
        setWalkins(wkData.visits);
      }
      if (projRes.ok && Array.isArray(projData?.projects)) {
        setProjects(projData.projects);
      }
    } catch {
      // Silencioso en modo vista previa
    }
  }, []);

  useEffect(() => {
    void syncAll();
  }, [syncAll]);

  const filteredSpaces = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return spaces.filter((s) => {
      if (categoria !== 'TODOS' && s.publicCategory !== categoria) return false;
      if (soloSinWallet && !s.walkInWithoutWallet) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.zone.toLowerCase().includes(q) &&
        !s.address.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [spaces, categoria, soloSinWallet, busqueda]);

  const selectedSpace =
    filteredSpaces.find((s) => s.id === selectedSpaceId) ??
    filteredSpaces[0] ??
    spaces[0];

  useEffect(() => {
    setSelectedPhotoIdx(0);
    if (selectedSpace) {
      const firstPaid =
        selectedSpace.rates.find((r) => r.requiresWallet && r.pricePyg > 0) ??
        selectedSpace.rates[0];
      setRsvRateType(firstPaid?.rateType ?? '');
    }
  }, [selectedSpace]);

  const handleSeatsChange = (rawCount: number) => {
    const safeCount = Math.max(
      1,
      Math.min(selectedSpace?.totalSeats ?? 20, Math.round(rawCount) || 1)
    );
    setRsvSeats(safeCount);
    setAttendeesDraft((prev) => {
      const next = [...prev];
      while (next.length < safeCount) {
        next.push({ mode: 'GUEST', handle: '', guestName: '', guestEmail: '' });
      }
      return next.slice(0, safeCount);
    });
  };

  const activeCafeVisit = useMemo(
    () => walkins.find((v) => v.status === 'CHECKED_IN') ?? null,
    [walkins]
  );

  const selectedPaidRates = useMemo(
    () =>
      (selectedSpace?.rates ?? []).filter(
        (r) => r.requiresWallet && r.pricePyg > 0
      ),
    [selectedSpace]
  );

  const selectedRateObj = useMemo(
    () =>
      selectedPaidRates.find((r) => r.rateType === rsvRateType) ??
      selectedPaidRates[0] ??
      null,
    [selectedPaidRates, rsvRateType]
  );

  const durationHours = useMemo(() => {
    const [sh, sm] = rsvStart.split(':').map(Number);
    const [eh, em] = rsvEnd.split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(eh)) return 1;
    const diff = eh * 60 + em - (sh * 60 + sm);
    return diff > 0 ? Math.max(1, Math.ceil(diff / 60)) : 1;
  }, [rsvStart, rsvEnd]);

  const estimatedCost = useMemo(() => {
    const unit =
      selectedRateObj?.pricePyg ?? selectedSpace?.ratePerPersonPyg ?? 0;
    if (selectedRateObj?.rateType === 'HOUR_ROOM') {
      return unit * durationHours;
    }
    return unit * rsvSeats;
  }, [selectedRateObj, selectedSpace, durationHours, rsvSeats]);

  const ejecutarCheckInCafe = async (space: SittoManagedSpaceProfile) => {
    if (!pgAuthenticated) {
      onRequestAuth();
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/workspaces/walkin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CHECK_IN',
          spaceIdOrCode: space.spaceId || space.code,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.visit) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo registrar el check-in walk-in.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto: `Check-in sin Wallet confirmado en ${space.name} · Pase ${data.visit.passCode}.`,
      });
      await syncAll();
    } finally {
      setSubmitting(false);
    }
  };

  const ejecutarCheckOutCafe = async (visitId: string) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/workspaces/walkin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'CHECK_OUT', visitId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo registrar check-out.',
        });
        return;
      }
      setMensaje({
        tipo: 'ok',
        texto: 'Check-out de cafetería registrado correctamente.',
      });
      await syncAll();
    } finally {
      setSubmitting(false);
    }
  };

  const ejecutarReservaConWallet = async (
    e: React.FormEvent,
    space: SittoManagedSpaceProfile
  ) => {
    e.preventDefault();
    if (!pgAuthenticated) {
      onRequestAuth();
      return;
    }

    // Si es 1 solo puesto y el usuario dejó vacío el input, enviamos [] para auto-nominarse
    const shouldSendAttendees =
      rsvSeats > 1 ||
      attendeesDraft[0]?.handle.trim() !== '' ||
      attendeesDraft[0]?.guestName.trim() !== '';

    const payloadAttendees = shouldSendAttendees
      ? attendeesDraft.map((a) =>
          a.mode === 'HANDLE'
            ? { handle: a.handle.trim() }
            : {
                guestName: a.guestName.trim(),
                guestEmail: a.guestEmail.trim() || undefined,
              }
        )
      : [];

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/workspaces/reservations', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaceIdOrCode: space.spaceId || space.code,
          rateId: selectedRateObj?.rateId,
          rateType: selectedRateObj?.rateType,
          walletId: rsvWalletId,
          projectId: rsvProjectId || null,
          scheduledDate: rsvDate,
          startTime: rsvStart,
          endTime: rsvEnd,
          seatsCount: rsvSeats,
          attendees: payloadAttendees,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.reservation) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo confirmar la reserva.',
        });
        return;
      }
      setLastBookingResult({
        reservation: data.reservation,
        issuedPasses: data.issuedPasses ?? [],
      });
      setShowReserveForm(false);
      setMensaje({
        tipo: 'ok',
        texto: `Reserva ${data.reservation.reservationCode} confirmada y pases QR/PIN emitidos.`,
      });
      await syncAll();
      onBalanceChanged?.();
    } finally {
      setSubmitting(false);
    }
  };

  const activePhotoUrl =
    selectedSpace?.photos?.[selectedPhotoIdx]?.url ??
    selectedSpace?.coverPhotoUrl ??
    '/workspaces/cowork-villa-morra.svg';

  return (
    <div className="space-y-5">
      {/* Encabezado limpio Red Administrada por Sitto */}
      <section className="relative overflow-hidden studio-card rounded-[16px] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 sitto-hero-glow"
        />
        <div className="relative space-y-1.5">
          <h1 className="text-[20px] sm:text-[23px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
            Sitto Workspaces · Espacios en Asunción y Central
          </h1>
          <p className="text-[13px] text-[var(--studio-body)] max-w-2xl">
            Coworkings, Oficinas Privadas, Cafeterías con Check-in sin Wallet y Otros espacios con reservas vía Sitto Wallet.
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              pgAuthenticated || sesionAuthActiva
                ? onNavigateSection?.('WALLET')
                : onRequestAuth()
            }
            className="min-h-[40px] px-3.5 py-2 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Wallet className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span className="tabular-nums">
              {wallets.length > 0
                ? `Sitto Wallet: ${formatearGuaranies(
                    wallets.reduce((sum, w) => sum + w.balanceAvailablePyg, 0)
                  )}`
                : 'Sitto Wallet'}
            </span>
          </button>
        </div>
      </section>

      {/* Banner de Check-in Walk-in Activo */}
      {activeCafeVisit && (
        <div className="p-4 rounded-[16px] bg-[#19210E] border border-[#364720] text-[#DDF38B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-[#B4D927] shrink-0" />
            <div>
              <p className="text-[13px] font-bold">
                Check-in Walk-in activo · Pase <span className="font-mono">{activeCafeVisit.passCode}</span>
              </p>
              <p className="text-[11.5px] text-[#EBF1DC]">
                {activeCafeVisit.spaceName} · {activeCafeVisit.benefitApplied} · Sin Sitto Wallet
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void ejecutarCheckOutCafe(activeCafeVisit.visitId)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-[9px] bg-[#B4D927] hover:opacity-90 text-[#090A0C] text-[12px] font-bold cursor-pointer"
          >
            Registrar Check-out
          </button>
        </div>
      )}

      {/* Pases QR/PIN recién emitidos tras reserva */}
      {lastBookingResult && (
        <div className="studio-card rounded-[16px] border border-[#6E8B14]/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                Reserva <span className="font-mono">{lastBookingResult.reservation.reservationCode}</span> confirmada · Garantía retenida:{' '}
                {formatearGuaranies(lastBookingResult.reservation.totalPyg)}
              </p>
              <p className="text-[11px] text-[var(--studio-muted)]">
                Guarda los PIN de 6 dígitos: por seguridad no vuelven a mostrarse después de cerrar este aviso.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onNavigateSection && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('RESERVAS_ASIENTOS')}
                  className="text-xs font-bold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                >
                  Ir a Mis Check-ins →
                </button>
              )}
              <button
                type="button"
                onClick={() => setLastBookingResult(null)}
                className="text-xs font-semibold text-[var(--studio-muted)] underline cursor-pointer"
              >
                Ocultar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {lastBookingResult.issuedPasses.map((p) => (
              <WorkspacesQrPassCard
                key={p.attendeeId}
                passCode={p.passCode}
                qrPayload={p.qrPayload}
                pin={p.pin}
                guestName={p.guestName}
                spaceName={lastBookingResult.reservation.spaceName}
                scheduleLabel={`${lastBookingResult.reservation.scheduledDate} · ${lastBookingResult.reservation.startTime}–${lastBookingResult.reservation.endTime}`}
                statusLabel="Emitido"
              />
            ))}
          </div>
        </div>
      )}

      <WorkspaceFeedbackBanner
        mensaje={mensaje}
        onClose={() => setMensaje(null)}
      />

      {/* Barra de Búsqueda + 4 Categorías Exactas + Toggle Móvil */}
      <section className="studio-card rounded-[14px] p-3.5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por espacio, barrio o calle en Asunción y Central..."
              aria-label="Buscar espacios en Sitto Workspaces"
              className="w-full pl-9 pr-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSoloSinWallet((v) => !v)}
              aria-pressed={soloSinWallet}
              className={`px-3 py-2 rounded-[9px] border text-[12px] font-bold cursor-pointer transition-colors ${
                soloSinWallet
                  ? 'bg-[#243016] text-[#EBF1DC] border-[#364720]'
                  : 'studio-elevated text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
              }`}
            >
              Walk-in sin Wallet
            </button>

            <div className="inline-flex lg:hidden rounded-[9px] studio-elevated p-0.5">
              <button
                type="button"
                onClick={() => setMobileView('LISTA')}
                aria-pressed={mobileView === 'LISTA'}
                className={`px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  mobileView === 'LISTA'
                    ? 'studio-card text-[var(--studio-ink)]'
                    : 'text-[var(--studio-muted)]'
                }`}
              >
                <ListIcon className="w-3.5 h-3.5" />
                <span>Lista</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileView('MAPA')}
                aria-pressed={mobileView === 'MAPA'}
                className={`px-2.5 py-1.5 rounded-[7px] text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  mobileView === 'MAPA'
                    ? 'studio-card text-[var(--studio-ink)]'
                    : 'text-[var(--studio-muted)]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Mapa</span>
              </button>
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Categorías de espacios Sitto Workspaces"
          className="flex flex-wrap gap-1.5"
        >
          {FILTER_TABS.map((tab) => {
            const active = categoria === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategoria(tab.id)}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-bold border cursor-pointer transition-colors ${
                  active
                    ? 'studio-pill-active'
                    : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Vista Split: Lista de Espacios + Mapa Leaflet y Detalle */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div
          className={`lg:col-span-6 space-y-3 ${
            mobileView === 'MAPA' ? 'hidden lg:block' : ''
          }`}
        >
          {filteredSpaces.length === 0 ? (
            <div className="studio-card rounded-[14px] p-6 text-center space-y-2">
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                Sin espacios para el filtro actual
              </p>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Limpiá la búsqueda o seleccioná otra categoría de la red Sitto.
              </p>
            </div>
          ) : (
            filteredSpaces.map((space) => {
              const selected = selectedSpace?.id === space.id;
              const catMeta = WORKSPACE_CATEGORY_META[space.publicCategory];
              return (
                <button
                  key={space.id}
                  type="button"
                  onClick={() => {
                    setSelectedSpaceId(space.id);
                    setShowReserveForm(false);
                  }}
                  className={`w-full text-left studio-card rounded-[16px] p-4 space-y-3 cursor-pointer transition-colors ${
                    selected
                      ? 'border-[#6E8B14] ring-1 ring-[#6E8B14]/40'
                      : 'hover:border-[var(--studio-border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={space.coverPhotoUrl}
                        alt={space.name}
                        className="w-20 h-14 rounded-[10px] object-cover border border-[var(--studio-border)] shrink-0 hidden sm:block"
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                            {renderCategoryIcon(space.publicCategory)}
                            <span>{catMeta.label}</span>
                          </span>
                          <span className="text-[11px] text-[var(--studio-muted)] font-medium">
                            {space.zone}
                          </span>
                        </div>
                        <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] truncate">
                          {space.name}
                        </h2>
                        <p className="text-[12px] text-[var(--studio-muted)] truncate">
                          {space.address}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="px-2.5 py-1 rounded-[7px] bg-[#243016] text-[#EBF1DC] border border-[#364720] text-[11px] font-mono font-bold tabular-nums inline-block">
                        {space.availableSeats} libres
                      </span>
                      <p className="text-[11px] text-[var(--studio-muted)] mt-1 tabular-nums">
                        {space.hoursLabel} · {space.rates.length} tarifas
                      </p>
                    </div>
                  </div>

                  <p className="text-[12.5px] text-[var(--studio-body)]">
                    {space.benefitSummary}
                  </p>

                  <div className="pt-2 border-t border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                    <span className="inline-flex items-center gap-1 text-[var(--studio-muted)]">
                      <Wifi className="w-3.5 h-3.5 text-[#495F08] dark:text-[#6E8B14]" />
                      <span className="font-mono tabular-nums">{space.wifiMbps} Mbps</span>
                      <span>·</span>
                      <ShieldCheck className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                      <span>Red Sitto</span>
                    </span>
                    <span className="font-bold text-[var(--studio-ink)] tabular-nums">
                      {space.walkInWithoutWallet
                        ? `Walk-in sin Wallet · Reserva ${formatearGuaranies(
                            space.ratePerPersonPyg
                          )}`
                        : `Reserva Wallet · ${formatearGuaranies(
                            space.ratePerPersonPyg
                          )}/p`}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Columna Mapa Leaflet + Detalle, Fotos, Tarifas y Reserva Nominal */}
        <div
          className={`lg:col-span-6 space-y-4 lg:sticky lg:top-[76px] ${
            mobileView === 'LISTA' ? 'hidden lg:block' : ''
          }`}
        >
          <SittoWorkspacesMap
            spaces={filteredSpaces}
            selectedSpaceId={selectedSpace?.id ?? null}
            onSelectSpace={(id) => {
              setSelectedSpaceId(id);
              setShowReserveForm(false);
            }}
          />

          {selectedSpace && (
            <section
              aria-label={`Detalle de ${selectedSpace.name}`}
              className="studio-card rounded-[16px] p-5 space-y-4"
            >
              {/* Foto principal + mini galería */}
              <div className="space-y-2">
                <div className="relative overflow-hidden rounded-[14px] border border-[var(--studio-border)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activePhotoUrl}
                    alt={selectedSpace.name}
                    className="w-full h-44 object-cover"
                  />
                  <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-[7px] bg-[#090A0C]/80 backdrop-blur-sm text-[#F4F5F7] font-mono text-[10.5px] font-semibold tabular-nums">
                    {selectedSpace.zone} · {selectedSpace.geoCoords.lat.toFixed(4)}, {selectedSpace.geoCoords.lng.toFixed(4)}
                  </span>
                </div>
                {selectedSpace.photos.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {selectedSpace.photos.map((ph, idx) => (
                      <button
                        key={`${ph.url}-${idx}`}
                        type="button"
                        onClick={() => setSelectedPhotoIdx(idx)}
                        className={`rounded-lg overflow-hidden border transition ${
                          idx === selectedPhotoIdx
                            ? 'border-[#6E8B14] ring-1 ring-[#6E8B14]'
                            : 'border-[var(--studio-border)] opacity-75 hover:opacity-100'
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={ph.url}
                          alt={ph.caption}
                          className="h-10 w-16 object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--studio-ink)]">
                      {selectedSpace.name}
                    </h2>
                    <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                      {WORKSPACE_CATEGORY_META[selectedSpace.publicCategory].label}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[var(--studio-muted)] mt-0.5">
                    {selectedSpace.address} · {selectedSpace.zone} ·{' '}
                    <span className="font-mono tabular-nums">
                      ({selectedSpace.geoCoords.lat.toFixed(4)},{' '}
                      {selectedSpace.geoCoords.lng.toFixed(4)})
                    </span>
                  </p>
                </div>

                <span className="font-mono text-[12px] font-bold text-[#495F08] dark:text-[#6E8B14] tabular-nums shrink-0 inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{selectedSpace.hoursLabel}</span>
                </span>
              </div>

              {/* Tarifas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {selectedSpace.rates.map((r, idx) => (
                  <div
                    key={`${r.rateType}-${idx}`}
                    className="studio-elevated rounded-xl border border-[var(--studio-border)] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-[var(--studio-ink)] truncate">
                      {r.label}
                    </span>
                    <span className="font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums shrink-0">
                      {r.requiresWallet
                        ? formatearGuaranies(r.pricePyg)
                        : 'Sin Wallet'}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {selectedSpace.amenities.map((amen) => (
                  <span
                    key={amen}
                    className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11.5px] font-medium text-[var(--studio-body)]"
                  >
                    {amen}
                  </span>
                ))}
              </div>

              <div className="p-3.5 rounded-[12px] studio-elevated space-y-1 text-[12px]">
                <p className="font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                  <span>
                    Capacidad: {selectedSpace.availableSeats} disponibles de{' '}
                    {selectedSpace.totalSeats} lugares
                  </span>
                </p>
                <p className="text-[var(--studio-body)]">
                  {selectedSpace.walkInWithoutWallet
                    ? 'Cafetería walk-in: activá tu visita con Check-in sin Wallet. Si preferís mesa reservada con anticipación, reservá con Sitto Wallet.'
                    : `Este espacio requiere reserva con créditos Sitto Wallet (${formatearGuaranies(
                        selectedSpace.ratePerPersonPyg
                      )} por persona).`}
                </p>
              </div>

              {!pgAuthenticated ? (
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onRequestAuth}
                    className="flex-1 min-h-[40px] px-4 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold cursor-pointer transition-colors"
                  >
                    Iniciar sesión para hacer check-in o reservar
                  </button>
                  <Link
                    href="/acceso?producto=workspaces&tab=registro"
                    className="min-h-[40px] inline-flex items-center px-4 py-2.5 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12.5px] font-semibold"
                  >
                    Crear cuenta
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {selectedSpace.walkInWithoutWallet && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void ejecutarCheckInCafe(selectedSpace)}
                        className="flex-1 min-h-[40px] px-4 py-2.5 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[13px] font-bold cursor-pointer inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                      >
                        <Coffee className="w-4 h-4" />
                        <span>Check-in inmediato (Sin Wallet)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowReserveForm((v) => !v)}
                      className="flex-1 min-h-[40px] px-4 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <CalendarCheck className="w-4 h-4" />
                      <span>
                        {showReserveForm
                          ? 'Ocultar formulario'
                          : 'Reservar con Sitto Wallet'}
                      </span>
                    </button>
                  </div>

                  {showReserveForm && (
                    <form
                      onSubmit={(e) =>
                        void ejecutarReservaConWallet(e, selectedSpace)
                      }
                      className="p-4 rounded-[12px] studio-elevated space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                            Tarifa / modalidad
                          </label>
                          <select
                            value={selectedRateObj?.rateType ?? ''}
                            onChange={(e) => setRsvRateType(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)]"
                          >
                            {selectedPaidRates.map((r) => (
                              <option key={r.rateType} value={r.rateType}>
                                {r.label} ({formatearGuaranies(r.pricePyg)})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                            Proyecto (opcional)
                          </label>
                          <select
                            value={rsvProjectId}
                            onChange={(e) => setRsvProjectId(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)]"
                          >
                            <option value="">Sin proyecto vinculado</option>
                            {projects.map((p) => (
                              <option key={p.projectId} value={p.projectId}>
                                [{p.code}] {p.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                            Fecha
                          </label>
                          <input
                            type="date"
                            value={rsvDate}
                            onChange={(e) => setRsvDate(e.target.value)}
                            required
                            className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                            Entrada
                          </label>
                          <input
                            type="time"
                            value={rsvStart}
                            onChange={(e) => setRsvStart(e.target.value)}
                            required
                            className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                            Salida
                          </label>
                          <input
                            type="time"
                            value={rsvEnd}
                            onChange={(e) => setRsvEnd(e.target.value)}
                            required
                            className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                            Personas
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={selectedSpace.totalSeats}
                            value={rsvSeats}
                            onChange={(e) =>
                              handleSeatsChange(Number(e.target.value))
                            }
                            required
                            className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] tabular-nums"
                          />
                        </div>
                      </div>

                      {/* Asistentes Nominales */}
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-[var(--studio-muted)]">
                          Asistentes Nominales ({rsvSeats})
                          {rsvSeats === 1
                            ? ' (deja vacío para asignarte a ti)'
                            : ''}
                        </p>
                        {attendeesDraft.map((att, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                          >
                            <select
                              aria-label={`Tipo asistente ${idx + 1}`}
                              value={att.mode}
                              onChange={(e) =>
                                setAttendeesDraft((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          mode: e.target.value as
                                            | 'HANDLE'
                                            | 'GUEST',
                                        }
                                      : item
                                  )
                                )
                              }
                              className="sm:col-span-4 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1.5 text-[11px] text-[var(--studio-ink)]"
                            >
                              <option value="HANDLE">Usuario Sitto ID</option>
                              <option value="GUEST">Invitado externo</option>
                            </select>

                            {att.mode === 'HANDLE' ? (
                              <input
                                type="text"
                                value={att.handle}
                                onChange={(e) =>
                                  setAttendeesDraft((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, handle: e.target.value }
                                        : item
                                    )
                                  )
                                }
                                placeholder={
                                  idx === 0 && rsvSeats === 1
                                    ? 'Opcional (@handle o tuyo)'
                                    : '@handle Sitto ID'
                                }
                                className="sm:col-span-8 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-[11px] text-[var(--studio-ink)]"
                              />
                            ) : (
                              <>
                                <input
                                  type="text"
                                  required={rsvSeats > 1}
                                  value={att.guestName}
                                  onChange={(e) =>
                                    setAttendeesDraft((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              guestName: e.target.value,
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  placeholder="Nombre completo"
                                  className="sm:col-span-4 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-[11px] text-[var(--studio-ink)]"
                                />
                                <input
                                  type="email"
                                  value={att.guestEmail}
                                  onChange={(e) =>
                                    setAttendeesDraft((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              guestEmail: e.target.value,
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  placeholder="Correo (opc.)"
                                  className="sm:col-span-4 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-[11px] text-[var(--studio-ink)]"
                                />
                              </>
                            )}
                          </div>
                        ))}
                      </div>

                      {wallets.length === 0 ? (
                        <div className="p-3 rounded-[9px] studio-card flex flex-wrap items-center justify-between gap-2 text-[12px]">
                          <span className="text-[var(--studio-body)]">
                            Necesitás una Sitto Wallet con créditos disponibles para confirmar esta reserva.
                          </span>
                          {onNavigateSection && (
                            <button
                              type="button"
                              onClick={() => onNavigateSection('WALLET')}
                              className="px-3 py-1.5 rounded-[8px] bg-[#6E8B14] text-white font-bold cursor-pointer"
                            >
                              Ir a Sitto Wallet
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                              Billetera Sitto Wallet
                            </label>
                            <select
                              value={rsvWalletId}
                              onChange={(e) => setRsvWalletId(e.target.value)}
                              className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)]"
                            >
                              {wallets.map((w) => (
                                <option key={w.walletId} value={w.walletId}>
                                  {w.label} (Disponible:{' '}
                                  {formatearGuaranies(w.balanceAvailablePyg)})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-[12.5px] font-bold text-[var(--studio-ink)] tabular-nums">
                              Garantía a retener: {formatearGuaranies(estimatedCost)}
                            </span>
                            <button
                              type="submit"
                              disabled={submitting}
                              className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Confirmar Reserva
                            </button>
                          </div>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
