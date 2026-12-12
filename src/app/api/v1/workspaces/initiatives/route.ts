import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createInitiative,
  listInitiatives,
} from '@/modules/workspaces/workspaces-initiatives-pg.service';
import type { InitiativeHealth, InitiativeState } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const sp = req.nextUrl.searchParams;
    const state = (sp.get('state')?.toUpperCase() || undefined) as InitiativeState | undefined;
    const health = (sp.get('health')?.toUpperCase() || undefined) as InitiativeHealth | undefined;
    const search = sp.get('search') ?? undefined;

    const initiatives = await listInitiatives({
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      scope,
      state,
      health,
      search,
    });
    return NextResponse.json({ ok: true, initiatives, meta: { requestId } }, { status: 200 });
  });
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.initiatives.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const orgId =
      typeof body?.orgId === 'string' && body.orgId.trim() !== ''
        ? body.orgId.trim()
        : scope.mode === 'ORG'
        ? scope.orgId
        : null;

    const initiative = await createInitiative({
      sittoAccountId: actor.sittoAccountId,
      orgIds: actor.activeOrgIds,
      orgId,
      name: String(body?.name ?? ''),
      code: typeof body?.code === 'string' ? body.code : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      color: typeof body?.color === 'string' ? body.color : undefined,
      state: body?.state as InitiativeState | undefined,
      health: body?.health as InitiativeHealth | undefined,
      leadAccountId: (body?.leadAccountId as string | null | undefined) ?? undefined,
      startDate: (body?.startDate as string | null | undefined) ?? undefined,
      targetDate: (body?.targetDate as string | null | undefined) ?? undefined,
      projectIds: Array.isArray(body?.projectIds) ? (body.projectIds as string[]) : undefined,
    });

    return NextResponse.json({ ok: true, initiative, meta: { requestId } }, { status: 201 });
  });
}
