'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  FolderKanban,
  HelpCircle,
  Settings,
  Ticket,
  UserPlus,
  X,
} from 'lucide-react';

const ONBOARDING_STORAGE_KEY = 'sitto_ws_guide_done_v1';

export function SittoHelpBubble({
  title,
  text,
  align = 'right',
}: {
  title: string;
  text: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const updatePos = () => {
      if (!btnRef.current || typeof window === 'undefined') return;
      const rect = btnRef.current.getBoundingClientRect();
      const width = Math.min(280, window.innerWidth - 24);
      const rawLeft = align === 'right' ? rect.right - width : rect.left;
      const left = Math.max(12, Math.min(rawLeft, window.innerWidth - width - 12));
      const estH = popRef.current?.offsetHeight || 110;
      const flipUp = rect.bottom + estH + 14 > window.innerHeight && rect.top > estH + 14;
      const top = flipUp ? Math.max(12, rect.top - estH - 8) : rect.bottom + 8;
      setPos({ top, left });
    };

    updatePos();
    const raf = window.requestAnimationFrame(updatePos);

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        btnRef.current &&
        !btnRef.current.contains(target) &&
        popRef.current &&
        !popRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, align]);

  return (
    <span className="inline-flex items-center">
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Ayuda: ${title}`}
        aria-expanded={open}
        title={`¿Qué es ${title}?`}
        className="w-6 h-6 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[var(--studio-muted)] hover:text-[#495F08] dark:hover:text-[#CBE766] inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            role="dialog"
            aria-label={title}
            onClick={(e) => e.stopPropagation()}
            style={
              pos
                ? {
                    position: 'fixed',
                    top: `${pos.top}px`,
                    left: `${pos.left}px`,
                    width: 'min(280px, calc(100vw - 24px))',
                  }
                : { position: 'fixed', visibility: 'hidden', top: 0, left: 0 }
            }
            className="z-[95] rounded-[12px] border border-[#6E8B14]/45 bg-[var(--studio-surface)] p-3 shadow-2xl space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[12px] font-bold text-[var(--studio-ink)] leading-snug">
                {title}
              </p>
              <button
                type="button"
                aria-label="Cerrar ayuda"
                onClick={() => setOpen(false)}
                className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11.5px] leading-relaxed text-[var(--studio-body)]">
              {text}
            </p>
          </div>,
          document.body
        )}
    </span>
  );
}

interface GuideStep {
  title: string;
  description: string;
  icon: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export function WorkspacesOnboardingGuide({
  forceOpenNonce = 0,
  onOpenJoinCode,
  onOpenProjects,
  onOpenSettings,
}: {
  forceOpenNonce?: number;
  onOpenJoinCode: () => void;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const done = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
      if (done !== '1') {
        setVisible(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (forceOpenNonce > 0) {
      setStepIdx(0);
      setVisible(true);
    }
  }, [forceOpenNonce]);

  const dismissGuide = () => {
    setVisible(false);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
    }
  };

  if (!visible) return null;

  const steps: GuideStep[] = [
    {
      title: '1. Tu Workspace y cómo unirte en 1 clic',
      description:
        'En el selector superior del menú lateral cambias entre "Todos mis espacios" o un Workspace específico. Si recibiste un código o enlace de invitación, canjéalo al instante aquí.',
      icon: <Ticket className="w-4 h-4 text-[#6E8B14]" />,
      actionLabel: 'Unirme con código o enlace',
      onAction: onOpenJoinCode,
    },
    {
      title: '2. Proyectos, Board Kanban y Vistas',
      description:
        'Crea un proyecto para organizar tareas en Board Kanban, Lista, Tabla o Cronograma. Puedes ajustar qué columnas y propiedades ves desde el botón Display.',
      icon: <FolderKanban className="w-4 h-4 text-[#6E8B14]" />,
      actionLabel: 'Ir a Proyectos',
      onAction: onOpenProjects,
    },
    {
      title: '3. Invita a tu equipo sin fricción',
      description:
        'Dentro de cada proyecto verás el botón "Invitar" para copiar un enlace directo (válido por 7 días) o invitar por @usuario / correo Sitto ID.',
      icon: <UserPlus className="w-4 h-4 text-[#6E8B14]" />,
      actionLabel: 'Abrir Proyectos',
      onAction: onOpenProjects,
    },
    {
      title: '4. Toda tu Configuración en un solo lugar',
      description:
        'Encuentra Ajustes Generales, Miembros e Invitaciones, Equipos y Modalidad, Tipos/Flujos y tu perfil Sitto ID organizados por categorías.',
      icon: <Settings className="w-4 h-4 text-[#6E8B14]" />,
      actionLabel: 'Abrir Configuración',
      onAction: onOpenSettings,
    },
  ];

  const current = steps[stepIdx] ?? steps[0];

  return (
    <section
      aria-label="Guía interactiva para nuevos usuarios"
      className="mb-4 max-w-7xl mx-auto rounded-[14px] border border-[#6E8B14]/45 bg-[var(--studio-surface)] p-4 shadow-sm space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-[9px] bg-[#B4D927]/15 border border-[#6E8B14]/35 flex items-center justify-center shrink-0 mt-0.5">
            {current.icon}
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[10.5px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                <Compass className="w-3 h-3" />
                Guía rápida · {stepIdx + 1}/{steps.length}
              </span>
              <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">
                {current.title}
              </h2>
            </div>
            <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed max-w-3xl">
              {current.description}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={dismissGuide}
          aria-label="Ocultar guía rápida"
          className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]">
        <div className="flex flex-wrap items-center gap-2">
          {current.actionLabel && current.onAction && (
            <button
              type="button"
              onClick={current.onAction}
              className="min-h-[34px] px-3 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer transition-colors"
            >
              {current.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={dismissGuide}
            className="min-h-[34px] px-2.5 rounded-[8px] text-[11.5px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
          >
            Entendido, ocultar guía
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="min-h-[34px] px-2.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Anterior</span>
          </button>
          {stepIdx < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="min-h-[34px] px-3 rounded-[8px] border border-[#6E8B14]/45 bg-[#B4D927]/12 text-[11.5px] font-bold text-[#495F08] dark:text-[#CBE766] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Siguiente</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={dismissGuide}
              className="min-h-[34px] px-3 rounded-[8px] bg-[#6E8B14] text-white text-[11.5px] font-bold cursor-pointer"
            >
              Finalizar guía
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
