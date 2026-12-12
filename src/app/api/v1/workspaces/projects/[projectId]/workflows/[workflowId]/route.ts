import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteWorkflow,
  updateWorkflow,
} from '@/modules/workspaces/workspaces-workflows-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string; workflowId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.workflows.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const workflow = await updateWorkflow({
      projectId: context.params.projectId,
      workflowId: context.params.workflowId,
      sittoAccountId: actor.sittoAccountId,
      name: typeof body?.name === 'string' ? body.name : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      enforceTransitions: typeof body?.enforceTransitions === 'boolean' ? body.enforceTransitions : undefined,
      isDefault: typeof body?.isDefault === 'boolean' ? body.isDefault : undefined,
    });
    return NextResponse.json({ ok: true, workflow, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string; workflowId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.workflows.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await deleteWorkflow({
      projectId: context.params.projectId,
      workflowId: context.params.workflowId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
