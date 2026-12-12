// ============================================================================
// SITTO — COMPRESIÓN MULTIMEDIA EN CLIENTE ANTES DE SUBIDA AL SERVIDOR
// Reduce resolución y recodifica imágenes raster a WebP/JPEG para ahorrar
// ancho de banda y espacio en PostgreSQL/Supabase.
// ============================================================================

export const CLIENT_MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

export interface CompressedUploadResult {
  file: File;
  originalBytes: number;
  finalBytes: number;
  compressed: boolean;
  savedPercent: number;
}

const COMPRESSIBLE_RASTER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/bmp',
]);

async function loadImageElementFromFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceFileExtension(name: string, ext: string): string {
  const clean = name.trim() || 'imagen';
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0) return `${clean}.${ext}`;
  return `${clean.slice(0, dotIdx)}.${ext}`;
}

export async function compressFileForUpload(
  file: File,
  opts?: {
    maxDimension?: number;
    quality?: number;
    maxUploadBytes?: number;
  }
): Promise<CompressedUploadResult> {
  const originalBytes = file.size;
  const maxDimension = opts?.maxDimension ?? 1920;
  const quality = opts?.quality ?? 0.78;
  const maxUploadBytes = opts?.maxUploadBytes ?? CLIENT_MAX_UPLOAD_BYTES;
  const mime = (file.type || '').toLowerCase();

  let workingFile = file;
  let compressed = false;

  if (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    COMPRESSIBLE_RASTER_MIMES.has(mime) &&
    originalBytes > 40 * 1024
  ) {
    try {
      const img = await loadImageElementFromFile(file);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (srcW > 0 && srcH > 0) {
        const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const targetMime = mime === 'image/png' ? 'image/webp' : 'image/webp';
          let blob = await canvasToBlob(canvas, targetMime, quality);
          let outExt = 'webp';

          if (!blob || blob.type !== 'image/webp') {
            blob = await canvasToBlob(canvas, 'image/jpeg', quality);
            outExt = 'jpg';
          }

          if (blob && blob.size > 0 && blob.size < originalBytes) {
            workingFile = new File(
              [blob],
              replaceFileExtension(file.name, outExt),
              {
                type: blob.type || `image/${outExt === 'jpg' ? 'jpeg' : 'webp'}`,
                lastModified: Date.now(),
              }
            );
            compressed = true;
          }
        }
      }
    } catch {
      // Fallback al archivo original si el navegador no soporta recodificación
    }
  }

  if (workingFile.size > maxUploadBytes) {
    const mb = (workingFile.size / (1024 * 1024)).toFixed(1);
    const limitMb = Math.round(maxUploadBytes / (1024 * 1024));
    throw new Error(
      `El archivo "${workingFile.name}" (${mb} MB) supera el límite de ${limitMb} MB tras optimizar.`
    );
  }

  const savedPercent =
    compressed && originalBytes > 0
      ? Math.max(
          1,
          Math.round(((originalBytes - workingFile.size) / originalBytes) * 100)
        )
      : 0;

  return {
    file: workingFile,
    originalBytes,
    finalBytes: workingFile.size,
    compressed,
    savedPercent,
  };
}

export function formatCompactFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
