import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  deleteSeatPlan,
  updateSeatPlan,
} from '@/modules/workspaces/workspaces-seats-pg.service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { planId: string } }
) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.seats.update' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);

      const plan = await updateSeatPlan({
        planId: context.params.planId,
        actorAccountId: actor.sittoAccountId,
        teamName:
          typeof body?.teamName === 'string' ? body.teamName : undefined,
        seatLimit:
          body?.seatLimit !== undefined ? Number(body.seatLimit) : undefined,
        monthlyCreditSeatPyg:
          body?.monthlyCreditSeatPyg !== undefined
            ? Number(body.monthlyCreditSeatPyg)
            : undefined,
        active: typeof body?.active === 'boolean' ? body.active : undefined,
        expectedVersion:
          body?.expectedVersion !== undefined
            ? Number(body.expectedVersion)
            : undefined,
      });

      return NextResponse.json(
        { ok: true, plan, meta: { requestId } },
        { status: 200 }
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
    { routeName: 'workspaces.seats.delete' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      await deleteSeatPlan({
        planId: context.params.planId,
        actorAccountId: actor.sittoAccountId,
      });
      return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
    }
  );
}
