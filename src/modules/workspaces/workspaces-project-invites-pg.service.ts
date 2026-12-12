import { generateUuidV7, randomBase64Url, sha256Hex } from '@/iam/crypto';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import { withWorkspacesTx } from '@/modules/workspaces/workspaces-db';
import {
  assertUuid,
  toIso,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-errors';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  assertProjectAccess,
  hydrateIamProfilesMap,
  hydrateOrgNamesMap,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  resolveEffectiveProjectRole,
  type ProjectRole,
  type ProjectStatus,
  type ProjectVisibility,
  type TeamAccessRole,
} from '@/modules/workspaces/workspaces-rbac';

export type ProjectInviteStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'REVOKED'
  | 'EXPIRED';

const ALLOWED_PROJECT_INVITE_ROLES: ReadonlySet<ProjectRole> = new Set<ProjectRole>([
  'ADMIN',
  'LEAD',
  'EDITOR',
  'COLLABORATOR',
  'MEMBER',
  'VIEWER',
]);

export interface ProjectInviteDto {
  projectInviteId: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  orgId: string | null;
  orgLegalName: string | null;
  tokenHint: string;
  targetEmail: string | null;
  targetHandle: string | null;
  presetRole: ProjectRole;
  status: ProjectInviteStatus;
  invitedBy: string;
  invitedByName: string;
  invitedByHandle: string;
  expiresAt: string;
  createdAt: string;
}

export interface ProjectAccessMapItemDto {
  projectId: string;
  code: string;
  name: string;
  color: string;
  orgId: string | null;
  orgLegalName: string | null;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  effectiveRole: ProjectRole;
  directRole: ProjectRole | null;
  accessSource: 'DIRECT' | 'TEAM' | 'ORGANIZATION';
  teamNames: string[];
  memberCount: number;
}

export interface ProjectAccessMapDto {
  sittoAccountId: string;
  projects: ProjectAccessMapItemDto[];
  pendingInvitesCount: number;
}

interface RawInviteJoinRow {
  project_invite_id: string;
  project_id: string;
  project_code: string;
  project_name: string;
  org_id: string | null;
  token_hint: string;
  target_email: string | null;
  target_handle: string | null;
  preset_role: ProjectRole;
  status: ProjectInviteStatus;
  invited_by: string;
  expires_at: Date | string;
  created_at: Date | string;
}

function normalizePresetRole(role?: string | null): ProjectRole {
  const candidate = String(role ?? 'MEMBER').trim().toUpperCase() as ProjectRole;
  if (!ALLOWED_PROJECT_INVITE_ROLES.has(candidate)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_PROJECT_ROLE',
      'Rol de proyecto inválido para la invitación.'
    );
  }
  return candidate;
}

async function expireStaleInvites(): Promise<void> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  await pool.query(
    `UPDATE ws_project_invites
        SET status = 'EXPIRED'
      WHERE status = 'PENDING'
        AND expires_at < NOW()`
  );
}

async function hydrateInvites(rows: RawInviteJoinRow[]): Promise<ProjectInviteDto[]> {
  if (rows.length === 0) return [];
  const [orgNames, profiles] = await Promise.all([
    hydrateOrgNamesMap(rows.map((r) => r.org_id)),
    hydrateIamProfilesMap(rows.map((r) => r.invited_by)),
  ]);

  return rows.map((row) => {
    const inviter = profiles.get(row.invited_by);
    return {
      projectInviteId: row.project_invite_id,
      projectId: row.project_id,
      projectCode: row.project_code,
      projectName: row.project_name,
      orgId: row.org_id,
      orgLegalName: row.org_id ? orgNames.get(row.org_id) ?? 'Empresa Sitto' : null,
      tokenHint: row.token_hint,
      targetEmail: row.target_email,
      targetHandle: row.target_handle,
      presetRole: row.preset_role,
      status: row.status,
      invitedBy: row.invited_by,
      invitedByName: inviter?.fullName ?? 'Administrador Sitto',
      invitedByHandle: inviter?.handle ?? 'sitto',
      expiresAt: toIso(row.expires_at),
      createdAt: toIso(row.created_at),
    };
  });
}

