import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowLeft, ArrowUpRight, BookOpen, Clock } from 'lucide-react';
import { listSittoGuides } from '@/lib/sitto-guides';
import { buildSittoPageMetadata } from '@/lib/sitto-metadata';
import { SittoLogo } from '@/components/brand/SittoLogo';

export const metadata: Metadata = buildSittoPageMetadata({
  title: 'Guías de Uso | Sitto Ecosystems',
  description:
    'Guías prácticas en formato Markdown para dueños de MiPyME, equipos comerciales en CRM, cajeros de PDV y contadores externos en Paraguay.',
  path: '/docs/guides',
  badge: 'Documentación',
});

export default function SittoGuidesIndexPage() {
  const guides = listSittoGuides();

  return (
    <div className="min-h-screen studio-canvas text-[var(--studio-ink)]">
      <header className="sticky top-0 z-30 border-b border-[var(--studio-border)] bg-[var(--studio-canvas)]/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/home" className="inline-flex items-center gap-2 shrink-0" aria-label="Ir al inicio de Sitto">
            <SittoLogo variant="color" className="h-5 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/overview"
              className="min-h-[36px] inline-flex items-center px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              Overview
            </Link>
            <Link
              href="/crm"
              className="min-h-[36px] inline-flex items-center px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              CRM
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        <div className="space-y-3">
          <Link
            href="/overview"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Volver al ecosistema
          </Link>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.035em] text-[var(--studio-ink)] leading-tight">
            Guías de uso por rol
          </h1>
          <p className="text-[15px] text-[var(--studio-body)] max-w-2xl leading-relaxed">
            Documentación práctica en formato Markdown para operar Sitto ERP, Sitto CRM, Caja PDV y el Portal Contador RG 90 desde el primer día.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {guides.map((guide) => (
            <Link
              key={guide.slug}
              href={`/docs/guides/${guide.slug}`}
              className="group rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 flex flex-col justify-between gap-4 hover:border-[#6E8B14] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--studio-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                    <BookOpen className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
                    {guide.roleLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    {guide.readingMinutes} min
                  </span>
                </div>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                  {guide.title}
                </h2>
                <p className="text-[13.5px] text-[var(--studio-body)] leading-relaxed">
                  {guide.summary}
                </p>
              </div>
              <div className="flex items-center justify-between text-[12.5px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                <span>Leer guía</span>
                <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
