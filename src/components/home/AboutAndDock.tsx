import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import {
  SittoSolutionMark,
  type SittoMarkId,
} from '@/components/brand/SittoSolutionMarks';
import {
  SITTO_CORE_MODULE,
  SITTO_SOLUTIONS,
} from '@/config/sitto-ecosystem';

const PILLARS = [
  {
    title: 'Proyectos, ventas y aliados conectados',
    description:
      'Coordiná entregas en Workspace, convertí consultas en clientes desde CRM y encontrá servicios o salas en Connect sin dispersarte.',
  },
  {
    title: 'Una cuenta para todo tu equipo',
    description:
      'Desde Centro ID administrás tu perfil, organizaciones y roles para vendedores, cajeros, contadores y líderes operativos.',
  },
  {
    title: 'Listo para crecer cuando lo necesites',
    description:
      'Empezá gratis en Workspace, Connect y CRM; sumá Sitto ERP cuando tu negocio requiera caja PDV, stock y cierre fiscal.',
  },
] as const;

export function AboutAndDock() {
  const orderedModules = [...SITTO_SOLUTIONS, SITTO_CORE_MODULE];

  return (
    <section className="border-t border-[var(--studio-border)]">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8 sm:space-y-10">
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Herramientas pensadas para el día a día de tu empresa
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Creado para dueños de negocios, equipos y estudios profesionales en Paraguay que buscan orden sin configuraciones pesadas.
          </p>
        </div>

        {/* 3 Pilares en espacio abierto */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
          {PILLARS.map((pillar) => (
            <div
              key={pillar.title}
              className="pt-4 border-t border-[var(--studio-border)] space-y-1.5"
            >
              <h3 className="sitto-h2 text-[var(--studio-ink)]">{pillar.title}</h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                {pillar.description}
              </p>
            </div>
          ))}
        </div>

        {/* Barra arquitectónica unificada con isotipos */}
        <div
          aria-label="Soluciones de Sitto Ecosystems"
          className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--studio-border)] overflow-hidden"
        >
          {orderedModules.map((mod) => {
            const isCore = mod.role === 'core';
            const isComingSoon = mod.status === 'coming_soon' || !mod.href;

            const inner = (
              <div className="p-4 sm:px-4.5 sm:py-4 h-full flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SittoSolutionMark id={mod.id as SittoMarkId} size="sm" />
                  <div className="min-w-0 space-y-0.5">
                    <span className="block text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                      {mod.shortName}
                    </span>
                    <span
                      className={`block text-[11.5px] truncate ${
                        isCore
                          ? 'text-[#495F08] dark:text-[#B4D927] font-medium'
                          : 'text-[var(--studio-muted)]'
                      }`}
                    >
                      {mod.dockLabel}
                    </span>
                  </div>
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
