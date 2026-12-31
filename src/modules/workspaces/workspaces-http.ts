// ============================================================================
// SITTO WORKSPACES — CAPA 2: ADAPTADOR HTTP, AUTH VERIFICADA Y TELEMETRÍA
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import type { z } from 'zod';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  recordRouteCompletion,
  runInRequestTelemetryContext,
} from '@/modules/workspaces/workspaces-telemetry';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VerifiedWorkspaceActor {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  activeOrgIds: string[];
  companies: Array<{ orgId: string; legalName: string }>;
}

export async function resolveVerifiedWorkspaceActor(
  req: NextRequest
): Promise<VerifiedWorkspaceActor> {
  const session = await resolveDbSessionFromRequest(req);
  const companies = session.companies.map((c) => ({
    orgId: c.orgId,
    legalName: c.legalName,
  }));
  return {
    sittoAccountId: session.account.sittoAccountId,
    handle: session.account.handle,
    fullName: session.account.fullName,
    activeOrgIds: companies.map((c) => c.orgId),
    companies,
  };
}

export function assertVerifiedOrgScope(
  actor: VerifiedWorkspaceActor,
  rawOrgId: string | null | undefined
): string | null {
  const clean = String(rawOrgId ?? '').trim();
  if (!clean) return null;
  if (!UUID_REGEX.test(clean)) {
    throw new WorkspacesPgError(
      400,
      'INVALID_UUID',
      'orgId con formato UUID inválido.'
    );
  }
  if (!actor.activeOrgIds.includes(clean)) {
    throw new WorkspacesPgError(
      403,
      'ORG_MEMBERSHIP_REQUIRED',
      'No tienes membresía activa en la organización solicitada.'
    );
  }
  return clean;
}

export type ResolvedWorkspaceScope =
  | { mode: 'ALL'; orgId: null }
  | { mode: 'PERSONAL'; orgId: null }
  | { mode: 'ORG'; orgId: string };

export function resolveWorkspaceScope(
  req: NextRequest,
  actor: VerifiedWorkspaceActor
): ResolvedWorkspaceScope {
  const sp = req.nextUrl.searchParams;
  const queryOrgId = sp.get('orgId')?.trim();
  if (queryOrgId) {
    const validOrgId = assertVerifiedOrgScope(actor, queryOrgId);
    if (validOrgId) {
      return { mode: 'ORG', orgId: validOrgId };
    }
  }

  const rawScope =
    sp.get('scope')?.trim() ||
    req.headers.get('x-sitto-workspace-scope')?.trim() ||
    '';

  if (!rawScope || rawScope.toUpperCase() === 'ALL') {
    return { mode: 'ALL', orgId: null };
  }
  if (rawScope.toUpperCase() === 'PERSONAL') {
    return { mode: 'PERSONAL', orgId: null };
  }

  const verifiedOrg = assertVerifiedOrgScope(actor, rawScope);
  if (verifiedOrg) {
    return { mode: 'ORG', orgId: verifiedOrg };
  }
  return { mode: 'ALL', orgId: null };
}

export function parsePaginationParams(
  req: NextRequest,
  defaultLimit = 50,
  maxLimit = 100
): { limit: number; offset: number } {
  const sp = req.nextUrl.searchParams;
  const rawLimit = sp.get('limit');
  const rawOffset = sp.get('offset');

  const parsedLimit =
    rawLimit !== null && rawLimit !== '' ? Number(rawLimit) : defaultLimit;
  const parsedOffset =
    rawOffset !== null && rawOffset !== '' ? Number(rawOffset) : 0;

  const limit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(1, Math.trunc(parsedLimit)), maxLimit)
    : defaultLimit;
  const offset = Number.isFinite(parsedOffset)
    ? Math.max(0, Math.trunc(parsedOffset))
    : 0;

  return { limit, offset };
}

export interface TaskCursorPayload {
  sortOrder: number;
  createdAt: string;
  taskId: string;
}

