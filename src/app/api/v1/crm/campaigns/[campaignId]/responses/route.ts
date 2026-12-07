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
  { params }: { params: Promise<{ campaignId: string }> }
) {
  try {
    const { campaignId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['recordCampaignResponse']
    >[2];
    const campaign = await getMod03CrmService().recordCampaignResponse(
      ctx,
      Number(campaignId),
      body
    );
    return NextResponse.json({ campaign }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
