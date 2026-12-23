import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, ArrowUpRight, Clock } from 'lucide-react';
import { getSittoGuideBySlug, listSittoGuides } from '@/lib/sitto-guides';
import { buildSittoPageMetadata } from '@/lib/sitto-metadata';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoMarkdownRenderer } from '@/components/docs/SittoMarkdownRenderer';

interface GuidePageProps {
  params: { slug: string };
}

export function generateStaticParams() {
  return listSittoGuides().map((guide) => ({ slug: guide.slug }));
}

export function generateMetadata({ params }: GuidePageProps): Metadata {
  const guide = getSittoGuideBySlug(params.slug);
  if (!guide) {
    return buildSittoPageMetadata({
      title: 'Guía no encontrada | Sitto Ecosystems',
      description: 'La guía solicitada no existe en el centro de documentación de Sitto.',
      path: '/docs/guides',
    });
  }
  return buildSittoPageMetadata({
    title: `${guide.title} | Guías Sitto`,
    description: guide.summary,
    path: `/docs/guides/${guide.slug}`,
    badge: guide.roleLabel,
  });
}

export default function SittoGuideDetailPage({ params }: GuidePageProps) {
  const guide = getSittoGuideBySlug(params.slug);
  if (!guide) {
    notFound();
  }

  const allGuides = listSittoGuides();
  const idx = allGuides.findIndex((g) => g.slug === guide.slug);
  const prevGuide = idx > 0 ? allGuides[idx - 1] : null;
  const nextGuide = idx >= 0 && idx < allGuides.length - 1 ? allGuides[idx + 1] : null;

  return (
    <div className="min-h-screen studio-canvas text-[var(--studio-ink)]">
      <header className="sticky top-0 z-30 border-b border-[var(--studio-border)] bg-[var(--studio-canvas)]/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link href="/home" className="inline-flex items-center gap-2 shrink-0" aria-label="Ir al inicio de Sitto">
            <SittoLogo variant="color" className="h-5 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/docs/guides"
              className="min-h-[36px] inline-flex items-center px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              Todas las guías
            </Link>
            <Link
              href={guide.relatedHref}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-[8px] bg-[#6E8B14] hover:bg-[#5E7810] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-[12.5px] font-semibold transition-colors"
            >
              <span>{guide.relatedLabel}</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <div className="flex flex-col lg:flex-row gap-8">
          <article className="min-w-0 flex-1 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--studio-border)]">
              <Link
                href="/docs/guides"
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Volver a guías
              </Link>
              <div className="flex items-center gap-3 text-[12px] text-[var(--studio-muted)] tabular-nums">
                <span className="px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] font-medium">
                  {guide.roleLabel}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {guide.readingMinutes} min de lectura
                </span>
              </div>
            </div>

            {guide.headings.length > 0 && (
              <details className="lg:hidden rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 py-3">
                <summary className="text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer select-none">
                  Índice de contenido ({guide.headings.length})
                </summary>
                <ul className="mt-2.5 pt-2.5 border-t border-[var(--studio-border)] space-y-1.5 text-[12.5px]">
                  {guide.headings.map((h) => (
                    <li key={`mob-${h.id}`} className={h.level === 3 ? 'pl-3' : ''}>
                      <a
                        href={`#${h.id}`}
                        className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] transition-colors block py-0.5"
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <SittoMarkdownRenderer blocks={guide.blocks} />

            <nav
              aria-label="Navegación entre guías"
              className="pt-6 mt-8 border-t border-[var(--studio-border)] grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              {prevGuide ? (
                <Link
                  href={`/docs/guides/${prevGuide.slug}`}
                  className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 hover:border-[#6E8B14] transition-colors flex flex-col gap-1"
                >
                  <span className="inline-flex items-center gap-1 text-[12px] text-[var(--studio-muted)]">
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Anterior
                  </span>
                  <span className="text-[14px] font-semibold text-[var(--studio-ink)]">
                    {prevGuide.title}
                  </span>
                </Link>
              ) : (
                <div />
              )}

              {nextGuide && (
                <Link
                  href={`/docs/guides/${nextGuide.slug}`}
                  className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 hover:border-[#6E8B14] transition-colors flex flex-col gap-1 sm:items-end sm:text-right"
                >
                  <span className="inline-flex items-center gap-1 text-[12px] text-[var(--studio-muted)]">
                    Siguiente
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <span className="text-[14px] font-semibold text-[var(--studio-ink)]">
                    {nextGuide.title}
                  </span>
                </Link>
              )}
            </nav>
          </article>

          {guide.headings.length > 0 && (
            <aside className="hidden lg:block w-60 shrink-0">
              <div className="sticky top-20 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3">
                <span className="text-[12px] font-semibold text-[var(--studio-ink)]">
                  En esta guía
                </span>
                <ul className="space-y-1.5 text-[12.5px]">
                  {guide.headings.map((h) => (
                    <li key={h.id} className={h.level === 3 ? 'pl-3' : ''}>
                      <a
                        href={`#${h.id}`}
                        className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] transition-colors leading-snug block"
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          )}
        </div>
      </main>
    </div>
  );
}
