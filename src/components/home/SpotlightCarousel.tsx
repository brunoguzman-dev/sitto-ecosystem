'use client';

import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';

interface FlowStep {
  phase: string;
  text: string;
}

interface SpotlightSlide {
  id: string;
  tag: string;
  title: string;
  summary: string;
  steps: readonly [FlowStep, FlowStep, FlowStep];
  image: string;
  imageAlt: string;
}

const SLIDES: readonly SpotlightSlide[] = [
  {
    id: 'ws-connect',
    tag: 'Workspace + Connect',
    title: 'Resolvé apoyo externo sin perder el hilo de tu proyecto',
    summary:
      'Cuando una entrega necesita asesoría externa o una sala privada, conectás la necesidad de tu tablero con un aliado verificado.',
    steps: [
      {
        phase: '1 · En Workspace',
        text: 'Definís la tarea, prioridad y fecha límite con tu equipo.',
      },
      {
        phase: '2 · En Connect',
        text: 'Ubicás en el mapa un estudio o espacio auditado y coordinás directo.',
      },
      {
        phase: '3 · Cierre unificado',
        text: 'Volvés a tu tablero y cerrás la entrega con respaldo completo.',
      },
    ],
    image: SITTO_ECOSYSTEM_MEDIA.teamCollab,
    imageAlt: 'Equipo de trabajo resolviendo entregas internas y externas',
  },
  {
    id: 'connect-id',
    tag: 'Connect + Centro ID',
    title: 'Contacto directo transparente y reseñas verificadas',
    summary:
      'Tu cuenta de Centro ID cuida tu privacidad y valida cada atención para construir confianza real dentro del catálogo.',
    steps: [
      {
        phase: '1 · Con tu Centro ID',
        text: 'Habilitás el contacto por WhatsApp o correo sin exponer datos al catálogo.',
      },
      {
        phase: '2 · Atención directa',
        text: 'Acordás alcance y horario directamente con el aliado elegido.',
      },
      {
        phase: '3 · Doble confirmación',
        text: 'Ambos confirman la atención en Mi Actividad para habilitar tu reseña.',
      },
    ],
    image: SITTO_ECOSYSTEM_MEDIA.connectAdvisor,
    imageAlt: 'Asesora profesional conversando con cliente MiPyme',
  },
  {
    id: 'crm-erp',
    tag: 'CRM + Sitto ERP',
    title: 'Del primer contacto al comprobante fiscal sin recargar datos',
    summary:
      'Tu equipo comercial avanza oportunidades en CRM y Sitto ERP hereda el mismo directorio de clientes, monedas y permisos por sucursal.',
    steps: [
      {
        phase: '1 · En CRM',
        text: 'Registrás el prospecto sin exigir RUC inicial y programás su seguimiento.',
      },
      {
        phase: '2 · Cierre comercial',
        text: 'Movés la oportunidad en el tablero Kanban y completás el RUC cuando cierra.',
      },
      {
        phase: '3 · En Sitto ERP',
        text: 'Emitís venta, controlás stock, cobrás en caja PDV y conciliás contabilidad.',
      },
    ],
    image: SITTO_ECOSYSTEM_MEDIA.pymeGrowth,
    imageAlt: 'Equipo comercial y administrativo conectado entre CRM y Sitto ERP',
  },
] as const;

