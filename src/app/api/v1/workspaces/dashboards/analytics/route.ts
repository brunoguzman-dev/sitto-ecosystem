import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getDashboardAnalytics } from '@/modules/workspaces/workspaces-dashboards-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.dashboards.analytics' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const sp = req.nextUrl.searchParams;
    const projectId = sp.get('projectId') ?? undefined;
    const initiativeId = sp.get('initiativeId') ?? undefined;
    const periodDays = Number(sp.get('periodDays') ?? 30);

    const analytics = await getDashboardAnalytics({
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      scope,
      projectId,
      initiativeId,
      periodDays,
    });
    return NextResponse.json({ ok: true, analytics, meta: { requestId } }, { status: 200 });
  });
}
