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
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-6 sm:space-y-8"
      >
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Workspace: entregá cada proyecto a tiempo
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Reemplazá chats y planillas sueltas por responsables claros, fechas límite y prioridades visibles en tablero, lista y tabla.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden flex flex-col">
            <div className="h-52 sm:h-60 w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.teamCollab}
                alt="Equipo trabajando en conjunto sobre proyectos de Workspace"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Proyectos ordenados por responsable y fecha clave
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Cada tarea tiene código propio, subtareas, checklist, archivos adjuntos y comentarios para que el equipo no pierda contexto.
                </p>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2.5">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Tablero Kanban rápido en computadora y celular
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Mové entregables entre columnas al instante y visualizá avances sin recargar pantallas ni perder el foco del equipo.
              </p>
            </div>
            <p className="text-xs font-medium text-[var(--studio-muted)]">
              Tablero, Lista, Tabla y Cronograma incluidos
            </p>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2.5">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Equipos con permisos claros por proyecto
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Sumá integrantes con enlace o código de invitación y definí líderes, editores o lectores según la función de cada persona.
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
            <div className="sm:col-span-6 p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Todo tu trabajo en una sola vista
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Filtrá vencimientos y prioridades entre todos tus proyectos y detectá bloqueos antes de que afecten al cliente.
                </p>
              </div>
              <p className="text-xs font-medium text-[var(--studio-muted)]">
                Gratis para empezar hoy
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
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-6 sm:space-y-8"
      >
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Connect: aliados y espacios confiables para tu MiPyme
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Encontrá contadores, estudios jurídicos, consultores y salas privadas en Paraguay con tarifas claras, mapa real y contacto directo.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden flex flex-col">
            <div className="h-52 sm:h-60 w-full bg-[var(--studio-elevated)] overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={SITTO_ECOSYSTEM_MEDIA.connectAdvisor}
                alt="Asesora profesional reuniéndose con cliente MiPyme"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-5 sm:p-6 space-y-2">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Compará servicios en menos de 30 segundos
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Cada ficha muestra alcance incluido, tiempos de respuesta, precios y cobertura en Asunción y Gran Asunción antes de escribir.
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

            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Salas privadas y espacios de reunión
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Ubicá coworkings, oficinas y cafés de trabajo con capacidad, conectividad y enlace directo para llegar.
                </p>
              </div>
              <p className="text-xs font-medium text-[var(--studio-muted)]">
                Espacios adaptados a tu jornada
              </p>
            </div>
          </div>

          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Contacto directo por WhatsApp o correo
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Iniciá sesión con tu cuenta para contactar al instante sin intermediarios ocultos ni comisiones sorpresa.
              </p>
            </div>
            <p className="text-xs font-medium text-[var(--studio-muted)]">
              Trato directo con cada aliado
            </p>
          </div>

          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Reseñas reales tras confirmar la atención
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Solo quienes recibieron el servicio o usaron el espacio y lo confirman en su actividad pueden dejar una valoración en el catálogo.
              </p>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[var(--studio-border)]">
              <span className="text-xs font-medium text-[var(--studio-muted)]">
                Catálogo abierto 24/7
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
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-6 sm:space-y-8"
      >
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            CRM: cerrá más ventas sin perder oportunidades
          </h2>
          <p className="sitto-body text-[var(--studio-body)]">
            Registrá prospectos sin pedir RUC al inicio, seguí cada negociación en tablero Kanban y convertí el cierre en presupuesto dentro de Sitto ERP.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
          <div className="md:col-span-5 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Embudo comercial visual y bimoneda
              </h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                Controlá montos en guaraníes y dólares, responsables y etapas de venta desde tu teléfono o computadora.
              </p>
            </div>
            <p className="text-xs font-medium text-[var(--studio-muted)]">
              Vistas por vendedor, sucursal o empresa
            </p>
          </div>

          <div className="md:col-span-7 rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden grid grid-cols-1 sm:grid-cols-12">
            <div className="sm:col-span-6 p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="sitto-h2 text-[var(--studio-ink)]">
                  Agenda de seguimientos y llamadas al día
                </h3>
                <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                  Programá recordatorios, registrá notas y completá los datos fiscales del cliente únicamente cuando cierra la venta.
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
