'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  ChevronsUpDown,
  Layers,
  Plus,
  Settings,
  ShieldCheck,
  Ticket,
  User,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { SittoHelpBubble } from '@/components/workspaces/WorkspacesOnboardingGuide';
import { redeemAnySittoInvite } from '@/lib/sitto-invite-redeem';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type {
  CompanyRoleDto,
  IamAccountWorkspaceContextDto,
} from '@/iam/iam-postgres.service';

export interface WorkspacesSwitcherBarProps {
  onWorkspaceChanged: (nextScope: string | null) => void;
  onOpenAccountSettings: (tab?: 'PROFILE' | 'SESSIONS' | 'INVITES' | 'WS_GENERAL' | 'WS_MEMBERS' | 'WS_TEAMS' | 'WS_TYPES' | 'WS_PLAN') => void;
  onProjectJoined?: (projectId: string) => void;
  onCloseMobileDrawer?: () => void;
  externalOpenJoinNonce?: number;
  refreshNonce?: number;
}

const ROLE_TAG: Record<CompanyRoleDto, string> = {
  ADMIN_CORP: 'Admin',
  LIDER_EQUIPO: 'Líder',
  COLABORADOR: 'Miembro',
  GUEST: 'Invitado',
};

export function WorkspacesSwitcherBar({
  onWorkspaceChanged,
  onOpenAccountSettings,
  onProjectJoined,
  onCloseMobileDrawer,
  externalOpenJoinNonce = 0,
  refreshNonce = 0,
}: WorkspacesSwitcherBarProps) {
  const [context, setContext] = useState<IamAccountWorkspaceContextDto | null>(null);
  const [scope, setScope] = useState<string>(() => getActiveWorkspaceScope() ?? 'ALL');
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [creating, setCreating] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (externalOpenJoinNonce > 0) {
      setJoinOpen(true);
      setJoinError(null);
      setOpen(false);
    }
  }, [externalOpenJoinNonce]);

  const loadContext = useCallback(async () => {
    try {
      const res = await workspacesFetch<{
        ok?: boolean;
        context?: IamAccountWorkspaceContextDto;
      }>('/api/v1/iam/account/context');
      if (res.data.context) {
        const ctx = res.data.context;
        setContext(ctx);
        const currentStored = getActiveWorkspaceScope();
        const storedIsValidOrg =
          currentStored &&
          currentStored !== 'ALL' &&
          currentStored !== 'PERSONAL' &&
          ctx.workspaces.some((w) => w.orgId === currentStored);

        if (
          !currentStored ||
          (currentStored !== 'ALL' && currentStored !== 'PERSONAL' && !storedIsValidOrg)
        ) {
          const prefScope =
            typeof ctx.preferences?.workspaceScope === 'string'
              ? ctx.preferences.workspaceScope
              : null;
          const initial =
            prefScope === 'ALL' || prefScope === 'PERSONAL'
              ? prefScope
              : prefScope && ctx.workspaces.some((w) => w.orgId === prefScope)
                ? prefScope
                : ctx.activeOrgId ?? 'ALL';
          setScope(initial);
          setActiveWorkspaceScope(initial);
        } else {
          setScope(currentStored);
        }
      }
    } catch {
      // Silencio si aún no hay sesión DB completa
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext, refreshNonce]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const handleSelectScope = async (next: string) => {
    setScope(next);
    setOpen(false);
    onCloseMobileDrawer?.();
    setActiveWorkspaceScope(next);
    onWorkspaceChanged(next === 'ALL' ? null : next);

    try {
      await workspacesFetch('/api/v1/iam/account/context', {
        method: 'PATCH',
        body: JSON.stringify({
          activeOrgId: next === 'ALL' || next === 'PERSONAL' ? null : next,
          preferences: { workspaceScope: next },
        }),
      });
    } catch {
      // Estado local ya aplicado
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) return;
    setCreating(true);
    try {
      const res = await workspacesFetch<{
        organization?: { orgId: string; legalName: string };
      }>('/api/v1/iam/organizations', {
        method: 'POST',
        body: JSON.stringify({
          legalName: newName.trim(),
          companyCode: newSlug.trim() || undefined,
        }),
      });
      const createdOrg = res.data.organization;
      setCreateOpen(false);
      setNewName('');
      setNewSlug('');
      emitSittoToast({
        nivel: 'success',
        titulo: 'Workspace creado',
        mensaje: createdOrg?.legalName ?? 'Nuevo espacio listo.',
      });
      await loadContext();
      if (createdOrg?.orgId) {
        await handleSelectScope(createdOrg.orgId);
      }
      onCloseMobileDrawer?.();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo crear el workspace',
        mensaje: err instanceof Error ? err.message : 'Verifica los datos ingresados.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleJoinWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoining(true);
    setJoinError(null);
    try {
      const outcome = await redeemAnySittoInvite(joinInput);
      setJoinOpen(false);
      setJoinInput('');
      emitSittoToast({
        nivel: 'success',
        titulo: outcome.kind === 'PROJECT' ? 'Unido al proyecto' : 'Unido al workspace',
        mensaje: outcome.message,
      });
      await loadContext();
      onWorkspaceChanged(outcome.orgId ?? null);
      onCloseMobileDrawer?.();
      if (outcome.kind === 'PROJECT' && outcome.projectId) {
        onProjectJoined?.(outcome.projectId);
      }
    } catch (err) {
      setJoinError(
        err instanceof Error
          ? err.message
          : 'No pudimos validar ese código o enlace de invitación.'
      );
    } finally {
      setJoining(false);
    }
  };

  const activeWs =
    scope !== 'ALL' && scope !== 'PERSONAL'
      ? context?.workspaces.find((w) => w.orgId === scope) ?? null
      : null;

  const displayTitle =
    scope === 'PERSONAL'
      ? 'Espacio Personal'
      : activeWs
      ? activeWs.legalName
      : 'Todos mis espacios';

  const displaySubtitle =
    scope === 'PERSONAL'
      ? `@${context?.account.handle ?? 'personal'}`
      : activeWs
      ? `${activeWs.companyCode} · ${ROLE_TAG[activeWs.roleInCompany]}`
      : `${context?.workspaces.length ?? 0} workspaces vinculados`;

  const pendingInvites = context?.pendingInvitesCount ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Cambiar de Workspace"
        aria-expanded={open}
        className="w-full px-2.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] transition-colors flex items-center justify-between gap-2 text-left cursor-pointer min-h-[40px]"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-[7px] bg-[#143D2E] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
            {scope === 'PERSONAL' ? (
              <User className="w-3.5 h-3.5" />
            ) : activeWs ? (
              activeWs.legalName.slice(0, 2).toUpperCase()
            ) : (
              <Layers className="w-3.5 h-3.5" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-[12px] font-semibold text-[var(--studio-ink)] truncate">
              {displayTitle}
            </span>
            <span className="block text-[10.5px] font-mono text-[var(--studio-muted)] truncate tabular-nums">
              {displaySubtitle}
            </span>
          </span>
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {pendingInvites > 0 && (
            <span
              title={`${pendingInvites} invitación(es) pendiente(s)`}
              className="px-1.5 py-0.5 rounded-full bg-[#6E8B14] text-white text-[10px] font-bold tabular-nums"
            >
              {pendingInvites}
            </span>
          )}
          <ChevronsUpDown className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-1.5 space-y-1">
          <div className="px-2 py-1 text-[10.5px] font-semibold text-[var(--studio-muted)] flex items-center justify-between gap-2">
            <span>Workspaces de Sitto ID</span>
            <SittoHelpBubble
              title="Cambiar o unirse a un Workspace"
              text="Aquí puedes alternar entre tu espacio personal, un workspace específico o unirte con un código o enlace recibido."
            />
          </div>

          <button
            type="button"
            onClick={() => void handleSelectScope('ALL')}
            className={`w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              scope === 'ALL'
                ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)] font-semibold'
                : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Layers className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
              <span className="truncate">Todos mis espacios</span>
            </span>
            {scope === 'ALL' && <Check className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />}
          </button>

          <button
            type="button"
            onClick={() => void handleSelectScope('PERSONAL')}
            className={`w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              scope === 'PERSONAL'
                ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)] font-semibold'
                : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <User className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
              <span className="truncate">Espacio Personal</span>
            </span>
            {scope === 'PERSONAL' && <Check className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />}
          </button>

          {(context?.workspaces ?? []).length > 0 && (
            <div className="pt-1 border-t border-[var(--studio-border)] max-h-48 overflow-y-auto space-y-0.5">
              {(context?.workspaces ?? []).map((ws) => {
                const selected = scope === ws.orgId;
                return (
                  <button
                    key={ws.orgId}
                    type="button"
                    onClick={() => void handleSelectScope(ws.orgId)}
                    className={`w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)] font-semibold'
                        : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Building2 className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                      <span className="min-w-0">
                        <span className="block truncate">{ws.legalName}</span>
                        <span className="block text-[10px] font-mono text-[var(--studio-muted)] truncate">
                          {ws.companyCode} · {ROLE_TAG[ws.roleInCompany]}
                        </span>
                      </span>
                    </span>
                    {selected && <Check className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="pt-1 border-t border-[var(--studio-border)] space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setJoinError(null);
                setJoinOpen(true);
              }}
              className="w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:bg-[var(--studio-elevated)] flex items-center gap-2 cursor-pointer"
            >
              <Ticket className="w-3.5 h-3.5 shrink-0" />
              <span>Unirme con código o enlace</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setCreateOpen(true);
              }}
              className="w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#6E8B14]" />
              <span>Crear nuevo workspace</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onCloseMobileDrawer?.();
                onOpenAccountSettings('WS_GENERAL');
              }}
              className="w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] flex items-center gap-2 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Ajustes y Configuración</span>
            </button>
            <Link
              href="/id"
              onClick={() => setOpen(false)}
              className="w-full px-2 py-1.5 rounded-[8px] text-left text-[12px] text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Centro Sitto ID</span>
              </span>
              {pendingInvites > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#6E8B14] text-white text-[10px] font-bold tabular-nums">
                  {pendingInvites}
                </span>
              )}
            </Link>
          </div>
        </div>
      )}

      {joinOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setJoinOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                  Unirme a un Proyecto o Workspace
                </h2>
                <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                  Pega el enlace completo de invitación o escribe el código (ej. PRJ-...).
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar modal de unión"
                onClick={() => setJoinOpen(false)}
                className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {joinError && (
              <div className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[12px] text-[#B42318] dark:text-rose-300">
                {joinError}
              </div>
            )}
            <form onSubmit={handleJoinWithCode} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                  Código o enlace de invitación *
                </label>
                <input
                  type="text"
                  required
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="https://.../workspaces?invite=PRJ-... o código"
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setJoinOpen(false)}
                  className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer min-h-[40px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={joining || !joinInput.trim()}
                  className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                >
                  {joining ? 'Uniéndote...' : 'Unirme ahora'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Nuevo Workspace
              </h2>
              <button
                type="button"
                aria-label="Cerrar modal de workspace"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWorkspace} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                  Nombre del Workspace *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Producto Paraguay S.A."
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                  Slug / URL corta (opcional)
                </label>
                <input
                  type="text"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  placeholder="producto-py"
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-mono text-[var(--studio-ink)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer min-h-[40px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                >
                  {creating ? 'Creando...' : 'Crear Workspace'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
