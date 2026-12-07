import { NextRequest, NextResponse } from 'next/server';
import { Mod15ApiError, type ProjectReportKey } from '@/modules/projects/mod15-shared';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

const VALID_REPORTS = new Set<string>([
  'stage-analysis',
  'open-issues',
  'resources-timesheets',
  'profitability',
  'evm-portfolio',
  'budget-vs-actual',
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { reportKey: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    if (!VALID_REPORTS.has(params.reportKey)) {
      throw new Mod15ApiError(404, 'PRJ_UNKNOWN_REPORT', `Informe '${params.reportKey}' no existe.`);
    }
    const report = await getMod15Service().getProjectReport(
      ctx,
      params.reportKey as ProjectReportKey
    );
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { reportKey: string } }
) {
  return GET(req, { params });
}
