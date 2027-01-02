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
    const service = getMod16ReportingService();
    const [queries, categories, executionLogs] = await Promise.all([
      service.listSavedQueries(ctx),
      service.listCategories(ctx),
      service.listExecutionLogs(ctx, 30),
    ]);
    return NextResponse.json(
      { queries, categories, executionLogs },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['createSavedQuery']
    >[1];
    const query = await getMod16ReportingService().createSavedQuery(ctx, {
      ...body,
      rights,
    });
    return NextResponse.json(
      { query },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
