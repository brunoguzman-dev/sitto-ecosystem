import { NextRequest, NextResponse } from 'next/server';
import { generateUuidV7 } from '@/iam/crypto';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { addConnectListingMedia } from '@/modules/connect/connect-admin-pg.service';
import { isValidUuid } from '@/modules/connect/connect-domain';
import {
  CONNECT_MEDIA_MAX_BYTES,
  uploadConnectListingMediaBinary,
} from '@/modules/connect/connect-media-storage.service';
import {
  ConnectPgError,
  connectPgErrorResponse,
  ensureConnectPgSchema,
  getConnectPgPool,
} from '@/modules/connect/connect-pg';
import {
  connectMediaExternalBodySchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { listingId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const listingId = context.params.listingId;
    if (!isValidUuid(listingId)) {
      throw new ConnectPgError(400, 'INVALID_LISTING_ID', 'ID de oferta inválido.');
    }

    await ensureConnectPgSchema();
    const pool = getConnectPgPool();
    const existsRes = await pool.query<{ listing_id: string }>(
      `SELECT listing_id FROM sc_listings WHERE listing_id = $1 LIMIT 1`,
      [listingId]
    );
    if (existsRes.rows.length === 0) {
      throw new ConnectPgError(404, 'LISTING_NOT_FOUND', 'La oferta no existe.');
    }

    const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const fileEntry = formData.get('file');
      if (!fileEntry || typeof fileEntry === 'string') {
        throw new ConnectPgError(
          422,
          'MISSING_MEDIA_FILE',
          'Adjuntá una imagen en el campo "file".'
        );
      }
      if (fileEntry.size > CONNECT_MEDIA_MAX_BYTES) {
        throw new ConnectPgError(
          422,
          'INVALID_MEDIA_SIZE',
          'La imagen supera el máximo permitido de 12 MB.'
        );
      }

      const arrayBuf = await fileEntry.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const mediaId = generateUuidV7();
      const uploaded = await uploadConnectListingMediaBinary({
        listingId,
        mediaId,
        buffer,
      });

      const altText = String(formData.get('altText') ?? '').trim();
      const isCoverRaw = String(formData.get('isCover') ?? '').toLowerCase();
      const isCover = isCoverRaw === 'true' || isCoverRaw === '1';

      const media = await addConnectListingMedia(
        {
          listingId,
          mediaId,
          storagePath: uploaded.storagePath,
          publicUrl: uploaded.publicUrl,
          altText,
          isCover,
        },
        admin.actorLabel
      );

      return NextResponse.json(
        {
          ok: true,
          media,
          storageBackend: uploaded.storageBackend,
          sizeBytes: uploaded.sizeBytes,
          originalSizeBytes: uploaded.originalSizeBytes,
          savedPercent: uploaded.savedPercent,
        },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const body = await parseConnectValidatedBody(
      req,
      connectMediaExternalBodySchema
    );

    const media = await addConnectListingMedia(
      {
        listingId,
        storagePath: 'external-url',
        publicUrl: body.externalUrl,
        altText: body.altText,
        isCover: body.isCover,
      },
      admin.actorLabel
    );

    return NextResponse.json(
      { ok: true, media, storageBackend: 'EXTERNAL_URL' },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
