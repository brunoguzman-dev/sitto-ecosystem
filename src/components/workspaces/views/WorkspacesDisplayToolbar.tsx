'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Calendar,
  Columns3,
  List,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { SittoHelpBubble } from '@/components/workspaces/WorkspacesOnboardingGuide';
import type { KanbanBoardDto } from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  TaskPriority,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import type { DueFilter } from '@/modules/workspaces/workspaces-rbac';
import type {
  SavedViewDto,
  SavedViewGroupBy,
  SavedViewLayout,
  SavedViewSubGroupBy,
  SavedViewVisibility,
} from '@/modules/workspaces/workspaces-views-pg.service';
import type {
  DisplayConfig,
  DisplayPropertiesConfig,
  ProjectViewTab,
} from './types';

export interface WorkspacesDisplayToolbarProps {
  activeView: ProjectViewTab;
  onSelectView: (view: ProjectViewTab) => void;
  displayConfig: DisplayConfig;
  onChangeDisplayConfig: (next: DisplayConfig) => void;
  searchText: string;
  onChangeSearchText: (val: string) => void;
  priorityFilter: TaskPriority | 'ALL';
  onChangePriorityFilter: (val: TaskPriority | 'ALL') => void;
  dueFilter: DueFilter;
  onChangeDueFilter: (val: DueFilter) => void;
  assigneeFilter: string;
  onChangeAssigneeFilter: (val: string) => void;
  members: ProjectMemberDto[];
  boards: KanbanBoardDto[];
  activeBoardId: string | null;
  onSelectBoard: (boardId: string) => void;
  onOpenBoardSettings: () => void;
  savedViews: SavedViewDto[];
  onApplySavedView: (view: SavedViewDto) => void;
  onSaveCurrentView: (params: {
    name: string;
    visibility: SavedViewVisibility;
  }) => Promise<void>;
  onDeleteSavedView: (viewId: string) => Promise<void>;
  canMutate: boolean;
  onNewTask: () => void;
}

const LAYOUT_TABS: Array<{
  id: ProjectViewTab;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'KANBAN', label: 'Tablero', icon: <Columns3 className="w-3.5 h-3.5" /> },
  { id: 'LISTA', label: 'Lista', icon: <List className="w-3.5 h-3.5" /> },
  { id: 'TABLA', label: 'Tabla', icon: <Table2 className="w-3.5 h-3.5" /> },
  {
    id: 'CRONOGRAMA',
    label: 'Cronograma',
    icon: <Calendar className="w-3.5 h-3.5" />,
  },
  {
    id: 'AJUSTES',
    label: 'Ajustes',
    icon: <Settings2 className="w-3.5 h-3.5" />,
  },
];

const PROP_TOGGLES: Array<{ key: keyof DisplayPropertiesConfig; label: string }> =
  [
    { key: 'code', label: 'Código' },
    { key: 'priority', label: 'Prioridad' },
    { key: 'labels', label: 'Etiquetas' },
    { key: 'dueDate', label: 'Fecha límite' },
    { key: 'subtasks', label: 'Subtareas' },
    { key: 'checklists', label: 'Checklist' },
    { key: 'assignees', label: 'Asignados' },
    { key: 'blockers', label: 'Bloqueos' },
  ];

