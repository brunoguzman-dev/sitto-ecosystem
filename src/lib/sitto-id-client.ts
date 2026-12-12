// ============================================================================
// SITTO ID — CLIENTE UNIFICADO PARA /id Y /acceso
// ============================================================================

export class SittoIdClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SittoIdClientError';
    this.status = status;
    this.code = code;
  }
}

export async function sittoIdFetch<T = Record<string, unknown>>(
  url: string,
  init: RequestInit = {}
): Promise<{ status: number; data: T }> {
  const headers = new Headers(init.headers ?? {});
  const isFormData =
    typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type') && init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
  });

  const payload = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    throw new SittoIdClientError(
      res.status,
      typeof payload.code === 'string' ? payload.code : 'SITTO_ID_HTTP_ERROR',
      typeof payload.error === 'string' && payload.error.trim().length > 0
        ? payload.error
        : `Error de identidad Sitto ID (${res.status}).`
    );
  }

  return { status: res.status, data: payload };
}
