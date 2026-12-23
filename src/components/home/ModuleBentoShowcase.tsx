import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';

export function ModuleBentoShowcase() {
  return (
    <div className="space-y-0">
      {/* Bloque A — Workspace */}
      <section
        id="soluciones"
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-7 sm:space-y-10"
      >
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Workspace para entregar proyectos a tiempo
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Dejá atrás las planillas sueltas y mensajes perdidos: asigná responsables, fechas y prioridades claras en tableros Kanban y vistas en tabla.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden flex flex-col">
            <div className="h-56 sm:h-64 w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.teamCollab}
                alt="Equipo trabajando en conjunto sobre proyectos de Workspace"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-6 flex-1 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Estructurá entregas por proyecto, prioridad e identificador
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Cada proyecto cuenta con prefijo único de tareas, estados configurables, subtareas, adjuntos optimizados y registro de actividad.
                </p>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Tablero Kanban fluido
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Movimiento rápido sin sobrecarga visual
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Columnas ordenadas y actualización inmediata para mantener el foco del equipo incluso cuando crecen tus proyectos y entregas.
              </p>
            </div>
            <p className="text-xs text-[var(--studio-muted)]">
              Vistas en tablero, lista y tabla en un solo clic
            </p>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Equipos híbridos
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Roles claros y permisos por proyecto
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Invitá colaboradores mediante enlaces o códigos y definí líderes, editores o lectores según la responsabilidad de cada integrante.
              </p>
            </div>
            <Link
              href="/workspaces"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
            >
              <span>Abrir Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden grid grid-cols-1 sm:grid-cols-12">
            <div className="sm:col-span-6 p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Todo el trabajo consolidado en una vista
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Filtrá por estado, prioridad o fecha de entrega entre todos tus espacios y detectá cuellos de botella antes de que afecten al cliente.
                </p>
              </div>
              <p className="text-xs text-[var(--studio-muted)]">
                Disponible gratis para empezar
              </p>
            </div>
            <div className="sm:col-span-6 min-h-[200px] bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.spaceOffice}
                alt="Oficina contemporánea ordenada para coordinación de equipos"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Bloque B — Connect */}
      <section
        id="connect"
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-7 sm:space-y-10"
      >
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Connect: aliados y espacios confiables para tu MiPyme
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Encontrá contadores, estudios jurídicos, consultores y salas privadas en Paraguay con tarifas visibles, mapa real y contacto directo.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden flex flex-col">
            <div className="h-56 sm:h-64 w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.connectAdvisor}
                alt="Asesora profesional reuniéndose con cliente MiPyme"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-6 space-y-2">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Fichas claras para decidir en menos de 30 segundos
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Cada servicio detalla entregables incluidos, exclusiones, tiempos de respuesta, cobertura y condiciones antes de escribir al aliado.
              </p>
            </div>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden flex flex-col">
            <div className="h-44 w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.spaceCafe}
                alt="Espacio de trabajo y cafetería cálida para reuniones"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-6 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Espacios privados y ubicaciones reales
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Explorá zonas en Asunción y Gran Asunción con pines por aliado, capacidad, conectividad y enlace directo para llegar.
                </p>
              </div>
              <p className="text-xs text-[var(--studio-muted)]">
                Encontrá tu espacio adaptado a tu necesidad
              </p>
            </div>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Contacto externo directo
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                WhatsApp y correo prellenados con Centro ID
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Iniciá sesión o creá tu cuenta para contactar de manera más rápida con un aliado.
              </p>
            </div>
            <p className="text-xs text-[var(--studio-muted)]">
              Sin intermediarios ocultos
            </p>
          </div>

          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Confirmación en Mi Actividad
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Reseñas verificadas únicamente tras atención confirmada
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Cada intención de contacto queda trazada en Mi Actividad. Cuando cliente y aliado confirman la atención efectiva, se califica con una reseña real en el catálogo.
              </p>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[var(--studio-border)]">
              <span className="text-xs text-[var(--studio-muted)]">
                Catálogo público abierto 24/7
              </span>
              <Link
                href="/connect"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
              >
                <span>Explorar Connect</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Bloque C — CRM */}
      <section
        id="crm"
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-7 sm:space-y-10"
      >
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            CRM: seguimiento comercial sin fricción
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Capturá prospectos sin exigir RUC inicial, mové oportunidades en tablero Kanban y convertí cada cierre directamente en presupuesto dentro de Sitto ERP.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Pipeline comercial
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Tablero Kanban y ficha lateral de cada oportunidad
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Visualizá montos en guaraníes y dólares, etapas de negociación y responsables con vistas adaptadas a escritorio y celular.
              </p>
            </div>
            <p className="text-xs text-[var(--studio-muted)]">
              Alcance por vendedor, sucursal o empresa completa
            </p>
          </div>

          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden grid grid-cols-1 sm:grid-cols-12">
            <div className="sm:col-span-6 p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                  Agenda y prospectos
                </p>
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Nunca pierdas un seguimiento importante
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Registrá llamadas, reuniones y tareas con semáforo de vencimiento y calificá contactos cuando ya están listos para facturar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <Link
                  href="/crm"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
                >
                  <span>Abrir CRM</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/docs/guides/sitto-crm"
                  className="inline-flex items-center text-xs font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:underline"
                >
                  Documentación CRM
                </Link>
              </div>
            </div>
            <div className="sm:col-span-6 min-h-[200px] bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.pymeGrowth}
                alt="Equipo comercial analizando oportunidades en CRM"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