export function encodeTaskCursor(payload: TaskCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeTaskCursor(
  raw: string | null | undefined
): TaskCursorPayload | null {
  const clean = String(raw ?? '').trim();
  if (!clean) return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(clean, 'base64url').toString('utf8')
    ) as Partial<TaskCursorPayload>;
    if (
      typeof decoded.sortOrder !== 'number' ||
      !Number.isFinite(decoded.sortOrder) ||
      typeof decoded.createdAt !== 'string' ||
      Number.isNaN(new Date(decoded.createdAt).getTime()) ||
      typeof decoded.taskId !== 'string' ||
      !UUID_REGEX.test(decoded.taskId)
    ) {
      throw new Error('Malformed');
    }
    return {
      sortOrder: decoded.sortOrder,
      createdAt: decoded.createdAt,
      taskId: decoded.taskId,
    };
  } catch {
    throw new WorkspacesPgError(
      400,
      'INVALID_CURSOR',
      'El cursor de paginación es inválido.'
    );
  }
}

export function parseCursorParams(
  req: NextRequest,
  defaultLimit = 50,
  maxLimit = 100
): { limit: number; cursor: TaskCursorPayload | null } {
  const { limit } = parsePaginationParams(req, defaultLimit, maxLimit);
  const cursor = decodeTaskCursor(req.nextUrl.searchParams.get('cursor'));
  return { limit, cursor };
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: NextRequest
): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
  }
}

export async function parseValidatedBody<TSchema extends z.ZodTypeAny>(
  req: NextRequest,
  schema: TSchema
): Promise<z.infer<TSchema>> {
  const raw = await parseJsonBody<unknown>(req);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const pathLabel = firstIssue?.path?.length ? `${firstIssue.path.join('.')}: ` : '';
    throw new WorkspacesPgError(
      422,
      'VALIDATION_ERROR',
      `${pathLabel}${firstIssue?.message || 'Datos inválidos en la solicitud.'}`
    );
  }
  return parsed.data;
}

function resolveRequestId(req: NextRequest): string {
  const incoming = req.headers.get('x-request-id')?.trim();
  if (incoming && UUID_REGEX.test(incoming)) return incoming;
  return crypto.randomUUID();
}

export async function withWorkspacesRoute(
  req: NextRequest,
  options: {
    routeName: string;
    cacheControl?: string;
  },
  handler: (ctx: { requestId: string }) => Promise<Response>
): Promise<Response> {
  const requestId = resolveRequestId(req);
  const cacheControl =
    options.cacheControl ?? 'private, no-store, no-cache, must-revalidate';

  return runInRequestTelemetryContext(
    {
      requestId,
      route: options.routeName,
      method: req.method,
    },
    async () => {
      let response: Response;
      let errorCode: string | undefined;
      let errorMessage: string | undefined;

      try {
        response = await handler({ requestId });
      } catch (err) {
        response = workspacesPgErrorResponse(err);
        if (err instanceof WorkspacesPgError) {
          errorCode = err.code;
          errorMessage = err.message;
        } else if (err instanceof Error) {
          errorCode = 'IAM_OR_INTERNAL_ERROR';
          errorMessage = err.message;
        }
      }

      if (response.status >= 400 && !errorCode) {
        errorCode = `HTTP_${response.status}`;
      }

      const metrics = recordRouteCompletion({
        statusCode: response.status,
        errorCode,
        errorMessage,
      });

      const headers = new Headers(response.headers);
      headers.set('x-request-id', requestId);
      headers.set('Server-Timing', metrics.serverTiming);
      headers.set('X-Response-Time-Ms', String(metrics.totalMs));
      if (!headers.has('Cache-Control')) {
        headers.set('Cache-Control', cacheControl);
      }
      if (!headers.has('Pragma')) {
        headers.set('Pragma', 'no-cache');
      }
      if (!headers.has('Vary')) {
        headers.set('Vary', 'Cookie, Authorization, x-sitto-workspace-scope');
      }

      return new NextResponse(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
  );
}
