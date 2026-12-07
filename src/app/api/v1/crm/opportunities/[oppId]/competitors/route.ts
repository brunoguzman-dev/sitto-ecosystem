import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oppId: string }> }
) {
  try {
    const { oppId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['addOpportunityCompetitor']
    >[2];
    const opportunity = await getMod03CrmService().addOpportunityCompetitor(
      ctx,
      Number(oppId),
      body
    );
    return NextResponse.json({ opportunity }, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
