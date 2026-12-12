import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getTeamWorkload } from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { teamId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.teams.workload' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const workload = await getTeamWorkload({
      teamId: context.params.teamId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, workload, meta: { requestId } }, { status: 200 });
  });
}
