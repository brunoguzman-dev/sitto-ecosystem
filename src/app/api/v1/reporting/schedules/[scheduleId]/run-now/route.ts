import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ scheduleId: string }> }
) {
  try {
    const { scheduleId } = await params;
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      referenceDateIso?: string;
    };

    const res = await getMod16ReportingService().runScheduleNow(ctx, Number(scheduleId), {
      referenceDateIso: body.referenceDateIso,
      rights,
    });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
