import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createWorkItemType,
  getProjectTypesAndWorkflows,
} from '@/modules/workspaces/workspaces-workflows-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const data = await getProjectTypesAndWorkflows({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, ...data, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const type = await createWorkItemType({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      name: String(body?.name ?? ''),
      typeKey: typeof body?.typeKey === 'string' ? body.typeKey : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      icon: typeof body?.icon === 'string' ? body.icon : undefined,
      color: typeof body?.color === 'string' ? body.color : undefined,
      isDefault: typeof body?.isDefault === 'boolean' ? body.isDefault : undefined,
      isEpic: typeof body?.isEpic === 'boolean' ? body.isEpic : undefined,
      workflowId: (body?.workflowId as string | null | undefined) ?? undefined,
    });
    return NextResponse.json({ ok: true, type, meta: { requestId } }, { status: 201 });
  });
}
