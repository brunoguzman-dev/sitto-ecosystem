'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import type {
  IamAuditEntryDto,
  IamCompanySummaryDto,
  IamOrgInviteDto,
  IamOrgMemberDto,
} from '@/iam/iam-postgres.service';

type CompanyRole = 'ADMIN_CORP' | 'LIDER_EQUIPO' | 'COLABORADOR' | 'GUEST';

const ROLE_LABELS: Record<CompanyRole, string> = {
  ADMIN_CORP: 'Administrador Corporativo',
  LIDER_EQUIPO: 'Líder de Equipo',
  COLABORADOR: 'Colaborador',
  GUEST: 'Invitado (Guest)',
};

const ROLE_BADGE_CLASSES: Record<CompanyRole, string> = {
  ADMIN_CORP:
    'bg-[#0E1210] dark:bg-[#B4D927] text-white dark:text-zinc-950 border-[#0E1210] dark:border-[#B4D927]',
  LIDER_EQUIPO:
    'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#243016] dark:text-[#CBE766] border-[#96B828] dark:border-[#6E8B14]/50',
  COLABORADOR:
    'bg-[var(--studio-elevated)] text-[var(--studio-body)] border-[var(--studio-border)]',
  GUEST:
    'bg-[var(--studio-surface)] text-[var(--studio-muted)] border-[var(--studio-border)]',
};

interface SessionSnapshot {
  account: {
    sittoAccountId: string;
    handle: string;
    fullName: string;
    email: string;
    mfaEnabled?: boolean;
    lastLoginAt?: string | null;
  };
  companies: IamCompanySummaryDto[];
  activeSessionsCount: number;
  recentSecurityEvents: Array<{
    eventId: string;
    eventType: string;
    ipAddress: string | null;
    createdAt: string;
  }>;
}

