'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  Layers,
  Mail,
  Plus,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  SITTO_ADMIN_SUBSCRIPTION_EMAIL,
  buildSubscriptionRequestEmail,
} from '@/lib/sitto-subscription-mail';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { formatearGuaranies } from '@/lib/formatters';
import {
  getActiveWorkspaceScope,
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import type { SeatPlanDto } from '@/modules/workspaces/workspaces-seats-pg.service';
import type { OrgSubscriptionSummaryDto } from '@/modules/workspaces/workspaces-subscriptions-pg.service';
import type { TeamSummaryDto } from '@/modules/workspaces/workspaces-teams-pg.service';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';
import { WorkspacesPlanUpgradeModal } from './WorkspacesPlanUpgradeModal';

interface ActorCompanyOption {
  orgId: string;
  legalName: string;
}

const PLAN_LABELS: Record<string, { label: string; cls: string }> = {
  FREE: {
    label: 'Plan Free MVP',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-body)]',
  },
  CORE: {
    label: 'Plan Core',
    cls: 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
  },
  PRO: {
    label: 'Plan Pro',
    cls: 'border-[#6E8B14]/60 bg-[#6E8B14]/20 text-[#495F08] dark:text-[#CBE766]',
  },
  ENTERPRISE: {
    label: 'Plan Enterprise',
    cls: 'border-[#143D2E]/40 dark:border-[#CBE766]/40 bg-[#143D2E]/10 dark:bg-[#143D2E]/30 text-[#143D2E] dark:text-[#CBE766]',
  },
};

