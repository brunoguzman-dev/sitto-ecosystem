'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Check, FolderKanban, Link2, Plus, Ticket, Users, X } from 'lucide-react';
import { SittoIdCompanyRolesPanel } from '@/components/auth/SittoIdCompanyRolesPanel';
import type { CompanyRoleDto } from '@/iam/iam-postgres.service';
import type { SittoIdOverviewDto } from '@/iam/sitto-id-domain';
import { sittoIdFetch } from '@/lib/sitto-id-client';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';
import type {
  ProjectAccessMapDto,
  ProjectInviteDto,
} from '@/modules/workspaces/workspaces-project-invites-pg.service';
import {
  FIELD_INPUT_CLS,
  FIELD_LABEL_CLS,
  SittoIdFeedbackBanner,
} from './SittoIdUiHelpers';

const ROLE_LABEL: Record<CompanyRoleDto, string> = {
  ADMIN_CORP: 'Administrador',
  LIDER_EQUIPO: 'Líder de Equipo',
  COLABORADOR: 'Colaborador',
  GUEST: 'Invitado',
};

export function SittoIdOrganizationsPanel({
  overview,
  onReload,
}: {
  overview: SittoIdOverviewDto;
  onReload: () => Promise<void>;
}) {
  const { organizations, pendingInvites, account } = overview;

  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgTaxId, setNewOrgTaxId] = useState('');
  const [newOrgTeam, setNewOrgTeam] = useState('Operaciones');
  const [creatingOrg, setCreatingOrg] = useState(false);

  const [redeemToken, setRedeemToken] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const [accessMap, setAccessMap] = useState<ProjectAccessMapDto | null>(null);
  const [projectInvites, setProjectInvites] = useState<ProjectInviteDto[]>([]);
  const [projectToken, setProjectToken] = useState('');
  const [loadingWorkspacesMap, setLoadingWorkspacesMap] = useState(false);

  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  const loadWorkspaceProjectAccess = useCallback(async () => {
    setLoadingWorkspacesMap(true);
    try {
      const [mapRes, invRes] = await Promise.all([
        workspacesFetch<{ accessMap: ProjectAccessMapDto }>('/api/v1/workspaces/access-map'),
        workspacesFetch<{ invites: ProjectInviteDto[] }>('/api/v1/workspaces/project-invites'),
      ]);
      setAccessMap(mapRes.data.accessMap ?? null);
      setProjectInvites(invRes.data.invites ?? []);
    } catch {
      // Silencioso si Workspaces DB no está inicializada en entorno local puro
    } finally {
      setLoadingWorkspacesMap(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceProjectAccess();
  }, [loadWorkspaceProjectAccess]);

  const handleRespondProjectInvite = async (
    projectInviteId: string,
    action: 'ACCEPT' | 'DECLINE'
  ) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      await workspacesFetch('/api/v1/workspaces/project-invites', {
        method: 'POST',
        body: JSON.stringify({ projectInviteId, action }),
      });
      await loadWorkspaceProjectAccess();
      setFeedback({
        tipo: 'ok',
        texto:
          action === 'ACCEPT'
            ? 'Invitación al proyecto aceptada.'
            : 'Invitación al proyecto rechazada.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo procesar la invitación.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRedeemProjectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectToken.trim()) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await workspacesFetch<{ projectCode?: string; projectName?: string }>(
        '/api/v1/workspaces/project-invites',
        {
          method: 'POST',
          body: JSON.stringify({ token: projectToken.trim() }),
        }
      );
      setProjectToken('');
      await loadWorkspaceProjectAccess();
      setFeedback({
        tipo: 'ok',
        texto: `Te uniste al proyecto ${res.data.projectName ?? res.data.projectCode ?? ''}.`,
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo canjear el token de proyecto.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newOrgName.trim().length < 2) return;
    setCreatingOrg(true);
    setFeedback(null);
    try {
      await sittoIdFetch('/api/v1/iam/organizations', {
        method: 'POST',
        body: JSON.stringify({
          legalName: newOrgName.trim(),
          taxId: newOrgTaxId.trim() || undefined,
          teamName: newOrgTeam.trim() || 'Operaciones',
        }),
      });
      setNewOrgName('');
      setNewOrgTaxId('');
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Organización creada y vinculada a tu identidad Sitto ID.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo crear la organización.',
      });
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleRespondInvite = async (inviteId: string, action: 'ACCEPT' | 'DECLINE') => {
    setBusyAction(true);
    setFeedback(null);
    try {
      await sittoIdFetch('/api/v1/iam/account/invitations', {
        method: 'POST',
        body: JSON.stringify({ action, inviteId }),
      });
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto:
          action === 'ACCEPT'
            ? 'Invitación aceptada. Ya formás parte de la organización.'
            : 'Invitación rechazada.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo responder la invitación.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRedeemToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redeemToken.trim()) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await sittoIdFetch('/api/v1/iam/account/invitations', {
        method: 'POST',
        body: JSON.stringify({ action: 'REDEEM_TOKEN', token: redeemToken.trim() }),
      });
      setRedeemToken('');
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Código corporativo canjeado y membresía activada.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo canjear el código.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div>
        <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
          Organizaciones y Membresías
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Visualizá tus organizaciones de Workspace asociadas a @{account.handle}, gestioná invitaciones y administrá equipos. El acceso a empresas de ERP/CRM se autentica de forma independiente desde el Portal ERP.
        </p>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Matriz de Organizaciones */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span className="tabular-nums">Mis organizaciones ({organizations.length})</span>
          </h2>
        </div>

        {organizations.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--studio-border)] p-6 text-center text-[13px] text-[var(--studio-muted)]">
            Aún no pertenecés a ninguna organización. Creá una abajo o canjeá un código de invitación.
          </div>
        ) : (
          <>
            {/* Vista en tarjetas para móvil (< md) */}
            <div className="md:hidden space-y-2.5">
              {organizations.map((org) => (
                <article
                  key={org.orgId}
                  className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[var(--studio-ink)] truncate">
                        {org.legalName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-medium px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)]">
                          {org.companyCode}
                        </span>
                        {org.taxId && (
                          <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                            RUC: {org.taxId}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-[6px] border border-[#6E8B14]/40 bg-[#B4D927]/12 text-[#495F08] dark:text-[#CBE766] text-[11px] font-medium shrink-0">
                      {ROLE_LABEL[org.roleInCompany] ?? org.roleInCompany}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]/70 text-[12px] text-[var(--studio-muted)]">
                    <span className="truncate">
                      {org.teamName || 'Equipo Principal'} ·{' '}
                      <span className="tabular-nums font-medium text-[var(--studio-ink)]">
                        {org.memberCount ?? 1}{' '}
                        {(org.memberCount ?? 1) === 1 ? 'miembro' : 'miembros'}
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11px] font-medium text-[var(--studio-ink)] shrink-0">
                      Workspace
                    </span>
                  </div>
                </article>
              ))}
            </div>

            {/* Tabla completa en escritorio (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)] text-[11.5px]">
                    <th className="py-2.5 pr-3 font-semibold">Organización</th>
                    <th className="py-2.5 px-3 font-semibold">Código</th>
                    <th className="py-2.5 px-3 font-semibold">Rol</th>
                    <th className="py-2.5 px-3 font-semibold">Equipo</th>
                    <th className="py-2.5 px-3 font-semibold">Miembros</th>
                    <th className="py-2.5 pl-3 font-semibold">Cobertura</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-border)]">
                  {organizations.map((org) => (
                    <tr key={org.orgId}>
                      <td className="py-3 pr-3 font-semibold text-[var(--studio-ink)]">
                        {org.legalName}
                        {org.taxId && (
                          <span className="block text-[11px] font-mono font-normal text-[var(--studio-muted)]">
                            RUC: {org.taxId}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[12px] text-[var(--studio-body)]">
                        {org.companyCode}
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded-[6px] border border-[#6E8B14]/40 bg-[#B4D927]/12 text-[#495F08] dark:text-[#CBE766] text-[11px] font-semibold">
                          {ROLE_LABEL[org.roleInCompany] ?? org.roleInCompany}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[var(--studio-body)]">
                        {org.teamName || 'Equipo Principal'}
                      </td>
                      <td className="py-3 px-3 tabular-nums text-[var(--studio-ink)] font-semibold">
                        {org.memberCount ?? 1}
                      </td>
                      <td className="py-3 pl-3">
                        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                          <span className="px-2 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]">
                            Workspace
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Invitaciones y Canje de Token */}
        <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <Ticket className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Invitaciones pendientes y canje de código</span>
          </h2>

          <form onSubmit={handleRedeemToken} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={redeemToken}
              onChange={(e) => setRedeemToken(e.target.value)}
              placeholder="Código SITTO-XXXX-XXXX-XXXX"
              aria-label="Código de invitación"
              className={`${FIELD_INPUT_CLS} flex-1 font-mono`}
            />
            <button
              type="submit"
              disabled={busyAction}
              className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer"
            >
              Canjear
            </button>
          </form>

          {pendingInvites.length === 0 ? (
            <p className="text-[12.5px] text-[var(--studio-muted)] py-3">
              No tenés invitaciones pendientes por correo o @handle.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.inviteId}
                  className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                      {inv.orgName}
                    </p>
                    <p className="text-[11.5px] text-[var(--studio-muted)]">
                      Rol: {ROLE_LABEL[inv.presetRole]} · Equipo: {inv.teamName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleRespondInvite(inv.inviteId, 'ACCEPT')}
                      className="min-h-[36px] px-3 py-1 rounded-[8px] bg-[#6E8B14] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Aceptar</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleRespondInvite(inv.inviteId, 'DECLINE')}
                      className="min-h-[36px] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] text-[var(--studio-body)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Rechazar</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Crear Nueva Organización */}
        <form
          onSubmit={handleCreateOrg}
          className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5"
        >
          <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Crear nueva organización en Sitto ID</span>
          </h2>

          <div>
            <label htmlFor="id-new-org-name" className={FIELD_LABEL_CLS}>
              Razón social o nombre del espacio
            </label>
            <input
              id="id-new-org-name"
              type="text"
              required
              minLength={2}
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder="Ej. Constructora Ñandutí S.A."
              className={FIELD_INPUT_CLS}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-new-org-tax" className={FIELD_LABEL_CLS}>
                RUC (opcional)
              </label>
              <input
                id="id-new-org-tax"
                type="text"
                value={newOrgTaxId}
                onChange={(e) => setNewOrgTaxId(e.target.value)}
                placeholder="80012345-7"
                className={`${FIELD_INPUT_CLS} font-mono`}
              />
            </div>

            <div>
              <label htmlFor="id-new-org-team" className={FIELD_LABEL_CLS}>
                Equipo inicial
              </label>
              <input
                id="id-new-org-team"
                type="text"
                value={newOrgTeam}
                onChange={(e) => setNewOrgTeam(e.target.value)}
                className={FIELD_INPUT_CLS}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={creatingOrg}
            className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
          >
            {creatingOrg ? 'Creando...' : 'Crear organización'}
          </button>
        </form>
      </div>

      {/* Mapa de Proyectos e Invitaciones en Sitto Workspaces */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Proyectos y accesos en Sitto Workspaces ({accessMap?.projects.length ?? 0})</span>
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Membresía directa, por equipo u organización en proyectos, e invitaciones pendientes.
            </p>
          </div>
          {projectInvites.length > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-[#B4D927]/15 border border-[#6E8B14]/40 text-[#495F08] dark:text-[#CBE766] text-[11px] font-bold tabular-nums">
              {projectInvites.length} invitación(es) de proyecto
            </span>
          )}
        </div>

        <form onSubmit={handleRedeemProjectToken} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={projectToken}
            onChange={(e) => setProjectToken(e.target.value)}
            placeholder="Canjear token de proyecto (PRJ-...)"
            aria-label="Token de invitación de proyecto"
            className={`${FIELD_INPUT_CLS} font-mono flex-1 min-w-[200px]`}
          />
          <button
            type="submit"
            disabled={busyAction || !projectToken.trim()}
            className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Unirse a proyecto</span>
          </button>
        </form>

        {projectInvites.length > 0 && (
          <div className="space-y-2">
            {projectInvites.map((inv) => (
              <div
                key={inv.projectInviteId}
                className="p-3 rounded-[11px] border border-[#6E8B14]/40 bg-[var(--studio-elevated)] flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                    [{inv.projectCode}] {inv.projectName}
                  </p>
                  <p className="text-[11.5px] text-[var(--studio-muted)]">
                    Rol: {inv.presetRole} · Invita @{inv.invitedByHandle}
                    {inv.orgLegalName ? ` · ${inv.orgLegalName}` : ' · Espacio personal'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleRespondProjectInvite(inv.projectInviteId, 'ACCEPT')}
                    className="min-h-[34px] px-3 py-1 rounded-[8px] bg-[#6E8B14] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Aceptar</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleRespondProjectInvite(inv.projectInviteId, 'DECLINE')}
                    className="min-h-[34px] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] text-[var(--studio-body)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Rechazar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {loadingWorkspacesMap ? (
          <p className="text-[12.5px] text-[var(--studio-muted)]">Cargando mapa de proyectos...</p>
        ) : !accessMap || accessMap.projects.length === 0 ? (
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Aún no tenés proyectos asociados en Sitto Workspaces.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)] text-[11px]">
                  <th className="py-2 pr-3 font-semibold">Proyecto</th>
                  <th className="py-2 px-3 font-semibold">Ámbito / Empresa</th>
                  <th className="py-2 px-3 font-semibold">Tu rol efectivo</th>
                  <th className="py-2 px-3 font-semibold">Origen acceso</th>
                  <th className="py-2 pl-3 font-semibold text-right">Miembros</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {accessMap.projects.map((p) => (
                  <tr key={p.projectId}>
                    <td className="py-2.5 pr-3">
                      <span className="font-mono text-[11px] text-[var(--studio-muted)] mr-1.5">
                        [{p.code}]
                      </span>
                      <span className="font-semibold text-[var(--studio-ink)]">{p.name}</span>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--studio-body)]">
                      {p.orgLegalName ?? 'Personal'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11.5px] font-semibold text-[var(--studio-ink)]">
                      {p.effectiveRole}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--studio-muted)]">
                      {p.accessSource === 'DIRECT'
                        ? 'Miembro directo'
                        : p.accessSource === 'TEAM'
                        ? `Equipo (${p.teamNames.join(', ')})`
                        : 'Visibilidad organización'}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[var(--studio-ink)]">
                      {p.memberCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Consola de Roles & Invitaciones por Organización Administrada */}
      <section className="space-y-2">
        <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
          <Users className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
          <span>Administración de miembros, invitaciones y auditoría por empresa</span>
        </h2>
        <SittoIdCompanyRolesPanel fallbackUsername={account.handle} />
      </section>
    </div>
  );
}
