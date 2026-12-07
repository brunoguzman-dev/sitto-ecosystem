'use client';

import React, { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  DollarSign,
  FileCheck2,
  FileMinus2,
  FilePlus2,
  FileText,
  GitBranch,
  Layers,
  PackageCheck,
  PackageMinus,
  Repeat,
  Scale,
  Ship,
  ShoppingCart,
  Undo2,
  X,
} from 'lucide-react';

export const MOD06_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD06_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD06_BTN_DANGER =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#B42318]/40 bg-[#B42318]/10 hover:bg-[#B42318]/20 text-[#B42318] dark:text-[#FCA5A5] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD06_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export interface Mod06VendorDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  currencyCode: string;
  balanceLc: string;
}

export interface Mod06ItemDto {
  itemId: number;
  itemCode: string;
  name: string;
  unitMeasure: string;
  qtyOnHand: string;
  qtyOrdered: string;
  avgCostPyg: string;
  lastPurchasePriceLc: string;
  taxCode: string;
  isFixedAsset: boolean;
  isVirtualAsset: boolean;
  faClassCode: string | null;
  overReceiptTolPct: string;
}

export interface Mod06OverviewData {
  companyId: number;
  vendors: Mod06VendorDto[];
  items: Mod06ItemDto[];
  whtCodes: Array<{
    wht_code_id: number;
    code: string;
    name: string;
    category: string;
    base_type: string;
    rate_pct: string;
    threshold_amount_lc: string;
  }>;
  landedCostTypes: Array<{
    lc_type_id: number;
    code: string;
    name: string;
    default_alloc_method: string;
    clearing_account_code: string;
    include_for_customs_def: boolean;
  }>;
  taxCodes: Array<{
    tax_code: string;
    name: string;
    rate_pct: string;
    non_deductible_pct: string;
  }>;
  counts: Record<string, number>;
  kpis: {
    openPrCount: number;
    openRfqCount: number;
    openPoCount: number;
    openGrpoCount: number;
    openApInvoicesCount: number;
    openApBalanceLc: string;
    monthPurchasesLc: string;
    allocationClearingBalanceLc: string;
  };
  recentAuditLogs: Array<Record<string, unknown>>;
}

export function fmtPyg(val: string | number | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('es-PY');
}

export function fmtNum(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export async function mod06FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export function mod06StopSubmit(ev: FormEvent): void {
  ev.preventDefault();
}

export function Mod06Notice({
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

const MOD06_NAV_ITEMS = [
  { href: '/erp/purchasing', label: 'Centro Compras', icon: Compass },
  { href: '/erp/purchasing/requests', label: 'Solicitudes (PR)', icon: FilePlus2 },
  { href: '/erp/purchasing/quotations', label: 'Ofertas (RFQ)', icon: Layers },
  { href: '/erp/purchasing/quotations/compare', label: 'Comparar RFQ', icon: Scale },
  { href: '/erp/purchasing/orders', label: 'Pedidos (PO)', icon: ShoppingCart },
  { href: '/erp/purchasing/goods-receipts', label: 'GRPO (20)', icon: PackageCheck },
  { href: '/erp/purchasing/return-requests', label: 'Sol. Devolución', icon: Undo2 },
  { href: '/erp/purchasing/goods-returns', label: 'Devoluciones', icon: PackageMinus },
  { href: '/erp/purchasing/down-payment-requests', label: 'Sol. Anticipo', icon: DollarSign },
  { href: '/erp/purchasing/down-payment-invoices', label: 'Fact. Anticipo', icon: ClipboardCheck },
  { href: '/erp/purchasing/invoices', label: 'Facturas Prov.', icon: FileCheck2 },
  { href: '/erp/purchasing/reserve-invoices', label: 'Fact. Reserva', icon: FileCheck2 },
  { href: '/erp/purchasing/credit-memos', label: 'Notas Crédito', icon: FileMinus2 },
  { href: '/erp/purchasing/autofacturas', label: 'Autofacturas DNIT', icon: FileText },
  { href: '/erp/purchasing/landed-costs', label: 'Landed Costs', icon: Ship },
  { href: '/erp/purchasing/recurring', label: 'Periódicas', icon: Repeat },
  { href: '/erp/purchasing/reports', label: 'Informes', icon: BarChart3 },
] as const;

export function Mod06SubNav({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Submódulos de Compras y Proveedores"
      className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-3"
    >
      {MOD06_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-semibold transition-colors border ${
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

const OBJ_LABELS: Record<number, string> = {
  1470000113: 'Solicitud Compra (PR)',
  540000006: 'Oferta Compra (RFQ)',
  22: 'Pedido Compra (PO)',
  20: 'Entrada Mercancías (GRPO)',
  234000032: 'Sol. Devolución (RMA)',
  21: 'Devolución Mercancías',
  204: 'Anticipo Proveedor',
  18: 'Factura Proveedor',
  19: 'Nota Crédito Prov.',
  69: 'Precios Entrega (Landed Cost)',
};

export function Mod06RelationshipMapButton({
  objType,
  docEntry,
}: {
  objType: number;
  docEntry: number;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [edges, setEdges] = useState<Array<Record<string, unknown>>>([]);
  const [err, setErr] = useState<string | null>(null);

  const loadMap = async () => {
    setOpen(true);
    setLoading(true);
    setErr(null);
    try {
      const res = await mod06FetchJson<{ edges: Array<Record<string, unknown>> }>(
        `/api/v1/purchasing/documents/${objType}/${docEntry}/relationship-map`
      );
      setEdges(res.edges);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo cargar el mapa.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => void loadMap()} className={MOD06_BTN_SECONDARY}>
        <GitBranch className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
        <span>Mapa</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="studio-card rounded-[14px] max-w-2xl w-full p-5 space-y-4 border border-[var(--studio-border)]">
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <div>
                <h3 className="text-[16px] font-bold text-[var(--studio-ink)]">
                  Mapa de Relaciones Documentales — {OBJ_LABELS[objType] ?? `Obj ${objType}`} #{docEntry}
                </h3>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  Trazabilidad completa de documentos origen y destino en la cadena P2P.
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className={MOD06_BTN_SECONDARY}>
                <X className="w-3.5 h-3.5" />
                <span>Cerrar</span>
              </button>
            </div>

            {loading ? (
              <p className="text-[13px] text-[var(--studio-muted)]">Cargando cadena documental...</p>
            ) : err ? (
              <p className="text-[13px] text-[#B42318] dark:text-rose-300">{err}</p>
            ) : edges.length === 0 ? (
              <p className="text-[13px] text-[var(--studio-muted)]">
                Este documento es raíz independiente y aún no tiene documentos enlazados.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {edges.map((e, i) => (
                  <div
                    key={String(e.relation_id ?? i)}
                    className="rounded-[10px] studio-elevated p-3 flex items-center justify-between gap-3 text-[12.5px]"
                  >
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {OBJ_LABELS[Number(e.base_obj_type)] ?? `Obj ${e.base_obj_type}`} #{String(e.base_doc_entry)}
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]">
                      copiado a
                    </span>
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {OBJ_LABELS[Number(e.target_obj_type)] ?? `Obj ${e.target_obj_type}`} #{String(e.target_doc_entry)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
