'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  Columns3,
  Copy,
  Flag,
  Link2,
  Plus,
  Settings2,
  Tag,
  Trash2,
  UserPlus,
  Users,
  Workflow,
  XCircle,
} from 'lucide-react';
import { SittoColorPicker } from '@/components/common/SittoColorPicker';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  getProjectRoleMeta,
  PROJECT_ROLE_META,
} from '@/lib/sitto-role-descriptions';
import { TEXT_LIMITS } from '@/lib/text-limits';
import { WorkspacesTypesWorkflowsPanel } from './WorkspacesTypesWorkflowsPanel';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import type {
  KanbanBoardDto,
  KanbanColumnDto,
} from '@/modules/workspaces/workspaces-kanban-pg.service';
import type {
  ProjectMemberDto,
  ProjectMilestoneDto,
  ProjectRole,
  ProjectStatus,
  ProjectSummaryDto,
  ProjectVisibility,
  TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  mapStatusToStateGroup,
  type StateGroup,
  type TeamAccessRole,
  type WipMode,
} from '@/modules/workspaces/workspaces-rbac';
import type {
  ProjectTeamLinkDto,
  TeamSummaryDto,
} from '@/modules/workspaces/workspaces-teams-pg.service';
import type { ProjectLabelDto } from '@/modules/workspaces/workspaces-views-pg.service';
import type { ProjectInviteDto } from '@/modules/workspaces/workspaces-project-invites-pg.service';
import { StrictDeleteConfirmModal } from './StrictDeleteConfirmModal';
import { SittoBetaFeedbackModal } from '@/components/common/SittoBetaFeedbackModal';
import {
  WorkspaceFeedbackBanner,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

export interface WorkspacesProjectSettingsPanelProps {
  project: ProjectSummaryDto;
  members: ProjectMemberDto[];
  projectTeams: ProjectTeamLinkDto[];
  availableTeams: TeamSummaryDto[];
  boards: KanbanBoardDto[];
  activeBoardId: string | null;
  onSelectBoard: (boardId: string) => void;
  onRefresh: () => Promise<void> | void;
  onProjectDeleted?: (projectId: string) => Promise<void> | void;
}

type SettingsTab = 'GENERAL' | 'FLUJO_Y_TIPOS' | 'ETIQUETAS' | 'MIEMBROS';

const STATE_GROUP_SECTIONS: Array<{
  id: StateGroup;
  label: string;
  desc: string;
}> = [
  { id: 'BACKLOG', label: 'Backlog', desc: 'Ideas y tareas por priorizar' },
  {
    id: 'UNSTARTED',
    label: 'Por iniciar',
    desc: 'Tareas listas para tomarse',
  },
  { id: 'STARTED', label: 'En curso', desc: 'Trabajo activo y revisión' },
  {
    id: 'COMPLETED',
    label: 'Completado',
    desc: 'Entregables cerrados (cuentan para el avance %)',
  },
  {
    id: 'CANCELLED',
    label: 'Cancelado',
    desc: 'Descartadas (excluidas del % de avance)',
  },
];

const STATUS_OPTIONS: Array<{ id: TaskStatus; label: string }> = [
  { id: 'BACKLOG', label: 'Backlog' },
  { id: 'TODO', label: 'Pendiente' },
  { id: 'IN_PROGRESS', label: 'En progreso' },
  { id: 'IN_REVIEW', label: 'En revisión' },
  { id: 'BLOCKED', label: 'Bloqueada' },
  { id: 'DONE', label: 'Hecho' },
];

export function WorkspacesProjectSettingsPanel({
  project,
  members,
  projectTeams,
  availableTeams,
  boards,
  activeBoardId,
  onSelectBoard,
  onRefresh,
  onProjectDeleted,
}: WorkspacesProjectSettingsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [tab, setTab] = useState<SettingsTab>('GENERAL');
  const [busy, setBusy] = useState(false);

  // Tab General
  const [name, setName] = useState(project.name);
  const [code, setCode] = useState(project.code);
  const [confirmCodeOpen, setConfirmCodeOpen] = useState(false);
  const [description, setDescription] = useState(project.description ?? '');
  const [projectColor, setProjectColor] = useState(project.color || '#6E8B14');
  const [visibility, setVisibility] = useState<ProjectVisibility>(
    project.visibility
  );
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [startDate, setStartDate] = useState(
    project.startDate ? project.startDate.slice(0, 10) : ''
  );
  const [targetDate, setTargetDate] = useState(
    project.targetDate ? project.targetDate.slice(0, 10) : ''
  );
  const [milestones, setMilestones] = useState<ProjectMilestoneDto[]>(
    project.milestones ?? []
  );
  const [showMilestones, setShowMilestones] = useState(false);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDue, setNewMilestoneDue] = useState('');
  const [flowSubTab, setFlowSubTab] = useState<'ESTADOS' | 'TIPOS'>('ESTADOS');
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [deleteProjectError, setDeleteProjectError] = useState<string | null>(null);
  const [reportTargetHandle, setReportTargetHandle] = useState<string | null>(null);

  // Tab Estados
  const [newColName, setNewColName] = useState('');
  const [newColStatus, setNewColStatus] = useState<TaskStatus>('IN_PROGRESS');
  const [newColGroup, setNewColGroup] = useState<StateGroup>('STARTED');
  const [newColWip, setNewColWip] = useState('');
  const [newColWipMode, setNewColWipMode] = useState<WipMode>('WARN');
  const [newColColor, setNewColColor] = useState('#6E8B14');

  // Tab Etiquetas
  const [labels, setLabels] = useState<ProjectLabelDto[]>([]);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#6E8B14');

  // Tab Miembros & Equipos
  const [inviteIdent, setInviteIdent] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('MEMBER');
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState<string | null>(null);
  const [linkTeamId, setLinkTeamId] = useState('');
  const [linkTeamRole, setLinkTeamRole] = useState<TeamAccessRole>('EDITOR');
  const [projectInvites, setProjectInvites] = useState<ProjectInviteDto[]>([]);
  const [inviteLinkTarget, setInviteLinkTarget] = useState('');
  const [inviteLinkRole, setInviteLinkRole] = useState<ProjectRole>('MEMBER');
  const [lastInviteLink, setLastInviteLink] = useState<string | null>(null);

  useEffect(() => {
    setName(project.name);
    setCode(project.code);
    setConfirmCodeOpen(false);
    setDescription(project.description ?? '');
    setProjectColor(project.color || '#6E8B14');
    setVisibility(project.visibility);
    setStatus(project.status);
    setStartDate(project.startDate ? project.startDate.slice(0, 10) : '');
    setTargetDate(project.targetDate ? project.targetDate.slice(0, 10) : '');
    setMilestones(project.milestones ?? []);
  }, [project]);

  const loadLabels = useCallback(async () => {
    try {
      const res = await workspacesFetch<{ labels?: ProjectLabelDto[] }>(
        `/api/v1/workspaces/projects/${project.projectId}/labels`
      );
      setLabels(res.data.labels ?? []);
    } catch {
      setLabels([]);
    }
  }, [project.projectId]);

  const loadProjectInvites = useCallback(async () => {
    try {
      const res = await workspacesFetch<{ invites?: ProjectInviteDto[] }>(
        `/api/v1/workspaces/projects/${project.projectId}/invites`
      );
      setProjectInvites(res.data.invites ?? []);
    } catch {
      setProjectInvites([]);
    }
  }, [project.projectId]);

  useEffect(() => {
    void loadLabels();
    void loadProjectInvites();
  }, [loadLabels, loadProjectInvites]);

  const canManageProject =
    project.myRole === 'ADMIN' || project.myRole === 'LEAD';
  const canManageBoards = canManageProject || project.myRole === 'EDITOR';

  const activeBoard =
    boards.find((b) => b.boardId === activeBoardId) ?? boards[0] ?? null;

  const normalizedCodeInput = code
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  const codeChanged = normalizedCodeInput !== project.code;
  const codeFormatValid = /^[A-Z0-9][A-Z0-9-]{1,15}$/.test(normalizedCodeInput);

  const executeSaveGeneral = async () => {
    if (!canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(`/api/v1/workspaces/projects/${project.projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: normalizedCodeInput,
          name: name.trim(),
          description: description.trim(),
          color: projectColor,
          visibility,
          status,
          startDate: startDate || null,
          targetDate: targetDate || null,
          milestones,
          expectedVersion: project.version,
        }),
      });
      setConfirmCodeOpen(false);
      setMensaje({
        tipo: 'ok',
        texto: codeChanged
          ? `Ajustes actualizados. Las nuevas tareas usarán el prefijo ${normalizedCodeInput}.`
          : 'Ajustes generales del proyecto actualizados.',
      });
      emitSittoToast({
        nivel: 'success',
        titulo: codeChanged ? 'Identificador y ajustes guardados' : 'Proyecto actualizado',
        mensaje: codeChanged
          ? `Las nuevas tareas se crearán como ${normalizedCodeInput}-N.`
          : name.trim() || project.name,
        codigoReferencia: normalizedCodeInput,
      });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageProject) return;
    if (!codeFormatValid) {
      setMensaje({
        tipo: 'error',
        texto:
          'El identificador debe tener entre 2 y 16 caracteres alfanuméricos (A-Z, 0-9 o guión).',
      });
      return;
    }
    if (codeChanged) {
      setConfirmCodeOpen(true);
      return;
    }
    await executeSaveGeneral();
  };

  const handleToggleArchiveProject = async () => {
    if (!canManageProject) return;
    const nextStatus: ProjectStatus =
      project.status === 'ARCHIVED' ? 'ACTIVE' : 'ARCHIVED';
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(`/api/v1/workspaces/projects/${project.projectId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          expectedVersion: project.version,
        }),
      });
      setMensaje({
        tipo: 'ok',
        texto:
          nextStatus === 'ARCHIVED'
            ? 'Proyecto archivado.'
            : 'Proyecto reactivado.',
      });
      emitSittoToast({
        nivel: 'info',
        titulo:
          nextStatus === 'ARCHIVED' ? 'Proyecto archivado' : 'Proyecto reactivado',
        mensaje: project.name,
      });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo cambiar el estado del proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBoard || !newColName.trim() || !canManageBoards) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/boards/${activeBoard.boardId}/columns`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newColName.trim(),
            mappedStatus: newColStatus,
            stateGroup: newColGroup,
            color: newColColor,
            wipLimit: newColWip.trim() ? Number(newColWip) : null,
            wipMode: newColWipMode,
          }),
        }
      );
      setNewColName('');
      setNewColWip('');
      setMensaje({ tipo: 'ok', texto: 'Columna añadida al flujo.' });
      emitSittoToast({ nivel: 'success', titulo: 'Columna creada' });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo crear la columna.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateColumn = async (
    col: KanbanColumnDto,
    patch: Record<string, unknown>
  ) => {
    if (!activeBoard || !canManageBoards) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/boards/${activeBoard.boardId}/columns/${col.columnId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        }
      );
      emitSittoToast({
        nivel: 'success',
        titulo: 'Columna actualizada',
        mensaje: col.name,
      });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar la columna.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteColumn = async (colId: string) => {
    if (!activeBoard || !canManageBoards) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/boards/${activeBoard.boardId}/columns/${colId}`,
        { method: 'DELETE' }
      );
      emitSittoToast({ nivel: 'info', titulo: 'Columna eliminada' });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo eliminar la columna.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabelName.trim()) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/labels`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newLabelName.trim(),
            color: newLabelColor,
          }),
        }
      );
      setNewLabelName('');
      await loadLabels();
      setMensaje({ tipo: 'ok', texto: 'Etiqueta creada.' });
      emitSittoToast({ nivel: 'success', titulo: 'Etiqueta creada' });
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo crear la etiqueta.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLabel = async (labelId: string) => {
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/labels?labelId=${encodeURIComponent(
          labelId
        )}`,
        { method: 'DELETE' }
      );
      emitSittoToast({ nivel: 'info', titulo: 'Etiqueta eliminada' });
      await loadLabels();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo eliminar la etiqueta.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteIdent.trim() || !canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/members`,
        {
          method: 'POST',
          body: JSON.stringify({
            identifier: inviteIdent.trim(),
            projectRole: inviteRole,
          }),
        }
      );
      setInviteIdent('');
      setMensaje({ tipo: 'ok', texto: 'Integrante agregado al proyecto.' });
      emitSittoToast({ nivel: 'success', titulo: 'Miembro agregado al proyecto' });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo invitar al integrante.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateMemberRole = async (
    targetAccountId: string,
    nextRole: ProjectRole
  ) => {
    if (!canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/members`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            sittoAccountId: targetAccountId,
            projectRole: nextRole,
          }),
        }
      );
      emitSittoToast({
        nivel: 'success',
        titulo: 'Rol actualizado',
        mensaje: getProjectRoleMeta(nextRole).label,
      });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el rol del integrante.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveProjectMember = async (
    targetAccountId: string,
    fullName: string
  ) => {
    if (!canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/members?sittoAccountId=${encodeURIComponent(
          targetAccountId
        )}`,
        { method: 'DELETE' }
      );
      setConfirmRemoveMemberId(null);
      emitSittoToast({
        nivel: 'info',
        titulo: 'Miembro eliminado del proyecto',
        mensaje: fullName,
      });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo retirar al integrante del proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLinkTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTeamId || !canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/teams`,
        {
          method: 'POST',
          body: JSON.stringify({
            teamId: linkTeamId,
            accessRole: linkTeamRole,
          }),
        }
      );
      setLinkTeamId('');
      setMensaje({ tipo: 'ok', texto: 'Equipo vinculado al proyecto.' });
      emitSittoToast({ nivel: 'success', titulo: 'Equipo vinculado al proyecto' });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo vincular el equipo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkTeam = async (teamId: string) => {
    if (!canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/teams?teamId=${encodeURIComponent(
          teamId
        )}`,
        { method: 'DELETE' }
      );
      emitSittoToast({ nivel: 'info', titulo: 'Equipo desvinculado' });
      await onRefresh();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo desvincular el equipo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProjectInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      const res = await workspacesFetch<{
        rawToken?: string;
        invitePath?: string;
      }>(`/api/v1/workspaces/projects/${project.projectId}/invites`, {
        method: 'POST',
        body: JSON.stringify({
          identifier: inviteLinkTarget.trim() || null,
          presetRole: inviteLinkRole,
          ttlDays: 7,
        }),
      });
      const fullPath =
        typeof window !== 'undefined' && res.data.invitePath
          ? `${window.location.origin}${res.data.invitePath}`
          : res.data.rawToken ?? '';
      setLastInviteLink(fullPath || null);
      setInviteLinkTarget('');
      setMensaje({
        tipo: 'ok',
        texto: 'Invitación de proyecto generada (vigencia 7 días).',
      });
      emitSittoToast({ nivel: 'success', titulo: 'Enlace de invitación creado' });
      await loadProjectInvites();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo generar la invitación del proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeProjectInvite = async (projectInviteId: string) => {
    if (!canManageProject) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${project.projectId}/invites?projectInviteId=${encodeURIComponent(
          projectInviteId
        )}`,
        { method: 'DELETE' }
      );
      setMensaje({ tipo: 'ok', texto: 'Invitación revocada.' });
      emitSittoToast({ nivel: 'info', titulo: 'Invitación revocada' });
      await loadProjectInvites();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo revocar la invitación.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Navegación interna de Ajustes del Proyecto (carril único limpio en móvil) */}
      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] border-b border-[var(--studio-border)] pb-2.5 pr-2">
        {(
          [
            {
              id: 'GENERAL',
              label: 'General',
              mobileLabel: 'General',
              icon: <Settings2 className="w-3.5 h-3.5" />,
            },
            {
              id: 'FLUJO_Y_TIPOS',
              label: 'Flujo y Tipos',
              mobileLabel: 'Flujo',
              icon: <Workflow className="w-3.5 h-3.5" />,
            },
            {
              id: 'ETIQUETAS',
              label: 'Etiquetas',
              mobileLabel: 'Etiquetas',
              icon: <Tag className="w-3.5 h-3.5" />,
            },
            {
              id: 'MIEMBROS',
              label: 'Accesos y Miembros',
              mobileLabel: 'Miembros',
              icon: <Users className="w-3.5 h-3.5" />,
            },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`sitto-motion-btn shrink-0 whitespace-nowrap min-h-[36px] sm:min-h-[38px] px-3 py-1.5 rounded-[10px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === item.id
                ? 'bg-[#6E8B14] text-white'
                : 'studio-elevated border border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            {item.icon}
            <span className="sm:hidden">{item.mobileLabel}</span>
            <span className="hidden sm:inline">{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 'GENERAL' && (
        <form
          onSubmit={handleSaveGeneral}
          className="studio-card rounded-[16px] p-4 sm:p-5 space-y-4 overflow-hidden"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-4">
            <div className="md:col-span-6 min-w-0">
              <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
                Nombre del proyecto
              </label>
              <input
                type="text"
                required
                maxLength={TEXT_LIMITS.PROJECT_NAME_MAX}
                disabled={!canManageProject || busy}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-w-0 min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[13px] text-[var(--studio-ink)]"
              />
            </div>

            <div className="md:col-span-3 min-w-0">
              <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
                Visibilidad
              </label>
              <select
                disabled={!canManageProject || busy}
                value={visibility}
                onChange={(e) =>
                  setVisibility(e.target.value as ProjectVisibility)
                }
                className="w-full min-w-0 min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] text-[var(--studio-ink)]"
              >
                <option value="PRIVATE">Privado (miembros)</option>
                <option value="TEAM">Equipos vinculados</option>
                <option value="ORGANIZATION">Organización</option>
              </select>
            </div>

            <div className="md:col-span-3 min-w-0">
              <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
                Estado del proyecto
              </label>
              <select
                disabled={!canManageProject || busy}
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full min-w-0 min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] text-[var(--studio-ink)]"
              >
                <option value="ACTIVE">Activo</option>
                <option value="PAUSED">Pausado</option>
                <option value="COMPLETED">Completado</option>
                <option value="ARCHIVED">Archivado</option>
              </select>
            </div>

            <div className="md:col-span-3 min-w-0">
              <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
                Fecha inicio
              </label>
              <input
                type="date"
                disabled={!canManageProject || busy}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="block w-full min-w-0 max-w-full appearance-none min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] tabular-nums text-[var(--studio-ink)]"
              />
            </div>

            <div className="md:col-span-3 min-w-0">
              <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
                Fecha objetivo
              </label>
              <input
                type="date"
                disabled={!canManageProject || busy}
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="block w-full min-w-0 max-w-full appearance-none min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] tabular-nums text-[var(--studio-ink)]"
              />
            </div>

            <div className="md:col-span-6 min-w-0">
              <label
                htmlFor="proj-code-input"
                className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1"
              >
                Código identificador
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="proj-code-input"
                  type="text"
                  maxLength={16}
                  disabled={!canManageProject || busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] font-mono uppercase text-[var(--studio-ink)] disabled:opacity-60"
                />
                <span className="shrink-0 px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                  Ej. {normalizedCodeInput || project.code}-1
                </span>
              </div>
              {codeChanged && (
                <div className="mt-2 rounded-[10px] border border-amber-500/35 bg-amber-500/10 p-2.5 flex items-start gap-2 text-[11.5px] text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <p className="leading-snug">
                    Cambiar el código afectará la nomenclatura de las <strong>nuevas tareas</strong> ({normalizedCodeInput || 'NUEVO'}-N). Las tareas existentes conservarán su código actual ({project.code}-N).
                  </p>
                </div>
              )}
            </div>

            <div className="md:col-span-12">
              <span className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1.5">
                Color identificador del proyecto
              </span>
              <SittoColorPicker
                ariaLabel="Color identificador del proyecto"
                disabled={!canManageProject || busy}
                value={projectColor}
                onChange={setProjectColor}
              />
            </div>

            <div className="md:col-span-12">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)]">
                  Descripción y alcance
                </label>
                <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                  {description.length}/{TEXT_LIMITS.PROJECT_DESC_MAX}
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={TEXT_LIMITS.PROJECT_DESC_MAX}
                disabled={!canManageProject || busy}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 text-[12.5px] text-[var(--studio-ink)]"
              />
            </div>
          </div>

          {/* Hitos colapsables */}
          <div className="pt-2 border-t border-[var(--studio-border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[var(--studio-ink)]">
                Hitos clave ({milestones.length})
              </span>
              <button
                type="button"
                onClick={() => setShowMilestones((v) => !v)}
                className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
              >
                {showMilestones ? 'Ocultar hitos' : 'Configurar hitos (opcional)'}
              </button>
            </div>
            {showMilestones && (
            <>
            <div className="space-y-1.5">
              {milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]"
                >
                  <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canManageProject}
                      checked={ms.done}
                      onChange={() =>
                        setMilestones((prev) =>
                          prev.map((m) =>
                            m.id === ms.id ? { ...m, done: !m.done } : m
                          )
                        )
                      }
                    />
                    <span className={ms.done ? 'line-through opacity-60' : ''}>
                      {ms.title}
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                      {ms.dueDate ?? 'Sin fecha'}
                    </span>
                    {canManageProject && (
                      <button
                        type="button"
                        onClick={() =>
                          setMilestones((prev) =>
                            prev.filter((m) => m.id !== ms.id)
                          )
                        }
                        aria-label={`Eliminar hito ${ms.title}`}
                        className="text-[var(--studio-muted)] hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {canManageProject && (
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newMilestoneTitle}
                  onChange={(e) => setNewMilestoneTitle(e.target.value)}
                  placeholder="Nuevo hito..."
                  className="flex-1 min-w-[180px] min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] text-[var(--studio-ink)]"
                />
                <input
                  type="date"
                  value={newMilestoneDue}
                  onChange={(e) => setNewMilestoneDue(e.target.value)}
                  className="min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] tabular-nums text-[var(--studio-ink)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newMilestoneTitle.trim()) return;
                    setMilestones((prev) => [
                      ...prev,
                      {
                        id: `ms-${Date.now()}`,
                        title: newMilestoneTitle.trim(),
                        dueDate: newMilestoneDue || null,
                        done: false,
                      },
                    ]);
                    setNewMilestoneTitle('');
                    setNewMilestoneDue('');
                  }}
                  className="min-h-[38px] px-3 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)]"
                >
                  + Añadir hito
                </button>
              </div>
            )}
            </>
            )}
          </div>

          {canManageProject && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--studio-border)]">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleArchiveProject()}
                className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] hover:border-rose-500/50 text-[12px] font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                {project.status === 'ARCHIVED'
                  ? 'Desarchivar proyecto'
                  : 'Archivar proyecto'}
              </button>

              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                Guardar cambios
              </button>
            </div>
          )}

          {canManageProject && (
            <div className="rounded-[14px] border border-rose-500/30 bg-rose-500/5 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <p className="text-[13px] font-bold text-rose-700 dark:text-rose-300">
                  Zona de peligro
                </p>
                <p className="text-[12px] text-[var(--studio-body)]">
                  Eliminá este proyecto junto con todas sus tareas, tableros, comentarios y vistas guardadas.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDeleteProjectError(null);
                  setDeleteProjectOpen(true);
                }}
                className="min-h-[40px] px-3.5 rounded-[10px] border border-rose-500/40 bg-[var(--studio-surface)] hover:bg-rose-600 hover:text-white hover:border-rose-600 text-[12px] font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar proyecto</span>
              </button>
            </div>
          )}
        </form>
      )}

      <SittoBetaFeedbackModal
        open={Boolean(reportTargetHandle)}
        initialType="USER_REPORT"
        initialTargetHandle={reportTargetHandle ?? ''}
        onClose={() => setReportTargetHandle(null)}
      />

      <StrictDeleteConfirmModal
        open={deleteProjectOpen}
        entityLabel="proyecto"
        entityName={project.name}
        busy={busy}
        error={deleteProjectError}
        consequences={[
          'Se eliminarán todas las tareas, subtareas, comentarios, adjuntos y relaciones.',
          'Se eliminarán los tableros, columnas, etiquetas, flujos y vistas del proyecto.',
          'Se revocarán las invitaciones pendientes y membresías asociadas.',
        ]}
        onCancel={() => {
          if (!busy) setDeleteProjectOpen(false);
        }}
        onConfirm={async (confirmName) => {
          setBusy(true);
          setDeleteProjectError(null);
          try {
            await workspacesFetch(
              `/api/v1/workspaces/projects/${project.projectId}`,
              {
                method: 'DELETE',
                body: JSON.stringify({ confirmName }),
              }
            );
            setDeleteProjectOpen(false);
            emitSittoToast({
              nivel: 'success',
              titulo: 'Proyecto eliminado',
              mensaje: `${project.name} fue eliminado definitivamente.`,
            });
            await onProjectDeleted?.(project.projectId);
          } catch (err) {
            setDeleteProjectError(
              err instanceof Error ? err.message : 'No se pudo eliminar el proyecto.'
            );
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* TAB FLUJO Y TIPOS (Estados Kanban + Tipos y Reglas) */}
      {tab === 'FLUJO_Y_TIPOS' && (
        <div className="space-y-4">
          <div className="inline-flex items-center gap-1 p-1 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
            <button
              type="button"
              onClick={() => setFlowSubTab('ESTADOS')}
              className={`min-h-[34px] px-3 py-1.5 rounded-[7px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                flowSubTab === 'ESTADOS'
                  ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs border border-[var(--studio-border)]'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Estados Kanban</span>
            </button>
            <button
              type="button"
              onClick={() => setFlowSubTab('TIPOS')}
              className={`min-h-[34px] px-3 py-1.5 rounded-[7px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                flowSubTab === 'TIPOS'
                  ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs border border-[var(--studio-border)]'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              <Workflow className="w-3.5 h-3.5" />
              <span>Tipos y Reglas</span>
            </button>
          </div>

          {flowSubTab === 'TIPOS' ? (
            <WorkspacesTypesWorkflowsPanel projectId={project.projectId} embedded />
          ) : (
        <div className="space-y-4">
          <div className="studio-card rounded-[16px] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-bold text-[var(--studio-ink)]">
                Tablero:
              </span>
              {boards.map((b) => (
                <button
                  key={b.boardId}
                  type="button"
                  onClick={() => onSelectBoard(b.boardId)}
                  className={`min-h-[34px] px-3 rounded-[8px] border text-[12px] font-semibold cursor-pointer ${
                    activeBoard?.boardId === b.boardId
                      ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
            <span className="text-[11.5px] text-[var(--studio-muted)]">
              Agrupados por los 5 grupos semánticos de Sitto Workspaces
            </span>
          </div>

          {activeBoard &&
            STATE_GROUP_SECTIONS.map((sg) => {
              const cols = activeBoard.columns.filter(
                (c) =>
                  (c.stateGroup ?? mapStatusToStateGroup(c.mappedStatus)) ===
                  sg.id
              );
              return (
                <section
                  key={sg.id}
                  className="studio-card rounded-[16px] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                        {sg.label}
                      </h3>
                      <p className="text-[11px] text-[var(--studio-muted)]">
                        {sg.desc}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11px] tabular-nums text-[var(--studio-muted)]">
                      {cols.length} columnas
                    </span>
                  </div>

                  {cols.length === 0 ? (
                    <p className="text-[11.5px] text-[var(--studio-muted)] italic">
                      Sin columnas asignadas a este grupo.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {cols.map((col, idx) => (
                        <div
                          key={col.columnId}
                          className="studio-elevated rounded-[10px] border border-[var(--studio-border)] p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                        >
                          <div className="sm:col-span-4 flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: col.color }}
                            />
                            <span className="text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
                              {col.name}
                            </span>
                          </div>
                          <div className="sm:col-span-3">
                            <select
                              disabled={!canManageBoards || busy}
                              value={
                                col.stateGroup ??
                                mapStatusToStateGroup(col.mappedStatus)
                              }
                              onChange={(e) =>
                                void handleUpdateColumn(col, {
                                  stateGroup: e.target.value as StateGroup,
                                })
                              }
                              className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-[11.5px] text-[var(--studio-ink)]"
                            >
                              {STATE_GROUP_SECTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              disabled={!canManageBoards || busy}
                              defaultValue={col.wipLimit ?? ''}
                              placeholder="WIP libre"
                              onBlur={(e) => {
                                const raw = e.target.value.trim();
                                const nextWip = raw ? Number(raw) : null;
                                if (nextWip !== col.wipLimit) {
                                  void handleUpdateColumn(col, {
                                    wipLimit: nextWip,
                                  });
                                }
                              }}
                              className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-[11.5px] tabular-nums text-[var(--studio-ink)]"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <select
                              disabled={!canManageBoards || busy}
                              value={col.wipMode}
                              onChange={(e) =>
                                void handleUpdateColumn(col, {
                                  wipMode: e.target.value as WipMode,
                                })
                              }
                              className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2 py-1 text-[11.5px] text-[var(--studio-ink)]"
                            >
                              <option value="WARN">Alerta WIP</option>
                              <option value="STRICT">Bloqueo estricto</option>
                            </select>
                          </div>
                          <div className="sm:col-span-1 flex items-center justify-end gap-1">
                            {canManageBoards && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy || idx === 0}
                                  onClick={() =>
                                    void handleUpdateColumn(col, {
                                      position: Math.max(0, col.position - 1),
                                    })
                                  }
                                  aria-label={`Subir ${col.name}`}
                                  className="p-1 text-[var(--studio-muted)] disabled:opacity-30"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateColumn(col, {
                                      position: col.position + 1,
                                    })
                                  }
                                  aria-label={`Bajar ${col.name}`}
                                  className="p-1 text-[var(--studio-muted)] disabled:opacity-30"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                {activeBoard.columns.length > 1 && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleDeleteColumn(col.columnId)
                                    }
                                    aria-label={`Eliminar ${col.name}`}
                                    className="p-1 text-[var(--studio-muted)] hover:text-rose-500"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}

          {canManageBoards && activeBoard && (
            <form
              onSubmit={handleCreateColumn}
              className="studio-card rounded-[16px] p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Nueva columna
                </label>
                <input
                  type="text"
                  required
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="Ej. QA Validación"
                  className="w-full min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] text-[var(--studio-ink)]"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Grupo semántico
                </label>
                <select
                  value={newColGroup}
                  onChange={(e) =>
                    setNewColGroup(e.target.value as StateGroup)
                  }
                  className="w-full min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                >
                  {STATE_GROUP_SECTIONS.map((sg) => (
                    <option key={sg.id} value={sg.id}>
                      {sg.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Estado base
                </label>
                <select
                  value={newColStatus}
                  onChange={(e) => {
                    const next = e.target.value as TaskStatus;
                    setNewColStatus(next);
                    setNewColGroup(mapStatusToStateGroup(next));
                  }}
                  className="w-full min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy || !newColName.trim()}
                  className="w-full min-h-[38px] rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Agregar
                </button>
              </div>
              <div className="sm:col-span-12 flex flex-wrap items-center gap-3 pt-1">
                <span className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Color:
                </span>
                <SittoColorPicker
                  ariaLabel="Color de nueva columna"
                  value={newColColor}
                  onChange={setNewColColor}
                />
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={newColWip}
                  onChange={(e) => setNewColWip(e.target.value)}
                  placeholder="WIP máx."
                  className="w-24 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-1 text-[11.5px] tabular-nums text-[var(--studio-ink)]"
                />
                <select
                  value={newColWipMode}
                  onChange={(e) => setNewColWipMode(e.target.value as WipMode)}
                  className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-1 text-[11.5px] text-[var(--studio-ink)]"
                >
                  <option value="WARN">Alerta</option>
                  <option value="STRICT">Estricto</option>
                </select>
              </div>
            </form>
          )}
        </div>
          )}
        </div>
      )}

      {/* TAB ETIQUETAS */}
      {tab === 'ETIQUETAS' && (
        <div className="studio-card rounded-[16px] p-5 space-y-4">
          {canManageBoards && (
            <form
              onSubmit={handleCreateLabel}
              className="flex flex-wrap items-end gap-2.5"
            >
              <div className="flex-1 min-w-[200px]">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Nueva etiqueta del proyecto
                </label>
                <input
                  type="text"
                  required
                  maxLength={TEXT_LIMITS.LABEL_NAME_MAX}
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder="Ej. Backend API, Urgente Cliente, QA"
                  className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] text-[var(--studio-ink)]"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                  Color
                </span>
                <SittoColorPicker
                  ariaLabel="Color de nueva etiqueta"
                  value={newLabelColor}
                  onChange={setNewLabelColor}
                />
              </div>
              <button
                type="submit"
                disabled={busy || !newLabelName.trim()}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Crear etiqueta
              </button>
            </form>
          )}

          {labels.length === 0 ? (
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Aún no hay etiquetas estructuradas definidas en este proyecto.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {labels.map((lbl) => (
                <div
                  key={lbl.labelId}
                  className="studio-elevated rounded-[10px] border border-[var(--studio-border)] px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: lbl.color }}
                    />
                    {lbl.name}
                  </span>
                  {canManageBoards && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteLabel(lbl.labelId)}
                      aria-label={`Eliminar etiqueta ${lbl.name}`}
                      className="text-[var(--studio-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB MIEMBROS Y EQUIPOS */}
      {tab === 'MIEMBROS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="studio-card rounded-[16px] p-4 space-y-3">
            <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
              Miembros directos ({members.length})
            </h3>
            {canManageProject && (
              <form
                onSubmit={handleInviteMember}
                className="space-y-2"
              >
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={inviteIdent}
                    onChange={(e) => setInviteIdent(e.target.value)}
                    placeholder="@handle o correo Sitto ID"
                    className="flex-1 min-w-[160px] min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] text-[var(--studio-ink)]"
                  />
                  <select
                    aria-label="Rol del nuevo miembro del proyecto"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as ProjectRole)}
                    className="min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                  >
                    <option value="ADMIN">{PROJECT_ROLE_META.ADMIN.label}</option>
                    <option value="LEAD">{PROJECT_ROLE_META.LEAD.label}</option>
                    <option value="EDITOR">{PROJECT_ROLE_META.EDITOR.label}</option>
                    <option value="MEMBER">{PROJECT_ROLE_META.MEMBER.label}</option>
                    <option value="COLLABORATOR">
                      {PROJECT_ROLE_META.COLLABORATOR.label}
                    </option>
                    <option value="VIEWER">{PROJECT_ROLE_META.VIEWER.label}</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !inviteIdent.trim()}
                    className="min-h-[38px] px-3 rounded-[10px] bg-[#6E8B14] text-white text-[12px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Invitar
                  </button>
                </div>
                <p className="text-[11px] text-[var(--studio-muted)] leading-snug">
                  {getProjectRoleMeta(inviteRole).shortDesc}
                </p>
              </form>
            )}
            <ul className="divide-y divide-[var(--studio-border)]">
              {members.map((m) => {
                const roleMeta = getProjectRoleMeta(m.projectRole);
                const confirming = confirmRemoveMemberId === m.sittoAccountId;
                return (
                  <li
                    key={m.sittoAccountId}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate">
                        <span className="font-semibold text-[var(--studio-ink)]">
                          {m.fullName}
                        </span>{' '}
                        <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                          @{m.handle}
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--studio-muted)] mt-0.5 leading-snug">
                        <span className="font-medium text-[var(--studio-body)]">
                          {roleMeta.label}:
                        </span>{' '}
                        {roleMeta.shortDesc}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canManageProject ? (
                        <select
                          aria-label={`Rol en proyecto de ${m.fullName}`}
                          disabled={busy}
                          value={m.projectRole}
                          onChange={(e) =>
                            void handleUpdateMemberRole(
                              m.sittoAccountId,
                              e.target.value as ProjectRole
                            )
                          }
                          className="min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 text-[11.5px] text-[var(--studio-ink)]"
                        >
                          <option value="ADMIN">{PROJECT_ROLE_META.ADMIN.label}</option>
                          <option value="LEAD">{PROJECT_ROLE_META.LEAD.label}</option>
                          <option value="EDITOR">{PROJECT_ROLE_META.EDITOR.label}</option>
                          <option value="MEMBER">{PROJECT_ROLE_META.MEMBER.label}</option>
                          <option value="COLLABORATOR">
                            {PROJECT_ROLE_META.COLLABORATOR.label}
                          </option>
                          <option value="VIEWER">{PROJECT_ROLE_META.VIEWER.label}</option>
                        </select>
                      ) : (
                        <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[10.5px] text-[var(--studio-body)]">
                          {roleMeta.label}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => setReportTargetHandle(m.handle)}
                        aria-label={`Reportar a @${m.handle}`}
                        title="Reportar usuario"
                        className="w-8 h-8 rounded-[8px] border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>

                      {canManageProject && (
                        confirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleRemoveProjectMember(
                                  m.sittoAccountId,
                                  m.fullName
                                )
                              }
                              className="min-h-[34px] px-2 rounded-[8px] bg-[#B42318] hover:bg-[#991B1B] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmRemoveMemberId(null)}
                              className="min-h-[34px] px-2 rounded-[8px] border border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmRemoveMemberId(m.sittoAccountId)}
                            aria-label={`Eliminar a ${m.fullName} del proyecto`}
                            title="Eliminar miembro del proyecto"
                            className="w-8 h-8 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)] hover:text-[#B42318] dark:hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="studio-card rounded-[16px] p-4 space-y-3">
            <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
              Equipos vinculados ({projectTeams.length})
            </h3>
            {canManageProject && availableTeams.length > 0 && (
              <form onSubmit={handleLinkTeam} className="flex flex-wrap gap-2">
                <select
                  value={linkTeamId}
                  onChange={(e) => setLinkTeamId(e.target.value)}
                  className="flex-1 min-w-[160px] min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                >
                  <option value="">Seleccionar equipo...</option>
                  {availableTeams.map((t) => (
                    <option key={t.teamId} value={t.teamId}>
                      [{t.code}] {t.name}
                    </option>
                  ))}
                </select>
                <select
                  value={linkTeamRole}
                  onChange={(e) =>
                    setLinkTeamRole(e.target.value as TeamAccessRole)
                  }
                  className="min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                >
                  <option value="ADMIN">Admin</option>
                  <option value="EDITOR">Editor</option>
                  <option value="COLLABORATOR">Colaborador</option>
                  <option value="VIEWER">Lector</option>
                </select>
                <button
                  type="submit"
                  disabled={busy || !linkTeamId}
                  className="min-h-[38px] px-3 rounded-[10px] bg-[#6E8B14] text-white text-[12px] font-bold disabled:opacity-50"
                >
                  Vincular
                </button>
              </form>
            )}
            <ul className="divide-y divide-[var(--studio-border)]">
              {projectTeams.map((pt) => (
                <li
                  key={pt.teamId}
                  className="py-2 flex items-center justify-between gap-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {pt.teamName}
                    </span>{' '}
                    <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                      ({pt.accessRole})
                    </span>
                  </div>
                  {canManageProject && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleUnlinkTeam(pt.teamId)}
                      aria-label={`Desvincular ${pt.teamName}`}
                      className="text-[var(--studio-muted)] hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
              ))}
              {projectTeams.length === 0 && (
                <li className="py-2 text-[12px] text-[var(--studio-muted)]">
                  Sin equipos vinculados a este proyecto.
                </li>
              )}
            </ul>
          </section>

          <section className="lg:col-span-2 studio-card rounded-[16px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-[#6E8B14]" />
                  <span>Invitaciones al proyecto ({projectInvites.filter((i) => i.status === 'PENDING').length} pendientes)</span>
                </h3>
                <p className="text-[11.5px] text-[var(--studio-muted)]">
                  Generá invitaciones dirigidas por @handle/correo o enlaces con rol preasignado para colaborar en este proyecto.
                </p>
              </div>
            </div>

            {canManageProject && (
              <form
                onSubmit={handleCreateProjectInvite}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={inviteLinkTarget}
                  onChange={(e) => setInviteLinkTarget(e.target.value)}
                  placeholder="Opcional: @handle o correo (vacío = enlace abierto)"
                  aria-label="Destinatario de invitación de proyecto"
                  className="flex-1 min-w-[200px] min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] text-[var(--studio-ink)]"
                />
                <select
                  value={inviteLinkRole}
                  onChange={(e) => setInviteLinkRole(e.target.value as ProjectRole)}
                  aria-label="Rol asignado por la invitación"
                  className="min-h-[38px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 text-[12px] text-[var(--studio-ink)]"
                >
                  <option value="ADMIN">Admin</option>
                  <option value="LEAD">Líder</option>
                  <option value="EDITOR">Editor</option>
                  <option value="MEMBER">Miembro</option>
                  <option value="COLLABORATOR">Colaborador</option>
                  <option value="VIEWER">Lector</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[38px] px-3.5 rounded-[10px] bg-[#6E8B14] text-white text-[12px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Generar invitación</span>
                </button>
              </form>
            )}

            {lastInviteLink && (
              <div className="rounded-[10px] border border-[#6E8B14]/40 bg-[var(--studio-elevated)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-mono text-[11.5px] text-[var(--studio-ink)] truncate flex-1">
                  {lastInviteLink}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof navigator !== 'undefined' && navigator.clipboard) {
                      void navigator.clipboard.writeText(lastInviteLink);
                      setMensaje({ tipo: 'ok', texto: 'Enlace copiado al portapapeles.' });
                    }
                  }}
                  className="min-h-[32px] px-2.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar enlace</span>
                </button>
              </div>
            )}

            <ul className="divide-y divide-[var(--studio-border)]">
              {projectInvites.map((inv) => (
                <li
                  key={inv.projectInviteId}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-body)] tabular-nums">
                      {inv.tokenHint}
                    </span>
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {inv.targetHandle
                        ? `@${inv.targetHandle}`
                        : inv.targetEmail
                        ? inv.targetEmail
                        : 'Enlace abierto'}
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--studio-muted)]">
                      Rol: {inv.presetRole}
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--studio-muted)] tabular-nums">
                      Vence: {inv.expiresAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[10.5px] text-[var(--studio-body)]">
                      {inv.status}
                    </span>
                    {canManageProject && inv.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRevokeProjectInvite(inv.projectInviteId)}
                        aria-label={`Revocar invitación ${inv.tokenHint}`}
                        className="text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
              {projectInvites.length === 0 && (
                <li className="py-2 text-[12px] text-[var(--studio-muted)]">
                  Sin invitaciones generadas para este proyecto.
                </li>
              )}
            </ul>
          </section>
        </div>
      )}
      {confirmCodeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-project-code-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-[10px] border border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h3
                  id="confirm-project-code-title"
                  className="text-[15px] font-bold text-[var(--studio-ink)]"
                >
                  Confirmar cambio de identificador
                </h3>
                <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
                  Vas a cambiar el código del proyecto de{' '}
                  <span className="font-mono font-semibold text-[var(--studio-ink)]">
                    {project.code}
                  </span>{' '}
                  a{' '}
                  <span className="font-mono font-semibold text-[#495F08] dark:text-[#B4D927]">
                    {normalizedCodeInput}
                  </span>
                  .
                </p>
              </div>
            </div>

            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 text-[12px] text-[var(--studio-body)] space-y-1.5">
              <p>
                • <strong>Nuevas tareas:</strong> se generarán automáticamente con el prefijo{' '}
                <span className="font-mono">{normalizedCodeInput}-N</span>.
              </p>
              <p>
                • <strong>Tareas existentes:</strong> mantendrán su identificador histórico (
                <span className="font-mono">{project.code}-N</span>) para no romper enlaces ni referencias.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmCodeOpen(false)}
                className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeSaveGeneral()}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                {busy ? 'Guardando...' : 'Confirmar y guardar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
