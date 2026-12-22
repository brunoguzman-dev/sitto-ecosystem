import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { SITTO_QUICK_ACCESS_ITEMS } from '@/config/sitto-ecosystem';

export function QuickAccessStrip() {
  return (
    <section
      aria-label="Accesos rápidos del ecosistema"
      className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pb-10 sm:pb-16"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        {SITTO_QUICK_ACCESS_ITEMS.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className="group min-h-[76px] flex items-center justify-between gap-3 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] p-3 transition-colors"
          >
            <div className="flex flex-col justify-between min-w-0 h-full gap-3 py-0.5 pl-1">
              <span className="text-sm font-bold text-[var(--studio-ink)] truncate">
                {item.title}
              </span>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-[var(--studio-muted)] line-clamp-2 leading-snug">
                  {item.subtitle}
                </p>
                <ArrowUpRight
                  className="w-3.5 h-3.5 text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                  aria-hidden="true"
                />
              </div>
            </div>

            <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-xl overflow-hidden bg-[var(--studio-elevated)] shrink-0">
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
