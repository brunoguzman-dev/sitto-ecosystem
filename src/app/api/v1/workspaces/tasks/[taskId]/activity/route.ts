import { NextRequest, NextResponse } from 'next/server';
import { listTaskActivity } from '@/modules/workspaces/workspaces-activity-pg.service';
import {
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.tasks.activity.list' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const { limit } = parsePaginationParams(req, 50, 100);
      const activity = await listTaskActivity({
        taskId: context.params.taskId,
        sittoAccountId: actor.sittoAccountId,
        limit,
      });

      return NextResponse.json(
        { ok: true, activity, meta: { limit, requestId } },
        { status: 200 }
      );
    }
  );
}