export function WorkspacesSeatsSubscriptionPanel({
  refreshNonce = 0,
  onSubscriptionSynced,
}: {
  refreshNonce?: number;
  onSubscriptionSynced?: (sub: OrgSubscriptionSummaryDto | null) => void;
}) {
  const { mensaje, setMensaje } = useWorkspaceFeedback();
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [companies, setCompanies] = useState<ActorCompanyOption[]>([]);
  const [teams, setTeams] = useState<TeamSummaryDto[]>([]);
  const [orgId, setOrgId] = useState<string>('');
  const [subscription, setSubscription] =
    useState<OrgSubscriptionSummaryDto | null>(null);
  const [plans, setPlans] = useState<SeatPlanDto[]>([]);
  const [copiedRef, setCopiedRef] = useState(false);
  const [planLimitPrompt, setPlanLimitPrompt] = useState<string | null>(null);

  // Form nuevo grupo de asientos (simplificado estilo Plane + Odoo)
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [newTeamName, setNewTeamName] = useState('');
  const [newSeatLimit, setNewSeatLimit] = useState('5');

  // Form asignación por plan
  const [assignInputs, setAssignInputs] = useState<Record<string, string>>({});

  const loadCompaniesAndSubscription = useCallback(
    async (requestedOrgId?: string) => {
      setLoading(true);
      try {
        const projRes = await workspacesFetch<{
          actorContext?: { companies?: ActorCompanyOption[] };
        }>('/api/v1/workspaces/projects?limit=1');

        const orgList = projRes.data.actorContext?.companies ?? [];
        setCompanies(orgList);
        const scopeFromBar = getActiveWorkspaceScope();
        const activeOrg =
          requestedOrgId && orgList.some((c) => c.orgId === requestedOrgId)
            ? requestedOrgId
            : scopeFromBar && orgList.some((c) => c.orgId === scopeFromBar)
              ? scopeFromBar
              : orgList[0]?.orgId ?? '';
        setOrgId(activeOrg);

        if (!activeOrg) {
          setSubscription(null);
          setPlans([]);
          setTeams([]);
          onSubscriptionSynced?.(null);
          return;
        }

        const [subRes, seatsRes, teamsRes] = await Promise.all([
          workspacesFetch<{ subscription: OrgSubscriptionSummaryDto | null }>(
            `/api/v1/workspaces/subscription?orgId=${encodeURIComponent(activeOrg)}`
          ),
          workspacesFetch<{ plans: SeatPlanDto[] }>(
            `/api/v1/workspaces/seats?orgId=${encodeURIComponent(activeOrg)}`
          ),
          workspacesFetch<{ teams?: TeamSummaryDto[] }>(
            `/api/v1/workspaces/teams?orgId=${encodeURIComponent(activeOrg)}`
          ).catch(() => ({ data: { teams: [] } })),
        ]);

        setSubscription(subRes.data.subscription ?? null);
        setPlans(seatsRes.data.plans ?? []);
        setTeams(teamsRes.data.teams ?? []);
        onSubscriptionSynced?.(subRes.data.subscription ?? null);
      } catch (err) {
        const msg =
          err instanceof WorkspacesClientError
            ? err.message
            : 'No se pudo cargar la suscripción ni los asientos de la organización.';
        setMensaje({ tipo: 'error', texto: msg });
      } finally {
        setLoading(false);
      }
    },
    [onSubscriptionSynced, setMensaje]
  );

  useEffect(() => {
    void loadCompaniesAndSubscription();
  }, [loadCompaniesAndSubscription, refreshNonce]);

  const handleCreateSeatPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !newTeamName.trim()) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch('/api/v1/workspaces/seats', {
        method: 'POST',
        body: JSON.stringify({
          orgId,
          teamId: selectedTeamId || null,
          teamName: newTeamName.trim(),
          seatLimit: Number(newSeatLimit) || 5,
          monthlyCreditSeatPyg: 0,
        }),
      });
      setSelectedTeamId('');
      setNewTeamName('');
      setNewSeatLimit('5');
      setMensaje({
        tipo: 'ok',
        texto: 'Grupo de asientos creado correctamente.',
      });
      await loadCompaniesAndSubscription(orgId);
    } catch (err) {
      if (
        err instanceof WorkspacesClientError &&
        (err.status === 402 ||
          err.code === 'PLAN_LIMIT_REACHED' ||
          err.code === 'SEAT_PLAN_LIMIT_REACHED')
      ) {
        setPlanLimitPrompt(err.message);
      } else {
        setMensaje({
          tipo: 'error',
          texto:
            err instanceof Error
              ? err.message
              : 'No se pudo crear el grupo de asientos.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePlanActive = async (plan: SeatPlanDto) => {
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(`/api/v1/workspaces/seats/${plan.planId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          active: !plan.active,
          expectedVersion: plan.version,
        }),
      });
      setMensaje({
        tipo: 'ok',
        texto: plan.active ? 'Plan pausado.' : 'Plan reactivado.',
      });
      await loadCompaniesAndSubscription(orgId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el plan.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(`/api/v1/workspaces/seats/${planId}`, {
        method: 'DELETE',
      });
      setMensaje({ tipo: 'ok', texto: 'Plan de asientos eliminado.' });
      await loadCompaniesAndSubscription(orgId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error ? err.message : 'No se pudo eliminar el plan.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignMember = async (e: React.FormEvent, planId: string) => {
    e.preventDefault();
    const identifier = (assignInputs[planId] ?? '').trim();
    if (!identifier) return;
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/seats/${planId}/assignments`,
        {
          method: 'POST',
          body: JSON.stringify({ identifier }),
        }
      );
      setAssignInputs((prev) => ({ ...prev, [planId]: '' }));
      setMensaje({
        tipo: 'ok',
        texto: `Asiento asignado a ${identifier}.`,
      });
      await loadCompaniesAndSubscription(orgId);
    } catch (err) {
      if (
        err instanceof WorkspacesClientError &&
        (err.status === 402 ||
          err.code === 'PLAN_LIMIT_REACHED' ||
          err.code === 'SEAT_PLAN_LIMIT_REACHED')
      ) {
        setPlanLimitPrompt(err.message);
      } else {
        setMensaje({
          tipo: 'error',
          texto:
            err instanceof Error
              ? err.message
              : 'No se pudo asignar el asiento.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeMember = async (planId: string, sittoAccountId: string) => {
    setBusy(true);
    setMensaje(null);
    try {
      await workspacesFetch(
        `/api/v1/workspaces/seats/${planId}/assignments?sittoAccountId=${encodeURIComponent(
          sittoAccountId
        )}`,
        { method: 'DELETE' }
      );
      setMensaje({ tipo: 'ok', texto: 'Asiento liberado.' });
      await loadCompaniesAndSubscription(orgId);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo liberar el asiento.',
      });
    } finally {
      setBusy(false);
    }
  };

  const seatPct = useMemo(() => {
    if (!subscription || subscription.seatLimit <= 0) return 0;
    return Math.min(
      100,
      Math.round((subscription.usedSeatsCount / subscription.seatLimit) * 100)
    );
  }, [subscription]);

  const projectPct = useMemo(() => {
    if (!subscription || subscription.maxProjects <= 0) return 0;
    return Math.min(
      100,
      Math.round(
        (subscription.activeProjectsCount / subscription.maxProjects) * 100
      )
    );
  }, [subscription]);

  const handleRequestPlanChange = async () => {
    if (!subscription) return;
    const mail = buildSubscriptionRequestEmail({
      orgName: subscription.orgName,
      orgId: subscription.orgId,
      currentPlan: subscription.planCode,
      requestedPlan: subscription.planCode === 'FREE' ? 'CORE' : 'PRO',
      usedSeats: subscription.usedSeatsCount,
      seatLimit: subscription.seatLimit,
      activeProjects: subscription.activeProjectsCount,
      maxProjects: subscription.maxProjects,
      accountId:
        sesionAuthActiva?.sittoAccountId ?? sesionAuthActiva?.usuarioId ?? null,
      accountHandle: sesionAuthActiva?.username ?? null,
      accountName: sesionAuthActiva?.nombre ?? null,
      accountEmail: sesionAuthActiva?.email ?? null,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard
        .writeText(`${mail.subject}\n\n${mail.body}`)
        .catch(() => undefined);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 2500);
    }
    if (typeof window !== 'undefined') {
      window.open(mail.gmailUrl, '_blank', 'noopener,noreferrer');
    }
    setMensaje({
      tipo: 'ok',
      texto: `Solicitud preparada en Gmail para ${SITTO_ADMIN_SUBSCRIPTION_EMAIL} (datos copiados al portapapeles).`,
    });
  };

  if (loading) {
    return (
      <WorkspaceLoadingCard text="Cargando suscripción y cupos de asientos..." />
    );
  }

  if (companies.length === 0 || !subscription) {
    return (
      <WorkspaceEmptyState
        title="Sin organización vinculada"
        description="Los planes y asientos por plantilla aplican a organizaciones activas en Sitto ID. Crea o únete a una organización para gestionar cupos."
      />
    );
  }

  const planMeta = PLAN_LABELS[subscription.planCode] ?? PLAN_LABELS.FREE;

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {mensaje && (
        <WorkspaceFeedbackBanner
          mensaje={mensaje}
          onClose={() => setMensaje(null)}
        />
      )}

      {/* Resumen de Suscripción */}
      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--studio-ink)]">
                Suscripción y Asientos de Equipo
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-[7px] border text-[11px] font-bold ${planMeta.cls}`}
              >
                {planMeta.label}
              </span>
              <span className="px-2 py-0.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10.5px] font-mono text-[var(--studio-muted)] tabular-nums">
                {subscription.status}
              </span>
            </div>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Organización activa:{' '}
              <span className="font-semibold text-[var(--studio-body)]">
                {subscription.orgName}
              </span>
              {' · '}
              Activación gestionada por soporte Sitto en PostgreSQL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {companies.length > 1 && (
              <select
                aria-label="Seleccionar organización"
                value={orgId}
                onChange={(e) => {
                  const next = e.target.value;
                  setOrgId(next);
                  void loadCompaniesAndSubscription(next);
                }}
                className="min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] font-semibold text-[var(--studio-ink)]"
              >
                {companies.map((c) => (
                  <option key={c.orgId} value={c.orgId}>
                    {c.legalName}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => void handleRequestPlanChange()}
              className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              {copiedRef ? (
                <Check className="w-4 h-4" />
              ) : (
                <Mail className="w-4 h-4" />
              )}
              Solicitar ampliación por Gmail
            </button>
          </div>
        </div>

        {/* Métricas de cupos */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
          <div className="p-4 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-2">
            <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#6E8B14]" />
                Asientos asignados
              </span>
              <span className="tabular-nums font-mono text-[var(--studio-ink)]">
                {subscription.usedSeatsCount} / {subscription.seatLimit}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--studio-surface)] border border-[var(--studio-border)] overflow-hidden">
              <div
                className="h-full bg-[#6E8B14] transition-all"
                style={{ width: `${seatPct}%` }}
              />
            </div>
          </div>

          <div className="p-4 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-2">
            <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#6E8B14]" />
                Proyectos activos
              </span>
              <span className="tabular-nums font-mono text-[var(--studio-ink)]">
                {subscription.activeProjectsCount} / {subscription.maxProjects}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--studio-surface)] border border-[var(--studio-border)] overflow-hidden">
              <div
                className="h-full bg-[#6E8B14] transition-all"
                style={{ width: `${projectPct}%` }}
              />
            </div>
          </div>

          <div className="p-4 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1.5">
            <div className="flex items-center justify-between text-[11.5px] font-semibold text-[var(--studio-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[#6E8B14]" />
                Referencia comercial
              </span>
              <button
                type="button"
                onClick={() => void handleRequestPlanChange()}
                aria-label="Copiar referencia de organización"
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copiar ID
              </button>
            </div>
            <div className="text-[18px] font-bold text-[var(--studio-ink)] tabular-nums">
              {subscription.pricePerSeatPyg > 0
                ? `${formatearGuaranies(subscription.pricePerSeatPyg)} / asiento`
                : 'Gratis (MVP)'}
            </div>
          </div>
        </div>
      </section>

      {/* Crear Grupo de Asientos vinculado a Equipo */}
      <form
        onSubmit={handleCreateSeatPlan}
        className="studio-card rounded-[16px] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
      >
        {teams.length > 0 && (
          <div className="sm:col-span-4">
            <label
              htmlFor="ws-seat-team-select"
              className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1"
            >
              Vincular a equipo (opcional)
            </label>
            <select
              id="ws-seat-team-select"
              value={selectedTeamId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTeamId(nextId);
                const found = teams.find((t) => t.teamId === nextId);
                if (found) setNewTeamName(found.name);
              }}
              className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] text-[var(--studio-ink)]"
            >
              <option value="">Grupo independiente...</option>
              {teams.map((t) => (
                <option key={t.teamId} value={t.teamId}>
                  [{t.code}] {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className={teams.length > 0 ? 'sm:col-span-4' : 'sm:col-span-7'}>
          <label
            htmlFor="ws-seat-team-name"
            className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1"
          >
            Nombre del grupo de asientos
          </label>
          <input
            id="ws-seat-team-name"
            type="text"
            required
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="Ej. Ingeniería Core / Producto"
            className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] text-[var(--studio-ink)]"
          />
        </div>

        <div className={teams.length > 0 ? 'sm:col-span-2' : 'sm:col-span-3'}>
          <label
            htmlFor="ws-seat-limit"
            className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1"
          >
            Cupo máximo
          </label>
          <input
            id="ws-seat-limit"
            type="number"
            min={1}
            max={500}
            value={newSeatLimit}
            onChange={(e) => setNewSeatLimit(e.target.value)}
            className="w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12.5px] tabular-nums text-[var(--studio-ink)]"
          />
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={busy || !newTeamName.trim()}
            className="w-full min-h-[40px] rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] disabled:opacity-50 text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            Crear grupo
          </button>
        </div>
      </form>

      {/* Planes y asignaciones */}
      {plans.length === 0 ? (
        <WorkspaceEmptyState
          title="Aún no hay plantillas de asientos"
          description="Crea una plantilla por equipo o departamento para asignar licencias activas a colaboradores con Sitto ID."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {plans.map((plan) => (
            <section
              key={plan.planId}
              className="studio-card rounded-[16px] p-4 space-y-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[14.5px] font-bold text-[var(--studio-ink)] truncate">
                      {plan.teamName}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-[6px] border text-[10px] font-bold tabular-nums ${
                        plan.active
                          ? 'border-[#6E8B14]/40 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]'
                      }`}
                    >
                      {plan.assignedCount} / {plan.seatLimit} asientos
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                    {plan.monthlyCreditSeatPyg > 0
                      ? `Referencia por asiento: ${formatearGuaranies(plan.monthlyCreditSeatPyg)}`
                      : 'Sin asignación monetaria directa'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTogglePlanActive(plan)}
                    className="min-h-[34px] px-2.5 rounded-[8px] border border-[var(--studio-border)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-body)] cursor-pointer transition-colors"
                  >
                    {plan.active ? 'Pausar' : 'Activar'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeletePlan(plan.planId)}
                    aria-label={`Eliminar plantilla ${plan.teamName}`}
                    className="min-h-[34px] px-2 rounded-[8px] border border-[var(--studio-border)] hover:border-rose-500/50 text-rose-600 dark:text-rose-400 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Asignar miembro */}
              <form
                onSubmit={(e) => void handleAssignMember(e, plan.planId)}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  aria-label={`Asignar asiento en ${plan.teamName}`}
                  value={assignInputs[plan.planId] ?? ''}
                  onChange={(e) =>
                    setAssignInputs((prev) => ({
                      ...prev,
                      [plan.planId]: e.target.value,
                    }))
                  }
                  placeholder="@handle o correo Sitto ID"
                  className="flex-1 min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[12px] text-[var(--studio-ink)]"
                />
                <button
                  type="submit"
                  disabled={
                    busy || !(assignInputs[plan.planId] ?? '').trim()
                  }
                  className="min-h-[40px] px-3 rounded-[10px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#6E8B14]" />
                  Asignar
                </button>
              </form>

              {/* Lista de asignados */}
              {plan.assignments.length === 0 ? (
                <p className="text-[12px] text-[var(--studio-muted)] py-2">
                  Sin colaboradores asignados en esta plantilla.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--studio-border)] rounded-[10px] border border-[var(--studio-border)] overflow-hidden">
                  {plan.assignments.map((asg) => (
                    <li
                      key={asg.assignmentId}
                      className="px-3 py-2.5 bg-[var(--studio-surface)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-[var(--studio-ink)] truncate">
                          {asg.fullName}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                          @{asg.handle} · {asg.especialidad || 'Equipo'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleRevokeMember(
                            plan.planId,
                            asg.sittoAccountId
                          )
                        }
                        aria-label={`Liberar asiento de ${asg.fullName}`}
                        className="min-h-[34px] px-2.5 rounded-[8px] border border-[var(--studio-border)] hover:border-rose-500/50 text-[11px] font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        Liberar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {/* Bitácora de Suscripción */}
      {subscription.events.length > 0 && (
        <section className="studio-card rounded-[16px] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-[12.5px] font-bold text-[var(--studio-ink)]">
            <Shield className="w-4 h-4 text-[#6E8B14]" />
            Historial de cambios de suscripción
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3 font-semibold">Evento</th>
                  <th className="py-2 pr-3 font-semibold">Transición</th>
                  <th className="py-2 pr-3 font-semibold">Asientos</th>
                  <th className="py-2 pr-3 font-semibold">Ref. Chat</th>
                  <th className="py-2 font-semibold">Fecha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {subscription.events.slice(0, 8).map((ev) => (
                  <tr key={ev.eventId}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--studio-ink)]">
                      {ev.eventType}
                    </td>
                    <td className="py-2 pr-3 text-[var(--studio-body)]">
                      {ev.prevPlanCode ?? '—'} → {ev.nextPlanCode ?? '—'}
                    </td>
                    <td className="py-2 pr-3 tabular-nums text-[var(--studio-body)]">
                      {ev.prevSeatLimit ?? '—'} → {ev.nextSeatLimit ?? '—'}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--studio-muted)]">
                      {ev.chatReference || '—'}
                    </td>
                    <td className="py-2 tabular-nums text-[var(--studio-muted)]">
                      {ev.createdAt.slice(0, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <WorkspacesPlanUpgradeModal
        open={Boolean(planLimitPrompt)}
        reason={planLimitPrompt ?? ''}
        limitKind="SEATS"
        orgName={subscription?.orgName}
        orgId={subscription?.orgId}
        planCode={subscription?.planCode}
        usedSeats={subscription?.usedSeatsCount}
        seatLimit={subscription?.seatLimit}
        activeProjects={subscription?.activeProjectsCount}
        maxProjects={subscription?.maxProjects}
        onClose={() => setPlanLimitPrompt(null)}
      />
    </div>
  );
}
