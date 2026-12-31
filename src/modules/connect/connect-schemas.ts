import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isValidConnectReportReason } from '@/modules/connect/connect-domain';
import { ConnectPgError } from '@/modules/connect/connect-pg';

export function isSafeExternalImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    const cleanPath = u.pathname.toLowerCase();
    if (cleanPath.endsWith('.svg') || cleanPath.endsWith('.html') || cleanPath.endsWith('.htm')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function parseConnectValidatedBody<TSchema extends z.ZodTypeAny>(
  req: NextRequest,
  schema: TSchema
): Promise<z.infer<TSchema>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ConnectPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ConnectPgError(
      422,
      'VALIDATION_ERROR',
      issue?.message || 'Los datos enviados no cumplen el esquema requerido.'
    );
  }
  return parsed.data;
}

export function connectValidationErrorResponse(message: string): NextResponse {
  return NextResponse.json(
    { ok: false, code: 'VALIDATION_ERROR', error: message },
    { status: 422, headers: { 'Cache-Control': 'no-store' } }
  );
}

export const connectContactBodySchema = z
  .object({
    channel: z.enum(['WHATSAPP', 'EMAIL']),
  })
  .strict();

export const connectReportBodySchema = z
  .object({
    reasonCode: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => isValidConnectReportReason(v), {
        message: 'Elegí un motivo válido para el reporte.',
      }),
    details: z.string().trim().max(600).optional().default(''),
  })
  .strict();

export const connectConfirmClientBodySchema = z
  .object({
    contactEventId: z.string().trim().uuid('Identificador de contacto inválido.'),
  })
  .strict();

export const connectConfirmAllyBodySchema = z
  .object({
    confirmationId: z.string().trim().uuid('ID de confirmación inválido.'),
  })
  .strict();

export const connectReviewBodySchema = z
  .object({
    confirmationId: z.string().trim().uuid('ID de confirmación inválido.'),
    rating: z.coerce.number().int().min(1).max(5),
    comment: z.string().trim().max(600).optional().default(''),
  })
  .strict();

export const connectMediaExternalBodySchema = z
  .object({
    externalUrl: z
      .string()
      .trim()
      .max(1024)
      .refine((v) => isSafeExternalImageUrl(v), {
        message: 'La URL externa debe ser https:// pública válida (no SVG/HTML ni red interna).',
      }),
    altText: z.string().trim().max(180).optional(),
    isCover: z.boolean().optional(),
  })
  .strict();

export const connectAdminReportPatchSchema = z
  .object({
    status: z.enum(['OPEN', 'RESOLVED', 'DISMISSED']),
    resolutionNotes: z.string().trim().max(500).optional(),
  })
  .strict();
