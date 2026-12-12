import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { createKanbanColumn } from '@/modules/workspaces/workspaces-kanban-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string; boardId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.columns.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const board = await createKanbanColumn({
      projectId: context.params.projectId,
      boardId: context.params.boardId,
      sittoAccountId: actor.sittoAccountId,
      name: String(body?.name ?? ''),
      mappedStatus: body?.mappedStatus as never,
      stateGroup: body?.stateGroup as never,
      description: typeof body?.description === 'string' ? body.description : undefined,
      color: body?.color as string | undefined,
      wipLimit: body?.wipLimit as number | null | undefined,
      wipMode: body?.wipMode as never,
      position: body?.position as number | undefined,
      isDoneColumn: body?.isDoneColumn as boolean | undefined,
    });

    return NextResponse.json({ ok: true, board, meta: { requestId } }, { status: 201 });
  });
}
