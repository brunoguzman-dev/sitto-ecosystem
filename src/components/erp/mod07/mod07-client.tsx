'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  GitCompare,
  Handshake,
  LayoutDashboard,
  Tag,
  Users,
} from 'lucide-react';

export const MOD07_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD07_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD07_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export async function mod07FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function fmtMod07Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', {
    maximumFractionDigits: dec,
    minimumFractionDigits: 0,
  });
}

export function Mod07Notice({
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

const MOD07_TABS: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { href: '/erp/business-partners', label: 'Centro de Socios', icon: LayoutDashboard },
  { href: '/erp/business-partners/master', label: 'Datos Maestros SN', icon: Users },
  { href: '/erp/business-partners/catalog-numbers', label: 'Catálogo por SN', icon: Tag },
  { href: '/erp/business-partners/blanket-agreements', label: 'Acuerdos Globales', icon: Handshake },
  { href: '/erp/business-partners/reconciliations', label: 'Reconciliaciones', icon: GitCompare },
  { href: '/erp/business-partners/dunning', label: 'Reclamaciones', icon: FileSpreadsheet },
  { href: '/erp/business-partners/reports', label: 'Antigüedad e Informes', icon: BarChart3 },
];

export function Mod07SubNav({ pathname }: { pathname: string }) {
  const clean = pathname.replace(/\/+$/, '');
  return (
    <nav
      aria-label="Submódulos de Socios de Negocios"
      className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--studio-border)]"
    >
      {MOD07_TABS.map((t) => {
        const Icon = t.icon;
        const active = clean === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12px] font-semibold whitespace-nowrap transition-colors border ${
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
