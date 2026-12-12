import { NextRequest, NextResponse } from 'next/server';
import {
  parseCursorParams,
  parseJsonBody,
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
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
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const task = await createProjectTask({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      title: String(body?.title ?? ''),
      description: body?.description as string | undefined,
      status: body?.status as never,
      priority: body?.priority as never,
      areaTag: body?.areaTag as string | undefined,
      labels: Array.isArray(body?.labels) ? (body.labels as string[]) : undefined,
      startAt: (body?.startAt as string | null | undefined) ?? null,
      dueAt: (body?.dueAt as string | null | undefined) ?? null,
      parentTaskId: (body?.parentTaskId as string | null | undefined) ?? null,
      boardId: (body?.boardId as string | null | undefined) ?? null,
      columnId: (body?.columnId as string | null | undefined) ?? null,
      checklist: body?.checklist as never,
      assigneeIds: Array.isArray(body?.assigneeIds) ? (body.assigneeIds as string[]) : [],
      workItemTypeId: (body?.workItemTypeId as string | null | undefined) ?? null,
      estimatePoints:
        body?.estimatePoints !== undefined && body?.estimatePoints !== null
          ? Number(body.estimatePoints)
          : null,
      customProperties:
        body?.customProperties && typeof body.customProperties === 'object'
          ? (body.customProperties as Record<string, unknown>)
          : undefined,
    });

    return NextResponse.json({ ok: true, task, meta: { requestId } }, { status: 201 });
  });
}
