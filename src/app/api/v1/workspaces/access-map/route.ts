import { NextRequest, NextResponse } from 'next/server';
import { workspacesPgErrorResponse } from '@/modules/workspaces/workspaces-errors';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getMyProjectAccessMap } from '@/modules/workspaces/workspaces-project-invites-pg.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.access_map.mine' },
    async () => {
      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const accessMap = await getMyProjectAccessMap(
          actor.sittoAccountId,
          actor.activeOrgIds
        );
        return NextResponse.json({ ok: true, accessMap });
      } catch (error) {
        return workspacesPgErrorResponse(error);
      }
    }
  );
}
