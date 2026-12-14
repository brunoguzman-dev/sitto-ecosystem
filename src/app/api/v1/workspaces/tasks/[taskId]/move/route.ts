import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { moveKanbanTask } from '@/modules/workspaces/workspaces-kanban-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.move' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const result = await moveKanbanTask({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      targetColumnId: body?.targetColumnId as string | undefined,
      targetStatus: body?.targetStatus as never,
      targetPosition: body?.targetPosition as number | undefined,
      prevTaskId: (body?.prevTaskId as string | null | undefined) ?? undefined,
      nextTaskId: (body?.nextTaskId as string | null | undefined) ?? undefined,
      assigneeIds: Array.isArray(body?.assigneeIds) ? (body.assigneeIds as string[]) : undefined,
      autoAssignIfEmpty: Boolean(body?.autoAssignIfEmpty),
      expectedVersion: body?.expectedVersion as number | undefined,
      light: Boolean(body?.light),
    });

    return NextResponse.json(
      { ok: true, ...result, meta: { requestId } },
      { status: 200 }
    );
  });
}
