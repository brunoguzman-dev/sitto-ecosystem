'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Plus,
  Search,
  Tag,
  UserPlus,
  X,
} from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { TEXT_LIMITS } from '@/lib/text-limits';
import type { KanbanColumnDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  TaskDetailDto,
  TaskPriority,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { ProjectLabelDto } from '@/modules/workspaces/workspaces-views-pg.service';
import type { WorkItemTypeDto } from '@/modules/workspaces/workspaces-workflows-pg.service';

export const TASK_STATUS_OPTIONS: { id: TaskStatus; label: string }[] = [
  { id: 'BACKLOG', label: 'Backlog' },
  { id: 'TODO', label: 'Por hacer' },
  { id: 'IN_PROGRESS', label: 'En curso' },
  { id: 'IN_REVIEW', label: 'En revisión' },
  { id: 'BLOCKED', label: 'Bloqueada' },
  { id: 'DONE', label: 'Hecha' },
];

export const TASK_PRIORITY_OPTIONS: {
  id: TaskPriority;
  label: string;
  cls: string;
}[] = [
  {
    id: 'URGENT',
    label: 'Urgente',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
  {
    id: 'HIGH',
    label: 'Alta',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
  {
    id: 'MEDIUM',
    label: 'Media',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  {
    id: 'LOW',
    label: 'Baja',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]',
  },
];

export interface TaskPropertiesInspectorProps {
  task: TaskDetailDto;
  boardColumns: KanbanColumnDto[];
  projectTypes: WorkItemTypeDto[];
  projectLabels: ProjectLabelDto[];
  projectMembers: ProjectMemberDto[];
  isViewer: boolean;
  busy: boolean;
  subscribing: boolean;
  areaDraft: string;
  setAreaDraft: (val: string) => void;
  startDraft: string;
  setStartDraft: (val: string) => void;
  dueDraft: string;
  setDueDraft: (val: string) => void;
  estimateDraft: string;
  setEstimateDraft: (val: string) => void;
  customPropsDraft: Record<string, unknown>;
  setCustomPropsDraft: React.Dispatch<
    React.SetStateAction<Record<string, unknown>>
  >;
  newLabelText: string;
  setNewLabelText: (val: string) => void;
  onPatchTask: (payload: Record<string, unknown>) => Promise<void>;
  onToggleSubscribe: () => Promise<void>;
  onToggleAssignee: (accountId: string) => Promise<void>;
  onAddLabel: (e: React.FormEvent) => Promise<void>;
  onRemoveLabel: (label: string) => Promise<void>;
  hideQuickFieldsOnMobile?: boolean;
}

const fieldSelectCls =
  'w-full min-h-[42px] lg:min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[13.5px] lg:text-xs font-medium text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none disabled:opacity-70';

const fieldInputCls =
  'w-full min-h-[42px] lg:min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[14px] lg:text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none disabled:opacity-70';

export function TaskPropertiesInspector({
  task,
  boardColumns,
  projectTypes,
  projectLabels,
  projectMembers,
  isViewer,
  busy,
  subscribing,
  areaDraft,
  setAreaDraft,
  startDraft,
  setStartDraft,
  dueDraft,
  setDueDraft,
  estimateDraft,
  setEstimateDraft,
  customPropsDraft,
  setCustomPropsDraft,
  newLabelText,
  setNewLabelText,
  onPatchTask,
  onToggleSubscribe,
  onToggleAssignee,
  onAddLabel,
  onRemoveLabel,
  hideQuickFieldsOnMobile = false,
}: TaskPropertiesInspectorProps) {
  const [assigneePopoverOpen, setAssigneePopoverOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const assigneePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!assigneePopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        assigneePopoverRef.current &&
        !assigneePopoverRef.current.contains(e.target as Node)
      ) {
        setAssigneePopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAssigneePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [assigneePopoverOpen]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return projectMembers;
    return projectMembers.filter(
      (m) =>
        m.handle.toLowerCase().includes(q) ||
        (m.fullName && m.fullName.toLowerCase().includes(q))
    );
  }, [projectMembers, memberSearch]);

  const quickFieldsWrapperCls = hideQuickFieldsOnMobile
    ? 'hidden lg:block space-y-3'
    : 'space-y-3';

  return (
    <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
          Propiedades
        </p>
        <button
          type="button"
          disabled={subscribing}
          onClick={() => void onToggleSubscribe()}
          className={`min-h-[40px] lg:min-h-[30px] px-3 lg:px-2.5 py-1 rounded-[8px] border text-xs lg:text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
            task.isSubscribed
              ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
              : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
          }`}
        >
          {task.isSubscribed ? (
            <BellOff className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
          ) : (
            <Bell className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
          )}
          <span className="tabular-nums">
            {task.isSubscribed ? 'Siguiendo' : 'Seguir'} (
            {task.subscriberCount ?? 0})
          </span>
        </button>
      </div>

      {/* Estado / Columna y Prioridad (ocultos en móvil si ya viven en la barra rápida superior) */}
      <div className={quickFieldsWrapperCls}>
        <div>
          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
            {boardColumns.length > 0 && !task.parentTaskId
              ? 'Columna / Estado'
              : 'Estado'}
          </label>
          {boardColumns.length > 0 && !task.parentTaskId ? (
            <select
              aria-label="Columna de la tarea"
              value={task.columnId ?? ''}
              disabled={isViewer || busy}
              onChange={(e) => void onPatchTask({ columnId: e.target.value })}
              className={fieldSelectCls}
            >
              {boardColumns.map((col) => (
                <option key={col.columnId} value={col.columnId}>
                  {col.name}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label="Estado de la tarea"
              value={task.status}
              disabled={isViewer || busy}
              onChange={(e) =>
                void onPatchTask({ status: e.target.value as TaskStatus })
              }
              className={fieldSelectCls}
            >
              {TASK_STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
            Prioridad
          </label>
          <select
            aria-label="Prioridad de la tarea"
            value={task.priority}
            disabled={isViewer || busy}
            onChange={(e) =>
              void onPatchTask({ priority: e.target.value as TaskPriority })
            }
            className={fieldSelectCls}
          >
            {TASK_PRIORITY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Responsables: solo asignados + popover "+ Asignar" con búsqueda */}
      <div
        ref={assigneePopoverRef}
        className="relative pt-3 border-t border-[var(--studio-border)] space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--studio-muted)]">
            <UserPlus className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
            <span className="tabular-nums">
              Responsables ({task.assignees.length})
            </span>
          </span>
          {!isViewer && projectMembers.length > 0 && (
            <button
              type="button"
              disabled={busy}
              aria-expanded={assigneePopoverOpen}
              onClick={() => {
                setAssigneePopoverOpen((prev) => !prev);
                setMemberSearch('');
              }}
              className="min-h-[36px] lg:min-h-[28px] inline-flex items-center gap-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-2.5 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] cursor-pointer disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              <span>Asignar</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {task.assignees.map((assignee) => (
            <span
              key={assignee.sittoAccountId}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#6E8B14]/45 bg-[#B4D927]/15 pl-1 pr-2 py-1 text-[11.5px] font-semibold text-[var(--studio-ink)]"
            >
              <SittoUserAvatar
                name={assignee.fullName || assignee.handle}
                avatarUrl={assignee.avatarUrl}
                size="xs"
              />
              <span className="font-[family-name:var(--font-sitto-mono)]">
                @{assignee.handle}
              </span>
              {!isViewer && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onToggleAssignee(assignee.sittoAccountId)}
                  aria-label={`Quitar responsable @${assignee.handle}`}
                  className="ml-0.5 rounded-full p-0.5 text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {task.assignees.length === 0 && (
            <span className="text-xs text-[var(--studio-muted)]">
              Sin asignar
            </span>
          )}
        </div>

        {assigneePopoverOpen && !isViewer && (
          <div className="z-30 mt-1 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2 shadow-xl space-y-2 lg:absolute lg:left-0 lg:right-0">
            {projectMembers.length > 4 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--studio-muted)]" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Buscar miembro..."
                  aria-label="Buscar miembro para asignar"
                  className="w-full min-h-[40px] lg:min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] pl-8 pr-2.5 text-[14px] lg:text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
                />
              </div>
            )}
            <div className="max-h-52 overflow-y-auto space-y-1">
              {filteredMembers.map((member) => {
                const active = task.assignees.some(
                  (a) => a.sittoAccountId === member.sittoAccountId
                );
                return (
                  <button
                    key={member.sittoAccountId}
                    type="button"
                    disabled={busy}
                    onClick={() => void onToggleAssignee(member.sittoAccountId)}
                    className={`w-full min-h-[40px] flex items-center justify-between gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                      active
                        ? 'bg-[#B4D927]/15 text-[var(--studio-ink)] font-semibold'
                        : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <SittoUserAvatar
                        name={member.fullName || member.handle}
                        avatarUrl={member.avatarUrl}
                        size="xs"
                      />
                      <div className="min-w-0">
                        {member.fullName && (
                          <p className="truncate text-xs text-[var(--studio-ink)]">
                            {member.fullName}
                          </p>
                        )}
                        <p className="truncate font-[family-name:var(--font-sitto-mono)] text-[11px] text-[var(--studio-muted)]">
                          @{member.handle}
                        </p>
                      </div>
                    </div>
                    {active && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#6E8B14]" />
                    )}
                  </button>
                );
              })}
              {filteredMembers.length === 0 && (
                <p className="px-2 py-2 text-xs text-[var(--studio-muted)] text-center">
                  No se encontraron miembros.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Fechas y Área */}
      <div className="pt-3 border-t border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Inicio
            </label>
            <input
              type="date"
              aria-label="Fecha de inicio"
              value={startDraft}
              disabled={isViewer || busy}
              onChange={(e) => {
                const val = e.target.value;
                setStartDraft(val);
                void onPatchTask({
                  startAt: val ? `${val}T09:00:00Z` : null,
                });
              }}
              className={`${fieldInputCls} tabular-nums`}
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
              Límite
            </label>
            <input
              type="date"
              aria-label="Fecha límite"
              value={dueDraft}
              disabled={isViewer || busy}
              onChange={(e) => {
                const val = e.target.value;
                setDueDraft(val);
                void onPatchTask({ dueAt: val ? `${val}T18:00:00Z` : null });
              }}
              className={`${fieldInputCls} tabular-nums`}
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
            Área
          </label>
          <input
            type="text"
            aria-label="Área de la tarea"
            value={areaDraft}
            disabled={isViewer || busy}
            onChange={(e) => setAreaDraft(e.target.value)}
            onBlur={() => {
              if (areaDraft.trim() && areaDraft.trim() !== task.areaTag) {
                void onPatchTask({ areaTag: areaDraft.trim() });
              }
            }}
            className={fieldInputCls}
          />
        </div>

        {projectTypes.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Tipo de elemento
              </label>
              <select
                aria-label="Tipo de elemento de trabajo"
                value={task.workItemTypeId ?? ''}
                disabled={isViewer || busy}
                onChange={(e) =>
                  void onPatchTask({
                    workItemTypeId: e.target.value || null,
                  })
                }
                className={fieldSelectCls}
              >
                {projectTypes.map((tp) => (
                  <option key={tp.typeId} value={tp.typeId}>
                    {tp.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Estimación (pts)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                aria-label="Puntos de estimación"
                value={estimateDraft}
                disabled={isViewer || busy}
                onChange={(e) => setEstimateDraft(e.target.value)}
                onBlur={() => {
                  const nextVal =
                    estimateDraft.trim() === ''
                      ? null
                      : Math.max(0, Math.min(100, Number(estimateDraft)));
                  if (nextVal !== (task.estimatePoints ?? null)) {
                    void onPatchTask({ estimatePoints: nextVal });
                  }
                }}
                placeholder="0-100"
                className={`${fieldInputCls} tabular-nums`}
              />
            </div>
          </div>
        )}
      </div>

      {/* Etiquetas */}
      <div className="pt-3 border-t border-[var(--studio-border)] space-y-2.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--studio-muted)]">
          <Tag className="h-3 w-3" />
          Etiquetas
        </span>

        {task.labels.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {task.labels.map((lbl) => {
              const catalogMatch = projectLabels.find(
                (pl) => pl.name.toLowerCase() === lbl.toLowerCase()
              );
              return (
                <span
                  key={lbl}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 text-xs lg:text-[11px] font-medium text-[var(--studio-ink)]"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: catalogMatch?.color ?? '#6E8B14',
                    }}
                  />
                  {lbl}
                  {!isViewer && (
                    <button
                      type="button"
                      onClick={() => void onRemoveLabel(lbl)}
                      aria-label={`Quitar etiqueta ${lbl}`}
                      className="text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        )}

        {!isViewer && (
          <form onSubmit={(e) => void onAddLabel(e)} className="flex gap-1.5">
            <input
              type="text"
              maxLength={TEXT_LIMITS.LABEL_NAME_MAX}
              value={newLabelText}
              onChange={(e) => setNewLabelText(e.target.value)}
              placeholder="Nueva etiqueta..."
              aria-label="Nueva etiqueta"
              className="flex-1 min-w-0 min-h-[40px] lg:min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 text-[14px] lg:text-[11.5px] text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !newLabelText.trim()}
              aria-label="Agregar etiqueta"
              className="min-h-[40px] min-w-[40px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] cursor-pointer disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        )}

        {!isViewer && projectLabels.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {projectLabels
              .filter(
                (pl) =>
                  !task.labels.some(
                    (l) => l.toLowerCase() === pl.name.toLowerCase()
                  )
              )
              .map((pl) => (
                <button
                  key={pl.labelId}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onPatchTask({
                      labels: [...task.labels, pl.name],
                    })
                  }
                  className="min-h-[32px] lg:min-h-[24px] inline-flex items-center gap-1 rounded-[6px] border border-dashed border-[var(--studio-border)] hover:border-[#6E8B14] px-2 py-0.5 text-[11px] lg:text-[10.5px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: pl.color }}
                  />
                  + {pl.name}
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Propiedades Personalizadas del Tipo de Elemento */}
      {(() => {
        const activeType = projectTypes.find(
          (tp) => tp.typeId === task.workItemTypeId
        );
        const activeProps = (activeType?.properties ?? []).filter(
          (p) => p.isActive
        );
        if (activeProps.length === 0) return null;
        return (
          <div className="pt-3 border-t border-[var(--studio-border)] space-y-2.5">
            <p className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Propiedades de {activeType?.name}
            </p>
            {activeProps.map((prop) => {
              const rawVal = customPropsDraft[prop.propKey];
              const saveProp = (nextValue: unknown) => {
                const updated = {
                  ...customPropsDraft,
                  [prop.propKey]: nextValue,
                };
                setCustomPropsDraft(updated);
                void onPatchTask({ customProperties: updated });
              };

              return (
                <div key={prop.propertyId} className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--studio-body)]">
                    {prop.displayName}
                    {prop.isRequired ? ' *' : ''}
                  </label>
                  {prop.propertyType === 'SELECT' ? (
                    <select
                      value={String(rawVal ?? '')}
                      disabled={isViewer || busy}
                      onChange={(e) => saveProp(e.target.value || null)}
                      className={fieldSelectCls}
                    >
                      <option value="">Seleccionar...</option>
                      {prop.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : prop.propertyType === 'BOOLEAN' ? (
                    <button
                      type="button"
                      disabled={isViewer || busy}
                      onClick={() => saveProp(!Boolean(rawVal))}
                      className={`min-h-[40px] lg:min-h-[32px] px-3 py-1 rounded-[7px] border text-xs font-medium cursor-pointer ${
                        Boolean(rawVal)
                          ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]'
                      }`}
                    >
                      {Boolean(rawVal) ? 'Sí' : 'No'}
                    </button>
                  ) : (
                    <input
                      type={
                        prop.propertyType === 'NUMBER'
                          ? 'number'
                          : prop.propertyType === 'DATE'
                            ? 'date'
                            : prop.propertyType === 'URL'
                              ? 'url'
                              : 'text'
                      }
                      value={String(rawVal ?? '')}
                      disabled={isViewer || busy}
                      onChange={(e) =>
                        setCustomPropsDraft((prev) => ({
                          ...prev,
                          [prop.propKey]: e.target.value,
                        }))
                      }
                      onBlur={() => {
                        const v = customPropsDraft[prop.propKey];
                        saveProp(v === '' ? null : v);
                      }}
                      className={fieldInputCls}
                    />
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}
