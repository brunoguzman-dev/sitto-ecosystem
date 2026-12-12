import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createProjectLabel,
  deleteProjectLabel,
  listProjectLabels,
  updateProjectLabel,
} from '@/modules/workspaces/workspaces-views-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.labels.list' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const labels = await listProjectLabels({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
      });
      return NextResponse.json(
        { ok: true, labels, meta: { requestId } },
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
    { routeName: 'workspaces.projects.labels.create' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);
      const label = await createProjectLabel({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
        name: String(body?.name ?? ''),
        color: typeof body?.color === 'string' ? body.color : undefined,
        description:
          typeof body?.description === 'string' ? body.description : undefined,
      });
      return NextResponse.json(
        { ok: true, label, meta: { requestId } },
        { status: 201 }
      );
    }
  );
}

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.labels.update' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);
      const label = await updateProjectLabel({
        projectId: context.params.projectId,
        labelId: String(body?.labelId ?? ''),
        sittoAccountId: actor.sittoAccountId,
        name: typeof body?.name === 'string' ? body.name : undefined,
        color: typeof body?.color === 'string' ? body.color : undefined,
        description:
          typeof body?.description === 'string' ? body.description : undefined,
      });
      return NextResponse.json(
        { ok: true, label, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.labels.delete' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await req.json().catch(() => ({}));
      const labelId =
        req.nextUrl.searchParams.get('labelId') ??
        (body as Record<string, string>)?.labelId ??
        '';
      await deleteProjectLabel({
        projectId: context.params.projectId,
        labelId,
        sittoAccountId: actor.sittoAccountId,
      });
      return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
    }
  );
}
