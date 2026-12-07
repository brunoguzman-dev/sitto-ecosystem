import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ oppId: string }> }
) {
  try {
    const { oppId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const opportunity = await getMod03CrmService().getOpportunity(ctx, Number(oppId));
    return NextResponse.json({ opportunity }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ oppId: string }> }
) {
  try {
    const { oppId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['updateOpportunity']
    >[2];
    const opportunity = await getMod03CrmService().updateOpportunity(
      ctx,
      Number(oppId),
      body
    );
    return NextResponse.json({ opportunity }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
