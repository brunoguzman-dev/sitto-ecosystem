import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';

export function HomeHero({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pt-10 pb-10 sm:pt-20 sm:pb-20">
        <div className="sitto-fade-up max-w-3xl mx-auto text-center space-y-4 sm:space-y-6">
          <h1 className="text-[1.85rem] sm:text-5xl lg:text-[3.75rem] font-bold tracking-[-0.04em] leading-[1.06] sm:leading-[1.03] text-[var(--studio-ink)]">
            Operá, vendé y administrá tu MiPyme desde un solo ecosistema
          </h1>

          <p className="sitto-lead text-[var(--studio-body)] max-w-2xl mx-auto">
            Reuní proyectos en Workspace, aliados verificados en Connect, seguimiento comercial en CRM y control financiero y fiscal en Sitto ERP con una sola cuenta en Centro ID.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            {isAuthenticated ? (
              <Link
                href="/overview"
                className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-6 py-2.5 text-sm font-semibold text-white dark:text-zinc-950"
              >
                Ir a mi Overview
              </Link>
            ) : (
              <Link
                href="/acceso?tab=registro&returnUrl=%2Foverview"
                className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-6 py-2.5 text-sm font-semibold text-white dark:text-zinc-950"
              >
                Crear cuenta
              </Link>
            )}

            <Link
              href="/connect"
              className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-6 py-2.5 text-sm font-semibold text-[var(--studio-ink)]"
            >
              <span>Explorar Connect</span>
              <ArrowUpRight className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Escena Fotográfica Humana Panorámica */}
        <div className="mt-8 sm:mt-14 relative rounded-2xl sm:rounded-3xl overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] aspect-[16/10] sm:aspect-[21/9] max-h-[460px] w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={SITTO_ECOSYSTEM_MEDIA.heroStudio}
            alt="Equipo latinoamericano colaborando con laptops en estudio luminoso"
            className="w-full h-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/45 via-black/15 to-transparent"
          />

          <div className="absolute bottom-4 left-4 right-4 sm:bottom-6 sm:left-6 sm:right-auto">
            <div className="sitto-glass-surface rounded-2xl px-4 py-2.5 text-left">
              <p className="text-xs font-semibold text-[var(--studio-ink)] leading-tight">
                Sitto en Paraguay
              </p>
              <p className="text-[11px] text-[var(--studio-body)] leading-tight mt-0.5">
                Workspace · Connect · CRM · Sitto ERP
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
