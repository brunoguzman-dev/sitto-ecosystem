'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  Check,
  CheckSquare,
  FolderKanban,
  Layers,
  LogOut,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Ticket,
  X,
} from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { ConfirmLogoutModal } from '@/components/common/ConfirmLogoutModal';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import type { IamPendingOrgInviteDto } from '@/iam/iam-postgres.service';
import { redeemAnySittoInvite } from '@/lib/sitto-invite-redeem';
import { isSittoErpEnabled } from '@/lib/sitto-public-flags';
import {
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type { ProjectInviteDto } from '@/modules/workspaces/workspaces-project-invites-pg.service';
import type { MyWorkSnapshotDto } from '@/modules/workspaces/workspaces-projects-pg.service';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import type { RolOperativo } from '@/types/sitto-ops';

const ROLE_LABELS: Record<RolOperativo, string> = {
  ADMIN_CORP: 'Administrador',
  LIDER_EQUIPO: 'Líder de equipo',
  COLABORADOR: 'Colaborador',
};

export function SittoAuthenticatedHomeView({
  onViewPublicLanding,
}: {
  onViewPublicLanding: () => void;
}) {
  const {
    sesionAuthActiva,
    temaVisual,
    setTemaVisual,
  } = useSittoOpsStore();

  const erpEnabled = isSittoErpEnabled();
  const esOscuro = temaVisual === 'OSCURO';
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const [myWork, setMyWork] = useState<MyWorkSnapshotDto | null>(null);
  const [orgInvites, setOrgInvites] = useState<IamPendingOrgInviteDto[]>([]);
  const [projectInvites, setProjectInvites] = useState<ProjectInviteDto[]>([]);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);

  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinMsg, setJoinMsg] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('sitto-dark', esOscuro);
  }, [esOscuro]);

  const loadSnapshot = useCallback(async () => {
    if (!sesionAuthActiva) return;
    setLoadingSnapshot(true);
    try {
      const [workRes, orgInvRes, prjInvRes] = await Promise.all([
        workspacesFetch<{ myWork?: MyWorkSnapshotDto }>('/api/v1/workspaces/my-work').catch(
          () => null
        ),
        workspacesFetch<{ invitations?: IamPendingOrgInviteDto[] }>(
          '/api/v1/iam/account/invitations'
        ).catch(() => null),
        workspacesFetch<{ invites?: ProjectInviteDto[] }>(
          '/api/v1/workspaces/project-invites'
        ).catch(() => null),
      ]);
      if (workRes?.data?.myWork) setMyWork(workRes.data.myWork);
      if (orgInvRes?.data?.invitations) setOrgInvites(orgInvRes.data.invitations);
      if (prjInvRes?.data?.invites) setProjectInvites(prjInvRes.data.invites);
    } finally {
      setLoadingSnapshot(false);
    }
  }, [sesionAuthActiva]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinBusy(true);
    setJoinMsg(null);
    try {
      const outcome = await redeemAnySittoInvite(joinCode);
      setJoinCode('');
      setJoinMsg({ tipo: 'ok', texto: outcome.message });
      emitSittoToast({
        nivel: 'success',
        titulo: outcome.kind === 'PROJECT' ? 'Unido al proyecto' : 'Unido al workspace',
        mensaje: outcome.message,
      });
      await loadSnapshot();
      if (typeof window !== 'undefined') {
        const dest =
          outcome.kind === 'PROJECT' && outcome.projectId
            ? `/workspaces?seccion=PROYECTOS&projectId=${encodeURIComponent(outcome.projectId)}&view=KANBAN`
            : '/workspaces';
        window.location.assign(dest);
      }
    } catch (err) {
      setJoinMsg({
        tipo: 'err',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo validar ese código o enlace.',
      });
    } finally {
      setJoinBusy(false);
    }
  };

  const handleAcceptOrgInvite = async (inviteId: string) => {
    try {
      const res = await workspacesFetch<{ orgId?: string }>(
        '/api/v1/iam/account/invitations',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'ACCEPT', inviteId }),
        }
      );
      if (res.data.orgId) setActiveWorkspaceScope(res.data.orgId);
      emitSittoToast({ nivel: 'success', titulo: 'Te uniste al workspace' });
      await loadSnapshot();
    } catch (err) {
      setJoinMsg({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo aceptar la invitación.',
      });
    }
  };

  const handleAcceptProjectInvite = async (projectInviteId: string) => {
    try {
      const res = await workspacesFetch<{ projectId?: string }>(
        '/api/v1/workspaces/project-invites',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'ACCEPT', projectInviteId }),
        }
      );
      emitSittoToast({ nivel: 'success', titulo: 'Te uniste al proyecto' });
      if (res.data.projectId && typeof window !== 'undefined') {
        window.location.assign(
          `/workspaces?seccion=PROYECTOS&projectId=${encodeURIComponent(res.data.projectId)}&view=KANBAN`
        );
        return;
      }
      await loadSnapshot();
    } catch (err) {
      setJoinMsg({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo aceptar la invitación al proyecto.',
      });
    }
  };

  const fullName = sesionAuthActiva?.nombre ?? 'Usuario Sitto';
  const firstName = fullName.trim().split(/\s+/)[0] || fullName;
  const roleLabel = sesionAuthActiva ? ROLE_LABELS[sesionAuthActiva.rol] : 'Miembro';
  const totalInvites = orgInvites.length + projectInvites.length;

  return (
    <div className="min-h-dvh studio-canvas flex flex-col">
      {/* Header limpio */}
      <header className="sticky top-0 z-30 border-b border-[var(--studio-border)] bg-[var(--studio-rail)]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/" aria-label="Sitto Home" className="inline-flex items-center shrink-0">
              <SittoLogo variant="color" className="h-5 w-auto" />
            </Link>
            <button
              type="button"
              onClick={onViewPublicLanding}
              className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer transition-colors"
            >
              Ver información general
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
              aria-label={esOscuro ? 'Cambiar a Crisp Light' : 'Cambiar a Obsidian Dark'}
              className="w-9 h-9 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-body)] flex items-center justify-center cursor-pointer transition-colors"
            >
              {esOscuro ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <Link
              href="/id"
              className="flex items-center gap-2 px-2 py-1 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] transition-colors min-h-[38px]"
            >
              <SittoUserAvatar
                name={fullName}
                avatarUrl={sesionAuthActiva?.avatarUrl}
                size="sm"
                showOnlineDot
              />
              <span className="hidden md:inline text-[12px] font-semibold text-[var(--studio-ink)] max-w-[140px] truncate">
                {fullName}
              </span>
            </Link>

            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="min-h-[38px] px-2.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-rose-500/50 text-[12px] font-semibold text-[var(--studio-body)] hover:text-[#B42318] dark:hover:text-rose-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <ConfirmLogoutModal
        open={logoutConfirmOpen}
        userName={fullName}
        userHandle={sesionAuthActiva?.username}
        onCancel={() => setLogoutConfirmOpen(false)}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-8">
        {/* Bienvenida personalizada */}
        <section className="rounded-[18px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <SittoUserAvatar
              name={fullName}
              avatarUrl={sesionAuthActiva?.avatarUrl}
              size="xl"
            />
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-[24px] sm:text-[30px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
                Bienvenido de nuevo, {firstName}
              </h1>
              <p className="text-[13px] text-[var(--studio-body)] flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--studio-ink)]">{fullName}</span>
                {sesionAuthActiva?.username && (
                  <span className="font-mono text-[12px] text-[#495F08] dark:text-[#CBE766]">
                    @{sesionAuthActiva.username}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11px] font-semibold text-[var(--studio-muted)]">
                  {roleLabel}
                </span>
              </p>
              <p className="text-[13px] text-[var(--studio-muted)] max-w-2xl">
                Accede en 1 clic a tus proyectos activos, canjea invitaciones recibidas o personaliza tu perfil Sitto ID.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/workspaces"
              className="min-h-[42px] px-5 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold inline-flex items-center gap-2 transition-colors"
            >
              <Layers className="w-4 h-4" />
              <span>Abrir Workspaces</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => {
                setJoinOpen((v) => !v);
                setJoinMsg(null);
              }}
              className="min-h-[42px] px-4 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Ticket className="w-4 h-4 text-[#6E8B14]" />
              <span>Unirme con código</span>
            </button>
          </div>
        </section>

        {joinOpen && (
          <section className="rounded-[16px] border border-[#6E8B14]/45 bg-[var(--studio-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Unirme a un Proyecto o Workspace con código o enlace
              </h2>
              <button
                type="button"
                aria-label="Cerrar formulario de unión"
                onClick={() => setJoinOpen(false)}
                className="p-1 rounded-md text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {joinMsg && (
              <div
                className={`rounded-[10px] border px-3 py-2 text-[12px] ${
                  joinMsg.tipo === 'ok'
                    ? 'border-[#6E8B14]/45 bg-[#B4D927]/12 text-[#495F08] dark:text-[#CBE766]'
                    : 'border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300'
                }`}
              >
                {joinMsg.texto}
              </div>
            )}
            <form onSubmit={handleJoinSubmit} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Pega aquí https://.../workspaces?invite=PRJ-... o tu código"
                className="flex-1 min-w-[220px] min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 text-[13px] font-mono text-[var(--studio-ink)]"
              />
              <button
                type="submit"
                disabled={joinBusy || !joinCode.trim()}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] disabled:opacity-50 text-white text-[12.5px] font-bold cursor-pointer"
              >
                {joinBusy ? 'Validando...' : 'Confirmar ingreso'}
              </button>
            </form>
          </section>
        )}

        {/* Acciones rápidas */}
        <section className="space-y-3">
          <h2 className="sitto-h2 text-[var(--studio-ink)]">Acciones rápidas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Link
              href="/workspaces"
              className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 space-y-2 transition-colors"
            >
              <div className="w-9 h-9 rounded-[9px] bg-[#B4D927]/15 border border-[#6E8B14]/35 flex items-center justify-center text-[#6E8B14]">
                <FolderKanban className="w-4 h-4" />
              </div>
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                Sitto Workspaces
              </p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Panel ágil, tableros Kanban, vistas guardadas y coordinación del equipo.
              </p>
            </Link>

            <Link
              href="/workspaces?seccion=PROYECTOS&nuevoProyecto=1"
              className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 space-y-2 transition-colors"
            >
              <div className="w-9 h-9 rounded-[9px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center text-[#6E8B14]">
                <Plus className="w-4 h-4" />
              </div>
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                Nuevo proyecto
              </p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Crea un tablero en segundos e invita a tus colaboradores con un link.
              </p>
            </Link>

            <Link
              href="/id"
              className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 space-y-2 transition-colors"
            >
              <div className="w-9 h-9 rounded-[9px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center text-[#6E8B14]">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                Mi Perfil y Sitto ID
              </p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Sube tu foto de perfil, configura seguridad 2FA y administra accesos.
              </p>
            </Link>

            {erpEnabled ? (
              <Link
                href="/erp"
                className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 space-y-2 transition-colors"
              >
                <div className="w-9 h-9 rounded-[9px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center text-[#6E8B14]">
                  <Building2 className="w-4 h-4" />
                </div>
                <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                  Sitto ERP
                </p>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  Consola administrativa, finanzas en Guaraníes, ventas e inventario.
                </p>
              </Link>
            ) : (
              <Link
                href="/workspaces?seccion=CUENTA"
                className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 space-y-2 transition-colors"
              >
                <div className="w-9 h-9 rounded-[9px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center text-[#6E8B14]">
                  <CheckSquare className="w-4 h-4" />
                </div>
                <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                  Configurar equipo
                </p>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  Invita miembros, define roles y organiza la modalidad semanal.
                </p>
              </Link>
            )}
          </div>
        </section>

        {/* Proyectos recientes + Invitaciones pendientes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Tus proyectos recientes
              </h2>
              {myWork && (
                <span className="text-[11.5px] font-mono tabular-nums text-[var(--studio-muted)]">
                  {myWork.totals.assignedOpenCount} abiertas · {myWork.totals.dueTodayCount} para hoy
                </span>
              )}
            </div>

            {loadingSnapshot && !myWork ? (
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Cargando actividad de tus espacios...
              </p>
            ) : (myWork?.activeProjects ?? []).length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-[var(--studio-border)] p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12.5px] text-[var(--studio-muted)]">
                  Todavía no tienes proyectos activos o estás listo para crear el primero.
                </p>
                <Link
                  href="/workspaces?seccion=PROYECTOS&nuevoProyecto=1"
                  className="min-h-[36px] px-3 py-1.5 rounded-[9px] bg-[#6E8B14] text-white text-[12px] font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Crear proyecto
                </Link>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2.5">
                {(myWork?.activeProjects ?? []).slice(0, 4).map((p) => (
                  <Link
                    key={p.projectId}
                    href={`/workspaces?seccion=PROYECTOS&projectId=${encodeURIComponent(p.projectId)}&view=KANBAN`}
                    className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] p-3.5 space-y-2 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                        {p.code}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                        {p.progressPct}%
                      </span>
                    </div>
                    <p className="text-[13px] font-bold text-[var(--studio-ink)] truncate">
                      {p.name}
                    </p>
                    <div className="h-1.5 w-full rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#6E8B14]"
                        style={{ width: `${Math.min(100, Math.max(0, p.progressPct))}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                      {p.doneCount}/{p.taskCount} completadas
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Invitaciones pendientes ({totalInvites})
              </h2>
              <Link
                href="/workspaces?seccion=CUENTA"
                className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
              >
                Ver todo
              </Link>
            </div>

            {totalInvites === 0 ? (
              <div className="rounded-[12px] border border-dashed border-[var(--studio-border)] p-4 space-y-2">
                <p className="text-[12.5px] text-[var(--studio-muted)]">
                  No tienes invitaciones pendientes en tu bandeja. Si te pasaron un código o link, úsalo con &quot;Unirme con código&quot;.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {projectInvites.map((inv) => (
                  <div
                    key={inv.projectInviteId}
                    className="rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold text-[var(--studio-ink)] truncate">
                        [{inv.projectCode}] {inv.projectName}
                      </p>
                      <p className="text-[11px] text-[var(--studio-muted)] truncate">
                        Proyecto · @{inv.invitedByHandle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleAcceptProjectInvite(inv.projectInviteId)}
                      className="shrink-0 min-h-[34px] px-3 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Aceptar
                    </button>
                  </div>
                ))}
                {orgInvites.map((inv) => (
                  <div
                    key={inv.inviteId}
                    className="rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-bold text-[var(--studio-ink)] truncate">
                        {inv.orgName}
                      </p>
                      <p className="text-[11px] text-[var(--studio-muted)] truncate">
                        Workspace · {inv.teamName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleAcceptOrgInvite(inv.inviteId)}
                      className="shrink-0 min-h-[34px] px-3 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Aceptar
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={onViewPublicLanding}
              className="sm:hidden w-full min-h-[38px] rounded-[9px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
            >
              Ver página informativa de Sitto
            </button>
          </section>
        </div>
      </main>
    </div>
  );
}
