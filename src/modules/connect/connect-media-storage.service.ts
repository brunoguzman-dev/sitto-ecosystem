import { optimizeRasterMediaBufferServer } from '@/lib/server-media-optimizer';
import { ConnectPgError } from '@/modules/connect/connect-pg';

export const CONNECT_MEDIA_MAX_BYTES = 12 * 1024 * 1024; // 12 MB entrada (se comprime en servidor)
export const CONNECT_LOCAL_INLINE_MAX_BYTES = 1200 * 1024; // 1.2 MB fallback local sin Storage

export interface ValidatedConnectImage {
  mime: 'image/webp' | 'image/jpeg' | 'image/png';
  ext: 'webp' | 'jpg' | 'png';
}

export function validateConnectImageBuffer(buf: Buffer): ValidatedConnectImage {
  if (!Buffer.isBuffer(buf) || buf.byteLength === 0) {
    throw new ConnectPgError(
      422,
      'INVALID_MEDIA_SIZE',
      'El archivo de imagen está vacío.'
    );
  }
  if (buf.byteLength > CONNECT_MEDIA_MAX_BYTES) {
    throw new ConnectPgError(
      422,
      'INVALID_MEDIA_SIZE',
      'La imagen supera el máximo permitido de 12 MB.'
    );
  }

  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  if (
    buf.byteLength >= 4 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  if (
    buf.byteLength >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  throw new ConnectPgError(
    422,
    'UNSUPPORTED_MEDIA_TYPE',
    'Solo se admiten imágenes WebP, PNG o JPEG válidas.'
  );
}

function getSupabaseStorageConfig() {
  const supabaseUrl =
    process.env.SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const bucket =
    process.env.SUPABASE_CONNECT_MEDIA_BUCKET?.trim() || 'sitto-connect-media';
  return { supabaseUrl, serviceKey, bucket };
}

export interface ConnectMediaUploadResult {
  storagePath: string;
  publicUrl: string;
  storageBackend: 'SUPABASE_STORAGE' | 'LOCAL_INLINE';
  mime: 'image/webp' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  originalSizeBytes: number;
  savedPercent: number;
}

export async function uploadConnectListingMediaBinary(params: {
  listingId: string;
  mediaId: string;
  buffer: Buffer;
}): Promise<ConnectMediaUploadResult> {
  const validated = validateConnectImageBuffer(params.buffer);
  const { supabaseUrl, serviceKey, bucket } = getSupabaseStorageConfig();
  const useSupabase = Boolean(supabaseUrl && serviceKey);

  const optimized = await optimizeRasterMediaBufferServer(params.buffer, {
    maxDimension: 2048,
    quality: 88,
    highDetail: true,
    maxOutputBytes: useSupabase ? undefined : CONNECT_LOCAL_INLINE_MAX_BYTES,
    originalMime: validated.mime,
    originalExt: validated.ext,
  });

  const mime = optimized.mime;
  const ext = optimized.ext;
  const finalBuffer = optimized.buffer;

  if (useSupabase) {
    const storagePath = `listings/${params.listingId}/${params.mediaId}.${ext}`;
    const objectUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(
      bucket
    )}/${storagePath}`;

    const attemptUpload = async () =>
      fetch(objectUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': mime,
          'x-upsert': 'true',
        },
        body: new Uint8Array(finalBuffer),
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
            file_size_limit: 5242880,
            allowed_mime_types: ['image/webp', 'image/jpeg', 'image/png'],
          }),
        }).catch(() => {});
        res = await attemptUpload();
      }
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new ConnectPgError(
        502,
        'SUPABASE_STORAGE_UPLOAD_FAILED',
        `No se pudo subir la imagen a Supabase Storage (${res.status}). ${detail.slice(0, 140)}`.trim()
      );
    }

    return {
      storagePath,
      publicUrl: `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(
        bucket
      )}/${storagePath}`,
      storageBackend: 'SUPABASE_STORAGE',
      mime,
      sizeBytes: finalBuffer.byteLength,
      originalSizeBytes: optimized.originalBytes,
      savedPercent: optimized.savedPercent,
    };
  }

  if (finalBuffer.byteLength > CONNECT_LOCAL_INLINE_MAX_BYTES) {
    throw new ConnectPgError(
      422,
      'LOCAL_MEDIA_TOO_LARGE',
      'Sin SUPABASE_URL configurado, la imagen superó los 700 KB incluso tras compresión.'
    );
  }

  return {
    storagePath: 'inline-local',
    publicUrl: `data:${mime};base64,${finalBuffer.toString('base64')}`,
    storageBackend: 'LOCAL_INLINE',
    mime,
    sizeBytes: finalBuffer.byteLength,
    originalSizeBytes: optimized.originalBytes,
    savedPercent: optimized.savedPercent,
  };
}

export async function deleteConnectListingMediaBinary(
  storagePath: string
): Promise<void> {
  if (
    !storagePath ||
    storagePath === 'inline-local' ||
    storagePath === 'external-url'
  ) {
    return;
  }
  const { supabaseUrl, serviceKey, bucket } = getSupabaseStorageConfig();
  if (!supabaseUrl || !serviceKey) return;

  try {
    await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${storagePath}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
        },
      }
    );
  } catch {
    // Eliminación no bloqueante si el objeto ya no existe
  }
}
