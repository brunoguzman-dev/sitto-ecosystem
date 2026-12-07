'use client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  CheckCircle2,
  Factory,
  Layers,
  ListChecks,
  Wrench,
} from 'lucide-react';

export const MOD11_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD11_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD11_BTN_DANGER =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#B42318]/40 bg-[#B42318]/10 text-[#B42318] dark:text-[#FCA5A5] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD11_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod11OverviewData {
  kpis: {
    bomsCount: number;
    routeStagesCount: number;
    plannedOrders: number;
    releasedOrders: number;
    closedOrders: number;
    totalWipBalanceLc: string;
    totalVarianceLc: string;
  };
  routeStages: Array<{
    route_stage_id: number;
    code: string;
    description: string;
    default_waiting_days: number;
    is_active: boolean;
  }>;
  boms: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  items: Array<{
    item_id: number;
    item_code: string;
    name: string;
    unit_measure: string;
    qty_on_hand: string;
    qty_committed: string;
    qty_ordered: string;
    avg_cost_pyg: string;
    standard_cost_lc: string;
    unit_price_pyg: string;
    valuation_method: string;
    is_phantom_item: boolean;
  }>;
  resources: Array<{
    resource_id: number;
    resource_code: string;
    resource_name: string;
    resource_type: string;
    uom_text: string;
    total_std_cost_lc: string;
    issue_method: string;
  }>;
  recentTransactions: Array<Record<string, unknown>>;
}

export function fmtMod11Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function fmtMod11Pyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export async function mod11FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function mod11StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod11Notice({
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

const MOD11_NAV_ITEMS = [
  { href: '/erp/production', label: 'Centro de Producción y Rutas', icon: Factory },
  { href: '/erp/production/boms', label: 'Listas de Materiales (BOM)', icon: Layers },
  { href: '/erp/production/boms/management', label: 'Componentes y Roll-Up Precios', icon: Wrench },
  { href: '/erp/production/orders', label: 'Órdenes de Fabricación (202)', icon: ListChecks },
  { href: '/erp/production/issue', label: 'Emisión / Devolución (60)', icon: ArrowUpFromLine },
  { href: '/erp/production/receipt', label: 'Recibo y Backflush (59)', icon: ArrowDownToLine },
  { href: '/erp/production/reports', label: 'Informes y Genealogía', icon: BarChart3 },
] as const;

export function Mod11SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Submódulos de Producción"
      className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-3"
    >
      {MOD11_NAV_ITEMS.map((item) => {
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
