import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, viewerUserId } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const assignedUserIdRaw = url.searchParams.get('assignedUserId');
    const onlyOpen = url.searchParams.get('onlyOpen') === 'true';
    const search = url.searchParams.get('search') ?? undefined;
    const limitRaw = url.searchParams.get('limit');
    const offsetRaw = url.searchParams.get('offset');

    const activities = await getMod03CrmService().listActivities(ctx, {
      assignedUserId: assignedUserIdRaw ? Number(assignedUserIdRaw) : undefined,
      onlyOpen,
      viewerUserId,
      search,
      limit: limitRaw ? Number(limitRaw) : undefined,
      offset: offsetRaw ? Number(offsetRaw) : undefined,
    });
    return NextResponse.json(
      { activities },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['createActivity']
    >[1];
    const result = await getMod03CrmService().createActivity(ctx, body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const scope = (url.searchParams.get('scope') ?? 'THIS_ONLY') as
      | 'THIS_ONLY'
      | 'THIS_AND_FOLLOWING'
      | 'ENTIRE_SERIES';
    const body = (await req.json().catch(() => ({}))) as {
      activityId?: number;
      scope?: 'THIS_ONLY' | 'THIS_AND_FOLLOWING' | 'ENTIRE_SERIES';
    } & Parameters<Mod03CrmPgService['updateActivity']>[2];

    const activities = await getMod03CrmService().updateActivity(
      ctx,
      Number(body.activityId),
      body,
      body.scope ?? scope
    );
    return NextResponse.json({ activities }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
