import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  parseIsoDateParam,
  parsePositiveIntParam,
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
      campaignId?: number | string | null;
      oppType?: 'SALES' | 'PURCHASING';
      salespersonId?: number | string | null;
      dateFrom?: string | null;
      dateTo?: string | null;
    };
    const salespersonId =
      body.salespersonId != null ? parsePositiveIntParam(String(body.salespersonId), 'salespersonId') : undefined;
    const campaignId =
      body.campaignId != null ? parsePositiveIntParam(String(body.campaignId), 'campaignId') : undefined;
    const dateFrom = parseIsoDateParam(body.dateFrom ?? undefined, 'dateFrom');
    const dateTo = parseIsoDateParam(body.dateTo ?? undefined, 'dateTo');

    const report = await getMod03CrmService().runCrmReport(ctx, {
      reportType: type as Parameters<Mod03CrmPgService['runCrmReport']>[1]['reportType'],
      rateMode: body.rateMode,
      campaignId,
      oppType: body.oppType,
      salespersonId,
      dateFrom,
      dateTo,
      viewerUserId,
    });
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
