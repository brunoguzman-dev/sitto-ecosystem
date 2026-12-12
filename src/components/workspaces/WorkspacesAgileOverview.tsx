'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  FolderKanban,
  Laptop,
  LayoutDashboard,
  MapPin,
  Plus,
  Users,
} from 'lucide-react';
import {
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type {
  AgileOverviewTaskRefDto,
  MyWorkSnapshotDto,
  TaskPriority,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { WorkModality } from '@/modules/workspaces/workspaces-rbac';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  PlanePopoverMenu,
  PlaneToolbarHeader,
} from '@/components/studio/PlaneOperatePrimitives';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

export type SeccionDestinoPanel = 'PROYECTOS' | 'EQUIPO' | 'PERFIL' | 'ALL_WORK';

interface WorkspacesAgileOverviewProps {
  onNavigate: (sec: SeccionDestinoPanel) => void;
  onNewTask?: () => void;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string, projectId?: string) => void;
  refreshNonce?: number;
}

type OverviewTab = 'RESUMEN' | 'MIS_TAREAS' | 'PROYECTOS' | 'PRESENCIA';
type TaskSubFilter = 'ASIGNADAS' | 'VENCIDAS' | 'HOY' | 'CREADAS' | 'SUSCRITAS';

const STATUS_OPTIONS: { id: TaskStatus; label: string; dotColor: string }[] = [
  { id: 'BACKLOG', label: 'Backlog', dotColor: '#94A3B8' },
  { id: 'TODO', label: 'Por hacer', dotColor: '#0EA5E9' },
  { id: 'IN_PROGRESS', label: 'En curso', dotColor: '#6E8B14' },
  { id: 'IN_REVIEW', label: 'En revisión', dotColor: '#D97706' },
  { id: 'BLOCKED', label: 'Bloqueada', dotColor: '#DC2626' },
  { id: 'DONE', label: 'Hecha', dotColor: '#16A34A' },
];

const PRIORITY_DOT: Record<TaskPriority, string> = {
  URGENT: 'bg-rose-500',
  HIGH: 'bg-amber-500',
  MEDIUM: 'bg-[#6E8B14]',
  LOW: 'bg-slate-400',
};

const MODALITY_META: Record<
  WorkModality,
  { label: string; badgeCls: string }
