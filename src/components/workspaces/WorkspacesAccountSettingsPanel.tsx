'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Flag,
  FolderKanban,
  KeyRound,
  Plus,
  Search,
  ShieldCheck,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { SittoColorPicker } from '@/components/common/SittoColorPicker';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import { WorkspacesSettingsProjectsList } from '@/components/workspaces/WorkspacesSettingsProjectsList';
import { SittoHelpBubble } from '@/components/workspaces/WorkspacesOnboardingGuide';
import { StrictDeleteConfirmModal } from '@/components/workspaces/StrictDeleteConfirmModal';
import { MobileBottomSheetSelect } from '@/components/workspaces/views/MobileBottomSheetSelect';
import { SittoBetaFeedbackModal } from '@/components/common/SittoBetaFeedbackModal';
import {
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import {
  getWorkspaceRoleMeta,
  WORKSPACE_ROLE_META,
} from '@/lib/sitto-role-descriptions';
import type {
  CompanyRoleDto,
  IamAccountWorkspaceContextDto,
  IamActiveSessionDto,
  IamAuditEntryDto,
  IamOrgInviteDto,
  IamOrgMemberDto,
  IamPendingOrgInviteDto,
} from '@/iam/iam-postgres.service';
import { compressAvatarToDataUrl } from '@/lib/client-media-compress';
import { redeemAnySittoInvite } from '@/lib/sitto-invite-redeem';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type { ProjectInviteDto } from '@/modules/workspaces/workspaces-project-invites-pg.service';
import type { OrgSubscriptionSummaryDto } from '@/modules/workspaces/workspaces-subscriptions-pg.service';

const WorkspacesTypesWorkflowsPanel = dynamic(
  () =>
    import('@/components/workspaces/WorkspacesTypesWorkflowsPanel').then(
      (m) => m.WorkspacesTypesWorkflowsPanel
    ),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando tipos y flujos..." /> }
);

export type AccountSettingsTab =
  | 'PROFILE'
  | 'SESSIONS'
  | 'INVITES'
  | 'WS_GENERAL'
  | 'WS_MEMBERS'
  | 'WS_PROJECTS'
  | 'WS_TEAMS'
  | 'WS_TYPES'
  | 'WS_PLAN'
  | 'WS_INVITES'
  | 'SECURITY_PRIVACY';

export type TeamsSubTab = 'EQUIPOS' | 'CARGA';

interface WorkspacesAccountSettingsPanelProps {
  initialTab?: AccountSettingsTab;
  initialTeamsSubTab?: TeamsSubTab;
  selectedProjectId?: string | null;
  onSelectProjectId?: (projectId: string | null) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenProjectSettings?: (projectId: string) => void;
  onOpenTask?: (taskId: string, projectId?: string) => void;
  refreshNonce?: number;
  onWorkspaceChanged?: () => void;
  onSubscriptionSynced?: (sub: OrgSubscriptionSummaryDto | null) => void;
}

const ROLE_LABELS: Record<CompanyRoleDto, string> = {
  ADMIN_CORP: 'Administrador',
  LIDER_EQUIPO: 'Líder de Equipo',
  COLABORADOR: 'Miembro',
  GUEST: 'Invitado (Guest)',
};

export function WorkspacesAccountSettingsPanel({
  initialTab = 'WS_GENERAL',
  selectedProjectId = null,
  onSelectProjectId,
  onOpenProject,
  onOpenProjectSettings,
  refreshNonce = 0,
  onWorkspaceChanged,
}: WorkspacesAccountSettingsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [tab, setTab] = useState<AccountSettingsTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<IamAccountWorkspaceContextDto | null>(null);
  const [sessions, setSessions] = useState<IamActiveSessionDto[]>([]);
  const [pendingInvites, setPendingInvites] = useState<IamPendingOrgInviteDto[]>([]);
  const [pendingProjectInvites, setPendingProjectInvites] = useState<ProjectInviteDto[]>([]);

  // Workspace seleccionado para ajustes
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [wsName, setWsName] = useState('');
  const [wsSlug, setWsSlug] = useState('');
  const [wsSize, setWsSize] = useState('1-10');
  const [wsTimezone, setWsTimezone] = useState('America/Asuncion');
  const [wsTaxId, setWsTaxId] = useState('');
  const [savingWs, setSavingWs] = useState(false);

  // Miembros del workspace
  const [members, setMembers] = useState<IamOrgMemberDto[]>([]);
  const [invites, setInvites] = useState<IamOrgInviteDto[]>([]);
  const [auditLog, setAuditLog] = useState<IamAuditEntryDto[]>([]);
  const [callerRole, setCallerRole] = useState<CompanyRoleDto | null>(null);
  const [addIdent, setAddIdent] = useState('');
  const [addRole, setAddRole] = useState<CompanyRoleDto>('COLABORADOR');
  const [addTeam, setAddTeam] = useState('Operaciones');
  const [inviteTargetEmail, setInviteTargetEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyRoleDto>('COLABORADOR');
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [confirmRemoveMemberId, setConfirmRemoveMemberId] = useState<string | null>(null);
  const [redeemCode, setRedeemCode] = useState('');
  const [deleteWsOpen, setDeleteWsOpen] = useState(false);
  const [deleteWsBusy, setDeleteWsBusy] = useState(false);
  const [deleteWsError, setDeleteWsError] = useState<string | null>(null);
  const [reportTargetHandle, setReportTargetHandle] = useState<string | null>(null);
  const [inviteFormsOpen, setInviteFormsOpen] = useState(false);
  const [showOptionalFiscal, setShowOptionalFiscal] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadWorkspaceMembers = useCallback(async (companyCode: string) => {
    if (!companyCode) {
      setMembers([]);
      setInvites([]);
      setAuditLog([]);
      setCallerRole(null);
      return;
    }
    try {
      const res = await workspacesFetch<{
        callerRole?: CompanyRoleDto | null;
        members?: IamOrgMemberDto[];
        invites?: IamOrgInviteDto[];
        auditLog?: IamAuditEntryDto[];
      }>(`/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(companyCode)}`);
      setCallerRole(res.data.callerRole ?? null);
      setMembers(res.data.members ?? []);
      setInvites(res.data.invites ?? []);
      setAuditLog(res.data.auditLog ?? []);
    } catch {
      setMembers([]);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ctxRes, sessRes, invRes, prjInvRes] = await Promise.all([
        workspacesFetch<{ context: IamAccountWorkspaceContextDto }>('/api/v1/iam/account/context'),
        workspacesFetch<{ sessions: IamActiveSessionDto[] }>('/api/v1/iam/account/sessions'),
        workspacesFetch<{ invitations: IamPendingOrgInviteDto[] }>('/api/v1/iam/account/invitations'),
        workspacesFetch<{ invites?: ProjectInviteDto[] }>('/api/v1/workspaces/project-invites').catch(() => ({
          data: { invites: [] },
        })),
      ]);
      const ctx = ctxRes.data.context;
      setContext(ctx);
      setSessions(sessRes.data.sessions ?? []);
      setPendingInvites(invRes.data.invitations ?? []);
      setPendingProjectInvites(prjInvRes.data.invites ?? []);

      const activeScope = getActiveWorkspaceScope();
      const targetOrg =
        (activeScope && activeScope !== 'PERSONAL' && ctx.workspaces.find((w) => w.orgId === activeScope)) ||
        (ctx.activeOrgId && ctx.workspaces.find((w) => w.orgId === ctx.activeOrgId)) ||
        ctx.workspaces[0] ||
        null;

      if (targetOrg) {
        setSelectedOrgId(targetOrg.orgId);
        setWsName(targetOrg.legalName);
        setWsSlug(targetOrg.companyCode);
        setWsSize(targetOrg.organizationSize ?? '1-10');
        setWsTimezone(targetOrg.timezoneIana ?? 'America/Asuncion');
        setWsTaxId(targetOrg.taxId ?? '');
        await loadWorkspaceMembers(targetOrg.companyCode);
      }
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al cargar ajustes de cuenta.',
      });
    } finally {
      setLoading(false);
    }
  }, [loadWorkspaceMembers, setMensaje]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const currentOrg = context?.workspaces.find((w) => w.orgId === selectedOrgId) ?? null;

  const [wsBrand, setWsBrand] = useState('#6E8B14');
  const [wsLogo, setWsLogo] = useState<string | null>(null);
  const currentOrgId = currentOrg?.orgId;
  const currentOrgBrand = currentOrg?.brandColor;
  const currentOrgLogo = currentOrg?.logoUrl;
  useEffect(() => {
    if (!currentOrgId) return;
    setWsBrand(currentOrgBrand || '#6E8B14');
    setWsLogo(currentOrgLogo ?? null);
  }, [currentOrgId, currentOrgBrand, currentOrgLogo]);

  const handleLogoFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setWsLogo(await compressAvatarToDataUrl(file));
    } catch {
      setMensaje({ tipo: 'error', texto: 'No se pudo procesar la imagen del logo.' });
    }
  };

  const handleSaveWorkspaceGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOrg) return;
    setSavingWs(true);
    setMensaje(null);
    try {
      await workspacesFetch('/api/v1/iam/organizations', {
        method: 'PATCH',
        body: JSON.stringify({
          orgId: currentOrg.orgId,
          legalName: wsName,
          orgSlug: wsSlug,
          organizationSize: wsSize,
          timezoneIana: wsTimezone,
          taxId: wsTaxId || null,
          brandColor: wsBrand,
          logoUrl: wsLogo,
        }),
      });
      emitSittoToast({ titulo: 'Workspace actualizado', mensaje: wsName, nivel: 'success' });
      await loadAll();
      onWorkspaceChanged?.();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo actualizar el workspace.',
      });
    } finally {
      setSavingWs(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOrg) return;
    setMensaje(null);
    try {
      await workspacesFetch('/api/v1/iam/organizations/members', {
        method: 'POST',
        body: JSON.stringify({
          action: 'ADD_MEMBER',
          companyCode: currentOrg.companyCode,
          identifier: addIdent,
          companyRole: addRole,
          teamName: addTeam,
        }),
      });
      setAddIdent('');
      emitSittoToast({ titulo: 'Miembro agregado', nivel: 'success' });
      await loadWorkspaceMembers(currentOrg.companyCode);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo agregar al integrante.',
      });
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOrg) return;
    setMensaje(null);
    try {
      const res = await workspacesFetch<{ plainInviteToken?: string }>(
        '/api/v1/iam/organizations/members',
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'CREATE_INVITE',
            companyCode: currentOrg.companyCode,
            companyRole: inviteRole,
            targetEmail: inviteTargetEmail.trim() || undefined,
            teamName: addTeam,
          }),
        }
      );
      setLastToken(res.data.plainInviteToken ?? null);
      setInviteTargetEmail('');
      await loadWorkspaceMembers(currentOrg.companyCode);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo generar invitación.',
      });
    }
  };

  const handleUpdateMemberRole = async (targetAccountId: string, nextRole: CompanyRoleDto) => {
    if (!currentOrg) return;
    try {
      await workspacesFetch('/api/v1/iam/organizations/members', {
        method: 'PATCH',
        body: JSON.stringify({
          companyCode: currentOrg.companyCode,
          targetAccountId,
          companyRole: nextRole,
        }),
      });
      emitSittoToast({ titulo: 'Rol actualizado', nivel: 'success' });
      await loadWorkspaceMembers(currentOrg.companyCode);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo cambiar el rol.',
      });
    }
  };

  const handleRemoveMember = async (targetAccountId: string, fullName: string) => {
    if (!currentOrg) return;
    try {
      await workspacesFetch(
        `/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(
          currentOrg.companyCode
        )}&targetAccountId=${encodeURIComponent(targetAccountId)}`,
        { method: 'DELETE' }
      );
      setConfirmRemoveMemberId(null);
      emitSittoToast({
        nivel: 'info',
        titulo: 'Miembro eliminado del workspace',
        mensaje: fullName,
      });
      await loadWorkspaceMembers(currentOrg.companyCode);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo eliminar al integrante del workspace.',
      });
    }
  };

  const handleRespondInvite = async (inviteId: string, action: 'ACCEPT' | 'DECLINE') => {
    try {
      const res = await workspacesFetch<{ orgId?: string }>('/api/v1/iam/account/invitations', {
        method: 'POST',
        body: JSON.stringify({ action, inviteId }),
      });
      emitSittoToast({
        nivel: 'success',
        titulo: action === 'ACCEPT' ? 'Invitación aceptada' : 'Invitación rechazada',
      });
      if (action === 'ACCEPT' && res.data.orgId) {
        setActiveWorkspaceScope(res.data.orgId);
      }
      await loadAll();
      onWorkspaceChanged?.();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo responder la invitación.',
      });
    }
  };

  const handleRespondProjectInvite = async (
    projectInviteId: string,
    action: 'ACCEPT' | 'DECLINE'
  ) => {
    try {
      const res = await workspacesFetch<{ projectId?: string }>(
        '/api/v1/workspaces/project-invites',
        {
          method: 'POST',
          body: JSON.stringify({ projectInviteId, action }),
        }
      );
      emitSittoToast({
        nivel: 'success',
        titulo: action === 'ACCEPT' ? 'Te uniste al proyecto' : 'Invitación rechazada',
      });
      await loadAll();
      onWorkspaceChanged?.();
      if (action === 'ACCEPT' && res.data.projectId) {
        onOpenProject?.(res.data.projectId);
      }
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo responder la invitación al proyecto.',
      });
    }
  };

  const handleRedeemToken = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const outcome = await redeemAnySittoInvite(redeemCode);
      setRedeemCode('');
      emitSittoToast({
        nivel: 'success',
        titulo: outcome.kind === 'PROJECT' ? 'Te uniste al proyecto' : 'Te uniste al workspace',
        mensaje: outcome.message,
      });
      setMensaje({ tipo: 'ok', texto: outcome.message });
      await loadAll();
      onWorkspaceChanged?.();
      if (outcome.kind === 'PROJECT' && outcome.projectId) {
        onOpenProject?.(outcome.projectId);
      }
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Código o enlace de invitación inválido.',
      });
    }
  };

  if (loading && !context) {
    return <WorkspaceLoadingCard text="Cargando ajustes del Workspace..." />;
  }

  const canManageWorkspace = callerRole === 'ADMIN_CORP' || callerRole === 'LIDER_EQUIPO';
  const normalizedTab: 'WS_GENERAL' | 'WS_PROJECTS' | 'WS_MEMBERS' | 'WS_TYPES' | 'SITTO_ID' =
    tab === 'WS_MEMBERS' || tab === 'INVITES' || tab === 'WS_INVITES'
      ? 'WS_MEMBERS'
      : tab === 'WS_PROJECTS' || tab === 'WS_TEAMS'
        ? 'WS_PROJECTS'
        : tab === 'WS_TYPES'
          ? 'WS_TYPES'
          : tab === 'PROFILE' || tab === 'SESSIONS' || tab === 'WS_PLAN' || tab === 'SECURITY_PRIVACY'
            ? 'SITTO_ID'
            : 'WS_GENERAL';

  const totalPendingCount = pendingInvites.length + pendingProjectInvites.length;

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <PlaneToolbarHeader
        title="Configuración del Workspace"
        subtitle="Ajustes del espacio, proyectos, miembros y tu cuenta Sitto ID."
        extraActions={
          <SittoHelpBubble
            title="Configuración por categorías"
            text="Ajustes del workspace activo, invitaciones, proyectos, tipos/flujos y accesos directos a tu cuenta global en Centro Sitto ID."
          />
        }
      />

      {mensaje && <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />}

      <div className="grid lg:grid-cols-[240px_1fr] gap-4 items-start min-w-0">
        <aside className="min-w-0 max-w-full rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1.5 sm:p-2 lg:space-y-1 flex lg:flex-col gap-1 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none]">
          {(
            [
              {
                id: 'WS_GENERAL' as const,
                label: 'Workspace',
                icon: <Building2 className="w-3.5 h-3.5 shrink-0" />,
              },
              {
                id: 'WS_MEMBERS' as const,
                label: `Invitaciones${totalPendingCount > 0 ? ` (${totalPendingCount})` : ''}`,
                icon: <Users className="w-3.5 h-3.5 shrink-0" />,
              },
              {
                id: 'WS_PROJECTS' as const,
                label: 'Proyectos',
                icon: <FolderKanban className="w-3.5 h-3.5 shrink-0" />,
              },
              {
                id: 'WS_TYPES' as const,
                label: 'Tipos y Flujos',
                icon: <Workflow className="w-3.5 h-3.5 shrink-0" />,
              },
              {
                id: 'PROFILE' as const,
                label: 'Cuenta Sitto ID',
                icon: <ShieldCheck className="w-3.5 h-3.5 shrink-0" />,
              },
            ] as const
          ).map((item) => {
            const active =
              (item.id === 'WS_GENERAL' && normalizedTab === 'WS_GENERAL') ||
              (item.id === 'WS_MEMBERS' && normalizedTab === 'WS_MEMBERS') ||
              (item.id === 'WS_PROJECTS' && normalizedTab === 'WS_PROJECTS') ||
              (item.id === 'WS_TYPES' && normalizedTab === 'WS_TYPES') ||
              (item.id === 'PROFILE' && normalizedTab === 'SITTO_ID');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`shrink-0 snap-start lg:w-full px-3 py-2 rounded-[9px] text-left text-[12.5px] font-medium flex items-center gap-2 cursor-pointer transition-colors min-h-[38px] whitespace-nowrap ${
                  active
                    ? 'studio-pill-active border font-semibold'
                    : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                }`}
              >
                {item.icon}
                <span className="truncate tabular-nums">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Contenido */}
        <div className="space-y-4 min-w-0">
          {normalizedTab === 'WS_PROJECTS' && (
            <WorkspacesSettingsProjectsList
              refreshNonce={refreshNonce}
              onOpenSettings={(pid) => onOpenProjectSettings?.(pid)}
            />
          )}

          {normalizedTab === 'WS_TYPES' && (
            <WorkspacesTypesWorkflowsPanel
              embedded
              projectId={selectedProjectId}
              onSelectProjectId={(pid) => onSelectProjectId?.(pid)}
              refreshNonce={refreshNonce}
            />
          )}

          {normalizedTab === 'SITTO_ID' && (
            <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <SittoUserAvatar
                    name={context?.account.fullName || 'Usuario'}
                    avatarUrl={context?.account.avatarUrl}
                    size="xl"
                  />
                  <div className="space-y-0.5 min-w-0">
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      Identidad Única Sitto ID
                    </h2>
                    <p className="text-[12.5px] text-[var(--studio-muted)]">
                      Tu foto, @usuario, 2FA TOTP, sesiones y privacidad global se administran en Centro Sitto ID.
                    </p>
                  </div>
                </div>
                <Link
                  href="/id"
                  className="min-h-[40px] px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Abrir Centro Sitto ID</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
                <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1">
                  <span className="text-[11px] font-medium text-[var(--studio-muted)]">Cuenta activa</span>
                  <p className="font-semibold text-[var(--studio-ink)] truncate">
                    {context?.account.fullName}
                  </p>
                  <p className="font-mono text-[11.5px] text-[var(--studio-body)] truncate">
                    @{context?.account.handle}
                  </p>
                </div>

                <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1">
                  <span className="text-[11px] font-medium text-[var(--studio-muted)]">Seguridad y sesiones</span>
                  <p className="font-semibold text-[var(--studio-ink)] tabular-nums">
                    {context?.account.mfaEnabled ? 'MFA TOTP Activo' : 'Sin 2FA TOTP'}
                  </p>
                  <p className="text-[11.5px] text-[var(--studio-body)] tabular-nums">
                    {sessions.length} sesión(es) activa(s)
                  </p>
                </div>

                <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1.5">
                  <span className="text-[11px] font-medium text-[var(--studio-muted)]">Ir directamente a</span>
                  <div className="flex flex-wrap gap-1.5">
                    <Link
                      href="/id?seccion=PROFILE"
                      className="min-h-[34px] px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-medium text-[var(--studio-ink)] inline-flex items-center"
                    >
                      Perfil
                    </Link>
                    <Link
                      href="/id?seccion=SECURITY"
                      className="min-h-[34px] px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-medium text-[var(--studio-ink)] inline-flex items-center"
                    >
                      Seguridad y 2FA
                    </Link>
                    <Link
                      href="/id?seccion=SHARING"
                      className="min-h-[34px] px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-medium text-[var(--studio-ink)] inline-flex items-center"
                    >
                      Privacidad
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          )}

          {normalizedTab === 'WS_GENERAL' && (
            <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
                <h2 className="text-[16px] font-semibold text-[var(--studio-ink)]">
                  Workspace
                </h2>
                {(context?.workspaces.length ?? 0) > 1 && (
                  <>
                    <div className="sm:hidden w-full min-w-0">
                      <MobileBottomSheetSelect
                        ariaLabel="Seleccionar workspace para editar"
                        title="Cambiar workspace a editar"
                        value={selectedOrgId}
                        onChange={(nextOrgId) => {
                          const nextOrg = context?.workspaces.find((w) => w.orgId === nextOrgId);
                          if (nextOrg) {
                            setSelectedOrgId(nextOrg.orgId);
                            setWsName(nextOrg.legalName);
                            setWsSlug(nextOrg.companyCode);
                            setWsSize(nextOrg.organizationSize ?? '1-10');
                            setWsTimezone(nextOrg.timezoneIana ?? 'America/Asuncion');
                            setWsTaxId(nextOrg.taxId ?? '');
                            void loadWorkspaceMembers(nextOrg.companyCode);
                          }
                        }}
                        options={(context?.workspaces ?? []).map((w) => ({
                          value: w.orgId,
                          label: w.legalName,
                          badge: w.companyCode,
                          subtitle: `${w.memberCount ?? 1} miembro(s)`,
                        }))}
                      />
                    </div>
                    <select
                      aria-label="Seleccionar workspace para editar"
                      value={selectedOrgId}
                      onChange={(e) => {
                        const nextOrg = context?.workspaces.find((w) => w.orgId === e.target.value);
                        if (nextOrg) {
                          setSelectedOrgId(nextOrg.orgId);
                          setWsName(nextOrg.legalName);
                          setWsSlug(nextOrg.companyCode);
                          setWsSize(nextOrg.organizationSize ?? '1-10');
                          setWsTimezone(nextOrg.timezoneIana ?? 'America/Asuncion');
                          setWsTaxId(nextOrg.taxId ?? '');
                          void loadWorkspaceMembers(nextOrg.companyCode);
                        }
                      }}
                      className="hidden sm:block max-w-full min-w-0 px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-medium text-[var(--studio-ink)] min-h-[40px]"
                    >
                      {context?.workspaces.map((w) => (
                        <option key={w.orgId} value={w.orgId}>
                          {w.legalName} ({w.companyCode})
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>

              {!currentOrg ? (
                <p className="text-[13px] text-[var(--studio-muted)]">
                  Aún no perteneces a un Workspace corporativo. Puedes crear uno desde el selector en la parte superior del menú lateral.
                </p>
              ) : (
                <form onSubmit={handleSaveWorkspaceGeneral} className="grid sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="flex items-center gap-3.5">
                      <span
                        className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl text-lg font-semibold text-white"
                        style={{ backgroundColor: wsBrand }}
                      >
                        {wsLogo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={wsLogo} alt="Logo del workspace" className="h-full w-full object-cover" />
                        ) : (
                          (wsName || 'W').slice(0, 2).toUpperCase()
                        )}
                      </span>
                      <div className="flex flex-col gap-1">
                        <span className="text-[11.5px] font-medium text-[var(--studio-muted)]">
                          Color identificador
                        </span>
                        <SittoColorPicker
                          ariaLabel="Color del workspace"
                          disabled={callerRole !== 'ADMIN_CORP'}
                          value={wsBrand}
                          onChange={setWsBrand}
                        />
                      </div>
                    </div>
                    {callerRole === 'ADMIN_CORP' && (
                      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                        <label className="min-h-[40px] cursor-pointer rounded-[9px] border border-[var(--studio-border)] px-3 py-2 text-[12px] font-medium text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] inline-flex items-center">
                          Subir logo (opcional)
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) => void handleLogoFile(e.target.files?.[0])}
                          />
                        </label>
                        {wsLogo && (
                          <button
                            type="button"
                            onClick={() => setWsLogo(null)}
                            className="min-h-[40px] rounded-[9px] px-3 text-[12px] font-medium text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)]"
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-medium text-[var(--studio-body)]">
                      Nombre del Workspace
                    </label>
                    <input
                      type="text"
                      value={wsName}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsName(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13.5px] sm:text-[13px] text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-medium text-[var(--studio-body)]">
                      Identificador / Slug
                    </label>
                    <input
                      type="text"
                      value={wsSlug}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsSlug(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13.5px] sm:text-[13px] font-mono text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-medium text-[var(--studio-body)]">
                      Tamaño de Organización
                    </label>
                    <select
                      aria-label="Tamaño de organización"
                      value={wsSize}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsSize(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-medium text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                    >
                      <option value="1-10">1 – 10 personas (Microempresa)</option>
                      <option value="11-50">11 – 50 personas (Pequeña)</option>
                      <option value="51-200">51 – 200 personas (Mediana)</option>
                      <option value="200+">200+ personas (Corporativo)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-medium text-[var(--studio-body)]">
                      Zona Horaria
                    </label>
                    <select
                      aria-label="Zona horaria del workspace"
                      value={wsTimezone}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsTimezone(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-medium text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                    >
                      <option value="America/Asuncion">America/Asuncion (PYT UTC-3)</option>
                      <option value="America/Argentina/Buenos_Aires">America/Buenos_Aires</option>
                      <option value="America/Sao_Paulo">America/Sao_Paulo</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowOptionalFiscal((v) => !v)}
                      aria-expanded={showOptionalFiscal}
                      className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer py-1"
                    >
                      {showOptionalFiscal ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>
                        Datos fiscales opcionales{wsTaxId ? ` (${wsTaxId})` : ''}
                      </span>
                    </button>
                    {showOptionalFiscal && (
                      <div className="space-y-1 max-w-sm">
                        <label className="text-[12px] font-medium text-[var(--studio-body)]">
                          RUC / Identificación Fiscal (opcional)
                        </label>
                        <input
                          type="text"
                          value={wsTaxId}
                          disabled={callerRole !== 'ADMIN_CORP'}
                          onChange={(e) => setWsTaxId(e.target.value)}
                          placeholder="80012345-6"
                          className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13.5px] sm:text-[13px] font-mono text-[var(--studio-ink)] min-h-[42px] sm:min-h-[40px]"
                        />
                      </div>
                    )}
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-2">
                    <span className="text-[12px] text-[var(--studio-muted)] tabular-nums">
                      Tu rol: <strong className="font-semibold text-[var(--studio-ink)]">{ROLE_LABELS[currentOrg.roleInCompany]}</strong> · {currentOrg.memberCount ?? members.length} miembros activos
                    </span>
                    {callerRole === 'ADMIN_CORP' && (
                      <button
                        type="submit"
                        disabled={savingWs}
                        className="w-full sm:w-auto px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                      >
                        {savingWs ? 'Guardando...' : 'Guardar configuración'}
                      </button>
                    )}
                  </div>
                </form>
              )}

              {currentOrg && callerRole === 'ADMIN_CORP' && (
                <div className="rounded-[14px] border border-rose-500/30 bg-rose-500/5 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-[13px] font-bold text-rose-700 dark:text-rose-300">
                      Zona de peligro
                    </p>
                    <p className="text-[12px] text-[var(--studio-body)]">
                      Eliminá este Workspace junto con todos sus proyectos, equipos, tableros e invitaciones.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={deleteWsBusy}
                    onClick={() => {
                      setDeleteWsError(null);
                      setDeleteWsOpen(true);
                    }}
                    className="min-h-[40px] px-3.5 rounded-[10px] border border-rose-500/40 bg-[var(--studio-surface)] hover:bg-rose-600 hover:text-white hover:border-rose-600 text-[12px] font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar workspace</span>
                  </button>
                </div>
              )}

              {currentOrg && (
                <StrictDeleteConfirmModal
                  open={deleteWsOpen}
                  entityLabel="workspace"
                  entityName={currentOrg.legalName}
                  busy={deleteWsBusy}
                  error={deleteWsError}
                  consequences={[
                    'Se eliminarán todos los proyectos, tareas, tableros, equipos, iniciativas y dashboards del Workspace.',
                    'Se removerán todas las membresías e invitaciones de los integrantes.',
                    'La acción es definitiva y no se puede revertir.',
                  ]}
                  onCancel={() => {
                    if (!deleteWsBusy) setDeleteWsOpen(false);
                  }}
                  onConfirm={async (confirmName) => {
                    setDeleteWsBusy(true);
                    setDeleteWsError(null);
                    try {
                      await workspacesFetch('/api/v1/iam/organizations', {
                        method: 'DELETE',
                        body: JSON.stringify({
                          orgId: currentOrg.orgId,
                          confirmName,
                        }),
                      });
                      const remaining = (context?.workspaces ?? []).filter(
                        (w) => w.orgId !== currentOrg.orgId
                      );
                      setActiveWorkspaceScope(remaining[0]?.orgId ?? 'PERSONAL');
                      setDeleteWsOpen(false);
                      emitSittoToast({
                        nivel: 'success',
                        titulo: 'Workspace eliminado',
                        mensaje: `${currentOrg.legalName} fue eliminado definitivamente.`,
                      });
                      await loadAll();
                      onWorkspaceChanged?.();
                    } catch (err) {
                      setDeleteWsError(
                        err instanceof Error ? err.message : 'No se pudo eliminar el Workspace.'
                      );
                    } finally {
                      setDeleteWsBusy(false);
                    }
                  }}
                />
              )}
            </section>
          )}

          {normalizedTab === 'WS_MEMBERS' && (
            <div className="space-y-4">
              <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                    Invitaciones recibidas y canje de código
                  </h2>
                </div>

                <form onSubmit={handleRedeemToken} className="flex flex-wrap gap-2">
                  <div className="flex-1 min-w-[220px] relative">
                    <Ticket className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={redeemCode}
                      onChange={(e) => setRedeemCode(e.target.value)}
                      placeholder="Pega un enlace (https://.../workspaces?invite=PRJ-...) o código"
                      className="w-full pl-9 pr-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                  >
                    Unirme ahora
                  </button>
                </form>

                {pendingProjectInvites.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
                      Invitaciones a proyectos ({pendingProjectInvites.length})
                    </p>
                    {pendingProjectInvites.map((pinv) => (
                      <div
                        key={pinv.projectInviteId}
                        className="p-3 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-[13px] font-bold text-[var(--studio-ink)] truncate">
                            [{pinv.projectCode}] {pinv.projectName}
                          </p>
                          <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                            Rol: <strong className="text-[var(--studio-body)]">{pinv.presetRole}</strong> · Invitado por @{pinv.invitedByHandle}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleRespondProjectInvite(pinv.projectInviteId, 'DECLINE')}
                            className="px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] flex items-center gap-1 cursor-pointer min-h-[36px]"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Rechazar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRespondProjectInvite(pinv.projectInviteId, 'ACCEPT')}
                            className="px-3.5 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold flex items-center gap-1 cursor-pointer min-h-[36px]"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Aceptar proyecto</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {pendingInvites.length > 0 && (
                  <div className="space-y-2">
                    {pendingInvites.map((inv) => (
                      <div
                        key={inv.inviteId}
                        className="p-3 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                            {inv.orgName}{' '}
                            <span className="font-mono text-[11px] font-normal text-[var(--studio-muted)]">
                              ({inv.orgSlug})
                            </span>
                          </p>
                          <p className="text-[11.5px] text-[var(--studio-muted)]">
                            Rol: <strong className="text-[var(--studio-body)]">{ROLE_LABELS[inv.presetRole]}</strong> · Equipo: {inv.teamName}
                            {inv.invitedByHandle ? ` · Invitado por @${inv.invitedByHandle}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleRespondInvite(inv.inviteId, 'DECLINE')}
                            className="px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] flex items-center gap-1 cursor-pointer min-h-[36px]"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Rechazar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRespondInvite(inv.inviteId, 'ACCEPT')}
                            className="px-3.5 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold flex items-center gap-1 cursor-pointer min-h-[36px]"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Aceptar y unir</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold text-[var(--studio-ink)]">
                    Miembros e Invitaciones ({members.length})
                  </h2>
                  {currentOrg && (
                    <span className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                      {currentOrg.legalName} ({currentOrg.companyCode})
                    </span>
                  )}
                </div>
                {canManageWorkspace && currentOrg && (
                  <button
                    type="button"
                    aria-expanded={inviteFormsOpen}
                    onClick={() => setInviteFormsOpen((v) => !v)}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{inviteFormsOpen ? 'Ocultar formulario' : 'Invitar o agregar'}</span>
                  </button>
                )}
              </div>

              {canManageWorkspace && currentOrg && inviteFormsOpen && (
                <div className="grid md:grid-cols-2 gap-4">
                  <form
                    onSubmit={handleAddMember}
                    className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-2.5"
                  >
                    <p className="text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
                      <UserPlus className="w-4 h-4 text-[#6E8B14]" />
                      <span>Agregar cuenta Sitto ID existente</span>
                    </p>
                    <input
                      type="text"
                      required
                      value={addIdent}
                      onChange={(e) => setAddIdent(e.target.value)}
                      placeholder="@usuario o correo"
                      className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13.5px] sm:text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Rol inicial del miembro"
                        value={addRole}
                        onChange={(e) => setAddRole(e.target.value as CompanyRoleDto)}
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] min-h-[40px]"
                      >
                        {callerRole === 'ADMIN_CORP' && (
                          <option value="ADMIN_CORP">
                            {WORKSPACE_ROLE_META.ADMIN_CORP.label}
                          </option>
                        )}
                        <option value="LIDER_EQUIPO">
                          {WORKSPACE_ROLE_META.LIDER_EQUIPO.label}
                        </option>
                        <option value="COLABORADOR">
                          {WORKSPACE_ROLE_META.COLABORADOR.label}
                        </option>
                        <option value="GUEST">
                          {WORKSPACE_ROLE_META.GUEST.label}
                        </option>
                      </select>
                      <input
                        type="text"
                        value={addTeam}
                        onChange={(e) => setAddTeam(e.target.value)}
                        placeholder="Equipo"
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13.5px] sm:text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                      />
                    </div>
                    <p className="text-[11px] text-[var(--studio-muted)] leading-snug">
                      {getWorkspaceRoleMeta(addRole).shortDesc}
                    </p>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                    >
                      Incorporar al workspace
                    </button>
                  </form>

                  <form
                    onSubmit={handleCreateInvite}
                    className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-2.5"
                  >
                    <p className="text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#6E8B14]" />
                      <span>Generar invitación por correo o código</span>
                    </p>
                    <input
                      type="text"
                      value={inviteTargetEmail}
                      onChange={(e) => setInviteTargetEmail(e.target.value)}
                      placeholder="Correo destino (opcional para enlace abierto)"
                      className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13.5px] sm:text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                    />
                    <select
                      aria-label="Rol de la invitación"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as CompanyRoleDto)}
                      className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] min-h-[40px]"
                    >
                      {callerRole === 'ADMIN_CORP' && (
                        <option value="ADMIN_CORP">Administrador</option>
                      )}
                      <option value="LIDER_EQUIPO">Líder de Equipo</option>
                      <option value="COLABORADOR">Miembro</option>
                      <option value="GUEST">Invitado (Guest)</option>
                    </select>
                    <p className="text-[11px] text-[var(--studio-muted)] leading-snug">
                      {getWorkspaceRoleMeta(inviteRole).shortDesc}
                    </p>
                    <button
                      type="submit"
                      className="w-full py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Generar código de invitación</span>
                    </button>
                    {lastToken && (
                      <div className="p-2 rounded-[8px] border border-[#6E8B14]/40 bg-[#B4D927]/10 flex items-center justify-between gap-2 text-[11.5px] font-mono text-[var(--studio-ink)]">
                        <span className="truncate">{lastToken}</span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(lastToken);
                            emitSittoToast({ nivel: 'success', titulo: 'Código copiado' });
                          }}
                          className="p-1 rounded hover:bg-[var(--studio-elevated)] cursor-pointer"
                          aria-label="Copiar token"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </form>
                </div>
              )}

              {members.length > 3 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    aria-label="Buscar miembro del workspace"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Buscar por nombre, @usuario o equipo..."
                    className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] pl-9 pr-3 text-[13.5px] sm:text-[13px] text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
                  />
                </div>
              )}

              <div className="space-y-2">
                {members
                  .filter((m) => {
                    const q = memberSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      m.fullName.toLowerCase().includes(q) ||
                      m.handle.toLowerCase().includes(q) ||
                      m.teamName.toLowerCase().includes(q)
                    );
                  })
                  .map((m) => {
                  const roleMeta = getWorkspaceRoleMeta(m.companyRole);
                  const isSelf = m.sittoAccountId === context?.account.sittoAccountId;
                  const canEditTarget =
                    canManageWorkspace &&
                    (callerRole === 'ADMIN_CORP' || m.companyRole !== 'ADMIN_CORP');
                  const confirming = confirmRemoveMemberId === m.sittoAccountId;

                  return (
                    <div
                      key={m.sittoAccountId}
                      className="p-3 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <SittoUserAvatar
                          name={m.fullName}
                          avatarUrl={m.avatarUrl}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="text-[13.5px] sm:text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                            {m.fullName}{' '}
                            <span className="font-mono text-[11.5px] font-normal text-[var(--studio-muted)]">
                              @{m.handle}
                            </span>
                          </p>
                          <p className="text-[12px] text-[var(--studio-muted)] truncate">
                            {m.teamName}
                            <span className="hidden sm:inline"> · {m.email}</span>
                          </p>
                          <p className="hidden sm:block text-[11px] text-[var(--studio-muted)] mt-0.5 leading-snug">
                            <span className="font-medium text-[var(--studio-body)]">
                              {roleMeta.label}:
                            </span>{' '}
                            {roleMeta.shortDesc}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canEditTarget ? (
                          <select
                            aria-label={`Rol de ${m.fullName}`}
                            value={m.companyRole}
                            onChange={(e) =>
                              void handleUpdateMemberRole(
                                m.sittoAccountId,
                                e.target.value as CompanyRoleDto
                              )
                            }
                            className="flex-1 sm:flex-initial px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13px] sm:text-[12px] font-medium text-[var(--studio-ink)] min-h-[40px] sm:min-h-[36px]"
                          >
                            {callerRole === 'ADMIN_CORP' && (
                              <option value="ADMIN_CORP">Administrador</option>
                            )}
                            <option value="LIDER_EQUIPO">Líder de Equipo</option>
                            <option value="COLABORADOR">Miembro</option>
                            <option value="GUEST">Invitado (Guest)</option>
                          </select>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full border border-[var(--studio-border)] text-[11.5px] font-semibold text-[var(--studio-body)]">
                            {ROLE_LABELS[m.companyRole]}
                          </span>
                        )}

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => setReportTargetHandle(m.handle)}
                            aria-label={`Reportar a @${m.handle}`}
                            title="Reportar usuario"
                            className="w-10 h-10 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Flag className="w-4 h-4" />
                          </button>
                        )}
                        {canEditTarget && !isSelf && (
                          confirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleRemoveMember(m.sittoAccountId, m.fullName)
                                }
                                className="min-h-[40px] px-3 rounded-[8px] bg-[#B42318] hover:bg-[#991B1B] text-white text-[12px] font-semibold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveMemberId(null)}
                                className="min-h-[40px] px-2.5 rounded-[8px] border border-[var(--studio-border)] text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveMemberId(m.sittoAccountId)}
                              aria-label={`Eliminar a ${m.fullName} del workspace`}
                              title="Eliminar miembro del workspace"
                              className="w-10 h-10 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[#B42318] dark:hover:text-rose-400 hover:border-rose-500/40 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <SittoBetaFeedbackModal
                open={Boolean(reportTargetHandle)}
                initialType="USER_REPORT"
                initialTargetHandle={reportTargetHandle ?? ''}
                onClose={() => setReportTargetHandle(null)}
              />

              {invites.length > 0 && (
                <div className="pt-2 border-t border-[var(--studio-border)] space-y-1.5">
                  <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
                    Invitaciones emitidas ({invites.length})
                  </p>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {invites.slice(0, 6).map((inv) => (
                      <div
                        key={inv.inviteId}
                        className="p-2.5 rounded-[9px] border border-[var(--studio-border)] text-[11.5px] flex items-center justify-between gap-2"
                      >
                        <span className="font-mono truncate text-[var(--studio-body)]">
                          {inv.tokenHint} · {ROLE_LABELS[inv.presetRole]}
                        </span>
                        <span className="text-[var(--studio-muted)] tabular-nums shrink-0">
                          {inv.status} ({inv.currentUses}/{inv.maxUses})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {auditLog.length > 0 && (
                <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                  Bitácora de auditoría: {auditLog.length} eventos registrados.
                </p>
              )}
            </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
