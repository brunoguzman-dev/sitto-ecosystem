import { NextRequest, NextResponse } from 'next/server';
import {
  assertVerifiedOrgScope,
  parseJsonBody,
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createTeam,
  listMyTeams,
} from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const { limit, offset } = parsePaginationParams(req, 50, 100);
    const explicitOrgId = assertVerifiedOrgScope(actor, req.nextUrl.searchParams.get('orgId'));
    const scope = resolveWorkspaceScope(req, actor);
    const orgId = explicitOrgId ?? (scope.mode === 'ORG' ? scope.orgId : null);

    const teams = await listMyTeams({
      sittoAccountId: actor.sittoAccountId,
      orgId,
      limit,
      offset,
    });

    return NextResponse.json(
      {
        ok: true,
        teams,
        meta: { limit, offset, requestId },
        actorContext: {
          sittoAccountId: actor.sittoAccountId,
          handle: actor.handle,
          fullName: actor.fullName,
          companies: actor.companies,
        },
      },
      { status: 200 }
    );
  });
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const explicitOrgId = assertVerifiedOrgScope(
      actor,
      typeof body?.orgId === 'string' ? body.orgId : null
    );
    const scope = resolveWorkspaceScope(req, actor);
    const orgId = explicitOrgId ?? (scope.mode === 'ORG' ? scope.orgId : null);

    const team = await createTeam({
      sittoAccountId: actor.sittoAccountId,
      name: String(body?.name ?? ''),
      code: typeof body?.code === 'string' ? body.code : undefined,
      area: typeof body?.area === 'string' ? body.area : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      color: typeof body?.color === 'string' ? body.color : undefined,
      orgId,
      erpDepartmentRef: (body?.erpDepartmentRef as string | null | undefined) ?? null,
      initialModality: body?.initialModality as never,
      weeklyCapacityTasks: body?.weeklyCapacityTasks as number | undefined,
    });

    return NextResponse.json({ ok: true, team, meta: { requestId } }, { status: 201 });
  });
}
