'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  GanttChartSquare,
  Layers,
  Receipt,
  Scale,
} from 'lucide-react';

export const MOD15_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD15_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD15_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod15OverviewData {
  kpis: {
    rootProjects: number;
    activeProjects: number;
    subprojectsCount: number;
    openIssues: number;
    closedIssues: number;
    portfolioRevenueLc: string;
    portfolioPlannedCostLc: string;
    portfolioActualCostLc: string;
    portfolioInvoicedLc: string;
  };
  financialProjects: Array<{
    project_code: string;
    name: string;
    valid_from: string | null;
    valid_to: string | null;
    is_active: boolean;
  }>;
  stageCatalog: Array<{ stage_cat_id: number; code: string; name: string; default_chargeable: boolean }>;
  taskCatalog: Array<{ task_cat_id: number; code: string; name: string; default_labor_item_code: string | null }>;
  issueAreas: Array<{ area_id: number; code: string; name: string }>;
  businessPartners: Array<{ bp_id: number; bp_code: string; bp_name: string; bp_type: string }>;
}

export function fmtMod15Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function fmtMod15Pyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export async function mod15FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function Mod15Notice({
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

const MOD15_NAV_ITEMS = [
  { href: '/erp/projects', label: 'Centro y Catálogos', icon: Layers },
  { href: '/erp/projects/financial-projects', label: 'Proyectos Financieros', icon: Scale },
  { href: '/erp/projects/manage', label: 'Gestión WBS y Etapas', icon: FolderKanban },
  { href: '/erp/projects/gantt', label: 'Gantt y Ruta Crítica', icon: GanttChartSquare },
  { href: '/erp/projects/billing-wizard', label: 'Facturación T&M / Hitos', icon: Receipt },
  { href: '/erp/projects/revenue-recognition', label: 'Ingresos NIIF 15', icon: Scale },
  { href: '/erp/projects/reports', label: 'Informes y EVM', icon: BarChart3 },
] as const;

export function Mod15SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Navegación Módulo Proyectos"
      className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--studio-border)]"
    >
      {MOD15_NAV_ITEMS.map((item) => {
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
