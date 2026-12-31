import { NextRequest, NextResponse } from 'next/server';
import {
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { searchWorkspacesEntities } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.search.global' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const scope = resolveWorkspaceScope(req, actor);
      const q = req.nextUrl.searchParams.get('q') ?? '';
      const { limit } = parsePaginationParams(req, 12, 20);

      const results = await searchWorkspacesEntities({
        sittoAccountId: actor.sittoAccountId,
        orgIds: actor.activeOrgIds,
        orgId: scope.mode === 'ORG' ? scope.orgId : null,
        personalOnly: scope.mode === 'PERSONAL',
        query: q,
        limit,
      });

      return NextResponse.json(
        { ok: true, ...results, meta: { limit, requestId } },
        { status: 200 }
      );
    }
  );
}
