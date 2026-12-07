'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  FileCheck2,
  Layers,
  PackageCheck,
  PackageMinus,
  PackagePlus,
  Scale,
  SendToBack,
  Tags,
  Warehouse,
} from 'lucide-react';

export const MOD09_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD09_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD09_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export async function mod09FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const companyIdRaw =
    typeof window !== 'undefined'
      ? window.sessionStorage.getItem('sitto_mod01_active_company_id')
      : null;
  const companyId = companyIdRaw && /^[1-9]\d*$/.test(companyIdRaw) ? companyIdRaw : null;
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(companyId ? { 'X-Company-Id': companyId } : {}),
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

export function fmtMod09Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', {
    maximumFractionDigits: dec,
    minimumFractionDigits: 0,
  });
}

export function Mod09Notice({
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
      {error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
      <span>{error ?? ok}</span>
    </div>
  );
}

const MOD09_TABS: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { href: '/erp/inventory', label: 'Inventario', icon: Boxes },
  { href: '/erp/inventory/items', label: 'Maestro Artículos (4)', icon: Tags },
  { href: '/erp/inventory/warehouses-bins', label: 'Almacenes y Bins (64)', icon: Warehouse },
  { href: '/erp/inventory/batches-serials', label: 'Lotes y Series', icon: Layers },
  { href: '/erp/inventory/goods-receipts', label: 'Entradas (59)', icon: PackagePlus },
  { href: '/erp/inventory/goods-issues', label: 'Salidas (60)', icon: PackageMinus },
  { href: '/erp/inventory/transfer-requests', label: 'Solic. Traslado', icon: SendToBack },
  { href: '/erp/inventory/stock-transfers', label: 'Transferencias (67)', icon: ArrowLeftRight },
  { href: '/erp/inventory/countings', label: 'Conteo Inventario', icon: ClipboardList },
  { href: '/erp/inventory/stock-postings', label: 'Contabilización Stock', icon: ClipboardCheck },
  { href: '/erp/inventory/revaluations', label: 'Revaluación (162)', icon: Scale },
  { href: '/erp/inventory/remisiones', label: 'Notas de Remisión', icon: FileCheck2 },
  { href: '/erp/inventory/pricing', label: 'Precios 6 Niveles', icon: Tags },
  { href: '/erp/inventory/pick-pack', label: 'Pick & Pack (156)', icon: PackageCheck },
  { href: '/erp/inventory/reports', label: 'Auditoría Histórica / GL', icon: BarChart3 },
];

export function Mod09SubNav({ pathname }: { pathname: string }) {
  const clean = pathname.replace(/\/+$/, '');
  return (
    <nav
      aria-label="Subnavegación de Inventario"
      className="flex flex-wrap gap-1.5 pb-3 border-b border-[var(--studio-border)]"
    >
      {MOD09_TABS.map((t) => {
        const active = clean === t.href;
        const Icon = t.icon;
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors border ${
              active
                ? 'studio-pill-active border font-bold'
                : 'bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] border-[var(--studio-border)] hover:border-[#6E8B14]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
