'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarClock,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  FileCheck,
  FileText,
  Flag,
  Globe,
  Headphones,
  MapPin,
  MessageSquare,
  Navigation,
  Printer,
  Receipt,
  Scale,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Star,
  Timer,
  Tv,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  buildConnectListingJsonLd,
  serializeJsonLd,
} from '@/lib/sitto-structured-data';
import {
  ConnectContactCard,
  ConnectMobileContactBar,
} from '@/components/connect/ConnectContactCard';
import { ConnectReportListingModal } from '@/components/connect/ConnectReportListingModal';
import { ConnectSpaceGallery } from '@/components/connect/ConnectSpaceGallery';
import {
  buildExternalMapsUrl,
  resolveAmenityIconKey,
  resolveWhatsAppExternalUrl,
  splitHighlightedSegments,
  type ConnectAmenityIconKey,
} from '@/components/connect/connect-ui-helpers';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import {
  buildConnectListingShareUrl,
  CONNECT_COVERAGE_LABELS,
  formatConnectPrice,
  type ConnectContactChannel,
  type ConnectContactChannelResultDto,
  type ConnectListingDetailDto,
  type ConnectReviewPublicDto,
} from '@/modules/connect/connect-domain';
import { isLocalScreenshotDemoClient } from '@/lib/local-demo-screenshots';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

const SittoConnectMap = dynamic(
  () =>
    import('@/components/connect/SittoConnectMap').then(
      (mod) => mod.SittoConnectMap
    ),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] h-52 w-full flex items-center justify-center text-xs text-[var(--studio-muted)]">
        Inicializando mapa OpenFreeMap...
      </div>
    ),
  }
);

export interface ConnectListingDetailClientProps {
  slug: string;
}

const AMENITY_ICON_COMPONENTS: Record<
  ConnectAmenityIconKey,
  React.ComponentType<{ className?: string }>
> = {
  wifi: Wifi,
  snowflake: Snowflake,
  coffee: Coffee,
  headphones: Headphones,
  tv: Tv,
  car: Car,
  printer: Printer,
  shield: ShieldCheck,
  zap: Zap,
  check: Check,
};

function AmenityIcon({ label }: { label: string }) {
  const key = resolveAmenityIconKey(label);
  const IconComp = AMENITY_ICON_COMPONENTS[key];
  return <IconComp className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />;
}

