import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import {
  deleteConnectListingMedia,
  updateConnectListingMedia,
} from '@/modules/connect/connect-admin-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: { listingId: string; mediaId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const body = (await req.json().catch(() => ({}))) as {
      isCover?: boolean;
      sortOrder?: number;
      altText?: string;
    };
    const media = await updateConnectListingMedia(
      {
        listingId: context.params.listingId,
        mediaId: context.params.mediaId,
        isCover: body.isCover,
        sortOrder: body.sortOrder,
        altText: body.altText,
      },
      admin.actorLabel
    );
    return NextResponse.json(
      { ok: true, media },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { listingId: string; mediaId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    await deleteConnectListingMedia(
      {
        listingId: context.params.listingId,
        mediaId: context.params.mediaId,
      },
      admin.actorLabel
    );
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
