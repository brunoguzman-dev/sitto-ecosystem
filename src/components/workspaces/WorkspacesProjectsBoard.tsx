'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckSquare,
  FolderKanban,
  LayoutGrid,
  List,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Settings2,
  User,
  X,
} from 'lucide-react';
import { formatearGuaranies } from '@/lib/formatters';
import type {
  ProjectMemberDto,
  ProjectStatus,
  ProjectSummaryDto,
  TaskPriority,
  TaskStatus,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { WorkspacesTaskForumDrawer } from './WorkspacesTaskForumDrawer';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

export interface WorkspacesProjectsBoardProps {
  selectedProjectId: string | null;
  onSelectProjectId: (projectId: string | null) => void;
  onOpenTask?: (taskId: string) => void;
  onProjectsSynced?: (projects: ProjectSummaryDto[]) => void;
  openNewTaskNonce?: number;
}

interface ActorCompanyOption {
  orgId: string;
  legalName: string;
}

const KANBAN_COLUMNS: {
  id: TaskStatus;
  label: string;
  dotCls: string;
}[] = [
  { id: 'BACKLOG', label: 'Backlog', dotCls: 'bg-slate-400' },
  { id: 'TODO', label: 'Por hacer', dotCls: 'bg-sky-500' },
  { id: 'IN_PROGRESS', label: 'En curso', dotCls: 'bg-[#6E8B14]' },
  { id: 'IN_REVIEW', label: 'En revisión', dotCls: 'bg-amber-500' },
  { id: 'BLOCKED', label: 'Bloqueada', dotCls: 'bg-rose-500' },
  { id: 'DONE', label: 'Hecha', dotCls: 'bg-[#F7FAEB]0' },
];

const PRIORITY_BADGE: Record<TaskPriority, { label: string; cls: string }> = {
  URGENT: {
    label: 'Urgente',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
  HIGH: {
    label: 'Alta',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
  MEDIUM: {
    label: 'Media',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  LOW: {
    label: 'Baja',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]',
  },
};

const PROJECT_COLORS = ['#6E8B14', '#243016', '#0EA5E9', '#D97706', '#7C3AED'];

export function WorkspacesProjectsBoard({
  selectedProjectId,
  onSelectProjectId,
  onOpenTask,
  onProjectsSynced,
  openNewTaskNonce = 0,
}: WorkspacesProjectsBoardProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const { tareas: localTareas } = useSittoOpsStore();

  const [mode, setMode] = useState<'LOADING' | 'PG' | 'LOCAL'>('LOADING');
  const [currentAccountId, setCurrentAccountId] = useState<string | null>(null);
  const [companies, setCompanies] = useState<ActorCompanyOption[]>([]);
  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [members, setMembers] = useState<ProjectMemberDto[]>([]);
  const [tasks, setTasks] = useState<TaskSummaryDto[]>([]);

  const [viewMode, setViewMode] = useState<'KANBAN' | 'LISTA'>('KANBAN');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPriority, setFilterPriority] = useState<'ALL' | TaskPriority>('ALL');
  const [filterAssignee, setFilterAssignee] = useState<string>('ALL');
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [showProjectSettings, setShowProjectSettings] = useState(false);
  const [showNewTask, setShowNewTask] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Formularios
  const [newProjName, setNewProjName] = useState('');
  const [newProjCode, setNewProjCode] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjOrgId, setNewProjOrgId] = useState('');
  const [newProjBudget, setNewProjBudget] = useState('0');
  const [newProjColor, setNewProjColor] = useState('#6E8B14');

  const [editProjName, setEditProjName] = useState('');
  const [editProjStatus, setEditProjStatus] = useState<ProjectStatus>('ACTIVE');
  const [editProjBudget, setEditProjBudget] = useState('0');

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskArea, setNewTaskArea] = useState('Operaciones');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('MEDIUM');
  const [newTaskStatus, setNewTaskStatus] = useState<TaskStatus>('TODO');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskAssignees, setNewTaskAssignees] = useState<string[]>([]);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/workspaces/projects', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.status === 401) {
        setMode('LOCAL');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data?.projects)) {
        setMode('LOCAL');
        return;
      }
      const list = data.projects as ProjectSummaryDto[];
      setMode('PG');
      setProjects(list);
      setCurrentAccountId(data?.actorContext?.sittoAccountId ?? null);
      setCompanies(
        Array.isArray(data?.actorContext?.companies)
          ? data.actorContext.companies
          : []
      );
      onProjectsSynced?.(list);

      if (list.length > 0) {
        const stillExists =
          selectedProjectId &&
          list.some((p) => p.projectId === selectedProjectId);
        if (!stillExists) {
          onSelectProjectId(list[0].projectId);
        }
      } else {
        onSelectProjectId(null);
      }
    } catch {
      setMode('LOCAL');
    }
  }, [onProjectsSynced, onSelectProjectId, selectedProjectId]);

  const loadActiveProjectData = useCallback(
    async (projId: string) => {
      try {
        const [detailRes, tasksRes] = await Promise.all([
          fetch(`/api/v1/workspaces/projects/${projId}`, {
            credentials: 'include',
            cache: 'no-store',
          }),
          fetch(`/api/v1/workspaces/projects/${projId}/tasks`, {
            credentials: 'include',
            cache: 'no-store',
          }),
        ]);
        const detailData = await detailRes.json().catch(() => ({}));
        const tasksData = await tasksRes.json().catch(() => ({}));
        if (detailRes.ok && Array.isArray(detailData?.members)) {
          setMembers(detailData.members);
          if (detailData.project) {
            setEditProjName(detailData.project.name);
            setEditProjStatus(detailData.project.status);
            setEditProjBudget(String(detailData.project.budgetPyg ?? 0));
          }
        }
        if (tasksRes.ok && Array.isArray(tasksData?.tasks)) {
          setTasks(tasksData.tasks);
        }
      } catch {
        setMensaje({
          tipo: 'error',
          texto: 'No se pudieron sincronizar las tareas del proyecto.',
        });
      }
    },
    [setMensaje]
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (mode === 'PG' && selectedProjectId) {
      void loadActiveProjectData(selectedProjectId);
    } else if (mode === 'PG' && !selectedProjectId) {
      setMembers([]);
      setTasks([]);
    }
  }, [mode, selectedProjectId, loadActiveProjectData]);

  useEffect(() => {
    if (openNewTaskNonce > 0) {
      setShowNewTask(true);
    }
  }, [openNewTaskNonce]);

  const activeProject = useMemo(
    () => projects.find((p) => p.projectId === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (filterPriority !== 'ALL' && t.priority !== filterPriority) return false;
      if (filterAssignee === 'ME' && currentAccountId) {
        if (!t.assignees.some((a) => a.sittoAccountId === currentAccountId)) {
          return false;
        }
      } else if (filterAssignee !== 'ALL' && filterAssignee !== 'ME') {
        if (!t.assignees.some((a) => a.sittoAccountId === filterAssignee)) {
          return false;
        }
      }
      if (q) {
        const match =
          t.title.toLowerCase().includes(q) ||
          t.code.toLowerCase().includes(q) ||
          t.areaTag.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [tasks, searchQuery, filterPriority, filterAssignee, currentAccountId]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/workspaces/projects', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newProjName.trim(),
          code: newProjCode.trim() || undefined,
          description: newProjDesc.trim(),
          orgId: newProjOrgId || null,
          budgetPyg: Number(newProjBudget || 0),
          color: newProjColor,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.project) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo crear el proyecto.',
        });
        return;
      }
      setShowNewProject(false);
      setNewProjName('');
      setNewProjCode('');
      setNewProjDesc('');
      setNewProjOrgId('');
      setNewProjBudget('0');
      onSelectProjectId(data.project.projectId);
      setMensaje({
        tipo: 'ok',
        texto: `Proyecto ${data.project.code} creado correctamente.`,
      });
      await loadProjects();
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateProjectSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/v1/workspaces/projects/${activeProject.projectId}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: editProjName.trim(),
            status: editProjStatus,
            budgetPyg: Number(editProjBudget || 0),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo actualizar el proyecto.',
        });
        return;
      }
      setShowProjectSettings(false);
      setMensaje({ tipo: 'ok', texto: 'Proyecto actualizado.' });
      await loadProjects();
      await loadActiveProjectData(activeProject.projectId);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !newTaskTitle.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/v1/workspaces/projects/${activeProject.projectId}/tasks`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: newTaskTitle.trim(),
            areaTag: newTaskArea.trim() || 'General',
            priority: newTaskPriority,
            status: newTaskStatus,
            dueAt: newTaskDue ? `${newTaskDue}T18:00:00Z` : null,
            description: newTaskDesc.trim(),
            assigneeIds: newTaskAssignees,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.task) {
        setMensaje({
          tipo: 'error',
          texto: data?.error || 'No se pudo crear la tarea.',
        });
        return;
      }
      setShowNewTask(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskDue('');
      setNewTaskAssignees([]);
      setMensaje({
        tipo: 'ok',
        texto: `Tarea ${data.task.code} agregada al tablero.`,
      });
      await Promise.all([
        loadProjects(),
        loadActiveProjectData(activeProject.projectId),
      ]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMoveTask = async (taskId: string, nextStatus: TaskStatus) => {
    if (!activeProject) return;
    setTasks((prev) =>
      prev.map((t) => (t.taskId === taskId ? { ...t, status: nextStatus } : t))
    );
    const res = await fetch(`/api/v1/workspaces/tasks/${taskId}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMensaje({
        tipo: 'error',
        texto: data?.error || 'No se pudo mover la tarea.',
      });
    }
    await Promise.all([
      loadProjects(),
      loadActiveProjectData(activeProject.projectId),
    ]);
  };

  if (mode === 'LOADING') {
    return (
      <WorkspaceLoadingCard text="Cargando tableros multi-proyecto desde PostgreSQL..." />
    );
  }

  // Fallback limpio para vista previa sin sesión Postgres (tests SSR o exploración local)
  if (mode === 'LOCAL') {
    const columnsLocal = [
      { id: 'PENDIENTE' as const, label: 'Por hacer' },
      { id: 'EN_PROGRESO' as const, label: 'En curso' },
      { id: 'BLOQUEADA' as const, label: 'Bloqueada' },
      { id: 'COMPLETADA' as const, label: 'Hecha' },
    ];
    return (
      <div className="space-y-4 max-w-6xl mx-auto">
        <div className="studio-card rounded-2xl border border-[#6E8B14]/30 bg-[#B4D927]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[var(--studio-ink)]">
            <span className="font-bold">Tablero en vista previa local:</span>{' '}
            Inicia sesión con tu cuenta <strong>Sitto ID</strong> para persistir proyectos personales o de empresa, adjuntos y foros en PostgreSQL.
          </div>
          <span className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
            {localTareas.length} tareas en sesión
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {columnsLocal.map((col) => {
            const colTasks = localTareas.filter((t) => t.estado === col.id);
            return (
              <div
                key={col.id}
                className="studio-card rounded-2xl border border-[var(--studio-border)] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--studio-ink)]">
                    {col.label}
                  </span>
                  <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                    {colTasks.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      className="studio-elevated rounded-xl border border-[var(--studio-border)] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-[10px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                        <span>{t.codigoReferencia}</span>
                        <span>{t.prioridad}</span>
                      </div>
                      <p className="text-xs font-semibold text-[var(--studio-ink)]">
                        {t.titulo}
                      </p>
                      <div className="text-[11px] text-[var(--studio-muted)]">
                        {t.proyectoCliente || t.zona}
                      </div>
                    </div>
                  ))}
                  {colTasks.length === 0 && (
                    <p className="text-[11px] text-[var(--studio-muted)] py-3 text-center">
                      Sin tareas
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const canMutateTasks = activeProject && activeProject.myRole !== 'VIEWER';
  const isLead = activeProject?.myRole === 'LEAD';

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Selector de Proyectos + Acciones */}
      <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderKanban className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-sm font-bold text-[var(--studio-ink)]">
              Espacios de Proyecto
            </h2>
            <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
              {projects.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
              Nuevo proyecto
            </button>
            {isLead && activeProject && (
              <button
                type="button"
                onClick={() => setShowProjectSettings((v) => !v)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5 text-[var(--studio-muted)]" />
                Ajustar
              </button>
            )}
            {canMutateTasks && (
              <button
                type="button"
                onClick={() => setShowNewTask(true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Nueva tarea
              </button>
            )}
          </div>
        </div>

        {/* Lista horizontal de proyectos */}
        {projects.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {projects.map((proj) => {
              const selected = proj.projectId === activeProject?.projectId;
              return (
                <button
                  key={proj.projectId}
                  type="button"
                  onClick={() => onSelectProjectId(proj.projectId)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                    selected
                      ? 'border-[#6E8B14] bg-[#B4D927]/15'
                      : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/50'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: proj.color }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                        {proj.code}
                      </span>
                      <span className="text-xs font-semibold text-[var(--studio-ink)] truncate max-w-[160px]">
                        {proj.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-[var(--studio-muted)] mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        {proj.orgName ? (
                          <Building2 className="h-2.5 w-2.5" />
                        ) : (
                          <User className="h-2.5 w-2.5" />
                        )}
                        {proj.orgName ?? 'Personal'}
                      </span>
                      <span className="tabular-nums">· {proj.progressPct}%</span>
                      <span className="tabular-nums">· {proj.memberCount} eq.</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Formulario inline: Nuevo Proyecto */}
        {showNewProject && (
          <form
            onSubmit={handleCreateProject}
            className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3"
          >
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Nombre del proyecto
              </label>
              <input
                type="text"
                required
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="Ej. Expansión Ciudad del Este"
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Código (opcional)
              </label>
              <input
                type="text"
                maxLength={16}
                value={newProjCode}
                onChange={(e) => setNewProjCode(e.target.value.toUpperCase())}
                placeholder="Ej. CDE-26"
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 font-mono text-xs text-[var(--studio-ink)] uppercase"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Ámbito de privacidad
              </label>
              <select
                value={newProjOrgId}
                onChange={(e) => setNewProjOrgId(e.target.value)}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              >
                <option value="">Proyecto Personal (solo invitados)</option>
                {companies.map((c) => (
                  <option key={c.orgId} value={c.orgId}>
                    Empresa · {c.legalName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-6">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Descripción
              </label>
              <input
                type="text"
                value={newProjDesc}
                onChange={(e) => setNewProjDesc(e.target.value)}
                placeholder="Objetivo operativo o entregable principal..."
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Presupuesto ref. (Gs.)
              </label>
              <input
                type="number"
                min={0}
                value={newProjBudget}
                onChange={(e) => setNewProjBudget(e.target.value)}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)] tabular-nums"
              />
            </div>
            <div className="sm:col-span-3 flex items-end justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {PROJECT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => setNewProjColor(hex)}
                    className={`h-5 w-5 rounded-full border-2 ${
                      newProjColor === hex
                        ? 'border-white ring-2 ring-[#6E8B14]'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
              >
                Crear
              </button>
            </div>
          </form>
        )}

        {/* Ajuste rápido del proyecto activo (LEAD) */}
        {showProjectSettings && activeProject && isLead && (
          <form
            onSubmit={handleUpdateProjectSettings}
            className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3"
          >
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Nombre del proyecto
              </label>
              <input
                type="text"
                value={editProjName}
                onChange={(e) => setEditProjName(e.target.value)}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Estado del proyecto
              </label>
              <select
                value={editProjStatus}
                onChange={(e) =>
                  setEditProjStatus(e.target.value as ProjectStatus)
                }
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              >
                <option value="ACTIVE">Activo</option>
                <option value="PAUSED">Pausado</option>
                <option value="ARCHIVED">Archivado</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Presupuesto (Gs.)
              </label>
              <input
                type="number"
                min={0}
                value={editProjBudget}
                onChange={(e) => setEditProjBudget(e.target.value)}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)] tabular-nums"
              />
            </div>
            <div className="sm:col-span-2 flex items-end justify-end gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#243016] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#194d3a]"
              >
                Guardar
              </button>
            </div>
          </form>
        )}
      </div>

      {!activeProject ? (
        <WorkspaceEmptyState
          title="Crea tu primer proyecto en Sitto Workspaces"
          description="Organiza iniciativas personales o vinculadas a tu empresa, asigna responsables y coordina tareas en tiempo real."
          action={
            <button
              type="button"
              onClick={() => setShowNewProject(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Crear proyecto
            </button>
          }
        />
      ) : (
        <>
          {/* Resumen + Barra de filtros */}
          <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-[#495F08] dark:text-[#CBE766]">
                  {activeProject.code}
                </span>
                <h3 className="text-sm font-bold text-[var(--studio-ink)]">
                  {activeProject.name}
                </h3>
                {activeProject.budgetPyg > 0 && (
                  <span className="rounded-md border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--studio-muted)] tabular-nums">
                    Presupuesto: {formatearGuaranies(activeProject.budgetPyg)}
                  </span>
                )}
              </div>
              {activeProject.description && (
                <p className="text-xs text-[var(--studio-muted)]">
                  {activeProject.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[var(--studio-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar tarea o área..."
                  className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] pl-8 pr-2.5 py-1.5 text-xs text-[var(--studio-ink)] w-44"
                />
              </div>

              <select
                aria-label="Filtrar por prioridad"
                value={filterPriority}
                onChange={(e) =>
                  setFilterPriority(e.target.value as 'ALL' | TaskPriority)
                }
                className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
              >
                <option value="ALL">Todas las prioridades</option>
                <option value="URGENT">Urgente</option>
                <option value="HIGH">Alta</option>
                <option value="MEDIUM">Media</option>
                <option value="LOW">Baja</option>
              </select>

              <select
                aria-label="Filtrar por responsable"
                value={filterAssignee}
                onChange={(e) => setFilterAssignee(e.target.value)}
                className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs text-[var(--studio-ink)]"
              >
                <option value="ALL">Todo el equipo</option>
                <option value="ME">Mis tareas</option>
                {members.map((m) => (
                  <option key={m.sittoAccountId} value={m.sittoAccountId}>
                    @{m.handle}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('KANBAN')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    viewMode === 'KANBAN'
                      ? 'bg-[#6E8B14] text-white'
                      : 'text-[var(--studio-muted)]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Kanban
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('LISTA')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    viewMode === 'LISTA'
                      ? 'bg-[#6E8B14] text-white'
                      : 'text-[var(--studio-muted)]'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                  Lista
                </button>
              </div>
            </div>
          </div>

          {/* Vista Kanban */}
          {viewMode === 'KANBAN' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
              {KANBAN_COLUMNS.map((col) => {
                const colTasks = filteredTasks.filter((t) => t.status === col.id);
                return (
                  <div
                    key={col.id}
                    onDragOver={(e) => {
                      if (canMutateTasks) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (canMutateTasks && draggingTaskId) {
                        void handleMoveTask(draggingTaskId, col.id);
                        setDraggingTaskId(null);
                      }
                    }}
                    className="studio-card rounded-2xl border border-[var(--studio-border)] p-3 space-y-2.5 min-h-[260px]"
                  >
                    <div className="flex items-center justify-between pb-1.5 border-b border-[var(--studio-border)]">
                      <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--studio-ink)]">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${col.dotCls}`} />
                        <span>{col.label}</span>
                      </span>
                      <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--studio-muted)] tabular-nums">
                        {colTasks.length}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {colTasks.map((t) => {
                        const pri = PRIORITY_BADGE[t.priority];
                        const chkDone = t.checklist.filter((c) => c.done).length;
                        const openDrawer = () => {
                          setActiveTaskId(t.taskId);
                          onOpenTask?.(t.taskId);
                        };
                        return (
                          <div
                            key={t.taskId}
                            draggable={Boolean(canMutateTasks)}
                            onDragStart={() => setDraggingTaskId(t.taskId)}
                            className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3 space-y-2 hover:border-[#6E8B14]/60 transition"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-mono text-[10px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                                {t.code}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${pri.cls}`}
                              >
                                {pri.label}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={openDrawer}
                              className="text-left w-full text-xs font-semibold text-[var(--studio-ink)] hover:text-[#495F08] dark:hover:text-[#CBE766] leading-snug"
                            >
                              {t.title}
                            </button>

                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--studio-muted)]">
                              <span className="rounded bg-[var(--studio-surface)] px-1.5 py-0.5 border border-[var(--studio-border)]">
                                {t.areaTag}
                              </span>
                              {t.checklist.length > 0 && (
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <CheckSquare className="h-3 w-3" />
                                  {chkDone}/{t.checklist.length}
                                </span>
                              )}
                              {t.attachmentCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <Paperclip className="h-3 w-3" />
                                  {t.attachmentCount}
                                </span>
                              )}
                              {t.commentCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <MessageSquare className="h-3 w-3" />
                                  {t.commentCount}
                                </span>
                              )}
                            </div>

                            {t.assignees.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {t.assignees.map((a) => (
                                  <span
                                    key={a.sittoAccountId}
                                    className="rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--studio-ink)]"
                                  >
                                    @{a.handle}
                                  </span>
                                ))}
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--studio-border)]">
                              <select
                                aria-label={`Mover ${t.code}`}
                                value={t.status}
                                disabled={!canMutateTasks}
                                onChange={(e) =>
                                  void handleMoveTask(
                                    t.taskId,
                                    e.target.value as TaskStatus
                                  )
                                }
                                className="rounded border border-[var(--studio-border)] bg-[var(--studio-surface)] px-1.5 py-0.5 text-[10px] text-[var(--studio-ink)]"
                              >
                                {KANBAN_COLUMNS.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={openDrawer}
                                className="text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                              >
                                Foro →
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {colTasks.length === 0 && (
                        <div className="rounded-xl border border-dashed border-[var(--studio-border)] py-6 text-center text-[11px] text-[var(--studio-muted)]">
                          Arrastra aquí
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Vista Lista */
            <div className="studio-card rounded-2xl border border-[var(--studio-border)] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Código</th>
                    <th className="px-4 py-3 font-semibold">Tarea</th>
                    <th className="px-4 py-3 font-semibold">Área</th>
                    <th className="px-4 py-3 font-semibold">Prioridad</th>
                    <th className="px-4 py-3 font-semibold">Estado</th>
                    <th className="px-4 py-3 font-semibold">Responsables</th>
                    <th className="px-4 py-3 font-semibold">Foro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-border)]">
                  {filteredTasks.map((t) => {
                    const pri = PRIORITY_BADGE[t.priority];
                    return (
                      <tr
                        key={t.taskId}
                        className="hover:bg-[var(--studio-elevated)]/60"
                      >
                        <td className="px-4 py-3 font-mono font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                          {t.code}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTaskId(t.taskId);
                              onOpenTask?.(t.taskId);
                            }}
                            className="font-semibold text-[var(--studio-ink)] hover:text-[#495F08] dark:hover:text-[#CBE766] text-left"
                          >
                            {t.title}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-[var(--studio-muted)]">
                          {t.areaTag}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${pri.cls}`}
                          >
                            {pri.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Estado en lista ${t.code}`}
                            value={t.status}
                            disabled={!canMutateTasks}
                            onChange={(e) =>
                              void handleMoveTask(
                                t.taskId,
                                e.target.value as TaskStatus
                              )
                            }
                            className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-1 text-xs text-[var(--studio-ink)]"
                          >
                            {KANBAN_COLUMNS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {t.assignees.length > 0 ? (
                              t.assignees.map((a) => (
                                <span
                                  key={a.sittoAccountId}
                                  className="rounded-full border border-[var(--studio-border)] px-2 py-0.5 font-mono text-[10px]"
                                >
                                  @{a.handle}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-[var(--studio-muted)]">
                                Sin asignar
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTaskId(t.taskId);
                              onOpenTask?.(t.taskId);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--studio-border)] px-2.5 py-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:border-[#6E8B14] tabular-nums"
                          >
                            <MessageSquare className="h-3 w-3" />
                            {t.commentCount} · Abrir
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredTasks.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-xs text-[var(--studio-muted)]"
                      >
                        No hay tareas que coincidan con los filtros seleccionados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Modal: Nueva Tarea */}
      {showNewTask && activeProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Nueva tarea en proyecto"
          onClick={() => setShowNewTask(false)}
        >
          <form
            onSubmit={handleCreateTask}
            onClick={(e) => e.stopPropagation()}
            className="studio-card w-full max-w-lg rounded-2xl border border-[var(--studio-border)] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                  {activeProject.code}
                </span>
                <h3 className="text-base font-bold text-[var(--studio-ink)]">
                  Nueva tarea en {activeProject.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewTask(false)}
                className="rounded-lg border border-[var(--studio-border)] p-1.5 text-[var(--studio-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Título de la tarea
                </label>
                <input
                  type="text"
                  required
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Ej. Confirmar reserva de sala para revisión Q4"
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Área o frente
                  </label>
                  <input
                    type="text"
                    value={newTaskArea}
                    onChange={(e) => setNewTaskArea(e.target.value)}
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Prioridad
                  </label>
                  <select
                    value={newTaskPriority}
                    onChange={(e) =>
                      setNewTaskPriority(e.target.value as TaskPriority)
                    }
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  >
                    <option value="URGENT">Urgente</option>
                    <option value="HIGH">Alta</option>
                    <option value="MEDIUM">Media</option>
                    <option value="LOW">Baja</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Columna inicial
                  </label>
                  <select
                    value={newTaskStatus}
                    onChange={(e) =>
                      setNewTaskStatus(e.target.value as TaskStatus)
                    }
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                  >
                    {KANBAN_COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Fecha límite
                  </label>
                  <input
                    type="date"
                    value={newTaskDue}
                    onChange={(e) => setNewTaskDue(e.target.value)}
                    className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Responsables del proyecto
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => {
                    const checked = newTaskAssignees.includes(m.sittoAccountId);
                    return (
                      <button
                        key={m.sittoAccountId}
                        type="button"
                        onClick={() =>
                          setNewTaskAssignees((prev) =>
                            checked
                              ? prev.filter((id) => id !== m.sittoAccountId)
                              : [...prev, m.sittoAccountId]
                          )
                        }
                        className={`rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium ${
                          checked
                            ? 'border-[#6E8B14] bg-[#B4D927]/20 text-[var(--studio-ink)]'
                            : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]'
                        }`}
                      >
                        @{m.handle}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Descripción
                </label>
                <textarea
                  rows={3}
                  value={newTaskDesc}
                  onChange={(e) => setNewTaskDesc(e.target.value)}
                  placeholder="Contexto operativo..."
                  className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-xs text-[var(--studio-ink)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewTask(false)}
                className="rounded-xl border border-[var(--studio-border)] px-4 py-2 text-xs font-semibold text-[var(--studio-muted)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || !newTaskTitle.trim()}
                className="rounded-xl bg-[#6E8B14] px-4 py-2 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
              >
                Crear tarea
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Alert si el proyecto está pausado */}
      {activeProject?.status === 'PAUSED' && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-600 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Este proyecto está en pausa. Puedes reactivarlo desde Ajustar cuando retomen entregas.
        </div>
      )}

      {/* Drawer lateral con foro, checklist y adjuntos */}
      <WorkspacesTaskForumDrawer
        taskId={activeTaskId}
        projectMembers={members}
        myRole={activeProject?.myRole ?? 'VIEWER'}
        currentAccountId={currentAccountId}
        onClose={() => setActiveTaskId(null)}
        onTaskChanged={() => {
          if (activeProject) {
            void Promise.all([
              loadProjects(),
              loadActiveProjectData(activeProject.projectId),
            ]);
          }
        }}
      />
    </div>
  );
}