function HighlightedText({ text }: { text: string }) {
  const segments = splitHighlightedSegments(text);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlight ? (
          <span
            key={idx}
            className="font-medium text-[var(--studio-ink)] tabular-nums"
          >
            {seg.text}
          </span>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
}

function getReviewerInitials(name: string): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function formatFullAddress(address: string, city: string): string {
  if (!address) return city;
  if (city && !address.toLowerCase().includes(city.toLowerCase())) {
    return `${address}, ${city}`;
  }
  return address;
}

export function ConnectListingDetailClient({ slug }: ConnectListingDetailClientProps) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [listing, setListing] = useState<ConnectListingDetailDto | null>(null);
  const [reviews, setReviews] = useState<ConnectReviewPublicDto[]>([]);
  const [reviewsLoadingMore, setReviewsLoadingMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [contactPending, setContactPending] = useState<ConnectContactChannel | null>(
    null
  );
  const [lastContact, setLastContact] = useState<ConnectContactChannelResultDto | null>(
    null
  );
  const [contactError, setContactError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  const handleShare = async () => {
    if (!listing || typeof window === 'undefined') return;
    const url = buildConnectListingShareUrl(window.location.origin, listing.slug);
    const nav = window.navigator;
    if (typeof nav.share === 'function') {
      try {
        await nav.share({
          title: listing.title,
          text: `${listing.title} en Sitto Connect`,
          url,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    try {
      await nav.clipboard.writeText(url);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Enlace copiado',
        mensaje: 'Listo para compartir esta ficha.',
      });
    } catch {
      emitSittoToast({
        nivel: 'info',
        titulo: 'Copiá el enlace',
        mensaje: url,
      });
    }
  };

  useEffect(() => {
    void asegurarRehidratacionSitto().then(() => sincronizarSesionServidorSiAplica(false));
  }, []);

  const fetchListing = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const demoQs = isLocalScreenshotDemoClient() ? '?demo=1' : '?demo=0';
      const res = await fetch(
        `/api/v1/connect/listings/${encodeURIComponent(slug)}${demoQs}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        listing?: ConnectListingDetailDto;
      };
      if (!res.ok || !json.ok || !json.listing) {
        throw new Error(json.error ?? 'No encontramos esta oferta en Sitto Connect.');
      }
      setListing(json.listing);
      setReviews(json.listing.reviews ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Error inesperado al cargar el detalle de la oferta.'
      );
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void fetchListing();
  }, [fetchListing]);

  const handleLoadMoreReviews = async () => {
    if (!listing || reviewsLoadingMore) return;
    setReviewsLoadingMore(true);
    try {
      const res = await fetch(
        `/api/v1/connect/listings/${encodeURIComponent(
          slug
        )}/reviews?limit=5&offset=${reviews.length}`,
        { cache: 'no-store' }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reviews?: ConnectReviewPublicDto[];
      };
      if (res.ok && json.ok && Array.isArray(json.reviews)) {
        setReviews((prev) => [
          ...prev,
          ...json.reviews!.filter(
            (r) => !prev.some((p) => p.reviewId === r.reviewId)
          ),
        ]);
      }
    } finally {
      setReviewsLoadingMore(false);
    }
  };

  const gallery = useMemo(() => {
    if (!listing) return [];
    if (listing.media.length > 0) return listing.media;
    if (listing.coverImageUrl) {
      return [
        {
          mediaId: 'cover',
          publicUrl: listing.coverImageUrl,
          altText: listing.title,
          sortOrder: 0,
          isCover: true,
        },
      ];
    }
    return [];
  }, [listing]);

  const handleContact = async (channel: ConnectContactChannel) => {
    if (!listing || contactPending) return;
    setContactPending(channel);
    setContactError(null);

    let preOpenedTab: Window | null = null;
    if (channel === 'WHATSAPP' && typeof window !== 'undefined') {
      preOpenedTab = window.open('', '_blank');
      if (preOpenedTab) {
        try {
          preOpenedTab.opener = null;
        } catch {
          // noop
        }
      }
    }

    try {
      const res = await fetch(
        `/api/v1/connect/listings/${encodeURIComponent(listing.slug)}/contact`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel }),
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        contact?: ConnectContactChannelResultDto;
      };
      if (!res.ok || !json.ok || !json.contact) {
        throw new Error(
          json.error ?? 'No pudimos habilitar el canal directo en este momento.'
        );
      }

      const targetUrl =
        channel === 'WHATSAPP'
          ? resolveWhatsAppExternalUrl(json.contact.launchUrl)
          : json.contact.launchUrl;

      setLastContact({
        ...json.contact,
        launchUrl: targetUrl,
      });
      emitSittoToast({
        nivel: 'success',
        titulo: 'Contacto directo habilitado',
        mensaje: `Referencia ${json.contact.attributionCode} registrada en Sitto Connect.`,
      });

      if (typeof window !== 'undefined' && targetUrl) {
        if (channel === 'WHATSAPP') {
          if (preOpenedTab && !preOpenedTab.closed) {
            preOpenedTab.location.replace(targetUrl);
          } else {
            const anchor = document.createElement('a');
            anchor.href = targetUrl;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            document.body.appendChild(anchor);
            anchor.click();
            document.body.removeChild(anchor);
          }
        } else {
          window.location.href = targetUrl;
        }
      }
    } catch (err) {
      if (preOpenedTab && !preOpenedTab.closed) {
        preOpenedTab.close();
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Error al registrar tu intención de contacto.';
      setContactError(msg);
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo iniciar el contacto',
        mensaje: msg,
      });
    } finally {
      setContactPending(null);
    }
  };

  const navGroups: StudioNavGroup[] = [
    {
      title: 'Navegación',
      items: [
        {
          id: 'detail-back',
          label: 'Volver al catálogo',
          href: '/connect',
          icon: <ArrowLeft className="w-4 h-4" />,
        },
        {
          id: 'detail-services',
          label: 'Servicios Profesionales',
          href: '/connect?kind=SERVICE',
          icon: <Briefcase className="w-4 h-4" />,
        },
        {
          id: 'detail-spaces',
          label: 'Espacios Privados',
          href: '/connect?kind=SPACE',
          icon: <Building2 className="w-4 h-4" />,
        },
        {
          id: 'detail-activity',
          label: 'Mi Actividad',
          href: '/connect/actividad',
          icon: <Activity className="w-4 h-4" />,
        },
      ],
    },
  ];

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'mob-detail-back',
      label: 'Catálogo',
      href: '/connect',
      icon: <ArrowLeft className="w-4 h-4" />,
    },
    {
      id: 'mob-detail-services',
      label: 'Servicios',
      href: '/connect?kind=SERVICE',
      icon: <Briefcase className="w-4 h-4" />,
    },
    {
      id: 'mob-detail-spaces',
      label: 'Espacios',
      href: '/connect?kind=SPACE',
      icon: <Building2 className="w-4 h-4" />,
    },
    {
      id: 'mob-detail-activity',
      label: 'Actividad',
      href: '/connect/actividad',
      icon: <Activity className="w-4 h-4" />,
    },
  ];

  const hasGeo = Boolean(
    listing &&
      listing.lat !== null &&
      listing.lng !== null &&
      Number.isFinite(listing.lat) &&
      Number.isFinite(listing.lng)
  );

  const isServiceRemote = Boolean(
    listing &&
      listing.listingKind === 'SERVICE' &&
      (listing.serviceSpecs?.modality === 'remote' ||
        listing.coverageMode === 'REMOTE')
  );

  const clientRequirements = useMemo(() => {
    if (!listing) return [];
    const fromSpecs = listing.serviceSpecs?.client_requirements ?? [];
    return fromSpecs.length > 0 ? fromSpecs : listing.requirements;
  }, [listing]);

  const serviceDeliverables = listing?.serviceSpecs?.deliverables ?? [];
  const serviceExclusions = listing?.serviceSpecs?.exclusions ?? [];
  const spaceRules = listing?.spaceSpecs?.rules ?? listing?.conditions ?? [];
  const spaceRequirements = listing?.requirements ?? [];

  const listingJsonLd = useMemo(() => {
    if (!listing) return null;
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://sitto-ecosystem.vercel.app';
    return serializeJsonLd(buildConnectListingJsonLd(origin, listing));
  }, [listing]);

  return (
    <StudioAppShell
      product="CONNECT"
      breadcrumbCurrent={listing?.title ?? 'Detalle de oferta'}
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      hideMobileBottomNav={Boolean(listing)}
      disableCommandPalette
      headerActions={
        !sesionAuthActiva ? (
          <Link
            href={`/acceso?next=${encodeURIComponent(`/connect/${slug}`)}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
          >
            <span>Iniciar sesión</span>
          </Link>
        ) : null
      }
    >
      <div className={listing ? 'space-y-5 pb-20 lg:pb-0' : 'space-y-5'}>
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/connect"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver al catálogo de Sitto Connect</span>
          </Link>
          {listing && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleShare()}
                className="sitto-motion-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--studio-border)] px-2.5 text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>
                  {listing.listingKind === 'SPACE' ? 'Compartir espacio' : 'Compartir servicio'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="sitto-motion-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>
                  {listing.listingKind === 'SPACE' ? 'Reportar espacio' : 'Reportar servicio'}
                </span>
              </button>
            </div>
          )}
          {listing && (
            <ConnectReportListingModal
              open={reportOpen}
              slug={listing.slug}
              kindLabel={listing.listingKind === 'SPACE' ? 'espacio' : 'servicio'}
              onClose={() => setReportOpen(false)}
            />
          )}
        </div>

        {loading && (
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center text-xs text-[var(--studio-muted)]">
            Cargando ficha de Sitto Connect...
          </div>
        )}

        {!loading && errorMsg && (
          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center space-y-3">
            <h1 className="sitto-h1 text-[var(--studio-ink)]">
              Oferta no disponible
            </h1>
            <p className="sitto-body text-[var(--studio-muted)]">{errorMsg}</p>
            <Link
              href="/connect"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] px-4 py-2 text-xs font-semibold text-white transition-colors"
            >
              Explorar catálogo
            </Link>
          </div>
        )}

        {!loading && listing && (
          <>
            {listingJsonLd && (
              <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: listingJsonLd }}
              />
            )}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Columna Principal */}
              <div className="lg:col-span-8 min-w-0">
                {/* 1. Encabezado prioritario sobre lienzo limpio (sin eyebrow encima de H1) */}
                <header className="space-y-3">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
                    {listing.title}
                  </h1>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-[var(--studio-body)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                      {listing.listingKind === 'SPACE' ? (
                        <Building2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927] shrink-0" />
                      ) : (
                        <Briefcase className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927] shrink-0" />
                      )}
                      <span>
                        {listing.listingKind === 'SPACE' ? 'Espacio' : 'Servicio'} ·{' '}
                        {listing.natureLabel}
                      </span>
                    </span>

                    <span className="text-[var(--studio-border-strong)]" aria-hidden="true">
                      ·
                    </span>

                    <span className="inline-flex items-center gap-1 text-[var(--studio-body)]">
                      {listing.coverageMode === 'REMOTE' ? (
                        <Globe className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                      )}
                      <span>{CONNECT_COVERAGE_LABELS[listing.coverageMode]}</span>
                    </span>

                    {listing.city && (
                      <>
                        <span className="text-[var(--studio-border-strong)]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-[var(--studio-muted)]">
                          {listing.zone ? `${listing.zone}, ${listing.city}` : listing.city}
                        </span>
                      </>
                    )}

                    <span className="text-[var(--studio-border-strong)]" aria-hidden="true">
                      ·
                    </span>
                    <a
                      href="#resenas"
                      className="inline-flex items-center gap-1 font-semibold text-[var(--studio-ink)] hover:text-[#495F08] dark:hover:text-[#B4D927] transition-colors tabular-nums"
                    >
                      <Star className="w-3.5 h-3.5 fill-[#6E8B14] text-[#6E8B14]" />
                      {listing.verifiedReviewsCount > 0 ? (
                        <span>
                          {listing.avgRating.toFixed(1)} · {listing.verifiedReviewsCount}{' '}
                          {listing.verifiedReviewsCount === 1
                            ? 'reseña'
                            : 'reseñas'}
                        </span>
                      ) : (
                        <span className="font-medium text-[var(--studio-muted)]">
                          Sin reseñas aún
                        </span>
                      )}
                    </a>

                    {listing.ally.verifiedBadge && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--studio-ink)]">
                        <BadgeCheck className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927] shrink-0" />
                        <span>Auditado por Sitto</span>
                      </span>
                    )}

                    {listing.isPopular && (
                      <span className="inline-flex items-center rounded-md bg-[#6E8B14]/12 px-2 py-0.5 text-[11px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                        Popular
                      </span>
                    )}
                  </div>

                  <p className="text-sm sm:text-[15px] text-[var(--studio-body)] leading-relaxed max-w-3xl whitespace-pre-line">
                    {listing.description || listing.summary}
                  </p>
                </header>

                {/* ===================================================== */}
                {/* RAMA ESPACIO PRIVADO: Galería Bento -> Tira Bento 4   */}
                {/* ===================================================== */}
                {listing.listingKind === 'SPACE' && (
                  <div className="mt-5 space-y-5">
                    <ConnectSpaceGallery media={gallery} title={listing.title} />

                    {listing.spaceSpecs && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                            <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                              <Building2 className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                              <span>Modalidad</span>
                            </p>
                            <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1">
                              {listing.spaceSpecs.space_mode}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                            <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                              <Users className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                              <span>Capacidad máx.</span>
                            </p>
                            <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1 tabular-nums">
                              {listing.spaceSpecs.capacity_max} personas
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                            <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                              <Wifi className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                              <span>Conectividad</span>
                            </p>
                            <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1 tabular-nums">
                              {listing.spaceSpecs.wifi_mbps
                                ? `${listing.spaceSpecs.wifi_mbps} Mbps`
                                : 'Wi-Fi empresarial'}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                            <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                              <CalendarClock className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                              <span>Horarios</span>
                            </p>
                            <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1 tabular-nums">
                              {listing.spaceSpecs.schedule}
                            </p>
                          </div>
                        </div>

                        {listing.spaceSpecs.minimum_consumption &&
                          listing.spaceSpecs.minimum_consumption > 0 && (
                            <p className="text-xs text-[var(--studio-body)] flex items-center gap-1.5">
                              <Coffee className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />
                              <span>Consumo mínimo requerido en el local:</span>
                              <span className="font-semibold text-[var(--studio-ink)] tabular-nums">
                                Gs.{' '}
                                {new Intl.NumberFormat('es-PY', {
                                  maximumFractionDigits: 0,
                                }).format(listing.spaceSpecs.minimum_consumption)}{' '}
                                ({listing.spaceSpecs.iva_included ? 'IVA incluido' : '+ IVA'})
                              </span>
                            </p>
                          )}
                      </div>
                    )}

                    {/* Equipamiento y amenidades sobre lienzo limpio */}
                    {listing.spaceSpecs && listing.spaceSpecs.amenities.length > 0 && (
                      <section className="border-t border-[var(--studio-border)] pt-7 mt-7 space-y-4">
                        <h2 className="sitto-h2 text-[var(--studio-ink)]">
                          Equipamiento y amenidades confirmadas
                        </h2>
                        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 text-xs sm:text-sm text-[var(--studio-body)]">
                          {listing.spaceSpecs.amenities.map((am, idx) => (
                            <li key={idx} className="flex items-center gap-2.5">
                              <AmenityIcon label={am} />
                              <span className="text-[var(--studio-ink)]">{am}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {/* Reglas operativas y Requisitos de ingreso (2 columnas con divisor) */}
                    {(spaceRules.length > 0 || spaceRequirements.length > 0) && (
                      <section className="border-t border-[var(--studio-border)] pt-7 mt-7">
                        <div
                          className={
                            spaceRules.length > 0 && spaceRequirements.length > 0
                              ? 'grid grid-cols-1 md:grid-cols-2 gap-7 md:gap-8 md:divide-x md:divide-[var(--studio-border)]'
                              : 'space-y-3'
                          }
                        >
                          {spaceRules.length > 0 && (
                            <div className="space-y-3">
                              <h2 className="sitto-h2 text-[var(--studio-ink)]">
                                Reglas y condiciones operativas
                              </h2>
                              <ul className="space-y-2.5 text-xs sm:text-sm text-[var(--studio-body)]">
                                {spaceRules.map((rule, idx) => (
                                  <li key={idx} className="flex items-start gap-2.5">
                                    <ShieldAlert className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-0.5" />
                                    <span>
                                      <HighlightedText text={rule} />
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {spaceRequirements.length > 0 && (
                            <div
                              className={
                                spaceRules.length > 0
                                  ? 'md:pl-8 space-y-3'
                                  : 'space-y-3'
                              }
                            >
                              <h2 className="sitto-h2 text-[var(--studio-ink)]">
                                Requisitos de ingreso
                              </h2>
                              <ul className="space-y-2.5 text-xs sm:text-sm text-[var(--studio-body)]">
                                {spaceRequirements.map((req, idx) => (
                                  <li key={idx} className="flex items-start gap-2.5">
                                    <FileCheck className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0 mt-0.5" />
                                    <span>
                                      <HighlightedText text={req} />
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </section>
                    )}
                  </div>
                )}

                {/* ===================================================== */}
                {/* RAMA SERVICIO PROFESIONAL: KPIs arriba -> Banner ->   */}
                {/* Alcance unificado -> Requisitos y Condiciones         */}
                {/* ===================================================== */}
                {listing.listingKind === 'SERVICE' && (
                  <div className="mt-5 space-y-6">
                    {listing.serviceSpecs && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                          <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                            <Globe className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                            <span>Cobertura</span>
                          </p>
                          <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1">
                            {listing.serviceSpecs.coverage}
                          </p>
                        </div>
                        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                          <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                            <span>Respuesta</span>
                          </p>
                          <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1 tabular-nums">
                            {listing.serviceSpecs.response_time}
                          </p>
                        </div>
                        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                          <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                            <Timer className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                            <span>Duración est.</span>
                          </p>
                          <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1 tabular-nums">
                            {listing.serviceSpecs.estimated_duration}
                          </p>
                        </div>
                        <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5">
                          <p className="text-[11px] text-[var(--studio-muted)] flex items-center gap-1">
                            <Receipt className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                            <span>Facturación PY</span>
                          </p>
                          <p className="text-xs font-semibold text-[var(--studio-ink)] mt-1">
                            {listing.serviceSpecs.iva_included ? 'IVA incluido' : '+ IVA 10%'}
                          </p>
                        </div>
                      </div>
                    )}

                    {gallery.length > 0 && (
                      <div className="overflow-hidden rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={gallery[0].publicUrl}
                          alt={gallery[0].altText || listing.title}
                          className="h-44 sm:h-52 w-full object-cover"
                        />
                      </div>
                    )}

                    {/* Alcance del servicio unificado */}
                    {(serviceDeliverables.length > 0 || serviceExclusions.length > 0) && (
                      <section className="border-t border-[var(--studio-border)] pt-7 mt-7 space-y-4">
                        <h2 className="sitto-h2 text-[var(--studio-ink)]">
                          Alcance del servicio
                        </h2>

                        <div
                          className={
                            serviceDeliverables.length > 0 && serviceExclusions.length > 0
                              ? 'grid grid-cols-1 md:grid-cols-2 gap-8'
                              : 'space-y-3'
                          }
                        >
                          {serviceDeliverables.length > 0 && (
                            <div className="space-y-3">
                              <h3 className="sitto-h3 text-[var(--studio-ink)]">
                                Entregables incluidos
                              </h3>
                              <ul className="space-y-2.5 text-xs sm:text-sm text-[var(--studio-body)]">
                                {serviceDeliverables.map((item, idx) => (
                                  <li key={idx} className="flex items-start gap-2.5">
                                    <Check className="w-4 h-4 text-[#495F08] dark:text-[#B4D927] shrink-0 mt-0.5" />
                                    <span>{item}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {serviceExclusions.length > 0 && (
                            <div className="space-y-3">
                              <h3 className="sitto-h3 text-[var(--studio-ink)]">
                                Qué no incluye
                              </h3>
                              <ul className="space-y-2.5 text-xs sm:text-sm text-[var(--studio-body)]">
                                {serviceExclusions.map((exc, idx) => (
                                  <li key={idx} className="flex items-start gap-2.5">
                                    <X className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-0.5" />
                                    <span>{exc}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </section>
                    )}

                    {/* Requisitos y Condiciones de contratación */}
                    {(clientRequirements.length > 0 || listing.conditions.length > 0) && (
                      <section className="border-t border-[var(--studio-border)] pt-7 mt-7">
                        <div
                          className={
                            clientRequirements.length > 0 && listing.conditions.length > 0
                              ? 'grid grid-cols-1 md:grid-cols-2 gap-8'
                              : 'space-y-3'
                          }
                        >
                          {clientRequirements.length > 0 && (
                            <div className="space-y-3">
                              <h2 className="sitto-h2 text-[var(--studio-ink)]">
                                Requisitos del cliente
                              </h2>
                              <ul className="space-y-2.5 text-xs sm:text-sm text-[var(--studio-body)]">
                                {clientRequirements.map((req, idx) => (
                                  <li key={idx} className="flex items-start gap-2.5">
                                    <FileText className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-0.5" />
                                    <span>
                                      <HighlightedText text={req} />
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {listing.conditions.length > 0 && (
                            <div className="space-y-3">
                              <h2 className="sitto-h2 text-[var(--studio-ink)]">
                                Condiciones de contratación
                              </h2>
                              <ul className="space-y-2.5 text-xs sm:text-sm text-[var(--studio-body)]">
                                {listing.conditions.map((cond, idx) => (
                                  <li key={idx} className="flex items-start gap-2.5">
                                    <Scale className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-0.5" />
                                    <span>
                                      <HighlightedText text={cond} />
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </section>
                    )}
                  </div>
                )}

                {/* ===================================================== */}
                {/* RESEÑAS VERIFICADAS (DESTACADO ARRIBA DEL MAPA)       */}
                {/* ===================================================== */}
                <section
                  id="resenas"
                  className="scroll-mt-20 border-t border-[var(--studio-border)] pt-7 mt-7"
                >
                  <div className="overflow-hidden rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--studio-border)] px-4 py-4 sm:px-5">
                      <div className="space-y-1 min-w-0">
                        <h2 className="sitto-h2 text-[var(--studio-ink)]">Reseñas</h2>
                        <p className="text-xs text-[var(--studio-muted)]">
                          Solo clientes con atención confirmada en Mi Actividad pueden calificar.
                        </p>
                      </div>

                      {listing.verifiedReviewsCount > 0 ? (
                        <div className="text-right space-y-1 shrink-0">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="flex items-center gap-0.5" aria-hidden="true">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <Star
                                  key={n}
                                  className={`w-3.5 h-3.5 ${
                                    n <= Math.round(listing.avgRating)
                                      ? 'fill-[#6E8B14] text-[#6E8B14] dark:fill-[#B4D927] dark:text-[#B4D927]'
                                      : 'text-[var(--studio-border-strong)]'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="text-xl font-bold text-[var(--studio-ink)] tabular-nums">
                              {listing.avgRating.toFixed(1)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                            {listing.verifiedReviewsCount}{' '}
                            {listing.verifiedReviewsCount === 1 ? 'valoración' : 'valoraciones'}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-[var(--studio-muted)]">
                          Sin valoraciones aún
                        </span>
                      )}
                    </div>

                    {reviews.length === 0 ? (
                      <div className="flex items-start gap-2.5 px-4 py-5 sm:px-5 text-xs sm:text-sm text-[var(--studio-muted)]">
                        <MessageSquare className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>
                          Aún no hay reseñas verificadas para esta oferta. Al concretar una atención, confirmala en Mi Actividad para dejar la primera valoración.
                        </p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-[var(--studio-border)]">
                        {reviews.map((rev) => (
                          <li key={rev.reviewId} className="px-4 py-4 sm:px-5 space-y-2">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-8 h-8 rounded-full bg-[var(--studio-elevated)] text-[11px] font-bold text-[var(--studio-ink)] flex items-center justify-center shrink-0">
                                  {getReviewerInitials(rev.authorName || rev.authorHandle)}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-[var(--studio-ink)] truncate">
                                    {rev.authorName}
                                  </p>
                                  <p className="text-[11px] text-[var(--studio-muted)] truncate tabular-nums">
                                    @{rev.authorHandle}
                                    {rev.createdAt
                                      ? ` · ${new Date(rev.createdAt).toLocaleDateString('es-PY', {
                                          day: 'numeric',
                                          month: 'short',
                                          year: 'numeric',
                                        })}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                              <span className="inline-flex items-center gap-1 shrink-0 text-[12px] font-bold text-[var(--studio-ink)] tabular-nums">
                                <Star className="w-3.5 h-3.5 fill-[#6E8B14] text-[#6E8B14] dark:fill-[#B4D927] dark:text-[#B4D927]" />
                                {rev.rating.toFixed(1)}
                              </span>
                            </div>
                            {rev.comment && (
                              <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
                                {rev.comment}
                              </p>
                            )}
                            <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#495F08] dark:text-[#B4D927]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Atención confirmada</span>
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}

                    {reviews.length > 0 && reviews.length < listing.verifiedReviewsCount && (
                      <div className="border-t border-[var(--studio-border)] bg-[var(--studio-canvas)] px-4 py-3 sm:px-5">
                        <button
                          type="button"
                          disabled={reviewsLoadingMore}
                          onClick={() => void handleLoadMoreReviews()}
                          className="sitto-motion-btn min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-xs font-semibold text-[#495F08] dark:text-[#B4D927] tabular-nums cursor-pointer disabled:opacity-50"
                        >
                          {reviewsLoadingMore
                            ? 'Cargando reseñas...'
                            : `Mostrar más reseñas (${
                                listing.verifiedReviewsCount - reviews.length
                              } restantes)`}
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                {/* ===================================================== */}
                {/* UBICACIÓN Y COBERTURA (Condicional en servicios)      */}
                {/* ===================================================== */}
                <section className="border-t border-[var(--studio-border)] pt-7 mt-7 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      Ubicación y cobertura
                    </h2>

                    {!isServiceRemote && hasGeo && (
                      <a
                        href={buildExternalMapsUrl({
                          lat: listing.lat,
                          lng: listing.lng,
                          zone: listing.zone,
                          city: listing.city,
                          address: listing.address,
                          title: listing.title,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] hover:border-[#6E8B14] px-2.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors"
                      >
                        <Navigation className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                        <span>Ir a Maps</span>
                      </a>
                    )}
                  </div>

                  {isServiceRemote || !hasGeo ? (
                    <div className="flex items-start gap-3 text-xs sm:text-sm text-[var(--studio-body)]">
                      <Globe className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium text-[var(--studio-ink)]">
                          {isServiceRemote
                            ? 'Cobertura remota en todo Paraguay'
                            : 'Cobertura coordinada directamente con el aliado'}
                        </p>
                        <p className="text-xs text-[var(--studio-muted)] mt-0.5">
                          {listing.serviceSpecs?.coverage
                            ? `${listing.serviceSpecs.coverage}${
                                listing.city ? ` · Base en ${listing.city}` : ''
                              }.`
                            : `Este aliado opera con alcance en Paraguay${
                                listing.city ? ` desde ${listing.city}` : ''
                              }.`}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(listing.address || listing.city) && (
                        <p className="text-xs text-[var(--studio-body)] flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />
                          <span>
                            {formatFullAddress(listing.address, listing.city)}
                          </span>
                        </p>
                      )}
                      <div className="relative isolate z-0 overflow-hidden rounded-xl">
                        <SittoConnectMap
                          listings={[listing]}
                          selectedListingId={listing.listingId}
                          heightClassName={
                            listing.listingKind === 'SERVICE' ? 'h-52' : 'h-[280px]'
                          }
                          showFooterBar={false}
                          hidePreviewCard={listing.listingKind === 'SERVICE'}
                          cardCtaMode="maps"
                        />
                      </div>
                    </div>
                  )}
                </section>
              </div>

              {/* Columna Lateral Sticky de Contacto Directo (SC-05) */}
              <ConnectContactCard
                listing={listing}
                sesionAuthActiva={Boolean(sesionAuthActiva)}
                contactPending={contactPending}
                lastContact={lastContact}
                contactError={contactError}
                onContact={(channel) => void handleContact(channel)}
              />
            </div>

            <ConnectMobileContactBar
              listing={listing}
              sesionAuthActiva={Boolean(sesionAuthActiva)}
              contactPending={contactPending}
              onContact={(channel) => void handleContact(channel)}
            />
          </>
        )}
      </div>
    </StudioAppShell>
  );
}
