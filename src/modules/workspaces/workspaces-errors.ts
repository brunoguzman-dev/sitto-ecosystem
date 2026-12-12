// ============================================================================
// SITTO WORKSPACES — UTILIDADES COMPARTIDAS DE ERRORES, UUID Y FECHAS
// Evita ciclos entre servicios PG manteniendo 100% compatibilidad de tipos.
// ============================================================================

import { NextResponse } from 'next/server';
import { iamPgErrorResponse } from '@/iam/iam-postgres.service';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class WorkspacesPgError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'WorkspacesPgError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function workspacesPgErrorResponse(err: unknown): Response {
  if (err instanceof WorkspacesPgError) {
    return NextResponse.json(
      { ok: false, error: err.message, code: err.code },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return iamPgErrorResponse(err);
}

export function assertUuid(val: string, fieldLabel = 'ID'): string {
  const trimmed = String(val ?? '').trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new WorkspacesPgError(
      400,
      'INVALID_UUID',
      `${fieldLabel} con formato UUID inválido.`
    );
  }
  return trimmed;
}

export function sanitizeProjectColor(raw: unknown): string {
  const val = String(raw ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(val)) return val.toUpperCase();
  return '#6E8B14';
}

export function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return String(val ?? new Date().toISOString());
}

export function toDateStr(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val).trim();
  return s ? s.slice(0, 10) : null;
}
