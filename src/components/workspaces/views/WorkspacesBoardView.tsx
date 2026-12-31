'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckSquare,
  GitBranch,
  MessageSquare,
  Paperclip,
  Plus,
  UserPlus,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  PLANE_PRIORITY_META,
  PlaneAvatarStack,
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
  buildSubGroupSlices,
  buildTaskGroups,
  type DisplayConfig,
  type TaskGroupBucket,
} from './types';
import { MobileBottomSheetSelect } from './MobileBottomSheetSelect';

export interface WorkspacesBoardViewProps {
  tasks: TaskSummaryDto[];
  boardColumns: KanbanColumnDto[];
  members: ProjectMemberDto[];
  displayConfig: DisplayConfig;
  canMutate: boolean;
  onOpenTask: (taskId: string) => void;
  onMoveTask: (params: {
    task: TaskSummaryDto;
    targetColumnId?: string;
    targetStatus: TaskStatus;
    prevTaskId?: string | null;
    nextTaskId?: string | null;
  }) => Promise<void>;
  onQuickCreateTask: (params: {
    title: string;
    status: TaskStatus;
    columnId?: string;
    priority?: TaskPriority;
    assigneeId?: string;
  }) => Promise<void>;
  onQuickPatchTask: (
    task: TaskSummaryDto,
    patch: {
      priority?: TaskPriority;
      dueAt?: string | null;
      status?: TaskStatus;
      assigneeIds?: string[];
    }
  ) => Promise<void>;
}

