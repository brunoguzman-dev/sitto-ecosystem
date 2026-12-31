'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { FolderKanban, MoreHorizontal, Plus, UserPlus } from 'lucide-react';
import type { ProjectSummaryDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
} from './WorkspacesUiPrimitives';
import { SittoHelpBubble } from './WorkspacesOnboardingGuide';
import type { ProjectViewTab } from './views/types';
import { MobileBottomSheetSelect } from './views/MobileBottomSheetSelect';
import { useProjectBoardController } from './views/useProjectBoardController';
import { WorkspacesDisplayToolbar } from './views/WorkspacesDisplayToolbar';
import {
  CreateProjectModal,
  CreateTaskModal,
  ProjectQuickInviteModal,
} from './views/WorkspacesProjectModals';

const WorkspacesBoardView = dynamic(
  () => import('./views/WorkspacesBoardView').then((m) => m.WorkspacesBoardView),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando tablero Kanban..." /> }
);

const WorkspacesListView = dynamic(
  () => import('./views/WorkspacesListView').then((m) => m.WorkspacesListView),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando vista en lista..." /> }
);

const WorkspacesTableView = dynamic(
  () => import('./views/WorkspacesTableView').then((m) => m.WorkspacesTableView),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando tabla de tareas..." /> }
);

const WorkspacesProjectCalendarView = dynamic(
  () =>
    import('./WorkspacesProjectCalendarView').then(
      (m) => m.WorkspacesProjectCalendarView
    ),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando cronograma..." /> }
);

const WorkspacesProjectSettingsPanel = dynamic(
  () =>
    import('./WorkspacesProjectSettingsPanel').then(
      (m) => m.WorkspacesProjectSettingsPanel
    ),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando ajustes del proyecto..." /> }
);

const WorkspacesKanbanSettingsModal = dynamic(
  () =>
    import('./WorkspacesKanbanSettingsModal').then(
      (m) => m.WorkspacesKanbanSettingsModal
    ),
  { ssr: false, loading: () => null }
);

const WorkspacesTaskForumDrawer = dynamic(
  () =>
    import('./WorkspacesTaskForumDrawer').then(
      (m) => m.WorkspacesTaskForumDrawer
    ),
  { ssr: false, loading: () => null }
);

export interface WorkspacesProjectsBoardProps {
  selectedProjectId: string | null;
  onSelectProjectId: (projectId: string | null) => void;
  initialView?: ProjectViewTab;
  onViewChange?: (view: ProjectViewTab) => void;
  onOpenTask?: (taskId: string) => void;
  onProjectsSynced?: (projects: ProjectSummaryDto[]) => void;
  openNewTaskNonce?: number;
  openNewProjectNonce?: number;
  refreshNonce?: number;
}

