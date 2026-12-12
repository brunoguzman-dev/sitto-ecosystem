import { NextRequest, NextResponse } from 'next/server';
import {
  assertVerifiedOrgScope,
  parseJsonBody,
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createProject,
  listMyProjects,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const { limit, offset } = parsePaginationParams(req, 50, 100);
    const scope = resolveWorkspaceScope(req, actor);

    const projects = await listMyProjects(actor.sittoAccountId, {
      orgId: scope.mode === 'ORG' ? scope.orgId : null,
      personalOnly: scope.mode === 'PERSONAL',
      limit,
      offset,
    });

    return NextResponse.json(
      {
        ok: true,
        projects,
        meta: { limit, offset, requestId },
        actorContext: {
          sittoAccountId: actor.sittoAccountId,
          handle: actor.handle,
          fullName: actor.fullName,
          companies: actor.companies,
        },
      },
      { status: 200 }
    );
  });
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const orgId = assertVerifiedOrgScope(
      actor,
      typeof body?.orgId === 'string' ? body.orgId : null
    );

    const project = await createProject({
      sittoAccountId: actor.sittoAccountId,
      name: String(body?.name ?? ''),
      code: typeof body?.code === 'string' ? body.code : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      orgId,
      color: typeof body?.color === 'string' ? body.color : undefined,
      budgetPyg:
        body?.budgetPyg !== undefined ? Number(body.budgetPyg) : undefined,
      initialModality: body?.initialModality as never,
      visibility: body?.visibility as never,
      startDate: body?.startDate as string | null | undefined,
      targetDate: body?.targetDate as string | null | undefined,
      milestones: body?.milestones as never,
      erpProjectRef: body?.erpProjectRef as string | null | undefined,
    });

    return NextResponse.json({ ok: true, project, meta: { requestId } }, { status: 201 });
  });
}
