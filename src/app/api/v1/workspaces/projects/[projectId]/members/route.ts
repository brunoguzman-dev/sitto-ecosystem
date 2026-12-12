import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  addProjectMemberByIdentifier,
  listProjectMembers,
  removeProjectMember,
  updateProjectMember,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.members.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const members = await listProjectMembers({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, members, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.members.add' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const member = await addProjectMemberByIdentifier({
      projectId: context.params.projectId,
      actorAccountId: actor.sittoAccountId,
      identifier: String(body?.identifier ?? body?.handle ?? body?.email ?? ''),
      projectRole: body?.projectRole as never,
      workModality: body?.workModality as never,
      weeklySchedule: body?.weeklySchedule as never,
    });

    return NextResponse.json({ ok: true, member, meta: { requestId } }, { status: 201 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.members.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const member = await updateProjectMember({
      projectId: context.params.projectId,
      actorAccountId: actor.sittoAccountId,
      targetAccountId: String(body?.sittoAccountId ?? actor.sittoAccountId),
      projectRole: body?.projectRole as never,
      workModality: body?.workModality as never,
      weeklySchedule: body?.weeklySchedule as never,
    });

    return NextResponse.json({ ok: true, member, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.members.remove' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await req.json().catch(() => ({}));
    const targetAccountId =
      req.nextUrl.searchParams.get('sittoAccountId') ??
      (body as Record<string, string>)?.sittoAccountId ??
      '';

    await removeProjectMember({
      projectId: context.params.projectId,
      actorAccountId: actor.sittoAccountId,
      targetAccountId,
    });

    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
