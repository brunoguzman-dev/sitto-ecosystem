import { NextRequest, NextResponse } from 'next/server';
import {
  parseValidatedBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { wsUpdateTaskSchema } from '@/modules/workspaces/workspaces-schemas';
import {
  deleteProjectTask,
  getTaskDetail,
  updateProjectTask,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.detail' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const task = await getTaskDetail({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, task, meta: { requestId } }, { status: 200 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseValidatedBody(req, wsUpdateTaskSchema);

    const task = await updateProjectTask({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      title: body.title,
      description: body.description,
      status: body.status,
      priority: body.priority,
      areaTag: body.areaTag,
      labels: body.labels as string[] | undefined,
      startAt: body.startAt as string | null | undefined,
      dueAt: body.dueAt,
      boardId: body.boardId,
      columnId: body.columnId,
      position: body.position as number | undefined,
      checklist: body.checklist as never,
      assigneeIds: body.assigneeIds,
      workItemTypeId: body.workItemTypeId,
      estimatePoints:
        body.estimatePoints === null
          ? null
          : body.estimatePoints !== undefined
          ? Number(body.estimatePoints)
          : undefined,
      customProperties:
        body.customProperties && typeof body.customProperties === 'object'
          ? (body.customProperties as Record<string, unknown>)
          : undefined,
      archived: typeof body.archived === 'boolean' ? body.archived : undefined,
      expectedVersion:
        (body.expectedVersion as number | undefined) ?? body.version,
    });

    return NextResponse.json({ ok: true, task, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await deleteProjectTask({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
