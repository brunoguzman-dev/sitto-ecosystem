import { NextRequest, NextResponse } from 'next/server';
import { workspacesPgErrorResponse } from '@/modules/workspaces/workspaces-errors';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  listMyPendingProjectInvites,
  redeemProjectInviteByToken,
  respondToProjectInvite,
} from '@/modules/workspaces/workspaces-project-invites-pg.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.project_invites.mine' },
    async () => {
      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const invites = await listMyPendingProjectInvites(actor.sittoAccountId);
        return NextResponse.json({ ok: true, invites });
      } catch (error) {
        return workspacesPgErrorResponse(error);
      }
    }
  );
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.project_invites.respond' },
    async () => {
      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const body = (await req.json().catch(() => ({}))) as {
          projectInviteId?: string;
          action?: 'ACCEPT' | 'DECLINE';
          token?: string;
        };

        if (body.token && body.token.trim().length > 0) {
          const joined = await redeemProjectInviteByToken({
            token: body.token,
            sittoAccountId: actor.sittoAccountId,
          });
          return NextResponse.json({ ok: true, ...joined });
        }

        const action = body.action === 'DECLINE' ? 'DECLINE' : 'ACCEPT';
        const res = await respondToProjectInvite({
          projectInviteId: body.projectInviteId ?? '',
          sittoAccountId: actor.sittoAccountId,
          action,
        });
        return NextResponse.json({ ok: true, ...res });
      } catch (error) {
        return workspacesPgErrorResponse(error);
      }
    }
  );
}
