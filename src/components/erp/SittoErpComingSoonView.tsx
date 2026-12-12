'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, Layers, ShieldCheck } from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';

export function SittoErpComingSoonView() {
  return (
    <div className="min-h-dvh studio-canvas flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-[18px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" aria-label="Sitto Inicio" className="inline-flex items-center">
            <SittoLogo variant="color" className="h-6 w-auto" />
          </Link>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766] text-[11px] font-semibold">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Próximamente</span>
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="sitto-h2 text-[var(--studio-ink)]">
            Sitto ERP se habilita en la siguiente etapa
          </h1>
          <p className="text-[13.5px] text-[var(--studio-body)] leading-relaxed">
            Actualmente está habilitado el entorno de producción de{' '}
            <strong className="text-[var(--studio-ink)]">Sitto Workspaces</strong>{' '}
            para gestión de proyectos, tableros Kanban, equipos y Sitto ID. El módulo ERP corporativo se activará en el próximo lanzamiento.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <Link
            href="/workspaces"
            className="flex-1 min-h-[42px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span>Ir a Sitto Workspaces</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <Link
            href="/id"
            className="min-h-[42px] px-4 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Sitto ID</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
