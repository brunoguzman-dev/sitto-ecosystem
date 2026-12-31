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
  MoveKanbanTasksBatchResultDto,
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
  computeMidpointSortOrder,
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

interface PendingKanbanMove {
  projectId: string;
  taskId: string;
  title: string;
  targetColumnId?: string;
  targetStatus: TaskStatus;
  prevTaskId: string | null;
  nextTaskId: string | null;
  expectedVersion: number;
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

  const pendingMovesRef = useRef<Map<string, PendingKanbanMove>>(new Map());
  const moveDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSyncAtRef = useRef<string | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const flushInFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      if (moveDebounceTimerRef.current) {
        clearTimeout(moveDebounceTimerRef.current);
      }
    };
  }, []);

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
          }>(`/api/v1/workspaces/projects/${projectId}/tasks?limit=40`),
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
        lastSyncAtRef.current = new Date().toISOString();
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

  const tasksCountRef = useRef(0);
  const lastActivityAtRef = useRef(Date.now());
  tasksCountRef.current = tasks.length;

  const syncProjectSilently = useCallback(async (projectId: string) => {
    if (
      !projectId ||
      syncInFlightRef.current ||
      flushInFlightRef.current ||
      pendingMovesRef.current.size > 0 ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden') ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return;
    }
    syncInFlightRef.current = true;
    try {
      const requestedLimit = Math.min(200, Math.max(60, tasksCountRef.current));
      const queryParams = new URLSearchParams();
      queryParams.set('limit', String(requestedLimit));
      if (lastSyncAtRef.current) {
        queryParams.set('since', lastSyncAtRef.current);
      }
      const res = await workspacesFetch<{
        changed?: boolean;
        serverTime?: string;
        tasks?: TaskSummaryDto[];
        nextCursor?: string | null;
        boards?: KanbanBoardDto[];
        members?: ProjectMemberDto[];
      }>(`/api/v1/workspaces/projects/${projectId}/sync?${queryParams.toString()}`);

      if (res.data.serverTime) {
        lastSyncAtRef.current = res.data.serverTime;
      }
      if (!res.data.changed) return;
      // Si el usuario empezó a arrastrar mientras viajaba el request, no pisar su estado optimista.
      if (pendingMovesRef.current.size > 0 || flushInFlightRef.current) return;

      lastActivityAtRef.current = Date.now();
      if (Array.isArray(res.data.tasks)) {
        setTasks(res.data.tasks);
      }
      if (res.data.nextCursor !== undefined) {
        setNextCursor(res.data.nextCursor);
      }
      if (Array.isArray(res.data.boards) && res.data.boards.length > 0) {
        setBoards(res.data.boards);
      }
      if (Array.isArray(res.data.members)) {
        setMembers(res.data.members);
      }
    } catch {
      // Sincronización silenciosa en segundo plano: no mostrar pantallas ni toasts de error transitorio.
    } finally {
      syncInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (mode !== 'PG' || !selectedProjectId || activeView === 'AJUSTES') return;
    if (typeof window === 'undefined') return;

    let timerId: number | null = null;
    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      const idleMs = Date.now() - lastActivityAtRef.current;
      const delayMs = idleMs > 45_000 ? 15_000 : 4_000;
      timerId = window.setTimeout(() => {
        if (!cancelled && document.visibilityState === 'visible' && navigator.onLine) {
          void syncProjectSilently(selectedProjectId).finally(scheduleNext);
        } else {
          scheduleNext();
        }
      }, delayMs);
    };

    const markActiveAndSync = () => {
      lastActivityAtRef.current = Date.now();
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncProjectSilently(selectedProjectId);
      }
      scheduleNext();
    };

    const onPointerOrKey = () => {
      lastActivityAtRef.current = Date.now();
    };

    scheduleNext();
    window.addEventListener('focus', markActiveAndSync);
    window.addEventListener('online', markActiveAndSync);
    window.addEventListener('pointerdown', onPointerOrKey, { passive: true });
    window.addEventListener('keydown', onPointerOrKey, { passive: true });
    document.addEventListener('visibilitychange', markActiveAndSync);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('focus', markActiveAndSync);
      window.removeEventListener('online', markActiveAndSync);
      window.removeEventListener('pointerdown', onPointerOrKey);
      window.removeEventListener('keydown', onPointerOrKey);
      document.removeEventListener('visibilitychange', markActiveAndSync);
    };
  }, [mode, selectedProjectId, activeView, syncProjectSilently]);

  const handleProjectDeleted = useCallback(
    async (deletedProjectId: string) => {
      setActiveProject(null);
      setTasks([]);
      setBoards([]);
      setMembers([]);
      setProjectTeams([]);
      setSavedViews([]);
      setActiveView('KANBAN');
      onViewChange?.('KANBAN');
      let nextProjectId: string | null = null;
      setProjects((prev) => {
        const next = prev.filter((p) => p.projectId !== deletedProjectId);
        nextProjectId = next[0]?.projectId ?? null;
        onProjectsSyncedRef.current?.(next);
        return next;
      });
      onSelectProjectIdRef.current(nextProjectId);
      await loadProjects();
    },
    [loadProjects, onViewChange]
  );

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

  const flushPendingMoves = useCallback(async () => {
    if (flushInFlightRef.current || pendingMovesRef.current.size === 0) return;
    flushInFlightRef.current = true;

    const batch = Array.from(pendingMovesRef.current.values());
    pendingMovesRef.current.clear();
    const projectId = batch[0]?.projectId ?? selectedProjectIdRef.current;

    try {
      if (batch.length === 1) {
        const m = batch[0];
        const res = await workspacesFetch<MoveKanbanTaskResultDto>(
          `/api/v1/workspaces/tasks/${m.taskId}/move`,
          {
            method: 'POST',
            body: JSON.stringify({
              targetColumnId: m.targetColumnId,
              targetStatus: m.targetStatus,
              prevTaskId: m.prevTaskId,
              nextTaskId: m.nextTaskId,
              expectedVersion: m.expectedVersion,
              light: true,
            }),
          }
        );

        const moved = res.data.movedTask;
        if (moved) {
          setTasks((curr) =>
            curr.map((item) => {
              if (item.taskId !== moved.taskId) return item;
              const hasNewerPending = pendingMovesRef.current.has(moved.taskId);
              if (hasNewerPending) {
                return { ...item, version: moved.version };
              }
              return {
                ...item,
                boardId: moved.boardId,
                columnId: moved.columnId,
                status: moved.status,
                position: moved.position,
                sortOrder: moved.sortOrder,
                version: moved.version,
              };
            })
          );
          const pendingForTask = pendingMovesRef.current.get(moved.taskId);
          if (pendingForTask) {
            pendingForTask.expectedVersion = moved.version;
          }
        }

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
            mensaje: m.title,
          });
        }
      } else if (projectId) {
        const res = await workspacesFetch<MoveKanbanTasksBatchResultDto>(
          `/api/v1/workspaces/projects/${projectId}/tasks/move-batch`,
          {
            method: 'POST',
            body: JSON.stringify({
              moves: batch.map((m) => ({
                taskId: m.taskId,
                targetColumnId: m.targetColumnId,
                targetStatus: m.targetStatus,
                prevTaskId: m.prevTaskId,
                nextTaskId: m.nextTaskId,
                expectedVersion: m.expectedVersion,
              })),
            }),
          }
        );

        const resultById = new Map(
          (res.data.results ?? []).map((r) => [r.taskId, r])
        );
        setTasks((curr) =>
          curr.map((item) => {
            const moved = resultById.get(item.taskId);
            if (!moved) return item;
            if (pendingMovesRef.current.has(moved.taskId)) {
              return { ...item, version: moved.version };
            }
            return {
              ...item,
              boardId: moved.boardId,
              columnId: moved.columnId,
              status: moved.status,
              position: moved.position,
              sortOrder: moved.sortOrder,
              version: moved.version,
            };
          })
        );
        for (const r of res.data.results ?? []) {
          const pendingForTask = pendingMovesRef.current.get(r.taskId);
          if (pendingForTask) {
            pendingForTask.expectedVersion = r.version;
          }
        }

        const firstWip = (res.data.results ?? []).find((r) => r.wipWarning)?.wipWarning;
        if (firstWip) {
          setMensaje({
            tipo: 'error',
            texto: `Alerta WIP: "${firstWip.columnName}" superó el límite (${firstWip.count}/${firstWip.wipLimit}).`,
          });
        } else {
          emitSittoToast({
            nivel: 'success',
            titulo: 'Movimientos guardados',
            mensaje: `${batch.length} tarjetas reordenadas`,
          });
        }
      }
    } catch (err) {
      pendingMovesRef.current.clear();
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'Movimiento revertido por conflicto o límite WIP.',
      });
      if (projectId) {
        await loadProjectBundle(projectId);
      }
    } finally {
      flushInFlightRef.current = false;
      if (pendingMovesRef.current.size > 0) {
        void flushPendingMoves();
      }
    }
  }, [loadProjectBundle, setMensaje]);

  const handleMoveTask = async (moveParams: {
    task: TaskSummaryDto;
    targetColumnId?: string;
    targetStatus: TaskStatus;
    prevTaskId?: string | null;
    nextTaskId?: string | null;
  }) => {
    if (!activeProject) return;
    const projectId = activeProject.projectId;
    const targetColId = moveParams.targetColumnId ?? moveParams.task.columnId ?? undefined;

    setTasks((curr) => {
      const destTasks = curr
        .filter(
          (t) =>
            t.taskId !== moveParams.task.taskId &&
            (targetColId ? t.columnId === targetColId : t.status === moveParams.targetStatus)
        )
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

      const prevIdx = moveParams.prevTaskId
        ? destTasks.findIndex((r) => r.taskId === moveParams.prevTaskId)
        : -1;
      const nextIdx = moveParams.nextTaskId
        ? destTasks.findIndex((r) => r.taskId === moveParams.nextTaskId)
        : -1;

      let prevSort: number | null = null;
      let nextSort: number | null = null;
      let targetPos = destTasks.length;

      if (prevIdx >= 0 && nextIdx >= 0) {
        prevSort = Number(destTasks[prevIdx].sortOrder ?? 0);
        nextSort = Number(destTasks[nextIdx].sortOrder ?? 0);
        targetPos = nextIdx;
      } else if (prevIdx >= 0) {
        prevSort = Number(destTasks[prevIdx].sortOrder ?? 0);
        nextSort =
          prevIdx + 1 < destTasks.length
            ? Number(destTasks[prevIdx + 1].sortOrder ?? 0)
            : null;
        targetPos = prevIdx + 1;
      } else if (nextIdx >= 0) {
        prevSort =
          nextIdx - 1 >= 0 ? Number(destTasks[nextIdx - 1].sortOrder ?? 0) : null;
        nextSort = Number(destTasks[nextIdx].sortOrder ?? 0);
        targetPos = nextIdx;
      } else {
        prevSort =
          destTasks.length > 0
            ? Number(destTasks[destTasks.length - 1].sortOrder ?? 0)
            : null;
        targetPos = destTasks.length;
      }

      const { sortOrder } = computeMidpointSortOrder(prevSort, nextSort);

      return curr.map((item) =>
        item.taskId === moveParams.task.taskId
          ? {
              ...item,
              status: moveParams.targetStatus,
              columnId: targetColId ?? item.columnId,
              sortOrder,
              position: targetPos,
            }
          : item
      );
    });

    const existingQueued = pendingMovesRef.current.get(moveParams.task.taskId);
    pendingMovesRef.current.set(moveParams.task.taskId, {
      projectId,
      taskId: moveParams.task.taskId,
      title: moveParams.task.title,
      targetColumnId: moveParams.targetColumnId,
      targetStatus: moveParams.targetStatus,
      prevTaskId: moveParams.prevTaskId ?? null,
      nextTaskId: moveParams.nextTaskId ?? null,
      expectedVersion: existingQueued ? existingQueued.expectedVersion : moveParams.task.version,
    });

    if (moveDebounceTimerRef.current) {
      clearTimeout(moveDebounceTimerRef.current);
    }
    moveDebounceTimerRef.current = setTimeout(() => {
      moveDebounceTimerRef.current = null;
      void flushPendingMoves();
    }, 120);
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
      `/api/v1/workspaces/projects/${activeProject.projectId}/tasks?limit=40&cursor=${encodeURIComponent(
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
    handleProjectDeleted,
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
