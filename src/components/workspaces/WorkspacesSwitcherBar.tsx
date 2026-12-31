'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronsUpDown,
  ImagePlus,
  Layers,
  Plus,
  Ticket,
  X,
} from 'lucide-react';
import { SittoColorPicker } from '@/components/common/SittoColorPicker';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { compressAvatarToDataUrl } from '@/lib/client-media-compress';
import { redeemAnySittoInvite } from '@/lib/sitto-invite-redeem';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type { IamAccountWorkspaceContextDto } from '@/iam/iam-postgres.service';

export const WORKSPACE_BRAND_COLORS = [
  '#6E8B14',
  '#143D2E',
  '#0EA5E9',
  '#D97706',
  '#7C3AED',
  '#E11D48',
] as const;

export interface WorkspacesSwitcherBarProps {
  activeScope?: string | null;
  initialContext?: IamAccountWorkspaceContextDto | null;
  onWorkspaceChanged: (nextScope: string | null) => void;
  onOpenAccountSettings?: (
    tab?:
      | 'PROFILE'
      | 'SESSIONS'
      | 'INVITES'
      | 'WS_GENERAL'
      | 'WS_MEMBERS'
      | 'WS_PROJECTS'
      | 'WS_INVITES'
      | 'WS_TEAMS'
      | 'WS_TYPES'
      | 'SECURITY_PRIVACY'
      | 'WS_PLAN'
  ) => void;
  onProjectJoined?: (projectId: string) => void;
  onCloseMobileDrawer?: () => void;
  externalOpenJoinNonce?: number;
  refreshNonce?: number;
}

function WorkspaceIdentityBadge({
  name,
  brandColor,
  logoUrl,
}: {
  name: string;
  brandColor?: string | null;
  logoUrl?: string | null;
}) {
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [logoUrl]);

  const bg =
    brandColor && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(brandColor.trim())
      ? brandColor.trim()
      : '#6E8B14';

  const cleanLogo = typeof logoUrl === 'string' ? logoUrl.trim() : '';
  if (cleanLogo && !imgErr) {
    return (
      <span className="w-7 h-7 rounded-[7px] overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] shrink-0 inline-flex items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={cleanLogo}
          alt={name}
          onError={() => setImgErr(true)}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      className="w-7 h-7 rounded-[7px] text-white text-[11px] font-bold flex items-center justify-center shrink-0"
      style={{ backgroundColor: bg }}
    >
      {name ? name.slice(0, 2).toUpperCase() : <Layers className="w-3.5 h-3.5" />}
    </span>
  );
}

