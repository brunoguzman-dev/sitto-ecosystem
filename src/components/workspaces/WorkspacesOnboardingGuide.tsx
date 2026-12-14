'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  FolderKanban,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Settings,
  Ticket,
  Users,
  X,
} from 'lucide-react';

const ONBOARDING_STORAGE_KEY = 'sitto_ws_tutorial_seen_v2';
const FIRST_TOUR_PENDING_KEY = 'sitto_ws_first_tour_pending';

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

type GuideKey = 'PANEL' | 'ALL_WORK' | 'PROYECTOS' | 'INITIATIVES' | 'DASHBOARDS' | 'EQUIPO' | 'CUENTA';

interface GuideTopic {
  label: string;
  title: string;
  steps: string[];
}

const GUIDE_TOPICS: Record<GuideKey, GuideTopic> = {
  PANEL: {
    label: 'Panel',
    title: 'Panel Ágil: tu día de un vistazo',
    steps: [
      'Aquí ves tus tareas asignadas, las que vencen hoy y el avance de tus proyectos activos.',
      'Usá "Nueva tarea" para crear una tarea rápida y "Ir a Proyectos" para abrir un tablero.',
      'Cambiá de workspace desde el selector arriba a la izquierda.',
    ],
  },
  ALL_WORK: {
    label: 'Todo el trabajo',
    title: 'Todo el Trabajo: todas tus tareas juntas',
    steps: [
      'Reúne las tareas de todos tus proyectos en una sola lista.',
      'Filtrá por estado, prioridad o persona para encontrar lo que necesitás.',
      'Tocá una tarea para ver detalle, comentarios y adjuntos.',
    ],
  },
  PROYECTOS: {
    label: 'Proyectos',
    title: 'Proyectos: tablero, lista, tabla y cronograma',
    steps: [
      'Creá un proyecto con "Nuevo proyecto" y organizá tareas por columnas.',
      'Cambiá entre Board, Lista, Tabla y Cronograma con las pestañas superiores.',
      'Desde "Ajustes" del proyecto invitás gente con un enlace o por @usuario.',
    ],
  },
  INITIATIVES: {
    label: 'Iniciativas',
    title: 'Iniciativas: objetivos que agrupan proyectos',
    steps: [
      'Una iniciativa agrupa varios proyectos bajo un objetivo mayor.',
      'Seguí el avance total sin abrir cada proyecto.',
    ],
  },
  DASHBOARDS: {
    label: 'Dashboards',
    title: 'Dashboards: métricas de tu trabajo',
    steps: [
      'Visualizá tareas completadas, carga por persona y estado de proyectos.',
      'Ajustá el rango de fechas con los botones 7d, 30d y 90d.',
    ],
  },
  EQUIPO: {
    label: 'Equipos',
    title: 'Equipos: quién es quién',
    steps: [
      'En "Miembros" ves a todas las personas del workspace agrupadas por rol.',
      'Tocá a cualquiera para abrir su perfil público.',
      'En "Por proyecto" ves quiénes participan de cada proyecto.',
    ],
  },
  CUENTA: {
    label: 'Configuración',
    title: 'Configuración: todo en un solo lugar',
    steps: [
      'Workspace: nombre, color y logo. Afecta solo al workspace activo.',
      'Proyectos, Invitaciones y Tipos y Flujos: ajustes por proyecto y códigos para sumar gente.',
      'Seguridad y Privacidad: aplica a tu cuenta Sitto ID en todos tus workspaces.',
    ],
  },
};

const GUIDE_ORDER: GuideKey[] = ['PANEL', 'ALL_WORK', 'PROYECTOS', 'INITIATIVES', 'DASHBOARDS', 'EQUIPO', 'CUENTA'];

interface ProductTourStep {
  title: string;
  description: string;
  tip: string;
  icon: typeof Compass;
}

