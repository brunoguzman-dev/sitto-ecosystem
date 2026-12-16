import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  IamPgServiceError,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { updateAccountAvatarUrl } from '@/iam/sitto-id-center-pg.service';
import {
  optimizeAvatarBufferServer,
  optimizeAvatarDataUrlServer,
  SERVER_PFP_MAX_INPUT_BYTES,
} from '@/lib/server-media-optimizer';

export const dynamic = 'force-dynamic';

async function persistAvatarToStorageOrInline(params: {
  sittoAccountId: string;
  buffer: Buffer;
  dataUrl: string;
}): Promise<{
  avatarUrl: string;
  storageBackend: 'SUPABASE_STORAGE' | 'LOCAL_INLINE';
}> {
  const supabaseUrl =
    process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const bucket =
    process.env.SUPABASE_AVATARS_BUCKET?.trim() || 'sitto-avatars';

  if (supabaseUrl && serviceKey) {
    const storagePath = `pfp/${params.sittoAccountId}/avatar.webp`;
    const objectUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(
      bucket
    )}/${storagePath}`;

    const attemptUpload = () =>
      fetch(objectUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': 'image/webp',
          'x-upsert': 'true',
        },
        body: new Uint8Array(params.buffer),
      });

    let res = await attemptUpload();
    if (!res.ok && (res.status === 400 || res.status === 404)) {
      const errBody = await res.text().catch(() => '');
      if (/bucket|not found/i.test(errBody)) {
        await fetch(`${supabaseUrl}/storage/v1/bucket`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            id: bucket,
            name: bucket,
            public: true,
            file_size_limit: 2 * 1024 * 1024,
            allowed_mime_types: ['image/webp', 'image/jpeg', 'image/png'],
          }),
        }).catch(() => {});
        res = await attemptUpload();
      }
    }

    if (res.ok) {
      const cacheBust = Date.now();
      return {
        avatarUrl: `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(
          bucket
        )}/${storagePath}?v=${cacheBust}`,
        storageBackend: 'SUPABASE_STORAGE',
      };
    }
  }

  return {
    avatarUrl: params.dataUrl,
    storageBackend: 'LOCAL_INLINE',
  };
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const contentType = (req.headers.get('content-type') ?? '').toLowerCase();

    let originalBytes = 0;
    let finalBytes = 0;
    let savedPercent = 0;
    let optimizedBuffer: Buffer;
    let optimizedDataUrl: string;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const fileEntry = formData.get('file');
      if (!fileEntry || typeof fileEntry === 'string') {
        throw new IamPgServiceError(
          422,
          'MISSING_AVATAR_FILE',
          'Adjuntá una imagen en el campo "file".'
        );
      }
      const arrayBuf = await fileEntry.arrayBuffer();
      const rawBuffer = Buffer.from(arrayBuf);
      if (rawBuffer.byteLength > SERVER_PFP_MAX_INPUT_BYTES) {
        throw new IamPgServiceError(
          413,
          'AVATAR_TOO_LARGE',
          'La foto de perfil supera el límite máximo permitido de 12 MB.'
        );
      }

      const res = await optimizeAvatarBufferServer(rawBuffer);
      optimizedBuffer = res.buffer;
      optimizedDataUrl = res.dataUrl;
      originalBytes = res.originalBytes;
      finalBytes = res.finalBytes;
      savedPercent = res.savedPercent;
    } else {
      const body = (await req.json().catch(() => ({}))) as {
        dataUrl?: string;
      };
      if (!body.dataUrl || !body.dataUrl.trim().startsWith('data:image/')) {
        throw new IamPgServiceError(
          422,
          'INVALID_AVATAR_INPUT',
          'Enviá un archivo de imagen o un dataUrl válido.'
        );
      }
      const res = await optimizeAvatarDataUrlServer(body.dataUrl);
      optimizedDataUrl = res.dataUrl;
      const base64Part = res.dataUrl.split(',')[1] ?? '';
      optimizedBuffer = Buffer.from(base64Part, 'base64');
      originalBytes = res.originalBytes;
      finalBytes = res.finalBytes;
      savedPercent = res.savedPercent;
    }

    const stored = await persistAvatarToStorageOrInline({
      sittoAccountId: session.account.sittoAccountId,
      buffer: optimizedBuffer,
      dataUrl: optimizedDataUrl,
    });

    const avatarUrl = await updateAccountAvatarUrl({
      sittoAccountId: session.account.sittoAccountId,
      avatarUrl: stored.avatarUrl,
      clientIp,
      userAgent,
    });

    return NextResponse.json(
      {
        ok: true,
        avatarUrl,
        originalBytes,
        finalBytes,
        savedPercent,
        storageBackend: stored.storageBackend,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    await updateAccountAvatarUrl({
      sittoAccountId: session.account.sittoAccountId,
      avatarUrl: null,
      clientIp,
      userAgent,
    });
    return NextResponse.json(
      { ok: true, avatarUrl: null },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