async function getAccountIdentity(sittoAccountId: string): Promise<{
  sittoAccountId: string;
  primaryEmail: string;
  handle: string;
}> {
  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    sitto_account_id: string;
    primary_email: string;
    handle: string;
  }>(
    `SELECT sitto_account_id, primary_email, handle
       FROM iam_accounts
      WHERE sitto_account_id = $1
        AND status <> 'DELETED'
      LIMIT 1`,
    [sittoAccountId]
  );
  if (res.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'ACCOUNT_NOT_FOUND',
      'Cuenta Sitto ID no encontrada.'
    );
  }
  return {
    sittoAccountId: res.rows[0].sitto_account_id,
    primaryEmail: res.rows[0].primary_email.toLowerCase(),
    handle: res.rows[0].handle.toLowerCase(),
  };
}

export async function listProjectInvites(
  projectId: string,
  sittoAccountId: string
): Promise<ProjectInviteDto[]> {
  const validProjectId = assertUuid(projectId, 'projectId');
  const access = await assertProjectAccess(validProjectId, sittoAccountId);
  if (!access.permissions.canManageMembersAndTeams) {
    return [];
  }

  await expireStaleInvites();
  const pool = getWorkspacesPgPool();
  const res = await pool.query<RawInviteJoinRow>(
    `SELECT i.project_invite_id,
            i.project_id,
            p.code AS project_code,
            p.name AS project_name,
            i.org_id,
            i.token_hint,
            i.target_email,
            i.target_handle,
            i.preset_role,
            i.status,
            i.invited_by,
            i.expires_at,
            i.created_at
       FROM ws_project_invites i
       JOIN ws_projects p ON p.project_id = i.project_id
      WHERE i.project_id = $1
      ORDER BY i.created_at DESC
      LIMIT 50`,
    [validProjectId]
  );

  return hydrateInvites(res.rows);
}

export async function createProjectInvite(input: {
  projectId: string;
  invitedBy: string;
  identifier?: string | null;
  presetRole?: ProjectRole;
  ttlDays?: number;
}): Promise<{ invite: ProjectInviteDto; rawToken: string; invitePath: string }> {
  const validProjectId = assertUuid(input.projectId, 'projectId');
  const access = await assertProjectAccess(validProjectId, input.invitedBy);
  if (!access.permissions.canManageMembersAndTeams) {
    throw new WorkspacesPgError(
      403,
      'PROJECT_FORBIDDEN',
      'Solo administradores o líderes del proyecto pueden crear invitaciones.'
    );
  }

  const presetRole = normalizePresetRole(input.presetRole);
  const rawIdentifier = String(input.identifier ?? '').trim();
  let targetEmail: string | null = null;
  let targetHandle: string | null = null;

  if (rawIdentifier.length > 0) {
    if (rawIdentifier.includes('@') && !rawIdentifier.startsWith('@')) {
      targetEmail = rawIdentifier.toLowerCase();
    } else {
      targetHandle = rawIdentifier.replace(/^@+/, '').toLowerCase();
      if (!targetHandle) {
        throw new WorkspacesPgError(
          422,
          'INVALID_IDENTIFIER',
          'Indica un @handle o correo válido para dirigir la invitación.'
        );
      }
    }
  }

  const ttlDays = Math.min(30, Math.max(1, Math.round(input.ttlDays ?? 7)));
  const rawToken = `PRJ-${randomBase64Url(18)}`;
  const tokenHash = await sha256Hex(rawToken);
  const tokenHint = `${rawToken.slice(0, 8)}…${rawToken.slice(-4)}`;
  const inviteId = generateUuidV7();
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  await pool.query(
    `INSERT INTO ws_project_invites (
       project_invite_id, project_id, org_id, token_hash_sha256, token_hint,
       target_email, target_handle, preset_role, status, invited_by, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9, $10)`,
    [
      inviteId,
      validProjectId,
      access.project.org_id ?? null,
      tokenHash,
      tokenHint,
      targetEmail,
      targetHandle,
      presetRole,
      input.invitedBy,
      expiresAt,
    ]
  );

  const inserted = await pool.query<RawInviteJoinRow>(
    `SELECT i.project_invite_id,
            i.project_id,
            p.code AS project_code,
            p.name AS project_name,
            i.org_id,
            i.token_hint,
            i.target_email,
            i.target_handle,
            i.preset_role,
            i.status,
            i.invited_by,
            i.expires_at,
            i.created_at
       FROM ws_project_invites i
       JOIN ws_projects p ON p.project_id = i.project_id
      WHERE i.project_invite_id = $1
      LIMIT 1`,
    [inviteId]
  );

  const hydrated = await hydrateInvites(inserted.rows);
  return {
    invite: hydrated[0],
    rawToken,
    invitePath: `/workspaces?invite=${encodeURIComponent(rawToken)}`,
  };
}

