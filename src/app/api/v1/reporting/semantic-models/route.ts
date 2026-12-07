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
    const models = await getMod16ReportingService().listSemanticModels(ctx);
    return NextResponse.json({ models }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
