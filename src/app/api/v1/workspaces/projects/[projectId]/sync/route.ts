import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';
import { listProjectBoards } from '@/modules/workspaces/workspaces-kanban-pg.service';
import {
  assertProjectAccess,
  listProjectMembers,
  listProjectTasksPaginated,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.sync' },
    async () => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const projectId = context.params.projectId;
      await assertProjectAccess(projectId, actor.sittoAccountId);

      const sinceRaw = req.nextUrl.searchParams.get('since');
      const sinceMs =
        sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? Date.parse(sinceRaw) : 0;
      const rawLimit = Number(req.nextUrl.searchParams.get('limit') ?? 60);
      const syncLimit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(60, Math.trunc(rawLimit)), 200)
        : 60;

      const wsPool = getWorkspacesPgPool();
      const stampRes = await wsPool.query<{
        last_change: Date | null;
      }>(
        `SELECT GREATEST(
           COALESCE((SELECT updated_at FROM ws_projects WHERE project_id = $1), 'epoch'::timestamptz),
           COALESCE((SELECT MAX(updated_at) FROM ws_tasks WHERE project_id = $1), 'epoch'::timestamptz),
           COALESCE((SELECT MAX(updated_at) FROM ws_kanban_columns WHERE project_id = $1), 'epoch'::timestamptz),
           COALESCE((SELECT MAX(updated_at) FROM ws_kanban_boards WHERE project_id = $1), 'epoch'::timestamptz),
           COALESCE((SELECT MAX(updated_at) FROM ws_project_members WHERE project_id = $1), 'epoch'::timestamptz),
           COALESCE((SELECT MAX(updated_at) FROM ws_project_labels WHERE project_id = $1), 'epoch'::timestamptz)
         ) AS last_change`,
        [projectId]
      );

      const lastChange = stampRes.rows[0]?.last_change
        ? new Date(stampRes.rows[0].last_change).getTime()
        : 0;
      const serverTime = new Date().toISOString();

      if (sinceMs > 0 && lastChange <= sinceMs) {
        return NextResponse.json(
          { ok: true, changed: false, serverTime },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const [tasksRes, boards, members] = await Promise.all([
        listProjectTasksPaginated({
          projectId,
          sittoAccountId: actor.sittoAccountId,
          limit: syncLimit,
        }),
        listProjectBoards({
          projectId,
          sittoAccountId: actor.sittoAccountId,
        }),
        listProjectMembers({
          projectId,
          sittoAccountId: actor.sittoAccountId,
        }),
      ]);

      return NextResponse.json(
        {
          ok: true,
          changed: true,
          serverTime: lastChange > 0 ? new Date(lastChange).toISOString() : serverTime,
          tasks: tasksRes.tasks,
          nextCursor: tasksRes.nextCursor ?? null,
          boards,
          members,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  );
}
