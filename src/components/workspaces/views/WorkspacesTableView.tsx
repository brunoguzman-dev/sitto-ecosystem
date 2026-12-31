'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  PLANE_PRIORITY_META,
  PlaneAvatarStack,
  PlanePopoverMenu,
  PlanePriorityBadge,
} from '@/components/studio/PlaneOperatePrimitives';
import type {
  ProjectMemberDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  FALLBACK_COLUMNS,
  STATUS_OPTIONS,
  type DisplayConfig,
} from './types';

export interface WorkspacesTableViewProps {
  tasks: TaskSummaryDto[];
  members: ProjectMemberDto[];
  displayConfig: DisplayConfig;
  canMutate: boolean;
  onOpenTask: (taskId: string) => void;
  onQuickPatchTask: (
    task: TaskSummaryDto,
    patch: {
      status?: TaskStatus;
      priority?: TaskPriority;
      startAt?: string | null;
      dueAt?: string | null;
      assigneeIds?: string[];
    }
  ) => Promise<void>;
  onBulkUpdate: (payload: {
    taskIds: string[];
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeIds?: string[];
    archived?: boolean;
  }) => Promise<void>;
}

export function WorkspacesTableView({
  tasks,
  members,
  displayConfig,
  canMutate,
  onOpenTask,
  onQuickPatchTask,
  onBulkUpdate,
}: WorkspacesTableViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const totalPages = Math.max(1, Math.ceil(tasks.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage((prev) => Math.min(prev, Math.max(1, Math.ceil(tasks.length / pageSize))));
  }, [tasks.length, pageSize]);

  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return tasks.slice(start, start + pageSize);
  }, [tasks, safePage, pageSize]);

  const allSelected =
    paginatedTasks.length > 0 &&
    paginatedTasks.every((t) => selectedIds.includes(t.taskId));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedTasks.map((t) => t.taskId));
    }
  };

  const toggleOne = (taskId: string) => {
    setSelectedIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
  };

  const runBulk = async (payload: {
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeIds?: string[];
    archived?: boolean;
  }) => {
    if (selectedIds.length === 0 || !canMutate) return;
    setBulkBusy(true);
    try {
      await onBulkUpdate({ taskIds: selectedIds, ...payload });
      emitSittoToast({
        titulo: 'Actualización en lote',
        mensaje: `${selectedIds.length} tarea(s) actualizadas.`,
        nivel: 'success',
      });
      setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  };

  const statusPopoverOptions = STATUS_OPTIONS.map((opt) => ({
    value: opt.id,
    label: opt.label,
    dotColor:
      FALLBACK_COLUMNS.find((f) => f.id === opt.id)?.color ?? '#6E8B14',
  }));

  const priorityPopoverOptions = (
    ['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]
  ).map((p) => ({
    value: p,
    label: PLANE_PRIORITY_META[p].label,
    dotColor: PLANE_PRIORITY_META[p].dotColor,
  }));

  const memberPopoverOptions = members.map((m) => ({
    value: m.sittoAccountId,
    label: m.fullName,
    hint: `@${m.handle}`,
  }));

  return (
    <div className="space-y-3">
      {/* Barra de acciones masivas estilo Plane (anclada arriba para evitar recortes en popovers) */}
      {canMutate && selectedIds.length > 0 && (
        <div className="sticky top-14 z-20 rounded-[10px] border border-[#6E8B14]/45 bg-[var(--studio-surface)] px-3.5 py-2 shadow-lg flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--studio-ink)]">
            <CheckSquare className="w-4 h-4 text-[#6E8B14]" />
            <span className="tabular-nums">
              {selectedIds.length} tarea(s) seleccionadas
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PlanePopoverMenu<TaskStatus>
              align="left"
              widthClass="w-44"
              disabled={bulkBusy}
              options={statusPopoverOptions}
              ariaLabel="Acción masiva de estado"
              onSelect={(v) => void runBulk({ status: v })}
              trigger={
                <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)]">
                  Cambiar estado
                </span>
              }
            />

            <PlanePopoverMenu<TaskPriority>
              align="left"
              widthClass="w-36"
              disabled={bulkBusy}
              options={priorityPopoverOptions}
              ariaLabel="Acción masiva de prioridad"
              onSelect={(v) => void runBulk({ priority: v })}
              trigger={
                <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)]">
                  Prioridad
                </span>
              }
            />

            {memberPopoverOptions.length > 0 && (
              <PlanePopoverMenu<string>
                align="left"
                widthClass="w-52"
                searchable
                searchPlaceholder="Asignar a..."
                disabled={bulkBusy}
                options={[
                  { value: 'CLEAR', label: 'Sin asignar' },
                  ...memberPopoverOptions,
                ]}
                ariaLabel="Acción masiva de responsable"
                onSelect={(v) =>
                  void runBulk({
                    assigneeIds: v === 'CLEAR' ? [] : [v],
                  })
                }
                trigger={
                  <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)]">
                    Responsable
                  </span>
                }
              />
            )}

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void runBulk({ archived: true })}
              className="px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] hover:border-rose-500/50 text-[11.5px] font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              Archivar
            </button>

            <button
              type="button"
              onClick={() => setSelectedIds([])}
              aria-label="Limpiar selección"
              className="p-1 rounded-[6px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Móvil (<768px): tarjetas táctiles en lugar de tabla ancha */}
      <div className="md:hidden space-y-2.5">
        {tasks.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-[13px] text-[var(--studio-muted)]">
            No hay tareas que coincidan con los filtros actuales.
          </div>
        ) : (
          paginatedTasks.map((task) => {
            const isSelected = selectedIds.includes(task.taskId);
            const statusMeta =
              statusPopoverOptions.find((s) => s.value === task.status) ??
              statusPopoverOptions[1];
            return (
              <article
                key={task.taskId}
                className={`rounded-[12px] border p-3.5 space-y-2.5 transition-colors ${
                  isSelected
                    ? 'border-[#6E8B14] bg-[#6E8B14]/[0.06]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {canMutate && (
                    <input
                      type="checkbox"
                      aria-label={`Seleccionar ${task.code}`}
                      checked={isSelected}
                      onChange={() => toggleOne(task.taskId)}
                      className="mt-1 h-4 w-4 accent-[#6E8B14] shrink-0"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenTask(task.taskId)}
                    className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {displayConfig.props.code && (
                        <span className="font-[family-name:var(--font-sitto-mono)] text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                          {task.code}
                        </span>
                      )}
                      {task.workItemType && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border border-[var(--studio-border)] text-[10px] font-semibold text-[var(--studio-muted)]">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: task.workItemType.color }}
                          />
                          {task.workItemType.name}
                        </span>
                      )}
                    </div>
                    <div className="text-[14px] font-semibold text-[var(--studio-ink)] leading-snug">
                      {task.title}
                    </div>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--studio-border)]/70">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PlanePopoverMenu<TaskStatus>
                      align="left"
                      widthClass="w-44"
                      disabled={!canMutate}
                      value={task.status}
                      options={statusPopoverOptions}
                      ariaLabel={`Estado tarjeta ${task.code}`}
                      onSelect={(nextStatus) => {
                        void onQuickPatchTask(task, { status: nextStatus }).then(
                          () =>
                            emitSittoToast({
                              titulo: `Estado actualizado (${task.code})`,
                              codigoReferencia: task.code,
                              nivel: 'success',
                            })
                        );
                      }}
                      trigger={
                        <span className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-rail)] text-[11.5px] font-medium text-[var(--studio-ink)]">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: statusMeta.dotColor }}
                          />
                          <span>{statusMeta.label}</span>
                        </span>
                      }
                    />
                    {displayConfig.props.priority && (
                      <PlanePriorityBadge priority={task.priority} compact />
                    )}
                  </div>

                  {displayConfig.props.dueDate && task.dueAt && (
                    <span className="font-[family-name:var(--font-sitto-mono)] text-[11px] tabular-nums text-[var(--studio-muted)]">
                      {task.dueAt.slice(0, 10)}
                    </span>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      <div className="hidden md:block rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-x-auto">
        <table className="w-full text-left text-[12px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-rail)] text-[11px] text-[var(--studio-muted)] divide-x divide-[var(--studio-border)]/70">
              {canMutate && (
                <th className="py-2 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todas las tareas"
                    checked={allSelected}
                    onChange={toggleAll}
                  />
                </th>
              )}
              {displayConfig.props.code && (
                <th className="py-2 px-3 font-semibold w-[84px]">Código</th>
              )}
              <th className="py-2 px-3 font-semibold min-w-[220px]">Título</th>
              <th className="py-2 px-3 font-semibold w-[144px]">Estado</th>
              {displayConfig.props.priority && (
                <th className="py-2 px-3 font-semibold w-[124px]">Prioridad</th>
              )}
              {displayConfig.props.assignees && (
                <th className="py-2 px-3 font-semibold w-[136px]">Responsables</th>
              )}
              <th className="py-2 px-3 font-semibold w-[128px]">Inicio</th>
              {displayConfig.props.dueDate && (
                <th className="py-2 px-3 font-semibold w-[128px]">Vencimiento</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--studio-border)]/70">
            {tasks.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-8 text-center text-[var(--studio-muted)]"
                >
                  No hay tareas que coincidan con los filtros actuales.
                </td>
              </tr>
            ) : (
              paginatedTasks.map((task) => {
                const isSelected = selectedIds.includes(task.taskId);
                const statusMeta =
                  statusPopoverOptions.find((s) => s.value === task.status) ??
                  statusPopoverOptions[1];

                return (
                  <tr
                    key={task.taskId}
                    className={`divide-x divide-[var(--studio-border)]/70 hover:bg-[var(--studio-elevated)]/45 transition-colors ${
                      isSelected ? 'bg-[#6E8B14]/[0.07]' : ''
                    }`}
                  >
                    {canMutate && (
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${task.code}`}
                          checked={isSelected}
                          onChange={() => toggleOne(task.taskId)}
                        />
                      </td>
                    )}
                    {displayConfig.props.code && (
                      <td className="py-2 px-3 font-[family-name:var(--font-sitto-mono)] text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums whitespace-nowrap">
                        {task.code}
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => onOpenTask(task.taskId)}
                        className="text-[13.5px] font-semibold text-[var(--studio-ink)] hover:text-[#4E640C] dark:hover:text-[#B4D927] text-left cursor-pointer inline-flex items-center gap-2"
                      >
                        <span>{task.title}</span>
                        {task.workItemType && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border border-[var(--studio-border)] text-[10.5px] font-medium text-[var(--studio-muted)]">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: task.workItemType.color }}
                            />
                            {task.workItemType.name}
                          </span>
                        )}
                        {typeof task.estimatePoints === 'number' && (
                          <span className="text-[11px] tabular-nums text-[var(--studio-muted)]">
                            {task.estimatePoints}p
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="py-2 px-3">
                      <PlanePopoverMenu<TaskStatus>
                        align="left"
                        widthClass="w-44"
                        disabled={!canMutate}
                        value={task.status}
                        options={statusPopoverOptions}
                        ariaLabel={`Estado fila ${task.code}`}
                        onSelect={(nextStatus) => {
                          void onQuickPatchTask(task, { status: nextStatus }).then(
                            () =>
                              emitSittoToast({
                                titulo: `Estado actualizado (${task.code})`,
                                codigoReferencia: task.code,
                                nivel: 'success',
                              })
                          );
                        }}
                        trigger={
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[11px] font-medium text-[var(--studio-ink)]">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: statusMeta.dotColor }}
                            />
                            <span>{statusMeta.label}</span>
                          </span>
                        }
                      />
                    </td>
                    {displayConfig.props.priority && (
                      <td className="py-2 px-3">
                        <PlanePopoverMenu<TaskPriority>
                          align="left"
                          widthClass="w-36"
                          disabled={!canMutate}
                          value={task.priority}
                          options={priorityPopoverOptions}
                          ariaLabel={`Prioridad fila ${task.code}`}
                          onSelect={(nextPriority) => {
                            void onQuickPatchTask(task, {
                              priority: nextPriority,
                            }).then(() =>
                              emitSittoToast({
                                titulo: `Prioridad actualizada (${task.code})`,
                                codigoReferencia: task.code,
                                nivel: 'success',
                              })
                            );
                          }}
                          trigger={<PlanePriorityBadge priority={task.priority} />}
                        />
                      </td>
                    )}
                    {displayConfig.props.assignees && (
                      <td className="py-2 px-3">
                        <PlanePopoverMenu<string>
                          align="left"
                          widthClass="w-52"
                          searchable
                          searchPlaceholder="Asignar miembro..."
                          disabled={!canMutate || memberPopoverOptions.length === 0}
                          value={task.assignees.map((a) => a.sittoAccountId)}
                          options={memberPopoverOptions}
                          ariaLabel={`Responsable fila ${task.code}`}
                          onSelect={(accountId) => {
                            const current = task.assignees.map(
                              (a) => a.sittoAccountId
                            );
                            const next = current.includes(accountId)
                              ? current.filter((id) => id !== accountId)
                              : [...current, accountId];
                            void onQuickPatchTask(task, { assigneeIds: next });
                          }}
                          trigger={
                            task.assignees.length > 0 ? (
                              <PlaneAvatarStack
                                assignees={task.assignees}
                                maxVisible={3}
                              />
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]">
                                <UserPlus className="w-3 h-3" />
                                <span>Asignar</span>
                              </span>
                            )
                          }
                        />
                      </td>
                    )}
                    <td className="py-2 px-3">
                      <input
                        type="date"
                        aria-label={`Inicio fila ${task.code}`}
                        disabled={!canMutate}
                        value={task.startAt ? task.startAt.slice(0, 10) : ''}
                        onChange={(e) =>
                          void onQuickPatchTask(task, {
                            startAt: e.target.value
                              ? `${e.target.value}T09:00:00Z`
                              : null,
                          })
                        }
                        className="h-7 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-rail)] px-1.5 text-[10.5px] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-muted)]"
                      />
                    </td>
                    {displayConfig.props.dueDate && (
                      <td className="py-2 px-3">
                        <input
                          type="date"
                          aria-label={`Vencimiento fila ${task.code}`}
                          disabled={!canMutate}
                          value={task.dueAt ? task.dueAt.slice(0, 10) : ''}
                          onChange={(e) =>
                            void onQuickPatchTask(task, {
                              dueAt: e.target.value
                                ? `${e.target.value}T18:00:00Z`
                                : null,
                            })
                          }
                          className="h-7 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-rail)] px-1.5 text-[10.5px] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-muted)]"
                        />
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {tasks.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1 text-[11.5px] text-[var(--studio-muted)]">
          <span className="tabular-nums">
            Mostrando{' '}
            <strong className="text-[var(--studio-ink)]">
              {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, tasks.length)}
            </strong>{' '}
            de <strong className="text-[var(--studio-ink)]">{tasks.length}</strong>{' '}
            tareas
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filas por página"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) || 15);
                setPage(1);
              }}
              className="h-8 px-2 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] text-[var(--studio-ink)] tabular-nums"
            >
              <option value={15}>15 / pág.</option>
              <option value={25}>25 / pág.</option>
              <option value={50}>50 / pág.</option>
            </select>

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Página anterior"
                className="h-8 px-2 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] hover:border-[#6E8B14] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 tabular-nums font-semibold text-[var(--studio-ink)]">
                Página {safePage} de {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Página siguiente"
                className="h-8 px-2 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] hover:border-[#6E8B14] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
