import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';
import type { Mod16ReportingPgService } from '@/modules/reporting/reporting-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const dashboards = await getMod16ReportingService().listDashboards(ctx);
    return NextResponse.json({ dashboards }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['createDashboardAndWidget']
    >[1];
    const dashboard = await getMod16ReportingService().createDashboardAndWidget(ctx, body);
    return NextResponse.json({ dashboard }, { status: 201 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
