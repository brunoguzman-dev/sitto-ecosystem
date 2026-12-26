import { NextRequest, NextResponse } from 'next/server';
import {
  getMod09Service,
  mod09ErrorResponse,
  resolveMod09RequestContext,
} from '@/modules/inventory/mod09-http';
import { Mod09ApiError } from '@/modules/inventory/mod09-shared';
import {
  optimizeRasterMediaBufferServer,
  SERVER_MEDIA_MAX_INPUT_BYTES,
} from '@/lib/server-media-optimizer';

export const dynamic = 'force-dynamic';

const DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|heic|heif|avif);base64,([A-Za-z0-9+/=\s]+)$/i;

export async function POST(
  req: NextRequest,
  { params }: { params: { itemId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const itemId = Number(params.itemId);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new Mod09ApiError(400, 'INV_INVALID_ITEM_ID', 'Identificador de artículo inválido.');
    }

    const contentType = req.headers.get('content-type') ?? '';
    let caption = '';
    let setAsPrimary = true;
    let rawBuffer: Buffer | null = null;
    let originalMime: 'image/webp' | 'image/jpeg' | 'image/png' | undefined;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      caption = String(form.get('caption') ?? '').trim().slice(0, 120);
      setAsPrimary = String(form.get('setAsPrimary') ?? 'true') !== 'false';
      const file = form.get('file');
      if (!(file instanceof File) || file.size === 0) {
        throw new Mod09ApiError(400, 'INV_MEDIA_EMPTY', 'Seleccioná una imagen válida para el producto.');
      }
      if (file.size > SERVER_MEDIA_MAX_INPUT_BYTES) {
        throw new Mod09ApiError(413, 'INV_MEDIA_TOO_LARGE', 'La imagen supera el límite máximo de 12 MB.');
      }
      const arr = await file.arrayBuffer();
      rawBuffer = Buffer.from(arr);
      if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp') {
        originalMime = file.type;
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as {
        dataUrl?: string;
        caption?: string;
        setAsPrimary?: boolean;
      };
      caption = String(body.caption ?? '').trim().slice(0, 120);
      setAsPrimary = body.setAsPrimary !== false;
      const dataUrl = String(body.dataUrl ?? '').trim();
      const match = DATA_URL_RE.exec(dataUrl);
      if (!match) {
        throw new Mod09ApiError(
          400,
          'INV_MEDIA_INVALID_FORMAT',
          'Formato de imagen inválido (se admite PNG, JPG o WebP).'
        );
      }
      const ext = match[1].toLowerCase();
      if (ext === 'png') originalMime = 'image/png';
      else if (ext === 'webp') originalMime = 'image/webp';
      else if (ext === 'jpeg' || ext === 'jpg') originalMime = 'image/jpeg';
      rawBuffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    }

    const optimized = await optimizeRasterMediaBufferServer(rawBuffer, {
      maxDimension: 960,
      quality: 84,
      maxOutputBytes: 160 * 1024,
      highDetail: true,
      originalMime,
    });

    const dataUrl = `data:${optimized.mime};base64,${optimized.buffer.toString('base64')}`;
    const item = await getMod09Service().addItemMedia(ctx, itemId, {
      dataUrl,
      caption: caption || undefined,
      setAsPrimary,
    });

    return NextResponse.json(
      {
        item,
        stats: {
          originalBytes: optimized.originalBytes,
          finalBytes: optimized.finalBytes,
          savedPercent: optimized.savedPercent,
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { itemId: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const itemId = Number(params.itemId);
    const mediaId = req.nextUrl.searchParams.get('mediaId')?.trim() ?? '';
    if (!Number.isInteger(itemId) || itemId <= 0 || !mediaId) {
      throw new Mod09ApiError(400, 'INV_MEDIA_PARAMS_REQUIRED', 'Faltan itemId o mediaId.');
    }
    const item = await getMod09Service().removeItemMedia(ctx, itemId, mediaId);
    return NextResponse.json({ item }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
