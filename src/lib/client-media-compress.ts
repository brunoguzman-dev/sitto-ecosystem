// ============================================================================
// SITTO — COMPRESIÓN MULTIMEDIA EN CLIENTE ANTES DE SUBIDA AL SERVIDOR
// Reduce resolución y recodifica imágenes raster a WebP/JPEG para ahorrar
// ancho de banda y espacio en PostgreSQL/Supabase.
// ============================================================================

export const CLIENT_MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB
export const CLIENT_PFP_MAX_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB para fotos de celular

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
  'image/pjpeg',
  'image/x-png',
  'image/webp',
  'image/bmp',
  'image/heic',
  'image/heif',
]);

const FORCE_RECODE_MIMES = new Set([
  'image/bmp',
  'image/heic',
  'image/heif',
]);

function hasImageExtension(name: string): boolean {
  const lower = (name || '').trim().toLowerCase();
  return /\.(png|jpe?g|webp|bmp|heic|heif)$/i.test(lower);
}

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

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo serializar la imagen.'));
      }
    };
    reader.onerror = () => reject(new Error('Error leyendo imagen procesada.'));
    reader.readAsDataURL(blob);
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
  const isCompressibleImage =
    COMPRESSIBLE_RASTER_MIMES.has(mime) || (!mime && hasImageExtension(file.name));
  const mustRecode = FORCE_RECODE_MIMES.has(mime) || !mime;

  let workingFile = file;
  let compressed = false;

  if (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    isCompressibleImage &&
    (originalBytes > 16 * 1024 || mustRecode)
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

          let blob = await canvasToBlob(canvas, 'image/webp', quality);
          let outExt = 'webp';

          if (!blob || blob.type !== 'image/webp') {
            blob = await canvasToBlob(canvas, 'image/jpeg', quality);
            outExt = 'jpg';
          }

          if (blob && blob.size > 0 && (mustRecode || blob.size < originalBytes)) {
            workingFile = new File(
              [blob],
              replaceFileExtension(file.name, outExt),
              {
                type: blob.type || `image/${outExt === 'jpg' ? 'jpeg' : 'webp'}`,
                lastModified: Date.now(),
              }
            );
            compressed = blob.size < originalBytes;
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

export async function compressAvatarToDataUrl(file: File): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/') && !hasImageExtension(file.name)) {
    throw new Error('Selecciona una imagen válida (PNG, JPG, WEBP o GIF) para tu foto de perfil.');
  }
  if (file.size > CLIENT_PFP_MAX_INPUT_BYTES) {
    throw new Error('La foto de perfil supera el límite máximo permitido de 12 MB.');
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return blobToDataUrl(file);
  }

  const img = await loadImageElementFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('No se pudieron leer las dimensiones de la imagen seleccionada.');
  }

  const renderSquare = async (dim: number, q: number, preferJpeg = false): Promise<string> => {
    const canvas = document.createElement('canvas');
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo inicializar el lienzo de compresión.');

    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, Math.round((srcW - side) / 2));
    const sy = Math.max(0, Math.round((srcH - side) / 2));
    ctx.drawImage(img, sx, sy, side, side, 0, 0, dim, dim);

    let blob = preferJpeg ? null : await canvasToBlob(canvas, 'image/webp', q);
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', q);
    }
    if (!blob) throw new Error('No se pudo comprimir la foto de perfil.');
    return blobToDataUrl(blob);
  };

  let dataUrl = await renderSquare(256, 0.82, false);
  if (dataUrl.length > 90_000) {
    dataUrl = await renderSquare(192, 0.72, true);
  }
  if (dataUrl.length > 115_000) {
    dataUrl = await renderSquare(144, 0.64, true);
  }
  if (dataUrl.length > 118_000) {
    throw new Error('La foto sigue siendo muy pesada tras comprimirla. Intenta con otra imagen.');
  }
  return dataUrl;
}

export function formatCompactFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
