import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getWorkspacesOverviewPg } from '@/modules/workspaces/workspaces-pg';
import { getAgileOverviewSnapshot } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.overview.get' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const orgIds = actor.activeOrgIds;
    const [overview, agileSnapshot] = await Promise.all([
      getWorkspacesOverviewPg({
        sittoAccountId: actor.sittoAccountId,
        orgIds,
      }),
      getAgileOverviewSnapshot({
        sittoAccountId: actor.sittoAccountId,
        orgIds,
      }),
    ]);

    return NextResponse.json(
      { ok: true, overview, agileSnapshot, meta: { requestId } },
      { status: 200 }
    );
  });
}
