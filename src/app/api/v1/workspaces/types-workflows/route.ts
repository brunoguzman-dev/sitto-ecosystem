import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { listWorkspaceTypesWorkflowsOverview } from '@/modules/workspaces/workspaces-workflows-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.types_workflows.overview' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const projects = await listWorkspaceTypesWorkflowsOverview({
      sittoAccountId: actor.sittoAccountId,
      scope,
    });
    return NextResponse.json({ ok: true, projects, meta: { requestId } }, { status: 200 });
  });
}
