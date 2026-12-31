import { NextRequest, NextResponse } from 'next/server';
import {
  assertVerifiedOrgScope,
  parsePaginationParams,
  parseValidatedBody,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { wsCreateProjectSchema } from '@/modules/workspaces/workspaces-schemas';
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
    const body = await parseValidatedBody(req, wsCreateProjectSchema);
    const orgId = assertVerifiedOrgScope(
      actor,
      typeof body.orgId === 'string' ? body.orgId : null
    );

    const project = await createProject({
      sittoAccountId: actor.sittoAccountId,
      name: body.name,
      code: body.code,
      description: body.description,
      orgId,
      color: body.color,
      budgetPyg:
        body.budgetPyg !== undefined ? Number(body.budgetPyg) : undefined,
      initialModality: body.initialModality,
      visibility: body.visibility,
      startDate: body.startDate,
      targetDate: body.targetDate,
      milestones: body.milestones as never,
      erpProjectRef: body.erpProjectRef,
    });

    return NextResponse.json({ ok: true, project, meta: { requestId } }, { status: 201 });
  });
}
