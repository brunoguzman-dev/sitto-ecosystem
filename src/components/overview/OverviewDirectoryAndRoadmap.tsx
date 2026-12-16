'use client';

import React from 'react';
import { SittoSolutionMark } from '@/components/brand/SittoSolutionMarks';
import { EcosystemDirectory } from '@/components/home/EcosystemDirectory';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';

export function OverviewDirectoryAndRoadmap() {
  const erpMod = getEcosystemModuleById('erp');

  return (
    <section className="border-t border-[var(--studio-border)] pt-12 space-y-6">
      <EcosystemDirectory
        compact
        onlyActive
        heading="Directorio de soluciones"
        description="Accedé directamente a tus herramientas activas dentro de Sitto Ecosystems."
      />

      <div className="rounded-2xl border border-dashed border-[var(--studio-border-strong)] bg-[var(--studio-surface)]/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <SittoSolutionMark id="erp" size="md" />
          <div className="space-y-1 min-w-0">
            <h3 className="text-sm font-bold text-[var(--studio-ink)]">
              Próximamente: {erpMod.name}
            </h3>
            <p className="text-xs text-[var(--studio-body)] max-w-2xl">
              {erpMod.description}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
