'use client';

import React from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  Lock,
  Mail,
  MessageCircle,
  Star,
  Users,
} from 'lucide-react';
import { resolveWhatsAppExternalUrl } from '@/components/connect/connect-ui-helpers';
import {
  formatConnectPrice,
  type ConnectContactChannel,
  type ConnectContactChannelResultDto,
  type ConnectListingDetailDto,
} from '@/modules/connect/connect-domain';

export interface ConnectContactCardProps {
  listing: ConnectListingDetailDto;
  sesionAuthActiva: boolean;
  contactPending: ConnectContactChannel | null;
  lastContact: ConnectContactChannelResultDto | null;
  contactError: string | null;
  onContact: (channel: ConnectContactChannel) => void;
}

function getAllyInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function resolvePriceSubtitle(listing: ConnectListingDetailDto): string | null {
  if (listing.listingKind === 'SPACE') {
    const ivaText = listing.spaceSpecs?.iva_included === false ? '+ IVA 10%' : 'IVA incluido';
    const capacityMax = listing.spaceSpecs?.capacity_max ?? listing.capacity;
    if (capacityMax && capacityMax > 0) {
      return `${ivaText} · Capacidad hasta ${capacityMax} personas`;
    }
    return ivaText;
  }

  if (listing.serviceSpecs) {
    return listing.serviceSpecs.iva_included ? 'IVA incluido' : '+ IVA 10%';
  }

  return null;
}

export function ConnectContactCard({
  listing,
  sesionAuthActiva,
  contactPending,
  lastContact,
  contactError,
  onContact,
}: ConnectContactCardProps) {
  const priceSubtitle = resolvePriceSubtitle(listing);
  const responseTime = listing.serviceSpecs?.response_time;

  return (
    <aside className="lg:col-span-4 lg:sticky lg:top-16 self-start">
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5">
        {/* 1. Tarifa + subtítulo clave */}
        <div>
          <p className="text-2xl font-bold text-[var(--studio-ink)] tabular-nums">
            {formatConnectPrice(
              listing.priceAmount,
              listing.currency,
              listing.priceUnit
            )}
          </p>
          {priceSubtitle && (
            <p className="text-xs text-[var(--studio-muted)] mt-1 inline-flex items-center gap-1.5 tabular-nums">
              {listing.listingKind === 'SPACE' &&
                (listing.spaceSpecs?.capacity_max || listing.capacity) && (
                  <Users className="w-3.5 h-3.5 shrink-0" />
                )}
              <span>{priceSubtitle}</span>
            </p>
          )}
        </div>

        {/* 2. Divisor sutil */}
        <div className="border-t border-[var(--studio-border)] my-4" />

        {/* 3. Mini-perfil del aliado */}
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            {listing.ally.logoUrl ? (
              <div className="w-10 h-10 rounded-full p-1 bg-[var(--studio-elevated)] border border-[var(--studio-border)] overflow-hidden shrink-0 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={listing.ally.logoUrl}
                  alt={listing.ally.displayName}
                  className="w-full h-full object-contain rounded-full"
                />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-full bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center text-xs font-bold text-[var(--studio-ink)] shrink-0">
                {getAllyInitials(listing.ally.displayName)}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--studio-ink)] flex items-center gap-1 truncate">
                <span className="truncate">{listing.ally.displayName}</span>
                {listing.ally.verifiedBadge && (
                  <BadgeCheck className="w-4 h-4 text-[#6E8B14] shrink-0" />
                )}
              </p>
              {listing.ally.city && (
                <p className="text-xs text-[var(--studio-muted)] truncate">
                  {listing.ally.city}
                </p>
              )}
            </div>
          </div>

          {listing.ally.bio && (
            <p className="text-xs text-[var(--studio-body)] line-clamp-2 leading-relaxed">
              {listing.ally.bio}
            </p>
          )}

          {/* 4. Micro-señal de confianza en una línea + ancla a reseñas */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center gap-1.5 text-xs text-[var(--studio-body)]">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927] shrink-0" />
              <span className="truncate tabular-nums">
                Aliado auditado por Sitto
                {responseTime ? ` · Respuesta ${responseTime}` : ''}
              </span>
            </div>

            <a
              href="#resenas"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--studio-ink)] hover:text-[#495F08] dark:hover:text-[#B4D927] transition-colors tabular-nums"
            >
              <Star className="w-3.5 h-3.5 fill-[#6E8B14] text-[#6E8B14] shrink-0" />
              {listing.verifiedReviewsCount > 0 ? (
                <span>
                  {listing.avgRating.toFixed(1)} · {listing.verifiedReviewsCount}{' '}
                  {listing.verifiedReviewsCount === 1
                    ? 'reseña verificada'
                    : 'reseñas verificadas'}
                </span>
              ) : (
                <span className="text-[var(--studio-muted)]">
                  Ver reseñas verificadas
                </span>
              )}
            </a>
          </div>
        </div>

        <div className="border-t border-[var(--studio-border)] my-4" />

        {/* 5. Botones de acción + 6. Micro-copy operativo (SC-05 intacto) */}
        {!sesionAuthActiva ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 flex items-start gap-2 text-xs text-[var(--studio-body)]">
              <Lock className="w-4 h-4 text-[#495F08] dark:text-[#B4D927] shrink-0 mt-0.5" />
              <span>Iniciá sesión con tu <strong>Sitto ID</strong> para desbloquear WhatsApp y correo directo con trazabilidad de atención.</span>
            </div>
            <Link
              href={`/acceso?next=${encodeURIComponent(`/connect/${listing.slug}`)}`}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-white transition-colors"
            >
              <span>Iniciar sesión</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5">
            {listing.hasWhatsapp && (
              <button
                type="button"
                disabled={contactPending !== null}
                onClick={() => onContact('WHATSAPP')}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-60 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-white" />
                <span>
                  {contactPending === 'WHATSAPP'
                    ? 'Preparando WhatsApp...'
                    : 'Contactar por WhatsApp'}
                </span>
              </button>
            )}

            {listing.hasEmail && (
              <button
                type="button"
                disabled={contactPending !== null}
                onClick={() => onContact('EMAIL')}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--studio-border-strong)] dark:border-white/15 bg-transparent hover:bg-[var(--studio-elevated)] disabled:opacity-60 px-3.5 py-2.5 min-h-[40px] text-xs font-semibold text-[var(--studio-ink)] transition-colors cursor-pointer"
              >
                <Mail className="w-4 h-4 text-[var(--studio-body)]" />
                <span>
                  {contactPending === 'EMAIL'
                    ? 'Preparando correo...'
                    : 'Enviar correo'}
                </span>
              </button>
            )}

            <p className="text-xs leading-relaxed text-[var(--studio-muted)] pt-1">
              El contacto es directo con el aliado fuera de Sitto. Al finalizar, confirmá tu uso en{' '}
              <Link
                href="/connect/actividad"
                className="font-semibold text-[var(--studio-ink)] hover:underline"
              >
                Mi Actividad
              </Link>{' '}
              para calificar el servicio.
            </p>

            {!listing.hasWhatsapp && !listing.hasEmail && (
              <p className="text-xs text-[var(--studio-muted)]">
                Este aliado no tiene canales de contacto directo configurados actualmente.
              </p>
            )}

            {contactError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {contactError}
              </p>
            )}

            {lastContact && (
              <div className="rounded-lg border border-[#6E8B14]/40 bg-[#6E8B14]/10 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--studio-ink)]">
                    Seguimiento activo
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#495F08] dark:text-[#B4D927] tabular-nums">
                    {lastContact.attributionCode}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--studio-body)]">
                  Si no se abrió automáticamente, podés abrir el enlace directo abajo:
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <a
                    href={
                      lastContact.channel === 'WHATSAPP'
                        ? resolveWhatsAppExternalUrl(lastContact.launchUrl)
                        : lastContact.launchUrl
                    }
                    target={lastContact.channel === 'WHATSAPP' ? '_blank' : undefined}
                    rel={
                      lastContact.channel === 'WHATSAPP'
                        ? 'noopener noreferrer'
                        : undefined
                    }
                    className="inline-flex items-center gap-1 font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
                  >
                    <span>Abrir canal directo</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <Link
                    href="/connect/actividad"
                    className="inline-flex items-center gap-1 font-semibold text-[var(--studio-ink)] hover:underline"
                  >
                    <span>Ver en Mi Actividad</span>
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

