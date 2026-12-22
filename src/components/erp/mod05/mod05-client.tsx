'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';

export const MOD05_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD05_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD05_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export async function mod05FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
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
}> = [
  { href: '/erp/sales', label: 'Resumen' },
  { href: '/erp/sales/quotations', label: 'Ofertas' },
  { href: '/erp/sales/orders', label: 'Pedidos' },
  { href: '/erp/sales/deliveries', label: 'Entregas' },
  { href: '/erp/sales/return-requests', label: 'Sol. devolución' },
  { href: '/erp/sales/returns', label: 'Devoluciones' },
  { href: '/erp/sales/down-payment-requests', label: 'Sol. anticipo' },
  { href: '/erp/sales/down-payment-invoices', label: 'Fact. anticipo' },
  { href: '/erp/sales/invoices', label: 'Facturas' },
  { href: '/erp/sales/invoices-with-payment', label: 'Factura + pago' },
  { href: '/erp/sales/reserve-invoices', label: 'Fact. reserva' },
  { href: '/erp/sales/credit-memos', label: 'Notas crédito' },
  { href: '/erp/sales/debit-memos', label: 'Notas débito' },
  { href: '/erp/sales/receipts', label: 'Cobranzas' },
  { href: '/erp/sales/doc-generation-wizard', label: 'Asistente' },
  { href: '/erp/sales/recurring', label: 'Periódicas' },
  { href: '/erp/sales/drafts', label: 'Preliminares' },
  { href: '/erp/sales/reports', label: 'Informes' },
];

export function Mod05SubNav({ pathname }: { pathname: string }) {
  const clean = pathname.replace(/\/+$/, '');
  return (
    <nav
      aria-label="Submódulos de Ventas - Clientes"
      className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px"
    >
      {MOD05_TABS.map((t) => {
        const active = clean === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={`min-h-[38px] px-3 inline-flex items-center border-b-2 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
              active
                ? 'border-[#6E8B14] text-[var(--studio-ink)] font-semibold'
                : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:border-[var(--studio-border)]'
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