export async function revokeProjectInvite(input: {
  projectId: string;
  projectInviteId: string;
  actorAccountId: string;
}): Promise<void> {
  const validProjectId = assertUuid(input.projectId, 'projectId');
  const validInviteId = assertUuid(input.projectInviteId, 'projectInviteId');
  const access = await assertProjectAccess(validProjectId, input.actorAccountId);
  if (!access.permissions.canManageMembersAndTeams) {
    throw new WorkspacesPgError(
      403,
      'PROJECT_FORBIDDEN',
      'Solo administradores o líderes del proyecto pueden revocar invitaciones.'
    );
  }

  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  const res = await pool.query(
    `UPDATE ws_project_invites
        SET status = 'REVOKED'
      WHERE project_invite_id = $1
        AND project_id = $2
        AND status = 'PENDING'`,
    [validInviteId, validProjectId]
  );

  if (res.rowCount === 0) {
    throw new WorkspacesPgError(
      404,
      'INVITE_NOT_FOUND',
      'La invitación ya fue procesada o no existe en este proyecto.'
    );
  }
}

export async function listMyPendingProjectInvites(
  sittoAccountId: string
): Promise<ProjectInviteDto[]> {
  await expireStaleInvites();
  const identity = await getAccountIdentity(sittoAccountId);
  const pool = getWorkspacesPgPool();

  const res = await pool.query<RawInviteJoinRow>(
    `SELECT i.project_invite_id,
            i.project_id,
            p.code AS project_code,
            p.name AS project_name,
            i.org_id,
            i.token_hint,
            i.target_email,
            i.target_handle,
            i.preset_role,
            i.status,
            i.invited_by,
            i.expires_at,
            i.created_at
       FROM ws_project_invites i
       JOIN ws_projects p ON p.project_id = i.project_id
      WHERE i.status = 'PENDING'
        AND i.expires_at >= NOW()
        AND (
          LOWER(i.target_email) = $1
          OR LOWER(i.target_handle) = $2
        )
      ORDER BY i.created_at DESC
      LIMIT 40`,
    [identity.primaryEmail, identity.handle]
  );

  return hydrateInvites(res.rows);
}

export async function respondToProjectInvite(input: {
  projectInviteId: string;
  sittoAccountId: string;
  action: 'ACCEPT' | 'DECLINE';
}): Promise<{ status: 'ACCEPTED' | 'DECLINED'; projectId: string; projectCode: string }> {
  const validInviteId = assertUuid(input.projectInviteId, 'projectInviteId');
  await expireStaleInvites();
  const identity = await getAccountIdentity(input.sittoAccountId);

  return withWorkspacesTx(
    { sittoAccountId: input.sittoAccountId, activeOrgIds: [] },
    'workspaces.project_invites.respond',
    async (client) => {
    const res = await client.query<{
      project_invite_id: string;
      project_id: string;
      org_id: string | null;
      target_email: string | null;
      target_handle: string | null;
      preset_role: ProjectRole;
      status: ProjectInviteStatus;
      expires_at: Date | string;
      project_code: string;
    }>(
      `SELECT i.project_invite_id, i.project_id, i.org_id,
              i.target_email, i.target_handle, i.preset_role, i.status, i.expires_at,
              p.code AS project_code
         FROM ws_project_invites i
         JOIN ws_projects p ON p.project_id = i.project_id
        WHERE i.project_invite_id = $1
        FOR UPDATE`,
      [validInviteId]
    );

    if (res.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'INVITE_NOT_FOUND',
        'La invitación al proyecto no existe.'
      );
    }

    const inv = res.rows[0];
    if (inv.status !== 'PENDING') {
      throw new WorkspacesPgError(
        409,
        'INVITE_ALREADY_PROCESSED',
        `La invitación ya se encuentra en estado ${inv.status}.`
      );
    }

    if (new Date(inv.expires_at).getTime() < Date.now()) {
      await client.query(
        `UPDATE ws_project_invites SET status = 'EXPIRED' WHERE project_invite_id = $1`,
        [inv.project_invite_id]
      );
      throw new WorkspacesPgError(
        410,
        'INVITE_EXPIRED',
        'La invitación al proyecto ha expirado.'
      );
    }

    const matchesEmail =
      inv.target_email && inv.target_email.toLowerCase() === identity.primaryEmail;
    const matchesHandle =
      inv.target_handle && inv.target_handle.toLowerCase() === identity.handle;
    if (!matchesEmail && !matchesHandle) {
      throw new WorkspacesPgError(
        403,
        'INVITE_FORBIDDEN',
        'Esta invitación corresponde a otra cuenta Sitto ID.'
      );
    }

    const nextStatus = input.action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
    if (input.action === 'ACCEPT') {
      await client.query(
        `INSERT INTO ws_project_members (
           project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
         ) VALUES ($1, $2, $3, 'HIBRIDO', '{}'::jsonb, NOW(), NOW())
         ON CONFLICT (project_id, sitto_account_id) DO UPDATE
           SET project_role = EXCLUDED.project_role,
               updated_at = NOW()`,
        [inv.project_id, input.sittoAccountId, inv.preset_role]
      );
    }

    await client.query(
      `UPDATE ws_project_invites SET status = $2 WHERE project_invite_id = $1`,
      [inv.project_invite_id, nextStatus]
    );

    return {
      status: nextStatus,
      projectId: inv.project_id,
      projectCode: inv.project_code,
    };
  });
}

