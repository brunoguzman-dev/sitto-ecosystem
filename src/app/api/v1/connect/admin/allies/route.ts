import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import {
  createConnectAlly,
  listAdminConnectAlliesPaged,
  type CreateConnectAllyInput,
} from '@/modules/connect/connect-admin-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const sp = req.nextUrl.searchParams;
    const limitRaw = sp.get('limit');
    const offsetRaw = sp.get('offset');
    const { items, pagination } = await listAdminConnectAlliesPaged({
      search: sp.get('search') ?? undefined,
      status: sp.get('status') ?? undefined,
      commissionModel: sp.get('commissionModel') ?? undefined,
      limit: limitRaw ? Number(limitRaw) : undefined,
      offset: offsetRaw ? Number(offsetRaw) : undefined,
    });
    return NextResponse.json(
      { ok: true, allies: items, pagination },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const body = (await req.json().catch(() => ({}))) as CreateConnectAllyInput;
    const ally = await createConnectAlly(body, admin.actorLabel);
    return NextResponse.json(
      { ok: true, ally },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
