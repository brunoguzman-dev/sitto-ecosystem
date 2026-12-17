import React from 'react';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';

export function FutureRoadmapSection() {
  const erpModule = getEcosystemModuleById('erp');

  return (
    <section
      id="hoja-de-ruta"
      className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-20 sm:py-24"
    >
      <div className="rounded-3xl border border-dashed border-[var(--studio-border-strong)] bg-[var(--studio-surface)] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6 min-w-0">
          <div className="space-y-4">
            <h2 className="sitto-h1 text-[var(--studio-ink)]">
              {erpModule.name}: próximo paso para administrar tu negocio
            </h2>
            <p className="sitto-body text-[var(--studio-body)]">
              Estamos preparando la solución de ventas, finanzas, caja y facturación pensada para la realidad de las MiPymes paraguayas, conectada desde el día uno con tus equipos de Workspace y tu cuenta en Centro ID.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5">
              <p className="text-xs font-semibold text-[var(--studio-ink)]">
                Integración con Centro ID
              </p>
              <p className="text-xs text-[var(--studio-muted)] mt-1">
                Reutilizará tu cuenta, roles y organizaciones activas.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5">
              <p className="text-xs font-semibold text-[var(--studio-ink)]">
                Conexión con Workspace
              </p>
              <p className="text-xs text-[var(--studio-muted)] mt-1">
                Vinculación proyectada con operaciones comerciales.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 min-h-[240px] bg-[var(--studio-elevated)] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={erpModule.image}
            alt="Equipo MiPyme proyectando crecimiento con Sitto ERP"
            loading="lazy"
            className="w-full h-full object-cover"
          />
        </div>
      </div>
    </section>
  );
}
