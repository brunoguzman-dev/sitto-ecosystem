import { NextRequest, NextResponse } from 'next/server';
import { Mod14ApiError, type HrReportKey } from '@/modules/hr/mod14-shared';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

const VALID_REPORTS = new Set<string>([
  'employee-list',
  'phone-book',
  'absences',
  'timesheet-utilization',
  'headcount-turnover',
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { reportKey: string } }
) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    if (!VALID_REPORTS.has(params.reportKey)) {
      throw new Mod14ApiError(404, 'HR_UNKNOWN_REPORT', `Informe '${params.reportKey}' no existe.`);
    }
    const report = await getMod14Service().getHrReport(
      ctx,
      params.reportKey as HrReportKey,
      actorOpts
    );
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { reportKey: string } }
) {
  return GET(req, { params });
}
