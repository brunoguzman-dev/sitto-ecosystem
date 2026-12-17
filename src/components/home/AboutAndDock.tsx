import React from 'react';
import Link from 'next/link';
import {
  SITTO_CORE_MODULE,
  SITTO_SOLUTIONS,
} from '@/config/sitto-ecosystem';

const PILLARS = [
  {
    title: 'Menos caos, más control operativo',
    description:
      'Coordiná entregas y vencimientos con tu equipo mientras contratás proveedores o espacios confiables en Paraguay sin dispersarte en chats sueltos.',
  },
  {
    title: 'Una cuenta para toda tu empresa',
    description:
      'Con Centro ID administrás tu perfil, empresas vinculadas y permisos de equipo desde un único punto tanto para clientes MiPyme como para aliados.',
  },
  {
    title: 'Crecé a tu ritmo, sin barreras',
    description:
      'Empezá gratis hoy con Workspace y Connect; sumá Sitto ERP cuando tu negocio necesite administración comercial y contable integrada.',
  },
] as const;

export function AboutAndDock() {
  return (
    <section className="border-t border-[var(--studio-border)]">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-20 sm:py-24 space-y-12">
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

        {/* Dock Horizontal Tipográfico Limpio */}
        <div
          aria-label="Soluciones de Sitto Ecosystems"
          className="flex flex-wrap items-center justify-center gap-2.5 pt-2"
        >
          {SITTO_SOLUTIONS.map((mod) => {
            const inner = (
              <div className="text-left">
                <span className="block text-xs font-bold text-[var(--studio-ink)] leading-tight">
                  {mod.shortName}
                </span>
                <span className="block text-[10.5px] text-[var(--studio-muted)] leading-tight mt-0.5">
                  {mod.dockLabel}
                </span>
              </div>
            );

            if (!mod.href) {
              return (
                <div
                  key={mod.id}
                  aria-disabled="true"
                  className="inline-flex items-center rounded-2xl border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)]/75 px-4 py-2.5 opacity-85"
                >
                  {inner}
                </div>
              );
            }

            return (
              <Link
                key={mod.id}
                href={mod.href}
                className="inline-flex items-center rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] px-4 py-2.5 transition-colors"
              >
                {inner}
              </Link>
            );
          })}

          <span
            className="hidden sm:inline-block h-6 w-px bg-[var(--studio-border-strong)] mx-1"
            aria-hidden="true"
          />

          <Link
            href={SITTO_CORE_MODULE.href ?? '/id'}
            className="inline-flex items-center rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] dark:hover:border-[#B4D927] px-4 py-2.5 transition-colors"
          >
            <div className="text-left">
              <span className="block text-xs font-bold text-[var(--studio-ink)] leading-tight">
                {SITTO_CORE_MODULE.shortName}
              </span>
              <span className="block text-[10.5px] text-[#495F08] dark:text-[#B4D927] font-semibold leading-tight mt-0.5">
                {SITTO_CORE_MODULE.dockLabel}
              </span>
            </div>
          </Link>
        </div>
      </div>
    </section>
  );
}
