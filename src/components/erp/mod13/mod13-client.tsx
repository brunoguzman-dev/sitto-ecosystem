'use client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Cpu,
  FileCheck2,
  Headphones,
  LifeBuoy,
} from 'lucide-react';

export const MOD13_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD13_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD13_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod13OverviewData {
  kpis: {
    totalCalls: number;
    openCalls: number;
    pausedCalls: number;
    breachedCalls: number;
    activeEquipmentCount: number;
    approvedContractsCount: number;
    solutionsCount: number;
    queuesCount: number;
  };
  queues: Array<Record<string, unknown>>;
  origins: Array<Record<string, unknown>>;
  problemTypes: Array<Record<string, unknown>>;
  problemSubtypes: Array<Record<string, unknown>>;
  callTypes: Array<Record<string, unknown>>;
  statuses: Array<Record<string, unknown>>;
  contractTemplates: Array<Record<string, unknown>>;
  businessPartners: Array<{ bp_id: number; bp_code: string; bp_name: string; bp_type: string }>;
  items: Array<{
    item_id: number;
    item_code: string;
    name: string;
    tracking_method: string;
    item_group_id: number;
    item_group_code: string;
    unit_price_pyg: string;
  }>;
  warehouses: Array<{ warehouse_id: number; warehouse_code: string; name: string; is_nettable: boolean }>;
  recentAlerts: Array<Record<string, unknown>>;
}

export function fmtMod13Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function fmtMod13Pyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export function fmtMod13DateTime(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 16);
  return d.toLocaleString('es-PY', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function mod13FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const activeCompanyId =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('sitto_mod01_active_company_id')
      : null;
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(activeCompanyId ? { 'X-Company-Id': activeCompanyId } : {}),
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

export function mod13StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod13Notice({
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

const MOD13_NAV_ITEMS = [
  { href: '/erp/service', label: 'Centro y Configuración', icon: LifeBuoy },
  { href: '/erp/service/calls', label: 'Llamadas de Servicio', icon: Headphones },
  { href: '/erp/service/equipment-cards', label: 'Tarjetas de Equipo', icon: Cpu },
  { href: '/erp/service/contracts', label: 'Contratos SLA', icon: FileCheck2 },
  { href: '/erp/service/solutions', label: 'Base de Soluciones', icon: BookOpen },
  { href: '/erp/service/monitor', label: 'Monitor SLA', icon: Activity },
  { href: '/erp/service/reports', label: 'Informes de Servicio', icon: BarChart3 },
] as const;

export function Mod13SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Navegación Módulo Servicio"
      className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--studio-border)]"
    >
      {MOD13_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors ${
              active
                ? 'studio-pill-active border font-bold'
                : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
