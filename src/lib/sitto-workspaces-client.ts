// ============================================================================
// SITTO WORKSPACES — CLIENTE HTTP UNIFICADO (ABORT, TELEMETRÍA, REFRESH Y ERRORES)
// ============================================================================

import { isLocalScreenshotDemoClient } from '@/lib/local-demo-screenshots';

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

export type WorkspaceScopeHeader = 'PERSONAL' | string;

export const WORKSPACE_SCOPE_STORAGE_KEY = 'sitto_active_workspace_scope';

let activeWorkspaceScope: string | null = null;

export function setActiveWorkspaceScope(scope: string | null): void {
  const clean = typeof scope === 'string' ? scope.trim() : '';
  const normalized = clean && clean.toUpperCase() !== 'ALL' ? clean : null;
  activeWorkspaceScope = normalized;
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(WORKSPACE_SCOPE_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(WORKSPACE_SCOPE_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
}

export function getActiveWorkspaceScope(): string | null {
  if (!activeWorkspaceScope && typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(WORKSPACE_SCOPE_STORAGE_KEY)?.trim() ?? '';
      if (stored && stored.toUpperCase() !== 'ALL') {
        activeWorkspaceScope = stored;
      }
    } catch {
      // ignore storage errors
    }
  }
  return activeWorkspaceScope;
}

let refreshInFlight: Promise<boolean> | null = null;

async function trySilentSessionRefresh(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/v1/iam/db-refresh', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function workspacesFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {},
  internalRetry = false
): Promise<WorkspacesFetchResult<T>> {
  if (isLocalScreenshotDemoClient()) {
    const { handleLocalDemoWorkspacesFetch } = await import(
      '@/modules/workspaces/workspaces-local-demo'
    );
    const demoData = await handleLocalDemoWorkspacesFetch(url, options);
    if (demoData !== null) {
      return {
        data: demoData as T,
        requestId: 'demo-local',
        responseTimeMs: 4,
      };
    }
  }

  const headers = new Headers(options.headers);
  if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
    headers.delete('Content-Type');
  } else if (
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const scopeHeader = getActiveWorkspaceScope();
  if (scopeHeader && !headers.has('x-sitto-workspace-scope')) {
    headers.set('x-sitto-workspace-scope', scopeHeader);
  }

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  if (
    res.status === 401 &&
    !internalRetry &&
    typeof window !== 'undefined' &&
    !url.includes('/api/v1/iam/db-refresh') &&
    !url.includes('/api/v1/iam/session')
  ) {
    const refreshed = await trySilentSessionRefresh();
    if (refreshed) {
      return workspacesFetch<T>(url, options, true);
    }
    setActiveWorkspaceScope(null);
    const { useSittoOpsStore } = await import('@/store/useSittoOpsStore');
    useSittoOpsStore.getState().purgarDatosSensiblesSesion();
  }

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
