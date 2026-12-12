// ============================================================================
// SITTO WORKSPACES — CLIENTE HTTP UNIFICADO (ABORT, TELEMETRÍA Y ERRORES)
// ============================================================================

export class WorkspacesClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId: string | null;
  }) {
    super(params.message);
    this.name = 'WorkspacesClientError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
  }
}

export interface WorkspacesFetchResult<T> {
  data: T;
  requestId: string | null;
  responseTimeMs: number | null;
}

export type WorkspaceScopeHeader = 'ALL' | 'PERSONAL' | string;

let activeWorkspaceScope: string | null = null;

export function setActiveWorkspaceScope(scope: string | null): void {
  const clean = typeof scope === 'string' ? scope.trim() : '';
  activeWorkspaceScope = clean ? clean : null;
}

export function getActiveWorkspaceScope(): string | null {
  return activeWorkspaceScope;
}

export async function workspacesFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {}
): Promise<WorkspacesFetchResult<T>> {
  const headers = new Headers(options.headers);
  if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
    headers.delete('Content-Type');
  } else if (
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  if (activeWorkspaceScope && !headers.has('x-sitto-workspace-scope')) {
    headers.set('x-sitto-workspace-scope', activeWorkspaceScope);
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  const requestId = res.headers.get('x-request-id');
  const rawTime = res.headers.get('X-Response-Time-Ms');
  const parsedTime = rawTime !== null ? Number(rawTime) : NaN;
  const responseTimeMs = Number.isFinite(parsedTime) ? parsedTime : null;

  const text = await res.text();
  let parsed: unknown = {};
  if (text.trim() !== '') {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === 'object'
        ? (parsed as { error?: string; code?: string })
        : {};
    throw new WorkspacesClientError({
      status: res.status,
      code:
        typeof errObj.code === 'string' && errObj.code
          ? errObj.code
          : `HTTP_${res.status}`,
      message:
        typeof errObj.error === 'string' && errObj.error
          ? errObj.error
          : `Error HTTP ${res.status} al consultar Workspaces.`,
      requestId,
    });
  }

  return {
    data: parsed as T,
    requestId,
    responseTimeMs,
  };
}
