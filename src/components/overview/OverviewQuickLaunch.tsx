import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, ExternalLink } from 'lucide-react';
import { SittoSolutionMark } from '@/components/brand/SittoSolutionMarks';
import { SITTO_QUICK_ACCESS_ITEMS } from '@/config/sitto-ecosystem';

export function OverviewQuickLaunch() {
  return (
    <section aria-label="Lanzamiento rápido de módulos">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {SITTO_QUICK_ACCESS_ITEMS.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className="group flex items-center justify-between gap-3 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-3 transition-colors"
          >
            <div className="flex flex-col justify-between min-w-0 h-full gap-3 py-0.5 pl-1">
              <div className="flex items-center gap-2">
                <SittoSolutionMark id={item.moduleId} size="xs" />
                <span className="text-xs font-bold text-[var(--studio-ink)] truncate">
                  {item.title}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11.5px] text-[var(--studio-muted)] line-clamp-2 leading-snug">
                  {item.subtitle}
                </p>
                {item.isExternalCatalog ? (
                  <ExternalLink
                    className="w-3.5 h-3.5 text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>

            <div className="w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-xl overflow-hidden bg-[var(--studio-elevated)] shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.image}
                alt={item.title}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