export function WorkspacesDisplayToolbar({
  activeView,
  onSelectView,
  displayConfig,
  onChangeDisplayConfig,
  searchText,
  onChangeSearchText,
  priorityFilter,
  onChangePriorityFilter,
  dueFilter,
  onChangeDueFilter,
  assigneeFilter,
  onChangeAssigneeFilter,
  members,
  boards,
  activeBoardId,
  onSelectBoard,
  onOpenBoardSettings,
  savedViews,
  onApplySavedView,
  onSaveCurrentView,
  onDeleteSavedView,
  canMutate,
  onNewTask,
}: WorkspacesDisplayToolbarProps) {
  const [displayOpen, setDisplayOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount =
    (priorityFilter !== 'ALL' ? 1 : 0) + (dueFilter !== 'ALL' ? 1 : 0) + (assigneeFilter !== 'ALL' ? 1 : 0);
  const [newViewName, setNewViewName] = useState('');
  const [newViewVisibility, setNewViewVisibility] =
    useState<SavedViewVisibility>('PROJECT');
  const [savingView, setSavingView] = useState(false);
  const displayWrapRef = useRef<HTMLDivElement>(null);
  const viewsWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!displayOpen && !viewsOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (displayOpen && displayWrapRef.current && !displayWrapRef.current.contains(t)) {
        setDisplayOpen(false);
      }
      if (viewsOpen && viewsWrapRef.current && !viewsWrapRef.current.contains(t)) {
        setViewsOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDisplayOpen(false);
        setViewsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onEsc);
    };
  }, [displayOpen, viewsOpen]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newViewName.trim()) return;
    setSavingView(true);
    try {
      await onSaveCurrentView({
        name: newViewName.trim(),
        visibility: newViewVisibility,
      });
      setNewViewName('');
      setViewsOpen(false);
    } finally {
      setSavingView(false);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Fila superior: Layouts en carril único + Vista + Vistas + Nueva Tarea */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full pb-0.5 pr-2 snap-x">
          {LAYOUT_TABS.map((t) => {
            const active = activeView === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectView(t.id)}
                className={`sitto-motion-btn shrink-0 snap-start whitespace-nowrap min-h-[38px] px-3 py-1.5 rounded-[10px] text-[13px] sm:text-[12px] inline-flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#6E8B14] text-white font-semibold'
                    : 'studio-elevated border border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] font-medium'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        {activeView !== 'AJUSTES' && (
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 relative">
          {(displayOpen || viewsOpen) && (
            <div
              aria-hidden="true"
              onClick={() => {
                setDisplayOpen(false);
                setViewsOpen(false);
              }}
              className="sm:hidden fixed inset-0 bg-black/45 backdrop-blur-[2px] z-40"
            />
          )}
          {boards.length > 1 && activeView === 'KANBAN' && (
            <select
              aria-label="Seleccionar tablero Kanban"
              value={activeBoardId ?? ''}
              onChange={(e) => onSelectBoard(e.target.value)}
              className="min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)]"
            >
              {boards.map((b) => (
                <option key={b.boardId} value={b.boardId}>
                  Tablero: {b.name}
                </option>
              ))}
            </select>
          )}

          {/* Popover Vista */}
          <div ref={displayWrapRef} className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setDisplayOpen((v) => !v);
                  setViewsOpen(false);
                }}
                className={`min-h-[38px] px-3 rounded-[10px] border text-[13px] sm:text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  displayOpen
                    ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)]'
                    : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Vista
              </button>
              <span className="hidden sm:inline-flex">
                <SittoHelpBubble
                  title="Vista y Filtros"
                  text="Personaliza cómo se agrupan las tarjetas (por columna, prioridad o responsable) y elige qué datos visibles muestra cada tarjeta."
                />
              </span>

              {displayOpen && (
                <div className="fixed inset-x-0 bottom-0 max-h-[82dvh] overflow-y-auto rounded-t-[18px] pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:bottom-auto sm:inset-x-auto sm:max-h-none sm:overflow-visible sm:absolute sm:right-0 sm:mt-2 w-auto sm:w-72 sm:rounded-[14px] z-50 studio-card border border-[var(--studio-border)] p-4 shadow-2xl space-y-3.5">
                  <div
                    aria-hidden="true"
                    className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
                  />
                  <div className="flex items-center justify-between sm:hidden pb-2 border-b border-[var(--studio-border)]">
                    <span className="text-[14px] font-semibold text-[var(--studio-ink)]">
                      Opciones de vista
                    </span>
                    <button
                      type="button"
                      aria-label="Cerrar Vista"
                      onClick={() => setDisplayOpen(false)}
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                      Agrupar por
                    </label>
                    <select
                      aria-label="Agrupar por"
                      value={displayConfig.groupBy}
                      onChange={(e) =>
                        onChangeDisplayConfig({
                          ...displayConfig,
                          groupBy: e.target.value as SavedViewGroupBy,
                        })
                      }
                      className="w-full min-h-[40px] sm:min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)]"
                    >
                      <option value="STATUS">Columna / Estado</option>
                      <option value="STATE_GROUP">Grupo de Estado (5)</option>
                      <option value="PRIORITY">Prioridad</option>
                      <option value="ASSIGNEE">Asignado</option>
                      <option value="NONE">Sin agrupar</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                      Sub-agrupar (swimlanes)
                    </label>
                    <select
                      aria-label="Sub-agrupar por"
                      value={displayConfig.subGroupBy}
                      onChange={(e) =>
                        onChangeDisplayConfig({
                          ...displayConfig,
                          subGroupBy: e.target.value as SavedViewSubGroupBy,
                        })
                      }
                      className="w-full min-h-[40px] sm:min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)]"
                    >
                      <option value="NONE">Ninguno</option>
                      <option value="PRIORITY">Prioridad</option>
                      <option value="ASSIGNEE">Asignado</option>
                    </select>
                  </div>

                  <div className="space-y-1.5 pt-1 border-t border-[var(--studio-border)]">
                    <div className="text-[11px] font-semibold text-[var(--studio-muted)]">
                      Propiedades visibles
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PROP_TOGGLES.map((prop) => {
                        const enabled = displayConfig.props[prop.key];
                        return (
                          <button
                            key={prop.key}
                            type="button"
                            onClick={() =>
                              onChangeDisplayConfig({
                                ...displayConfig,
                                props: {
                                  ...displayConfig.props,
                                  [prop.key]: !enabled,
                                },
                              })
                            }
                            className={`px-2 py-1 rounded-[7px] border text-[11.5px] font-medium cursor-pointer ${
                              enabled
                                ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                                : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]'
                            }`}
                          >
                            {prop.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

          {/* Vistas Guardadas */}
          <div ref={viewsWrapRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setViewsOpen((v) => !v);
                setDisplayOpen(false);
              }}
              className="min-h-[38px] px-2.5 sm:px-3 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5 text-[#6E8B14]" />
              <span>Vistas</span>
              <span className="tabular-nums text-[11px] font-normal text-[var(--studio-muted)]">
                ({savedViews.length})
              </span>
            </button>

            {viewsOpen && (
              <div className="fixed inset-x-0 bottom-0 max-h-[82dvh] overflow-y-auto rounded-t-[18px] pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:bottom-auto sm:inset-x-auto sm:max-h-none sm:overflow-visible sm:absolute sm:right-0 sm:mt-2 w-auto sm:w-80 sm:rounded-[14px] z-50 studio-card border border-[var(--studio-border)] p-4 shadow-2xl space-y-3">
                <div
                  aria-hidden="true"
                  className="sm:hidden w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto -mt-1 mb-1"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[14px] sm:text-[12.5px] font-semibold text-[var(--studio-ink)]">
                    Vistas Guardadas
                  </div>
                  <button
                    type="button"
                    aria-label="Cerrar vistas guardadas"
                    onClick={() => setViewsOpen(false)}
                    className="sm:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {savedViews.length === 0 ? (
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    Aún no guardaste vistas configuradas.
                  </p>
                ) : (
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                    {savedViews.map((v) => (
                      <li
                        key={v.viewId}
                        className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onApplySavedView(v);
                            setViewsOpen(false);
                          }}
                          className="min-w-0 text-left flex-1 cursor-pointer"
                        >
                          <div className="text-[12.5px] font-medium text-[var(--studio-ink)] truncate">
                            {v.name}
                          </div>
                          <div className="text-[10.5px] font-mono text-[var(--studio-muted)]">
                            {v.layout as SavedViewLayout} · {v.visibility}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteSavedView(v.viewId)}
                          aria-label={`Eliminar vista ${v.name}`}
                          className="text-[var(--studio-muted)] hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <form
                  onSubmit={handleSave}
                  className="pt-2 border-t border-[var(--studio-border)] space-y-2"
                >
                  <input
                    type="text"
                    required
                    value={newViewName}
                    onChange={(e) => setNewViewName(e.target.value)}
                    placeholder="Nombre de esta vista..."
                    className="w-full min-h-[40px] sm:min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[14px] sm:text-[12.5px] text-[var(--studio-ink)]"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label="Visibilidad de vista"
                      value={newViewVisibility}
                      onChange={(e) =>
                        setNewViewVisibility(
                          e.target.value as SavedViewVisibility
                        )
                      }
                      className="min-h-[38px] sm:min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)]"
                    >
                      <option value="PROJECT">Proyecto</option>
                      <option value="PRIVATE">Privada</option>
                    </select>
                    <button
                      type="submit"
                      disabled={savingView || !newViewName.trim()}
                      className="min-h-[38px] sm:min-h-[34px] px-3 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold disabled:opacity-50"
                    >
                      Guardar vista
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>

          {activeView === 'KANBAN' && (
            <button
              type="button"
              onClick={onOpenBoardSettings}
              aria-label="Configurar columnas y WIP"
              className="min-h-[38px] px-2.5 sm:px-3 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Columns3 className="w-3.5 h-3.5 text-[#6E8B14]" />
              <span className="hidden sm:inline">Columnas WIP</span>
            </button>
          )}

          {/* En móvil (< sm) el '+' verde central de la barra inferior ya crea tareas */}
          {canMutate && (
            <button
              type="button"
              onClick={onNewTask}
              className="hidden sm:inline-flex min-h-[38px] px-3.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva tarea
            </button>
          )}
          </div>
        )}
      </div>

      {/* Fila de filtros rápidos responsiva */}
      {activeView !== 'AJUSTES' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => onChangeSearchText(e.target.value)}
                placeholder="Buscar por título, código..."
                className="w-full min-h-[40px] sm:min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] pl-8 pr-3 text-[14px] sm:text-[12.5px] text-[var(--studio-ink)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              aria-label="Mostrar filtros"
              className={`sm:hidden min-h-[40px] px-3 rounded-[10px] border text-[13px] font-medium inline-flex items-center gap-1.5 shrink-0 tabular-nums cursor-pointer ${
                filtersOpen || activeFilterCount > 0
                  ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)]'
                  : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filtros{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
          </div>

          <select
            aria-label="Filtrar por prioridad"
            value={priorityFilter}
            onChange={(e) =>
              onChangePriorityFilter(e.target.value as TaskPriority | 'ALL')
            }
            className={`w-full lg:col-span-2 min-h-[40px] sm:min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] ${filtersOpen ? '' : 'hidden sm:block'}`}
          >
            <option value="ALL">Todas las prioridades</option>
            <option value="URGENT">Urgente</option>
            <option value="HIGH">Alta</option>
            <option value="MEDIUM">Media</option>
            <option value="LOW">Baja</option>
          </select>

          <select
            aria-label="Filtrar por vencimiento"
            value={dueFilter}
            onChange={(e) => onChangeDueFilter(e.target.value as DueFilter)}
            className={`w-full lg:col-span-2 min-h-[40px] sm:min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] ${filtersOpen ? '' : 'hidden sm:block'}`}
          >
            <option value="ALL">Cualquier fecha</option>
            <option value="OVERDUE">Vencidas</option>
            <option value="TODAY">Para hoy</option>
            <option value="THIS_WEEK">Esta semana</option>
            <option value="NO_DUE_DATE">Sin fecha límite</option>
          </select>

          <select
            aria-label="Filtrar por asignado"
            value={assigneeFilter}
            onChange={(e) => onChangeAssigneeFilter(e.target.value)}
            className={`w-full lg:col-span-3 min-h-[40px] sm:min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] ${filtersOpen ? '' : 'hidden sm:block'}`}
          >
            <option value="ALL">Todo el equipo</option>
            <option value="UNASSIGNED">Sin asignar</option>
            {members.map((m) => (
              <option key={m.sittoAccountId} value={m.sittoAccountId}>
                @{m.handle} · {m.fullName}
              </option>
            ))}
          </select>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onChangePriorityFilter('ALL');
                onChangeDueFilter('ALL');
                onChangeAssigneeFilter('ALL');
              }}
              className={`sm:hidden justify-self-start text-[12px] font-medium text-[#495F08] dark:text-[#CBE766] hover:underline py-1 cursor-pointer ${filtersOpen ? '' : 'hidden'}`}
            >
              Limpiar filtros ({activeFilterCount})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
