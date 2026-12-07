import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ queryId: string }> }
) {
  try {
    const { queryId } = await params;
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      parameters?: Record<string, unknown>;
      limit?: number;
    };
    const result = await getMod16ReportingService().executeSavedQuery(ctx, Number(queryId), {
      parameters: body.parameters,
      limit: body.limit,
      rights,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
