import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ modelCode: string }> }
) {
  try {
    const { modelCode } = await params;
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      rowDimensions?: string[];
      colDimension?: string | null;
      measureField?: string;
      agg?: 'SUM' | 'AVG' | 'COUNT' | 'MIN' | 'MAX';
    };

    const pivot = await getMod16ReportingService().executePivot(ctx, {
      modelCode,
      rowDimensions: Array.isArray(body.rowDimensions) ? body.rowDimensions : [],
      colDimension: body.colDimension,
      measureField: String(body.measureField ?? 'total_lc'),
      agg: body.agg,
      rights,
    });
    return NextResponse.json(pivot, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