export async function redeemProjectInviteByToken(input: {
  token: string;
  sittoAccountId: string;
}): Promise<{ projectId: string; projectCode: string; projectName: string; role: ProjectRole }> {
  const cleanToken = String(input.token ?? '').trim();
  if (!cleanToken) {
    throw new WorkspacesPgError(
      422,
      'INVALID_INVITE_TOKEN',
      'Ingresá un token de invitación de proyecto válido.'
    );
  }
  await expireStaleInvites();
  const identity = await getAccountIdentity(input.sittoAccountId);
  const tokenHash = await sha256Hex(cleanToken);

  return withWorkspacesTx(
    { sittoAccountId: input.sittoAccountId, activeOrgIds: [] },
    'workspaces.project_invites.redeem',
    async (client) => {
    const res = await client.query<{
      project_invite_id: string;
      project_id: string;
      org_id: string | null;
      target_email: string | null;
      target_handle: string | null;
      preset_role: ProjectRole;
      status: ProjectInviteStatus;
      expires_at: Date | string;
      project_code: string;
      project_name: string;
    }>(
      `SELECT i.project_invite_id, i.project_id, i.org_id,
              i.target_email, i.target_handle, i.preset_role, i.status, i.expires_at,
              p.code AS project_code, p.name AS project_name
         FROM ws_project_invites i
         JOIN ws_projects p ON p.project_id = i.project_id
        WHERE i.token_hash_sha256 = $1
        FOR UPDATE`,
      [tokenHash]
    );

    if (res.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'INVITE_NOT_FOUND',
        'El token de invitación de proyecto no existe o ya no es válido.'
      );
    }

    const inv = res.rows[0];
    if (inv.status !== 'PENDING') {
      throw new WorkspacesPgError(
        409,
        'INVITE_ALREADY_PROCESSED',
        `La invitación ya fue utilizada (${inv.status}).`
      );
    }
    if (new Date(inv.expires_at).getTime() < Date.now()) {
      await client.query(
        `UPDATE ws_project_invites SET status = 'EXPIRED' WHERE project_invite_id = $1`,
        [inv.project_invite_id]
      );
      throw new WorkspacesPgError(
        410,
        'INVITE_EXPIRED',
        'El enlace de invitación ha expirado.'
      );
    }

    if (inv.target_email || inv.target_handle) {
      const matchesEmail =
        inv.target_email && inv.target_email.toLowerCase() === identity.primaryEmail;
      const matchesHandle =
        inv.target_handle && inv.target_handle.toLowerCase() === identity.handle;
      if (!matchesEmail && !matchesHandle) {
        throw new WorkspacesPgError(
          403,
          'INVITE_FORBIDDEN',
          'Esta invitación dirigida corresponde a otra cuenta Sitto ID.'
        );
      }
    }

    await client.query(
      `INSERT INTO ws_project_members (
         project_id, sitto_account_id, project_role, work_modality, weekly_schedule_json, joined_at, updated_at
       ) VALUES ($1, $2, $3, 'HIBRIDO', '{}'::jsonb, NOW(), NOW())
       ON CONFLICT (project_id, sitto_account_id) DO UPDATE
         SET project_role = EXCLUDED.project_role,
             updated_at = NOW()`,
      [inv.project_id, input.sittoAccountId, inv.preset_role]
    );

    await client.query(
      `UPDATE ws_project_invites SET status = 'ACCEPTED' WHERE project_invite_id = $1`,
      [inv.project_invite_id]
    );

    return {
      projectId: inv.project_id,
      projectCode: inv.project_code,
      projectName: inv.project_name,
      role: inv.preset_role,
    };
  });
}

