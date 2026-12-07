'use client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cpu,
  ListTodo,
  TrendingUp,
  Wand2,
} from 'lucide-react';

export const MOD12_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD12_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD12_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod12OverviewData {
  kpis: {
    forecastsCount: number;
    scenariosCount: number;
    intervalsCount: number;
    openRecommendationsCount: number;
    projectedSpendLc: string;
    lastRunId: number | null;
    pastDueWarningsCount: number;
  };
  intervals: Array<Record<string, unknown>>;
  warehouses: Array<Record<string, unknown>>;
  forecasts: Array<Record<string, unknown>>;
  scenarios: Array<Record<string, unknown>>;
  latestRun: Record<string, unknown> | null;
  items: Array<{
    item_id: number;
    item_code: string;
    name: string;
    procurement_method: string;
    lead_time_days: number;
    min_stock_qty: string;
    max_stock_qty: string;
    is_phantom_item: boolean;
  }>;
}

export function fmtMod12Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function fmtMod12Pyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export async function mod12FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    code?: string;
    detail?: string;
  };
  if (!res.ok) {
    throw new Error(data.detail || data.code || `Error HTTP ${res.status}`);
  }
  return data;
}

export function mod12StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod12Notice({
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

const MOD12_NAV_ITEMS = [
  { href: '/erp/mrp', label: 'Centro MRP e Intervalos', icon: Cpu },
  { href: '/erp/mrp/forecasts', label: 'Previsiones (Básica e Inteligente)', icon: TrendingUp },
  { href: '/erp/mrp/wizard', label: 'Asistente MRP y Matriz', icon: Wand2 },
  { href: '/erp/mrp/recommendations', label: 'Recomendaciones y Conversión', icon: ListTodo },
  { href: '/erp/mrp/reports', label: 'Informes MRP', icon: BarChart3 },
] as const;

export function Mod12SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Submódulos de MRP"
      className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-3"
    >
      {MOD12_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors border ${
              active
                ? 'studio-pill-active border font-bold'
                : 'bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] border-[var(--studio-border)] hover:border-[#6E8B14]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