export function SpotlightCarousel() {
  const [index, setIndex] = useState(0);
  const current = SLIDES[index];

  const handlePrev = () => {
    setIndex((prev) => (prev === 0 ? SLIDES.length - 1 : prev - 1));
  };

  const handleNext = () => {
    setIndex((prev) => (prev === SLIDES.length - 1 ? 0 : prev + 1));
  };

  return (
    <section
      id="flujos"
      className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-6 sm:space-y-8"
    >
      <div className="space-y-2 max-w-2xl">
        <h2 className="sitto-h1 text-[var(--studio-ink)]">
          Flujos conectados entre soluciones
        </h2>
        <p className="sitto-body text-[var(--studio-body)]">
          Mirá cómo se conectan Workspace, Connect, CRM, Sitto ERP y Centro ID en situaciones reales de trabajo.
        </p>
      </div>

      {/* Contenedor único responsivo con selector integrado */}
      <div className="rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-7 space-y-6 overflow-hidden">
        {/* Selector de flujo adaptado a móvil y escritorio */}
        <div
          role="tablist"
          aria-label="Flujos conectados de Sitto"
          className="flex flex-wrap gap-2 pb-4 border-b border-[var(--studio-border)]"
        >
          {SLIDES.map((slide, slideIdx) => {
            const active = slideIdx === index;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setIndex(slideIdx)}
                className={`sitto-motion-btn min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  active
                    ? 'border-[#6E8B14] dark:border-[#B4D927] bg-[#6E8B14]/10 dark:bg-[#B4D927]/12 text-[#495F08] dark:text-[#CBE766]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:border-[var(--studio-border-strong)]'
                }`}
              >
                {slide.tag}
              </button>
            );
          })}
        </div>

        {/* Contenido animado GPU-only al cambiar de flujo */}
        <div
          key={current.id}
          role="tabpanel"
          aria-label={current.tag}
          className="sitto-panel-in grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center"
        >
          <div className="lg:col-span-7 space-y-5 min-w-0">
            <div className="space-y-2">
              <h3 className="sitto-h2 text-[var(--studio-ink)]">{current.title}</h3>
              <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                {current.summary}
              </p>
            </div>

            {/* Línea visual de continuidad (3 pasos conectados) */}
            <ol className="relative space-y-3 pl-5">
              <span
                aria-hidden="true"
                className="absolute left-[5px] top-2 bottom-2 w-px bg-[var(--studio-border-strong)]"
              />
              {current.steps.map((step) => (
                <li key={step.phase} className="relative space-y-0.5">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[19px] top-1.5 h-2 w-2 rounded-full bg-[#6E8B14] dark:bg-[#B4D927] ring-4 ring-[var(--studio-surface)]"
                  />
                  <p className="text-xs font-bold text-[var(--studio-ink)]">
                    {step.phase}
                  </p>
                  <p className="text-xs sm:text-[13px] text-[var(--studio-body)] leading-relaxed">
                    {step.text}
                  </p>
                </li>
              ))}
            </ol>
          </div>

          <div className="lg:col-span-5 min-w-0">
            <div className="rounded-2xl overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] aspect-[16/10] lg:aspect-[4/3]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={current.image}
                alt={current.imageAlt}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Barra inferior contenida: nunca se sale en pantallas pequeñas */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[var(--studio-border)]">
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Diapositiva anterior"
            className="sitto-motion-btn min-h-[40px] px-3 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[var(--studio-border-strong)] inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Anterior</span>
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1.5">
              {SLIDES.map((slide, slideIdx) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Ir a ${slide.tag}`}
                  aria-current={slideIdx === index ? 'step' : undefined}
                  onClick={() => setIndex(slideIdx)}
                  className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                    slideIdx === index
                      ? 'w-6 bg-[#6E8B14] dark:bg-[#B4D927]'
                      : 'w-2 bg-[var(--studio-border-strong)] hover:bg-[var(--studio-muted)]'
                  }`}
                />
              ))}
            </div>
            <span className="text-[11px] font-mono text-[var(--studio-muted)] tabular-nums">
              {String(index + 1).padStart(2, '0')} / {String(SLIDES.length).padStart(2, '0')}
            </span>
          </div>

          <button
            type="button"
            onClick={handleNext}
            aria-label="Siguiente diapositiva"
            className="sitto-motion-btn min-h-[40px] px-3 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[var(--studio-border-strong)] inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer shrink-0"
          >
            <span className="hidden sm:inline">Siguiente</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}