const PRODUCT_TOUR_STEPS: ProductTourStep[] = [
  {
    title: '1. Elegí o creá tu Workspace',
    description:
      'En el menú superior izquierdo cambiás entre tus espacios de trabajo o creás uno nuevo con tu color y logo.',
    tip: 'Cada workspace mantiene sus propios proyectos, equipos y permisos totalmente separados.',
    icon: Layers,
  },
  {
    title: '2. Revisá tu Panel Ágil',
    description:
      'Al entrar ves únicamente las tareas y proyectos del workspace seleccionado: pendientes del día, vencidas y avance.',
    tip: 'Si tenés un código de invitación, podés canjearlo en segundos desde el selector.',
    icon: LayoutDashboard,
  },
  {
    title: '3. Trabajá en Proyectos y Kanban',
    description:
      'Creá proyectos y mové tarjetas entre columnas al instante: los cambios se guardan sin trabar tu tablero.',
    tip: 'Alterná entre Board, Lista, Tabla y Cronograma con un toque.',
    icon: FolderKanban,
  },
  {
    title: '4. Sumá gente en Equipos e Invitaciones',
    description:
      'En Equipos ves a todos los miembros del workspace y de cada proyecto. Tocá a cualquier persona para ver su perfil público.',
    tip: 'Compartí un enlace directo de invitación válido por 7 días desde los ajustes de tu proyecto.',
    icon: Users,
  },
  {
    title: '5. Todo bajo control en Configuración y Sitto ID',
    description:
      'Ajustes del workspace, proyectos, flujos, invitaciones y privacidad están reunidos en Configuración, y tu cuenta 2FA en Sitto ID.',
    tip: 'Siempre podés abrir "? Tutorial" arriba a la derecha para repasar cualquier vista.',
    icon: Settings,
  },
];

function toGuideKey(section?: string): GuideKey {
  if (section === 'PERFIL') return 'CUENTA';
  return (GUIDE_ORDER as string[]).includes(section ?? '') ? (section as GuideKey) : 'PANEL';
}

/**
 * Product Tour inicial (5 pasos tras registro) + Tutorial flotante por vista bajo demanda.
 */
