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
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pt-8 pb-12 sm:pt-14 sm:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-5 text-left min-w-0">
            <h1 className="text-[2rem] sm:text-5xl lg:text-[3.35rem] font-bold tracking-[-0.04em] leading-[1.04] text-[var(--studio-ink)]">
              Tu negocio en orden, en un solo lugar
            </h1>

            <p className="text-[15.5px] sm:text-[17px] text-[var(--studio-body)] max-w-lg leading-relaxed">
              Proyectos, aliados, ventas y gestión ERP conectados para MiPymes en Paraguay.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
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
                  Crear cuenta gratis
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

            <p className="text-xs text-[var(--studio-muted)]">
              Sitto en Paraguay · Gratis para empezar
            </p>
          </div>

          <div className="lg:col-span-6 min-w-0">
            <div className="-mx-4 w-[calc(100%+2rem)] sm:mx-0 sm:w-full aspect-[4/3] sm:aspect-[16/10] lg:aspect-[5/4] overflow-hidden bg-[var(--studio-elevated)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.heroStudio}
                alt="Equipo latinoamericano colaborando con laptops en estudio luminoso"
                className="w-full h-full object-cover object-center"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
