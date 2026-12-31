import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  addTaskAttachment,
  addTaskFileAttachment,
  deleteTaskAttachment,
  WorkspacesPgError,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.attachments.add' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string') {
        throw new WorkspacesPgError(
          422,
          'MISSING_ATTACHMENT_FILE',
          'Selecciona un archivo válido para adjuntar.'
        );
      }
      if (file.size > 8 * 1024 * 1024) {
        throw new WorkspacesPgError(
          413,
          'ATTACHMENT_TOO_LARGE',
          'El archivo supera el máximo permitido (8 MB).'
        );
      }
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const customTitle = formData.get('title');
      const attachment = await addTaskFileAttachment({
        taskId: context.params.taskId,
        sittoAccountId: actor.sittoAccountId,
        fileName: file.name || 'archivo',
        mimeType: file.type || 'application/octet-stream',
        buffer,
        title: typeof customTitle === 'string' && customTitle.trim() ? customTitle.trim() : file.name,
      });

      return NextResponse.json({ ok: true, attachment, meta: { requestId } }, { status: 201 });
    }

    const body = await parseJsonBody<Record<string, unknown>>(req);

    const attachment = await addTaskAttachment({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      kind: body?.kind as never,
      title: String(body?.title ?? ''),
      url: String(body?.url ?? ''),
    });

    return NextResponse.json({ ok: true, attachment, meta: { requestId } }, { status: 201 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.attachments.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await req.json().catch(() => ({}));
    const attachmentId =
      req.nextUrl.searchParams.get('attachmentId') ??
      (body as Record<string, string>)?.attachmentId ??
      '';

    await deleteTaskAttachment({
      taskId: context.params.taskId,
      attachmentId,
      sittoAccountId: actor.sittoAccountId,
    });

    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