export function WorkspacesOnboardingGuide({
  forceOpenNonce = 0,
  section,
  onOpenJoinCode,
  onOpenProjects,
  onOpenSettings,
}: {
  forceOpenNonce?: number;
  section?: string;
  onOpenJoinCode: () => void;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pill, setPill] = useState(false);
  const [mode, setMode] = useState<'TOUR' | 'BY_VIEW'>('BY_VIEW');
  const [tourIdx, setTourIdx] = useState(0);
  const [topic, setTopic] = useState<GuideKey>(toGuideKey(section));

  useEffect(() => {
    try {
      const tourPending = window.localStorage.getItem(FIRST_TOUR_PENDING_KEY) === '1';
      if (tourPending) {
        setMode('TOUR');
        setTourIdx(0);
        setOpen(true);
        return;
      }
      if (window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== '1') setPill(true);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (forceOpenNonce > 0) {
      setMode('BY_VIEW');
      setTopic(toGuideKey(section));
      setOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceOpenNonce]);

  const markSeen = () => {
    setPill(false);
    try {
      window.localStorage.removeItem(FIRST_TOUR_PENDING_KEY);
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const close = () => {
    setOpen(false);
    markSeen();
  };

  if (typeof document === 'undefined') return null;
  const t = GUIDE_TOPICS[topic];
  const tourStep = PRODUCT_TOUR_STEPS[tourIdx] ?? PRODUCT_TOUR_STEPS[0];
  const TourIcon = tourStep.icon;

  return createPortal(
    <>
      {pill && !open && (
        <div className="fixed bottom-20 right-4 z-[60] flex items-center gap-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] py-1 pl-3 pr-1 text-xs shadow-lg lg:bottom-5">
          <button
            type="button"
            onClick={() => {
              setMode('TOUR');
              setTourIdx(0);
              setOpen(true);
            }}
            className="flex min-h-[36px] items-center gap-1.5 font-semibold text-[var(--studio-ink)] cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5 text-[#6E8B14]" />
            ¿Primera vez? Ver recorrido
          </button>
          <button
            type="button"
            onClick={markSeen}
            aria-label="Ocultar sugerencia"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[105] flex items-end justify-center bg-black/45 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Tutorial de Workspaces"
          onClick={close}
        >
          <div
            className="max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMode('TOUR')}
                  className={`min-h-[32px] rounded-full border px-3 text-xs font-semibold cursor-pointer ${
                    mode === 'TOUR'
                      ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[var(--studio-ink)]'
                      : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  Recorrido inicial ({tourIdx + 1}/{PRODUCT_TOUR_STEPS.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMode('BY_VIEW')}
                  className={`min-h-[32px] rounded-full border px-3 text-xs font-semibold cursor-pointer ${
                    mode === 'BY_VIEW'
                      ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[var(--studio-ink)]'
                      : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  Por vista
                </button>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Cerrar tutorial"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {mode === 'TOUR' ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#6E8B14]">
                    <TourIcon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-base font-semibold tracking-tight text-[var(--studio-ink)]">
                      {tourStep.title}
                    </h2>
                    <p className="text-sm text-[var(--studio-body)] leading-relaxed">
                      {tourStep.description}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 text-xs text-[var(--studio-body)]">
                  {tourStep.tip}
                </div>

                <div className="flex gap-1.5" aria-hidden="true">
                  {PRODUCT_TOUR_STEPS.map((st, idx) => (
                    <span
                      key={st.title}
                      className={`h-1.5 flex-1 rounded-full transition-colors ${
                        idx <= tourIdx ? 'bg-[#6E8B14]' : 'bg-[var(--studio-border)]'
                      }`}
                    />
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--studio-border)] pt-3">
                  <button
                    type="button"
                    onClick={close}
                    className="min-h-[38px] px-2.5 text-xs font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                  >
                    Omitir tour
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={tourIdx === 0}
                      onClick={() => setTourIdx((i) => Math.max(0, i - 1))}
                      className="flex min-h-[38px] items-center gap-1 rounded-[9px] border border-[var(--studio-border)] px-3 text-xs font-semibold text-[var(--studio-body)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Anterior
                    </button>
                    {tourIdx < PRODUCT_TOUR_STEPS.length - 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setTourIdx((i) => Math.min(PRODUCT_TOUR_STEPS.length - 1, i + 1))
                        }
                        className="flex min-h-[38px] items-center gap-1 rounded-[9px] bg-[#6E8B14] px-3.5 text-xs font-semibold text-white hover:bg-[#556D10] cursor-pointer"
                      >
                        Siguiente
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={close}
                        className="flex min-h-[38px] items-center gap-1 rounded-[9px] bg-[#6E8B14] px-4 text-xs font-semibold text-white hover:bg-[#556D10] cursor-pointer"
                      >
                        Empezar a trabajar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <h2 className="text-base font-semibold tracking-tight text-[var(--studio-ink)]">
                  {t.title}
                </h2>

                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Vistas">
                  {GUIDE_ORDER.map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={k === topic}
                      onClick={() => setTopic(k)}
                      className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold cursor-pointer ${
                        k === topic
                          ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[var(--studio-ink)]'
                          : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                      }`}
                    >
                      {GUIDE_TOPICS[k].label}
                    </button>
                  ))}
                </div>

                <ol className="space-y-2.5">
                  {t.steps.map((step, i) => (
                    <li key={step} className="flex gap-2.5 text-sm text-[var(--studio-body)]">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--studio-elevated)] text-xs font-semibold tabular-nums text-[var(--studio-ink)]">
                        {i + 1}
                      </span>
                      <span className="pt-0.5">{step}</span>
                    </li>
                  ))}
                </ol>

                <div className="flex flex-wrap gap-2 border-t border-[var(--studio-border)] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onOpenJoinCode();
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-[9px] border border-[var(--studio-border)] px-3 text-xs font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer"
                  >
                    <Ticket className="h-3.5 w-3.5" /> Unirme con código
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onOpenProjects();
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-[9px] border border-[var(--studio-border)] px-3 text-xs font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer"
                  >
                    <FolderKanban className="h-3.5 w-3.5" /> Ir a Proyectos
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onOpenSettings();
                    }}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-[9px] bg-[#6E8B14] px-3 text-xs font-semibold text-white hover:bg-[#556D10] cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5" /> Configuración
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
