import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  assignSeatMember,
  listSeatAssignments,
  revokeSeatMember,
} from '@/modules/workspaces/workspaces-seats-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { planId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.seats.assignments.list' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const assignments = await listSeatAssignments({
        planId: context.params.planId,
        sittoAccountId: actor.sittoAccountId,
      });
      return NextResponse.json(
        { ok: true, assignments, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: { planId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.seats.assignments.assign' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);

      const assignment = await assignSeatMember({
        planId: context.params.planId,
        actorAccountId: actor.sittoAccountId,
        identifier:
          typeof body?.identifier === 'string'
            ? body.identifier
            : typeof body?.handle === 'string'
            ? body.handle
            : typeof body?.email === 'string'
            ? body.email
            : undefined,
        sittoAccountId:
          typeof body?.sittoAccountId === 'string'
            ? body.sittoAccountId
            : undefined,
      });

      return NextResponse.json(
        { ok: true, assignment, meta: { requestId } },
        { status: 201 }
      );
    }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: { planId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.seats.assignments.revoke' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await req.json().catch(() => ({}));
      const targetAccountId =
        req.nextUrl.searchParams.get('sittoAccountId') ??
        (body as Record<string, string>)?.sittoAccountId ??
        '';

      await revokeSeatMember({
        planId: context.params.planId,
        actorAccountId: actor.sittoAccountId,
        targetAccountId,
      });

      return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
    }
  );
}
