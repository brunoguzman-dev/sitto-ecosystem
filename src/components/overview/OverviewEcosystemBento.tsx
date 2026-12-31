import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';
import {
  isSittoCrmRouteAccessible,
  isSittoErpRouteAccessible,
} from '@/lib/sitto-public-flags';
import type { OverviewErpSummary } from '@/components/overview/overview-types';

export function OverviewEcosystemBento({
  erpSummary,
}: {
  erpSummary?: OverviewErpSummary;
}) {
  const workspacesMod = getEcosystemModuleById('workspaces');
  const connectMod = getEcosystemModuleById('connect');
  const crmMod = getEcosystemModuleById('crm');
  const erpMod = getEcosystemModuleById('erp');
  const idMod = getEcosystemModuleById('id');

  const crmAccessible = isSittoCrmRouteAccessible();
  const erpAccessible = isSittoErpRouteAccessible();

  const cards = [
    {
      mod: workspacesMod,
      ctaLabel: 'Abrir Workspace',
      ctaHref: workspacesMod.href ?? '/workspaces',
      primary: true,
    },
    {
      mod: connectMod,
      ctaLabel: 'Explorar Connect',
      ctaHref: connectMod.href ?? '/connect',
      primary: false,
    },
    {
      mod: crmMod,
      ctaLabel: crmAccessible ? 'Abrir CRM' : 'Ver guía CRM',
      ctaHref: crmAccessible ? crmMod.href ?? '/crm' : '/docs/guides/sitto-crm',
      primary: false,
    },
    {
      mod: erpMod,
      ctaLabel: !erpAccessible
        ? 'Ver guía ERP'
        : erpSummary?.activeCompanyName
          ? 'Abrir Sitto ERP'
          : 'Acceso ERP',
      ctaHref: !erpAccessible
        ? '/docs/guides/sitto-erp'
        : erpSummary?.activeCompanyName
          ? erpSummary.landingRoute || '/erp'
          : '/erp/gate',
      primary: false,
    },
  ] as const;

  return (
    <section className="border-t border-[var(--studio-border)] pt-7 sm:pt-10 space-y-4 sm:space-y-6">
      <div className="space-y-1 max-w-2xl">
        <h2 className="sitto-h1 text-[var(--studio-ink)]">Tu ecosistema</h2>
        <p className="text-xs sm:text-sm text-[var(--studio-body)]">
          Accedé a los cuatro pilares de Sitto y gestioná tu cuenta desde Centro ID.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {cards.map(({ mod, ctaLabel, ctaHref, primary }) => (
          <Link
            key={mod.id}
            href={ctaHref}
            className="group sitto-motion-card rounded-2xl sm:rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] overflow-hidden flex flex-row sm:flex-col items-center sm:items-stretch p-2.5 sm:p-0 gap-3 sm:gap-0"
          >
            <div className="h-[72px] w-[72px] rounded-xl sm:rounded-none sm:h-32 sm:w-full bg-[var(--studio-elevated)] overflow-hidden shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mod.image}
                alt={mod.name}
                loading="lazy"
                className="sitto-img-zoom group-hover:scale-[1.02] w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 min-w-0 sm:p-5 flex items-center sm:items-stretch sm:flex-col justify-between gap-2 sm:gap-4">
              <div className="min-w-0 space-y-0.5 sm:space-y-1.5">
                <h3 className="text-sm sm:text-base font-bold text-[var(--studio-ink)] truncate">
                  {mod.name}
                </h3>
                <p className="text-[11.5px] sm:text-xs text-[var(--studio-body)] leading-snug sm:leading-relaxed line-clamp-2">
                  {mod.description}
                </p>
              </div>

              <ArrowUpRight
                className="w-4 h-4 text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)] shrink-0 sm:hidden"
                aria-hidden="true"
              />

              <span
                className={
                  primary
                    ? 'hidden sm:inline-flex min-h-[38px] self-start items-center justify-center rounded-xl bg-[#6E8B14] group-hover:bg-[#556D10] dark:bg-[#B4D927] dark:group-hover:bg-[#a3c71f] px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 transition-colors'
                    : 'hidden sm:inline-flex min-h-[38px] self-start items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] group-hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors'
                }
              >
                {ctaLabel}
              </span>
            </div>
          </Link>
        ))}
      </div>

      {/* Franja Glassmorphism de Centro ID */}
      <div className="sitto-glass-surface rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4">
        <div className="space-y-0.5">
          <p className="text-sm font-bold text-[var(--studio-ink)]">
            {idMod.name}
          </p>
          <p className="text-xs text-[var(--studio-body)] max-w-2xl">
            {idMod.description}
          </p>
        </div>
        <Link
          href={idMod.href ?? '/id'}
          className="sitto-motion-btn inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)] shrink-0"
        >
          Gestionar Centro ID
        </Link>
      </div>
    </section>
  );
}
