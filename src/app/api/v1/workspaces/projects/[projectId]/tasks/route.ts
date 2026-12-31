import { NextRequest, NextResponse } from 'next/server';
import {
  parseCursorParams,
  parsePaginationParams,
  parseValidatedBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { wsCreateTaskSchema } from '@/modules/workspaces/workspaces-schemas';
import {
  createProjectTask,
  listProjectTasksPaginated,
  type DueFilter,
  type TaskPriority,
  type TaskStatus,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.tasks.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const sp = req.nextUrl.searchParams;
    const { limit, offset } = parsePaginationParams(req, 50, 100);
    const { cursor } = parseCursorParams(req, limit, 100);
    const status = sp.get('status') as TaskStatus | null;
    const priority = sp.get('priority') as TaskPriority | null;
    const assigneeId = sp.get('assigneeId') ?? undefined;
    const label = sp.get('label') ?? undefined;
    const dueFilter = (sp.get('dueFilter') as DueFilter | null) ?? undefined;
    const boardId = sp.get('boardId') ?? undefined;
    const columnId = sp.get('columnId') ?? undefined;
    const parentTaskId = sp.get('parentTaskId') ?? undefined;
    const includeSubtasks = sp.get('includeSubtasks') === 'true';
    const includeArchived = sp.get('includeArchived') === 'true';
    const workItemTypeId = sp.get('workItemTypeId') ?? undefined;
    const search = sp.get('search') ?? undefined;

    const result = await listProjectTasksPaginated({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      status: status ?? undefined,
      priority: priority ?? undefined,
      assigneeId,
      label,
      dueFilter,
      boardId,
      columnId,
      parentTaskId,
      includeSubtasks,
      includeArchived,
      workItemTypeId,
      search,
      limit,
      offset,
      cursor,
    });

    return NextResponse.json(
      {
        ok: true,
        tasks: result.tasks,
        meta: {
          total: result.total,
          limit: result.limit,
          offset: result.offset,
          hasMore: result.hasMore,
          nextCursor: result.nextCursor,
          requestId,
        },
      },
      { status: 200 }
    );
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.tasks.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseValidatedBody(req, wsCreateTaskSchema);

    const task = await createProjectTask({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      title: body.title,
      description: body.description,
      status: body.status,
      priority: body.priority,
      areaTag: body.areaTag,
      labels: Array.isArray(body.labels) ? (body.labels as string[]) : undefined,
      startAt: (body.startAt as string | null | undefined) ?? null,
      dueAt: body.dueAt ?? null,
      parentTaskId: body.parentTaskId ?? null,
      boardId: body.boardId ?? null,
      columnId: body.columnId ?? null,
      checklist: body.checklist as never,
      assigneeIds: body.assigneeIds ?? [],
      workItemTypeId: body.workItemTypeId ?? null,
      estimatePoints:
        body.estimatePoints !== undefined && body.estimatePoints !== null
          ? Number(body.estimatePoints)
          : null,
      customProperties:
        body.customProperties && typeof body.customProperties === 'object'
          ? (body.customProperties as Record<string, unknown>)
          : undefined,
    });

    return NextResponse.json({ ok: true, task, meta: { requestId } }, { status: 201 });
  });
}
