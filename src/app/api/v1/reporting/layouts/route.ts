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
    const [layouts, defaults, printSequences] = await Promise.all([
      service.listLayouts(ctx),
      service.listLayoutDefaults(ctx),
      service.listPrintSequences(ctx),
    ]);
    return NextResponse.json({ layouts, defaults, printSequences }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['createLayout']
    >[1];
    const layout = await getMod16ReportingService().createLayout(ctx, body);
    return NextResponse.json({ layout }, { status: 201 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
