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
    const { ctx } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const rawOppType = url.searchParams.get('oppType')?.trim().toUpperCase();
    const oppType =
      rawOppType === 'SALES' || rawOppType === 'PURCHASING' ? rawOppType : undefined;
    const rawStatus = url.searchParams.get('status')?.trim().toUpperCase();
    const status =
      rawStatus === 'OPEN' || rawStatus === 'WON' || rawStatus === 'LOST'
        ? rawStatus
        : undefined;
    const salespersonId = parsePositiveIntParam(url.searchParams.get('salespersonId'), 'salespersonId');
    const search = url.searchParams.get('search') ?? undefined;
    const page = parsePositiveIntParam(url.searchParams.get('page'), 'page') ?? 1;
    const pageSize = parsePositiveIntParam(url.searchParams.get('pageSize'), 'pageSize') ?? 50;

    const result = await getMod03CrmService().listOpportunitiesPaged(ctx, {
      oppType,
      status,
      salespersonId,
      search,
      page,
      pageSize,
    });
    return NextResponse.json(result, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['createOpportunity']
    >[1];
    const opportunity = await getMod03CrmService().createOpportunity(ctx, body);
    return NextResponse.json({ opportunity }, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      oppId?: number;
    } & Parameters<Mod03CrmPgService['updateOpportunity']>[2];
    const opportunity = await getMod03CrmService().updateOpportunity(
      ctx,
      Number(body.oppId),
      body
    );
    return NextResponse.json({ opportunity }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