export function SittoIdCompanyRolesPanel({
  fallbackUsername,
}: {
  fallbackUsername: string;
}) {
  const [loading, setLoading] = useState(true);
  const [dbConnected, setDbConnected] = useState(false);
  const [sessionData, setSessionData] = useState<SessionSnapshot | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [callerRole, setCallerRole] = useState<CompanyRole | null>(null);
  const [members, setMembers] = useState<IamOrgMemberDto[]>([]);
  const [invites, setInvites] = useState<IamOrgInviteDto[]>([]);
  const [auditLog, setAuditLog] = useState<IamAuditEntryDto[]>([]);

  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgTaxId, setNewOrgTaxId] = useState('');
  const [newOrgSector, setNewOrgSector] = useState('SERVICIOS');

  const [addIdent, setAddIdent] = useState('');
  const [addRole, setAddRole] = useState<CompanyRole>('COLABORADOR');
  const [addTeam, setAddTeam] = useState('Operaciones');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('COLABORADOR');
  const [inviteTeam, setInviteTeam] = useState('Equipo Principal');
  const [lastPlainToken, setLastPlainToken] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; msg: string } | null>(
    null
  );

  const loadOrgDetails = useCallback(async (companyCode: string) => {
    if (!companyCode) {
      setMembers([]);
      setInvites([]);
      setAuditLog([]);
      setCallerRole(null);
      return;
    }
    const res = await fetch(
      `/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(companyCode)}`,
      { cache: 'no-store' }
    );
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      callerRole?: CompanyRole | null;
      members?: IamOrgMemberDto[];
      invites?: IamOrgInviteDto[];
      auditLog?: IamAuditEntryDto[];
      error?: string;
    };
    if (res.ok && json.ok) {
      setCallerRole(json.callerRole ?? null);
      setMembers(json.members ?? []);
      setInvites(json.invites ?? []);
      setAuditLog(json.auditLog ?? []);
    }
  }, []);

  const refreshAll = useCallback(
    async (preferredCode?: string) => {
      setLoading(true);
      try {
        if (
          typeof window !== 'undefined' &&
          window.sessionStorage.getItem('sitto_logged_out') === '1'
        ) {
          setDbConnected(false);
          setSessionData(null);
          return;
        }
        const res = await fetch('/api/v1/iam/session?silent=1', { cache: 'no-store' });
        const json = (await res.json().catch(() => ({}))) as SessionSnapshot & {
          ok?: boolean;
        };
        if (!res.ok || !json.ok || !json.account) {
          setDbConnected(false);
          setSessionData(null);
          return;
        }
        setDbConnected(true);
        setSessionData(json);
        const targetCode =
          preferredCode ||
          (selectedCode && json.companies.some((c) => c.companyCode === selectedCode)
            ? selectedCode
            : json.companies[0]?.companyCode ?? '');
        setSelectedCode(targetCode);
        if (targetCode) {
          await loadOrgDetails(targetCode);
        }
      } catch {
        setDbConnected(false);
      } finally {
        setLoading(false);
      }
    },
    [loadOrgDetails, selectedCode]
  );

  useEffect(() => {
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canManageRoles = callerRole === 'ADMIN_CORP' || callerRole === 'LIDER_EQUIPO';
  const currentOrg = sessionData?.companies.find((c) => c.companyCode === selectedCode);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/v1/iam/organizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legalName: newOrgName,
          taxId: newOrgTaxId || undefined,
          sectorPy: newOrgSector,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        organization?: IamCompanySummaryDto;
      };
      if (!res.ok || !json.ok || !json.organization) {
        setFeedback({ tipo: 'err', msg: json.error ?? 'No se pudo crear la empresa.' });
        return;
      }
      setNewOrgName('');
      setNewOrgTaxId('');
      setNewOrgOpen(false);
      setFeedback({
        tipo: 'ok',
        msg: `Empresa "${json.organization.legalName}" creada y vinculada a tu Sitto ID como Administrador.`,
      });
      await refreshAll(json.organization.companyCode);
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCode) return;
    setFeedback(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/v1/iam/organizations/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADD_MEMBER',
          companyCode: selectedCode,
          identifier: addIdent,
          companyRole: addRole,
          teamName: addTeam,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        member?: IamOrgMemberDto;
      };
      if (!res.ok || !json.ok || !json.member) {
        setFeedback({ tipo: 'err', msg: json.error ?? 'No se pudo vincular el miembro.' });
        return;
      }
      setAddIdent('');
      setFeedback({
        tipo: 'ok',
        msg: `@${json.member.handle} incorporado con rol ${ROLE_LABELS[json.member.companyRole]}.`,
      });
      await loadOrgDetails(selectedCode);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRoleOrStatusChange = async (
    member: IamOrgMemberDto,
    patch: { companyRole?: CompanyRole; status?: 'ACTIVE' | 'SUSPENDED' }
  ) => {
    if (!selectedCode) return;
    setFeedback(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/v1/iam/organizations/members', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyCode: selectedCode,
          targetAccountId: member.sittoAccountId,
          ...patch,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        member?: IamOrgMemberDto;
      };
      if (!res.ok || !json.ok) {
        setFeedback({ tipo: 'err', msg: json.error ?? 'No se pudo actualizar el miembro.' });
        return;
      }
      setFeedback({
        tipo: 'ok',
        msg: `Actualizado @${member.handle} (${
          patch.companyRole ? ROLE_LABELS[patch.companyRole] : patch.status === 'ACTIVE' ? 'Activo' : 'Suspendido'
        }).`,
      });
      await loadOrgDetails(selectedCode);
    } finally {
      setBusyAction(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!selectedCode) return;
    setFeedback(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/v1/iam/organizations/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_INVITE',
          companyCode: selectedCode,
          companyRole: inviteRole,
          teamName: inviteTeam,
          maxUses: 5,
          ttlHours: 72,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        plainInviteToken?: string;
      };
      if (!res.ok || !json.ok || !json.plainInviteToken) {
        setFeedback({ tipo: 'err', msg: json.error ?? 'No se pudo emitir la invitación.' });
        return;
      }
      setLastPlainToken(json.plainInviteToken);
      setFeedback({
        tipo: 'ok',
        msg: `Token generado para rol ${ROLE_LABELS[inviteRole]}. Copialo ahora.`,
      });
      await loadOrgDetails(selectedCode);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!selectedCode) return;
    setBusyAction(true);
    try {
      await fetch(
        `/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(
          selectedCode
        )}&inviteId=${encodeURIComponent(inviteId)}`,
        { method: 'DELETE' }
      );
      await loadOrgDetails(selectedCode);
    } finally {
      setBusyAction(false);
    }
  };

  if (loading) {
    return (
      <div className="p-4 rounded-[14px] border border-[#E4E2DD] bg-[#FAF9F6] text-[12px] text-stone-500 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Verificando relaciones de empresa y seguridad Sitto ID...</span>
      </div>
    );
  }

  if (!dbConnected || !sessionData) {
    return (
      <div className="p-4 rounded-[14px] border border-[#E4E2DD] bg-[#FAF9F6] space-y-2 text-[12px]">
        <div className="flex items-center gap-2 font-bold text-stone-800">
          <ShieldCheck className="w-4 h-4 text-[#6E8B14]" />
          <span>Directorio de Empresas y Roles Sitto ID</span>
        </div>
        <p className="text-stone-600 leading-relaxed">
          La cuenta local <span className="font-semibold">@{fallbackUsername}</span> aún no tiene una sesión activa en PostgreSQL. Iniciá sesión o registrá una nueva credencial en Sitto ID para administrar miembros, invitaciones y auditoría persistente.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Cabecera de Empresas Vinculadas */}
      <div className="p-4 rounded-[16px] border border-[#E4E2DD] bg-[#FAF9F6] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#6E8B14]" />
            <h4 className="text-[14px] font-bold text-stone-900">
              Empresas y Roles vinculados a tu Sitto ID
            </h4>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshAll(selectedCode)}
              className="p-1.5 rounded-[8px] border border-[#DEDBD4] bg-white hover:bg-stone-50 text-stone-600 cursor-pointer"
              title="Actualizar desde PostgreSQL"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setNewOrgOpen((v) => !v)}
              className="px-3 py-1.5 rounded-[9px] bg-[#0E1210] hover:bg-[#243016] text-white text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nueva empresa</span>
            </button>
          </div>
        </div>

        {newOrgOpen && (
          <form
            onSubmit={handleCreateOrg}
            className="p-3.5 rounded-[12px] bg-white border border-[#D8E99D] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-5">
              <label className="block text-[10.5px] font-bold uppercase text-stone-500 mb-1">
                Razón Social
              </label>
              <input
                type="text"
                required
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="Ej. Café del Centro S.R.L."
                className="w-full px-2.5 py-1.5 rounded-[8px] border border-[#DEDBD4] text-[12px]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[10.5px] font-bold uppercase text-stone-500 mb-1">
                RUC (opcional)
              </label>
              <input
                type="text"
                value={newOrgTaxId}
                onChange={(e) => setNewOrgTaxId(e.target.value)}
                placeholder="80012345-6"
                className="w-full px-2.5 py-1.5 rounded-[8px] border border-[#DEDBD4] text-[12px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10.5px] font-bold uppercase text-stone-500 mb-1">
                Rubro PY
              </label>
              <select
                value={newOrgSector}
                onChange={(e) => setNewOrgSector(e.target.value)}
                className="w-full px-2 py-1.5 rounded-[8px] border border-[#DEDBD4] text-[12px] bg-white"
              >
                <option value="SERVICIOS">Servicios</option>
                <option value="COMERCIO">Comercio</option>
                <option value="GASTRONOMIA">Gastronomía</option>
                <option value="INDUSTRIA">Industria</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busyAction}
                className="w-full py-1.5 px-3 rounded-[8px] bg-[#6E8B14] text-white text-[12px] font-bold cursor-pointer disabled:opacity-50"
              >
                Crear
              </button>
            </div>
          </form>
        )}

        {sessionData.companies.length === 0 ? (
          <p className="text-[12px] text-stone-500">
            Tu Sitto ID aún no integra ninguna empresa. Creá una nueva arriba o pedí un token de invitación.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {sessionData.companies.map((c) => {
              const active = c.companyCode === selectedCode;
              return (
                <button
                  key={c.orgId}
                  type="button"
                  onClick={() => {
                    setSelectedCode(c.companyCode);
                    void loadOrgDetails(c.companyCode);
                  }}
                  className={`px-3 py-2 rounded-[10px] border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--studio-surface)] border-[#6E8B14] dark:border-[#B4D927] shadow-sm'
                      : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] hover:border-[var(--studio-border-strong)]'
                  }`}
                >
                  <span className="block text-[12.5px] font-bold text-[var(--studio-ink)]">
                    {c.legalName}
                  </span>
                  <span className="block text-[10.5px] text-[var(--studio-muted)] font-mono">
                    {c.companyCode} · {ROLE_LABELS[c.roleInCompany]}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-[11px] border text-[12px] font-medium flex items-center gap-2 ${
            feedback.tipo === 'ok'
              ? 'bg-[#EEF5D3] dark:bg-[#B4D927]/15 border-[#C5D87F] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]'
              : 'bg-red-50 dark:bg-rose-950/50 border-red-200 dark:border-rose-500/40 text-red-700 dark:text-rose-200'
          }`}
        >
          {feedback.tipo === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#5A7500]" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Gestión de Miembros y Roles de la Empresa seleccionada */}
      {currentOrg && (
        <div className="p-4 rounded-[16px] border border-[#E4E2DD] bg-white space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h5 className="text-[13.5px] font-bold text-stone-900">
                Miembros y Roles · {currentOrg.legalName}
              </h5>
              <p className="text-[11px] text-stone-500">
                {members.length} integrante(s) vinculado(s) · Tu rol:{' '}
                <strong className="text-stone-800">
                  {callerRole ? ROLE_LABELS[callerRole] : 'Colaborador'}
                </strong>
              </p>
            </div>
            {currentOrg.taxId && (
              <span className="px-2.5 py-1 rounded-[7px] bg-[#F4F2ED] font-mono text-[11px] text-stone-700">
                RUC {currentOrg.taxId}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {members.map((m) => {
              const isSelf = m.sittoAccountId === sessionData.account.sittoAccountId;
              const canEditTarget =
                canManageRoles &&
                !(callerRole === 'LIDER_EQUIPO' && m.companyRole === 'ADMIN_CORP');

              return (
                <div
                  key={m.sittoAccountId}
                  className="p-3 rounded-[11px] border border-[#E4E2DD] bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-bold text-stone-900">
                        {m.fullName}
                      </span>
                      <span className="font-mono text-[11px] text-stone-500">
                        @{m.handle}
                      </span>
                      {isSelf && (
                        <span className="px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 text-[9.5px] font-bold">
                          TÚ
                        </span>
                      )}
                      {m.status === 'SUSPENDED' && (
                        <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[9.5px] font-bold">
                          SUSPENDIDO
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-stone-500 truncate">
                      {m.email} · Equipo: {m.teamName}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {canEditTarget ? (
                      <>
                        <select
                          aria-label={`Rol de @${m.handle}`}
                          disabled={busyAction}
                          value={m.companyRole}
                          onChange={(e) =>
                            void handleRoleOrStatusChange(m, {
                              companyRole: e.target.value as CompanyRole,
                            })
                          }
                          className="px-2.5 py-1 rounded-[8px] border border-[#DEDBD4] bg-white text-[11.5px] font-semibold text-stone-800 cursor-pointer"
                        >
                          {callerRole === 'ADMIN_CORP' && (
                            <option value="ADMIN_CORP">Admin Corporativo</option>
                          )}
                          <option value="LIDER_EQUIPO">Líder de Equipo</option>
                          <option value="COLABORADOR">Colaborador</option>
                          <option value="GUEST">Invitado (Guest)</option>
                        </select>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            void handleRoleOrStatusChange(m, {
                              status: m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                            })
                          }
                          title={
                            m.status === 'ACTIVE'
                              ? 'Suspender acceso a esta empresa'
                              : 'Reactivar acceso'
                          }
                          className={`p-1.5 rounded-[8px] border text-[11px] cursor-pointer ${
                            m.status === 'ACTIVE'
                              ? 'border-[#DEDBD4] bg-white text-stone-600 hover:border-red-300 hover:text-red-700'
                              : 'border-[#96B828] bg-[#EEF5D3] text-[#243016]'
                          }`}
                        >
                          {m.status === 'ACTIVE' ? (
                            <UserX className="w-3.5 h-3.5" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    ) : (
                      <span
                        className={`px-2.5 py-1 rounded-[8px] border text-[11px] font-bold ${
                          ROLE_BADGE_CLASSES[m.companyRole]
                        }`}
                      >
                        {ROLE_LABELS[m.companyRole]}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {canManageRoles && (
            <div className="pt-3 border-t border-[#EAE8E2] grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Vincular por @handle o correo */}
              <form
                onSubmit={handleAddMember}
                className="p-3 rounded-[12px] bg-[#FAF9F6] border border-[#E4E2DD] space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-stone-900">
                  <UserPlus className="w-3.5 h-3.5 text-[#6E8B14]" />
                  <span>Vincular integrante existente (@handle)</span>
                </div>
                <input
                  type="text"
                  required
                  value={addIdent}
                  onChange={(e) => setAddIdent(e.target.value)}
                  placeholder="@usuario o correo@empresa.com.py"
                  className="w-full px-2.5 py-1.5 rounded-[8px] border border-[#DEDBD4] bg-white text-[12px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={addRole}
                    onChange={(e) => setAddRole(e.target.value as CompanyRole)}
                    className="px-2 py-1.5 rounded-[8px] border border-[#DEDBD4] bg-white text-[11.5px]"
                  >
                    {callerRole === 'ADMIN_CORP' && (
                      <option value="ADMIN_CORP">Admin Corp</option>
                    )}
                    <option value="LIDER_EQUIPO">Líder</option>
                    <option value="COLABORADOR">Colaborador</option>
                    <option value="GUEST">Invitado (Guest)</option>
                  </select>
                  <input
                    type="text"
                    value={addTeam}
                    onChange={(e) => setAddTeam(e.target.value)}
                    placeholder="Equipo"
                    className="px-2.5 py-1.5 rounded-[8px] border border-[#DEDBD4] bg-white text-[11.5px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="w-full py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                >
                  Vincular a empresa
                </button>
              </form>

              {/* Generar token de invitación SHA-256 */}
              <div className="p-3 rounded-[12px] bg-[#FAF9F6] border border-[#E4E2DD] space-y-2.5">
                <div className="flex items-center gap-1.5 text-[12px] font-bold text-stone-900">
                  <KeyRound className="w-3.5 h-3.5 text-[#6E8B14]" />
                  <span>Emitir Token de Invitación (72h)</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as CompanyRole)}
                    className="px-2 py-1.5 rounded-[8px] border border-[#DEDBD4] bg-white text-[11.5px]"
                  >
                    {callerRole === 'ADMIN_CORP' && (
                      <option value="ADMIN_CORP">Admin Corp</option>
                    )}
                    <option value="LIDER_EQUIPO">Líder</option>
                    <option value="COLABORADOR">Colaborador</option>
                    <option value="GUEST">Invitado (Guest)</option>
                  </select>
                  <input
                    type="text"
                    value={inviteTeam}
                    onChange={(e) => setInviteTeam(e.target.value)}
                    placeholder="Equipo destino"
                    className="px-2.5 py-1.5 rounded-[8px] border border-[#DEDBD4] bg-white text-[11.5px]"
                  />
                </div>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleGenerateInvite()}
                  className="w-full py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                >
                  Generar Token Seguro
                </button>
                {lastPlainToken && (
                  <div className="p-2 rounded-[8px] bg-[#ECF4CE] border border-[#96B828] flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#243016] truncate">
                      {lastPlainToken}
                    </span>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard?.writeText(lastPlainToken)}
                      className="p-1 text-[#243016] hover:bg-white/60 rounded cursor-pointer"
                      title="Copiar token"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {canManageRoles && invites.some((i) => i.status === 'PENDING') && (
            <div className="pt-2 border-t border-[#EAE8E2] space-y-1.5">
              <p className="text-[11px] font-bold uppercase text-stone-500">
                Invitaciones activas
              </p>
              <div className="space-y-1">
                {invites
                  .filter((i) => i.status === 'PENDING')
                  .slice(0, 4)
                  .map((inv) => (
                    <div
                      key={inv.inviteId}
                      className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-[8px] bg-[#FAF9F6] border border-[#E4E2DD]"
                    >
                      <span className="font-mono text-stone-700">
                        {inv.tokenHint} · {ROLE_LABELS[inv.presetRole]} ({inv.currentUses}/{inv.maxUses})
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleRevokeInvite(inv.inviteId)}
                        className="text-red-600 font-semibold hover:underline cursor-pointer"
                      >
                        Revocar
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Seguridad y Auditoría reciente */}
      <div className="p-3.5 rounded-[14px] border border-[#E4E2DD] bg-[#FAF9F6] space-y-2 text-[11.5px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-stone-800 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#6E8B14]" />
            Seguridad Industrial Sitto ID
          </span>
          <span className="text-stone-500">
            Sesiones activas: <strong className="text-stone-800">{sessionData.activeSessionsCount}</strong> · Bloqueo automático: 5 intentos · KDF PBKDF2-120k
          </span>
        </div>
        {(auditLog.length > 0 || sessionData.recentSecurityEvents.length > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {sessionData.recentSecurityEvents.slice(0, 3).map((ev) => (
              <div
                key={ev.eventId}
                className="px-2.5 py-1.5 rounded-[8px] bg-white border border-[#E4E2DD] flex items-center justify-between gap-2 text-[10.5px]"
              >
                <span className="font-mono font-semibold text-stone-700">{ev.eventType}</span>
                <span className="text-stone-400">
                  {new Date(ev.createdAt).toLocaleString('es-PY')}
                </span>
              </div>
            ))}
            {auditLog.slice(0, 3).map((ev) => (
              <div
                key={`org-${ev.eventId}`}
                className="px-2.5 py-1.5 rounded-[8px] bg-white border border-[#E4E2DD] flex items-center justify-between gap-2 text-[10.5px]"
              >
                <span className="font-mono font-semibold text-stone-700">
                  {ev.action}
                  {ev.targetHandle ? ` (@${ev.targetHandle})` : ''}
                </span>
                <span className="text-stone-400">
                  {new Date(ev.createdAt).toLocaleString('es-PY')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
