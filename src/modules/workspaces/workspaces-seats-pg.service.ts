// ============================================================================
// SITTO WORKSPACES — SERVICIO DE ASIENTOS CORPORATIVOS EN POSTGRESQL
// Sustituye el estado en memoria de ASIENTOS_HR por ws_seat_plans + ws_seat_assignments.
// ============================================================================

import { generateUuidV7 } from '@/iam/crypto';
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
  hydrateIamProfilesMap,
  resolveIamAccountByIdentifier,
  toIso,
  UUID_REGEX,
  verifyOrgMembership,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  assertOrgAdminOrLeadRole,
  assertOrgSeatLimitTx,
  ensureOrgSubscriptionTx,
} from '@/modules/workspaces/workspaces-subscriptions-pg.service';

export interface SeatAssignmentDto {
  assignmentId: string;
  planId: string;
  sittoAccountId: string;
  handle: string;
  fullName: string;
  avatarUrl: string | null;
  especialidad: string;
  assignedBy: string;
  assignedAt: string;
}

export interface SeatPlanDto {
  planId: string;
  orgId: string;
  teamId: string | null;
  teamName: string;
  seatLimit: number;
  assignedCount: number;
  monthlyCreditSeatPyg: number;
  active: boolean;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  assignments: SeatAssignmentDto[];
}

