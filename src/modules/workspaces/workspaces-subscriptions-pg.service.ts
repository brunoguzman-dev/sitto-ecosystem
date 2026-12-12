// ============================================================================
// SITTO WORKSPACES — SERVICIO DE SUSCRIPCIONES ORGANIZACIONALES (CHAT + BD)
// ============================================================================

import type { PoolClient } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import {
  runWorkspacesQuery,
  withWorkspacesTx,
} from '@/modules/workspaces/workspaces-db';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  assertUuid,
  toIso,
  verifyOrgMembership,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export type SubscriptionPlanCode = 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
export type SubscriptionBillingCycle = 'FREE' | 'MONTHLY' | 'ANNUAL';
export type SubscriptionStatus =
  | 'ACTIVE'
  | 'TRIAL'
  | 'PAST_DUE'
  | 'SUSPENDED'
  | 'CANCELLED';
export type SubscriptionChannel =
  | 'SELF_FREE'
  | 'CHAT_MANUAL'
  | 'ADMIN_OVERRIDE';

export interface OrgSubscriptionEventDto {
  eventId: string;
  eventType: string;
  prevPlanCode: SubscriptionPlanCode | null;
  nextPlanCode: SubscriptionPlanCode | null;
  prevSeatLimit: number | null;
  nextSeatLimit: number | null;
  chatReference: string;
  notes: string;
  actorLabel: string;
  createdAt: string;
}

export interface OrgSubscriptionSummaryDto {
  subscriptionId: string;
  orgId: string;
  orgName: string;
  planCode: SubscriptionPlanCode;
  billingCycle: SubscriptionBillingCycle;
  status: SubscriptionStatus;
  seatLimit: number;
  usedSeatsCount: number;
  maxProjects: number;
  activeProjectsCount: number;
  pricePerSeatPyg: number;
  validFrom: string;
  validUntil: string | null;
  activationChannel: SubscriptionChannel;
  notes: string;
  version: number;
  updatedAt: string;
  events: OrgSubscriptionEventDto[];
}

export interface RawOrgSubscriptionRow {
  subscription_id: string;
  org_id: string;
  plan_code: SubscriptionPlanCode;
  billing_cycle: SubscriptionBillingCycle;
  status: SubscriptionStatus;
  seat_limit: number;
  max_projects: number;
  price_per_seat_pyg: string | number;
  valid_from: Date | string;
  valid_until: Date | string | null;
  activation_channel: SubscriptionChannel;
  notes: string;
  updated_by_actor: string | null;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export const SUBSCRIPTION_PLAN_DEFAULTS: Record<
  SubscriptionPlanCode,
  { seatLimit: number; maxProjects: number; pricePerSeatPyg: number }
> = {
  FREE: { seatLimit: 5, maxProjects: 3, pricePerSeatPyg: 0 },
  CORE: { seatLimit: 25, maxProjects: 20, pricePerSeatPyg: 49_000 },
  PRO: { seatLimit: 100, maxProjects: 100, pricePerSeatPyg: 89_000 },
  ENTERPRISE: { seatLimit: 500, maxProjects: 1000, pricePerSeatPyg: 139_000 },
};

const VALID_PLAN_CODES = new Set<SubscriptionPlanCode>([
  'FREE',
  'CORE',
  'PRO',
  'ENTERPRISE',
]);

export async function assertOrgAdminOrLeadRole(
  orgId: string,
  sittoAccountId: string
): Promise<{ orgId: string; legalName: string; companyRole: string }> {
  const validOrgId = assertUuid(orgId, 'orgId');
  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    org_id: string;
    legal_name: string;
    company_role: string;
  }>(
    `SELECT o.org_id, o.legal_name, m.company_role
       FROM iam_organization_members m
       JOIN iam_organizations o ON o.org_id = m.org_id
      WHERE m.org_id = $1
        AND m.sitto_account_id = $2
        AND m.status = 'ACTIVE'
        AND o.status = 'ACTIVE'
      LIMIT 1`,
    [validOrgId, sittoAccountId]
  );
  if (res.rows.length === 0) {
    throw new WorkspacesPgError(
      403,
      'ORG_MEMBERSHIP_REQUIRED',
      'No tienes membresía activa en la empresa seleccionada.'
    );
  }
  const row = res.rows[0];
  if (row.company_role !== 'ADMIN_CORP' && row.company_role !== 'LIDER_EQUIPO') {
    throw new WorkspacesPgError(
      403,
      'ORG_ADMIN_OR_LEAD_REQUIRED',
      'Solo Administradores Corporativos o Líderes de Equipo pueden gestionar planes y asientos.'
    );
  }
  return {
    orgId: row.org_id,
    legalName: row.legal_name,
    companyRole: row.company_role,
  };
}

