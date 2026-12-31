'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';

export function StudioRouteError({
  error,
  reset,
  title = 'Ocurrió un error al cargar esta vista',
  backHref = '/home',
  backLabel = 'Volver al inicio',
}: {
  error: Error & { digest?: string };
  reset: () => void;
  title?: string;
  backHref?: string;
  backLabel?: string;
}) {
  useEffect(() => {
    console.error('[StudioRouteError]', error.digest ?? error.message);
  }, [error]);

  return (
    <div className="min-h-screen studio-canvas text-[var(--studio-ink)] flex flex-col">
      <header className="border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link href={backHref} aria-label={backLabel}>
            <SittoLogo variant="color" className="h-5 w-auto" />
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <section className="w-full max-w-md rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4">
          <div className="w-10 h-10 rounded-[10px] border border-rose-500/30 bg-rose-500/10 text-[#B42318] dark:text-rose-300 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[18px] font-bold tracking-[-0.025em] text-[var(--studio-ink)]">
              {title}
            </h1>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Podés reintentar la carga de inmediato o volver a la pantalla anterior sin perder tus datos guardados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => reset()}
              className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] text-white dark:text-zinc-950 text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
            <Link
              href={backHref}
              className="min-h-[40px] px-4 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[var(--studio-border-strong)] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center"
            >
              {backLabel}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
