'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  GanttChartSquare,
} from 'lucide-react';
import type {
  ProjectSummaryDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export interface WorkspacesProjectCalendarViewProps {
  project: ProjectSummaryDto;
  tasks: TaskSummaryDto[];
  onOpenTask: (taskId: string) => void;
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const STATUS_BADGE: Record<TaskStatus, { label: string; cls: string }> = {
  BACKLOG: {
    label: 'Backlog',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]',
  },
  TODO: {
    label: 'Pendiente',
    cls: 'border-[var(--studio-border-strong)] bg-[var(--studio-elevated)] text-[var(--studio-body)]',
  },
  IN_PROGRESS: {
    label: 'En progreso',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  IN_REVIEW: {
    label: 'En revisión',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
  BLOCKED: {
    label: 'Bloqueada',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
  DONE: {
    label: 'Hecho',
    cls: 'border-[#6E8B14]/50 bg-[#6E8B14]/15 text-[#495F08] dark:text-[#CBE766]',
  },
};

const PRIORITY_DOT: Record<TaskPriority, string> = {
  URGENT: 'bg-rose-500',
  HIGH: 'bg-amber-500',
  MEDIUM: 'bg-[#6E8B14]',
  LOW: 'bg-slate-400',
};

function toDayKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMonthTitle(year: number, monthIndex: number): string {
  try {
    return new Intl.DateTimeFormat('es-PY', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, monthIndex, 1)));
  } catch {
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  }
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-PY', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function WorkspacesProjectCalendarView({
  project,
  tasks,
  onOpenTask,
}: WorkspacesProjectCalendarViewProps) {
  const [subMode, setSubMode] = useState<'CALENDARIO' | 'CRONOGRAMA'>('CALENDARIO');
  const now = useMemo(() => new Date(), []);
  const [cursorYear, setCursorYear] = useState(now.getUTCFullYear());
  const [cursorMonth, setCursorMonth] = useState(now.getUTCMonth());

  const todayKey = useMemo(() => toDayKey(new Date()), []);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, TaskSummaryDto[]>();
    for (const t of tasks) {
      if (!t.dueAt) continue;
      const key = t.dueAt.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    return map;
  }, [tasks]);

  const milestonesByDay = useMemo(() => {
    const map = new Map<string, { id: string; title: string; done: boolean }[]>();
    if (project.startDate) {
      const list = map.get(project.startDate) ?? [];
      list.push({ id: 'proj-start', title: 'Inicio proyecto', done: true });
      map.set(project.startDate, list);
    }
    if (project.targetDate) {
      const list = map.get(project.targetDate) ?? [];
      list.push({
        id: 'proj-target',
        title: 'Objetivo entrega',
        done: project.status === 'COMPLETED',
      });
      map.set(project.targetDate, list);
    }
    for (const ms of project.milestones ?? []) {
      if (!ms.dueDate) continue;
      const list = map.get(ms.dueDate) ?? [];
      list.push({ id: ms.id, title: ms.title, done: ms.done });
      map.set(ms.dueDate, list);
    }
    return map;
  }, [project]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(cursorYear, cursorMonth, 1));
    const startWeekday = (firstOfMonth.getUTCDay() + 6) % 7; // 0 = Lun .. 6 = Dom
    const gridStart = new Date(Date.UTC(cursorYear, cursorMonth, 1 - startWeekday));
    const cells: Array<{
      key: string;
      dayNum: number;
      inMonth: boolean;
      isToday: boolean;
    }> = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(gridStart);
      d.setUTCDate(gridStart.getUTCDate() + i);
      const key = toDayKey(d);
      cells.push({
        key,
        dayNum: d.getUTCDate(),
        inMonth: d.getUTCMonth() === cursorMonth,
        isToday: key === todayKey,
      });
    }
    return cells;
  }, [cursorYear, cursorMonth, todayKey]);

  const overdueTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.status !== 'DONE' &&
          t.dueAt !== null &&
          t.dueAt.slice(0, 10) < todayKey
      ),
    [tasks, todayKey]
  );

  const undatedTasks = useMemo(
    () => tasks.filter((t) => !t.dueAt && t.status !== 'DONE'),
    [tasks]
  );

  const timelineData = useMemo(() => {
    const dated = tasks.filter((t) => Boolean(t.dueAt || t.startAt));
    const timestamps: number[] = [];
    if (project.startDate) {
      timestamps.push(new Date(`${project.startDate}T00:00:00Z`).getTime());
    }
    if (project.targetDate) {
      timestamps.push(new Date(`${project.targetDate}T23:59:59Z`).getTime());
    }
    for (const t of dated) {
      const s = t.startAt ?? t.createdAt;
      const e = t.dueAt ?? t.startAt ?? t.createdAt;
      timestamps.push(new Date(s).getTime(), new Date(e).getTime());
    }
    if (timestamps.length === 0) {
      const base = Date.now();
      timestamps.push(base - 7 * 86400000, base + 14 * 86400000);
    }
    const minTs = Math.min(...timestamps);
    const maxTs = Math.max(...timestamps, minTs + 7 * 86400000);
    const span = Math.max(maxTs - minTs, 86400000);

    const rows = dated.map((t) => {
      const startMs = new Date(t.startAt ?? t.createdAt).getTime();
      const endMs = Math.max(
        startMs + 86400000,
        new Date(t.dueAt ?? t.startAt ?? t.createdAt).getTime()
      );
      const leftPct = Math.max(0, Math.min(92, ((startMs - minTs) / span) * 100));
      const widthPct = Math.max(
        6,
        Math.min(100 - leftPct, ((endMs - startMs) / span) * 100)
      );
      return { task: t, leftPct, widthPct };
    });

    return {
      minIso: new Date(minTs).toISOString().slice(0, 10),
      maxIso: new Date(maxTs).toISOString().slice(0, 10),
      rows,
    };
  }, [tasks, project.startDate, project.targetDate]);

  const mobileAgendaDays = useMemo(() => {
    return calendarCells.filter((cell) => {
      if (!cell.inMonth) return false;
      const dayTasks = tasksByDay.get(cell.key) ?? [];
      const dayMilestones = milestonesByDay.get(cell.key) ?? [];
      return dayTasks.length > 0 || dayMilestones.length > 0;
    });
  }, [calendarCells, tasksByDay, milestonesByDay]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(cursorYear, cursorMonth + delta, 1));
    setCursorYear(next.getUTCFullYear());
    setCursorMonth(next.getUTCMonth());
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5">
          <button
            type="button"
            onClick={() => setSubMode('CALENDARIO')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
              subMode === 'CALENDARIO'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Calendario mensual
          </button>
          <button
            type="button"
            onClick={() => setSubMode('CRONOGRAMA')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
              subMode === 'CRONOGRAMA'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <GanttChartSquare className="h-3.5 w-3.5" />
            Cronograma
          </button>
        </div>

        {subMode === 'CALENDARIO' ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Mes anterior"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-1.5 text-[var(--studio-ink)] hover:border-[#6E8B14] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[140px] text-center text-xs font-bold capitalize text-[var(--studio-ink)] tabular-nums">
              {formatMonthTitle(cursorYear, cursorMonth)}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Mes siguiente"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-1.5 text-[var(--studio-ink)] hover:border-[#6E8B14] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const t = new Date();
                setCursorYear(t.getUTCFullYear());
                setCursorMonth(t.getUTCMonth());
              }}
              className="min-h-[40px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
            >
              Hoy
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3 text-xs text-[var(--studio-muted)] tabular-nums">
            <span>
              Rango: <strong className="text-[var(--studio-ink)]">{formatShortDate(timelineData.minIso)}</strong> →{' '}
              <strong className="text-[var(--studio-ink)]">{formatShortDate(timelineData.maxIso)}</strong>
            </span>
          </div>
        )}
      </div>

      {subMode === 'CALENDARIO' ? (
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
          {/* Agenda cronológica adaptativa en móvil (375px) */}
          <div className="md:hidden studio-card rounded-2xl border border-[var(--studio-border)] p-3.5 space-y-3">
            {mobileAgendaDays.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--studio-muted)]">
                Sin entregables ni vencimientos registrados en este mes.
              </p>
            ) : (
              mobileAgendaDays.map((cell) => {
                const dayTasks = tasksByDay.get(cell.key) ?? [];
                const dayMilestones = milestonesByDay.get(cell.key) ?? [];
                return (
                  <div
                    key={`agenda-${cell.key}`}
                    className={`rounded-xl border p-3 space-y-2 ${
                      cell.isToday
                        ? 'border-[#6E8B14] bg-[#B4D927]/10'
                        : 'border-[var(--studio-border)] bg-[var(--studio-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-[var(--studio-ink)] tabular-nums">
                      <span>{formatShortDate(cell.key)}</span>
                      <span className="text-[11px] font-normal text-[var(--studio-muted)]">
                        {dayTasks.length + dayMilestones.length} evento(s)
                      </span>
                    </div>
                    {dayMilestones.map((ms) => (
                      <div
                        key={`ag-ms-${ms.id}`}
                        className="flex items-center gap-1.5 rounded-lg border border-[#6E8B14]/40 bg-[#B4D927]/15 px-2 py-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766]"
                      >
                        <Flag className="h-3 w-3 shrink-0" />
                        <span>{ms.title}</span>
                      </div>
                    ))}
                    <div className="space-y-1.5">
                      {dayTasks.map((t) => {
                        const isOverdue =
                          t.status !== 'DONE' && cell.key < todayKey;
                        return (
                          <button
                            key={`ag-tk-${t.taskId}`}
                            type="button"
                            onClick={() => onOpenTask(t.taskId)}
                            className={`min-h-[40px] w-full text-left rounded-lg border px-2.5 py-2 text-xs transition cursor-pointer ${
                              isOverdue
                                ? 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                                : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold opacity-80">
                              <span
                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                  PRIORITY_DOT[t.priority]
                                }`}
                              />
                              <span>{t.code}</span>
                            </div>
                            <div className="font-semibold mt-0.5">{t.title}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block xl:col-span-3 studio-card rounded-2xl border border-[var(--studio-border)] overflow-hidden">
            <div className="grid grid-cols-7 border-b border-[var(--studio-border)] bg-[var(--studio-elevated)]">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="px-2 py-2 text-center text-[11px] font-bold text-[var(--studio-muted)]"
                >
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--studio-border)]">
              {calendarCells.map((cell) => {
                const dayTasks = tasksByDay.get(cell.key) ?? [];
                const dayMilestones = milestonesByDay.get(cell.key) ?? [];
                return (
                  <div
                    key={cell.key}
                    className={`min-h-[104px] p-1.5 space-y-1 ${
                      cell.inMonth
                        ? 'bg-[var(--studio-surface)]'
                        : 'bg-[var(--studio-canvas)]/60 opacity-60'
                    } ${cell.isToday ? 'ring-1 ring-inset ring-[#6E8B14]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] font-bold tabular-nums ${
                          cell.isToday
                            ? 'rounded bg-[#6E8B14] px-1.5 py-0.5 text-white'
                            : 'text-[var(--studio-muted)]'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {dayTasks.length > 0 && (
                        <span className="text-[10px] font-semibold text-[var(--studio-muted)] tabular-nums">
                          {dayTasks.length}
                        </span>
                      )}
                    </div>

                    {dayMilestones.map((ms) => (
                      <div
                        key={ms.id}
                        className="flex items-center gap-1 rounded border border-[#6E8B14]/40 bg-[#B4D927]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#495F08] dark:text-[#CBE766] truncate"
                        title={ms.title}
                      >
                        <Flag className="h-2.5 w-2.5 shrink-0" />
                        <span className="truncate">{ms.title}</span>
                      </div>
                    ))}

                    <div className="space-y-1">
                      {dayTasks.slice(0, 3).map((t) => {
                        const isOverdue =
                          t.status !== 'DONE' && cell.key < todayKey;
                        return (
                          <button
                            key={t.taskId}
                            type="button"
                            onClick={() => onOpenTask(t.taskId)}
                            className={`w-full text-left rounded-md border px-1.5 py-1 text-[10.5px] leading-tight transition cursor-pointer ${
                              isOverdue
                                ? 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                                : t.status === 'DONE'
                                ? 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)] line-through'
                                : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)] hover:border-[#6E8B14]'
                            }`}
                          >
                            <div className="flex items-center gap-1">
                              <span
                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                  PRIORITY_DOT[t.priority]
                                }`}
                              />
                              <span className="font-mono text-[9.5px] font-bold opacity-80">
                                {t.code}
                              </span>
                            </div>
                            <div className="truncate font-medium">{t.title}</div>
                          </button>
                        );
                      })}
                      {dayTasks.length > 3 && (
                        <div className="text-[10px] font-semibold text-[#495F08] dark:text-[#CBE766] px-1 tabular-nums">
                          +{dayTasks.length - 3} más
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-4">
            <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                  <AlertTriangle className="h-3.5 w-3.5 text-[#B42318] dark:text-rose-300" />
                  Vencidas
                </span>
                <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-bold text-[#B42318] dark:text-rose-300 tabular-nums">
                  {overdueTasks.length}
                </span>
              </div>
              {overdueTasks.length === 0 ? (
                <p className="text-xs text-[var(--studio-muted)]">
                  Sin tareas vencidas en este proyecto.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {overdueTasks.slice(0, 8).map((t) => (
                    <button
                      key={t.taskId}
                      type="button"
                      onClick={() => onOpenTask(t.taskId)}
                      className="w-full text-left rounded-xl border border-rose-500/30 bg-rose-500/5 p-2 hover:border-rose-500/60"
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[10px] font-bold text-[#B42318] dark:text-rose-300 tabular-nums">
                        <span>{t.code}</span>
                        <span>{formatShortDate(t.dueAt)}</span>
                      </div>
                      <div className="text-xs font-semibold text-[var(--studio-ink)] truncate">
                        {t.title}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--studio-ink)]">
                  <Clock className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                  Sin fecha límite
                </span>
                <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                  {undatedTasks.length}
                </span>
              </div>
              {undatedTasks.length === 0 ? (
                <p className="text-xs text-[var(--studio-muted)]">
                  Todas las tareas abiertas tienen vencimiento asignado.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {undatedTasks.slice(0, 8).map((t) => (
                    <button
                      key={t.taskId}
                      type="button"
                      onClick={() => onOpenTask(t.taskId)}
                      className="w-full text-left rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2 hover:border-[#6E8B14]"
                    >
                      <div className="font-mono text-[10px] font-bold text-[#495F08] dark:text-[#CBE766]">
                        {t.code}
                      </div>
                      <div className="text-xs font-medium text-[var(--studio-ink)] truncate">
                        {t.title}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-4">
          {project.milestones && project.milestones.length > 0 && (
            <div className="space-y-2 pb-3 border-b border-[var(--studio-border)]">
              <div className="text-xs font-bold text-[var(--studio-ink)]">
                Hitos y entregables clave ({project.milestones.filter((m) => m.done).length}/
                {project.milestones.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {project.milestones.map((ms) => (
                  <span
                    key={ms.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium tabular-nums ${
                      ms.done
                        ? 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                        : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{ms.title}</span>
                    {ms.dueDate && (
                      <span className="text-[10.5px] opacity-75">
                        · {formatShortDate(ms.dueDate)}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {timelineData.rows.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--studio-muted)]">
              Asigna fechas de inicio o vencimiento a las tareas para visualizar el cronograma del proyecto.
            </p>
          ) : (
            <div className="space-y-2.5">
              {timelineData.rows.map(({ task, leftPct, widthPct }) => {
                const st = STATUS_BADGE[task.status];
                return (
                  <div
                    key={task.taskId}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-2.5"
                  >
                    <div className="md:col-span-4 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenTask(task.taskId)}
                        className="text-left w-full group"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10.5px] font-bold text-[#495F08] dark:text-[#CBE766]">
                            {task.code}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[var(--studio-ink)] group-hover:underline truncate">
                          {task.title}
                        </div>
                      </button>
                    </div>

                    <div className="md:col-span-6">
                      <div className="relative h-6 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
                        <div
                          className={`absolute top-1 bottom-1 rounded-md ${
                            task.status === 'DONE'
                              ? 'bg-[#6E8B14]/70'
                              : task.status === 'BLOCKED'
                              ? 'bg-rose-500/75'
                              : 'bg-[#6E8B14]'
                          }`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                          }}
                          title={`${formatShortDate(task.startAt ?? task.createdAt)} → ${formatShortDate(task.dueAt)}`}
                        />
                      </div>
                    </div>

                    <div className="md:col-span-2 flex items-center justify-end gap-2 text-[11px] text-[var(--studio-muted)] tabular-nums">
                      <span>{formatShortDate(task.dueAt)}</span>
                      {task.subtaskCount > 0 && (
                        <span className="rounded bg-[var(--studio-surface)] px-1.5 py-0.5 border border-[var(--studio-border)] text-[10px] font-semibold">
                          {task.subtaskDoneCount}/{task.subtaskCount}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
