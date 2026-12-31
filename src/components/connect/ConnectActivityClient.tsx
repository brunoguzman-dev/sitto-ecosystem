'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  Filter,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  computeClientListingUsageCounts,
  filterAllyActivities,
  filterAndSortClientActivities,
  type ConnectAllyActivityStatusFilter,
  type ConnectClientActivitySort,
  type ConnectClientActivityStatusFilter,
} from '@/components/connect/connect-ui-helpers';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import {
  formatConnectPrice,
  type ConnectActivityOverviewDto,
  type ConnectConfirmationStatus,
  type ConnectContactChannel,
  type ConnectListingKind,
} from '@/modules/connect/connect-domain';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

type ActivityTab = 'CLIENT' | 'ALLY';

const CONFIRMATION_BADGE: Record<
  ConnectConfirmationStatus,
  { label: string; cls: string }
> = {
  PENDING_ALLY: {
    label: 'Esperando confirmación del aliado',
    cls: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  VERIFIED: {
    label: 'Uso verificado',
    cls: 'border-[#6E8B14]/40 bg-[#6E8B14]/15 text-[#6E8B14] dark:text-[#B4D927]',
  },
  EXPIRED: {
    label: 'Ventana de 7 días expirada',
    cls: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300',
  },
};

export function ConnectActivityClient() {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [tab, setTab] = useState<ActivityTab>('CLIENT');
  const [overview, setOverview] = useState<ConnectActivityOverviewDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const [ratingDrafts, setRatingDrafts] = useState<Record<string, number>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});

  // Filtros y segmentación de Mi Actividad (Cliente y Aliado)
  const [clientStatusFilter, setClientStatusFilter] =
    useState<ConnectClientActivityStatusFilter>('ALL');
  const [clientKindFilter, setClientKindFilter] =
    useState<'ALL' | ConnectListingKind>('ALL');
  const [clientChannelFilter, setClientChannelFilter] =
    useState<'ALL' | ConnectContactChannel>('ALL');
  const [clientSearch, setClientSearch] = useState('');
  const [clientSort, setClientSort] = useState<ConnectClientActivitySort>('RECENT');

  const [clientFiltersOpen, setClientFiltersOpen] = useState(false);

  const [allyStatusFilter, setAllyStatusFilter] =
    useState<ConnectAllyActivityStatusFilter>('ALL');
  const [allyKindFilter, setAllyKindFilter] =
    useState<'ALL' | ConnectListingKind>('ALL');
  const [allySearch, setAllySearch] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/connect/activity', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        overview?: ConnectActivityOverviewDto;
      };
      if (res.status === 401) {
        setAuthRequired(true);
        setOverview(null);
        return;
      }
      if (!res.ok || !json.ok || !json.overview) {
        throw new Error(json.error ?? 'No se pudo cargar tu actividad.');
      }
      setAuthRequired(false);
      setOverview(json.overview);

      const nextRatings: Record<string, number> = {};
      const nextComments: Record<string, string> = {};
      for (const item of json.overview.clientItems) {
        if (item.confirmation) {
          nextRatings[item.confirmation.confirmationId] =
            item.review?.rating ?? 0;
          nextComments[item.confirmation.confirmationId] =
            item.review?.comment ?? '';
        }
      }
      setRatingDrafts((prev) => ({ ...nextRatings, ...prev }));
      setCommentDrafts((prev) => ({ ...nextComments, ...prev }));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Error inesperado al cargar tu actividad en Sitto Connect.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void asegurarRehidratacionSitto()
      .then(() => sincronizarSesionServidorSiAplica(false))
      .then(() => {
        if (active) {
          void loadOverview();
        }
      });
    return () => {
      active = false;
    };
  }, [loadOverview]);

  const handleConfirmClient = async (contactEventId: string) => {
    setPendingId(contactEventId);
    try {
      const res = await fetch('/api/v1/connect/activity/confirm-client', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactEventId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        confirmation?: { alreadyConfirmed?: boolean };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'No se pudo registrar tu confirmación.');
      }
      emitSittoToast({
        nivel: 'success',
        titulo: json.confirmation?.alreadyConfirmed
          ? 'Confirmación ya registrada'
          : 'Uso confirmado',
        mensaje:
          'El aliado dispone de 7 días para validar la atención desde su cuenta Sitto ID.',
      });
      await loadOverview();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al confirmar uso',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setPendingId(null);
    }
  };

  const handleSubmitReview = async (confirmationId: string) => {
    const rating = ratingDrafts[confirmationId] ?? 0;
    if (rating < 1 || rating > 5) {
      emitSittoToast({
        nivel: 'warning',
        titulo: 'Elegí una puntuación',
        mensaje: 'Tocá entre 1 y 5 estrellas antes de guardar tu reseña.',
      });
      return;
    }
    setPendingId(`review:${confirmationId}`);
    try {
      const comment = commentDrafts[confirmationId] ?? '';
      const res = await fetch('/api/v1/connect/activity/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationId, rating, comment }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        review?: { isPublic: boolean };
      };
      if (!res.ok || !json.ok || !json.review) {
        throw new Error(json.error ?? 'No se pudo guardar la reseña.');
      }
      emitSittoToast({
        nivel: 'success',
        titulo: json.review.isPublic
          ? 'Reseña publicada'
          : 'Reseña guardada (en cola)',
        mensaje: json.review.isPublic
          ? 'Tu valoración ya es visible en la ficha de la oferta.'
          : 'Se publicará automáticamente cuando el aliado confirme la atención.',
      });
      await loadOverview();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo guardar tu calificación',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setPendingId(null);
    }
  };

  const handleConfirmAlly = async (confirmationId: string) => {
    setPendingId(confirmationId);
    try {
      const res = await fetch('/api/v1/connect/activity/confirm-ally', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmationId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        confirmation?: { publishedReview?: boolean; alreadyVerified?: boolean };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'No se pudo confirmar la atención.');
      }
      emitSittoToast({
        nivel: 'success',
        titulo: json.confirmation?.alreadyVerified
          ? 'Atención ya verificada'
          : 'Atención confirmada',
        mensaje: json.confirmation?.publishedReview
          ? 'Atención validada y reseña del cliente publicada.'
          : 'Confirmación validada y score de oferta actualizado.',
      });
      await loadOverview();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al confirmar atención',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setPendingId(null);
    }
  };

  const clientItems = useMemo(
    () => overview?.clientItems ?? [],
    [overview?.clientItems]
  );
  const allyItems = useMemo(
    () => overview?.allyItems ?? [],
    [overview?.allyItems]
  );

  const clientUsageCounts = useMemo(
    () => computeClientListingUsageCounts(clientItems),
    [clientItems]
  );

  const clientFilterCounts = useMemo(() => {
    const confirmed = clientItems.filter(
      (i) => i.confirmation?.status === 'VERIFIED'
    ).length;
    const pending = clientItems.filter(
      (i) => !i.confirmation || i.confirmation.status === 'PENDING_ALLY'
    ).length;
    const consultedOnly = clientItems.filter((i) => !i.confirmation).length;
    const hasRepeated = clientItems.some(
      (i) => (clientUsageCounts.get(i.listingId)?.contactsCount ?? 0) >= 2
    );
    const mostUsed = hasRepeated
      ? clientItems.filter(
          (i) => (clientUsageCounts.get(i.listingId)?.contactsCount ?? 0) >= 2
        ).length
      : confirmed;
    return {
      all: clientItems.length,
      confirmed,
      pending,
      consultedOnly,
      mostUsed,
    };
  }, [clientItems, clientUsageCounts]);

  const filteredClientItems = useMemo(
    () =>
      filterAndSortClientActivities(clientItems, {
        statusFilter: clientStatusFilter,
        kindFilter: clientKindFilter,
        channelFilter: clientChannelFilter,
        search: clientSearch,
        sort: clientSort,
      }),
    [
      clientItems,
      clientStatusFilter,
      clientKindFilter,
      clientChannelFilter,
      clientSearch,
      clientSort,
    ]
  );

  const allyFilterCounts = useMemo(
    () => ({
      all: allyItems.length,
      pending: allyItems.filter((i) => i.status === 'PENDING_ALLY').length,
      verified: allyItems.filter((i) => i.status === 'VERIFIED').length,
      expired: allyItems.filter((i) => i.status === 'EXPIRED').length,
    }),
    [allyItems]
  );

  const filteredAllyItems = useMemo(
    () =>
      filterAllyActivities(allyItems, {
        statusFilter: allyStatusFilter,
        kindFilter: allyKindFilter,
        search: allySearch,
      }),
    [allyItems, allyStatusFilter, allyKindFilter, allySearch]
  );

  const hasActiveClientFilters =
    clientStatusFilter !== 'ALL' ||
    clientKindFilter !== 'ALL' ||
    clientChannelFilter !== 'ALL' ||
    Boolean(clientSearch.trim()) ||
    clientSort !== 'RECENT';

  const resetClientFilters = () => {
    setClientStatusFilter('ALL');
    setClientKindFilter('ALL');
    setClientChannelFilter('ALL');
    setClientSearch('');
    setClientSort('RECENT');
  };

  const navGroups: StudioNavGroup[] = [
    {
      title: 'Mi Actividad Sitto Connect',
      items: [
        {
          id: 'act-client',
          label: 'Mis solicitudes',
          active: tab === 'CLIENT',
          onClick: () => setTab('CLIENT'),
          badge: overview?.counts.totalContacts ?? 0,
          icon: <Activity className="w-4 h-4" />,
        },
        {
          id: 'act-ally',
          label: 'Bandeja de Aliado',
          active: tab === 'ALLY',
          onClick: () => setTab('ALLY'),
          badge: overview?.counts.allyPendingInbox ?? 0,
          icon: <ShieldCheck className="w-4 h-4" />,
        },
      ],
    },
    {
      title: 'Explorar Catálogo',
      items: [
        {
          id: 'act-back-catalog',
          label: 'Volver al catálogo',
          href: '/connect',
          icon: <Compass className="w-4 h-4" />,
        },
        {
          id: 'act-services',
          label: 'Servicios Profesionales',
          href: '/connect?kind=SERVICE',
          icon: <Briefcase className="w-4 h-4" />,
        },
        {
          id: 'act-spaces',
          label: 'Espacios Privados',
          href: '/connect?kind=SPACE',
          icon: <Building2 className="w-4 h-4" />,
        },
      ],
    },
  ];

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'mob-act-catalog',
      label: 'Catálogo',
      href: '/connect',
      icon: <ArrowLeft className="w-4 h-4" />,
    },
    {
      id: 'mob-act-client',
      label: 'Solicitudes',
      active: tab === 'CLIENT',
      onClick: () => setTab('CLIENT'),
      icon: <Activity className="w-4 h-4" />,
    },
    {
      id: 'mob-act-ally',
      label: 'Aliado',
      active: tab === 'ALLY',
      onClick: () => setTab('ALLY'),
      icon: <ShieldCheck className="w-4 h-4" />,
    },
  ];

  return (
    <StudioAppShell
      product="CONNECT"
      breadcrumbCurrent="Mi Actividad"
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      disableCommandPalette
      headerActions={
        !authRequired ? (
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        ) : (
          <Link
            href="/acceso?next=%2Fconnect%2Factividad"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
          >
            <span>Iniciar sesión</span>
          </Link>
        )
      }
    >
      <div className="space-y-5">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-[var(--studio-border)]">
          <div>
            <h1 className="sitto-h1 text-[var(--studio-ink)]">
              Mi actividad
            </h1>
            <p className="sitto-body text-[var(--studio-body)] mt-1 max-w-2xl">
              Seguí tus contactos, confirmá atenciones y calificá aliados.
            </p>
          </div>
          <Link
            href="/connect"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E8B14] dark:text-[#B4D927] hover:underline shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Explorar catálogo</span>
          </Link>
        </header>

        {authRequired || (!loading && !sesionAuthActiva && !overview) ? (
          <section className="max-w-lg mx-auto rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-[#6E8B14] shrink-0 mt-0.5" />
              <div>
                <h2 className="sitto-h2 text-[var(--studio-ink)]">
                  Iniciá sesión con tu Sitto ID
                </h2>
                <p className="text-xs text-[var(--studio-body)] mt-1">
                  Necesitás estar autenticado para consultar tu historial de contactos, confirmar usos, calificar ofertas o validar atenciones como aliado.
                </p>
              </div>
            </div>
            <Link
              href="/acceso?next=%2Fconnect%2Factividad"
              className="w-full inline-flex items-center justify-center rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-4 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              Iniciar sesión
            </Link>
          </section>
        ) : loading && !overview ? (
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center text-xs text-[var(--studio-muted)]">
            Cargando historial de actividad...
          </div>
        ) : errorMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="px-3 py-1.5 rounded-lg border border-current font-semibold"
            >
              Reintentar
            </button>
          </div>
        ) : overview ? (
          <>
            {/* KPI Strip compacto */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 sm:p-3.5">
                <p className="text-[11px] text-[var(--studio-muted)] truncate">
                  Contactos realizados
                </p>
                <p className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--studio-ink)] tabular-nums mt-0.5">
                  {overview.counts.totalContacts}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 sm:p-3.5">
                <p className="text-[11px] text-[var(--studio-muted)] truncate">
                  Pendientes del aliado
                </p>
                <p className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--studio-ink)] tabular-nums mt-0.5">
                  {overview.counts.pendingAllyConfirmations}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 sm:p-3.5">
                <p className="text-[11px] text-[var(--studio-muted)] truncate">
                  Usos verificados
                </p>
                <p className="text-xl sm:text-2xl font-bold tracking-tight text-[#495F08] dark:text-[#B4D927] tabular-nums mt-0.5">
                  {overview.counts.verifiedClientUses}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 sm:p-3.5">
                <p className="text-[11px] text-[var(--studio-muted)] truncate">
                  Bandeja de aliado
                </p>
                <p className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--studio-ink)] tabular-nums mt-0.5">
                  {overview.counts.allyPendingInbox}
                </p>
              </div>
            </section>

            {/* Control segmentado limpio (oculta Bandeja de Aliado si la cuenta no posee perfiles de aliado) */}
            {overview.ownedAllies.length > 0 && (
              <div className="grid grid-cols-2 sm:inline-grid sm:grid-cols-2 gap-1 p-1 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                <button
                  type="button"
                  onClick={() => setTab('CLIENT')}
                  className={`sitto-motion-btn min-h-[40px] px-3 sm:px-4 py-2 rounded-lg text-xs font-semibold tabular-nums cursor-pointer text-center ${
                    tab === 'CLIENT'
                      ? 'bg-[#6E8B14] text-white dark:bg-[#B4D927] dark:text-zinc-950'
                      : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  Mis solicitudes ({overview.clientItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('ALLY')}
                  className={`sitto-motion-btn min-h-[40px] px-3 sm:px-4 py-2 rounded-lg text-xs font-semibold tabular-nums cursor-pointer text-center ${
                    tab === 'ALLY'
                      ? 'bg-[#6E8B14] text-white dark:bg-[#B4D927] dark:text-zinc-950'
                      : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  Bandeja de Aliado ({overview.counts.allyPendingInbox})
                </button>
              </div>
            )}

            {/* Vista Cliente */}
            {tab === 'CLIENT' && (
              <section className="space-y-3">
                {overview.clientItems.length === 0 ? (
                  <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center space-y-2.5">
                    <Compass className="w-7 h-7 text-[var(--studio-muted)] mx-auto" />
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      Todavía no registraste contactos en Sitto Connect
                    </h2>
                    <p className="text-xs text-[var(--studio-muted)] max-w-md mx-auto">
                      Cuando contactes un servicio o espacio por WhatsApp o Correo, aparecerá acá para confirmar su uso y calificar al aliado.
                    </p>
                    <Link
                      href="/connect"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-4 py-2 text-xs font-semibold text-white"
                    >
                      Explorar ofertas
                    </Link>
                  </div>
                ) : (
                  <>
                    {/* Controles de segmentación y filtrado responsivos */}
                    <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 sm:p-3.5 space-y-2.5">
                      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] pb-0.5">
                        {(
                          [
                            {
                              id: 'ALL' as const,
                              label: 'Todas',
                              count: clientFilterCounts.all,
                            },
                            {
                              id: 'CONFIRMED' as const,
                              label: 'Confirmadas',
                              count: clientFilterCounts.confirmed,
                            },
                            {
                              id: 'PENDING' as const,
                              label: 'Por confirmarse',
                              count: clientFilterCounts.pending,
                            },
                            {
                              id: 'CONSULTED_ONLY' as const,
                              label: 'Solo consultados',
                              count: clientFilterCounts.consultedOnly,
                            },
                            {
                              id: 'MOST_USED' as const,
                              label: 'Más usados',
                              count: clientFilterCounts.mostUsed,
                            },
                          ] as const
                        ).map((chip) => {
                          const active = clientStatusFilter === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setClientStatusFilter(chip.id)}
                              className={`sitto-motion-btn shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer ${
                                active
                                  ? 'border-[#6E8B14] bg-[#6E8B14]/15 text-[#495F08] dark:text-[#B4D927]'
                                  : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                              }`}
                            >
                              <span>{chip.label}</span>
                              <span className="text-[10.5px] opacity-80">
                                ({chip.count})
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <div className="relative flex-1 min-w-0">
                            <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="search"
                              aria-label="Buscar en mis solicitudes"
                              value={clientSearch}
                              onChange={(e) => setClientSearch(e.target.value)}
                              placeholder="Buscar oferta, aliado, rubro o código..."
                              className="w-full h-9 pl-8 pr-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => setClientFiltersOpen((prev) => !prev)}
                            aria-expanded={clientFiltersOpen}
                            className={`sm:hidden shrink-0 h-9 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                              clientFiltersOpen ||
                              clientKindFilter !== 'ALL' ||
                              clientChannelFilter !== 'ALL' ||
                              clientSort !== 'RECENT'
                                ? 'border-[#6E8B14] bg-[#6E8B14]/10 text-[#495F08] dark:text-[#B4D927]'
                                : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)]'
                            }`}
                          >
                            <Filter className="w-3.5 h-3.5" />
                            <span>Filtros</span>
                          </button>
                        </div>

                        <div
                          className={`${
                            clientFiltersOpen ? 'grid' : 'hidden sm:flex'
                          } grid-cols-2 sm:flex-row sm:items-center gap-2 shrink-0`}
                        >
                          <select
                            aria-label="Filtrar por categoría"
                            value={clientKindFilter}
                            onChange={(e) =>
                              setClientKindFilter(
                                e.target.value as 'ALL' | ConnectListingKind
                              )
                            }
                            className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          >
                            <option value="ALL">Todos los tipos</option>
                            <option value="SERVICE">Solo Servicios</option>
                            <option value="SPACE">Solo Espacios</option>
                          </select>

                          <select
                            aria-label="Filtrar por canal"
                            value={clientChannelFilter}
                            onChange={(e) =>
                              setClientChannelFilter(
                                e.target.value as 'ALL' | ConnectContactChannel
                              )
                            }
                            className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          >
                            <option value="ALL">Todos los canales</option>
                            <option value="WHATSAPP">WhatsApp</option>
                            <option value="EMAIL">Correo</option>
                          </select>

                          <select
                            aria-label="Ordenar actividad"
                            value={clientSort}
                            onChange={(e) =>
                              setClientSort(
                                e.target.value as ConnectClientActivitySort
                              )
                            }
                            className="col-span-2 sm:col-span-1 h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          >
                            <option value="RECENT">Más recientes</option>
                            <option value="MOST_USED">Más usados primero</option>
                            <option value="PENDING_FIRST">Pendientes primero</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {filteredClientItems.length === 0 ? (
                      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-7 text-center space-y-2.5">
                        <Filter className="w-6 h-6 text-[var(--studio-muted)] mx-auto" />
                        <p className="text-xs font-semibold text-[var(--studio-ink)]">
                          No hay operaciones que coincidan con estos filtros
                        </p>
                        {hasActiveClientFilters && (
                          <button
                            type="button"
                            onClick={resetClientFilters}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
                          >
                            Limpiar filtros
                          </button>
                        )}
                      </div>
                    ) : (
                      filteredClientItems.map((item) => {
                        const conf = item.confirmation;
                        const badge = conf ? CONFIRMATION_BADGE[conf.status] : null;
                        const usageStats = clientUsageCounts.get(item.listingId);
                        const currentRating = conf
                          ? ratingDrafts[conf.confirmationId] ?? item.review?.rating ?? 5
                          : 5;
                        const currentComment = conf
                          ? commentDrafts[conf.confirmationId] ??
                            item.review?.comment ??
                            ''
                          : '';

                        return (
                          <article
                            key={item.contactEventId}
                            className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4"
                          >
                            {/* Fila superior: Referencia + Estado */}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold px-2 py-0.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)] tabular-nums">
                                  {item.attributionCode}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[var(--studio-muted)] font-medium">
                                  {item.channel === 'WHATSAPP' ? (
                                    <MessageCircle className="w-3 h-3 text-[#6E8B14] dark:text-[#B4D927]" />
                                  ) : (
                                    <Mail className="w-3 h-3 text-[#6E8B14] dark:text-[#B4D927]" />
                                  )}
                                  {item.channel === 'WHATSAPP' ? 'WhatsApp' : 'Correo'}
                                </span>
                                <span className="text-[var(--studio-muted)] tabular-nums">
                                  {new Date(item.contactedAt).toLocaleDateString('es-PY', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                  })}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {badge ? (
                                  <span
                                    className={`px-2.5 py-0.5 rounded-full border font-semibold ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-muted)] font-medium">
                                    Solo consultado
                                  </span>
                                )}
                                {usageStats && usageStats.contactsCount >= 2 && (
                                  <span className="px-2.5 py-0.5 rounded-full border border-[#6E8B14]/35 bg-[#6E8B14]/10 text-[#495F08] dark:text-[#B4D927] font-semibold tabular-nums">
                                    {usageStats.verifiedCount > 0
                                      ? `${usageStats.verifiedCount} uso(s)`
                                      : `${usageStats.contactsCount} consultas`}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Contenido principal: Oferta + Aliado + Precio + Acciones */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                              <div className="min-w-0 space-y-1.5">
                                <h2 className="text-base font-bold tracking-[-0.02em] text-[var(--studio-ink)] leading-snug">
                                  <Link
                                    href={`/connect/${encodeURIComponent(item.listingSlug)}`}
                                    className="hover:underline"
                                  >
                                    {item.listingTitle}
                                  </Link>
                                </h2>

                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--studio-body)]">
                                  <span className="inline-flex items-center gap-1 font-medium text-[var(--studio-ink)]">
                                    {item.allyVerifiedBadge && (
                                      <BadgeCheck className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />
                                    )}
                                    <span>{item.allyDisplayName}</span>
                                  </span>
                                  <span className="text-[var(--studio-border-strong)]" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="text-[var(--studio-muted)]">
                                    {item.natureLabel}
                                  </span>
                                  <span className="text-[var(--studio-border-strong)]" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="font-bold text-[var(--studio-ink)] tabular-nums">
                                    {formatConnectPrice(
                                      item.priceAmount,
                                      item.currency,
                                      item.priceUnit
                                    )}
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {!conf && (
                                  <button
                                    type="button"
                                    disabled={pendingId === item.contactEventId}
                                    onClick={() =>
                                      void handleConfirmClient(item.contactEventId)
                                    }
                                    className="sitto-motion-btn inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] disabled:opacity-60 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white dark:text-zinc-950 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>
                                      {pendingId === item.contactEventId
                                        ? 'Confirmando...'
                                        : 'Confirmar uso efectivo'}
                                    </span>
                                  </button>
                                )}

                                {item.canRequestAgain ? (
                                  <Link
                                    href={`/connect/${encodeURIComponent(item.listingSlug)}`}
                                    className="sitto-motion-btn inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] px-3 py-2 min-h-[38px] text-xs font-semibold text-[var(--studio-ink)]"
                                  >
                                    <span>Volver a contactar</span>
                                    <ExternalLink className="w-3 h-3 text-[var(--studio-muted)]" />
                                  </Link>
                                ) : (
                                  <span className="text-[11px] text-[var(--studio-muted)]">
                                    Oferta no disponible actualmente
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Bloque de Reseña post-confirmación del cliente */}
                            {conf && conf.status !== 'EXPIRED' && (
                              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[var(--studio-ink)]">
                                    Calificación de atención
                                  </span>
                                  <span className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                                    {conf.status === 'VERIFIED'
                                      ? 'Verificada · Visible en ficha'
                                      : `Se publica al confirmar el aliado · vence ${new Date(
                                          conf.expiresAt
                                        ).toLocaleDateString('es-PY', {
                                          day: 'numeric',
                                          month: 'short',
                                          year: 'numeric',
                                        })}`}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <div
                                    role="group"
                                    aria-label="Puntuación de 1 a 5 estrellas"
                                    className="inline-flex items-center gap-1"
                                  >
                                    {[1, 2, 3, 4, 5].map((star) => (
                                      <button
                                        key={star}
                                        type="button"
                                        aria-pressed={star <= currentRating}
                                        onClick={() =>
                                          setRatingDrafts((prev) => ({
                                            ...prev,
                                            [conf.confirmationId]: star,
                                          }))
                                        }
                                        aria-label={`${star} estrella(s)`}
                                        className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
                                      >
                                        <Star
                                          className={`w-4 h-4 ${
                                            star <= currentRating
                                              ? 'fill-[#6E8B14] text-[#6E8B14] dark:fill-[#B4D927] dark:text-[#B4D927]'
                                              : 'text-[var(--studio-muted)]'
                                          }`}
                                        />
                                      </button>
                                    ))}
                                  </div>
                                  <span className="text-[11px] font-semibold text-[var(--studio-body)] tabular-nums">
                                    {currentRating > 0 ? `${currentRating}.0 / 5` : 'Elegí puntuación'}
                                  </span>
                                </div>

                                <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                                  <input
                                    type="text"
                                    maxLength={600}
                                    value={currentComment}
                                    onChange={(e) =>
                                      setCommentDrafts((prev) => ({
                                        ...prev,
                                        [conf.confirmationId]: e.target.value,
                                      }))
                                    }
                                    placeholder="Contá brevemente tu experiencia con este aliado (opcional)"
                                    aria-label="Comentario de reseña"
                                    className="flex-1 min-h-[40px] px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]"
                                  />

                                  <button
                                    type="button"
                                    disabled={
                                      pendingId === `review:${conf.confirmationId}`
                                    }
                                    onClick={() =>
                                      void handleSubmitReview(conf.confirmationId)
                                    }
                                    className="sitto-motion-btn min-h-[40px] px-4 rounded-lg border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-xs font-semibold text-[var(--studio-ink)] shrink-0 cursor-pointer disabled:opacity-60"
                                  >
                                    {item.review ? 'Actualizar reseña' : 'Guardar reseña'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })
                    )}
                  </>
                )}
              </section>
            )}

            {/* Vista Aliado (solo confirmaciones, sin edición de catálogo) */}
            {tab === 'ALLY' && (
              <section className="space-y-3">
                <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5 flex items-start gap-2.5 text-xs text-[var(--studio-body)]">
                  <ShieldCheck className="w-4 h-4 text-[#6E8B14] shrink-0 mt-0.5" />
                  <span>
                    Desde tu cuenta vinculada en Centro Sitto ID confirmás atenciones brindadas. La edición de fichas, precios o fotos se gestiona exclusivamente a través del equipo de Sitto.
                  </span>
                </div>

                {overview.ownedAllies.length === 0 ? (
                  <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center space-y-2">
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      No tenés perfiles de aliado vinculados a este Sitto ID
                    </h2>
                    <p className="text-xs text-[var(--studio-muted)] max-w-md mx-auto">
                      Si querés sumar tus servicios o espacios al catálogo auditado, podés postularte desde /connect indicando tu @usuario actual.
                    </p>
                  </div>
                ) : overview.allyItems.length === 0 ? (
                  <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center text-xs text-[var(--studio-muted)]">
                    Aún no recibiste confirmaciones pendientes de clientes para validar.
                  </div>
                ) : (
                  <>
                    <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            {
                              id: 'ALL' as const,
                              label: 'Todas',
                              count: allyFilterCounts.all,
                            },
                            {
                              id: 'PENDING_ALLY' as const,
                              label: 'Por confirmar',
                              count: allyFilterCounts.pending,
                            },
                            {
                              id: 'VERIFIED' as const,
                              label: 'Confirmadas',
                              count: allyFilterCounts.verified,
                            },
                            {
                              id: 'EXPIRED' as const,
                              label: 'Expiradas',
                              count: allyFilterCounts.expired,
                            },
                          ] as const
                        ).map((chip) => {
                          const active = allyStatusFilter === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setAllyStatusFilter(chip.id)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                                active
                                  ? 'border-[#6E8B14] bg-[#6E8B14]/15 text-[#495F08] dark:text-[#B4D927]'
                                  : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                              }`}
                            >
                              <span>{chip.label}</span>
                              <span className="text-[10.5px] opacity-80">
                                ({chip.count})
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex-1 min-w-[200px]">
                          <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            aria-label="Buscar en bandeja de aliado"
                            value={allySearch}
                            onChange={(e) => setAllySearch(e.target.value)}
                            placeholder="Buscar cliente, @usuario, oferta o código..."
                            className="w-full h-9 pl-8 pr-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]"
                          />
                        </div>

                        <select
                          aria-label="Filtrar por tipo de oferta en bandeja"
                          value={allyKindFilter}
                          onChange={(e) =>
                            setAllyKindFilter(
                              e.target.value as 'ALL' | ConnectListingKind
                            )
                          }
                          className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                        >
                          <option value="ALL">Servicios y Espacios</option>
                          <option value="SERVICE">Solo Servicios</option>
                          <option value="SPACE">Solo Espacios</option>
                        </select>
                      </div>
                    </div>

                    {filteredAllyItems.length === 0 ? (
                      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-7 text-center space-y-2">
                        <p className="text-xs font-semibold text-[var(--studio-ink)]">
                          No hay atenciones para estos filtros
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setAllyStatusFilter('ALL');
                            setAllyKindFilter('ALL');
                            setAllySearch('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
                        >
                          Limpiar filtros
                        </button>
                      </div>
                    ) : (
                      filteredAllyItems.map((item) => {
                        const badge = CONFIRMATION_BADGE[item.status];
                        return (
                          <article
                            key={item.confirmationId}
                            className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="font-mono font-semibold px-2 py-0.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)] tabular-nums">
                                  {item.attributionCode}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full border font-semibold ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[var(--studio-muted)] tabular-nums">
                                  <Clock className="w-3 h-3" />
                                  Vence {new Date(item.expiresAt).toLocaleDateString('es-PY')}
                                </span>
                              </div>

                              <p className="text-sm font-semibold text-[var(--studio-ink)]">
                                {item.listingTitle}
                              </p>

                              <p className="text-xs text-[var(--studio-body)]">
                                Cliente: <strong>{item.clientName}</strong>{' '}
                                <span className="font-mono text-[var(--studio-muted)]">
                                  @{item.clientHandle}
                                </span>{' '}
                                · Aliado: {item.allyDisplayName}
                              </p>
                            </div>

                            <div className="shrink-0">
                              {item.status === 'PENDING_ALLY' ? (
                                <button
                                  type="button"
                                  disabled={pendingId === item.confirmationId}
                                  onClick={() =>
                                    void handleConfirmAlly(item.confirmationId)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>
                                    {pendingId === item.confirmationId
                                      ? 'Confirmando...'
                                      : 'Confirmar atención brindada'}
                                  </span>
                                </button>
                              ) : item.status === 'VERIFIED' && item.allyConfirmedAt ? (
                                <span className="text-xs font-medium text-[#6E8B14] dark:text-[#B4D927] tabular-nums">
                                  Validada el{' '}
                                  {new Date(item.allyConfirmedAt).toLocaleDateString(
                                    'es-PY'
                                  )}
                                </span>
                              ) : null}
                            </div>
                          </article>
                        );
                      })
                    )}
                  </>
                )}
              </section>
            )}
          </>
        ) : null}
      </div>
    </StudioAppShell>
  );
}
