import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import {
  SittoSolutionMark,
  type SittoMarkId,
} from '@/components/brand/SittoSolutionMarks';
import { SITTO_ECOSYSTEM_MODULES } from '@/config/sitto-ecosystem';

export interface EcosystemDirectoryProps {
  heading?: string;
  description?: string;
  compact?: boolean;
  onlyActive?: boolean;
}

export function EcosystemDirectory({
  heading = 'Directorio de soluciones Sitto',
  description = 'Conocé las herramientas disponibles hoy y lo que se suma en la próxima etapa.',
  compact = false,
  onlyActive = false,
}: EcosystemDirectoryProps) {
  const visibleModules = onlyActive
    ? SITTO_ECOSYSTEM_MODULES.filter((mod) => mod.status === 'active')
    : SITTO_ECOSYSTEM_MODULES;

  const gridClass = onlyActive
    ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5'
    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5';

  const innerContent = (
    <div className={compact ? 'space-y-6' : 'space-y-8'}>
      <div className="space-y-1.5 max-w-2xl">
        <h2 className="sitto-h1 text-[var(--studio-ink)]">{heading}</h2>
        <p className="text-sm text-[var(--studio-body)]">{description}</p>
      </div>

      <div className={gridClass}>
        {visibleModules.map((mod) => {
          const isComingSoon = mod.status === 'coming_soon' || !mod.href;
          const cardBody = (
            <div className="flex flex-col justify-between gap-4 h-full">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SittoSolutionMark id={mod.id as SittoMarkId} size="sm" />
                  <h3 className="text-sm font-bold text-[var(--studio-ink)] truncate">
                    {mod.name}
                  </h3>
                </div>
                <p className="text-xs text-[var(--studio-body)] leading-relaxed">
                  {mod.tagline}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--studio-border)] text-xs">
                {isComingSoon ? (
                  <span className="text-[var(--studio-muted)] font-medium">
                    Próximamente
                  </span>
                ) : (
                  <>
                    <span className="text-[var(--studio-muted)] font-medium">
                      {mod.roleLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#495F08] dark:text-[#B4D927]">
                      <span>Abrir</span>
                      <ArrowUpRight
                        className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </>
                )}
              </div>
            </div>
          );

          if (isComingSoon || !mod.href) {
            return (
              <div
                key={mod.id}
                aria-disabled="true"
                className="rounded-2xl border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)]/70 p-4 opacity-85"
              >
                {cardBody}
              </div>
            );
          }

          return (
            <Link
              key={mod.id}
              href={mod.href}
              className="group sitto-motion-card rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-4 block"
            >
              {cardBody}
            </Link>
          );
        })}
      </div>
    </div>
  );

  if (compact) {
    return innerContent;
  }

  return (
    <section className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-20 sm:py-24">
      {innerContent}
    </section>
  );
}
