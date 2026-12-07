'use client';

import type { FormEvent } from 'react';

export interface Mod01ClientResponseError {
  code?: string;
  detail?: string;
}

const ACTIVE_COMPANY_KEY = 'sitto_mod01_active_company_id';

export function getActiveMod01CompanyId(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(ACTIVE_COMPANY_KEY);
  const parsed = raw ? Number(raw) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function setActiveMod01CompanyId(companyId: number): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(ACTIVE_COMPANY_KEY, String(companyId));
}

function buildHeaders(extra?: HeadersInit): HeadersInit {
  const companyId = getActiveMod01CompanyId();
  return {
    'Content-Type': 'application/json',
    ...(companyId ? { 'X-Company-Id': String(companyId) } : {}),
    ...extra,
  };
}

export async function mod01FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: buildHeaders(init?.headers),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as T & Mod01ClientResponseError;
  if (!res.ok) {
    throw new Error(data.detail || data.code || `Error HTTP ${res.status}`);
  }
  return data;
}

export function preventSubmitDefault(ev: FormEvent): void {
  ev.preventDefault();
}
