import { NextRequest, NextResponse } from 'next/server';
import {
  parseValidatedBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  moveKanbanTasksBatch,
  type MoveKanbanBatchItemInput,
} from '@/modules/workspaces/workspaces-kanban-pg.service';
import { wsKanbanMoveSchema } from '@/modules/workspaces/workspaces-schemas';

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
      const body = await parseValidatedBody(req, wsKanbanMoveSchema);

      const result = await moveKanbanTasksBatch({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
        moves: body.moves as MoveKanbanBatchItemInput[],
      });

      return NextResponse.json(
        { ok: true, ...result, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}
