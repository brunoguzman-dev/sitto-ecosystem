import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const scan = await getMod16ReportingService().runAnomalyScan(ctx);
    return NextResponse.json(scan, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
