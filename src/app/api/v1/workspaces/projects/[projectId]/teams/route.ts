import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  linkTeamToProject,
  listProjectTeams,
  unlinkTeamFromProject,
  updateProjectTeamRole,
} from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.teams.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const teams = await listProjectTeams({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, teams, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.teams.link' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const link = await linkTeamToProject({
      projectId: context.params.projectId,
      teamId: String(body?.teamId ?? ''),
      actorAccountId: actor.sittoAccountId,
      accessRole: body?.accessRole as never,
    });

    return NextResponse.json({ ok: true, link, meta: { requestId } }, { status: 201 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.teams.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const link = await updateProjectTeamRole({
      projectId: context.params.projectId,
      teamId: String(body?.teamId ?? ''),
      actorAccountId: actor.sittoAccountId,
      accessRole: body?.accessRole as never,
    });

    return NextResponse.json({ ok: true, link, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.teams.unlink' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await req.json().catch(() => ({}));
    const teamId =
      req.nextUrl.searchParams.get('teamId') ??
      (body as Record<string, string>)?.teamId ??
      '';

    await unlinkTeamFromProject({
      projectId: context.params.projectId,
      teamId,
      actorAccountId: actor.sittoAccountId,
    });

    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
