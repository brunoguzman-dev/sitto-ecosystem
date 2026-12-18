import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { sendTestWorkspacePush } from '@/modules/workspaces/workspaces-notifications-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.push.test' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const result = await sendTestWorkspacePush(actor.sittoAccountId);
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}
