'use client';

export const SITTO_ERP_ACTIVE_COMPANY_KEY = 'sitto_mod01_active_company_id';
export const SITTO_ERP_ACCESS_TOKEN_KEY = 'sitto_erp_access_token';

export interface SittoProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  code?: string;
  detail?: string;
  message?: string;
  instance?: string;
  details?: unknown;
}

export class SittoHttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly detail?: string;
  readonly title?: string;
  readonly instance?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, problem?: SittoProblemDetails) {
    super(message);
    this.name = 'SittoHttpError';
    this.status = status;
    this.code = problem?.code;
    this.detail = problem?.detail;
    this.title = problem?.title;
    this.instance = problem?.instance;
    this.details = problem?.details;
  }
}

export interface SittoErpFetchInit extends RequestInit {
  skipIdempotencyKey?: boolean;
}

function parsePositiveCompanyId(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw.trim())) return null;
  const parsed = Number(raw.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function getActiveErpCompanyId(): number | null {
  if (typeof window === 'undefined') return null;
  const fromSession = parsePositiveCompanyId(
    window.sessionStorage.getItem(SITTO_ERP_ACTIVE_COMPANY_KEY)
  );
  if (fromSession !== null) return fromSession;
  return parsePositiveCompanyId(window.localStorage.getItem(SITTO_ERP_ACTIVE_COMPANY_KEY));
}

export function setActiveErpCompanyId(companyId: number): void {
  if (typeof window === 'undefined') return;
  if (!Number.isInteger(companyId) || companyId <= 0) return;
  window.sessionStorage.setItem(SITTO_ERP_ACTIVE_COMPANY_KEY, String(companyId));
  window.localStorage.removeItem(SITTO_ERP_ACTIVE_COMPANY_KEY);
}

export function clearActiveErpCompanyId(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(SITTO_ERP_ACTIVE_COMPANY_KEY);
  window.localStorage.removeItem(SITTO_ERP_ACTIVE_COMPANY_KEY);
}

export function getErpAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = window.sessionStorage.getItem(SITTO_ERP_ACCESS_TOKEN_KEY);
  return token && token.trim().length > 0 ? token.trim() : null;
}

export function setErpAccessToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token && token.trim().length > 0) {
    window.sessionStorage.setItem(SITTO_ERP_ACCESS_TOKEN_KEY, token.trim());
  } else {
    window.sessionStorage.removeItem(SITTO_ERP_ACCESS_TOKEN_KEY);
  }
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sitto-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function sittoErpFetch<T>(
  url: string,
  init?: SittoErpFetchInit
): Promise<T> {
  const { skipIdempotencyKey = false, ...fetchInit } = init ?? {};
  const headers = new Headers(fetchInit.headers);
  const method = (fetchInit.method ?? 'GET').toUpperCase();

  const isFormData =
    typeof FormData !== 'undefined' && fetchInit.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!headers.has('Authorization')) {
    const token = getErpAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  if (!headers.has('X-Company-Id')) {
    const companyId = getActiveErpCompanyId();
    if (companyId !== null) {
      headers.set('X-Company-Id', String(companyId));
    }
  }

  if (
    !skipIdempotencyKey &&
    MUTATION_METHODS.has(method) &&
    !headers.has('Idempotency-Key')
  ) {
    headers.set('Idempotency-Key', generateIdempotencyKey());
  }

  const res = await fetch(url, {
    ...fetchInit,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  if (res.status === 204) {
    return {} as T;
  }

  const data = (await res.json().catch(() => ({}))) as T & SittoProblemDetails;
  if (!res.ok) {
    const msg =
      data.detail || data.title || data.message || data.code || `Error HTTP ${res.status}`;
    throw new SittoHttpError(msg, res.status, data);
  }
  return data;
}
