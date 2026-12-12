import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteDashboard,
  updateDashboard,
} from '@/modules/workspaces/workspaces-dashboards-pg.service';
import type { DashboardWidgetKey } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { dashboardId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.dashboards.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<{
      name?: string;
      description?: string;
      widgets?: Array<{
        widgetKey: DashboardWidgetKey;
        title: string;
        widthSpan: 4 | 6 | 12;
        position: number;
        isVisible: boolean;
      }>;
    }>(req);

    const dashboard = await updateDashboard({
      dashboardId: context.params.dashboardId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      name: body?.name,
      description: body?.description,
      widgets: body?.widgets,
    });
    return NextResponse.json({ ok: true, dashboard, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { dashboardId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.dashboards.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await deleteDashboard({
      dashboardId: context.params.dashboardId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
