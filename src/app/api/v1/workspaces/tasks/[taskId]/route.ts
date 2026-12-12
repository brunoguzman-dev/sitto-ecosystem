import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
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
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const task = await updateProjectTask({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      title: body?.title as string | undefined,
      description: body?.description as string | undefined,
      status: body?.status as never,
      priority: body?.priority as never,
      areaTag: body?.areaTag as string | undefined,
      labels: body?.labels as string[] | undefined,
      startAt: body?.startAt as string | null | undefined,
      dueAt: body?.dueAt as string | null | undefined,
      boardId: body?.boardId as string | null | undefined,
      columnId: body?.columnId as string | null | undefined,
      position: body?.position as number | undefined,
      checklist: body?.checklist as never,
      assigneeIds: body?.assigneeIds as string[] | undefined,
      workItemTypeId: body?.workItemTypeId as string | null | undefined,
      estimatePoints:
        body?.estimatePoints === null
          ? null
          : body?.estimatePoints !== undefined
          ? Number(body.estimatePoints)
          : undefined,
      customProperties:
        body?.customProperties && typeof body.customProperties === 'object'
          ? (body.customProperties as Record<string, unknown>)
          : undefined,
      archived: typeof body?.archived === 'boolean' ? body.archived : undefined,
      expectedVersion: body?.expectedVersion as number | undefined,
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
