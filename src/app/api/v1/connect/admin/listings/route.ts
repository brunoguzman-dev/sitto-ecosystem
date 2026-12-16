import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import {
  createConnectListing,
  listAdminConnectListingsPaged,
  type UpsertConnectListingInput,
} from '@/modules/connect/connect-admin-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const sp = req.nextUrl.searchParams;
    const limitRaw = sp.get('limit');
    const offsetRaw = sp.get('offset');
    const { items, pagination } = await listAdminConnectListingsPaged({
      status: sp.get('status') ?? undefined,
      kind: sp.get('kind') ?? undefined,
      nature: sp.get('nature') ?? undefined,
      category: sp.get('category') ?? undefined,
      allyId: sp.get('allyId') ?? undefined,
      search: sp.get('search') ?? undefined,
      limit: limitRaw ? Number(limitRaw) : undefined,
      offset: offsetRaw ? Number(offsetRaw) : undefined,
    });
    return NextResponse.json(
      { ok: true, listings: items, pagination },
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
    const body = (await req.json().catch(() => ({}))) as UpsertConnectListingInput;
    const listing = await createConnectListing(body, admin.actorLabel);
    return NextResponse.json(
      { ok: true, listing },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
