import React from 'react';
import Link from 'next/link';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';
import type { OverviewErpSummary } from '@/components/overview/overview-types';

export function OverviewEcosystemBento(_props: {
  erpSummary?: OverviewErpSummary;
}) {
  const idMod = getEcosystemModuleById('id');

  return (
    <section aria-label="Identidad y privacidad" className="pt-1">
      <div className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <p className="text-sm font-bold text-[var(--studio-ink)]">
            {idMod.name}
          </p>
          <p className="text-xs text-[var(--studio-body)]">
            Perfil, 2FA y privacidad.
          </p>
        </div>
        <Link
          href={idMod.href ?? '/id'}
          className="sitto-motion-btn inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-4 py-1.5 text-xs font-semibold text-[var(--studio-ink)] shrink-0"
        >
          Gestionar Centro ID
        </Link>
      </div>
    </section>
  );
}
