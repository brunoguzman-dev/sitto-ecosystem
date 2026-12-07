import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const suite = await getMod16ReportingService().getExecutivePyAnalyticsSuite(ctx, {
      fromDate: sp.get('fromDate') ?? undefined,
      toDate: sp.get('toDate') ?? undefined,
      asOfDate: sp.get('asOfDate') ?? undefined,
    });
    return NextResponse.json(suite, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
