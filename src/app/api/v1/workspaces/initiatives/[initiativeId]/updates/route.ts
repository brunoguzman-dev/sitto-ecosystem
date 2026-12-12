import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  getInitiativeDetail,
  postInitiativeUpdate,
} from '@/modules/workspaces/workspaces-initiatives-pg.service';
import type { InitiativeHealth } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.updates.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const detail = await getInitiativeDetail({
      initiativeId: context.params.initiativeId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
    });
    return NextResponse.json({ ok: true, updates: detail.updates, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.updates.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const initiative = await postInitiativeUpdate({
      initiativeId: context.params.initiativeId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      health: String(body?.health ?? 'ON_TRACK') as InitiativeHealth,
      title: String(body?.title ?? ''),
      body: typeof body?.body === 'string' ? body.body : undefined,
    });
    return NextResponse.json({ ok: true, initiative, meta: { requestId } }, { status: 201 });
  });
}
