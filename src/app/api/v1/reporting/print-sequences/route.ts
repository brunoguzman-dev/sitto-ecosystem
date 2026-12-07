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
    const printSequences = await getMod16ReportingService().listPrintSequences(ctx);
    return NextResponse.json({ printSequences }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['createPrintSequence']
    >[1];
    const sequence = await getMod16ReportingService().createPrintSequence(ctx, body);
    return NextResponse.json({ sequence }, { status: 201 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
