import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createSavedView,
  listSavedViews,
} from '@/modules/workspaces/workspaces-views-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.views.list' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const views = await listSavedViews({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
      });
      return NextResponse.json(
        { ok: true, views, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.views.create' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);
      const view = await createSavedView({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
        name: String(body?.name ?? ''),
        description:
          typeof body?.description === 'string' ? body.description : undefined,
        layout: body?.layout as never,
        groupBy: body?.groupBy as never,
        subGroupBy: body?.subGroupBy as never,
        filters:
          body?.filters && typeof body.filters === 'object'
            ? (body.filters as Record<string, unknown>)
            : undefined,
        displayProps:
          body?.displayProps && typeof body.displayProps === 'object'
            ? (body.displayProps as Record<string, unknown>)
            : undefined,
        visibility: body?.visibility as never,
      });
      return NextResponse.json(
        { ok: true, view, meta: { requestId } },
        { status: 201 }
      );
    }
  );
}
