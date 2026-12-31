'use client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Compass,
  Megaphone,
  Sparkles,
  Users,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  ERP_BTN_PRIMARY,
  ERP_BTN_SECONDARY,
  ERP_INPUT,
} from '@/components/erp/ErpUiPrimitives';

export const MOD03_BTN_PRIMARY = ERP_BTN_PRIMARY;
export const MOD03_BTN_SECONDARY = ERP_BTN_SECONDARY;
export const MOD03_INPUT = ERP_INPUT;

export async function mod03FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
}

export function mod03StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod03Notice({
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

const MOD03_NAV_ITEMS = [
  { href: '/erp/crm', label: 'Resumen', icon: Compass },
  { href: '/erp/crm/campaigns/wizard', label: 'Crear campaña', icon: Sparkles },
  { href: '/erp/crm/campaigns', label: 'Campañas', icon: Megaphone },
  { href: '/erp/crm/target-groups', label: 'Grupos objetivo', icon: Users },
  { href: '/erp/crm/reports', label: 'Informes', icon: BarChart3 },
] as const;

export function Mod03SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Submódulos de CRM"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--studio-border)] pb-3"
    >
      <div className="flex flex-wrap gap-1.5">
        {MOD03_NAV_ITEMS.map((item) => {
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
      </div>
      <Link href="/crm" className={MOD03_BTN_PRIMARY}>
        <span>Abrir CRM Comercial</span>
        <ArrowUpRight className="w-3.5 h-3.5" />
      </Link>
    </nav>
  );
}
