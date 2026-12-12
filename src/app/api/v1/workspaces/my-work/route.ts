import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getMyWorkSnapshot } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.my_work.get' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const scope = resolveWorkspaceScope(req, actor);
      const myWork = await getMyWorkSnapshot({
        sittoAccountId: actor.sittoAccountId,
        orgIds: actor.activeOrgIds,
        scopeOrgId: scope.mode === 'ORG' ? scope.orgId : null,
        personalOnly: scope.mode === 'PERSONAL',
      });

      return NextResponse.json(
        { ok: true, myWork, scope, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}
