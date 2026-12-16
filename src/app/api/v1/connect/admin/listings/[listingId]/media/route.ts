import { NextRequest, NextResponse } from 'next/server';
import { generateUuidV7 } from '@/iam/crypto';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { addConnectListingMedia } from '@/modules/connect/connect-admin-pg.service';
import { uploadConnectListingMediaBinary } from '@/modules/connect/connect-media-storage.service';
import { ConnectPgError, connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { listingId: string } }
) {
  try {
    const admin = await requireConnectLocalAdmin(req);
    const listingId = context.params.listingId;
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

    const body = (await req.json().catch(() => ({}))) as {
      externalUrl?: string;
      altText?: string;
      isCover?: boolean;
    };
    const externalUrl = String(body.externalUrl ?? '').trim();
    if (!/^https:\/\/.+/i.test(externalUrl)) {
      throw new ConnectPgError(
        422,
        'INVALID_MEDIA_URL',
        'Enviá un archivo multipart/form-data o una URL https:// válida.'
      );
    }

    const media = await addConnectListingMedia(
      {
        listingId,
        storagePath: 'external-url',
        publicUrl: externalUrl,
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
