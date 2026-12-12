import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteKanbanColumn,
  updateKanbanColumn,
} from '@/modules/workspaces/workspaces-kanban-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string; boardId: string; columnId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.columns.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const board = await updateKanbanColumn({
      projectId: context.params.projectId,
      boardId: context.params.boardId,
      columnId: context.params.columnId,
      sittoAccountId: actor.sittoAccountId,
      name: body?.name as string | undefined,
      mappedStatus: body?.mappedStatus as never,
      stateGroup: body?.stateGroup as never,
      description: typeof body?.description === 'string' ? body.description : undefined,
      color: body?.color as string | undefined,
      wipLimit: body?.wipLimit as number | null | undefined,
      wipMode: body?.wipMode as never,
      position: body?.position as number | undefined,
      isDoneColumn: body?.isDoneColumn as boolean | undefined,
    });

    return NextResponse.json({ ok: true, board, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string; boardId: string; columnId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.columns.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await req.json().catch(() => ({}));
    const fallbackColumnId =
      req.nextUrl.searchParams.get('fallbackColumnId') ??
      (body as Record<string, string | null>)?.fallbackColumnId ??
      null;

    const board = await deleteKanbanColumn({
      projectId: context.params.projectId,
      boardId: context.params.boardId,
      columnId: context.params.columnId,
      sittoAccountId: actor.sittoAccountId,
      fallbackColumnId,
    });

    return NextResponse.json({ ok: true, board, meta: { requestId } }, { status: 200 });
  });
}
