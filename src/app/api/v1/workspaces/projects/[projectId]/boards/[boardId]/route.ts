import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteProjectBoard,
  updateProjectBoard,
} from '@/modules/workspaces/workspaces-kanban-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string; boardId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const board = await updateProjectBoard({
      projectId: context.params.projectId,
      boardId: context.params.boardId,
      sittoAccountId: actor.sittoAccountId,
      name: body?.name as string | undefined,
      description: body?.description as string | undefined,
      isDefault: body?.isDefault as boolean | undefined,
    });

    return NextResponse.json({ ok: true, board, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string; boardId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await deleteProjectBoard({
      projectId: context.params.projectId,
      boardId: context.params.boardId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
