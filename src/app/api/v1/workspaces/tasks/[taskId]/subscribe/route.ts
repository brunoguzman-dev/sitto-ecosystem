import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { setTaskSubscription } from '@/modules/workspaces/workspaces-work-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.subscribe' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const result = await setTaskSubscription({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      subscribed: true,
    });
    return NextResponse.json({ ok: true, ...result, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { taskId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.tasks.unsubscribe' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const result = await setTaskSubscription({
      taskId: context.params.taskId,
      sittoAccountId: actor.sittoAccountId,
      subscribed: false,
    });
    return NextResponse.json({ ok: true, ...result, meta: { requestId } }, { status: 200 });
  });
}
