'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  FolderKanban,
  Link2,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { MobileBottomSheetSelect } from './views/MobileBottomSheetSelect';
import {
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type { ProjectSummaryDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import type {
  TeamAccessRole,
  TeamMemberRole,
  WorkloadLevel,
  WorkModality,
} from '@/modules/workspaces/workspaces-rbac';
import type {
  ProjectTeamLinkDto,
  TeamMemberDto,
  TeamSummaryDto,
  WorkspacesWorkloadSnapshotDto,
} from '@/modules/workspaces/workspaces-teams-pg.service';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

export interface WorkspacesTeamsPanelProps {
  mode: 'TEAMS' | 'WORKLOAD';
  refreshNonce?: number;
  onOpenTask?: (taskId: string, projectId?: string) => void;
  onOpenProject?: (projectId: string) => void;
}

interface ActorCompanyOption {
  orgId: string;
  legalName: string;
}

const TEAM_COLORS = ['#6E8B14', '#243016', '#0EA5E9', '#D97706', '#7C3AED'];

const TEAM_ROLE_LABEL: Record<TeamMemberRole, string> = {
  ADMIN: 'Administrador',
  LEAD: 'Líder',
  MEMBER: 'Miembro',
};

const ACCESS_ROLE_LABEL: Record<TeamAccessRole, string> = {
  ADMIN: 'Administrador',
  EDITOR: 'Editor',
  COLLABORATOR: 'Colaborador',
  VIEWER: 'Lector',
};

const LOAD_BADGE: Record<WorkloadLevel, { label: string; cls: string }> = {
  AVAILABLE: {
    label: 'Disponible',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  BALANCED: {
    label: 'Balanceado',
    cls: 'border-[var(--studio-border-strong)] bg-[var(--studio-elevated)] text-[var(--studio-body)]',
  },
  HIGH: {
    label: 'Carga alta',
    cls: 'border-amber-500/40 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
  },
  OVERLOADED: {
    label: 'Sobrecargado',
    cls: 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
  },
};

export function WorkspacesTeamsPanel({
  mode,
  refreshNonce = 0,
  onOpenTask,
  onOpenProject,
}: WorkspacesTeamsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();

  const [loading, setLoading] = useState(true);
  const [authFallback, setAuthFallback] = useState(false);
  const [busy, setBusy] = useState(false);

  const [companies, setCompanies] = useState<ActorCompanyOption[]>([]);
  const [teams, setTeams] = useState<TeamSummaryDto[]>([]);
  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [members, setMembers] = useState<TeamMemberDto[]>([]);
  const [linkedProjects, setLinkedProjects] = useState<ProjectTeamLinkDto[]>([]);

  const [workload, setWorkload] = useState<WorkspacesWorkloadSnapshotDto | null>(
    null
  );
  const [workloadTeamFilter, setWorkloadTeamFilter] = useState<string>('ALL');
  const [workloadProjectFilter, setWorkloadProjectFilter] =
    useState<string>('ALL');
  const [workloadSearch, setWorkloadSearch] = useState('');
  const [workloadFiltersOpen, setWorkloadFiltersOpen] = useState(false);

  // Formularios
  const [showNewTeam, setShowNewTeam] = useState(false);
  const [showAddMemberForm, setShowAddMemberForm] = useState(false);
  const [showLinkProjectForm, setShowLinkProjectForm] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamCode, setNewTeamCode] = useState('');
  const [newTeamArea, setNewTeamArea] = useState('Operaciones');
  const [newTeamOrgId, setNewTeamOrgId] = useState('');
  const [newTeamDesc, setNewTeamDesc] = useState('');
  const [newTeamColor, setNewTeamColor] = useState('#6E8B14');

  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamMemberRole>('MEMBER');
  const [inviteModality, setInviteModality] = useState<WorkModality>('HIBRIDO');
  const [inviteCapacity, setInviteCapacity] = useState('5');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const [linkProjectId, setLinkProjectId] = useState('');
  const [linkAccessRole, setLinkAccessRole] =
    useState<TeamAccessRole>('COLLABORATOR');

  const loadBase = useCallback(async () => {
    setLoading(true);
    try {
      const [teamsResult, projectsResult] = await Promise.all([
        workspacesFetch<{
          teams?: TeamSummaryDto[];
          actorContext?: { companies?: ActorCompanyOption[] };
        }>('/api/v1/workspaces/teams'),
        workspacesFetch<{ projects?: ProjectSummaryDto[] }>(
          '/api/v1/workspaces/projects'
        ),
      ]);
      const teamsJson = teamsResult.data;
      const projJson = projectsResult.data;
      if (Array.isArray(teamsJson?.teams)) {
        const list = teamsJson.teams;
        setTeams(list);
        setCompanies(
          Array.isArray(teamsJson?.actorContext?.companies)
            ? teamsJson.actorContext.companies
            : []
        );
        if (list.length > 0) {
          setSelectedTeamId((prev) =>
            prev && list.some((t) => t.teamId === prev) ? prev : list[0].teamId
          );
        } else {
          setSelectedTeamId(null);
        }
      }
      if (Array.isArray(projJson?.projects)) {
        setProjects(projJson.projects);
      }
    } catch (err) {
      if (err instanceof WorkspacesClientError && err.status === 401) {
        setAuthFallback(true);
        return;
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTeamDetail = useCallback(async (teamId: string) => {
    try {
      const { data } = await workspacesFetch<{
        members?: TeamMemberDto[];
        linkedProjects?: ProjectTeamLinkDto[];
      }>(`/api/v1/workspaces/teams/${teamId}`);
      if (Array.isArray(data?.members)) setMembers(data.members);
      if (Array.isArray(data?.linkedProjects))
        setLinkedProjects(data.linkedProjects);
    } catch {
      // Silencioso en refetch secundario
    }
  }, []);

  const loadWorkload = useCallback(async () => {
    const sp = new URLSearchParams();
    if (workloadTeamFilter !== 'ALL') sp.set('teamId', workloadTeamFilter);
    if (workloadProjectFilter !== 'ALL')
      sp.set('projectId', workloadProjectFilter);
    const qs = sp.toString();
    try {
      const { data } = await workspacesFetch<{
        workload?: WorkspacesWorkloadSnapshotDto;
      }>(`/api/v1/workspaces/workload${qs ? `?${qs}` : ''}`);
      if (data?.workload) {
        setWorkload(data.workload);
      }
    } catch (err) {
      if (err instanceof WorkspacesClientError && err.status === 401) {
        setAuthFallback(true);
      }
    }
  }, [workloadTeamFilter, workloadProjectFilter]);

  useEffect(() => {
    void loadBase();
  }, [loadBase, refreshNonce]);

  useEffect(() => {
    setConfirmRemoveId(null);
    if (mode === 'TEAMS' && selectedTeamId && !authFallback) {
      void loadTeamDetail(selectedTeamId);
    }
  }, [mode, selectedTeamId, authFallback, loadTeamDetail, refreshNonce]);

  useEffect(() => {
    if (mode === 'WORKLOAD' && !authFallback) {
      void loadWorkload();
    }
  }, [mode, authFallback, loadWorkload, refreshNonce]);

  const activeTeam = useMemo(
    () => teams.find((t) => t.teamId === selectedTeamId) ?? null,
    [teams, selectedTeamId]
  );

  const manageableProjects = useMemo(
    () =>
      projects.filter(
        (p) =>
          p.permissions?.canManageMembersAndTeams &&
          !linkedProjects.some((lp) => lp.projectId === p.projectId)
      ),
    [projects, linkedProjects]
  );

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTeamName.trim()) return;
    setBusy(true);
    try {
      const { data } = await workspacesFetch<{ team?: TeamSummaryDto }>(
        '/api/v1/workspaces/teams',
        {
          method: 'POST',
          body: JSON.stringify({
            name: newTeamName.trim(),
            code: newTeamCode.trim() || undefined,
            area: newTeamArea.trim() || 'Operaciones',
            orgId: newTeamOrgId || null,
            description: newTeamDesc.trim(),
            color: newTeamColor,
          }),
        }
      );
      if (!data?.team) {
        setMensaje({ tipo: 'error', texto: 'No se pudo crear el equipo.' });
        return;
      }
      setShowNewTeam(false);
      setNewTeamName('');
      setNewTeamCode('');
      setNewTeamDesc('');
      setSelectedTeamId(data.team.teamId);
      setMensaje({
        tipo: 'ok',
        texto: `Equipo ${data.team.code} creado correctamente.`,
      });
      await loadBase();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo crear el equipo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam || !inviteIdentifier.trim()) return;
    setBusy(true);
    try {
      const { data } = await workspacesFetch<{ member?: TeamMemberDto }>(
        `/api/v1/workspaces/teams/${activeTeam.teamId}/members`,
        {
          method: 'POST',
          body: JSON.stringify({
            identifier: inviteIdentifier.trim(),
            teamRole: inviteRole,
            workModality: inviteModality,
            weeklyCapacityTasks: Number(inviteCapacity || 5),
          }),
        }
      );
      setInviteIdentifier('');
      setMensaje({
        tipo: 'ok',
        texto: `@${data?.member?.handle ?? 'integrante'} incorporado a ${activeTeam.name}.`,
      });
      await Promise.all([loadBase(), loadTeamDetail(activeTeam.teamId)]);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo sumar al integrante.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateTeamMember = async (
    targetAccountId: string,
    patch: {
      teamRole?: TeamMemberRole;
      workModality?: WorkModality;
      weeklyCapacityTasks?: number;
    }
  ) => {
    if (!activeTeam) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/teams/${activeTeam.teamId}/members`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            sittoAccountId: targetAccountId,
            ...patch,
          }),
        }
      );
      setMensaje({ tipo: 'ok', texto: 'Integrante actualizado.' });
      await loadTeamDetail(activeTeam.teamId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo actualizar el integrante.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTeamMember = async (targetAccountId: string) => {
    if (!activeTeam) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/teams/${activeTeam.teamId}/members?sittoAccountId=${encodeURIComponent(
          targetAccountId
        )}`,
        { method: 'DELETE' }
      );
      setConfirmRemoveId(null);
      setMensaje({ tipo: 'ok', texto: 'Integrante retirado del equipo.' });
      await Promise.all([loadBase(), loadTeamDetail(activeTeam.teamId)]);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo retirar al integrante.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLinkProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam || !linkProjectId) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${linkProjectId}/teams`,
        {
          method: 'POST',
          body: JSON.stringify({
            teamId: activeTeam.teamId,
            accessRole: linkAccessRole,
          }),
        }
      );
      setLinkProjectId('');
      setMensaje({
        tipo: 'ok',
        texto: `Permisos de ${activeTeam.name} vinculados al proyecto.`,
      });
      await Promise.all([loadBase(), loadTeamDetail(activeTeam.teamId)]);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo vincular el proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateProjectRole = async (
    projectId: string,
    accessRole: TeamAccessRole
  ) => {
    if (!activeTeam) return;
    setBusy(true);
    try {
      await workspacesFetch(`/api/v1/workspaces/projects/${projectId}/teams`, {
        method: 'PATCH',
        body: JSON.stringify({ teamId: activeTeam.teamId, accessRole }),
      });
      setMensaje({ tipo: 'ok', texto: 'Rol del equipo actualizado.' });
      await loadTeamDetail(activeTeam.teamId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo actualizar el rol sobre el proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkProject = async (projectId: string) => {
    if (!activeTeam) return;
    setBusy(true);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/projects/${projectId}/teams?teamId=${encodeURIComponent(
          activeTeam.teamId
        )}`,
        { method: 'DELETE' }
      );
      setMensaje({ tipo: 'ok', texto: 'Equipo desvinculado del proyecto.' });
      await Promise.all([loadBase(), loadTeamDetail(activeTeam.teamId)]);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo desvincular el proyecto.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <WorkspaceLoadingCard
        text={
          mode === 'WORKLOAD'
            ? 'Calculando carga de trabajo y asignaciones activas...'
            : 'Cargando equipos operativos y permisos...'
        }
      />
    );
  }

  if (authFallback) {
    return (
      <div className="studio-card rounded-2xl border border-[#6E8B14]/30 bg-[#B4D927]/10 px-4 py-3 text-xs text-[var(--studio-ink)]">
        Inicia sesión con tu cuenta <strong>Sitto ID</strong> para administrar equipos, permisos por proyecto y carga operativa.
      </div>
    );
  }

  if (mode === 'WORKLOAD') {
    const totals = workload?.totals ?? {
      totalTeams: 0,
      totalMembers: 0,
      totalOpenAssignments: 0,
      totalOverdue: 0,
      overloadedMembersCount: 0,
    };

    return (
      <div className="space-y-4 max-w-7xl mx-auto">
        {mensaje && (
          <WorkspaceFeedbackBanner
            mensaje={mensaje}
            onClose={() => setMensaje(null)}
          />
        )}

        <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-[15px] font-semibold text-[var(--studio-ink)]">
              Carga de Trabajo
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 sm:w-56">
                <Search className="h-3.5 w-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Filtrar integrante por nombre o equipo"
                  value={workloadSearch}
                  onChange={(e) => setWorkloadSearch(e.target.value)}
                  placeholder="Buscar integrante..."
                  className="w-full min-h-[40px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] pl-8 pr-3 py-1.5 text-[13.5px] sm:text-[12.5px] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                />
              </div>
              <button
                type="button"
                aria-expanded={workloadFiltersOpen}
                aria-label="Mostrar filtros de carga"
                onClick={() => setWorkloadFiltersOpen((v) => !v)}
                className={`sm:hidden min-h-[40px] px-3 rounded-xl border text-[13px] font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                  workloadFiltersOpen || workloadTeamFilter !== 'ALL' || workloadProjectFilter !== 'ALL'
                    ? 'border-[#6E8B14] bg-[#B4D927]/15 text-[var(--studio-ink)]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Filtros</span>
              </button>
            </div>

            <select
              aria-label="Filtrar carga por equipo"
              value={workloadTeamFilter}
              onChange={(e) => setWorkloadTeamFilter(e.target.value)}
              className={`min-h-[40px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
                workloadFiltersOpen ? 'block' : 'hidden sm:block'
              }`}
            >
              <option value="ALL">Todos los equipos</option>
              {teams.map((t) => (
                <option key={t.teamId} value={t.teamId}>
                  [{t.code}] {t.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar carga por proyecto"
              value={workloadProjectFilter}
              onChange={(e) => setWorkloadProjectFilter(e.target.value)}
              className={`min-h-[40px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
                workloadFiltersOpen ? 'block' : 'hidden sm:block'
              }`}
            >
              <option value="ALL">Todos los proyectos</option>
              {projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  [{p.code}] {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {workload?.meta?.truncated && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-[#B45309] dark:text-amber-300 tabular-nums">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Mostrando las {workload.meta.evaluatedTasks} asignaciones prioritarias más recientes. Filtra por equipo o proyecto para un desglose completo.
          </div>
        )}

        {/* 4 KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
            <div className="text-[11px] font-medium text-[var(--studio-muted)]">
              Equipos activos
            </div>
            <div className="text-2xl font-bold text-[var(--studio-ink)] tabular-nums mt-1">
              {totals.totalTeams}
            </div>
          </div>
          <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
            <div className="text-[11px] font-medium text-[var(--studio-muted)]">
              Integrantes monitoreados
            </div>
            <div className="text-2xl font-bold text-[var(--studio-ink)] tabular-nums mt-1">
              {totals.totalMembers}
            </div>
          </div>
          <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
            <div className="text-[11px] font-medium text-[var(--studio-muted)]">
              Asignaciones abiertas
            </div>
            <div className="text-2xl font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums mt-1">
              {totals.totalOpenAssignments}
            </div>
          </div>
          <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4">
            <div className="text-[11px] font-medium text-[var(--studio-muted)]">
              Vencidas / Alta carga
            </div>
            <div className="text-2xl font-bold text-[#B42318] dark:text-rose-300 tabular-nums mt-1">
              {totals.totalOverdue} · {totals.overloadedMembersCount}
            </div>
          </div>
        </div>

        {/* Resumen por equipo */}
        {workload && workload.teams.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {workload.teams.map((tm) => {
              const badge = LOAD_BADGE[tm.loadLevel];
              return (
                <div
                  key={tm.teamId}
                  className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: tm.teamColor }}
                      />
                      <span className="text-xs font-bold text-[var(--studio-ink)] truncate">
                        {tm.teamName}
                      </span>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#6E8B14]"
                      style={{ width: `${Math.min(100, tm.loadPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--studio-muted)] tabular-nums">
                    <span>
                      {tm.openTasksCount}/{tm.totalCapacityTasks} tareas ·{' '}
                      {tm.memberCount} pers.
                    </span>
                    <span className="font-bold text-[var(--studio-ink)]">
                      {tm.loadPct}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Carga por integrante y asignaciones activas */}
        {(() => {
          const q = workloadSearch.trim().toLowerCase();
          const filteredMembers = (workload?.members ?? []).filter((m) => {
            if (!q) return true;
            return (
              m.fullName.toLowerCase().includes(q) ||
              m.handle.toLowerCase().includes(q) ||
              m.especialidad.toLowerCase().includes(q) ||
              m.area.toLowerCase().includes(q) ||
              m.teamNames.some((tn) => tn.toLowerCase().includes(q))
            );
          });
          if (!workload || filteredMembers.length === 0) {
            return (
              <WorkspaceEmptyState
                title="Sin asignaciones para mostrar"
                description={
                  q
                    ? 'Ningún integrante coincide con tu búsqueda.'
                    : 'Crea un equipo o asigna tareas en Proyectos para visualizar la distribución de carga.'
                }
              />
            );
          }
          return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filteredMembers.map((m) => {
              const badge = LOAD_BADGE[m.loadLevel];
              return (
                <div
                  key={m.sittoAccountId}
                  className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--studio-ink)]">
                          {m.fullName}
                        </span>
                        <span className="font-mono text-xs text-[#495F08] dark:text-[#CBE766]">
                          @{m.handle}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
                        {m.especialidad}
                        {m.teamNames.length > 0
                          ? ` · ${m.teamNames.join(', ')}`
                          : ''}
                      </p>
                    </div>
                    <span
                      className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold shrink-0 ${badge.cls}`}
                    >
                      {badge.label} ({m.loadPct}%)
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          m.loadLevel === 'OVERLOADED'
                            ? 'bg-rose-500'
                            : m.loadLevel === 'HIGH'
                            ? 'bg-amber-500'
                            : 'bg-[#6E8B14]'
                        }`}
                        style={{ width: `${Math.min(100, m.loadPct)}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--studio-muted)] tabular-nums">
                      <span>
                        Abiertas: <strong className="text-[var(--studio-ink)]">{m.openTasksCount}</strong> /{' '}
                        {m.weeklyCapacityTasks} cap. sem.
                      </span>
                      <span>
                        En curso: {m.inProgressCount} · Bloq.: {m.blockedCount} · Vencidas:{' '}
                        <strong
                          className={
                            m.overdueCount > 0
                              ? 'text-[#B42318] dark:text-rose-300'
                              : ''
                          }
                        >
                          {m.overdueCount}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {m.activeAssignments.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[var(--studio-border)]">
                      <div className="text-[11px] font-semibold text-[var(--studio-muted)]">
                        Asignaciones activas
                      </div>
                      {m.activeAssignments.slice(0, 5).map((a) => (
                        <button
                          key={a.taskId}
                          type="button"
                          onClick={() => onOpenTask?.(a.taskId, a.projectId)}
                          className="w-full text-left flex items-center justify-between gap-2 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-xs hover:border-[#6E8B14] cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[10px] font-bold text-[#495F08] dark:text-[#CBE766] shrink-0">
                              {a.code}
                            </span>
                            <span className="truncate font-medium text-[var(--studio-ink)]">
                              {a.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[10px]">
                            {a.isOverdue && (
                              <AlertTriangle className="h-3 w-3 text-[#B42318] dark:text-rose-300" />
                            )}
                            <span className="text-[var(--studio-muted)]">
                              {a.dueAt ? a.dueAt.slice(0, 10) : a.status}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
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

  // Modo TEAMS: Equipos y Permisos
  const canManageTeam =
    activeTeam?.myTeamRole === 'ADMIN' || activeTeam?.myTeamRole === 'LEAD';

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Encabezado y selector de equipos */}
      <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-[15px] font-semibold text-[var(--studio-ink)]">
              Equipos Operativos
            </h2>
            <span className="rounded-md bg-[var(--studio-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--studio-muted)] tabular-nums">
              {teams.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowNewTeam((v) => !v)}
            className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nuevo equipo</span>
          </button>
        </div>

        {teams.length > 0 && (
          <>
            {/* Selector táctil Bottom Sheet en móvil (< sm) */}
            <div className="sm:hidden">
              <MobileBottomSheetSelect
                ariaLabel="Seleccionar equipo activo"
                title="Seleccionar equipo"
                value={activeTeam?.teamId ?? ''}
                onChange={(nextId) => setSelectedTeamId(nextId)}
                options={teams.map((t) => ({
                  value: t.teamId,
                  label: t.name,
                  badge: t.code,
                  dotColor: t.color,
                  subtitle: `${t.area} · ${t.memberCount} pers. · ${t.projectCount} proy.`,
                }))}
              />
            </div>

            {/* Carril horizontal limpio en escritorio (sm+) */}
            <div className="hidden sm:flex overflow-x-auto no-scrollbar gap-2 pb-0.5">
              {teams.map((t) => {
                const selected = t.teamId === activeTeam?.teamId;
                return (
                  <button
                    key={t.teamId}
                    type="button"
                    onClick={() => setSelectedTeamId(t.teamId)}
                    className={`shrink-0 flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                      selected
                        ? 'border-[#6E8B14] bg-[#B4D927]/15'
                        : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/50'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: t.color }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                          {t.code}
                        </span>
                        <span className="text-[12.5px] font-semibold text-[var(--studio-ink)] truncate max-w-[160px]">
                          {t.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                        {t.area} · {t.memberCount} pers. · {t.projectCount} proy.
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {showNewTeam && (
          <form
            onSubmit={handleCreateTeam}
            className="studio-elevated rounded-xl border border-[var(--studio-border)] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Nombre del equipo
              </label>
              <input
                type="text"
                required
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
                placeholder="Ej. Célula Producto Digital"
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Código
              </label>
              <input
                type="text"
                maxLength={20}
                value={newTeamCode}
                onChange={(e) => setNewTeamCode(e.target.value.toUpperCase())}
                placeholder="PROD-01"
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 font-mono text-xs text-[var(--studio-ink)] uppercase"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Área o célula
              </label>
              <input
                type="text"
                value={newTeamArea}
                onChange={(e) => setNewTeamArea(e.target.value)}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Ámbito
              </label>
              <select
                aria-label="Organización del equipo"
                value={newTeamOrgId}
                onChange={(e) => setNewTeamOrgId(e.target.value)}
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              >
                <option value="">Equipo independiente</option>
                {companies.map((c) => (
                  <option key={c.orgId} value={c.orgId}>
                    Empresa · {c.legalName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-8">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Propósito del equipo
              </label>
              <input
                type="text"
                value={newTeamDesc}
                onChange={(e) => setNewTeamDesc(e.target.value)}
                placeholder="Responsabilidades o entregables de la célula..."
                className="w-full rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-1.5 text-xs text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-4 flex items-end justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {TEAM_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color equipo ${hex}`}
                    onClick={() => setNewTeamColor(hex)}
                    className={`h-5 w-5 rounded-full border-2 ${
                      newTeamColor === hex
                        ? 'border-white ring-2 ring-[#6E8B14]'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50"
              >
                Crear
              </button>
            </div>
          </form>
        )}
      </div>

      {!activeTeam ? (
        <WorkspaceEmptyState
          title="Crea tu primer equipo de trabajo"
          description="Agrupa colaboradores por áreas o células para simplificar la asignación de tareas, permisos sobre proyectos y control de carga."
          action={
            <button
              type="button"
              onClick={() => setShowNewTeam(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Crear equipo
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Columna izquierda: Miembros del equipo */}
          <div className="lg:col-span-7 space-y-3">
            <div className="studio-card rounded-2xl border border-[var(--studio-border)] px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[var(--studio-ink)] tabular-nums">
                Integrantes ({members.length})
              </span>
              {canManageTeam && (
                <button
                  type="button"
                  aria-expanded={showAddMemberForm}
                  onClick={() => setShowAddMemberForm((v) => !v)}
                  className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] hover:bg-[#556D10] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>{showAddMemberForm ? 'Cerrar' : '+ Sumar'}</span>
                </button>
              )}
            </div>

            {canManageTeam && showAddMemberForm && (
              <form
                onSubmit={handleInviteMember}
                className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
              >
                <div className="sm:col-span-5">
                  <label className="block text-[11.5px] font-medium text-[var(--studio-muted)] mb-1">
                    Sumar integrante (@handle o correo)
                  </label>
                  <input
                    type="text"
                    required
                    value={inviteIdentifier}
                    onChange={(e) => setInviteIdentifier(e.target.value)}
                    placeholder="@handle o correo Sitto ID"
                    className="w-full min-h-[40px] sm:min-h-[36px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-1.5 text-[13.5px] sm:text-[12.5px] text-[var(--studio-ink)]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11.5px] font-medium text-[var(--studio-muted)] mb-1">
                    Rol equipo
                  </label>
                  <select
                    aria-label="Rol en equipo"
                    value={inviteRole}
                    onChange={(e) =>
                      setInviteRole(e.target.value as TeamMemberRole)
                    }
                    className="w-full min-h-[40px] sm:min-h-[36px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)]"
                  >
                    <option value="MEMBER">Miembro</option>
                    <option value="LEAD">Líder</option>
                    <option value="ADMIN">Administrador</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11.5px] font-medium text-[var(--studio-muted)] mb-1">
                    Cap./sem
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={inviteCapacity}
                    onChange={(e) => setInviteCapacity(e.target.value)}
                    className="w-full min-h-[40px] sm:min-h-[36px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[13.5px] sm:text-[12px] text-[var(--studio-ink)] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy || !inviteIdentifier.trim()}
                    className="w-full min-h-[40px] sm:min-h-[36px] inline-flex items-center justify-center gap-1 rounded-xl bg-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Sumar
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              {members.map((m) => {
                const loadBadge = LOAD_BADGE[m.loadLevel];
                return (
                  <div
                    key={m.sittoAccountId}
                    className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SittoUserAvatar
                          name={m.fullName}
                          avatarUrl={m.avatarUrl ?? null}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[14px] font-semibold text-[var(--studio-ink)] truncate">
                              {m.fullName}
                            </span>
                            <span className="font-mono text-xs text-[#495F08] dark:text-[#CBE766]">
                              @{m.handle}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--studio-muted)] mt-0.5 truncate">
                            {m.especialidad} · {m.workModality}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${loadBadge.cls}`}
                        >
                          <Activity className="inline h-3 w-3 mr-1" />
                          {m.openTasksCount}/{m.weeklyCapacityTasks} ({m.loadPct}%)
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--studio-ink)]">
                          <Shield className="h-3 w-3 text-[#495F08] dark:text-[#CBE766]" />
                          {TEAM_ROLE_LABEL[m.teamRole]}
                        </span>
                      </div>
                    </div>

                    {canManageTeam && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Rol equipo de @${m.handle}`}
                            value={m.teamRole}
                            disabled={busy}
                            onChange={(e) =>
                              void handleUpdateTeamMember(m.sittoAccountId, {
                                teamRole: e.target.value as TeamMemberRole,
                              })
                            }
                            className="min-h-[40px] sm:min-h-[34px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1 text-[13px] sm:text-xs font-medium text-[var(--studio-ink)]"
                          >
                            <option value="ADMIN">Administrador</option>
                            <option value="LEAD">Líder</option>
                            <option value="MEMBER">Miembro</option>
                          </select>

                          <label className="text-[11.5px] text-[var(--studio-muted)]">
                            Capacidad:
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            defaultValue={m.weeklyCapacityTasks}
                            onBlur={(e) => {
                              const nextCap = Number(e.target.value);
                              if (
                                Number.isFinite(nextCap) &&
                                nextCap >= 1 &&
                                nextCap <= 50 &&
                                nextCap !== m.weeklyCapacityTasks
                              ) {
                                void handleUpdateTeamMember(m.sittoAccountId, {
                                  weeklyCapacityTasks: nextCap,
                                });
                              }
                            }}
                            className="w-16 min-h-[40px] sm:min-h-[34px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1 text-[13.5px] sm:text-xs text-[var(--studio-ink)] tabular-nums"
                          />
                        </div>

                        {confirmRemoveId === m.sittoAccountId ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleRemoveTeamMember(m.sittoAccountId)
                            }
                            className="min-h-[40px] sm:min-h-[34px] rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                          >
                            Confirmar retiro
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmRemoveId(m.sittoAccountId)}
                            aria-label={`Retirar a @${m.handle}`}
                            className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--studio-border)] p-1.5 text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                          >
                            <UserMinus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Columna derecha: Permisos sobre proyectos y tableros */}
          <div className="lg:col-span-5 space-y-3">
            <div className="studio-card rounded-2xl border border-[var(--studio-border)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--studio-ink)] tabular-nums">
                  <Link2 className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
                  Permisos sobre Proyectos ({linkedProjects.length})
                </span>
                {manageableProjects.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={showLinkProjectForm}
                    onClick={() => setShowLinkProjectForm((v) => !v)}
                    className="min-h-[38px] sm:min-h-[32px] inline-flex items-center gap-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] px-2.5 py-1 text-xs font-medium text-[var(--studio-ink)] cursor-pointer shrink-0"
                  >
                    {showLinkProjectForm ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Cerrar</span>
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5 text-[#6E8B14]" />
                        <span>Vincular</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {linkedProjects.length === 0 ? (
                <p className="text-xs text-[var(--studio-muted)]">
                  Este equipo todavía no está asignado a ningún proyecto.
                </p>
              ) : (
                <div className="space-y-2">
                  {linkedProjects.map((lp) => (
                    <div
                      key={lp.projectId}
                      className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProject?.(lp.projectId)}
                          className="inline-flex items-center gap-2 text-left hover:underline min-w-0 cursor-pointer"
                        >
                          <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#495F08] dark:text-[#CBE766]" />
                          <span className="font-mono text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                            {lp.projectCode}
                          </span>
                          <span className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                            {lp.projectName}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUnlinkProject(lp.projectId)}
                          aria-label={`Desvincular ${lp.projectCode}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] text-[var(--studio-muted)]">
                          Permiso del equipo:
                        </span>
                        <select
                          aria-label={`Permiso en ${lp.projectCode}`}
                          value={lp.accessRole}
                          disabled={busy}
                          onChange={(e) =>
                            void handleUpdateProjectRole(
                              lp.projectId,
                              e.target.value as TeamAccessRole
                            )
                          }
                          className="min-h-[38px] sm:min-h-[34px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-2.5 py-1 text-[13px] sm:text-xs font-medium text-[var(--studio-ink)]"
                        >
                          {(['ADMIN', 'EDITOR', 'COLLABORATOR', 'VIEWER'] as TeamAccessRole[]).map(
                            (r) => (
                              <option key={r} value={r}>
                                {ACCESS_ROLE_LABEL[r]}
                              </option>
                            )
                          )}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {manageableProjects.length > 0 && showLinkProjectForm && (
                <form
                  onSubmit={handleLinkProject}
                  className="pt-2 border-t border-[var(--studio-border)] space-y-2"
                >
                  <label className="block text-[11.5px] font-medium text-[var(--studio-muted)]">
                    Vincular proyecto existente
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      aria-label="Seleccionar proyecto a vincular"
                      value={linkProjectId}
                      onChange={(e) => setLinkProjectId(e.target.value)}
                      className="sm:col-span-7 min-h-[40px] sm:min-h-[36px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[13px] sm:text-xs font-medium text-[var(--studio-ink)]"
                    >
                      <option value="">Elegir proyecto...</option>
                      {manageableProjects.map((p) => (
                        <option key={p.projectId} value={p.projectId}>
                          [{p.code}] {p.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Rol de acceso para proyecto"
                      value={linkAccessRole}
                      onChange={(e) =>
                        setLinkAccessRole(e.target.value as TeamAccessRole)
                      }
                      className="sm:col-span-5 min-h-[40px] sm:min-h-[36px] rounded-lg border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2.5 py-1.5 text-[13px] sm:text-xs font-medium text-[var(--studio-ink)]"
                    >
                      <option value="ADMIN">Administrador</option>
                      <option value="EDITOR">Editor</option>
                      <option value="COLLABORATOR">Colaborador</option>
                      <option value="VIEWER">Lector</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !linkProjectId}
                    className="w-full min-h-[40px] sm:min-h-[36px] rounded-xl bg-[#243016] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1b2410] disabled:opacity-50 cursor-pointer"
                  >
                    Otorgar acceso al equipo
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
