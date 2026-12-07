import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  addTaskAttachment,
  deleteTaskAttachment,
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const attachment = await addTaskAttachment({
      taskId: context.params.taskId,
      sittoAccountId: session.account.sittoAccountId,
      kind: body?.kind,
      title: body?.title,
      url: body?.url,
    });

    return NextResponse.json(
      { ok: true, attachment },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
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
    const body = await req.json().catch(() => ({}));
    const attachmentId =
      req.nextUrl.searchParams.get('attachmentId') ?? body?.attachmentId ?? '';

    await deleteTaskAttachment({
      taskId: context.params.taskId,
      attachmentId,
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
