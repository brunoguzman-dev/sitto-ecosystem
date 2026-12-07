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
    const catalog = await getMod16ReportingService().listStandardCatalog(ctx);
    return NextResponse.json({ catalog }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      reportCode?: string;
      fromDate?: string;
      toDate?: string;
      dim1Code?: string | null;
      dimCode?: number;
      excludeClosingEntries?: boolean;
    };
    const report = await getMod16ReportingService().runStandardReport(ctx, {
      reportCode: String(body.reportCode ?? 'FIN_BALANCE_SHEET'),
      fromDate: body.fromDate,
      toDate: body.toDate,
      dim1Code: body.dim1Code,
      dimCode: body.dimCode,
      excludeClosingEntries: body.excludeClosingEntries,
      rights,
    });
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
