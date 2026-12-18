import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { listProjectBoards } from '@/modules/workspaces/workspaces-kanban-pg.service';
import {
  deleteProject,
  getProjectDetail,
  updateProject,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import { listProjectTeams } from '@/modules/workspaces/workspaces-teams-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.detail' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const [detail, teams, boards] = await Promise.all([
      getProjectDetail({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
      }),
      listProjectTeams({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
      }),
      listProjectBoards({
        projectId: context.params.projectId,
        sittoAccountId: actor.sittoAccountId,
      }),
    ]);
    return NextResponse.json(
      { ok: true, ...detail, teams, boards, meta: { requestId } },
      { status: 200 }
    );
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);

    const project = await updateProject({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      code: body?.code as string | undefined,
      name: body?.name as string | undefined,
      description: body?.description as string | undefined,
      color: body?.color as string | undefined,
      status: body?.status as never,
      budgetPyg:
        body?.budgetPyg !== undefined ? Number(body.budgetPyg) : undefined,
      visibility: body?.visibility as never,
      startDate: body?.startDate as string | null | undefined,
      targetDate: body?.targetDate as string | null | undefined,
      milestones: body?.milestones as never,
      erpProjectRef: body?.erpProjectRef as string | null | undefined,
      expectedVersion: body?.expectedVersion as number | undefined,
    });

    return NextResponse.json({ ok: true, project, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req).catch(() => ({} as Record<string, unknown>));

    const result = await deleteProject({
      projectId: context.params.projectId,
      sittoAccountId: actor.sittoAccountId,
      confirmName: String(body?.confirmName ?? ''),
    });

    return NextResponse.json(
      { ok: true, ...result, meta: { requestId } },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}
