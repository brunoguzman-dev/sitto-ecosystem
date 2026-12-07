import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  deleteProjectTask,
  getTaskDetail,
  updateProjectTask,
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const task = await getTaskDetail({
      taskId: context.params.taskId,
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, task },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const task = await updateProjectTask({
      taskId: context.params.taskId,
      sittoAccountId: session.account.sittoAccountId,
      title: body?.title,
      description: body?.description,
      status: body?.status,
      priority: body?.priority,
      areaTag: body?.areaTag,
      dueAt: body?.dueAt,
      position: body?.position,
      checklist: body?.checklist,
      assigneeIds: body?.assigneeIds,
    });

    return NextResponse.json(
      { ok: true, task },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    await deleteProjectTask({
      taskId: context.params.taskId,
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
