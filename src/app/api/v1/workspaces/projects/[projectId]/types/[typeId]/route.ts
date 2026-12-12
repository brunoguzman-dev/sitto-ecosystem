import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteWorkItemType,
  updateWorkItemType,
} from '@/modules/workspaces/workspaces-workflows-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string; typeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const type = await updateWorkItemType({
      projectId: context.params.projectId,
      typeId: context.params.typeId,
      sittoAccountId: actor.sittoAccountId,
      name: typeof body?.name === 'string' ? body.name : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      icon: typeof body?.icon === 'string' ? body.icon : undefined,
      color: typeof body?.color === 'string' ? body.color : undefined,
      isDefault: typeof body?.isDefault === 'boolean' ? body.isDefault : undefined,
      isEpic: typeof body?.isEpic === 'boolean' ? body.isEpic : undefined,
      isActive: typeof body?.isActive === 'boolean' ? body.isActive : undefined,
      workflowId: body?.workflowId !== undefined ? (body.workflowId as string | null) : undefined,
    });
    return NextResponse.json({ ok: true, type, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string; typeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await deleteWorkItemType({
      projectId: context.params.projectId,
      typeId: context.params.typeId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
