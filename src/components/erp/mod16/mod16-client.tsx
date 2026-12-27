'use client';

import { sittoErpFetch } from '@/lib/sitto-http-client';

import React, { type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CalendarClock,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  LayoutDashboard,
  Printer,
  Table2,
} from 'lucide-react';

export const MOD16_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD16_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD16_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export async function mod16FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
}

export async function mod16DownloadBlob(
  url: string,
  payload: Record<string, unknown>,
  fallbackFilename: string
): Promise<{ rowCount: number; filename: string }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { detail?: string; code?: string };
    throw new Error(err.detail || err.code || `Error HTTP ${res.status}`);
  }

  const blob = await res.blob();
  const disp = res.headers.get('Content-Disposition') ?? '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? fallbackFilename;
  const rowCount = Number(res.headers.get('X-Row-Count') ?? '0');

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const objUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(objUrl);
  }

  return { rowCount, filename };
}

export function mod16StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod16Notice({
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

const MOD16_NAV_ITEMS = [
  { href: '/erp/reports', label: 'Centro BI & Búsqueda', icon: BarChart3 },
  { href: '/erp/reports/catalog', label: 'Catálogo estándar', icon: FileSpreadsheet },
  { href: '/erp/reports/query-manager', label: 'Query Manager SQL', icon: Database },
  { href: '/erp/reports/layouts', label: 'Layouts e impresión', icon: Printer },
  { href: '/erp/reports/dashboards', label: 'KPIs & Dashboards', icon: LayoutDashboard },
  { href: '/erp/reports/pivot', label: 'Análisis Pivot', icon: Table2 },
  { href: '/erp/reports/schedules', label: 'Programados', icon: CalendarClock },
  { href: '/erp/reports/ai-copilot', label: 'Copiloto IA (NL2SQL)', icon: Bot },
] as const;

export function Mod16SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Submódulos de Informes, BI e IA"
      className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-3"
    >
      {MOD16_NAV_ITEMS.map((item) => {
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

export function Mod16HorizontalBars({
  title,
  items,
  valueFormatter,
}: {
  title: string;
  items: Array<{ label: string; value: number; subtitle?: string }>;
  valueFormatter?: (v: number) => string;
}) {
  if (items.length === 0) return null;
  const maxVal = Math.max(1, ...items.map((i) => Math.abs(i.value)));

  return (
    <div className="studio-card rounded-[12px] p-4 space-y-3 border border-[var(--studio-border)]">
      <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">{title}</h3>
      <div className="space-y-2.5">
        {items.slice(0, 8).map((item) => {
          const pct = Math.max(4, Math.min(100, Math.round((Math.abs(item.value) / maxVal) * 100)));
          const fmt = valueFormatter
            ? valueFormatter(item.value)
            : item.value.toLocaleString('es-PY');
          return (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between gap-3 text-[12px]">
                <span className="font-semibold text-[var(--studio-ink)] truncate">
                  {item.label}
                </span>
                <span className="font-mono font-bold text-[var(--studio-ink)] tabular-nums shrink-0">
                  {fmt}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[var(--studio-border)]/45 overflow-hidden">
                <svg
                  width="100%"
                  height="10"
                  role="img"
                  aria-label={`${item.label}: ${fmt}`}
                >
                  <rect
                    x="0"
                    y="0"
                    width={`${pct}%`}
                    height="10"
                    rx="5"
                    fill={item.value < 0 ? '#B42318' : '#556D10'}
                  />
                </svg>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function formatMod16DocType(objType: number): string {
  switch (objType) {
    case 1:
    case 30:
      return 'Cuenta Contable';
    case 2:
      return 'Socio de Negocio';
    case 4:
      return 'Artículo / Inventario';
    case 13:
      return 'Factura de Venta';
    case 15:
      return 'Nota de Remisión / Entrega';
    case 17:
      return 'Pedido de Venta';
    case 23:
      return 'Cotización';
    case 191:
      return 'Ticket de Servicio';
    case 202:
      return 'Orden de Fabricación';
    default:
      return 'Documento ERP';
  }
}
