import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { addTaskComment } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.comments.add' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const comment = await addTaskComment({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      body: String(body?.body ?? ''),
      parentCommentId: (body?.parentCommentId as string | null | undefined) ?? null,
    });

    return NextResponse.json({ ok: true, comment, meta: { requestId } }, { status: 201 });
  });
}