interface RawSeatPlanRow {
  plan_id: string;
  org_id: string;
  team_id: string | null;
  team_name: string;
  seat_limit: number;
  monthly_credit_seat_pyg: string | number;
  active: boolean;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawSeatAssignmentRow {
  assignment_id: string;
  plan_id: string;
  sitto_account_id: string;
  assigned_by: string;
  assigned_at: Date | string;
}

async function hydrateSeatPlans(rows: RawSeatPlanRow[]): Promise<SeatPlanDto[]> {
  if (rows.length === 0) return [];
  const wsPool = getWorkspacesPgPool();
  const planIds = rows.map((r) => r.plan_id);

  const assignRes = await runWorkspacesQuery<RawSeatAssignmentRow>(
    wsPool,
    'seats.hydrate.assignments',
    `SELECT assignment_id, plan_id, sitto_account_id, assigned_by, assigned_at
       FROM ws_seat_assignments
      WHERE plan_id = ANY($1::uuid[])
      ORDER BY assigned_at ASC`,
    [planIds]
  );

  const profiles = await hydrateIamProfilesMap(
    assignRes.rows.map((a) => a.sitto_account_id)
  );

  const byPlan = new Map<string, SeatAssignmentDto[]>();
  for (const row of assignRes.rows) {
    const profile = profiles.get(row.sitto_account_id);
    const list = byPlan.get(row.plan_id) ?? [];
    list.push({
      assignmentId: row.assignment_id,
      planId: row.plan_id,
      sittoAccountId: row.sitto_account_id,
      handle: profile?.handle ?? 'integrante',
      fullName: profile?.fullName ?? 'Integrante Sitto',
      avatarUrl: profile?.avatarUrl ?? null,
      especialidad: profile?.especialidad ?? 'Integrante operativo',
      assignedBy: row.assigned_by,
      assignedAt: toIso(row.assigned_at),
    });
    byPlan.set(row.plan_id, list);
  }

  return rows.map((p) => {
    const assignments = byPlan.get(p.plan_id) ?? [];
    return {
      planId: p.plan_id,
      orgId: p.org_id,
      teamId: p.team_id,
      teamName: p.team_name,
      seatLimit: Number(p.seat_limit),
      assignedCount: assignments.length,
      monthlyCreditSeatPyg: Number(p.monthly_credit_seat_pyg ?? 0),
      active: Boolean(p.active),
      version: Number(p.version ?? 1),
      createdBy: p.created_by,
      createdAt: toIso(p.created_at),
      updatedAt: toIso(p.updated_at),
      assignments,
    };
  });
}

export async function listSeatPlans(params: {
  orgId: string;
  sittoAccountId: string;
  limit?: number;
  offset?: number;
}): Promise<SeatPlanDto[]> {
  await ensureWorkspacesPgSchema();
  const org = await verifyOrgMembership(params.orgId, params.sittoAccountId, 403);
  const wsPool = getWorkspacesPgPool();
  const limit = Math.min(Math.max(1, Math.trunc(params.limit ?? 50)), 100);
  const offset = Math.max(0, Math.trunc(params.offset ?? 0));

  const res = await runWorkspacesQuery<RawSeatPlanRow>(
    wsPool,
    'seats.list_plans',
    `SELECT * FROM ws_seat_plans
      WHERE org_id = $1
      ORDER BY active DESC, updated_at DESC
      LIMIT $2 OFFSET $3`,
    [org.orgId, limit, offset]
  );

  return hydrateSeatPlans(res.rows);
}

export async function createSeatPlan(params: {
  orgId: string;
  actorAccountId: string;
  teamId?: string | null;
  teamName: string;
  seatLimit: number;
  monthlyCreditSeatPyg?: number;
}): Promise<SeatPlanDto> {
  await ensureWorkspacesPgSchema();
  const org = await assertOrgAdminOrLeadRole(params.orgId, params.actorAccountId);
  const cleanTeamName = String(params.teamName ?? '').trim().slice(0, 120);
  if (cleanTeamName.length < 2) {
    throw new WorkspacesPgError(
      422,
      'INVALID_SEAT_TEAM_NAME',
      'El nombre de la célula o equipo debe tener al menos 2 caracteres.'
    );
  }
  const seatLimit = Math.trunc(Number(params.seatLimit ?? 0));
  if (!Number.isFinite(seatLimit) || seatLimit < 1 || seatLimit > 1000) {
    throw new WorkspacesPgError(
      422,
      'INVALID_SEAT_LIMIT',
      'El cupo de asientos debe estar entre 1 y 1000.'
    );
  }
  const monthlyCredit = Math.max(
    0,
    Math.trunc(Number(params.monthlyCreditSeatPyg ?? 0))
  );
  const validTeamId =
    params.teamId && String(params.teamId).trim() !== ''
      ? assertUuid(String(params.teamId), 'teamId')
      : null;

  const planId = generateUuidV7();
  const row = await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId, activeOrgIds: [org.orgId] },
    'seats.create_plan',
    async (client) => {
      const sub = await ensureOrgSubscriptionTx(client, org.orgId);
      if (seatLimit > Number(sub.seat_limit)) {
        throw new WorkspacesPgError(
          403,
          'PLAN_LIMIT_REACHED',
          `El cupo solicitado (${seatLimit}) supera el límite de asientos del plan ${sub.plan_code} (${sub.seat_limit}).`
        );
      }

      if (validTeamId) {
        const teamRes = await runWorkspacesQuery<{ org_id: string | null }>(
          client,
          'seats.create_plan.check_team',
          `SELECT org_id FROM ws_teams WHERE team_id = $1 LIMIT 1`,
          [validTeamId]
        );
        if (teamRes.rows.length === 0 || teamRes.rows[0].org_id !== org.orgId) {
          throw new WorkspacesPgError(
            422,
            'INVALID_TEAM_ORG',
            'El equipo vinculado debe pertenecer a la misma organización.'
          );
        }
      }

      const insRes = await runWorkspacesQuery<RawSeatPlanRow>(
        client,
        'seats.create_plan.insert',
        `INSERT INTO ws_seat_plans (
           plan_id, org_id, team_id, team_name, seat_limit, monthly_credit_seat_pyg, active, version, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, 1, $7)
         RETURNING *`,
        [
          planId,
          org.orgId,
          validTeamId,
          cleanTeamName,
          seatLimit,
          monthlyCredit,
          params.actorAccountId,
        ]
      );
      return insRes.rows[0];
    }
  );

  const hydrated = await hydrateSeatPlans([row]);
  return hydrated[0];
}