export function WorkspacesProjectsBoard({
  selectedProjectId,
  onSelectProjectId,
  initialView = 'KANBAN',
  onViewChange,
  onOpenTask,
  onProjectsSynced,
  openNewTaskNonce = 0,
  openNewProjectNonce = 0,
  refreshNonce = 0,
}: WorkspacesProjectsBoardProps) {
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const mobileActionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!mobileActionsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        mobileActionsRef.current &&
        !mobileActionsRef.current.contains(e.target as Node)
      ) {
        setMobileActionsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileActionsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileActionsOpen]);

  const c = useProjectBoardController({
    selectedProjectId,
    onSelectProjectId,
    initialView,
    onViewChange,
    onProjectsSynced,
    openNewTaskNonce,
    openNewProjectNonce,
    refreshNonce,
  });

  if (c.mode === 'LOADING') {
    return <WorkspaceLoadingCard text="Cargando proyectos y tableros Kanban..." />;
  }

  if (c.mode === 'UNAUTH') {
    return (
      <WorkspaceEmptyState
        title="Inicia sesión con Sitto ID"
        description="Conecta tu sesión para operar proyectos, tableros Kanban y vistas guardadas en PostgreSQL."
      />
    );
  }

  const handleOpenTaskDrawer = (taskId: string) => {
    c.setDrawerTaskId(taskId);
    onOpenTask?.(taskId);
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {c.mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={c.mensaje}
          onClose={() => c.setMensaje(null)}
        />
      )}

      {/* Cabecera de proyecto compacta en móvil y desktop */}
      <section className="studio-card rounded-[14px] p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          {/* Selector táctil Bottom Sheet en móvil (< sm) + menú ⋯ */}
          <div className="flex sm:hidden items-center gap-2 min-w-0">
            <div className="flex-1 min-w-0">
              <MobileBottomSheetSelect
                ariaLabel="Seleccionar proyecto activo"
                title="Cambiar de proyecto"
                value={selectedProjectId ?? ''}
                onChange={(val) => onSelectProjectId(val || null)}
                leadingIcon={
                  <FolderKanban className="w-4 h-4 text-[#6E8B14]" />
                }
                triggerClassName="w-full min-h-[42px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[14px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-between gap-2 text-left cursor-pointer"
                options={c.projects.map((p) => ({
                  value: p.projectId,
                  label: p.name,
                  badge: p.code,
                  subtitle: `${p.doneCount}/${p.taskCount} completadas · ${p.progressPct}%`,
                }))}
              />
            </div>

            <div ref={mobileActionsRef} className="relative shrink-0">
              <button
                type="button"
                aria-label="Opciones del proyecto"
                aria-expanded={mobileActionsOpen}
                onClick={() => setMobileActionsOpen((v) => !v)}
                className="min-h-[42px] min-w-[42px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] inline-flex items-center justify-center text-[var(--studio-ink)] cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {mobileActionsOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1.5 shadow-xl z-40 space-y-1">
                  {c.activeProject && c.permissions.canManageMembersAndTeams && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileActionsOpen(false);
                        setShowInviteModal(true);
                      }}
                      className="w-full min-h-[42px] rounded-[8px] px-3 text-left text-[13px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 text-[#6E8B14]" />
                      Invitar al proyecto
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileActionsOpen(false);
                      c.setShowCreateProject(true);
                    }}
                    className="w-full min-h-[42px] rounded-[8px] px-3 text-left text-[13px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-[#6E8B14]" />
                    Nuevo proyecto
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Selector desktop (sm+) */}
          <div className="hidden sm:flex items-center gap-2.5 min-w-0">
            <FolderKanban className="w-4 h-4 text-[#6E8B14] shrink-0" />
            <select
              aria-label="Seleccionar proyecto activo"
              value={selectedProjectId ?? ''}
              onChange={(e) => onSelectProjectId(e.target.value || null)}
              className="min-w-0 max-w-full min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] pl-3 pr-8 text-[13px] font-semibold text-[var(--studio-ink)]"
            >
              {c.projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  [{p.code}] {p.name}
                </option>
              ))}
            </select>
          </div>

          {c.activeProject && (
            <span className="text-[12px] font-normal tabular-nums text-[var(--studio-muted)] pl-1 sm:pl-0">
              {c.activeProject.doneCount}/{c.activeProject.taskCount} completadas ·{' '}
              {c.activeProject.progressPct}%
            </span>
          )}
        </div>

        <div className="hidden sm:flex flex-wrap items-center gap-2">
          <SittoHelpBubble
            title="Invitar y gestionar proyectos"
            text="Usa Invitar para copiar un enlace válido por 7 días o enviar acceso directo por @usuario. Con Nuevo proyecto creas otro tablero independiente."
          />
          {c.activeProject && c.permissions.canManageMembersAndTeams && (
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="min-h-[38px] px-3.5 rounded-[10px] border border-[#6E8B14]/45 bg-[#B4D927]/12 hover:bg-[#B4D927]/20 text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Invitar
            </button>
          )}
          <button
            type="button"
            onClick={() => c.setShowCreateProject(true)}
            className="min-h-[38px] px-3.5 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12.5px] font-medium text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#6E8B14]" />
            Nuevo proyecto
          </button>
        </div>
      </section>

      {!c.activeProject ? (
        <WorkspaceEmptyState
          title="Crea tu primer proyecto operativo"
          description="Organiza entregables, columnas Kanban personalizables, subtareas y responsables en Sitto Workspaces."
          action={
            <button
              type="button"
              onClick={() => c.setShowCreateProject(true)}
              className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
            >
              Crear proyecto
            </button>
          }
        />
      ) : (
        <>
          <WorkspacesDisplayToolbar
            activeView={c.activeView}
            onSelectView={c.handleChangeView}
            displayConfig={c.displayConfig}
            onChangeDisplayConfig={c.setDisplayConfig}
            searchText={c.searchText}
            onChangeSearchText={c.setSearchText}
            priorityFilter={c.priorityFilter}
            onChangePriorityFilter={c.setPriorityFilter}
            dueFilter={c.dueFilter}
            onChangeDueFilter={c.setDueFilter}
            assigneeFilter={c.assigneeFilter}
            onChangeAssigneeFilter={c.setAssigneeFilter}
            members={c.members}
            boards={c.boards}
            activeBoardId={c.activeBoard?.boardId ?? null}
            onSelectBoard={c.setActiveBoardId}
            onOpenBoardSettings={() => c.setShowBoardSettings(true)}
            savedViews={c.savedViews}
            onApplySavedView={c.handleApplySavedView}
            onSaveCurrentView={c.handleSaveCurrentView}
            onDeleteSavedView={c.handleDeleteSavedView}
            canMutate={c.permissions.canMutateTasks}
            onNewTask={() => c.setShowCreateTask(true)}
          />

          {c.activeView === 'KANBAN' && (
            <WorkspacesBoardView
              tasks={c.filteredTasks}
              boardColumns={c.activeBoard?.columns ?? []}
              members={c.members}
              displayConfig={c.displayConfig}
              canMutate={c.permissions.canMutateTasks}
              onOpenTask={handleOpenTaskDrawer}
              onMoveTask={c.handleMoveTask}
              onQuickCreateTask={async (p) =>
                c.handleCreateTask({
                  title: p.title,
                  status: p.status,
                  columnId: p.columnId ?? null,
                  priority: p.priority,
                  assigneeIds: p.assigneeId ? [p.assigneeId] : [],
                })
              }
              onQuickPatchTask={c.handleQuickPatchTask}
            />
          )}

          {c.activeView === 'LISTA' && (
            <WorkspacesListView
              tasks={c.filteredTasks}
              boardColumns={c.activeBoard?.columns ?? []}
              members={c.members}
              displayConfig={c.displayConfig}
              canMutate={c.permissions.canMutateTasks}
              onOpenTask={handleOpenTaskDrawer}
              onQuickCreateTask={async (p) =>
                c.handleCreateTask({
                  title: p.title,
                  status: p.status,
                  columnId: p.columnId ?? null,
                  priority: p.priority,
                })
              }
              onQuickPatchTask={c.handleQuickPatchTask}
            />
          )}

          {c.activeView === 'TABLA' && (
            <WorkspacesTableView
              tasks={c.filteredTasks}
              members={c.members}
              displayConfig={c.displayConfig}
              canMutate={c.permissions.canMutateTasks}
              onOpenTask={handleOpenTaskDrawer}
              onQuickPatchTask={c.handleQuickPatchTask}
              onBulkUpdate={c.handleBulkUpdate}
            />
          )}

          {c.activeView === 'CRONOGRAMA' && (
            <WorkspacesProjectCalendarView
              project={c.activeProject}
              tasks={c.filteredTasks}
              onOpenTask={handleOpenTaskDrawer}
            />
          )}

          {c.activeView === 'AJUSTES' && (
            <WorkspacesProjectSettingsPanel
              project={c.activeProject}
              members={c.members}
              projectTeams={c.projectTeams}
              availableTeams={c.availableTeams}
              boards={c.boards}
              activeBoardId={c.activeBoard?.boardId ?? null}
              onSelectBoard={c.setActiveBoardId}
              onRefresh={c.refreshActiveProject}
              onProjectDeleted={c.handleProjectDeleted}
            />
          )}

          {c.nextCursor && c.activeView !== 'AJUSTES' && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => void c.handleLoadMoreTasks()}
                className="min-h-[38px] px-4 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
              >
                Cargar más tareas
              </button>
            </div>
          )}
        </>
      )}

      <CreateProjectModal
        open={c.showCreateProject}
        companies={c.companies}
        activeProjectsCount={c.projects.length}
        maxProjectsPerWorkspace={5}
        busy={c.busy}
        onClose={() => c.setShowCreateProject(false)}
        onSubmit={c.handleCreateProject}
      />

      {c.activeProject && (
        <ProjectQuickInviteModal
          open={showInviteModal}
          projectId={c.activeProject.projectId}
          projectName={c.activeProject.name}
          projectCode={c.activeProject.code}
          onClose={() => setShowInviteModal(false)}
          onInvited={() => void c.refreshActiveProject()}
        />
      )}

      <CreateTaskModal
        open={c.showCreateTask}
        projectId={c.activeProject?.projectId ?? null}
        columns={c.activeBoard?.columns ?? []}
        members={c.members}
        busy={c.busy}
        onClose={() => c.setShowCreateTask(false)}
        onSubmit={c.handleCreateTask}
      />

      {c.activeProject && (
        <WorkspacesKanbanSettingsModal
          open={c.showBoardSettings}
          projectId={c.activeProject.projectId}
          projectName={c.activeProject.name}
          boards={c.boards}
          activeBoardId={c.activeBoard?.boardId ?? null}
          onSelectBoard={c.setActiveBoardId}
          onClose={() => c.setShowBoardSettings(false)}
          onChanged={c.refreshActiveProject}
        />
      )}

      <WorkspacesTaskForumDrawer
        taskId={c.drawerTaskId}
        projectMembers={c.members}
        projectTasks={c.tasks}
        boardColumns={c.activeBoard?.columns ?? []}
        myRole={c.activeProject?.myRole ?? 'VIEWER'}
        currentAccountId={c.currentAccountId}
        onClose={() => c.setDrawerTaskId(null)}
        onTaskChanged={() => void c.refreshActiveProject()}
        onSelectTask={handleOpenTaskDrawer}
      />
    </div>
  );
}
