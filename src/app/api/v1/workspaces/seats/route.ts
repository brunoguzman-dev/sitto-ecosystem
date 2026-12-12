import { NextRequest, NextResponse } from 'next/server';
import {
  assertVerifiedOrgScope,
  parseJsonBody,
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { WorkspacesPgError } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  createSeatPlan,
  listSeatPlans,
} from '@/modules/workspaces/workspaces-seats-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.seats.list' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const { limit, offset } = parsePaginationParams(req, 50, 100);
      const scope = resolveWorkspaceScope(req, actor);
      const orgId =
        assertVerifiedOrgScope(actor, req.nextUrl.searchParams.get('orgId')) ??
        (scope.mode === 'ORG' ? scope.orgId : null) ??
        actor.activeOrgIds[0] ??
        null;

      if (!orgId) {
        return NextResponse.json(
          { ok: true, plans: [], meta: { limit, offset, requestId } },
          { status: 200 }
        );
      }

      const plans = await listSeatPlans({
        orgId,
        sittoAccountId: actor.sittoAccountId,
        limit,
        offset,
      });

      return NextResponse.json(
        { ok: true, plans, meta: { limit, offset, requestId } },
        { status: 200 }
      );
    }
  );
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.seats.create' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const body = await parseJsonBody<Record<string, unknown>>(req);
      const scope = resolveWorkspaceScope(req, actor);
      const orgId =
        assertVerifiedOrgScope(
          actor,
          typeof body?.orgId === 'string' ? body.orgId : null
        ) ??
        (scope.mode === 'ORG' ? scope.orgId : null) ??
        actor.activeOrgIds[0] ??
        null;

      if (!orgId) {
        throw new WorkspacesPgError(
          422,
          'ORG_REQUIRED',
          'Se requiere una organización activa para crear planes de asientos.'
        );
      }

      const plan = await createSeatPlan({
        orgId,
        actorAccountId: actor.sittoAccountId,
        teamId: typeof body?.teamId === 'string' ? body.teamId : null,
        teamName: String(body?.teamName ?? ''),
        seatLimit: Number(body?.seatLimit ?? 0),
        monthlyCreditSeatPyg:
          body?.monthlyCreditSeatPyg !== undefined
            ? Number(body.monthlyCreditSeatPyg)
            : 0,
      });

      return NextResponse.json(
        { ok: true, plan, meta: { requestId } },
        { status: 201 }
      );
    }
  );
}
