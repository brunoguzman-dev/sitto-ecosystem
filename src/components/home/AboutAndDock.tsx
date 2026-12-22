import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import {
  SITTO_CORE_MODULE,
  SITTO_SOLUTIONS,
} from '@/config/sitto-ecosystem';

const PILLARS = [
  {
    title: 'Proyectos, ventas y aliados conectados',
    description:
      'Coordiná entregas en Workspace, convertí consultas en ventas desde CRM y contratá servicios o espacios confiables en Connect sin dispersarte en chats sueltos.',
  },
  {
    title: 'Una cuenta para toda tu empresa',
    description:
      'Con Centro ID administrás tu perfil, empresas vinculadas y permisos por rol tanto para equipos operativos, vendedores, cajeros como contadores.',
  },
  {
    title: 'Gestión financiera y fiscal lista para crecer',
    description:
      'Empezá gratis en Workspace, Connect y CRM; activá Sitto ERP cuando tu negocio necesite caja PDV, inventario, contabilidad bimoneda y cierre tributario.',
  },
] as const;

export function AboutAndDock() {
  const orderedModules = [...SITTO_SOLUTIONS, SITTO_CORE_MODULE];

  return (
    <section className="border-t border-[var(--studio-border)]">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-8 sm:space-y-12">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Herramientas pensadas para el día a día de tu empresa
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Diseñado para dueños de negocios, equipos operativos y estudios profesionales que necesitan avanzar rápido sin configuraciones pesadas.
          </p>
        </div>

        {/* 3 Pilares en espacio abierto */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {PILLARS.map((pillar) => (
            <div
              key={pillar.title}
              className="pt-5 border-t border-[var(--studio-border)] space-y-2"
            >
              <h3 className="sitto-h2 text-[var(--studio-ink)]">{pillar.title}</h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                {pillar.description}
              </p>
            </div>
          ))}
        </div>

        {/* Barra arquitectónica unificada de soluciones y núcleo */}
        <div
          aria-label="Soluciones de Sitto Ecosystems"
          className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--studio-border)] overflow-hidden"
        >
          {orderedModules.map((mod) => {
            const isCore = mod.role === 'core';
            const isComingSoon = mod.status === 'coming_soon' || !mod.href;

            const inner = (
              <div className="p-4 sm:px-5 sm:py-4 h-full flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <span className="block text-[13px] font-bold text-[var(--studio-ink)] truncate">
                    {mod.shortName}
                  </span>
                  <span
                    className={`block text-[11.5px] truncate ${
                      isCore
                        ? 'text-[#495F08] dark:text-[#B4D927] font-semibold'
                        : 'text-[var(--studio-muted)]'
                    }`}
                  >
                    {mod.dockLabel}
                  </span>
                </div>

                {isComingSoon ? (
                  <span className="shrink-0 rounded-md border border-dashed border-[var(--studio-border-strong)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--studio-muted)]">
                    Planificado
                  </span>
                ) : (
                  <ArrowUpRight
                    aria-hidden="true"
                    className="w-4 h-4 text-[var(--studio-muted)] group-hover:text-[#495F08] dark:group-hover:text-[#B4D927] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                  />
                )}
              </div>
            );

            if (isComingSoon || !mod.href) {
              return (
                <div
                  key={mod.id}
                  aria-disabled="true"
                  className="bg-[var(--studio-canvas)]/45 opacity-85"
                >
                  {inner}
                </div>
              );
            }

            return (
              <Link
                key={mod.id}
                href={mod.href}
                className="group block hover:bg-[var(--studio-elevated)]/70 transition-colors"
              >
                {inner}
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
