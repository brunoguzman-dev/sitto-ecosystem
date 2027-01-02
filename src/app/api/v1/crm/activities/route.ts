import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  parsePositiveIntParam,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, viewerUserId } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const assignedUserId = parsePositiveIntParam(url.searchParams.get('assignedUserId'), 'assignedUserId');
    const onlyOpen = url.searchParams.get('onlyOpen') === 'true';
    const search = url.searchParams.get('search') ?? undefined;
    const limit = parsePositiveIntParam(url.searchParams.get('limit'), 'limit');
    const offsetRaw = url.searchParams.get('offset');
    const offsetParsed = offsetRaw?.trim() ? Number(offsetRaw.trim()) : undefined;
    const offset =
      offsetParsed !== undefined && Number.isInteger(offsetParsed) && offsetParsed >= 0
        ? offsetParsed
        : undefined;
    const pageParam = parsePositiveIntParam(url.searchParams.get('page'), 'page');
    const pageSizeParam = parsePositiveIntParam(url.searchParams.get('pageSize'), 'pageSize');

    const resolvedPageSize = pageSizeParam ?? limit ?? 50;
    const resolvedPage =
      pageParam ??
      (offset !== undefined ? Math.floor(offset / Math.max(1, resolvedPageSize)) + 1 : 1);

    const result = await getMod03CrmService().listActivitiesPaged(ctx, {
      assignedUserId,
      onlyOpen,
      viewerUserId,
      search,
      page: resolvedPage,
      pageSize: resolvedPageSize,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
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