export async function ensureOrgSubscriptionTx(
  client: PoolClient,
  orgId: string
): Promise<RawOrgSubscriptionRow> {
  const validOrgId = assertUuid(orgId, 'orgId');
  const existingRes = await runWorkspacesQuery<RawOrgSubscriptionRow>(
    client,
    'subscriptions.lock_existing',
    `SELECT * FROM ws_org_subscriptions WHERE org_id = $1 FOR UPDATE`,
    [validOrgId]
  );
  if (existingRes.rows.length > 0) {
    return existingRes.rows[0];
  }

  const subId = generateUuidV7();
  await runWorkspacesQuery(
    client,
    'subscriptions.insert_default_free',
    `INSERT INTO ws_org_subscriptions (
       subscription_id, org_id, plan_code, billing_cycle, status,
       seat_limit, max_projects, price_per_seat_pyg, activation_channel, notes
     ) VALUES ($1, $2, 'FREE', 'FREE', 'ACTIVE', 5, 3, 0, 'SELF_FREE', 'Plan base gratuito Workspaces')
     ON CONFLICT (org_id) DO NOTHING`,
    [subId, validOrgId]
  );

  const lockedRes = await runWorkspacesQuery<RawOrgSubscriptionRow>(
    client,
    'subscriptions.lock_after_seed',
    `SELECT * FROM ws_org_subscriptions WHERE org_id = $1 FOR UPDATE`,
    [validOrgId]
  );
  return lockedRes.rows[0];
}

export async function assertOrgProjectLimitTx(
  client: PoolClient,
  orgId: string
): Promise<RawOrgSubscriptionRow> {
  const sub = await ensureOrgSubscriptionTx(client, orgId);
  if (sub.status === 'SUSPENDED' || sub.status === 'CANCELLED') {
    throw new WorkspacesPgError(
      403,
      'SUBSCRIPTION_INACTIVE',
      'La suscripción de la organización se encuentra suspendida o cancelada.'
    );
  }
  const cntRes = await runWorkspacesQuery<{ cnt: number }>(
    client,
    'subscriptions.count_org_projects',
    `SELECT COUNT(*)::int AS cnt
       FROM ws_projects
      WHERE org_id = $1
        AND archived_at IS NULL
        AND status <> 'ARCHIVED'`,
    [sub.org_id]
  );
  const activeProjects = Number(cntRes.rows[0]?.cnt ?? 0);
  if (activeProjects >= Number(sub.max_projects)) {
    throw new WorkspacesPgError(
      402,
      'PLAN_LIMIT_REACHED',
      `Tu plan ${sub.plan_code} permite hasta ${sub.max_projects} proyectos activos (${activeProjects}/${sub.max_projects}). Solicita un upgrade por chat.`
    );
  }
  return sub;
}

export async function assertOrgSeatLimitTx(
  client: PoolClient,
  orgId: string,
  additionalSeats = 1
): Promise<{ subscription: RawOrgSubscriptionRow; usedSeats: number }> {
  const sub = await ensureOrgSubscriptionTx(client, orgId);
  if (sub.status === 'SUSPENDED' || sub.status === 'CANCELLED') {
    throw new WorkspacesPgError(
      403,
      'SUBSCRIPTION_INACTIVE',
      'La suscripción de la organización se encuentra suspendida o cancelada.'
    );
  }
  const cntRes = await runWorkspacesQuery<{ cnt: number }>(
    client,
    'subscriptions.count_org_seats',
    `SELECT COUNT(sa.assignment_id)::int AS cnt
       FROM ws_seat_assignments sa
       JOIN ws_seat_plans sp ON sp.plan_id = sa.plan_id
      WHERE sp.org_id = $1
        AND sp.active = TRUE`,
    [sub.org_id]
  );
  const usedSeats = Number(cntRes.rows[0]?.cnt ?? 0);
  if (usedSeats + additionalSeats > Number(sub.seat_limit)) {
    throw new WorkspacesPgError(
      402,
      'PLAN_LIMIT_REACHED',
      `Se alcanzó el límite de asientos del plan ${sub.plan_code} (${usedSeats}/${sub.seat_limit}). Amplía asientos vía chat para asignar más integrantes.`
    );
  }
  return { subscription: sub, usedSeats };
}

