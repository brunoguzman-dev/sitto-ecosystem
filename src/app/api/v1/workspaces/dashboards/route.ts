import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createDashboard,
  listDashboards,
} from '@/modules/workspaces/workspaces-dashboards-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.dashboards.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const dashboards = await listDashboards({
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      scope,
    });
    return NextResponse.json({ ok: true, dashboards, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.dashboards.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const orgId =
      typeof body?.orgId === 'string' && body.orgId.trim() !== ''
        ? body.orgId.trim()
        : scope.mode === 'ORG'
        ? scope.orgId
        : null;

    const dashboard = await createDashboard({
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      orgId,
      name: String(body?.name ?? ''),
      description: typeof body?.description === 'string' ? body.description : undefined,
      visibility: body?.visibility === 'PRIVATE' ? 'PRIVATE' : 'WORKSPACE',
    });
    return NextResponse.json({ ok: true, dashboard, meta: { requestId } }, { status: 201 });
  });
}
