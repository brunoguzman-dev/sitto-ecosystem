import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteSavedView,
  updateSavedView,
} from '@/modules/workspaces/workspaces-views-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string; viewId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.views.update' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);

      const view = await updateSavedView({
        projectId: context.params.projectId,
        viewId: context.params.viewId,
        sittoAccountId: actor.sittoAccountId,
        name: typeof body?.name === 'string' ? body.name : undefined,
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
        { status: 200 }
      );
    }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string; viewId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.views.delete' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      await deleteSavedView({
        projectId: context.params.projectId,
        viewId: context.params.viewId,
        sittoAccountId: actor.sittoAccountId,
      });
      return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
    }
  );
}
