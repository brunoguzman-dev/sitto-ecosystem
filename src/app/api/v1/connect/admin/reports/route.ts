import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import {
  listAdminConnectListingReports,
  type ConnectReportStatus,
} from '@/modules/connect/connect-report-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const sp = req.nextUrl.searchParams;
    const rawStatus = (sp.get('status') ?? 'OPEN').toUpperCase();
    const status: ConnectReportStatus | 'ALL' =
      rawStatus === 'RESOLVED' || rawStatus === 'DISMISSED' || rawStatus === 'ALL'
        ? rawStatus
        : 'OPEN';
    const limit = Number(sp.get('limit') ?? 30);
    const offset = Number(sp.get('offset') ?? 0);

    const data = await listAdminConnectListingReports({
      status,
      limit: Number.isFinite(limit) ? limit : 30,
      offset: Number.isFinite(offset) ? offset : 0,
    });

    return NextResponse.json(
      { ok: true, items: data.items, totalCount: data.totalCount },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
