import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { bulkUpdateProjectTasks } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.tasks.bulk' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);

      const result = await bulkUpdateProjectTasks({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
        taskIds: Array.isArray(body?.taskIds) ? (body.taskIds as string[]) : [],
        status: body?.status as never,
        columnId: typeof body?.columnId === 'string' ? body.columnId : undefined,
        priority: body?.priority as never,
        assigneeIds: Array.isArray(body?.assigneeIds)
          ? (body.assigneeIds as string[])
          : undefined,
        dueAt:
          body?.dueAt !== undefined
            ? (body.dueAt as string | null)
            : undefined,
        archived:
          typeof body?.archived === 'boolean' ? body.archived : undefined,
      });

      return NextResponse.json(
        { ok: true, ...result, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}
