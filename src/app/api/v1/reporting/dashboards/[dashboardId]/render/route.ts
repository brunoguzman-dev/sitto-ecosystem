import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ dashboardId: string }> }
) {
  try {
    const { dashboardId } = await params;
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const rendered = await getMod16ReportingService().renderDashboard(
      ctx,
      Number(dashboardId),
      rights
    );
    return NextResponse.json(rendered, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