export async function updateSeatPlan(params: {
  planId: string;
  actorAccountId: string;
  teamName?: string;
  seatLimit?: number;
  monthlyCreditSeatPyg?: number;
  active?: boolean;
  expectedVersion?: number;
}): Promise<SeatPlanDto> {
  const validPlanId = assertUuid(params.planId, 'planId');
  await ensureWorkspacesPgSchema();

  const updatedRow = await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId },
    'seats.update_plan',
    async (client) => {
      const lockRes = await runWorkspacesQuery<RawSeatPlanRow>(
        client,
        'seats.update_plan.lock',
        `SELECT * FROM ws_seat_plans WHERE plan_id = $1 FOR UPDATE`,
        [validPlanId]
      );
      if (lockRes.rows.length === 0) {
        throw new WorkspacesPgError(
          404,
          'SEAT_PLAN_NOT_FOUND',
          'Plan de asientos no encontrado.'
        );
      }
      const current = lockRes.rows[0];
      await assertOrgAdminOrLeadRole(current.org_id, params.actorAccountId);

      if (
        params.expectedVersion !== undefined &&
        Number(params.expectedVersion) !== Number(current.version ?? 1)
      ) {
        throw new WorkspacesPgError(
          409,
          'VERSION_CONFLICT',
          'El plan de asientos fue modificado por otro administrador.'
        );
      }

      const nextName =
        params.teamName !== undefined
          ? String(params.teamName).trim().slice(0, 120)
          : current.team_name;
      if (nextName.length < 2) {
        throw new WorkspacesPgError(
          422,
          'INVALID_SEAT_TEAM_NAME',
          'El nombre del equipo debe tener al menos 2 caracteres.'
        );
      }

      const nextLimit =
        params.seatLimit !== undefined
          ? Math.trunc(Number(params.seatLimit))
          : Number(current.seat_limit);
      if (!Number.isFinite(nextLimit) || nextLimit < 1 || nextLimit > 1000) {
        throw new WorkspacesPgError(
          422,
          'INVALID_SEAT_LIMIT',
          'El cupo de asientos debe estar entre 1 y 1000.'
        );
      }

      const cntRes = await runWorkspacesQuery<{ cnt: number }>(
        client,
        'seats.update_plan.count_assigned',
        `SELECT COUNT(*)::int AS cnt FROM ws_seat_assignments WHERE plan_id = $1`,
        [validPlanId]
      );
      const assigned = Number(cntRes.rows[0]?.cnt ?? 0);
      if (nextLimit < assigned) {
        throw new WorkspacesPgError(
          409,
          'SEAT_LIMIT_BELOW_ASSIGNED',
          `No puedes reducir el cupo a ${nextLimit} porque hay ${assigned} asientos asignados.`
        );
      }

      const nextCredit =
        params.monthlyCreditSeatPyg !== undefined
          ? Math.max(0, Math.trunc(Number(params.monthlyCreditSeatPyg)))
          : Number(current.monthly_credit_seat_pyg ?? 0);
      const nextActive =
        params.active !== undefined ? Boolean(params.active) : Boolean(current.active);

      const updRes = await runWorkspacesQuery<RawSeatPlanRow>(
        client,
        'seats.update_plan.save',
        `UPDATE ws_seat_plans
            SET team_name = $2,
                seat_limit = $3,
                monthly_credit_seat_pyg = $4,
                active = $5,
                version = version + 1,
                updated_at = NOW()
          WHERE plan_id = $1
          RETURNING *`,
        [validPlanId, nextName, nextLimit, nextCredit, nextActive]
      );
      return updRes.rows[0];
    }
  );

  const hydrated = await hydrateSeatPlans([updatedRow]);
  return hydrated[0];
}

