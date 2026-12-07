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
    const defaults = await getMod16ReportingService().listLayoutDefaults(ctx);
    return NextResponse.json({ defaults }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['upsertLayoutDefault']
    >[1];
    const mapping = await getMod16ReportingService().upsertLayoutDefault(ctx, body);
    return NextResponse.json({ defaultMapping: mapping }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