export async function getOrgSubscriptionSummary(params: {
  orgId: string;
  sittoAccountId: string;
}): Promise<OrgSubscriptionSummaryDto> {
  await ensureWorkspacesPgSchema();
  const org = await verifyOrgMembership(params.orgId, params.sittoAccountId, 403);
  const wsPool = getWorkspacesPgPool();

  const subRow = await withWorkspacesTx(
    { sittoAccountId: params.sittoAccountId, activeOrgIds: [org.orgId] },
    'subscriptions.ensure_summary',
    async (client) => ensureOrgSubscriptionTx(client, org.orgId)
  );

  const [projCntRes, seatsCntRes, eventsRes] = await Promise.all([
    runWorkspacesQuery<{ cnt: number }>(
      wsPool,
      'subscriptions.summary.projects_cnt',
      `SELECT COUNT(*)::int AS cnt
         FROM ws_projects
        WHERE org_id = $1
          AND archived_at IS NULL
          AND status <> 'ARCHIVED'`,
      [org.orgId]
    ),
    runWorkspacesQuery<{ cnt: number }>(
      wsPool,
      'subscriptions.summary.seats_cnt',
      `SELECT COUNT(sa.assignment_id)::int AS cnt
         FROM ws_seat_assignments sa
         JOIN ws_seat_plans sp ON sp.plan_id = sa.plan_id
        WHERE sp.org_id = $1
          AND sp.active = TRUE`,
      [org.orgId]
    ),
    runWorkspacesQuery<{
      event_id: string;
      event_type: string;
      prev_plan_code: SubscriptionPlanCode | null;
      next_plan_code: SubscriptionPlanCode | null;
      prev_seat_limit: number | null;
      next_seat_limit: number | null;
      chat_reference: string;
      notes: string;
      actor_label: string;
      created_at: Date | string;
    }>(
      wsPool,
      'subscriptions.summary.events',
      `SELECT event_id, event_type, prev_plan_code, next_plan_code,
              prev_seat_limit, next_seat_limit, chat_reference, notes, actor_label, created_at
         FROM ws_subscription_events
        WHERE org_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [org.orgId]
    ),
  ]);

  return {
    subscriptionId: subRow.subscription_id,
    orgId: subRow.org_id,
    orgName: org.legalName,
    planCode: subRow.plan_code,
    billingCycle: subRow.billing_cycle,
    status: subRow.status,
    seatLimit: Number(subRow.seat_limit),
    usedSeatsCount: Number(seatsCntRes.rows[0]?.cnt ?? 0),
    maxProjects: Number(subRow.max_projects),
    activeProjectsCount: Number(projCntRes.rows[0]?.cnt ?? 0),
    pricePerSeatPyg: Number(subRow.price_per_seat_pyg ?? 0),
    validFrom: toIso(subRow.valid_from),
    validUntil: subRow.valid_until ? toIso(subRow.valid_until) : null,
    activationChannel: subRow.activation_channel,
    notes: subRow.notes ?? '',
    version: Number(subRow.version ?? 1),
    updatedAt: toIso(subRow.updated_at),
    events: eventsRes.rows.map((ev) => ({
      eventId: ev.event_id,
      eventType: ev.event_type,
      prevPlanCode: ev.prev_plan_code,
      nextPlanCode: ev.next_plan_code,
      prevSeatLimit:
        ev.prev_seat_limit !== null ? Number(ev.prev_seat_limit) : null,
      nextSeatLimit:
        ev.next_seat_limit !== null ? Number(ev.next_seat_limit) : null,
      chatReference: ev.chat_reference ?? '',
      notes: ev.notes ?? '',
      actorLabel: ev.actor_label ?? 'system',
      createdAt: toIso(ev.created_at),
    })),
  };
}

export async function updateOrgSubscriptionPlan(params: {
  orgId: string;
  planCode: SubscriptionPlanCode;
  billingCycle?: SubscriptionBillingCycle;
  status?: SubscriptionStatus;
  seatLimit?: number;
  maxProjects?: number;
  pricePerSeatPyg?: number;
  validUntil?: string | null;
  activationChannel?: SubscriptionChannel;
  chatReference?: string;
  notes?: string;
  actorAccountId?: string | null;
  actorLabel?: string;
}): Promise<RawOrgSubscriptionRow> {
  if (!VALID_PLAN_CODES.has(params.planCode)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PLAN_CODE',
      'Código de plan inválido. Use FREE, CORE, PRO o ENTERPRISE.'
    );
  }
  const defaults = SUBSCRIPTION_PLAN_DEFAULTS[params.planCode];
  const nextSeatLimit = Math.max(
    1,
    Math.trunc(Number(params.seatLimit ?? defaults.seatLimit))
  );
  const nextMaxProjects = Math.max(
    1,
    Math.trunc(Number(params.maxProjects ?? defaults.maxProjects))
  );
  const nextPrice = Math.max(
    0,
    Math.trunc(Number(params.pricePerSeatPyg ?? defaults.pricePerSeatPyg))
  );
  const nextCycle: SubscriptionBillingCycle =
    params.billingCycle ??
    (params.planCode === 'FREE' ? 'FREE' : 'MONTHLY');
  const nextStatus: SubscriptionStatus = params.status ?? 'ACTIVE';
  const nextChannel: SubscriptionChannel =
    params.activationChannel ?? 'CHAT_MANUAL';

  return withWorkspacesTx(
    {
      sittoAccountId:
        params.actorAccountId ?? '00000000-0000-0000-0000-000000000000',
      activeOrgIds: [params.orgId],
    },
    'subscriptions.admin_update_plan',
    async (client) => {
      const current = await ensureOrgSubscriptionTx(client, params.orgId);

      const updRes = await runWorkspacesQuery<RawOrgSubscriptionRow>(
        client,
        'subscriptions.update_plan',
        `UPDATE ws_org_subscriptions
            SET plan_code = $2,
                billing_cycle = $3,
                status = $4,
                seat_limit = $5,
                max_projects = $6,
                price_per_seat_pyg = $7,
                valid_until = $8,
                activation_channel = $9,
                notes = $10,
                updated_by_actor = $11,
                version = version + 1,
                updated_at = NOW()
          WHERE subscription_id = $1
          RETURNING *`,
        [
          current.subscription_id,
          params.planCode,
          nextCycle,
          nextStatus,
          nextSeatLimit,
          nextMaxProjects,
          nextPrice,
          params.validUntil ?? null,
          nextChannel,
          String(params.notes ?? '').trim().slice(0, 1000),
          params.actorAccountId ?? null,
        ]
      );

      await runWorkspacesQuery(
        client,
        'subscriptions.insert_event',
        `INSERT INTO ws_subscription_events (
           event_id, subscription_id, org_id, event_type,
           prev_plan_code, next_plan_code, prev_seat_limit, next_seat_limit,
           chat_reference, notes, actor_label
         ) VALUES ($1, $2, $3, 'PLAN_UPDATED', $4, $5, $6, $7, $8, $9, $10)`,
        [
          generateUuidV7(),
          current.subscription_id,
          current.org_id,
          current.plan_code,
          params.planCode,
          Number(current.seat_limit),
          nextSeatLimit,
          String(params.chatReference ?? '').trim().slice(0, 120),
          String(params.notes ?? '').trim().slice(0, 1000),
          String(params.actorLabel ?? 'chat-ops').trim().slice(0, 120),
        ]
      );

      return updRes.rows[0];
    }
  );
}
