import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteTeam,
  getTeamDetail,
  updateTeam,
} from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.detail' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const detail = await getTeamDetail({
      teamId: context.params.teamId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, ...detail, meta: { requestId } }, { status: 200 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const team = await updateTeam({
      teamId: context.params.teamId,
      sittoAccountId: actor.sittoAccountId,
      name: body?.name as string | undefined,
      area: body?.area as string | undefined,
      description: body?.description as string | undefined,
      color: body?.color as string | undefined,
      status: body?.status as never,
      erpDepartmentRef: body?.erpDepartmentRef as string | null | undefined,
    });

    return NextResponse.json({ ok: true, team, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await deleteTeam({
      teamId: context.params.teamId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
