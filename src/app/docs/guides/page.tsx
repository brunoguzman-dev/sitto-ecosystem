import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowLeft, ArrowUpRight, BookOpen, Clock } from 'lucide-react';
import { listSittoGuides } from '@/lib/sitto-guides';
import { buildSittoPageMetadata } from '@/lib/sitto-metadata';
import { SittoLogo } from '@/components/brand/SittoLogo';

export const metadata: Metadata = buildSittoPageMetadata({
  title: 'Documentación y Guías de Uso | Sitto Ecosystems',
  description:
    'Documentación pública clara de Sitto ERP, Sitto CRM, Portal Gate, privacidad en Centro ID y guías operativas por rol para MiPymes en Paraguay.',
  path: '/docs/guides',
  badge: 'Documentación',
});

export default function SittoGuidesIndexPage() {
  const guides = listSittoGuides();
  const publicDocs = guides.filter((g) => g.category === 'PUBLIC_DOCS');
  const roleGuides = guides.filter((g) => g.category === 'ROLE_GUIDE');

  return (
    <div className="min-h-screen studio-canvas text-[var(--studio-ink)]">
      <header className="sticky top-0 z-30 border-b border-[var(--studio-border)] bg-[var(--studio-canvas)]/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/home" className="inline-flex items-center gap-2 shrink-0" aria-label="Ir al inicio de Sitto">
            <SittoLogo variant="color" className="h-5 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/erp/gate"
              className="min-h-[36px] inline-flex items-center px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              Portal Gate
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

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
        <div className="space-y-3">
          <Link
            href="/home"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Volver a Sitto
          </Link>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.035em] text-[var(--studio-ink)] leading-tight">
            Documentación pública y guías de uso
          </h1>
          <p className="text-[15px] text-[var(--studio-body)] max-w-2xl leading-relaxed">
            Todo lo que necesitás saber para ingresar con Centro ID y Portal Gate 1 a 1, operar Sitto ERP y Sitto CRM desde móvil o escritorio, y guiar a cada rol de tu equipo.
          </p>
        </div>

        <section aria-labelledby="docs-modulos-heading" className="space-y-4">
          <div className="space-y-1">
            <h2
              id="docs-modulos-heading"
              className="text-[19px] sm:text-[21px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]"
            >
              Documentación de plataforma: Acceso, ERP y CRM
            </h2>
            <p className="text-[13.5px] text-[var(--studio-muted)]">
              Explicación general de arquitectura de acceso, submódulos, límites por plan y privacidad.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {publicDocs.map((guide) => (
              <Link
                key={guide.slug}
                href={`/docs/guides/${guide.slug}`}
                className="group rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 flex flex-col justify-between gap-4 hover:border-[#6E8B14] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--studio-muted)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                      <BookOpen className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" aria-hidden="true" />
                      {guide.roleLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {guide.readingMinutes} min
                    </span>
                  </div>
                  <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)] leading-snug">
                    {guide.title}
                  </h3>
                  <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
                    {guide.summary}
                  </p>
                </div>
                <div className="flex items-center justify-between text-[12.5px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                  <span>Leer documentación</span>
                  <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section aria-labelledby="docs-roles-heading" className="space-y-4 pt-4 border-t border-[var(--studio-border)]">
          <div className="space-y-1">
            <h2
              id="docs-roles-heading"
              className="text-[19px] sm:text-[21px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]"
            >
              Guías prácticas por rol
            </h2>
            <p className="text-[13.5px] text-[var(--studio-muted)]">
              Manuales paso a paso para dueños, vendedores, cajeros PDV y contadores externos.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {roleGuides.map((guide) => (
              <Link
                key={guide.slug}
                href={`/docs/guides/${guide.slug}`}
                className="group rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 flex flex-col justify-between gap-4 hover:border-[#6E8B14] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--studio-muted)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--studio-ink)]">
                      <BookOpen className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" aria-hidden="true" />
                      {guide.roleLabel}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {guide.readingMinutes} min
                    </span>
                  </div>
                  <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                    {guide.title}
                  </h3>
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
        </section>
      </main>
    </div>
  );
}
