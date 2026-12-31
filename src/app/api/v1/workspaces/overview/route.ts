import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getWorkspacesOverviewPg } from '@/modules/workspaces/workspaces-pg';
import { getAgileOverviewSnapshot } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.overview.get' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const orgIds = actor.activeOrgIds;
    const activeWorkspaceId =
      scope.mode === 'ORG'
        ? scope.orgId
        : scope.mode === 'PERSONAL'
          ? 'PERSONAL'
          : null;
    const [overview, agileSnapshot] = await Promise.all([
      getWorkspacesOverviewPg({
        sittoAccountId: actor.sittoAccountId,
        orgIds,
        activeWorkspaceId,
      }),
      getAgileOverviewSnapshot({
        sittoAccountId: actor.sittoAccountId,
        orgIds,
        orgId: scope.mode === 'ORG' ? scope.orgId : null,
        personalOnly: scope.mode === 'PERSONAL',
      }),
    ]);

    return NextResponse.json(
      { ok: true, overview, agileSnapshot, meta: { requestId } },
      { status: 200 }
    );
  });
}
