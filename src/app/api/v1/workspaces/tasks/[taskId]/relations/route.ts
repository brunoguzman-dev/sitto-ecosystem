import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createTaskRelation,
  deleteTaskRelation,
  listTaskRelations,
} from '@/modules/workspaces/workspaces-relations-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.tasks.relations.list' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const relations = await listTaskRelations({
        taskId: context.params.taskId,
        sittoAccountId: actor.sittoAccountId,
      });
      return NextResponse.json(
        { ok: true, relations, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.tasks.relations.create' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);

      const relation = await createTaskRelation({
        sourceTaskId: context.params.taskId,
        targetTaskId: String(body?.targetTaskId ?? ''),
        relationType: body?.relationType as never,
        sittoAccountId: actor.sittoAccountId,
      });

      return NextResponse.json(
        { ok: true, relation, meta: { requestId } },
        { status: 201 }
      );
    }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.tasks.relations.delete' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await req.json().catch(() => ({}));
      const relationId =
        req.nextUrl.searchParams.get('relationId') ??
        (body as Record<string, string>)?.relationId ??
        '';

      await deleteTaskRelation({
        taskId: context.params.taskId,
        relationId,
        sittoAccountId: actor.sittoAccountId,
      });

      return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
    }
  );
}
