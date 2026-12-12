import { NextRequest, NextResponse } from 'next/server';
import { workspacesPgErrorResponse } from '@/modules/workspaces/workspaces-errors';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createProjectInvite,
  listProjectInvites,
  revokeProjectInvite,
} from '@/modules/workspaces/workspaces-project-invites-pg.service';
import type { ProjectRole } from '@/modules/workspaces/workspaces-rbac';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.invites.list' },
    async () => {
      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const invites = await listProjectInvites(
          context.params.projectId,
          actor.sittoAccountId
        );
        return NextResponse.json({ ok: true, invites });
      } catch (error) {
        return workspacesPgErrorResponse(error);
      }
    }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.invites.create' },
    async () => {
      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const body = (await req.json().catch(() => ({}))) as {
          identifier?: string;
          presetRole?: ProjectRole;
          ttlDays?: number;
        };

        const result = await createProjectInvite({
          projectId: context.params.projectId,
          invitedBy: actor.sittoAccountId,
          identifier: body.identifier ?? null,
          presetRole: body.presetRole ?? 'MEMBER',
          ttlDays: body.ttlDays,
        });

        return NextResponse.json({ ok: true, ...result }, { status: 201 });
      } catch (error) {
        return workspacesPgErrorResponse(error);
      }
    }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.projects.invites.revoke' },
    async () => {
      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const projectInviteId =
          req.nextUrl.searchParams.get('projectInviteId') ?? '';
        await revokeProjectInvite({
          projectId: context.params.projectId,
          projectInviteId,
          actorAccountId: actor.sittoAccountId,
        });
        return NextResponse.json({ ok: true });
      } catch (error) {
        return workspacesPgErrorResponse(error);
      }
    }
  );
}
