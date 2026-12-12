import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  getInitiativeDetail,
  updateInitiative,
} from '@/modules/workspaces/workspaces-initiatives-pg.service';
import type { InitiativeHealth, InitiativeState } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.detail' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const initiative = await getInitiativeDetail({
      initiativeId: context.params.initiativeId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
    });
    return NextResponse.json({ ok: true, initiative, meta: { requestId } }, { status: 200 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const initiative = await updateInitiative({
      initiativeId: context.params.initiativeId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      name: typeof body?.name === 'string' ? body.name : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      color: typeof body?.color === 'string' ? body.color : undefined,
      state: body?.state as InitiativeState | undefined,
      health: body?.health as InitiativeHealth | undefined,
      leadAccountId: body?.leadAccountId !== undefined ? (body.leadAccountId as string | null) : undefined,
      startDate: body?.startDate !== undefined ? (body.startDate as string | null) : undefined,
      targetDate: body?.targetDate !== undefined ? (body.targetDate as string | null) : undefined,
      archived: typeof body?.archived === 'boolean' ? body.archived : undefined,
    });
    return NextResponse.json({ ok: true, initiative, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { initiativeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.archive' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    await updateInitiative({
      initiativeId: context.params.initiativeId,
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      archived: true,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
