'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  Ticket,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import {
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from '@/components/workspaces/WorkspacesUiPrimitives';
import type {
  CompanyRoleDto,
  IamAccountWorkspaceContextDto,
  IamActiveSessionDto,
  IamAuditEntryDto,
  IamOrgInviteDto,
  IamOrgMemberDto,
  IamPendingOrgInviteDto,
} from '@/iam/iam-postgres.service';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type { OrgSubscriptionSummaryDto } from '@/modules/workspaces/workspaces-subscriptions-pg.service';

export type AccountSettingsTab =
  | 'PROFILE'
  | 'SESSIONS'
  | 'INVITES'
  | 'WS_GENERAL'
  | 'WS_MEMBERS'
  | 'WS_PLAN';

interface WorkspacesAccountSettingsPanelProps {
  initialTab?: AccountSettingsTab;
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
  onWorkspaceChanged,
}: WorkspacesAccountSettingsPanelProps) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const [tab, setTab] = useState<AccountSettingsTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<IamAccountWorkspaceContextDto | null>(null);
  const [sessions, setSessions] = useState<IamActiveSessionDto[]>([]);
  const [pendingInvites, setPendingInvites] = useState<IamPendingOrgInviteDto[]>([]);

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
  const [redeemCode, setRedeemCode] = useState('');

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
      const [ctxRes, sessRes, invRes] = await Promise.all([
        workspacesFetch<{ context: IamAccountWorkspaceContextDto }>('/api/v1/iam/account/context'),
        workspacesFetch<{ sessions: IamActiveSessionDto[] }>('/api/v1/iam/account/sessions'),
        workspacesFetch<{ invitations: IamPendingOrgInviteDto[] }>('/api/v1/iam/account/invitations'),
      ]);
      const ctx = ctxRes.data.context;
      setContext(ctx);
      setSessions(sessRes.data.sessions ?? []);
      setPendingInvites(invRes.data.invitations ?? []);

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

  const handleRedeemToken = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await workspacesFetch<{ orgId?: string; orgName?: string }>(
        '/api/v1/iam/account/invitations',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'REDEEM_TOKEN', token: redeemCode }),
        }
      );
      setRedeemCode('');
      emitSittoToast({
        nivel: 'success',
        titulo: 'Te uniste al workspace',
        mensaje: res.data.orgName ?? '',
      });
      if (res.data.orgId) setActiveWorkspaceScope(res.data.orgId);
      await loadAll();
      onWorkspaceChanged?.();
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Código de invitación inválido.',
      });
    }
  };

  if (loading && !context) {
    return <WorkspaceLoadingCard text="Cargando ajustes del Workspace..." />;
  }

  const canManageWorkspace = callerRole === 'ADMIN_CORP' || callerRole === 'LIDER_EQUIPO';
  const normalizedTab: 'WS_GENERAL' | 'WS_MEMBERS' | 'SITTO_ID' =
    tab === 'WS_MEMBERS' || tab === 'INVITES'
      ? 'WS_MEMBERS'
      : tab === 'PROFILE' || tab === 'SESSIONS' || tab === 'WS_PLAN'
        ? 'SITTO_ID'
        : 'WS_GENERAL';

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      <PlaneToolbarHeader
        title="Ajustes del Workspace"
        subtitle="Configuración general del espacio activo, miembros e invitaciones, y enlace directo a tu identidad Sitto ID."
        extraActions={
          <button
            type="button"
            onClick={() => void loadAll()}
            className="px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[12px] font-semibold text-[var(--studio-body)] flex items-center gap-1.5 cursor-pointer min-h-[40px]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        }
      />

      {mensaje && <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />}

      <div className="grid lg:grid-cols-[230px_1fr] gap-4 items-start">
        <aside className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2.5 space-y-1">
          {(
            [
              {
                id: 'WS_GENERAL' as const,
                label: 'General del Workspace',
                icon: <Building2 className="w-3.5 h-3.5" />,
              },
              {
                id: 'WS_MEMBERS' as const,
                label: `Miembros e Invitaciones${pendingInvites.length > 0 ? ` (${pendingInvites.length})` : ''}`,
                icon: <Users className="w-3.5 h-3.5" />,
              },
              {
                id: 'PROFILE' as const,
                label: 'Cuenta Sitto ID',
                icon: <ShieldCheck className="w-3.5 h-3.5" />,
              },
            ] as const
          ).map((item) => {
            const active =
              (item.id === 'WS_GENERAL' && normalizedTab === 'WS_GENERAL') ||
              (item.id === 'WS_MEMBERS' && normalizedTab === 'WS_MEMBERS') ||
              (item.id === 'PROFILE' && normalizedTab === 'SITTO_ID');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full px-2.5 py-2 rounded-[9px] text-left text-[12.5px] font-medium flex items-center gap-2 cursor-pointer transition-colors min-h-[40px] ${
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
          {normalizedTab === 'SITTO_ID' && (
            <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h2 className="sitto-h2 text-[var(--studio-ink)]">
                    Identidad Única Sitto ID
                  </h2>
                  <p className="text-[12.5px] text-[var(--studio-muted)]">
                    La gestión completa de tu perfil, contraseña, 2FA TOTP, sesiones, privacidad en 3 ejes y planes se centraliza en /id.
                  </p>
                </div>
                <Link
                  href="/id"
                  className="min-h-[38px] px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Abrir Centro Sitto ID</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12.5px]">
                <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--studio-muted)]">Cuenta activa</span>
                  <p className="font-bold text-[var(--studio-ink)] truncate">
                    {context?.account.fullName}
                  </p>
                  <p className="font-mono text-[11.5px] text-[var(--studio-body)] truncate">
                    @{context?.account.handle} · {context?.account.email}
                  </p>
                </div>

                <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--studio-muted)]">Seguridad y sesiones</span>
                  <p className="font-bold text-[var(--studio-ink)] tabular-nums">
                    {context?.account.mfaEnabled ? 'MFA TOTP Activo' : 'Sin 2FA TOTP'}
                  </p>
                  <p className="text-[11.5px] text-[var(--studio-body)] tabular-nums">
                    {sessions.length} sesión(es) activa(s)
                  </p>
                </div>

                <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--studio-muted)]">Accesos rápidos en /id</span>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <Link
                      href="/id?seccion=PROFILE"
                      className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)]"
                    >
                      Perfil
                    </Link>
                    <Link
                      href="/id?seccion=SECURITY"
                      className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)]"
                    >
                      2FA y Sesiones
                    </Link>
                    <Link
                      href="/id?seccion=SUBSCRIPTIONS"
                      className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)]"
                    >
                      Plan y Cobertura
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          )}

          {normalizedTab === 'WS_GENERAL' && (
            <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                  Configuración General del Workspace
                </h2>
                {(context?.workspaces.length ?? 0) > 1 && (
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
                    className="px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                  >
                    {context?.workspaces.map((w) => (
                      <option key={w.orgId} value={w.orgId}>
                        {w.legalName} ({w.companyCode})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {!currentOrg ? (
                <p className="text-[13px] text-[var(--studio-muted)]">
                  Aún no perteneces a un Workspace corporativo. Puedes crear uno desde el selector en la parte superior del menú lateral.
                </p>
              ) : (
                <form onSubmit={handleSaveWorkspaceGeneral} className="grid sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                      Nombre del Workspace
                    </label>
                    <input
                      type="text"
                      value={wsName}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsName(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                      Identificador / Slug
                    </label>
                    <input
                      type="text"
                      value={wsSlug}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsSlug(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                      Tamaño de Organización
                    </label>
                    <select
                      aria-label="Tamaño de organización"
                      value={wsSize}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsSize(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
                    >
                      <option value="1-10">1 – 10 personas (Microempresa)</option>
                      <option value="11-50">11 – 50 personas (Pequeña)</option>
                      <option value="51-200">51 – 200 personas (Mediana)</option>
                      <option value="200+">200+ personas (Corporativo)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                      Zona Horaria
                    </label>
                    <select
                      aria-label="Zona horaria del workspace"
                      value={wsTimezone}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsTimezone(e.target.value)}
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
                    >
                      <option value="America/Asuncion">America/Asuncion (PYT UTC-3)</option>
                      <option value="America/Argentina/Buenos_Aires">America/Buenos_Aires</option>
                      <option value="America/Sao_Paulo">America/Sao_Paulo</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                      RUC / Identificación Fiscal (opcional)
                    </label>
                    <input
                      type="text"
                      value={wsTaxId}
                      disabled={callerRole !== 'ADMIN_CORP'}
                      onChange={(e) => setWsTaxId(e.target.value)}
                      placeholder="80012345-6"
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center justify-between pt-2">
                    <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                      Tu rol: <strong className="text-[var(--studio-ink)]">{ROLE_LABELS[currentOrg.roleInCompany]}</strong> · {currentOrg.memberCount ?? members.length} miembros activos
                    </span>
                    {callerRole === 'ADMIN_CORP' && (
                      <button
                        type="submit"
                        disabled={savingWs}
                        className="px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                      >
                        {savingWs ? 'Guardando...' : 'Guardar configuración'}
                      </button>
                    )}
                  </div>
                </form>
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
                      placeholder="Pegar código de invitación (SITTO-XXXX-XXXX-XXXX)"
                      className="w-full pl-9 pr-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[12.5px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                  >
                    Canjear código
                  </button>
                </form>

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

              <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                  Miembros e Invitaciones ({members.length})
                </h2>
                {currentOrg && (
                  <span className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                    {currentOrg.legalName} ({currentOrg.companyCode})
                  </span>
                )}
              </div>

              {canManageWorkspace && currentOrg && (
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
                      className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="Rol inicial del miembro"
                        value={addRole}
                        onChange={(e) => setAddRole(e.target.value as CompanyRoleDto)}
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                      >
                        {callerRole === 'ADMIN_CORP' && (
                          <option value="ADMIN_CORP">Administrador</option>
                        )}
                        <option value="LIDER_EQUIPO">Líder de Equipo</option>
                        <option value="COLABORADOR">Miembro</option>
                        <option value="GUEST">Invitado (Guest)</option>
                      </select>
                      <input
                        type="text"
                        value={addTeam}
                        onChange={(e) => setAddTeam(e.target.value)}
                        placeholder="Equipo"
                        className="px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                      />
                    </div>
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
                      className="w-full px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] min-h-[40px]"
                    />
                    <select
                      aria-label="Rol de la invitación"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as CompanyRoleDto)}
                      className="w-full px-2.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[40px]"
                    >
                      {callerRole === 'ADMIN_CORP' && (
                        <option value="ADMIN_CORP">Administrador</option>
                      )}
                      <option value="LIDER_EQUIPO">Líder de Equipo</option>
                      <option value="COLABORADOR">Miembro</option>
                      <option value="GUEST">Invitado (Guest)</option>
                    </select>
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

              <div className="space-y-2">
                {members.map((m) => (
                  <div
                    key={m.sittoAccountId}
                    className="p-3 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                        {m.fullName}{' '}
                        <span className="font-mono text-[11.5px] font-normal text-[var(--studio-muted)]">
                          @{m.handle}
                        </span>
                      </p>
                      <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                        {m.email} · {m.teamName}
                      </p>
                    </div>
                    {canManageWorkspace ? (
                      <select
                        aria-label={`Rol de ${m.fullName}`}
                        value={m.companyRole}
                        onChange={(e) =>
                          void handleUpdateMemberRole(
                            m.sittoAccountId,
                            e.target.value as CompanyRoleDto
                          )
                        }
                        className="px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] min-h-[36px]"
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
                  </div>
                ))}
              </div>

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
                  Bitácora de auditoría: {auditLog.length} eventos registrados en `iam_org_audit_log`.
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
