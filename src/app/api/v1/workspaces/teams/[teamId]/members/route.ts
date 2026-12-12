import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  addTeamMemberByIdentifier,
  listTeamMembers,
  removeTeamMember,
  updateTeamMember,
} from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.members.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const members = await listTeamMembers({
      teamId: context.params.teamId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, members, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.members.add' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const member = await addTeamMemberByIdentifier({
      teamId: context.params.teamId,
      actorAccountId: actor.sittoAccountId,
      identifier: String(body?.identifier ?? body?.handle ?? body?.email ?? ''),
      teamRole: body?.teamRole as never,
      workModality: body?.workModality as never,
      weeklyCapacityTasks: body?.weeklyCapacityTasks as number | undefined,
    });

    return NextResponse.json({ ok: true, member, meta: { requestId } }, { status: 201 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.members.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const member = await updateTeamMember({
      teamId: context.params.teamId,
      actorAccountId: actor.sittoAccountId,
      targetAccountId: String(body?.sittoAccountId ?? actor.sittoAccountId),
      teamRole: body?.teamRole as never,
      workModality: body?.workModality as never,
      weeklyCapacityTasks: body?.weeklyCapacityTasks as number | undefined,
    });

    return NextResponse.json({ ok: true, member, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.members.remove' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await req.json().catch(() => ({}));
    const targetAccountId =
      req.nextUrl.searchParams.get('sittoAccountId') ??
      (body as Record<string, string>)?.sittoAccountId ??
      '';

    await removeTeamMember({
      teamId: context.params.teamId,
      actorAccountId: actor.sittoAccountId,
      targetAccountId,
    });

    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
