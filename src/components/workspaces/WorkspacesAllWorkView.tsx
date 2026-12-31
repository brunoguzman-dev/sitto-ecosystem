'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  FolderKanban,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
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
} from '@/components/workspaces/WorkspacesUiPrimitives';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import { TEXT_LIMITS } from '@/lib/text-limits';
import type {
  ProjectSummaryDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { StateGroup } from '@/modules/workspaces/workspaces-rbac';
import type {
  WorkspaceWorkItemsResultDto,
  WorkspaceWorkScope,
} from '@/modules/workspaces/workspaces-work-pg.service';
import type { WorkItemTypeDto } from '@/modules/workspaces/workspaces-workflows-pg.service';

interface WorkspacesAllWorkViewProps {
  onOpenTask: (taskId: string, projectId: string) => void;
  onOpenProject: (projectId: string) => void;
  refreshNonce?: number;
}

const SCOPE_TABS: Array<{ id: WorkspaceWorkScope; label: string }> = [
  { id: 'ALL', label: 'Todo' },
  { id: 'ASSIGNED', label: 'Asignadas a mí' },
  { id: 'CREATED', label: 'Creadas por mí' },
  { id: 'SUBSCRIBED', label: 'Suscritas' },
  { id: 'OVERDUE', label: 'Vencidas' },
];

const STATUS_META: Array<{ id: TaskStatus; label: string; dotColor: string }> = [
  { id: 'BACKLOG', label: 'Backlog', dotColor: '#94A3B8' },
  { id: 'TODO', label: 'Por hacer', dotColor: '#0EA5E9' },
  { id: 'IN_PROGRESS', label: 'En curso', dotColor: '#6E8B14' },
  { id: 'IN_REVIEW', label: 'En revisión', dotColor: '#D97706' },
  { id: 'BLOCKED', label: 'Bloqueada', dotColor: '#DC2626' },
  { id: 'DONE', label: 'Hecha', dotColor: '#16A34A' },
];

const PRIORITY_META: Record<TaskPriority, { label: string; dot: string }> = {
  URGENT: { label: 'Urgente', dot: 'bg-rose-500' },
  HIGH: { label: 'Alta', dot: 'bg-amber-500' },
  MEDIUM: { label: 'Media', dot: 'bg-[#6E8B14]' },
  LOW: { label: 'Baja', dot: 'bg-slate-400' },
};

export function WorkspacesAllWorkView({
  onOpenTask,
  onOpenProject,
  refreshNonce = 0,
}: WorkspacesAllWorkViewProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<WorkspaceWorkItemsResultDto | null>(null);
  const [viewScope, setViewScope] = useState<WorkspaceWorkScope>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [stateGroupFilter, setStateGroupFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [searchText, setSearchText] = useState('');
  const [layout, setLayout] = useState<'LIST' | 'TABLE' | 'BY_PROJECT'>('LIST');
  const [filtersOpenMobile, setFiltersOpenMobile] = useState(false);
  const [pageOffset, setPageOffset] = useState(0);
  const [pageLimit] = useState(20);
  const [loadingMore, setLoadingMore] = useState(false);

  // Modal de creación rápida cross-project
  const [createOpen, setCreateOpen] = useState(false);
  const [newProjectId, setNewProjectId] = useState('');
  const [newTypes, setNewTypes] = useState<WorkItemTypeDto[]>([]);
  const [newTypeId, setNewTypeId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('MEDIUM');
  const [newEstimate, setNewEstimate] = useState('');
  const [newDueAt, setNewDueAt] = useState('');
  const [creating, setCreating] = useState(false);

  const loadWorkItems = useCallback(
    async (opts?: { nextOffset?: number; append?: boolean }) => {
      const effOffset = opts?.nextOffset ?? pageOffset;
      if (opts?.append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const sp = new URLSearchParams();
        sp.set('viewScope', viewScope);
        sp.set('limit', String(pageLimit));
        sp.set('offset', String(effOffset));
        if (projectFilter) sp.set('projectId', projectFilter);
        if (stateGroupFilter) sp.set('stateGroup', stateGroupFilter);
        if (priorityFilter) sp.set('priority', priorityFilter);
        if (searchText.trim()) sp.set('search', searchText.trim());

        const res = await workspacesFetch<WorkspaceWorkItemsResultDto & { ok: boolean }>(
          `/api/v1/workspaces/work-items?${sp.toString()}`
        );
        setResult((prev) =>
          opts?.append && prev
            ? {
                ...res.data,
                items: [
                  ...prev.items,
                  ...res.data.items.filter(
                    (it) => !prev.items.some((p) => p.taskId === it.taskId)
                  ),
                ],
              }
            : res.data
        );
        if (res.data.projects.length > 0) {
          setNewProjectId((prev) => prev || res.data.projects[0].projectId);
        }
      } catch (err) {
        setMensaje({
          tipo: 'error',
          texto: err instanceof Error ? err.message : 'No se pudo cargar Todo el Trabajo.',
        });
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      viewScope,
      projectFilter,
      stateGroupFilter,
      priorityFilter,
      searchText,
      pageLimit,
      pageOffset,
      setMensaje,
    ]
  );

  useEffect(() => {
    setPageOffset(0);
    void loadWorkItems({ nextOffset: 0, append: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewScope, projectFilter, stateGroupFilter, priorityFilter, searchText, refreshNonce]);

  useEffect(() => {
    if (!createOpen || !newProjectId) return;
    void workspacesFetch<{ types?: WorkItemTypeDto[] }>(
      `/api/v1/workspaces/projects/${newProjectId}/types`
    )
      .then((res) => {
        const active = (res.data.types ?? []).filter((t) => t.isActive);
        setNewTypes(active);
        const def = active.find((t) => t.isDefault) ?? active[0];
        setNewTypeId(def?.typeId ?? '');
      })
      .catch(() => setNewTypes([]));
  }, [createOpen, newProjectId]);

  const handleQuickStatus = async (task: TaskSummaryDto, nextStatus: TaskStatus) => {
    try {
      await workspacesFetch(`/api/v1/workspaces/tasks/${task.taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      emitSittoToast({
        nivel: 'success',
        titulo: `${task.code} actualizado`,
        mensaje: `Estado cambiado a ${STATUS_META.find((s) => s.id === nextStatus)?.label ?? nextStatus}`,
      });
      await loadWorkItems();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo cambiar el estado.',
      });
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectId || newTitle.trim().length < 2) return;
    setCreating(true);
    try {
      await workspacesFetch(`/api/v1/workspaces/projects/${newProjectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          priority: newPriority,
          workItemTypeId: newTypeId || undefined,
          estimatePoints: newEstimate !== '' ? Number(newEstimate) : null,
          dueAt: newDueAt ? `${newDueAt}T18:00:00Z` : null,
        }),
      });
      setCreateOpen(false);
      setNewTitle('');
      setNewEstimate('');
      setNewDueAt('');
      emitSittoToast({ nivel: 'success', titulo: 'Elemento de trabajo creado' });
      await loadWorkItems();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo crear el elemento.',
      });
    } finally {
      setCreating(false);
    }
  };

  const items = result?.items ?? [];
  const projects: ProjectSummaryDto[] = result?.projects ?? [];

  const groupedByProject = projects
    .map((p) => ({
      project: p,
      tasks: items.filter((t) => t.projectId === p.projectId),
    }))
    .filter((g) => g.tasks.length > 0);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <PlaneToolbarHeader
        headingLevel="h1"
        icon={CheckSquare}
        title="Todo el Trabajo"
        subtitle="Vista unificada de elementos de trabajo entre todos los proyectos del workspace activo."
        count={result?.totalCount ?? 0}
        countLabel="elementos"
        primaryAction={
          projects.length > 0
            ? {
                label: 'Nuevo elemento',
                icon: Plus,
                onClick: () => setCreateOpen(true),
              }
            : undefined
        }
        extraActions={
          <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
            {(
              [
                { id: 'LIST', label: 'Lista', icon: <List className="w-3.5 h-3.5" /> },
                { id: 'TABLE', label: 'Tabla', icon: <Table2 className="w-3.5 h-3.5" /> },
                { id: 'BY_PROJECT', label: 'Por proyecto', icon: <FolderKanban className="w-3.5 h-3.5" /> },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLayout(opt.id)}
                className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  layout === opt.id
                    ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        }
      />

      {mensaje && <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />}

      {/* Vistas de alcance estilo Plane + Filtros en línea */}
      <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar items-center gap-1.5 pb-0.5">
            {SCOPE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setViewScope(t.id)}
                className={`shrink-0 whitespace-nowrap min-h-[38px] sm:min-h-[36px] px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer transition-colors ${
                  viewScope === t.id
                    ? 'bg-[#6E8B14] text-white'
                    : 'border border-[var(--studio-border)] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full lg:w-auto">
            <div className="relative min-w-0 flex-1 lg:w-64">
              <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Buscar código, título o proyecto..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[36px]"
              />
            </div>
            <button
              type="button"
              onClick={() => setFiltersOpenMobile((v) => !v)}
              aria-expanded={filtersOpenMobile}
              aria-label="Mostrar filtros"
              className={`sm:hidden shrink-0 min-h-[42px] px-3 rounded-[8px] border text-[12px] font-semibold inline-flex items-center gap-1.5 tabular-nums cursor-pointer ${
                filtersOpenMobile || projectFilter || stateGroupFilter || priorityFilter
                  ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)]'
                  : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filtros</span>
              {(projectFilter ? 1 : 0) + (stateGroupFilter ? 1 : 0) + (priorityFilter ? 1 : 0) > 0 && (
                <span className="font-mono text-[11px]">
                  ({(projectFilter ? 1 : 0) + (stateGroupFilter ? 1 : 0) + (priorityFilter ? 1 : 0)})
                </span>
              )}
            </button>
          </div>
        </div>

        <div
          className={`${
            filtersOpenMobile ? 'grid' : 'hidden sm:flex'
          } grid-cols-1 sm:flex-wrap items-center gap-2 pt-2 border-t border-[var(--studio-border)]/70`}
        >
          <select
            aria-label="Filtrar por proyecto"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[36px]"
          >
            <option value="">Todos los proyectos ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                [{p.code}] {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por grupo de estado"
            value={stateGroupFilter}
            onChange={(e) => setStateGroupFilter(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[36px]"
          >
            <option value="">Todos los estados</option>
            {(
              [
                ['BACKLOG', 'Backlog'],
                ['UNSTARTED', 'Por iniciar'],
                ['STARTED', 'En curso'],
                ['COMPLETED', 'Completado'],
                ['CANCELLED', 'Cancelado'],
              ] as Array<[StateGroup, string]>
            ).map(([val, lbl]) => (
              <option key={val} value={val}>
                {lbl} ({result?.facets.byStateGroup[val] ?? 0})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por prioridad"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[36px]"
          >
            <option value="">Todas las prioridades</option>
            {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]).map((pr) => (
              <option key={pr} value={pr}>
                {PRIORITY_META[pr].label} ({result?.facets.byPriority[pr] ?? 0})
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && !result ? (
        <WorkspaceLoadingCard text="Consultando elementos de trabajo..." />
      ) : items.length === 0 ? (
        <WorkspaceEmptyState
          title="Sin elementos de trabajo en esta vista"
          description="Ajusta los filtros o crea un nuevo elemento asignado a cualquiera de tus proyectos."
        />
      ) : layout === 'TABLE' ? (
        <>
          <div className="md:hidden space-y-2.5">
            {items.map((t) => {
              const stMeta = STATUS_META.find((s) => s.id === t.status) ?? STATUS_META[1];
              return (
                <article
                  key={t.taskId}
                  className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 space-y-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenTask(t.taskId, t.projectId)}
                    className="w-full text-left space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                        {t.code}
                      </span>
                      <span className="text-[11px] text-[var(--studio-muted)] truncate">
                        {t.projectName}
                      </span>
                    </div>
                    <div className="text-[14px] font-semibold text-[var(--studio-ink)] leading-snug">
                      {t.title}
                    </div>
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--studio-border)]/70">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--studio-body)]">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: stMeta.dotColor }}
                      />
                      {stMeta.label}
                    </span>
                    <div className="flex items-center gap-2 text-[11px] text-[var(--studio-muted)] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <span className={`w-2 h-2 rounded-full ${PRIORITY_META[t.priority].dot}`} />
                        {PRIORITY_META[t.priority].label}
                      </span>
                      {t.dueAt && <span className="font-mono">{t.dueAt.slice(0, 10)}</span>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="hidden md:block rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-muted)] bg-[var(--studio-canvas)]">
                <th className="py-2.5 px-3">Código</th>
                <th className="py-2.5 px-3">Elemento</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Proyecto</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3">Prioridad</th>
                <th className="py-2.5 px-3 text-right">Pts</th>
                <th className="py-2.5 px-3">Vence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]/70">
              {items.map((t) => {
                const stMeta = STATUS_META.find((s) => s.id === t.status) ?? STATUS_META[1];
                return (
                  <tr
                    key={t.taskId}
                    tabIndex={0}
                    role="button"
                    onClick={() => onOpenTask(t.taskId, t.projectId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenTask(t.taskId, t.projectId);
                      }
                    }}
                    className="hover:bg-[var(--studio-elevated)]/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6E8B14]"
                  >
                    <td className="py-2 px-3 font-mono text-[11.5px] font-semibold text-[var(--studio-muted)] tabular-nums whitespace-nowrap">
                      {t.code}
                    </td>
                    <td className="py-2 px-3 font-medium text-[var(--studio-ink)] max-w-xs truncate">
                      {t.title}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {t.workItemType ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] border border-[var(--studio-border)] text-[11px]">
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: t.workItemType.color }}
                          />
                          {t.workItemType.name}
                        </span>
                      ) : (
                        <span className="text-[var(--studio-muted)]">Tarea</span>
                      )}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-[11.5px] text-[var(--studio-body)]">
                      {t.projectName}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px]">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: stMeta.dotColor }}
                        />
                        {stMeta.label}
                      </span>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px]">
                        <span className={`w-2 h-2 rounded-full ${PRIORITY_META[t.priority].dot}`} />
                        {PRIORITY_META[t.priority].label}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[var(--studio-muted)]">
                      {t.estimatePoints ?? '—'}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11.5px] tabular-nums text-[var(--studio-muted)] whitespace-nowrap">
                      {t.dueAt ? t.dueAt.slice(0, 10) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      ) : layout === 'BY_PROJECT' ? (
        <div className="space-y-3">
          {groupedByProject.map((grp) => (
            <section
              key={grp.project.projectId}
              className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-visible"
            >
              <div className="px-4 py-2.5 border-b border-[var(--studio-border)] flex items-center justify-between gap-2 bg-[var(--studio-canvas)] rounded-t-[12px]">
                <button
                  type="button"
                  onClick={() => onOpenProject(grp.project.projectId)}
                  className="flex items-center gap-2 text-[13px] font-bold text-[var(--studio-ink)] hover:text-[#6E8B14] cursor-pointer"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: grp.project.color }}
                  />
                  <span className="font-mono text-[11.5px] text-[var(--studio-muted)]">
                    {grp.project.code}
                  </span>
                  <span>{grp.project.name}</span>
                </button>
                <span className="text-[11.5px] font-mono tabular-nums text-[var(--studio-muted)]">
                  {grp.tasks.length} elementos
                </span>
              </div>
              <ul className="divide-y divide-[var(--studio-border)]/70">
                {grp.tasks.map((t) => {
                  const stMeta = STATUS_META.find((s) => s.id === t.status) ?? STATUS_META[1];
                  return (
                    <li
                      key={t.taskId}
                      className="px-3.5 sm:px-4 py-2.5 sm:py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 hover:bg-[var(--studio-elevated)]/50"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenTask(t.taskId, t.projectId)}
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer min-h-[36px]"
                      >
                        <span className={`w-2 h-2 rounded-full shrink-0 ${PRIORITY_META[t.priority].dot}`} />
                        <span className="font-mono text-[11.5px] text-[var(--studio-muted)] tabular-nums shrink-0">
                          {t.code}
                        </span>
                        <span className="text-[13px] font-medium text-[var(--studio-ink)] truncate">
                          {t.title}
                        </span>
                      </button>
                      <PlanePopoverMenu<TaskStatus>
                        align="right"
                        widthClass="w-44"
                        ariaLabel={`Cambiar estado de ${t.code}`}
                        value={t.status}
                        options={STATUS_META.map((s) => ({
                          value: s.id,
                          label: s.label,
                          dotColor: s.dotColor,
                        }))}
                        onSelect={(next) => void handleQuickStatus(t, next)}
                        trigger={
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11.5px] font-medium text-[var(--studio-ink)]">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: stMeta.dotColor }}
                            />
                            {stMeta.label}
                          </span>
                        }
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <section className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-visible">
          <ul className="divide-y divide-[var(--studio-border)]/70">
            {items.map((t) => {
              const stMeta = STATUS_META.find((s) => s.id === t.status) ?? STATUS_META[1];
              return (
                <li
                  key={t.taskId}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[var(--studio-elevated)]/55 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenTask(t.taskId, t.projectId)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${PRIORITY_META[t.priority].dot}`} />
                    <span className="font-mono text-[11.5px] font-semibold text-[var(--studio-muted)] tabular-nums shrink-0 w-[72px]">
                      {t.code}
                    </span>
                    <span className="text-[13px] font-medium text-[var(--studio-ink)] truncate">
                      {t.title}
                    </span>
                    {t.workItemType && (
                      <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] text-[10.5px] font-semibold text-[var(--studio-body)] shrink-0">
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: t.workItemType.color }}
                        />
                        {t.workItemType.name}
                      </span>
                    )}
                    {typeof t.estimatePoints === 'number' && (
                      <span className="hidden sm:inline px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] text-[10.5px] font-mono tabular-nums text-[var(--studio-muted)] shrink-0">
                        {t.estimatePoints} pts
                      </span>
                    )}
                    <span className="hidden md:inline px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[10.5px] text-[var(--studio-muted)] shrink-0">
                      {t.projectName}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {t.dueAt && (
                      <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                        {t.dueAt.slice(0, 10)}
                      </span>
                    )}
                    <PlanePopoverMenu<TaskStatus>
                      align="right"
                      widthClass="w-44"
                      ariaLabel={`Estado de ${t.code}`}
                      value={t.status}
                      options={STATUS_META.map((s) => ({
                        value: s.id,
                        label: s.label,
                        dotColor: s.dotColor,
                      }))}
                      onSelect={(next) => void handleQuickStatus(t, next)}
                      trigger={
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-medium text-[var(--studio-ink)]">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: stMeta.dotColor }}
                          />
                          <span>{stMeta.label}</span>
                        </span>
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          {result && result.totalCount > 0 && (
            <div className="px-4 py-3 border-t border-[var(--studio-border)] bg-[var(--studio-rail)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
              <span className="tabular-nums">
                Mostrando <strong className="text-[var(--studio-ink)]">{result.items.length}</strong> de{' '}
                <strong className="text-[var(--studio-ink)]">{result.totalCount}</strong> elementos
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {result.items.length < result.totalCount && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => {
                      const nextOffset = result.items.length;
                      setPageOffset(nextOffset);
                      void loadWorkItems({ nextOffset, append: true });
                    }}
                    className="h-8 px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-xs font-semibold text-[#495F08] dark:text-[#B4D927] tabular-nums cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore
                      ? 'Cargando...'
                      : `Mostrar más (${result.totalCount - result.items.length} restantes)`}
                  </button>
                )}
                {Math.ceil(result.totalCount / pageLimit) > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={pageOffset <= 0 || loading}
                      onClick={() => {
                        const prevOffset = Math.max(0, pageOffset - pageLimit);
                        setPageOffset(prevOffset);
                        void loadWorkItems({ nextOffset: prevOffset, append: false });
                      }}
                      className="h-8 px-2.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)] disabled:opacity-40 cursor-pointer"
                    >
                      Anterior
                    </button>
                    <span className="px-1.5 tabular-nums font-semibold text-[var(--studio-ink)]">
                      Página {Math.floor(pageOffset / pageLimit) + 1} /{' '}
                      {Math.max(1, Math.ceil(result.totalCount / pageLimit))}
                    </span>
                    <button
                      type="button"
                      disabled={pageOffset + pageLimit >= result.totalCount || loading}
                      onClick={() => {
                        const nextOffset = pageOffset + pageLimit;
                        setPageOffset(nextOffset);
                        void loadWorkItems({ nextOffset, append: false });
                      }}
                      className="h-8 px-2.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)] disabled:opacity-40 cursor-pointer"
                    >
                      Siguiente
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nuevo Elemento de Trabajo"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] space-y-3.5 shadow-2xl"
          >
            <div
              aria-hidden="true"
              className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
            />
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Nuevo Elemento de Trabajo
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setCreateOpen(false)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Proyecto *
                </label>
                <select
                  required
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                >
                  {projects.map((p) => (
                    <option key={p.projectId} value={p.projectId}>
                      [{p.code}] {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Tipo de elemento
                </label>
                <select
                  value={newTypeId}
                  onChange={(e) => setNewTypeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                >
                  {newTypes.map((t) => (
                    <option key={t.typeId} value={t.typeId}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                Título *
              </label>
              <input
                type="text"
                required
                maxLength={TEXT_LIMITS.TASK_TITLE_MAX}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ej. Configurar flujo de aprobación de entregas"
                className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[13px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Prioridad
                </label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                  className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                >
                  <option value="URGENT">Urgente</option>
                  <option value="HIGH">Alta</option>
                  <option value="MEDIUM">Media</option>
                  <option value="LOW">Baja</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Estimación (pts)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={newEstimate}
                  onChange={(e) => setNewEstimate(e.target.value)}
                  placeholder="0-100"
                  className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] tabular-nums text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Vencimiento
                </label>
                <input
                  type="date"
                  value={newDueAt}
                  onChange={(e) => setNewDueAt(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[16px] sm:text-[12px] tabular-nums text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer min-h-[42px] sm:min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[40px]"
              >
                {creating ? 'Creando...' : 'Crear elemento'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
