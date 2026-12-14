import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  moveKanbanTasksBatch,
  type MoveKanbanBatchItemInput,
} from '@/modules/workspaces/workspaces-kanban-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.tasks.move_batch' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<{ moves?: MoveKanbanBatchItemInput[] }>(req);

      const result = await moveKanbanTasksBatch({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
        moves: Array.isArray(body?.moves) ? body.moves : [],
      });

      return NextResponse.json(
        { ok: true, ...result, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}
