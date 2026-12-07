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
    const data = await getMod16ReportingService().listSchedules(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['createSchedule']
    >[1];
    const schedule = await getMod16ReportingService().createSchedule(ctx, body);
    return NextResponse.json({ schedule }, { status: 201 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      scheduleId?: number;
      isActive?: boolean;
    };
    await getMod16ReportingService().toggleSchedule(
      ctx,
      Number(body.scheduleId),
      Boolean(body.isActive)
    );
    const updated = await getMod16ReportingService().listSchedules(ctx);
    return NextResponse.json(updated, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
