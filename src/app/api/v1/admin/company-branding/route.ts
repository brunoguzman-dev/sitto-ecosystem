import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';
import {
  optimizeRasterMediaBufferServer,
  SERVER_MEDIA_MAX_INPUT_BYTES,
} from '@/lib/server-media-optimizer';

export const dynamic = 'force-dynamic';

function assertCanManageBranding(ctx: {
  roleCode?: string;
  effectivePermissions?: string[];
}) {
  if (!ctx.roleCode) return;
  const allowed =
    ctx.roleCode === 'OWNER_ADMIN' ||
    ctx.roleCode === 'GENERAL_MANAGER' ||
    (ctx.effectivePermissions ?? []).includes('erp:settings:manage');
  if (!allowed) {
    throw new Mod01ApiError(
      403,
      'ADM_BRANDING_FORBIDDEN',
      'Solo Administración o Gerencia General puede actualizar la identidad visual de la empresa.'
    );
  }
}

function parseSlot(raw: unknown): 'logo' | 'header' {
  return String(raw ?? '').trim().toLowerCase() === 'header' ? 'header' : 'logo';
}

const DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|heic|heif|avif);base64,([A-Za-z0-9+/=\s]+)$/i;

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertCanManageBranding(ctx);

    const contentType = req.headers.get('content-type') ?? '';
    let slot: 'logo' | 'header' = 'logo';
    let rawBuffer: Buffer | null = null;
    let originalMime: 'image/webp' | 'image/jpeg' | 'image/png' | undefined;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      slot = parseSlot(form.get('slot'));
      const file = form.get('file');
      if (!(file instanceof File) || file.size === 0) {
        throw new Mod01ApiError(400, 'ADM_BRANDING_EMPTY', 'Seleccioná una imagen válida.');
      }
      if (file.size > SERVER_MEDIA_MAX_INPUT_BYTES) {
        throw new Mod01ApiError(
          413,
          'ADM_BRANDING_TOO_LARGE',
          'La imagen supera el máximo permitido de 12 MB.'
        );
      }
      const arr = await file.arrayBuffer();
      rawBuffer = Buffer.from(arr);
      if (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp') {
        originalMime = file.type;
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as {
        slot?: string;
        dataUrl?: string;
      };
      slot = parseSlot(body.slot);
      const dataUrl = String(body.dataUrl ?? '').trim();
      const match = DATA_URL_RE.exec(dataUrl);
      if (!match) {
        throw new Mod01ApiError(
          400,
          'ADM_BRANDING_INVALID_FORMAT',
          'Enviá una imagen PNG, JPG o WebP válida.'
        );
      }
      const ext = match[1].toLowerCase();
      if (ext === 'png') originalMime = 'image/png';
      else if (ext === 'webp') originalMime = 'image/webp';
      else if (ext === 'jpeg' || ext === 'jpg') originalMime = 'image/jpeg';
      rawBuffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    }

    const optimized = await optimizeRasterMediaBufferServer(rawBuffer, {
      maxDimension: slot === 'logo' ? 480 : 1200,
      quality: 86,
      maxOutputBytes: 140 * 1024,
      highDetail: true,
      originalMime,
    });

    const dataUrl = `data:${optimized.mime};base64,${optimized.buffer.toString('base64')}`;
    const company = await getMod01Service().updateCompanyBrandingImage(ctx, {
      slot,
      imageDataUrl: dataUrl,
    });

    return NextResponse.json(
      {
        company,
        stats: {
          originalBytes: optimized.originalBytes,
          finalBytes: optimized.finalBytes,
          savedPercent: optimized.savedPercent,
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertCanManageBranding(ctx);
    const slot = parseSlot(req.nextUrl.searchParams.get('slot'));
    const company = await getMod01Service().updateCompanyBrandingImage(ctx, {
      slot,
      imageDataUrl: null,
    });
    return NextResponse.json(
      { company },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
