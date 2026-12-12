import { NextRequest, NextResponse } from 'next/server';
import {
  assertVerifiedOrgScope,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getOrgSubscriptionSummary } from '@/modules/workspaces/workspaces-subscriptions-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.subscription.get' },
    async ({ requestId }) => {
      const actor = await resolveVerifiedWorkspaceActor(req);
      const scope = resolveWorkspaceScope(req, actor);
      const orgId =
        assertVerifiedOrgScope(actor, req.nextUrl.searchParams.get('orgId')) ??
        (scope.mode === 'ORG' ? scope.orgId : null) ??
        actor.activeOrgIds[0] ??
        null;

      if (!orgId) {
        return NextResponse.json(
          { ok: true, subscription: null, meta: { requestId } },
          { status: 200 }
        );
      }

      const subscription = await getOrgSubscriptionSummary({
        orgId,
        sittoAccountId: actor.sittoAccountId,
      });

      return NextResponse.json(
        { ok: true, subscription, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}
