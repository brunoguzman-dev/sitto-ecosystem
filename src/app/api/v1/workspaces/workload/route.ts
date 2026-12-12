import { NextRequest, NextResponse } from 'next/server';
import {
  assertVerifiedOrgScope,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getWorkspacesWorkload } from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.workload.snapshot' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const sp = req.nextUrl.searchParams;
    const explicitOrgId = assertVerifiedOrgScope(actor, sp.get('orgId'));
    const scope = resolveWorkspaceScope(req, actor);
    const orgId = explicitOrgId ?? (scope.mode === 'ORG' ? scope.orgId : null);

    const workload = await getWorkspacesWorkload({
      sittoAccountId: actor.sittoAccountId,
      teamId: sp.get('teamId'),
      projectId: sp.get('projectId'),
      orgId,
    });
    return NextResponse.json({ ok: true, workload, meta: { requestId } }, { status: 200 });
  });
}
