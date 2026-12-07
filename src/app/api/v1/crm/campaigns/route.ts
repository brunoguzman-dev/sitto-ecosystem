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
    const campaigns = await getMod03CrmService().listCampaigns(ctx);
    return NextResponse.json({ campaigns }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['createCampaign']
    >[1];
    const campaign = await getMod03CrmService().createCampaign(ctx, body);
    return NextResponse.json({ campaign }, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
