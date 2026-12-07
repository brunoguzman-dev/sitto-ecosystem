'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckSquare,
  Compass,
  FolderKanban,
  MapPin,
  Plus,
  UserCircle2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  SITTO_MANAGED_SPACES,
  WORKSPACE_CATEGORY_META,
  type WorkspacePublicCategory,
} from '@/data/sitto-workspaces-network';
import { formatearGuaranies } from '@/lib/formatters';
import type { WorkspacesOverviewDto } from '@/modules/workspaces/workspaces-pg';
import type {
  AgileOverviewSnapshotDto,
  TaskPriority,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export type SeccionDestinoPanel =
  | 'PROYECTOS'
  | 'EQUIPO'
  | 'ESPACIOS'
  | 'WALLET'
  | 'PERFIL';

interface WorkspacesAgileOverviewProps {
  onNavigate: (sec: SeccionDestinoPanel) => void;
  onNewTask?: () => void;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string, projectId?: string) => void;
  refreshNonce?: number;
}

const CATEGORIAS_ORDEN: WorkspacePublicCategory[] = [
  'COWORKINGS',
  'OFICINAS_PRIVADAS',
  'CAFETERIAS',
  'OTROS',
];

const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  BACKLOG: 'Backlog',
  TODO: 'Por hacer',
  IN_PROGRESS: 'En curso',
  IN_REVIEW: 'En revisión',
  BLOCKED: 'Bloqueada',
  DONE: 'Hecha',
};

const PRIORITY_DOT: Record<TaskPriority, string> = {
  URGENT: 'bg-rose-500',
  HIGH: 'bg-amber-500',
  MEDIUM: 'bg-[#6E8B14]',
  LOW: 'bg-slate-400',
};