export function WorkspacesBoardView({
  tasks,
  boardColumns,
  members,
  displayConfig,
  canMutate,
  onOpenTask,
  onMoveTask,
  onQuickCreateTask,
  onQuickPatchTask,
}: WorkspacesBoardViewProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [inlineColumnKey, setInlineColumnKey] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [columnLimits, setColumnLimits] = useState<Record<string, number>>({});
  const [activeMobileGroupKey, setActiveMobileGroupKey] = useState<string | null>(null);
  const INITIAL_COLUMN_LIMIT = 8;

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

  const swimlanes = useMemo(
    () =>
      displayConfig.subGroupBy === 'NONE'
        ? [{ key: 'ALL', label: '' }]
        : buildSubGroupSlices({
            tasks,
            subGroupBy: displayConfig.subGroupBy,
            members,
          }).map((s) => ({ key: s.key, label: s.label })),
    [tasks, displayConfig.subGroupBy, members]
  );

  const handleDropOnGroup = async (
    group: TaskGroupBucket,
    laneTasks: TaskSummaryDto[],
    targetIndex?: number
  ) => {
    const taskId = draggedTaskId;
    setDraggedTaskId(null);
    setDragOverKey(null);
    if (!taskId || !canMutate) return;
    const moving = tasks.find((t) => t.taskId === taskId);
    if (!moving) return;

    const filtered = laneTasks.filter((t) => t.taskId !== taskId);
    const insertIdx =
      targetIndex !== undefined
        ? Math.max(0, Math.min(targetIndex, filtered.length))
        : filtered.length;
    const prevTask = insertIdx > 0 ? filtered[insertIdx - 1] : null;
    const nextTask = insertIdx < filtered.length ? filtered[insertIdx] : null;

    await onMoveTask({
      task: moving,
      targetColumnId: group.columnId,
      targetStatus: group.defaultStatus,
      prevTaskId: prevTask?.taskId ?? null,
      nextTaskId: nextTask?.taskId ?? null,
    });
  };

  const activeMobileGroup = useMemo(() => {
    if (groups.length === 0) return null;
    if (activeMobileGroupKey) {
      const found = groups.find((g) => g.key === activeMobileGroupKey);
      if (found) return found;
    }
    return groups[0];
  }, [groups, activeMobileGroupKey]);

  const handleMobileMoveGroup = async (
    task: TaskSummaryDto,
    currentGroup: TaskGroupBucket,
    targetKey: string
  ) => {
    if (!canMutate || !targetKey || targetKey === currentGroup.key) return;
    const targetGroup = groups.find((g) => g.key === targetKey);
    if (!targetGroup) return;

    if (displayConfig.groupBy === 'PRIORITY') {
      await onQuickPatchTask(task, { priority: targetGroup.key as TaskPriority });
    } else if (displayConfig.groupBy === 'ASSIGNEE') {
      await onQuickPatchTask(task, {
        assigneeIds: targetGroup.key === 'UNASSIGNED' ? [] : [targetGroup.key],
      });
    } else {
      const lastTask = targetGroup.tasks[targetGroup.tasks.length - 1];
      await onMoveTask({
        task,
        targetColumnId: targetGroup.columnId,
        targetStatus: targetGroup.defaultStatus,
        prevTaskId: lastTask?.taskId ?? null,
        nextTaskId: null,
      });
    }
  };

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

  const handleSubmitInline = async (
    e: React.FormEvent,
    group: TaskGroupBucket
  ) => {
    e.preventDefault();
    const clean = inlineTitle.trim();
    if (!clean || !canMutate) return;
    setCreatingKey(group.key);
    try {
      await onQuickCreateTask({
        title: clean,
        status: group.defaultStatus,
        columnId: group.columnId,
        priority:
          displayConfig.groupBy === 'PRIORITY'
            ? (group.key as TaskPriority)
            : 'MEDIUM',
        assigneeId:
          displayConfig.groupBy === 'ASSIGNEE' && group.key !== 'UNASSIGNED'
            ? group.key
            : undefined,
      });
      emitSittoToast({
        titulo: 'Tarjeta agregada',
        mensaje: clean,
        nivel: 'success',
      });
      setInlineTitle('');
      setInlineColumnKey(null);
    } finally {
      setCreatingKey(null);
    }
  };

  const renderCard = (task: TaskSummaryDto, group: TaskGroupBucket, colTasks: TaskSummaryDto[], idx: number) => {
    const chkDone = task.checklist.filter((c) => c.done).length;

    return (
      <article
        key={task.taskId}
        draggable={canMutate}
        onDragStart={(e) => {
          setDraggedTaskId(task.taskId);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDraggedTaskId(null);
          setDragOverKey(null);
        }}
        onDragOver={(e) => {
          if (!canMutate) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void handleDropOnGroup(group, colTasks, idx);
        }}
        className={`rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 space-y-2 hover:border-[#6E8B14]/70 transition-colors ${
          draggedTaskId === task.taskId ? 'opacity-50' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          {displayConfig.props.code && (
            <span className="font-[family-name:var(--font-sitto-mono)] text-[10.5px] font-semibold text-[var(--studio-muted)] tabular-nums">
              {task.code}
            </span>
          )}
          <div className="flex items-center gap-1.5 ml-auto">
            {displayConfig.props.blockers && task.status === 'BLOCKED' && (
              <span
                title="Tarea bloqueada"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-rose-500/40 bg-rose-500/10 text-[10px] font-bold text-[#B42318] dark:text-rose-300"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                Bloq
              </span>
            )}
            {displayConfig.props.priority && (
              <PlanePopoverMenu<TaskPriority>
                align="right"
                widthClass="w-36"
                disabled={!canMutate}
                value={task.priority}
                options={priorityPopoverOptions}
                ariaLabel={`Cambiar prioridad de ${task.code}`}
                onSelect={(nextPriority) => {
                  void onQuickPatchTask(task, { priority: nextPriority }).then(
                    () =>
                      emitSittoToast({
                        titulo: `Prioridad actualizada (${task.code})`,
                        codigoReferencia: task.code,
                        nivel: 'success',
                      })
                  );
                }}
                trigger={<PlanePriorityBadge priority={task.priority} />}
              />
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenTask(task.taskId)}
          className="w-full text-left text-[14px] font-semibold text-[var(--studio-ink)] leading-snug hover:text-[#495F08] dark:hover:text-[#CBE766] cursor-pointer"
        >
          {task.title}
        </button>

        {((displayConfig.props.labels && task.labels.length > 0) || task.workItemType || typeof task.estimatePoints === 'number') && (
          <div className="flex flex-wrap gap-1">
            {task.workItemType && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[10px] font-semibold text-[var(--studio-body)]">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: task.workItemType.color }}
                />
                {task.workItemType.name}
              </span>
            )}
            {typeof task.estimatePoints === 'number' && (
              <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] text-[10px] font-mono tabular-nums text-[var(--studio-muted)]">
                {task.estimatePoints} pts
              </span>
            )}
            {displayConfig.props.labels && task.labels.slice(0, 3).map((lbl) => (
              <span
                key={lbl}
                className="px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10px] font-medium text-[var(--studio-body)]"
              >
                {lbl}
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)] tabular-nums">
          <div className="flex items-center gap-2.5 min-w-0">
            {displayConfig.props.dueDate && task.dueAt && (
              <span className="inline-flex items-center gap-1 tabular-nums text-[11px]">
                <Calendar className="w-3 h-3" />
                {task.dueAt.slice(5, 10)}
              </span>
            )}
            {displayConfig.props.subtasks && task.subtaskCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <GitBranch className="w-3 h-3" />
                {task.subtaskDoneCount}/{task.subtaskCount}
              </span>
            )}
            {displayConfig.props.checklists && task.checklist.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <CheckSquare className="w-3 h-3" />
                {chkDone}/{task.checklist.length}
              </span>
            )}
            {task.commentCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="w-3 h-3" />
                {task.commentCount}
              </span>
            )}
            {task.attachmentCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <Paperclip className="w-3 h-3" />
                {task.attachmentCount}
              </span>
            )}
          </div>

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
                const current = task.assignees.map((a) => a.sittoAccountId);
                const next = current.includes(accountId)
                  ? current.filter((id) => id !== accountId)
                  : [...current, accountId];
                void onQuickPatchTask(task, { assigneeIds: next });
              }}
              trigger={
                task.assignees.length > 0 ? (
                  <PlaneAvatarStack assignees={task.assignees} maxVisible={3} />
                ) : (
                  <span className="inline-flex items-center justify-center min-w-[40px] min-h-[40px] -m-1.5 rounded-full">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-dashed border-[var(--studio-border)] text-[var(--studio-muted)] hover:border-[#6E8B14] hover:text-[var(--studio-ink)]">
                      <UserPlus className="w-3.5 h-3.5" />
                    </span>
                  </span>
                )
              }
            />
          )}
        </div>

        {canMutate && groups.length > 1 && (
          <div className="md:hidden pt-1.5 border-t border-[var(--studio-border)]/70 flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[var(--studio-muted)] shrink-0">
              Mover a:
            </span>
            <div className="flex-1 min-w-0">
              <MobileBottomSheetSelect
                ariaLabel={`Mover ${task.code} de grupo`}
                title={`Mover ${task.code} a`}
                value={group.key}
                onChange={(nextKey) =>
                  void handleMobileMoveGroup(task, group, nextKey)
                }
                triggerClassName="w-full min-h-[38px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12.5px] font-medium text-[var(--studio-ink)] inline-flex items-center justify-between gap-1.5 text-left cursor-pointer"
                options={groups.map((g) => ({
                  value: g.key,
                  label: g.label,
                  dotColor: g.color,
                  subtitle: `${g.tasks.length} ${g.tasks.length === 1 ? 'tarea' : 'tareas'}`,
                }))}
              />
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-5">
      {swimlanes.map((lane) => (
        <div key={lane.key} className="space-y-2.5">
          {lane.label && (
            <div className="flex items-center gap-2 px-1">
              <span className="text-[12px] font-bold text-[var(--studio-ink)]">
                {lane.label}
              </span>
              <span className="h-px flex-1 bg-[var(--studio-border)]" />
            </div>
          )}

          {/* Móvil (<768px): chips deslizables + columna única al 100% */}
          {activeMobileGroup && (
            <div className="md:hidden space-y-3">
              {lane.key === swimlanes[0].key && (
                <div className="flex gap-2 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 -mx-1 px-1">
                  {groups.map((g) => {
                    const isSelected = activeMobileGroup.key === g.key;
                    const countLabel = g.wipLimit
                      ? `${g.tasks.length}/${g.wipLimit}`
                      : String(g.tasks.length);
                    return (
                      <button
                        key={g.key}
                        type="button"
                        onClick={() => setActiveMobileGroupKey(g.key)}
                        className={`shrink-0 snap-start min-h-[38px] px-3 rounded-full border text-[12.5px] whitespace-nowrap inline-flex items-center gap-1.5 tabular-nums transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#6E8B14] border-[#6E8B14] text-white font-semibold'
                            : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] font-medium'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{
                            backgroundColor: isSelected ? '#FFFFFF' : g.color,
                          }}
                        />
                        <span>{g.label}</span>
                        <span className="opacity-80">({countLabel})</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {(() => {
                const group = activeMobileGroup;
                const colTasks =
                  displayConfig.subGroupBy === 'NONE'
                    ? group.tasks
                    : buildSubGroupSlices({
                        tasks: group.tasks,
                        subGroupBy: displayConfig.subGroupBy,
                        members,
                      }).find((s) => s.key === lane.key)?.tasks ?? [];
                const wipExceeded =
                  typeof group.wipLimit === 'number' &&
                  colTasks.length > group.wipLimit;
                const cellDropKey = `mob:${lane.key}:${group.key}`;
                const limit = columnLimits[cellDropKey] ?? INITIAL_COLUMN_LIMIT;
                const visibleTasks = colTasks.slice(0, limit);
                const remaining = colTasks.length - visibleTasks.length;

                return (
                  <section className="w-full rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 flex flex-col gap-2.5">
                    <header className="flex items-center justify-between gap-2 px-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: group.color }}
                        />
                        <h3 className="text-[13.5px] font-semibold text-[var(--studio-ink)] truncate">
                          {group.label}
                        </h3>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-[6px] border text-[11px] font-medium tabular-nums shrink-0 ${
                          wipExceeded
                            ? 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                            : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]'
                        }`}
                      >
                        {group.wipLimit
                          ? `${colTasks.length}/${group.wipLimit}`
                          : colTasks.length}
                      </span>
                    </header>

                    <div className="space-y-2">
                      {visibleTasks.length === 0 ? (
                        <div className="rounded-[10px] border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)]/50 p-4 text-center text-[12px] text-[var(--studio-muted)]">
                          Sin tareas en esta columna.
                        </div>
                      ) : (
                        visibleTasks.map((task, idx) =>
                          renderCard(task, group, colTasks, idx)
                        )
                      )}
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setColumnLimits((prev) => ({
                              ...prev,
                              [cellDropKey]: limit + INITIAL_COLUMN_LIMIT,
                            }))
                          }
                          className="w-full min-h-[40px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-[12px] font-semibold text-[#495F08] dark:text-[#B4D927] tabular-nums cursor-pointer transition-colors"
                        >
                          Mostrar más ({remaining} restantes)
                        </button>
                      )}
                    </div>

                    {canMutate && lane.key === swimlanes[0].key && (
                      <div className="pt-2 border-t border-[var(--studio-border)]/60">
                        {inlineColumnKey === group.key ? (
                          <form
                            onSubmit={(e) => void handleSubmitInline(e, group)}
                            className="space-y-2"
                          >
                            <input
                              type="text"
                              autoFocus
                              disabled={creatingKey === group.key}
                              value={inlineTitle}
                              onChange={(e) => setInlineTitle(e.target.value)}
                              placeholder="Título de la tarea + Enter..."
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setInlineColumnKey(null);
                                  setInlineTitle('');
                                }
                              }}
                              className="w-full min-h-[40px] rounded-[8px] border border-[#6E8B14] bg-[var(--studio-surface)] px-3 text-[14px] text-[var(--studio-ink)] focus:outline-none"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setInlineColumnKey(null);
                                  setInlineTitle('');
                                }}
                                className="min-h-[38px] rounded-[8px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-muted)]"
                              >
                                Cancelar
                              </button>
                              <button
                                type="submit"
                                disabled={
                                  creatingKey === group.key || !inlineTitle.trim()
                                }
                                className="min-h-[38px] rounded-[8px] bg-[#6E8B14] text-white text-[12px] font-bold disabled:opacity-50"
                              >
                                Crear
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setInlineColumnKey(group.key);
                              setInlineTitle('');
                            }}
                            className="w-full min-h-[40px] rounded-[8px] px-2 text-left text-[12.5px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-surface)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Plus className="w-4 h-4" />
                            Añadir tarea
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                );
              })()}
            </div>
          )}

          <div className="hidden md:flex gap-3.5 overflow-x-auto pb-2">
            {groups.map((group) => {
              const colTasks =
                displayConfig.subGroupBy === 'NONE'
                  ? group.tasks
                  : buildSubGroupSlices({
                      tasks: group.tasks,
                      subGroupBy: displayConfig.subGroupBy,
                      members,
                    }).find((s) => s.key === lane.key)?.tasks ?? [];

              const wipExceeded =
                typeof group.wipLimit === 'number' &&
                colTasks.length > group.wipLimit;

              const cellDropKey = `${lane.key}:${group.key}`;
              const isOver = dragOverKey === cellDropKey;

              return (
                <section
                  key={cellDropKey}
                  onDragOver={(e) => {
                    if (!canMutate) return;
                    e.preventDefault();
                    setDragOverKey(cellDropKey);
                  }}
                  onDragLeave={() => {
                    if (dragOverKey === cellDropKey) setDragOverKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDropOnGroup(group, colTasks);
                  }}
                  className={`w-[290px] sm:w-[305px] shrink-0 min-h-[240px] rounded-[14px] border p-3 flex flex-col gap-2.5 transition-colors ${
                    isOver
                      ? 'border-[#6E8B14] bg-[#B4D927]/10'
                      : 'border-[var(--studio-border)] bg-[var(--studio-elevated)]'
                  }`}
                >
                  <header className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: group.color }}
                      />
                      <h3 className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                        {group.label}
                      </h3>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-[6px] border text-[11px] font-medium tabular-nums shrink-0 ${
                        wipExceeded
                          ? 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                          : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]'
                      }`}
                    >
                      {group.wipLimit
                        ? `${colTasks.length}/${group.wipLimit}`
                        : colTasks.length}
                    </span>
                  </header>

                  <div className="space-y-2 flex-1 min-h-[48px] max-h-[calc(100vh-280px)] overflow-y-auto pr-1">
                    {(() => {
                      const limit = columnLimits[cellDropKey] ?? INITIAL_COLUMN_LIMIT;
                      const visibleTasks = colTasks.slice(0, limit);
                      const remaining = colTasks.length - visibleTasks.length;
                      return (
                        <>
                          {visibleTasks.map((task, idx) =>
                            renderCard(task, group, colTasks, idx)
                          )}
                          {remaining > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setColumnLimits((prev) => ({
                                  ...prev,
                                  [cellDropKey]: limit + INITIAL_COLUMN_LIMIT,
                                }))
                              }
                              className="w-full min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927] tabular-nums cursor-pointer transition-colors"
                            >
                              Mostrar más ({remaining} restantes)
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* Añadir tarea inline anclado al fondo estilo Plane */}
                  {canMutate && lane.key === swimlanes[0].key && (
                    <div className="mt-auto pt-2 border-t border-[var(--studio-border)]/60">
                      {inlineColumnKey === group.key ? (
                        <form
                          onSubmit={(e) => void handleSubmitInline(e, group)}
                          className="space-y-1.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            disabled={creatingKey === group.key}
                            value={inlineTitle}
                            onChange={(e) => setInlineTitle(e.target.value)}
                            placeholder="Título de la tarea + Enter..."
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setInlineColumnKey(null);
                                setInlineTitle('');
                              }
                            }}
                            className="w-full min-h-[36px] rounded-[8px] border border-[#6E8B14] bg-[var(--studio-surface)] px-2.5 text-[12px] text-[var(--studio-ink)] focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setInlineColumnKey(null);
                                setInlineTitle('');
                              }}
                              className="px-2 py-1 text-[11px] text-[var(--studio-muted)]"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={
                                creatingKey === group.key || !inlineTitle.trim()
                              }
                              className="px-2.5 py-1 rounded-[7px] bg-[#6E8B14] text-white text-[11px] font-bold disabled:opacity-50"
                            >
                              Crear
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setInlineColumnKey(group.key);
                            setInlineTitle('');
                          }}
                          className="w-full min-h-[34px] rounded-[8px] px-2 text-left text-[12px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-surface)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Añadir tarea
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
