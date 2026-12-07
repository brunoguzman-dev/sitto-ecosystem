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
    const { ctx } = await resolveMod03RequestContext(req);
    const url = new URL(req.url);
    const oppType = url.searchParams.get('oppType') as 'SALES' | 'PURCHASING' | null;
    const status = url.searchParams.get('status') as 'OPEN' | 'WON' | 'LOST' | null;
    const opportunities = await getMod03CrmService().listOpportunities(ctx, {
      oppType: oppType ?? undefined,
      status: status ?? undefined,
    });
    return NextResponse.json({ opportunities }, { status: 200 });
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
