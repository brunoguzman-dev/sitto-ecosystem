import { NextRequest, NextResponse } from 'next/server';
import { iamPgErrorResponse, resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { getWorkspacesOverviewPg } from '@/modules/workspaces/workspaces-pg';
import { getAgileOverviewSnapshot } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const orgIds = session.companies.map((c) => c.orgId);
    const [overview, agileSnapshot] = await Promise.all([
      getWorkspacesOverviewPg({
        sittoAccountId: session.account.sittoAccountId,
        orgIds,
      }),
      getAgileOverviewSnapshot({
        sittoAccountId: session.account.sittoAccountId,
        orgIds,
      }),
    ]);

    return NextResponse.json(
      { ok: true, overview, agileSnapshot },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
