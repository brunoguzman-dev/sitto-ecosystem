import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SittoSolutionMark, type SittoMarkId } from '@/components/brand/SittoSolutionMarks';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

interface SolutionCardItem {
  id: Exclude<SittoMarkId, 'ecosystem' | 'id'>;
  name: string;
  pitch: string;
  ctaLabel: string;
  href: string;
  image: string;
  imageAlt: string;
}

export function HomeSolutionsGrid() {
  const erpAccessible = isSittoErpRouteAccessible();

  const solutions: readonly SolutionCardItem[] = [
    {
      id: 'workspaces',
      name: 'Workspace',
      pitch: 'Proyectos, tableros Kanban y entregas al día para tu equipo.',
      ctaLabel: 'Abrir Workspace',
      href: '/workspaces',
      image: SITTO_ECOSYSTEM_MEDIA.teamCollab,
      imageAlt: 'Equipo colaborando en tableros de Workspace',
    },
    {
      id: 'connect',
      name: 'Connect',
      pitch: 'Servicios profesionales y salas auditadas con mapa en Paraguay.',
      ctaLabel: 'Explorar Connect',
      href: '/connect',
      image: SITTO_ECOSYSTEM_MEDIA.connectAdvisor,
      imageAlt: 'Asesora profesional reuniéndose con cliente MiPyme',
    },
    {
      id: 'crm',
      name: 'CRM',
      pitch: 'Prospectos sin RUC inicial, embudo visual y seguimiento diario.',
      ctaLabel: 'Abrir CRM',
      href: '/crm',
      image: SITTO_ECOSYSTEM_MEDIA.pymeGrowth,
      imageAlt: 'Equipo comercial revisando oportunidades en CRM',
    },
    {
      id: 'erp',
      name: 'Sitto ERP',
      pitch: 'Caja PDV, inventario, finanzas bimoneda y cierre tributario.',
      ctaLabel: 'Abrir Sitto ERP',
      href: erpAccessible ? '/erp' : '#erp',
      image: SITTO_ECOSYSTEM_MEDIA.spaceOffice,
      imageAlt: 'Oficina administrativa operando con Sitto ERP',
    },
  ];

  return (
    <section
      id="soluciones"
      className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-8 sm:space-y-10"
    >
      <div className="max-w-xl space-y-2">
        <h2 className="sitto-h1 text-[var(--studio-ink)]">
          Cuatro soluciones. Una sola cuenta.
        </h2>
        <p className="sitto-body text-[var(--studio-body)]">
          Activá lo que necesitás hoy y escalá sin cambiar de sistema.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
        {solutions.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className="group sitto-motion-card rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] overflow-hidden flex flex-col"
          >
            <div className="aspect-[16/9] w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.image}
                alt={item.imageAlt}
                loading="lazy"
                className="sitto-img-zoom group-hover:scale-[1.02] w-full h-full object-cover"
              />
            </div>

            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <SittoSolutionMark id={item.id} size="sm" />
                  <h3 className="sitto-h2 text-[var(--studio-ink)]">{item.name}</h3>
                </div>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  {item.pitch}
                </p>
              </div>

              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#495F08] dark:text-[#B4D927] group-hover:underline">
                <span>{item.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
