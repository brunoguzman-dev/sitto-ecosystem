import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  linkProjectToInitiative,
  unlinkProjectFromInitiative,
} from '@/modules/workspaces/workspaces-initiatives-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.projects.link' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<{ projectId?: string }>(req);
    const initiative = await linkProjectToInitiative({
      initiativeId: context.params.initiativeId,
      projectId: String(body?.projectId ?? ''),
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
    });
    return NextResponse.json({ ok: true, initiative, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.projects.unlink' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const projectId = req.nextUrl.searchParams.get('projectId') ?? '';
    const initiative = await unlinkProjectFromInitiative({
      initiativeId: context.params.initiativeId,
      projectId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
    });
    return NextResponse.json({ ok: true, initiative, meta: { requestId } }, { status: 200 });
  });
}