export async function deleteSeatPlan(params: {
  planId: string;
  actorAccountId: string;
}): Promise<void> {
  const validPlanId = assertUuid(params.planId, 'planId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId },
    'seats.delete_plan',
    async (client) => {
      const res = await runWorkspacesQuery<{ plan_id: string; org_id: string }>(
        client,
        'seats.delete_plan.lock',
        `SELECT plan_id, org_id FROM ws_seat_plans WHERE plan_id = $1 FOR UPDATE`,
        [validPlanId]
      );
      if (res.rows.length === 0) {
        throw new WorkspacesPgError(
          404,
          'SEAT_PLAN_NOT_FOUND',
          'Plan de asientos no encontrado.'
        );
      }
      await assertOrgAdminOrLeadRole(res.rows[0].org_id, params.actorAccountId);
      await runWorkspacesQuery(
        client,
        'seats.delete_plan.delete',
        `DELETE FROM ws_seat_plans WHERE plan_id = $1`,
        [validPlanId]
      );
    }
  );
}

export async function listSeatAssignments(params: {
  planId: string;
  sittoAccountId: string;
}): Promise<SeatAssignmentDto[]> {
  const validPlanId = assertUuid(params.planId, 'planId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const planRes = await runWorkspacesQuery<RawSeatPlanRow>(
    wsPool,
    'seats.list_assignments.plan',
    `SELECT * FROM ws_seat_plans WHERE plan_id = $1 LIMIT 1`,
    [validPlanId]
  );
  if (planRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'SEAT_PLAN_NOT_FOUND',
      'Plan de asientos no encontrado.'
    );
  }
  await verifyOrgMembership(planRes.rows[0].org_id, params.sittoAccountId, 403);
  const hydrated = await hydrateSeatPlans([planRes.rows[0]]);
  return hydrated[0]?.assignments ?? [];
}

