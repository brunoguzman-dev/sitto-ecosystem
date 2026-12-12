import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createProjectBoard,
  listProjectBoards,
} from '@/modules/workspaces/workspaces-kanban-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const boards = await listProjectBoards({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, boards, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.boards.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const board = await createProjectBoard({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      name: String(body?.name ?? ''),
      description: body?.description as string | undefined,
      columns: Array.isArray(body?.columns) ? (body.columns as never) : undefined,
    });

    return NextResponse.json({ ok: true, board, meta: { requestId } }, { status: 201 });
  });
}
