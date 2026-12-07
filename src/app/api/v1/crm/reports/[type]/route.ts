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
  { params }: { params: Promise<{ type: string }> }
) {
  try {
    const { type } = await params;
    const { ctx, viewerUserId } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      rateMode?: 'HISTORICAL' | 'CURRENT';
      campaignId?: number;
    };
    const report = await getMod03CrmService().runCrmReport(ctx, {
      reportType: type as Parameters<Mod03CrmPgService['runCrmReport']>[1]['reportType'],
      rateMode: body.rateMode,
      campaignId: body.campaignId,
      viewerUserId,
    });
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