export async function assignSeatMember(params: {
  planId: string;
  actorAccountId: string;
  identifier?: string;
  sittoAccountId?: string;
}): Promise<SeatAssignmentDto> {
  const validPlanId = assertUuid(params.planId, 'planId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const preRes = await runWorkspacesQuery<{ plan_id: string; org_id: string }>(
    wsPool,
    'seats.assign.lookup_plan',
    `SELECT plan_id, org_id FROM ws_seat_plans WHERE plan_id = $1 LIMIT 1`,
    [validPlanId]
  );
  if (preRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'SEAT_PLAN_NOT_FOUND',
      'Plan de asientos no encontrado.'
    );
  }
  const orgId = preRes.rows[0].org_id;
  await assertOrgAdminOrLeadRole(orgId, params.actorAccountId);

  let targetAccountId: string;
  if (params.sittoAccountId && UUID_REGEX.test(params.sittoAccountId)) {
    targetAccountId = params.sittoAccountId;
  } else {
    const resolved = await resolveIamAccountByIdentifier(
      String(params.identifier ?? '')
    );
    targetAccountId = resolved.sittoAccountId;
  }
  await verifyOrgMembership(orgId, targetAccountId, 422);

  await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId, activeOrgIds: [orgId] },
    'seats.assign_member',
    async (client) => {
      // Orden determinístico de bloqueos: ws_org_subscriptions -> ws_seat_plans
      await assertOrgSeatLimitTx(client, orgId, 1);

      const planLock = await runWorkspacesQuery<RawSeatPlanRow>(
        client,
        'seats.assign.lock_plan',
        `SELECT * FROM ws_seat_plans WHERE plan_id = $1 FOR UPDATE`,
        [validPlanId]
      );
      if (planLock.rows.length === 0) {
        throw new WorkspacesPgError(
          404,
          'SEAT_PLAN_NOT_FOUND',
          'Plan de asientos no encontrado.'
        );
      }
      const plan = planLock.rows[0];
      if (!plan.active) {
        throw new WorkspacesPgError(
          409,
          'SEAT_PLAN_INACTIVE',
          'El plan de asientos está pausado.'
        );
      }

      const existingRes = await runWorkspacesQuery<{ assignment_id: string }>(
        client,
        'seats.assign.check_dup',
        `SELECT assignment_id FROM ws_seat_assignments WHERE plan_id = $1 AND sitto_account_id = $2 LIMIT 1`,
        [validPlanId, targetAccountId]
      );
      if (existingRes.rows.length > 0) {
        throw new WorkspacesPgError(
          409,
          'SEAT_ALREADY_ASSIGNED',
          'La persona ya ocupa un asiento en este plan.'
        );
      }

      const planCntRes = await runWorkspacesQuery<{ cnt: number }>(
        client,
        'seats.assign.count_plan',
        `SELECT COUNT(*)::int AS cnt FROM ws_seat_assignments WHERE plan_id = $1`,
        [validPlanId]
      );
      const currentPlanCount = Number(planCntRes.rows[0]?.cnt ?? 0);
      if (currentPlanCount >= Number(plan.seat_limit)) {
        throw new WorkspacesPgError(
          409,
          'SEAT_PLAN_LIMIT_REACHED',
          `El equipo "${plan.team_name}" alcanzó su cupo máximo (${currentPlanCount}/${plan.seat_limit}).`
        );
      }

      await runWorkspacesQuery(
        client,
        'seats.assign.insert',
        `INSERT INTO ws_seat_assignments (
           assignment_id, plan_id, sitto_account_id, assigned_by
         ) VALUES ($1, $2, $3, $4)`,
        [generateUuidV7(), validPlanId, targetAccountId, params.actorAccountId]
      );
      await runWorkspacesQuery(
        client,
        'seats.assign.touch_plan',
        `UPDATE ws_seat_plans SET updated_at = NOW() WHERE plan_id = $1`,
        [validPlanId]
      );
    }
  );

  const list = await listSeatAssignments({
    planId: validPlanId,
    sittoAccountId: params.actorAccountId,
  });
  const created = list.find((a) => a.sittoAccountId === targetAccountId);
  if (!created) {
    throw new WorkspacesPgError(
      500,
      'SEAT_ASSIGNMENT_LOAD_FAILED',
      'No se pudo recuperar el asiento asignado.'
    );
  }
  return created;
}

export async function revokeSeatMember(params: {
  planId: string;
  actorAccountId: string;
  targetAccountId: string;
}): Promise<void> {
  const validPlanId = assertUuid(params.planId, 'planId');
  const validTargetId = assertUuid(params.targetAccountId, 'targetAccountId');
  await ensureWorkspacesPgSchema();

  await withWorkspacesTx(
    { sittoAccountId: params.actorAccountId },
    'seats.revoke_member',
    async (client) => {
      const planRes = await runWorkspacesQuery<{ org_id: string }>(
        client,
        'seats.revoke.lock_plan',
        `SELECT org_id FROM ws_seat_plans WHERE plan_id = $1 FOR UPDATE`,
        [validPlanId]
      );
      if (planRes.rows.length === 0) {
        throw new WorkspacesPgError(
          404,
          'SEAT_PLAN_NOT_FOUND',
          'Plan de asientos no encontrado.'
        );
      }
      await assertOrgAdminOrLeadRole(planRes.rows[0].org_id, params.actorAccountId);
      const delRes = await runWorkspacesQuery(
        client,
        'seats.revoke.delete',
        `DELETE FROM ws_seat_assignments WHERE plan_id = $1 AND sitto_account_id = $2`,
        [validPlanId, validTargetId]
      );
      if (delRes.rowCount === 0) {
        throw new WorkspacesPgError(
          404,
          'SEAT_ASSIGNMENT_NOT_FOUND',
          'El integrante no tiene un asiento asignado en este plan.'
        );
      }
    }
  );
}
