import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { listAdminConnectAuditLogPaged } from '@/modules/connect/connect-admin-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const sp = req.nextUrl.searchParams;
    const limitRaw = sp.get('limit');
    const offsetRaw = sp.get('offset');
    const { items, pagination } = await listAdminConnectAuditLogPaged({
      entityType: sp.get('entityType') ?? undefined,
      search: sp.get('search') ?? undefined,
      limit: limitRaw ? Number(limitRaw) : 20,
      offset: offsetRaw ? Number(offsetRaw) : 0,
    });
    return NextResponse.json(
      { ok: true, entries: items, pagination },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
