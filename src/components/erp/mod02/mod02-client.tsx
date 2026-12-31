'use client';

import React, { type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  ERP_BTN_PRIMARY,
  ERP_BTN_SECONDARY,
  ERP_INPUT,
} from '@/components/erp/ErpUiPrimitives';

export const MOD02_BTN_PRIMARY = ERP_BTN_PRIMARY;
export const MOD02_BTN_SECONDARY = ERP_BTN_SECONDARY;
export const MOD02_INPUT = ERP_INPUT;

export async function mod02FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
}

export function stopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod02Notice({
  error,
  ok,
}: {
  error: string | null;
  ok: string | null;
}) {
  if (!error && !ok) return null;
  return (
    <div
      role="status"
      className={`rounded-[12px] px-4 py-2.5 text-[13px] font-medium flex items-center gap-2 border ${
        error
          ? 'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200'
          : 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]'
      }`}
    >
      {error ? (
        <AlertTriangle className="w-4 h-4 shrink-0" />
      ) : (
        <CheckCircle2 className="w-4 h-4 shrink-0" />
      )}
      <span>{error ?? ok}</span>
    </div>
  );
}
