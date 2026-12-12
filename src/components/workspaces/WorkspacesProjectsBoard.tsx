'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import { FolderKanban, Plus } from 'lucide-react';
import type { ProjectSummaryDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
} from './WorkspacesUiPrimitives';
import type { ProjectViewTab } from './views/types';
import { useProjectBoardController } from './views/useProjectBoardController';
import { WorkspacesDisplayToolbar } from './views/WorkspacesDisplayToolbar';
import {
  CreateProjectModal,
  CreateTaskModal,
} from './views/WorkspacesProjectModals';
import { WorkspacesPlanUpgradeModal } from './WorkspacesPlanUpgradeModal';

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
  refreshNonce = 0,
}: WorkspacesProjectsBoardProps) {
  const c = useProjectBoardController({
    selectedProjectId,
    onSelectProjectId,
    initialView,
    onViewChange,
    onProjectsSynced,
    openNewTaskNonce,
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

      {/* Cabecera de proyecto sin eyebrow */}
      <section className="studio-card rounded-[16px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <FolderKanban className="w-5 h-5 text-[#6E8B14] shrink-0" />
          <select
            aria-label="Seleccionar proyecto activo"
            value={selectedProjectId ?? ''}
            onChange={(e) => onSelectProjectId(e.target.value || null)}
            className="min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[13px] font-bold text-[var(--studio-ink)]"
          >
            {c.projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                [{p.code}] {p.name} ({p.progressPct}%)
              </option>
            ))}
          </select>
          {c.activeProject && (
            <span className="text-[12px] font-mono tabular-nums text-[var(--studio-muted)]">
              {c.activeProject.doneCount}/{c.activeProject.taskCount} completadas (
              {c.activeProject.progressPct}%)
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => c.setShowCreateProject(true)}
          className="min-h-[40px] px-3.5 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#6E8B14]" />
          Nuevo proyecto
        </button>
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
        busy={c.busy}
        onClose={() => c.setShowCreateProject(false)}
        onSubmit={c.handleCreateProject}
      />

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

      <WorkspacesPlanUpgradeModal
        open={Boolean(c.planLimitPrompt)}
        reason={c.planLimitPrompt?.reason ?? ''}
        limitKind="PROJECTS"
        orgId={c.activeProject?.orgId ?? c.companies[0]?.orgId ?? null}
        orgName={
          c.companies.find(
            (co) =>
              co.orgId === (c.activeProject?.orgId ?? c.companies[0]?.orgId)
          )?.legalName ?? null
        }
        onClose={() => c.setPlanLimitPrompt(null)}
      />
    </div>
  );
}
