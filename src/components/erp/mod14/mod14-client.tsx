'use client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Banknote,
  CalendarOff,
  CheckCircle2,
  Clock3,
  Network,
  Users,
  UserCog,
} from 'lucide-react';

export const MOD14_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD14_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD14_BTN_DANGER =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#B42318]/12 border border-[#B42318]/40 text-[#B42318] dark:text-[#FCA5A5] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD14_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod14OverviewData {
  kpis: {
    activeEmployees: number;
    totalEmployees: number;
    anonymizedEmployees: number;
    pendingAbsences: number;
    approvedAbsences: number;
    submittedTimesheets: number;
    approvedWorkHours: string;
    approvedBillableHours: string;
    approvedLaborCostLc: string;
    totalPayrollBatches: number;
    postedPayrollBatches: number;
    totalPostedNetLc: string;
  };
  departments: Array<{ department_id: number; code: string; name: string; description: string | null }>;
  holidays: Array<{
    holiday_id: number;
    warehouse_code: string;
    holiday_date: string;
    description: string;
    capacity_multiplier: string;
  }>;
  positions: Array<{ position_id: number; code: string; name: string; description: string | null }>;
  statuses: Array<{ status_id: number; code: string; name: string; is_active_employment: boolean }>;
  terminationReasons: Array<{ reason_id: number; code: string; name: string; is_voluntary: boolean }>;
  educationTypes: Array<{ edu_type_id: number; code: string; name: string }>;
  roles: Array<{ role_id: number; role_code: string; role_name: string }>;
  teams: Array<{ team_id: number; team_code: string; team_name: string; description: string | null }>;
  absenceTypes: Array<{
    absence_type_id: number;
    code: string;
    name: string;
    is_paid: boolean;
    deducts_annual_quota: boolean;
    requires_approval: boolean;
  }>;
  timesheetActivities: Array<{
    ts_act_type_id: number;
    code: string;
    name: string;
    is_billable_default: boolean;
    default_labor_item_code: string | null;
    cost_multiplier: string;
  }>;
  businessPartners: Array<{ bp_id: number; bp_code: string; bp_name: string; bp_type: string }>;
  items: Array<{ item_id: number; item_code: string; name: string; unit_price_pyg: string }>;
}

export function fmtMod14Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function fmtMod14Pyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export async function mod14FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function mod14StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod14Notice({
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

const MOD14_NAV_ITEMS = [
  { href: '/erp/hr', label: 'Centro RRHH y Definiciones', icon: UserCog },
  { href: '/erp/hr/employees', label: 'Empleados', icon: Users },
  { href: '/erp/hr/org-chart', label: 'Organigrama y Equipos', icon: Network },
  { href: '/erp/hr/absences', label: 'Ausencias y Vacaciones', icon: CalendarOff },
  { href: '/erp/hr/timesheets', label: 'Hoja de Horas', icon: Clock3 },
  { href: '/erp/hr/payroll-bridge', label: 'Puente de Nómina', icon: Banknote },
  { href: '/erp/hr/reports', label: 'Informes de RRHH', icon: BarChart3 },
] as const;

export function Mod14SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Navegación Módulo Recursos Humanos"
      className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--studio-border)]"
    >
      {MOD14_NAV_ITEMS.map((item) => {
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
