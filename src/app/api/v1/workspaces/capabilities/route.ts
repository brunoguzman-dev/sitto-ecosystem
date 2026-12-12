import { NextRequest, NextResponse } from 'next/server';
import { getSittoFeatureFlags } from '@/lib/sitto-features';
import {
  assertVerifiedOrgScope,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { getOrgSubscriptionSummary } from '@/modules/workspaces/workspaces-subscriptions-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'workspaces.capabilities.get' },
    async ({ requestId }) => {
      const features = getSittoFeatureFlags();
      let subscription = null;

      try {
        const actor = await resolveVerifiedWorkspaceActor(req);
        const requestedOrgId = req.nextUrl.searchParams.get('orgId');
        const orgId =
          assertVerifiedOrgScope(actor, requestedOrgId) ??
          actor.activeOrgIds[0] ??
          null;
        if (orgId) {
          subscription = await getOrgSubscriptionSummary({
            orgId,
            sittoAccountId: actor.sittoAccountId,
          });
        }
      } catch {
        // Anónimo o sin sesión activa: devuelve flags MVP públicos sin exponer detalles de suscripción
      }

      return NextResponse.json(
        { ok: true, features, subscription, meta: { requestId } },
        { status: 200 }
      );
    }
  );
}