export async function getMyProjectAccessMap(
  sittoAccountId: string,
  activeOrgIds: string[]
): Promise<ProjectAccessMapDto> {
  await expireStaleInvites();
  const identity = await getAccountIdentity(sittoAccountId);
  const pool = getWorkspacesPgPool();

  const validOrgIds = activeOrgIds.filter((id) => typeof id === 'string' && id.length > 0);
  const [projRes, pendingRes] = await Promise.all([
    pool.query<{
      project_id: string;
      code: string;
      name: string;
      color: string;
      org_id: string | null;
      status: ProjectStatus;
      visibility: ProjectVisibility;
      direct_role: ProjectRole | null;
      team_roles: TeamAccessRole[] | null;
      team_names: string[] | null;
      member_count: string;
    }>(
      `SELECT p.project_id,
              p.code,
              p.name,
              p.color,
              p.org_id,
              p.status,
              p.visibility,
              dm.project_role AS direct_role,
              COALESCE(
                ARRAY_AGG(DISTINCT pt.access_role) FILTER (WHERE pt.access_role IS NOT NULL),
                ARRAY[]::VARCHAR[]
              ) AS team_roles,
              COALESCE(
                ARRAY_AGG(DISTINCT t.name) FILTER (WHERE t.name IS NOT NULL),
                ARRAY[]::VARCHAR[]
              ) AS team_names,
              (SELECT COUNT(*) FROM ws_project_members pm2 WHERE pm2.project_id = p.project_id)::TEXT AS member_count
         FROM ws_projects p
    LEFT JOIN ws_project_members dm
           ON dm.project_id = p.project_id AND dm.sitto_account_id = $1
    LEFT JOIN ws_project_teams pt ON pt.project_id = p.project_id
    LEFT JOIN ws_teams t ON t.team_id = pt.team_id AND t.status = 'ACTIVE'
    LEFT JOIN ws_team_members tm ON tm.team_id = t.team_id AND tm.sitto_account_id = $1
        WHERE dm.sitto_account_id IS NOT NULL
           OR tm.sitto_account_id IS NOT NULL
           OR (p.visibility = 'ORGANIZATION' AND p.org_id = ANY($2::uuid[]))
        GROUP BY p.project_id, dm.project_role
        ORDER BY p.updated_at DESC
        LIMIT 80`,
      [sittoAccountId, validOrgIds]
    ),
    pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::TEXT AS cnt
         FROM ws_project_invites
        WHERE status = 'PENDING'
          AND expires_at >= NOW()
          AND (LOWER(target_email) = $1 OR LOWER(target_handle) = $2)`,
      [identity.primaryEmail, identity.handle]
    ),
  ]);

  const orgNames = await hydrateOrgNamesMap(projRes.rows.map((r) => r.org_id));

  const projects: ProjectAccessMapItemDto[] = [];
  for (const row of projRes.rows) {
    const teamRoles = (row.team_roles ?? []).filter(Boolean);
    const hasOrgVisibility =
      row.visibility === 'ORGANIZATION' &&
      Boolean(row.org_id && validOrgIds.includes(row.org_id));
    const effectiveRole = resolveEffectiveProjectRole(
      row.direct_role,
      teamRoles,
      hasOrgVisibility
    );
    if (!effectiveRole) continue;

    const accessSource: 'DIRECT' | 'TEAM' | 'ORGANIZATION' = row.direct_role
      ? 'DIRECT'
      : teamRoles.length > 0
      ? 'TEAM'
      : 'ORGANIZATION';

    projects.push({
      projectId: row.project_id,
      code: row.code,
      name: row.name,
      color: row.color,
      orgId: row.org_id,
      orgLegalName: row.org_id ? orgNames.get(row.org_id) ?? 'Empresa Sitto' : null,
      status: row.status,
      visibility: row.visibility,
      effectiveRole,
      directRole: row.direct_role,
      accessSource,
      teamNames: (row.team_names ?? []).filter(Boolean),
      memberCount: Number.parseInt(row.member_count || '0', 10) || 0,
    });
  }

  return {
    sittoAccountId,
    projects,
    pendingInvitesCount: Number.parseInt(pendingRes.rows[0]?.cnt ?? '0', 10) || 0,
  };
}