export function WorkspacesSwitcherBar({
  activeScope,
  initialContext,
  onWorkspaceChanged,
  onProjectJoined,
  onCloseMobileDrawer,
  externalOpenJoinNonce = 0,
  refreshNonce = 0,
}: WorkspacesSwitcherBarProps) {
  const [context, setContext] = useState<IamAccountWorkspaceContextDto | null>(
    () => initialContext ?? null
  );
  const [scope, setScope] = useState<string>(() => activeScope ?? getActiveWorkspaceScope() ?? '');
  const hydratedInitialCtxRef = useRef(Boolean(initialContext));

  useEffect(() => {
    if (initialContext) {
      setContext(initialContext);
      hydratedInitialCtxRef.current = true;
    }
  }, [initialContext]);

  useEffect(() => {
    if (activeScope !== undefined && activeScope !== null && activeScope !== scope) {
      setScope(activeScope);
    }
  }, [activeScope, scope]);
  const [open, setOpen] = useState(false);

  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [actionTab, setActionTab] = useState<'CREATE' | 'JOIN'>('CREATE');

  // Form: Crear Workspace
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newColor, setNewColor] = useState<string>(WORKSPACE_BRAND_COLORS[0]);
  const [newLogoUrl, setNewLogoUrl] = useState<string>('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Form: Unirme con código o enlace
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const onWorkspaceChangedRef = useRef(onWorkspaceChanged);
  onWorkspaceChangedRef.current = onWorkspaceChanged;

  useEffect(() => {
    if (externalOpenJoinNonce > 0) {
      setActionTab('JOIN');
      setJoinError(null);
      setCreateError(null);
      setActionModalOpen(true);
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
        const storedValid =
          currentStored && ctx.workspaces.some((w) => w.orgId === currentStored);

        if (storedValid) {
          setScope(currentStored);
        } else if (ctx.workspaces.length > 0) {
          const prefScope =
            typeof ctx.preferences?.workspaceScope === 'string'
              ? ctx.preferences.workspaceScope
              : null;
          const fallbackOrg =
            (prefScope && ctx.workspaces.find((w) => w.orgId === prefScope)?.orgId) ||
            (ctx.activeOrgId &&
              ctx.workspaces.find((w) => w.orgId === ctx.activeOrgId)?.orgId) ||
            ctx.workspaces[0].orgId;
          if (fallbackOrg !== currentStored) {
            setActiveWorkspaceScope(fallbackOrg);
            onWorkspaceChangedRef.current(fallbackOrg);
          }
          setScope(fallbackOrg);
        } else {
          setScope('');
        }
      }
    } catch {
      // Silencio si aún no hay sesión DB completa
    }
  }, []);

  useEffect(() => {
    if (refreshNonce === 0 && hydratedInitialCtxRef.current) {
      hydratedInitialCtxRef.current = false;
      return;
    }
    void loadContext();
  }, [loadContext, refreshNonce]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const handleSelectWorkspace = async (orgId: string) => {
    const changed = orgId !== scope;
    const targetWs = context?.workspaces.find((w) => w.orgId === orgId);
    setScope(orgId);
    setOpen(false);
    onCloseMobileDrawer?.();
    setActiveWorkspaceScope(orgId);
    onWorkspaceChanged(orgId);
    if (changed) {
      emitSittoToast({
        nivel: 'info',
        titulo: 'Workspace cambiado',
        mensaje: targetWs ? targetWs.legalName : 'Espacio actualizado',
      });
    }

    try {
      await workspacesFetch('/api/v1/iam/account/context', {
        method: 'PATCH',
        body: JSON.stringify({
          activeOrgId: orgId,
          preferences: { workspaceScope: orgId },
        }),
      });
    } catch {
      // Estado local ya aplicado
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    setCreateError(null);
    try {
      const compact = await compressAvatarToDataUrl(file);
      setNewLogoUrl(compact);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'No se pudo procesar el logo.'
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) {
      setCreateError('Ingresa al menos 2 caracteres para el nombre.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await workspacesFetch<{
        organization?: { orgId: string; legalName: string };
      }>('/api/v1/iam/organizations', {
        method: 'POST',
        body: JSON.stringify({
          legalName: newName.trim(),
          companyCode: newSlug.trim() || undefined,
          brandColor: newColor,
          logoUrl: newLogoUrl || undefined,
        }),
      });
      const createdOrg = res.data.organization;
      setActionModalOpen(false);
      setNewName('');
      setNewSlug('');
      setNewLogoUrl('');
      emitSittoToast({
        nivel: 'success',
        titulo: 'Workspace creado',
        mensaje: createdOrg?.legalName ?? 'Nuevo espacio listo.',
      });
      await loadContext();
      if (createdOrg?.orgId) {
        await handleSelectWorkspace(createdOrg.orgId);
      }
      onCloseMobileDrawer?.();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'No se pudo crear el workspace.'
      );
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
      setActionModalOpen(false);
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

  const workspaces = context?.workspaces ?? [];
  const activeWs =
    workspaces.find((w) => w.orgId === scope) ?? workspaces[0] ?? null;
  const maxWorkspacesBeta = 2;
  const workspaceLimitReached = workspaces.length >= maxWorkspacesBeta;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Seleccionar Workspace"
        aria-expanded={open}
        className="w-full px-2.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] transition-colors flex items-center justify-between gap-2 text-left cursor-pointer min-h-[42px]"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <WorkspaceIdentityBadge
            name={activeWs?.legalName ?? 'Sitto'}
            brandColor={activeWs?.brandColor}
            logoUrl={activeWs?.logoUrl}
          />
          <span className="min-w-0">
            <span className="block text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
              {activeWs ? activeWs.legalName : 'Mis Workspaces'}
            </span>
          </span>
        </span>
        <ChevronsUpDown className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-1.5 space-y-1">
          {workspaces.length > 0 ? (
            <div className="max-h-56 overflow-y-auto space-y-0.5">
              {workspaces.map((ws) => {
                const selected = activeWs?.orgId === ws.orgId;
                return (
                  <button
                    key={ws.orgId}
                    type="button"
                    onClick={() => void handleSelectWorkspace(ws.orgId)}
                    className={`w-full px-2 py-2 rounded-[9px] text-left text-[12.5px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)] font-semibold'
                        : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <WorkspaceIdentityBadge
                        name={ws.legalName}
                        brandColor={ws.brandColor}
                        logoUrl={ws.logoUrl}
                      />
                      <span className="truncate">{ws.legalName}</span>
                    </span>
                    {selected && (
                      <Check className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#CBE766] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-2.5 py-2 text-[11.5px] text-[var(--studio-muted)]">
              Aún no tenés workspaces registrados.
            </p>
          )}

          <div className="pt-1 border-t border-[var(--studio-border)] space-y-1">
            <div className="px-2.5 pt-1 flex items-center justify-between text-[10.5px] font-semibold text-[var(--studio-muted)] tabular-nums">
              <span>Cupo Beta</span>
              <span>
                {workspaces.length} / {maxWorkspacesBeta} workspaces
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setActionTab(workspaceLimitReached ? 'JOIN' : 'CREATE');
                setCreateError(null);
                setJoinError(null);
                setActionModalOpen(true);
              }}
              className="w-full min-h-[40px] px-2.5 py-2 rounded-[9px] text-left text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:bg-[var(--studio-elevated)] flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Crear o unirme a un Workspace</span>
            </button>
          </div>
        </div>
      )}

      {actionModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Crear o unirme a un Workspace"
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setActionModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                    {actionTab === 'CREATE'
                      ? 'Crear nuevo Workspace'
                      : 'Unirme con código o enlace'}
                  </h2>
                  <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                    {actionTab === 'CREATE'
                      ? 'Define el nombre y color identificatorio de tu espacio.'
                      : 'Pega un enlace de invitación o código recibido.'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar modal de workspace"
                  onClick={() => setActionModalOpen(false)}
                  className="p-1.5 rounded-[8px] text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setActionTab('CREATE');
                    setCreateError(null);
                  }}
                  className={`min-h-[36px] rounded-[7px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    actionTab === 'CREATE'
                      ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                      : 'text-[var(--studio-muted)]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 text-[#6E8B14]" />
                  <span>Crear</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionTab('JOIN');
                    setJoinError(null);
                  }}
                  className={`min-h-[36px] rounded-[7px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    actionTab === 'JOIN'
                      ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                      : 'text-[var(--studio-muted)]'
                  }`}
                >
                  <Ticket className="w-3.5 h-3.5 text-[#6E8B14]" />
                  <span>Unirme</span>
                </button>
              </div>

              {actionTab === 'CREATE' ? (
                <form onSubmit={handleCreateWorkspace} className="space-y-3.5">
                  <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 py-2 flex items-center justify-between text-[11.5px] font-semibold tabular-nums">
                    <span className="text-[var(--studio-body)]">Workspaces activos</span>
                    <span
                      className={
                        workspaceLimitReached
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-[#495F08] dark:text-[#CBE766]'
                      }
                    >
                      {workspaces.length} / {maxWorkspacesBeta}
                    </span>
                  </div>

                  {workspaceLimitReached && (
                    <div className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
                      Alcanzaste el límite de {maxWorkspacesBeta} workspaces en etapa Beta. Podés unirte a otros con código en la pestaña «Unirme».
                    </div>
                  )}

                  {createError && (
                    <div className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[12px] text-[#B42318] dark:text-rose-300">
                      {createError}
                    </div>
                  )}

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
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[12px] font-semibold text-[var(--studio-body)]">
                      Slug corto (opcional)
                    </label>
                    <input
                      type="text"
                      value={newSlug}
                      onChange={(e) => setNewSlug(e.target.value)}
                      placeholder="producto-py"
                      className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] font-mono text-[var(--studio-ink)] min-h-[40px]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="space-y-1.5">
                      <span className="block text-[11.5px] font-semibold text-[var(--studio-muted)]">
                        Color identificatorio
                      </span>
                      <SittoColorPicker
                        ariaLabel="Color identificatorio del workspace"
                        value={newColor}
                        onChange={setNewColor}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11.5px] font-semibold text-[var(--studio-muted)]">
                        Logo (opcional)
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer">
                          <ImagePlus className="w-3.5 h-3.5 text-[#6E8B14]" />
                          <span>{uploadingLogo ? 'Cargando...' : 'Subir logo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingLogo || creating}
                            onChange={(e) => void handleLogoUpload(e)}
                            className="sr-only"
                          />
                        </label>
                        {newLogoUrl && (
                          <button
                            type="button"
                            onClick={() => setNewLogoUrl('')}
                            className="text-[11px] font-semibold text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
                    <button
                      type="button"
                      onClick={() => setActionModalOpen(false)}
                      className="px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] cursor-pointer min-h-[40px]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={creating || workspaceLimitReached}
                      className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 text-white text-[12.5px] font-semibold cursor-pointer min-h-[40px]"
                    >
                      {creating ? 'Creando...' : 'Crear Workspace'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleJoinWithCode} className="space-y-3">
                  {joinError && (
                    <div className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[12px] text-[#B42318] dark:text-rose-300">
                      {joinError}
                    </div>
                  )}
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
                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
                    <button
                      type="button"
                      onClick={() => setActionModalOpen(false)}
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
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
