'use client';

import type { FormEvent } from 'react';
import {
  getActiveErpCompanyId,
  setActiveErpCompanyId,
  sittoErpFetch,
} from '@/lib/sitto-http-client';

export interface Mod01ClientResponseError {
  code?: string;
  detail?: string;
}

export function getActiveMod01CompanyId(): number | null {
  return getActiveErpCompanyId();
}

export function setActiveMod01CompanyId(companyId: number): void {
  setActiveErpCompanyId(companyId);
}

export async function mod01FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
}

export function preventSubmitDefault(ev: FormEvent): void {
  ev.preventDefault();
}
