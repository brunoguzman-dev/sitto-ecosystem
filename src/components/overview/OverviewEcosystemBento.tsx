import React from 'react';
import Link from 'next/link';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';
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
      ctaLabel: 'Abrir CRM',
      ctaHref: crmMod.href ?? '/crm',
      primary: false,
    },
    {
      mod: erpMod,
      ctaLabel: erpSummary?.activeCompanyName ? 'Abrir Sitto ERP' : 'Acceso ERP',
      ctaHref: erpSummary?.activeCompanyName
        ? erpSummary.landingRoute || '/erp'
        : '/erp/gate',
      primary: false,
    },
  ] as const;

  return (
    <section className="border-t border-[var(--studio-border)] pt-10 space-y-6">
      <div className="space-y-1.5 max-w-2xl">
        <h2 className="sitto-h1 text-[var(--studio-ink)]">Tu ecosistema</h2>
        <p className="text-sm text-[var(--studio-body)]">
          Accedé directamente a los cuatro pilares de Sitto y administrá tu cuenta desde Centro ID.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map(({ mod, ctaLabel, ctaHref, primary }) => (
          <div
            key={mod.id}
            className="group sitto-motion-card rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] overflow-hidden flex flex-col"
          >
            <div className="h-32 w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mod.image}
                alt={mod.name}
                loading="lazy"
                className="sitto-img-zoom group-hover:scale-[1.02] w-full h-full object-cover"
              />
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">{mod.name}</h3>
                <p className="text-xs text-[var(--studio-body)] leading-relaxed line-clamp-2">
                  {mod.description}
                </p>
              </div>

              <div>
                <Link
                  href={ctaHref}
                  className={
                    primary
                      ? 'sitto-motion-btn inline-flex min-h-[38px] items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950'
                      : 'sitto-motion-btn inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)]'
                  }
                >
                  {ctaLabel}
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Franja Glassmorphism de Centro ID */}
      <div className="sitto-glass-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
          className="sitto-motion-btn self-start sm:self-center inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)] shrink-0"
        >
          Gestionar Centro ID
        </Link>
      </div>
    </section>
  );
}