> = {
  OFICINA: {
    label: 'Oficina',
    badgeCls:
      'border-[#243016]/40 bg-[#243016]/15 text-[#243016] dark:text-[#A7E6CC]',
  },
  COWORKING: {
    label: 'Externa / Coworking',
    badgeCls:
      'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  REMOTO: {
    label: 'Remoto',
    badgeCls: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  HIBRIDO: {
    label: 'Híbrido',
    badgeCls:
      'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
};

export function WorkspacesAgileOverview({
  onNavigate,
  onNewTask,
  onOpenProject,
  onOpenTask,
  refreshNonce = 0,
}: WorkspacesAgileOverviewProps) {
  const { sesionAuthActiva } = useSittoOpsStore();
  const { mensaje, setMensaje } = useWorkspaceFeedback();

  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<MyWorkSnapshotDto | null>(null);
  const [activeTab, setActiveTab] = useState<OverviewTab>('MIS_TAREAS');
  const [taskFilter, setTaskFilter] = useState<TaskSubFilter>('ASIGNADAS');
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  const loadMyWork = useCallback(async () => {
    try {
      const res = await workspacesFetch<{ myWork: MyWorkSnapshotDto }>(
        '/api/v1/workspaces/my-work'
      );
      setSnapshot(res.data.myWork);
    } catch (err) {
      if (err instanceof WorkspacesClientError && err.status === 401) {
        setSnapshot(null);
      } else {
        setMensaje({
          tipo: 'error',
          texto:
            err instanceof Error
              ? err.message
              : 'No se pudo cargar tu resumen operativo en PostgreSQL.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [setMensaje]);

  useEffect(() => {
    void loadMyWork();
  }, [loadMyWork, refreshNonce]);

  const handleQuickStatusChange = async (
    task: AgileOverviewTaskRefDto,
    nextStatus: TaskStatus
  ) => {
    if (nextStatus === task.status) return;
    setUpdatingTaskId(task.taskId);
    setMensaje(null);
    try {
      await workspacesFetch(`/api/v1/workspaces/tasks/${task.taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setMensaje({
        tipo: 'ok',
        texto: `${task.code} actualizada a ${
          STATUS_OPTIONS.find((s) => s.id === nextStatus)?.label ?? nextStatus
        }.`,
      });
      await loadMyWork();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el estado de la tarea.',
      });
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const esColaborador = sesionAuthActiva?.rol === 'COLABORADOR';

  const visibleTasks: AgileOverviewTaskRefDto[] = snapshot
    ? taskFilter === 'VENCIDAS'
      ? snapshot.overdueTasks
      : taskFilter === 'HOY'
      ? snapshot.dueTodayTasks
      : taskFilter === 'CREADAS'
      ? snapshot.createdTasks
      : taskFilter === 'SUSCRITAS'
      ? snapshot.subscribedTasks ?? []
      : snapshot.assignedTasks
    : [];

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Cabecera compacta estilo Plane Your Work */}
      <PlaneToolbarHeader
        headingLevel="h1"
        icon={LayoutDashboard}
        title={`Mi Trabajo · ${sesionAuthActiva?.nombre || 'Sitto Workspaces'}`}
        subtitle="Prioridades del día, entregas pendientes, avance real de proyectos activos y modalidad del equipo."
        count={snapshot?.totals.assignedOpenCount ?? 0}
        countLabel="abiertas"
        primaryAction={
          !esColaborador && onNewTask
            ? {
                label: 'Nueva tarea',
                icon: Plus,
                onClick: onNewTask,
              }
            : undefined
        }
      />

      {loading && !snapshot ? (
        <WorkspaceLoadingCard text="Sincronizando tareas, proyectos y equipo desde PostgreSQL..." />
      ) : (
        <>
          {/* Máximo 4 KPIs tabular-nums */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab('MIS_TAREAS');
                setTaskFilter('ASIGNADAS');
              }}
              className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 text-left hover:border-[#6E8B14] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
                <span>Asignadas abiertas</span>
                <CheckSquare className="w-4 h-4 text-[#6E8B14]" />
              </div>
              <div className="mt-1.5 sitto-kpi text-[var(--studio-ink)]">
                {snapshot?.totals.assignedOpenCount ?? 0}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('MIS_TAREAS');
                setTaskFilter('VENCIDAS');
              }}
              className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 text-left hover:border-[#6E8B14] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
                <span>Vencidas</span>
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
              <div className="mt-1.5 sitto-kpi text-[var(--studio-ink)]">
                {snapshot?.totals.overdueCount ?? 0}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('MIS_TAREAS');
                setTaskFilter('HOY');
              }}
              className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 text-left hover:border-[#6E8B14] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
                <span>Para hoy</span>
                <CalendarClock className="w-4 h-4 text-amber-500" />
              </div>
              <div className="mt-1.5 sitto-kpi text-[var(--studio-ink)]">
                {snapshot?.totals.dueTodayCount ?? 0}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('PROYECTOS')}
              className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 text-left hover:border-[#6E8B14] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
                <span>Proyectos activos</span>
                <FolderKanban className="w-4 h-4 text-[#6E8B14]" />
              </div>
              <div className="mt-1.5 sitto-kpi text-[var(--studio-ink)]">
                {snapshot?.totals.activeProjectCount ?? 0}
              </div>
            </button>
          </section>

          {/* Tabs rápidas estilo Plane */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--studio-border)] pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'MIS_TAREAS', label: 'Mis Tareas' },
                  { id: 'RESUMEN', label: 'Resumen' },
                  { id: 'PROYECTOS', label: 'Proyectos Activos' },
                  { id: 'PRESENCIA', label: 'Presencia del Equipo' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-[10px] text-[12.5px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#6E8B14] text-white'
                        : 'studio-elevated border border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'MIS_TAREAS' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      id: 'ASIGNADAS',
                      label: 'Asignadas',
                      count: snapshot?.totals.assignedOpenCount ?? 0,
                    },
                    {
                      id: 'VENCIDAS',
                      label: 'Vencidas',
                      count: snapshot?.totals.overdueCount ?? 0,
                    },
                    {
                      id: 'HOY',
                      label: 'Hoy',
                      count: snapshot?.totals.dueTodayCount ?? 0,
                    },
                    {
                      id: 'CREADAS',
                      label: 'Creadas por mí',
                      count: snapshot?.totals.createdOpenCount ?? 0,
                    },
                    {
                      id: 'SUSCRITAS',
                      label: 'Suscritas',
                      count: snapshot?.totals.subscribedCount ?? 0,
                    },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setTaskFilter(sub.id)}
                    className={`min-h-[34px] px-2.5 rounded-[8px] border text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      taskFilter === sub.id
                        ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                        : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    <span>{sub.label}</span>
                    <span className="tabular-nums font-mono text-[10.5px]">
                      {sub.count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* TAB 1: MIS TAREAS (Filas densas tipo Plane + Popover inline) */}
          {activeTab === 'MIS_TAREAS' && (
            <section className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-visible">
              {visibleTasks.length === 0 ? (
                <div className="p-6">
                  <WorkspaceEmptyState
                    title="Sin tareas en esta bandeja"
                    description="No tienes tareas pendientes en este filtro. Abre un proyecto o crea una nueva tarea desde el botón superior."
                  />
                </div>
              ) : (
                <ul className="divide-y divide-[var(--studio-border)]/70">
                  {visibleTasks.map((task) => {
                    const currentStatusMeta =
                      STATUS_OPTIONS.find((s) => s.id === task.status) ??
                      STATUS_OPTIONS[1];
                    return (
                      <li
                        key={task.taskId}
                        className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[var(--studio-elevated)]/55 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenTask?.(task.taskId, task.projectId)}
                          className="flex-1 min-w-0 text-left flex items-center gap-2.5 cursor-pointer"
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              PRIORITY_DOT[task.priority] ?? PRIORITY_DOT.MEDIUM
                            }`}
                          />
                          <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[11px] font-semibold text-[var(--studio-muted)] shrink-0 w-[68px]">
                            {task.code}
                          </span>
                          <span className="text-[13px] font-medium text-[var(--studio-ink)] truncate">
                            {task.title}
                          </span>
                          {task.workItemType && (
                            <span
                              className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] text-[10.5px] font-semibold text-[var(--studio-body)] shrink-0"
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: task.workItemType.color }}
                              />
                              {task.workItemType.name}
                            </span>
                          )}
                          {typeof task.estimatePoints === 'number' && (
                            <span className="hidden sm:inline px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] text-[10.5px] font-mono tabular-nums text-[var(--studio-muted)] shrink-0">
                              {task.estimatePoints} pts
                            </span>
                          )}
                          <span className="hidden md:inline px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[10.5px] text-[var(--studio-muted)] shrink-0">
                            {task.projectName}
                          </span>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          {task.dueAt && (
                            <span className="text-[11px] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-muted)]">
                              {task.dueAt.slice(0, 10)}
                            </span>
                          )}
                          <PlanePopoverMenu<TaskStatus>
                            align="right"
                            widthClass="w-44"
                            ariaLabel={`Cambiar estado de ${task.code}`}
                            disabled={updatingTaskId === task.taskId}
                            value={task.status}
                            options={STATUS_OPTIONS.map((opt) => ({
                              value: opt.id,
                              label: opt.label,
                              dotColor: opt.dotColor,
                            }))}
                            onSelect={(nextStatus) => {
                              void handleQuickStatusChange(task, nextStatus).then(() => {
                                emitSittoToast({
                                  titulo: `Estado actualizado (${task.code})`,
                                  mensaje: `Movida a ${STATUS_OPTIONS.find((o) => o.id === nextStatus)?.label ?? nextStatus}`,
                                  codigoReferencia: task.code,
                                  nivel: 'success',
                                });
                              });
                            }}
                            trigger={
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-medium text-[var(--studio-ink)] transition-colors">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: currentStatusMeta.dotColor }}
                                />
                                <span>{currentStatusMeta.label}</span>
                              </span>
                            }
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* TAB RESUMEN PERSONAL (5 State Groups estilo Plane Your Work) */}
          {activeTab === 'RESUMEN' && snapshot && (
            <section className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                    Resumen de tus asignaciones por etapa
                  </h2>
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    Distribución en tiempo real de tus elementos activos entre los 5 grupos de estado.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('ALL_WORK')}
                  className="px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Explorar Todo el Trabajo</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {(
                  [
                    { key: 'BACKLOG', label: 'Backlog', color: '#94A3B8' },
                    { key: 'UNSTARTED', label: 'Por iniciar', color: '#0EA5E9' },
                    { key: 'STARTED', label: 'En curso', color: '#6E8B14' },
                    { key: 'COMPLETED', label: 'Completado', color: '#16A34A' },
                    { key: 'CANCELLED', label: 'Cancelado', color: '#64748B' },
                  ] as const
                ).map((sg) => (
                  <div
                    key={sg.key}
                    className="p-3.5 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--studio-muted)]">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sg.color }} />
                      <span>{sg.label}</span>
                    </div>
                    <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
                      {snapshot.stateGroupSummary?.[sg.key] ?? 0}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* TAB 2: PROYECTOS ACTIVOS (Progreso real por state_group) */}
          {activeTab === 'PROYECTOS' && (
            <section>
              {!snapshot || snapshot.activeProjects.length === 0 ? (
                <WorkspaceEmptyState
                  title="Sin proyectos activos"
                  description="Crea tu primer proyecto operativo para organizar tableros Kanban, vistas y fechas clave."
                  action={
                    <button
                      type="button"
                      onClick={() => onNavigate('PROYECTOS')}
                      className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
                    >
                      Abrir Proyectos
                    </button>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {snapshot.activeProjects.map((proj) => (
                    <button
                      key={proj.projectId}
                      type="button"
                      onClick={() => {
                        onOpenProject?.(proj.projectId);
                        onNavigate('PROYECTOS');
                      }}
                      className="studio-card rounded-[16px] p-4 text-left space-y-3 hover:border-[#6E8B14] transition-colors cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                            {proj.code}
                          </span>
                          <h3 className="text-[14.5px] font-bold text-[var(--studio-ink)] truncate mt-0.5">
                            {proj.name}
                          </h3>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-1" />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11.5px] text-[var(--studio-muted)]">
                          <span>Avance (Completed / Activas)</span>
                          <span className="font-mono font-bold tabular-nums text-[var(--studio-ink)]">
                            {proj.progressPct}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--studio-elevated)] border border-[var(--studio-border)] overflow-hidden">
                          <div
                            className="h-full bg-[#6E8B14] transition-all"
                            style={{ width: `${proj.progressPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--studio-muted)] tabular-nums pt-1 border-t border-[var(--studio-border)]">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14]" />
                          {proj.doneCount}/{proj.taskCount} tareas
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          {proj.memberCount} miembros
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: PRESENCIA DEL EQUIPO */}
          {activeTab === 'PRESENCIA' && (
            <section className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(['OFICINA', 'REMOTO', 'HIBRIDO', 'COWORKING'] as WorkModality[]).map(
                  (mod) => {
                    const meta = MODALITY_META[mod];
                    const Icon =
                      mod === 'OFICINA'
                        ? Building2
                        : mod === 'REMOTO'
                        ? Laptop
                        : mod === 'COWORKING'
                        ? MapPin
                        : Users;
                    return (
                      <div
                        key={mod}
                        className="studio-card rounded-[14px] p-4 flex items-center justify-between"
                      >
                        <div>
                          <div className="text-[11.5px] font-medium text-[var(--studio-muted)]">
                            {meta.label}
                          </div>
                          <div className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums mt-0.5">
                            {snapshot?.modalityBreakdown?.[mod] ?? 0}
                          </div>
                        </div>
                        <Icon className="w-4 h-4 text-[#6E8B14]" />
                      </div>
                    );
                  }
                )}
              </div>

              {!snapshot || snapshot.teamPresenceToday.length === 0 ? (
                <WorkspaceEmptyState
                  title="Sin miembros registrados aún"
                  description="Agrega integrantes a tus proyectos o células de trabajo para visualizar su modalidad diaria."
                  action={
                    <button
                      type="button"
                      onClick={() => onNavigate('EQUIPO')}
                      className="min-h-[40px] px-4 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                    >
                      Gestionar Equipos
                    </button>
                  }
                />
              ) : (
                <div className="studio-card rounded-[16px] overflow-hidden">
                  <ul className="divide-y divide-[var(--studio-border)]">
                    {snapshot.teamPresenceToday.map((member) => {
                      const meta =
                        MODALITY_META[member.workModality] ??
                        MODALITY_META.HIBRIDO;
                      return (
                        <li
                          key={member.sittoAccountId}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                              {member.fullName}
                            </div>
                            <div className="text-[11.5px] font-mono text-[var(--studio-muted)] truncate">
                              @{member.handle} · {member.projectName || member.projectCode || 'Equipo'}
                            </div>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-[7px] border text-[11px] font-semibold shrink-0 ${meta.badgeCls}`}
                          >
                            {meta.label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
