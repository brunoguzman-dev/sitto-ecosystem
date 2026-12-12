import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getTaskAttachmentBinary } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

const INLINE_SAFE_MIME_PREFIXES = ['image/', 'audio/', 'video/'];

function canServeInline(mimeType: string): boolean {
  const clean = mimeType.toLowerCase();
  if (clean === 'image/svg+xml') return false;
  if (clean === 'application/pdf') return true;
  return INLINE_SAFE_MIME_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

export async function GET(
  req: NextRequest,
  context: { params: { taskId: string; attachmentId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.attachments.download' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const att = await getTaskAttachmentBinary({
      taskId: context.params.taskId,
      attachmentId: context.params.attachmentId,
      sittoAccountId: actor.sittoAccountId,
    });

    const wantsInline = req.nextUrl.searchParams.get('inline') === '1';
    const disposition =
      wantsInline && canServeInline(att.mimeType) ? 'inline' : 'attachment';
    const safeFileName = att.title.replace(/["\r\n\\]/g, '_');

    return new NextResponse(new Uint8Array(att.fileData), {
      status: 200,
      headers: {
        'Content-Type': att.mimeType,
        'Content-Length': String(att.sizeBytes),
        'Content-Disposition': `${disposition}; filename="${safeFileName}"`,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}
