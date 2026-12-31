import { NextRequest, NextResponse } from 'next/server';
import {
  parsePaginationParams,
  parseValidatedBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { wsCreateCommentSchema } from '@/modules/workspaces/workspaces-schemas';
import {
  addTaskComment,
  listTaskCommentsPaged,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.comments.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const { limit, offset } = parsePaginationParams(req, 10, 50);

    const data = await listTaskCommentsPaged({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      limit,
      offset,
    });

    return NextResponse.json(
      {
        ok: true,
        comments: data.comments,
        pagination: {
          limit: data.limit,
          offset: data.offset,
          totalCount: data.totalCount,
          hasMore: data.hasMore,
        },
        meta: { requestId },
      },
      { status: 200 }
    );
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.comments.add' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseValidatedBody(req, wsCreateCommentSchema);

    const comment = await addTaskComment({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      body: body.body,
      parentCommentId: body.parentCommentId ?? null,
    });

    return NextResponse.json({ ok: true, comment, meta: { requestId } }, { status: 201 });
  });
}