export function WorkspacesAgileOverview({
  onNavigate,
  onNewTask,
  onOpenProject,
  onOpenTask,
  refreshNonce = 0,
}: WorkspacesAgileOverviewProps) {
  const { sesionAuthActiva, tareas, miembros, politicaModalidad } =
    useSittoOpsStore();

  const [overview, setOverview] = useState<WorkspacesOverviewDto | null>(null);
  const [agileSnapshot, setAgileSnapshot] =
    useState<AgileOverviewSnapshotDto | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/workspaces/overview', {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok?: boolean;
            overview?: WorkspacesOverviewDto;
            agileSnapshot?: AgileOverviewSnapshotDto;
          } | null
        ) => {
          if (!active || !data?.ok) return;
          if (data.overview) setOverview(data.overview);
          if (data.agileSnapshot) setAgileSnapshot(data.agileSnapshot);
        }
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [refreshNonce]);

  const esColaborador = sesionAuthActiva?.rol === 'COLABORADOR';
  const localOpenTasks = Array.isArray(tareas)
    ? tareas.filter((t) => t.estado !== 'COMPLETADA').length
    : 0;
  const localMembersCount = Array.isArray(miembros) ? miembros.length : 0;

  const projectsCount =
    agileSnapshot && agileSnapshot.totals.activeProjectCount > 0
      ? agileSnapshot.totals.activeProjectCount
      : overview
        ? Math.max(overview.projectsCount, 1)
        : 1;
  const openTasksCount =
    agileSnapshot && agileSnapshot.totals.openTaskCount > 0
      ? agileSnapshot.totals.openTaskCount
      : overview
        ? Math.max(overview.openTasksCount, localOpenTasks)
        : localOpenTasks;
  const spacesCount = overview?.spacesCount ?? SITTO_MANAGED_SPACES.length;
  const walletAvailable = overview?.walletAvailablePyg ?? 0;

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      {/* Cabecera Panel Ágil */}
      <section className="relative overflow-hidden studio-card rounded-[16px] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 sitto-hero-glow"
        />
        <div className="relative space-y-1">
          <h1 className="text-[20px] sm:text-[23px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
            Panel Ágil · {sesionAuthActiva?.nombre || 'Sitto Workspaces'}
          </h1>
          <p className="text-[13px] text-[var(--studio-body)] max-w-2xl">
            {politicaModalidad?.organizacionNombre
              ? `${politicaModalidad.organizacionNombre} · Control ágil de proyectos, equipo, espacios en Asunción y Central y Sitto Wallet.`
              : 'Coordiná tus proyectos, tareas Kanban, reservas de espacios y créditos Sitto Wallet desde un solo lugar.'}
          </p>
        </div>

        <div className="relative flex flex-wrap items-center gap-2 shrink-0">
          {!esColaborador && onNewTask && (
            <button
              type="button"
              onClick={onNewTask}
              className="min-h-[40px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva tarea</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('ESPACIOS')}
            className="min-h-[40px] px-3.5 py-2 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Compass className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Explorar Espacios</span>
          </button>
        </div>
      </section>

      {/* 4 KPIs Principales (tabular-nums) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('PROYECTOS')}
          className="text-left p-4 rounded-[16px] studio-card hover:border-[#6E8B14] transition-colors cursor-pointer space-y-1"
        >
          <div className="flex items-center justify-between text-[11.5px] text-[var(--studio-muted)] font-semibold">
            <span>Proyectos Activos</span>
            <FolderKanban className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          </div>
          <p className="text-[24px] font-extrabold text-[var(--studio-ink)] tabular-nums tracking-[-0.03em]">
            {projectsCount}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
            {openTasksCount} tareas abiertas
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('EQUIPO')}
          className="text-left p-4 rounded-[16px] studio-card hover:border-[#6E8B14] transition-colors cursor-pointer space-y-1"
        >
          <div className="flex items-center justify-between text-[11.5px] text-[var(--studio-muted)] font-semibold">
            <span>Equipo Vinculado</span>
            <Users className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          </div>
          <p className="text-[24px] font-extrabold text-[var(--studio-ink)] tabular-nums tracking-[-0.03em]">
            {localMembersCount}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)]">
            Modalidad híbrida y horarios
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ESPACIOS')}
          className="text-left p-4 rounded-[16px] studio-card hover:border-[#6E8B14] transition-colors cursor-pointer space-y-1"
        >
          <div className="flex items-center justify-between text-[11.5px] text-[var(--studio-muted)] font-semibold">
            <span>Espacios en Red</span>
            <MapPin className="w-4 h-4 text-[#495F08] dark:text-[#6E8B14]" />
          </div>
          <p className="text-[24px] font-extrabold text-[var(--studio-ink)] tabular-nums tracking-[-0.03em]">
            {spacesCount}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
            {overview?.upcomingReservationsCount ?? 0} reservas próximas
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('WALLET')}
          className="text-left p-4 rounded-[16px] studio-card hover:border-[#6E8B14] transition-colors cursor-pointer space-y-1"
        >
          <div className="flex items-center justify-between text-[11.5px] text-[var(--studio-muted)] font-semibold">
            <span>Sitto Wallet</span>
            <Wallet className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          </div>
          <p className="text-[22px] font-extrabold text-[var(--studio-ink)] tabular-nums tracking-[-0.02em] truncate">
            Gs. {formatearGuaranies(walletAvailable)}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)]">
            Créditos para reservas y sedes
          </p>
        </button>
      </section>

      {/* Accesos Ágiles + Categorías de Espacios */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-5 studio-card rounded-[16px] p-5 space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Accesos Rápidos de Operación
          </h2>
          <div className="space-y-2">
            {(
              [
                {
                  sec: 'PROYECTOS' as const,
                  title: 'Tablero de Proyectos y Kanban',
                  desc: 'Prioridades, entregables, checklists y foro por tarea.',
                  icon: <CheckSquare className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />,
                },
                {
                  sec: 'EQUIPO' as const,
                  title: 'Equipo y Modalidad Semanal',
                  desc: 'Coordiná días presenciales, remotos y puestos en sede.',
                  icon: <Users className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />,
                },
                {
                  sec: 'ESPACIOS' as const,
                  title: 'Reservas, Mapa y Check-in',
                  desc: 'Consultá tarifas habilitadas y reservá con Sitto Wallet.',
                  icon: <CalendarCheck className="w-4 h-4 text-[#495F08] dark:text-[#6E8B14]" />,
                },
                {
                  sec: 'PERFIL' as const,
                  title: 'Mi Perfil Sitto ID',
                  desc: 'Configurá tu perfil público en proyectos y datos privados.',
                  icon: <UserCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.sec}
                type="button"
                onClick={() => onNavigate(item.sec)}
                className="w-full p-3 rounded-[12px] studio-elevated hover:border-[#6E8B14] flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="p-2 rounded-[8px] studio-card shrink-0">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                      {item.title}
                    </p>
                    <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                      {item.desc}
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--studio-muted)] shrink-0" />
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 studio-card rounded-[16px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Red Sitto en Asunción y Central
              </h2>
              <p className="text-[11.5px] text-[var(--studio-muted)]">
                4 categorías habilitadas con tarifas y disponibilidad verificadas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('ESPACIOS')}
              className="text-[12px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
            >
              Ver mapa →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {CATEGORIAS_ORDEN.map((cat) => {
              const meta = WORKSPACE_CATEGORY_META[cat];
              const count = SITTO_MANAGED_SPACES.filter(
                (s) => s.publicCategory === cat
              ).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onNavigate('ESPACIOS')}
                  className="text-left p-3.5 rounded-[12px] studio-elevated hover:border-[#6E8B14] space-y-1.5 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                      <span>{meta.plural}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-[6px] studio-card font-mono text-[10.5px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                      {count} sedes
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[var(--studio-muted)] leading-snug">
                    {meta.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Resumen Operativo Real: Proyectos Activos + Mis Tareas + Presencia del Equipo */}
      {agileSnapshot &&
        (agileSnapshot.activeProjects.length > 0 ||
          agileSnapshot.myAssignedTasks.length > 0 ||
          agileSnapshot.urgentOrBlockedTasks.length > 0 ||
          agileSnapshot.teamPresenceToday.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Proyectos activos y progreso */}
            <section className="lg:col-span-5 studio-card rounded-[16px] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
                  <FolderKanban className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
                  Proyectos Activos
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('PROYECTOS')}
                  className="text-[12px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                >
                  Ver tableros →
                </button>
              </div>

              <div className="space-y-2.5">
                {agileSnapshot.activeProjects.map((p) => (
                  <div
                    key={p.projectId}
                    className="studio-elevated rounded-[12px] border border-[var(--studio-border)] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                            {p.code}
                          </span>
                          <span className="text-[13px] font-bold text-[var(--studio-ink)] truncate">
                            {p.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                          {p.doneCount}/{p.taskCount} tareas · {p.memberCount}{' '}
                          integrantes
                          {p.blockedCount > 0
                            ? ` · ${p.blockedCount} bloqueadas`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenProject) {
                            onOpenProject(p.projectId);
                          } else {
                            onNavigate('PROYECTOS');
                          }
                        }}
                        className="shrink-0 text-[11.5px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                      >
                        Abrir Kanban →
                      </button>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--studio-surface)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${p.progressPct}%`,
                          backgroundColor: p.color || '#6E8B14',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Mis Tareas y Bloqueos/Urgencias */}
            <section className="lg:col-span-4 studio-card rounded-[16px] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
                  <CheckSquare className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
                  Mis Tareas y Urgencias
                </h2>
                <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold text-[var(--studio-muted)] tabular-nums">
                  {agileSnapshot.totals.myOpenTaskCount} asignadas
                </span>
              </div>

              <div className="space-y-2">
                {(agileSnapshot.myAssignedTasks.length > 0
                  ? agileSnapshot.myAssignedTasks
                  : agileSnapshot.urgentOrBlockedTasks
                )
                  .slice(0, 5)
                  .map((t) => (
                    <button
                      key={t.taskId}
                      type="button"
                      onClick={() => {
                        if (onOpenTask) {
                          onOpenTask(t.taskId, t.projectId);
                        } else {
                          onNavigate('PROYECTOS');
                        }
                      }}
                      className="w-full text-left p-2.5 rounded-[12px] studio-elevated hover:border-[#6E8B14] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            PRIORITY_DOT[t.priority]
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
                            <span className="font-mono text-[#495F08] dark:text-[#CBE766] mr-1.5 tabular-nums">
                              {t.code}
                            </span>
                            {t.title}
                          </p>
                          <p className="text-[10.5px] text-[var(--studio-muted)]">
                            {t.areaTag} · {TASK_STATUS_LABEL[t.status]}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                    </button>
                  ))}
                {agileSnapshot.myAssignedTasks.length === 0 &&
                  agileSnapshot.urgentOrBlockedTasks.length === 0 && (
                    <p className="text-xs text-[var(--studio-muted)] py-3">
                      Sin pendientes críticos asignados.
                    </p>
                  )}
              </div>
            </section>

            {/* Presencia del Equipo Hoy */}
            <section className="lg:col-span-3 studio-card rounded-[16px] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
                  Equipo Hoy
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('EQUIPO')}
                  className="text-[11.5px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                >
                  Gestionar →
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                <div className="studio-elevated rounded-lg px-2.5 py-1.5 flex justify-between">
                  <span className="text-[var(--studio-muted)]">Oficina</span>
                  <strong className="text-[var(--studio-ink)]">
                    {agileSnapshot.modalityBreakdown.OFICINA}
                  </strong>
                </div>
                <div className="studio-elevated rounded-lg px-2.5 py-1.5 flex justify-between">
                  <span className="text-[var(--studio-muted)]">Cowork</span>
                  <strong className="text-[var(--studio-ink)]">
                    {agileSnapshot.modalityBreakdown.COWORKING}
                  </strong>
                </div>
                <div className="studio-elevated rounded-lg px-2.5 py-1.5 flex justify-between">
                  <span className="text-[var(--studio-muted)]">Remoto</span>
                  <strong className="text-[var(--studio-ink)]">
                    {agileSnapshot.modalityBreakdown.REMOTO}
                  </strong>
                </div>
                <div className="studio-elevated rounded-lg px-2.5 py-1.5 flex justify-between">
                  <span className="text-[var(--studio-muted)]">Híbrido</span>
                  <strong className="text-[var(--studio-ink)]">
                    {agileSnapshot.modalityBreakdown.HIBRIDO}
                  </strong>
                </div>
              </div>

              <div className="space-y-1.5">
                {agileSnapshot.teamPresenceToday.slice(0, 5).map((m) => (
                  <div
                    key={m.sittoAccountId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate font-mono font-medium text-[var(--studio-ink)]">
                      @{m.handle}
                    </span>
                    <span className="shrink-0 font-bold text-[#495F08] dark:text-[#CBE766]">
                      {m.workModality}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
    </div>
  );
}
