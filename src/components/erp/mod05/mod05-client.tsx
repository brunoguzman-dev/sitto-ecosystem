'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Coins,
  CreditCard,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Layers,
  LayoutDashboard,
  Package,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Truck,
  Wand2,
} from 'lucide-react';

export const MOD05_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD05_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD05_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export async function mod05FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function fmtMod05Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', {
    maximumFractionDigits: dec,
    minimumFractionDigits: 0,
  });
}

export function Mod05Notice({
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

const MOD05_TABS: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { href: '/erp/sales', label: 'Centro Ventas', icon: LayoutDashboard },
  { href: '/erp/sales/quotations', label: 'Ofertas (23)', icon: FileText },
  { href: '/erp/sales/orders', label: 'Pedidos (17)', icon: ShoppingCart },
  { href: '/erp/sales/deliveries', label: 'Entregas (15)', icon: Truck },
  { href: '/erp/sales/return-requests', label: 'Sol. Devolución', icon: ClipboardList },
  { href: '/erp/sales/returns', label: 'Devoluciones (16)', icon: RotateCcw },
  { href: '/erp/sales/down-payment-requests', label: 'Sol. Anticipo', icon: Coins },
  { href: '/erp/sales/down-payment-invoices', label: 'Fact. Anticipo', icon: FileSpreadsheet },
  { href: '/erp/sales/invoices', label: 'Facturas (13)', icon: FileCheck },
  { href: '/erp/sales/invoices-with-payment', label: 'Factura + Pago', icon: CreditCard },
  { href: '/erp/sales/reserve-invoices', label: 'Fact. Reserva', icon: Package },
  { href: '/erp/sales/credit-memos', label: 'Notas Crédito (14)', icon: Layers },
  { href: '/erp/sales/debit-memos', label: 'Notas Débito (NDE)', icon: Layers },
  { href: '/erp/sales/receipts', label: 'Cobranzas / Recibos', icon: CreditCard },
  { href: '/erp/sales/doc-generation-wizard', label: 'Asistente Docs', icon: Wand2 },
  { href: '/erp/sales/recurring', label: 'Periódicas', icon: RefreshCw },
  { href: '/erp/sales/drafts', label: 'Preliminares', icon: ClipboardList },
  { href: '/erp/sales/reports', label: 'Informes', icon: BarChart3 },
];

export function Mod05SubNav({ pathname }: { pathname: string }) {
  const clean = pathname.replace(/\/+$/, '');
  return (
    <nav
      aria-label="Submódulos de Ventas - Clientes"
      className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--studio-border)]"
    >
      {MOD05_TABS.map((t) => {
        const Icon = t.icon;
        const active = clean === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-semibold whitespace-nowrap transition-colors border ${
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
