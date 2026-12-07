import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  createProjectTask,
  listProjectTasks,
  type TaskPriority,
  type TaskStatus,
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const sp = req.nextUrl.searchParams;
    const status = sp.get('status') as TaskStatus | null;
    const priority = sp.get('priority') as TaskPriority | null;
    const assigneeId = sp.get('assigneeId') ?? undefined;
    const search = sp.get('search') ?? undefined;

    const tasks = await listProjectTasks({
      projectId: context.params.projectId,
      sittoAccountId: session.account.sittoAccountId,
      status: status ?? undefined,
      priority: priority ?? undefined,
      assigneeId,
      search,
    });

    return NextResponse.json(
      { ok: true, tasks },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const task = await createProjectTask({
      projectId: context.params.projectId,
      sittoAccountId: session.account.sittoAccountId,
      title: body?.title,
      description: body?.description,
      status: body?.status,
      priority: body?.priority,
      areaTag: body?.areaTag,
      dueAt: body?.dueAt ?? null,
      checklist: body?.checklist,
      assigneeIds: Array.isArray(body?.assigneeIds) ? body.assigneeIds : [],
    });

    return NextResponse.json(
      { ok: true, task },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
