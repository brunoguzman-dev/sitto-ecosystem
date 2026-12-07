import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> }
) {
  try {
    const { campaignId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      refreshTargetGroup?: boolean;
      generateActivities?: boolean;
    };
    const result = await getMod03CrmService().executeCampaignWizard(
      ctx,
      Number(campaignId),
      body
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
