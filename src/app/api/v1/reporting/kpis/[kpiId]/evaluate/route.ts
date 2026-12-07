import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ kpiId: string }> }
) {
  try {
    const { kpiId } = await params;
    const { ctx } = await resolveMod16RequestContext(req);
    const url = new URL(req.url);
    const referenceDateIso = url.searchParams.get('referenceDate') ?? undefined;
    const overrideComparison = url.searchParams.get('comparison') as
      | 'PREVIOUS_PERIOD'
      | 'NONE'
      | null;

    const evaluation = await getMod16ReportingService().evaluateKpi(ctx, Number(kpiId), {
      referenceDateIso,
      overrideComparison: overrideComparison ?? undefined,
    });
    return NextResponse.json({ evaluation }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
