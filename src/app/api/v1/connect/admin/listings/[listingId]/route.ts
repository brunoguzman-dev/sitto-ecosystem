import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import {
  deleteDraftConnectListing,
  updateConnectListing,
  type UpsertConnectListingInput,
} from '@/modules/connect/connect-admin-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { listingId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const body = (await req.json().catch(() => ({}))) as UpsertConnectListingInput;
    const listing = await updateConnectListing(
      context.params.listingId,
      body,
      admin.actorLabel
    );
    return NextResponse.json(
      { ok: true, listing },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { listingId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    await deleteDraftConnectListing(context.params.listingId, admin.actorLabel);
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
