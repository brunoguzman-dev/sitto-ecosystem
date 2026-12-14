'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type {
  KanbanBoardDto,
  MoveKanbanTaskResultDto,
} from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  ProjectSummaryDto,
  ProjectVisibility,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  computeProjectPermissions,
  matchesDueFilter,
  type DueFilter,
} from '@/modules/workspaces/workspaces-rbac';
import type {
  ProjectTeamLinkDto,
  TeamSummaryDto,
} from '@/modules/workspaces/workspaces-teams-pg.service';
import type {
  SavedViewDto,
  SavedViewVisibility,
} from '@/modules/workspaces/workspaces-views-pg.service';
import { useWorkspaceFeedback } from '../WorkspacesUiPrimitives';
import {
  DEFAULT_DISPLAY_CONFIG,
  type DisplayConfig,
  type ProjectViewTab,
} from './types';

export interface ActorCompanyOption {
  orgId: string;
  legalName: string;
}

export function useProjectBoardController(params: {
  selectedProjectId: string | null;
  onSelectProjectId: (projectId: string | null) => void;
  initialView: ProjectViewTab;
  onViewChange?: (view: ProjectViewTab) => void;
  onProjectsSynced?: (projects: ProjectSummaryDto[]) => void;
  openNewTaskNonce: number;
  openNewProjectNonce?: number;
  refreshNonce?: number;
}) {
  const {
    selectedProjectId,
    onSelectProjectId,
    initialView,
    onViewChange,
    onProjectsSynced,
    openNewTaskNonce,
    openNewProjectNonce = 0,
    refreshNonce = 0,
  } = params;

  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const onSelectProjectIdRef = useRef(onSelectProjectId);
  onSelectProjectIdRef.current = onSelectProjectId;
  const onProjectsSyncedRef = useRef(onProjectsSynced);
  onProjectsSyncedRef.current = onProjectsSynced;

  const { mensaje, setMensaje } = useWorkspaceFeedback();

  const [mode, setMode] = useState<'LOADING' | 'PG' | 'UNAUTH'>('LOADING');
  const [currentAccountId, setCurrentAccountId] = useState<string | null>(null);
  const [companies, setCompanies] = useState<ActorCompanyOption[]>([]);
  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [availableTeams, setAvailableTeams] = useState<TeamSummaryDto[]>([]);

  const [activeProject, setActiveProject] = useState<ProjectSummaryDto | null>(null);
  const [members, setMembers] = useState<ProjectMemberDto[]>([]);
  const [projectTeams, setProjectTeams] = useState<ProjectTeamLinkDto[]>([]);
  const [boards, setBoards] = useState<KanbanBoardDto[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<TaskSummaryDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [savedViews, setSavedViews] = useState<SavedViewDto[]>([]);

  const [activeView, setActiveView] = useState<ProjectViewTab>(initialView);
  const [displayConfig, setDisplayConfig] = useState<DisplayConfig>(
    DEFAULT_DISPLAY_CONFIG
  );
  const [searchText, setSearchText] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'ALL'>('ALL');
  const [dueFilter, setDueFilter] = useState<DueFilter>('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');

  const [busy, setBusy] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [showCreateTask, setShowCreateTask] = useState(false);
  const [showBoardSettings, setShowBoardSettings] = useState(false);
  const [drawerTaskId, setDrawerTaskId] = useState<string | null>(null);

  useEffect(() => {
    setActiveView(initialView);
  }, [initialView]);

  const handleChangeView = useCallback(
    (next: ProjectViewTab) => {
      setActiveView(next);
      onViewChange?.(next);
    },
    [onViewChange]
  );

  useEffect(() => {
    if (openNewTaskNonce > 0 && mode === 'PG' && selectedProjectId) {
      setShowCreateTask(true);
    }
  }, [openNewTaskNonce, mode, selectedProjectId]);

  useEffect(() => {
    if (openNewProjectNonce > 0 && mode === 'PG') {
      setShowCreateProject(true);
    }
  }, [openNewProjectNonce, mode]);

  const loadProjects = useCallback(async () => {
    try {
      const [projRes, teamsRes] = await Promise.all([
        workspacesFetch<{
          projects?: ProjectSummaryDto[];
          actorContext?: { sittoAccountId?: string; companies?: ActorCompanyOption[] };
        }>('/api/v1/workspaces/projects?limit=50'),
        workspacesFetch<{ teams?: TeamSummaryDto[] }>(
          '/api/v1/workspaces/teams?limit=50'
        ).catch(() => ({ data: { teams: [] } })),
      ]);

      const list = projRes.data.projects ?? [];
      setMode('PG');
      setProjects(list);
      setAvailableTeams(teamsRes.data.teams ?? []);
      setCurrentAccountId(projRes.data.actorContext?.sittoAccountId ?? null);
      setCompanies(projRes.data.actorContext?.companies ?? []);
      onProjectsSyncedRef.current?.(list);

      const currentSelectedId = selectedProjectIdRef.current;
      if (list.length > 0) {
        const exists =
          currentSelectedId && list.some((p) => p.projectId === currentSelectedId);
        if (!exists) onSelectProjectIdRef.current(list[0].projectId);
      } else {
        onSelectProjectIdRef.current(null);
      }
    } catch (err) {
      if (err instanceof WorkspacesClientError && err.status === 401) {
        setMode('UNAUTH');
        return;
      }
      setMode('UNAUTH');
    }
  }, []);

  const loadProjectBundle = useCallback(
    async (projectId: string) => {
      try {
        const [detailRes, tasksRes, viewsRes] = await Promise.all([
          workspacesFetch<{
            project: ProjectSummaryDto;
            members: ProjectMemberDto[];
            teams?: ProjectTeamLinkDto[];
            boards?: KanbanBoardDto[];
          }>(`/api/v1/workspaces/projects/${projectId}`),
          workspacesFetch<{
            tasks: TaskSummaryDto[];
            meta?: { nextCursor?: string | null };
          }>(`/api/v1/workspaces/projects/${projectId}/tasks?limit=100`),
          workspacesFetch<{ views?: SavedViewDto[] }>(
            `/api/v1/workspaces/projects/${projectId}/views`
          ).catch(() => ({ data: { views: [] } })),
        ]);

        setActiveProject(detailRes.data.project);
        setMembers(detailRes.data.members ?? []);
        setProjectTeams(detailRes.data.teams ?? []);
        const bList = detailRes.data.boards ?? [];
        setBoards(bList);
        setActiveBoardId((prev) =>
          prev && bList.some((b) => b.boardId === prev)
            ? prev
            : bList.find((b) => b.isDefault)?.boardId ?? bList[0]?.boardId ?? null
        );
        setTasks(tasksRes.data.tasks ?? []);
        setNextCursor(tasksRes.data.meta?.nextCursor ?? null);
        setSavedViews(viewsRes.data.views ?? []);
      } catch (err) {
        setMensaje({
          tipo: 'error',
          texto:
            err instanceof Error ? err.message : 'No se pudo cargar el proyecto.',
        });
      }
    },
    [setMensaje]
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects, refreshNonce]);

  useEffect(() => {
    if (mode === 'PG' && selectedProjectId) {
      void loadProjectBundle(selectedProjectId);
    } else if (mode === 'PG') {
      setActiveProject(null);
      setTasks([]);
    }
  }, [mode, selectedProjectId, loadProjectBundle]);

  const refreshActiveProject = useCallback(async () => {
    await loadProjects();
    if (selectedProjectId) {
      await loadProjectBundle(selectedProjectId);
    }
  }, [loadProjects, loadProjectBundle, selectedProjectId]);

  const activeBoard = useMemo(
    () => boards.find((b) => b.boardId === activeBoardId) ?? boards[0] ?? null,
    [boards, activeBoardId]
  );

  const permissions = useMemo(
    () => computeProjectPermissions(activeProject?.myRole),
    [activeProject?.myRole]
  );

  const filteredTasks = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return tasks.filter((t) => {
      if (q) {
        const hay = `${t.code} ${t.title} ${t.labels.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) {
        return false;
      }
      if (!matchesDueFilter(t.dueAt, dueFilter)) {
        return false;
      }
      if (assigneeFilter === 'UNASSIGNED' && t.assignees.length > 0) {
        return false;
      }
      if (
        assigneeFilter !== 'ALL' &&
        assigneeFilter !== 'UNASSIGNED' &&
        !t.assignees.some((a) => a.sittoAccountId === assigneeFilter)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, searchText, priorityFilter, dueFilter, assigneeFilter]);

  const handleCreateProject = async (payload: {
    name: string;
    code?: string;
    description?: string;
    orgId: string | null;
    color: string;
    visibility: ProjectVisibility;
    startDate: string | null;
    targetDate: string | null;
  }) => {
    setBusy(true);
    setMensaje(null);
    try {
      const res = await workspacesFetch<{ project: ProjectSummaryDto }>(
        '/api/v1/workspaces/projects',
        { method: 'POST', body: JSON.stringify(payload) }
      );
      setShowCreateProject(false);
      onSelectProjectId(res.data.project.projectId);
      setMensaje({
        tipo: 'ok',
        texto: `Proyecto [${res.data.project.code}] creado correctamente.`,
      });
      emitSittoToast({
        nivel: 'success',
        titulo: 'Proyecto creado',
        mensaje: payload.name,
      });
      await loadProjects();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo crear el proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTask = async (payload: {
    title: string;
    description?: string;
    status: TaskStatus;
    columnId?: string | null;
    priority?: TaskPriority;
    dueAt?: string | null;
    assigneeIds?: string[];
    workItemTypeId?: string | null;
    estimatePoints?: number | null;
  }) => {
    if (!activeProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${activeProject.projectId}/tasks`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            boardId: activeBoard?.boardId ?? null,
          }),
        }
      );
      setShowCreateTask(false);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Tarea creada',
        mensaje: payload.title,
      });
      await refreshActiveProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo crear la tarea.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleMoveTask = async (moveParams: {
    task: TaskSummaryDto;
    targetColumnId?: string;
    targetStatus: TaskStatus;
    prevTaskId?: string | null;
    nextTaskId?: string | null;
  }) => {
    if (!activeProject) return;
    const prevSnapshot = tasks;
    setTasks((curr) =>
      curr.map((item) =>
        item.taskId === moveParams.task.taskId
          ? {
              ...item,
              status: moveParams.targetStatus,
              columnId: moveParams.targetColumnId ?? item.columnId,
            }
          : item
      )
    );
    try {
      const res = await workspacesFetch<MoveKanbanTaskResultDto>(
        `/api/v1/workspaces/tasks/${moveParams.task.taskId}/move`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetColumnId: moveParams.targetColumnId,
            targetStatus: moveParams.targetStatus,
            prevTaskId: moveParams.prevTaskId ?? null,
            nextTaskId: moveParams.nextTaskId ?? null,
            expectedVersion: moveParams.task.version,
          }),
        }
      );
      if (res.data.wipWarning) {
        const w = res.data.wipWarning;
        setMensaje({
          tipo: 'error',
          texto: `Alerta WIP: "${w.columnName}" superó el límite (${w.count}/${w.wipLimit}).`,
        });
      } else {
        emitSittoToast({
          nivel: 'success',
          titulo: 'Tarea movida',
          mensaje: moveParams.task.title,
        });
      }
      await loadProjectBundle(activeProject.projectId);
    } catch (err) {
      setTasks(prevSnapshot);
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'Movimiento revertido por conflicto o límite WIP.',
      });
    }
  };

  const handleQuickPatchTask = async (
    task: TaskSummaryDto,
    patch: Record<string, unknown>
  ) => {
    if (!activeProject) return;
    try {
      await workspacesFetch(`/api/v1/workspaces/tasks/${task.taskId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      emitSittoToast({
        nivel: 'success',
        titulo: 'Tarea actualizada',
        mensaje: task.title,
      });
      await loadProjectBundle(activeProject.projectId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo actualizar la tarea.',
      });
    }
  };

  const handleBulkUpdate = async (payload: {
    taskIds: string[];
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeIds?: string[];
    archived?: boolean;
  }) => {
    if (!activeProject) return;
    try {
      const res = await workspacesFetch<{ updatedCount: number }>(
        `/api/v1/workspaces/projects/${activeProject.projectId}/tasks/bulk`,
        { method: 'PATCH', body: JSON.stringify(payload) }
      );
      setMensaje({
        tipo: 'ok',
        texto: `${res.data.updatedCount} tarea(s) actualizadas en lote.`,
      });
      emitSittoToast({
        nivel: 'success',
        titulo: 'Tareas actualizadas',
        mensaje: `${res.data.updatedCount} tarea(s) modificada(s).`,
      });
      await refreshActiveProject();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo aplicar la actualización masiva.',
      });
    }
  };

  const handleSaveCurrentView = async (viewParams: {
    name: string;
    visibility: SavedViewVisibility;
  }) => {
    if (!activeProject) return;
    const layout = activeView === 'AJUSTES' ? 'KANBAN' : activeView;
    await workspacesFetch(
      `/api/v1/workspaces/projects/${activeProject.projectId}/views`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: viewParams.name,
          layout,
          groupBy: displayConfig.groupBy,
          subGroupBy: displayConfig.subGroupBy,
          filters: { searchText, priorityFilter, dueFilter, assigneeFilter },
          displayProps: displayConfig.props,
          visibility: viewParams.visibility,
        }),
      }
    );
    setMensaje({ tipo: 'ok', texto: `Vista "${viewParams.name}" guardada.` });
    emitSittoToast({
      nivel: 'success',
      titulo: 'Vista guardada',
      mensaje: viewParams.name,
    });
    await loadProjectBundle(activeProject.projectId);
  };

  const handleApplySavedView = (view: SavedViewDto) => {
    handleChangeView(view.layout);
    setDisplayConfig((prev) => ({
      groupBy: view.groupBy,
      subGroupBy: view.subGroupBy,
      props: {
        ...prev.props,
        ...(view.displayProps as Partial<DisplayConfig['props']>),
      },
    }));
    const f = view.filters as {
      searchText?: string;
      priorityFilter?: TaskPriority | 'ALL';
      dueFilter?: DueFilter;
      assigneeFilter?: string;
    };
    setSearchText(f?.searchText ?? '');
    setPriorityFilter(f?.priorityFilter ?? 'ALL');
    setDueFilter(f?.dueFilter ?? 'ALL');
    setAssigneeFilter(f?.assigneeFilter ?? 'ALL');
  };

  const handleDeleteSavedView = async (viewId: string) => {
    if (!activeProject) return;
    await workspacesFetch(
      `/api/v1/workspaces/projects/${activeProject.projectId}/views/${viewId}`,
      { method: 'DELETE' }
    );
    emitSittoToast({
      nivel: 'info',
      titulo: 'Vista eliminada',
    });
    await loadProjectBundle(activeProject.projectId);
  };

  const handleLoadMoreTasks = async () => {
    if (!activeProject || !nextCursor) return;
    const res = await workspacesFetch<{
      tasks: TaskSummaryDto[];
      meta?: { nextCursor?: string | null };
    }>(
      `/api/v1/workspaces/projects/${activeProject.projectId}/tasks?limit=100&cursor=${encodeURIComponent(
        nextCursor
      )}`
    );
    setTasks((prev) => [...prev, ...(res.data.tasks ?? [])]);
    setNextCursor(res.data.meta?.nextCursor ?? null);
  };

  return {
    mensaje,
    setMensaje,
    mode,
    currentAccountId,
    companies,
    projects,
    availableTeams,
    activeProject,
    members,
    projectTeams,
    boards,
    activeBoard,
    activeBoardId,
    setActiveBoardId,
    tasks,
    filteredTasks,
    nextCursor,
    savedViews,
    activeView,
    handleChangeView,
    displayConfig,
    setDisplayConfig,
    searchText,
    setSearchText,
    priorityFilter,
    setPriorityFilter,
    dueFilter,
    setDueFilter,
    assigneeFilter,
    setAssigneeFilter,
    busy,
    showCreateProject,
    setShowCreateProject,
    showCreateTask,
    setShowCreateTask,
    showBoardSettings,
    setShowBoardSettings,
    drawerTaskId,
    setDrawerTaskId,
    permissions,
    refreshActiveProject,
    handleCreateProject,
    handleCreateTask,
    handleMoveTask,
    handleQuickPatchTask,
    handleBulkUpdate,
    handleSaveCurrentView,
    handleApplySavedView,
    handleDeleteSavedView,
    handleLoadMoreTasks,
  };
}
