'use client';

import React, { useMemo, useState } from 'react';
import { Check, GitBranch, MessageSquare, UserPlus } from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  PLANE_PRIORITY_META,
  PlaneAvatarStack,
  PlaneListGroup,
  PlanePopoverMenu,
  PlanePriorityBadge,
} from '@/components/studio/PlaneOperatePrimitives';
import type { KanbanColumnDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  buildTaskGroups,
  FALLBACK_COLUMNS,
  STATUS_OPTIONS,
  type DisplayConfig,
  type TaskGroupBucket,
} from './types';

export interface WorkspacesListViewProps {
  tasks: TaskSummaryDto[];
  boardColumns: KanbanColumnDto[];
  members: ProjectMemberDto[];
  displayConfig: DisplayConfig;
  canMutate: boolean;
  onOpenTask: (taskId: string) => void;
  onQuickCreateTask: (params: {
    title: string;
    status: TaskStatus;
    columnId?: string;
    priority?: TaskPriority;
  }) => Promise<void>;
  onQuickPatchTask: (
    task: TaskSummaryDto,
    patch: {
      status?: TaskStatus;
      priority?: TaskPriority;
      dueAt?: string | null;
      assigneeIds?: string[];
    }
  ) => Promise<void>;
}

export function WorkspacesListView({
  tasks,
  boardColumns,
  members,
  displayConfig,
  canMutate,
  onOpenTask,
  onQuickCreateTask,
  onQuickPatchTask,
}: WorkspacesListViewProps) {
  const [inlineKey, setInlineKey] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const todayStr = new Date().toISOString().slice(0, 10);

  const groups = useMemo(
    () =>
      buildTaskGroups({
        tasks,
        groupBy: displayConfig.groupBy,
        boardColumns,
        members,
      }),
    [tasks, displayConfig.groupBy, boardColumns, members]
  );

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

  const handleInlineSubmit = async (
    e: React.FormEvent,
    group: TaskGroupBucket
  ) => {
    e.preventDefault();
    if (!inlineTitle.trim() || !canMutate) return;
    const clean = inlineTitle.trim();
    await onQuickCreateTask({
      title: clean,
      status: group.defaultStatus,
      columnId: group.columnId,
      priority:
        displayConfig.groupBy === 'PRIORITY'
          ? (group.key as TaskPriority)
          : 'MEDIUM',
    });
    emitSittoToast({
      titulo: 'Tarea agregada',
      mensaje: clean,
      nivel: 'success',
    });
    setInlineTitle('');
    setInlineKey(null);
  };

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <PlaneListGroup
          key={group.key}
          title={group.label}
          count={group.tasks.length}
          dotColor={group.color}
          defaultOpen={group.tasks.length > 0 || displayConfig.groupBy === 'STATUS'}
          onQuickAdd={
            canMutate
              ? () => {
                  setInlineKey(group.key);
                  setInlineTitle('');
                }
              : undefined
          }
          quickAddLabel={`Añadir tarea en ${group.label}`}
        >
          {inlineKey === group.key && canMutate && (
            <form
              onSubmit={(e) => void handleInlineSubmit(e, group)}
              className="px-3.5 py-2 bg-[var(--studio-elevated)]/60 flex items-center gap-2"
            >
              <input
                type="text"
                autoFocus
                value={inlineTitle}
                onChange={(e) => setInlineTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setInlineKey(null);
                    setInlineTitle('');
                  }
                }}
                placeholder="Título de la nueva tarea + Enter..."
                className="flex-1 h-8 rounded-[6px] border border-[#6E8B14] bg-[var(--studio-surface)] px-2.5 text-[12.5px] text-[var(--studio-ink)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!inlineTitle.trim()}
                className="h-8 px-3 rounded-[6px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[11.5px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                Crear
              </button>
              <button
                type="button"
                onClick={() => {
                  setInlineKey(null);
                  setInlineTitle('');
                }}
                className="h-8 px-2.5 rounded-[6px] border border-[var(--studio-border)] text-[11.5px] text-[var(--studio-muted)] cursor-pointer"
              >
                Cancelar
              </button>
            </form>
          )}

          {group.tasks.map((task) => {
            const isDone = task.status === 'DONE';
            const isOverdue =
              !isDone &&
              task.dueAt !== null &&
              task.dueAt.slice(0, 10) < todayStr;
            const statusMeta =
              statusPopoverOptions.find((s) => s.value === task.status) ??
              statusPopoverOptions[1];

            return (
              <div
                key={task.taskId}
                className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--studio-elevated)]/55 transition-colors"
              >
                <div className="flex-1 min-w-0 flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!canMutate}
                    onClick={() => {
                      const nextStatus: TaskStatus = isDone ? 'TODO' : 'DONE';
                      void onQuickPatchTask(task, { status: nextStatus }).then(
                        () =>
                          emitSittoToast({
                            titulo: `${task.code} ${isDone ? 'reabierta' : 'completada'}`,
                            codigoReferencia: task.code,
                            nivel: 'success',
                          })
                      );
                    }}
                    aria-label={
                      isDone
                        ? `Reabrir ${task.code}`
                        : `Marcar ${task.code} como hecha`
                    }
                    className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      isDone
                        ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                        : 'border-[var(--studio-border-strong)] hover:border-[#6E8B14]'
                    }`}
                  >
                    {isDone && <Check className="w-3 h-3" />}
                  </button>

                  {displayConfig.props.code && (
                    <span className="font-[family-name:var(--font-sitto-mono)] text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums shrink-0 w-[68px]">
                      {task.code}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenTask(task.taskId)}
                    className={`flex-1 min-w-0 text-left text-[14px] sm:text-[13.5px] font-semibold truncate cursor-pointer hover:text-[#4E640C] dark:hover:text-[#B4D927] ${
                      isDone
                        ? 'line-through text-[var(--studio-muted)]'
                        : 'text-[var(--studio-ink)]'
                    }`}
                  >
                    {task.title}
                  </button>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 shrink-0 pl-6 sm:pl-0">
                  {task.workItemType && (
                    <span className="hidden lg:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[10.5px] font-semibold text-[var(--studio-body)]">
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: task.workItemType.color }}
                      />
                      {task.workItemType.name}
                    </span>
                  )}
                  {typeof task.estimatePoints === 'number' && (
                    <span className="hidden md:inline-flex px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] text-[10.5px] font-mono tabular-nums text-[var(--studio-muted)]">
                      {task.estimatePoints} pts
                    </span>
                  )}
                  {displayConfig.props.labels && task.labels.length > 0 && (
                    <span className="hidden xl:inline-flex px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10.5px] text-[var(--studio-muted)]">
                      {task.labels[0]}
                    </span>
                  )}

                  {displayConfig.props.subtasks && task.subtaskCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--studio-muted)] tabular-nums">
                      <GitBranch className="w-3 h-3" />
                      {task.subtaskDoneCount}/{task.subtaskCount}
                    </span>
                  )}

                  {task.commentCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--studio-muted)] tabular-nums">
                      <MessageSquare className="w-3 h-3" />
                      {task.commentCount}
                    </span>
                  )}

                  <PlanePopoverMenu<TaskStatus>
                    align="right"
                    widthClass="w-44"
                    disabled={!canMutate}
                    value={task.status}
                    options={statusPopoverOptions}
                    ariaLabel={`Estado ${task.code}`}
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
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[11px] font-medium text-[var(--studio-body)]">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: statusMeta.dotColor }}
                        />
                        <span>{statusMeta.label}</span>
                      </span>
                    }
                  />

                  {displayConfig.props.priority && (
                    <PlanePopoverMenu<TaskPriority>
                      align="right"
                      widthClass="w-36"
                      disabled={!canMutate}
                      value={task.priority}
                      options={priorityPopoverOptions}
                      ariaLabel={`Prioridad ${task.code}`}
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
                      trigger={
                        <PlanePriorityBadge priority={task.priority} compact />
                      }
                    />
                  )}

                  {displayConfig.props.dueDate && (
                    <input
                      type="date"
                      aria-label={`Fecha límite ${task.code}`}
                      disabled={!canMutate}
                      value={task.dueAt ? task.dueAt.slice(0, 10) : ''}
                      onChange={(e) =>
                        void onQuickPatchTask(task, {
                          dueAt: e.target.value
                            ? `${e.target.value}T18:00:00Z`
                            : null,
                        })
                      }
                      className={`h-7 rounded-[5px] border px-1.5 text-[10.5px] font-[family-name:var(--font-sitto-mono)] tabular-nums bg-[var(--studio-rail)] ${
                        isOverdue
                          ? 'border-rose-500/40 text-[#B42318] dark:text-rose-300 font-bold'
                          : 'border-[var(--studio-border)] text-[var(--studio-muted)]'
                      }`}
                    />
                  )}

                  {displayConfig.props.assignees && (
                    <PlanePopoverMenu<string>
                      align="right"
                      widthClass="w-52"
                      searchable
                      searchPlaceholder="Asignar miembro..."
                      disabled={!canMutate || memberPopoverOptions.length === 0}
                      value={task.assignees.map((a) => a.sittoAccountId)}
                      options={memberPopoverOptions}
                      ariaLabel={`Asignar responsables a ${task.code}`}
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
                            maxVisible={2}
                          />
                        ) : (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-dashed border-[var(--studio-border)] text-[var(--studio-muted)] hover:border-[#6E8B14] hover:text-[var(--studio-ink)]">
                            <UserPlus className="w-3 h-3" />
                          </span>
                        )
                      }
                    />
                  )}
                </div>
              </div>
            );
          })}

          {group.tasks.length === 0 && inlineKey !== group.key && (
            <div className="px-3.5 py-3 text-[11.5px] text-[var(--studio-muted)]">
              Sin tareas en este grupo.
            </div>
          )}
        </PlaneListGroup>
      ))}
    </div>
  );
}
