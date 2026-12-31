import { NextRequest, NextResponse } from 'next/server';
import { validateWebPushEndpoint } from '@/lib/web-push-url-guard';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  countMyPushSubscriptions,
  removePushSubscription,
  upsertPushSubscription,
} from '@/modules/workspaces/workspaces-notifications-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.push.status' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const subscribedCount = await countMyPushSubscriptions(actor.sittoAccountId).catch(() => 0);
    const vapidPublicKey =
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
      process.env.VAPID_PUBLIC_KEY?.trim() ||
      null;
    return NextResponse.json(
      {
        ok: true,
        vapidPublicKey,
        subscribedCount,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.push.subscribe' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<{
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    }>(req);

    const endpoint = String(body?.endpoint ?? '').trim();
    const p256dh = String(body?.keys?.p256dh ?? '').trim();
    const auth = String(body?.keys?.auth ?? '').trim();
    const checked = validateWebPushEndpoint(endpoint);
    if (!checked.ok || !p256dh || !auth) {
      return NextResponse.json(
        { ok: false, error: 'Suscripción Push inválida o proveedor no autorizado.' },
        { status: 422 }
      );
    }

    const res = await upsertPushSubscription({
      sittoAccountId: actor.sittoAccountId,
      endpoint: checked.url,
      p256dh,
      auth,
      userAgent: req.headers.get('user-agent') ?? '',
    });

    return NextResponse.json(
      { ok: true, subscriptionId: res.subscriptionId },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}

export async function DELETE(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.push.unsubscribe' }, async () => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<{ endpoint?: string }>(req).catch(
      () => ({ endpoint: '' })
    );
    const endpoint = String(body?.endpoint ?? '').trim();
    if (!endpoint) {
      return NextResponse.json({ ok: true, deleted: 0 }, { status: 200 });
    }
    const deleted = await removePushSubscription({
      sittoAccountId: actor.sittoAccountId,
      endpoint,
    });
    return NextResponse.json(
      { ok: true, deleted },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  });
}
