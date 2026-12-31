import React from 'react';
import Link from 'next/link';
import { SittoSolutionMark } from '@/components/brand/SittoSolutionMarks';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';

export function SittoIdSection({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  return (
    <section
      id="sitto-id"
      className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-12 items-center">
        <div className="lg:col-span-6 space-y-4 min-w-0">
          <div className="flex items-center gap-2.5">
            <SittoSolutionMark id="id" size="sm" />
            <h2 className="sitto-h1 text-[var(--studio-ink)]">
              Centro ID: privacidad por defecto
            </h2>
          </div>

          <p className="sitto-body text-[var(--studio-body)] max-w-lg">
            Una cuenta para todo el ecosistema. Tu correo permanece oculto hasta que decidas compartirlo.
          </p>

          <div className="pt-1">
            {isAuthenticated ? (
              <Link
                href="/id"
                className="sitto-motion-btn inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-5 py-2.5 text-sm font-semibold text-white dark:text-zinc-950 transition-colors"
              >
                Gestionar Centro ID
              </Link>
            ) : (
              <Link
                href="/acceso?tab=registro&returnUrl=%2Foverview"
                className="sitto-motion-btn inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-5 py-2.5 text-sm font-semibold text-white dark:text-zinc-950 transition-colors"
              >
                Crear cuenta
              </Link>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 min-w-0">
          <div className="rounded-3xl overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] aspect-[16/10] sm:aspect-[4/3]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={SITTO_ECOSYSTEM_MEDIA.sittoIdMobile}
              alt="Persona gestionando su privacidad en Centro ID"
              loading="lazy"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
