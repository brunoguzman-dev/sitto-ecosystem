'use client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Compass,
  Wrench,
} from 'lucide-react';

export const MOD10_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD10_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD10_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod10OverviewData {
  companyId: number;
  kpis: {
    activeResourcesCount: number;
    totalInternalCap: string;
    totalCommittedCap: string;
    totalConsumedCap: string;
    totalAvailableCap: string;
    overloadDaysCount: number;
    totalWipAbsorbedLc: string;
  };
  costComponents: Array<{
    component_num: number;
    name: string;
    default_gl_account_code: string | null;
    is_active: boolean;
  }>;
  groups: Array<{
    res_group_id: number;
    code: string;
    name: string;
    resource_type: string;
    default_uom_text: string;
    default_issue_method: string;
  }>;
  holidays: Array<{
    holiday_id: number;
    warehouse_code: string;
    holiday_date: string;
    description: string;
    capacity_multiplier: string;
  }>;
  resources: Array<Record<string, unknown>>;
  alerts: Array<Record<string, unknown>>;
}

export function fmtMod10Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function fmtMod10Pyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export async function mod10FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function mod10StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod10Notice({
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

const MOD10_NAV_ITEMS = [
  { href: '/erp/resources', label: 'Centro de Recursos y Configuración', icon: Compass },
  { href: '/erp/resources/master', label: 'Datos Maestros (ObjType 290)', icon: Wrench },
  { href: '/erp/resources/capacities', label: 'Capacidad, Reservas y WIP', icon: CalendarClock },
  { href: '/erp/resources/reports', label: 'Informes de Recursos', icon: BarChart3 },
] as const;

export function Mod10SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Submódulos de Recursos y Capacidades"
      className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-3"
    >
      {MOD10_NAV_ITEMS.map((item) => {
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
