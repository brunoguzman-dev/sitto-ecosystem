import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  listMyWorkspaceNotifications,
  markWorkspaceNotificationsRead,
} from '@/modules/workspaces/workspaces-notifications-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.notifications.list' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const sp = req.nextUrl.searchParams;
    const since = sp.get('since');
    const limit = Number(sp.get('limit') ?? 25);

    const data = await listMyWorkspaceNotifications({
      sittoAccountId: actor.sittoAccountId,
      since,
      limit,
    });

    return NextResponse.json(
      { ok: true, ...data },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}

export async function PATCH(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.notifications.read' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<{
      notificationIds?: string[];
      markAll?: boolean;
    }>(req).catch(() => ({ notificationIds: [] as string[], markAll: false }));

    const updated = await markWorkspaceNotificationsRead({
      sittoAccountId: actor.sittoAccountId,
      notificationIds: Array.isArray(body?.notificationIds) ? body.notificationIds : [],
      markAll: Boolean(body?.markAll),
    });

    return NextResponse.json(
      { ok: true, updated },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}