export function ConnectMobileContactBar({
  listing,
  sesionAuthActiva,
  contactPending,
  onContact,
}: Pick<
  ConnectContactCardProps,
  'listing' | 'sesionAuthActiva' | 'contactPending' | 'onContact'
>) {
  const priceSubtitle = resolvePriceSubtitle(listing);

  return (
    <div
      role="region"
      aria-label="Barra rápida de contacto"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]"
    >
      <div className="flex items-center justify-between gap-3 max-w-xl mx-auto">
        <div className="min-w-0">
          <p className="text-base font-bold text-[var(--studio-ink)] tabular-nums truncate">
            {formatConnectPrice(
              listing.priceAmount,
              listing.currency,
              listing.priceUnit
            )}
          </p>
          {priceSubtitle && (
            <p className="text-[11px] text-[var(--studio-muted)] truncate tabular-nums">
              {priceSubtitle}
            </p>
          )}
        </div>

        {!sesionAuthActiva ? (
          <Link
            href={`/acceso?next=${encodeURIComponent(`/connect/${listing.slug}`)}`}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-white transition-colors"
          >
            <Lock className="w-3.5 h-3.5 text-white" />
            <span>Iniciar sesión</span>
          </Link>
        ) : listing.hasWhatsapp ? (
          <button
            type="button"
            disabled={contactPending !== null}
            onClick={() => onContact('WHATSAPP')}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-60 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <MessageCircle className="w-4 h-4 text-white" />
            <span>
              {contactPending === 'WHATSAPP' ? 'Abriendo...' : 'WhatsApp'}
            </span>
          </button>
        ) : listing.hasEmail ? (
          <button
            type="button"
            disabled={contactPending !== null}
            onClick={() => onContact('EMAIL')}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-60 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <Mail className="w-4 h-4 text-white" />
            <span>
              {contactPending === 'EMAIL' ? 'Abriendo...' : 'Enviar correo'}
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
