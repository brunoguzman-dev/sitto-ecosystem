'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Play, PlusCircle, Printer, RefreshCw, Trash2, Truck, Wand2, XCircle } from 'lucide-react';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { computeSalesLineAmounts } from '@/modules/sales/pos-agile-domain';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { ErpPrintableDocumentModal, ErpResponsiveTable, type PrintableDocumentTotals } from '@/components/erp/core';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import type {
  DocGenerationRunDto,
  SalesDocHeaderSummaryDto,
} from '@/modules/sales/mod05-shared';

const Mod05DebitMemosView = dynamic(
  () => import('./Mod05ParaguaySalesViews').then((m) => m.Mod05DebitMemosView),
  { ssr: false }
);
const Mod05OfficialReceiptsView = dynamic(
  () => import('./Mod05ParaguaySalesViews').then((m) => m.Mod05OfficialReceiptsView),
  { ssr: false }
);
const Mod05PosTerminalAndZCloseView = dynamic(
  () => import('./Mod05ParaguaySalesViews').then((m) => m.Mod05PosTerminalAndZCloseView),
  { ssr: false }
);
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';
import {
  fmtMod05Num,
  MOD05_BTN_PRIMARY,
  MOD05_BTN_SECONDARY,
  MOD05_INPUT,
  mod05FetchJson,
  Mod05Notice,
  Mod05SubNav,
} from './mod05-client';

interface OverviewPayload {
  counts: {
    quotations: number;
    orders: number;
    deliveries: number;
    invoices: number;
    downPayments: number;
    creditMemos: number;
    drafts: number;
    recurring: number;
  };
  quotations: SalesDocHeaderSummaryDto[];
  orders: SalesDocHeaderSummaryDto[];
  deliveries: SalesDocHeaderSummaryDto[];
  invoices: SalesDocHeaderSummaryDto[];
}

function SalesOverviewHub() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const r = await mod05FetchJson<OverviewPayload>('/api/v1/sales/overview');
      setData(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando tablero de Ventas');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = data?.counts;
  return (
    <div className="space-y-4">
      <Mod05Notice error={err} ok={null} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Ofertas</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.quotations ?? 0}</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Pedidos</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.orders ?? 0}</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Entregas</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.deliveries ?? 0}</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Facturas</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.invoices ?? 0}</div>
        </div>
      </div>

      <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Accesos rápidos de ventas
          </h2>
          <button type="button" onClick={() => void load()} className={MOD05_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/erp/pos" className={MOD05_BTN_PRIMARY}>
            Abrir Caja PDV
          </Link>
          <Link href="/erp/sales/invoices-with-payment" className={MOD05_BTN_SECONDARY}>
            Factura + Pago Mostrador
          </Link>
          <Link href="/erp/sales/receipts" className={MOD05_BTN_SECONDARY}>
            Cobranzas y Recibos
          </Link>
          <Link href="/erp/sales/debit-memos" className={MOD05_BTN_SECONDARY}>
            Notas de Débito (NDE)
          </Link>
          <Link href="/erp/sales/reserve-invoices" className={MOD05_BTN_SECONDARY}>
            Factura de Reserva
          </Link>
          <Link href="/erp/sales/doc-generation-wizard" className={MOD05_BTN_SECONDARY}>
            Asistente Masivo Docs
          </Link>
          <Link href="/erp/sales/credit-memos" className={MOD05_BTN_SECONDARY}>
            Notas de Crédito
          </Link>
        </div>
      </div>
    </div>
  );
}

interface SalesLineDraft {
  id: string;
  itemCode: string;
  description: string;
  warehouseCode: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxCode: 'IVA10' | 'IVA5' | 'EXENTO';
  withoutQtyPosting: boolean;
  baseObjType?: number | null;
  baseDocEntry?: number | null;
  baseLineNum?: number | null;
}

interface CatalogBpOption {
  bpCode: string;
  bpName: string;
  taxId?: string | null;
}

interface CatalogItemOption {
  itemCode: string;
  itemName: string;
  defaultTaxCode?: string | null;
  salesPriceLc?: string | number | null;
  standardCostLc?: string | number | null;
}

interface CatalogWarehouseOption {
  warehouseCode: string;
  name: string;
}

function createEmptySalesLine(defaultWhse = ''): SalesLineDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    itemCode: '',
    description: '',
    warehouseCode: defaultWhse,
    quantity: '1',
    unitPrice: '0',
    discountPct: '0',
    taxCode: 'IVA10',
    withoutQtyPosting: false,
    baseObjType: null,
    baseDocEntry: null,
    baseLineNum: null,
  };
}

function GenericSalesDocScreen({
  title,
  subtitle,
  endpoint,
  defaultPayloadMode,
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  defaultPayloadMode:
    | 'QUOTATION'
    | 'ORDER'
    | 'DELIVERY'
    | 'INVOICE'
    | 'RETURN_REQUEST'
    | 'RETURN'
    | 'DP_REQUEST'
    | 'DP_INVOICE'
    | 'RESERVE_INVOICE'
    | 'CREDIT_MEMO';
}) {
  const [items, setItems] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [bpOptions, setBpOptions] = useState<CatalogBpOption[]>([]);
  const [itemOptions, setItemOptions] = useState<CatalogItemOption[]>([]);
  const [warehouseOptions, setWarehouseOptions] = useState<CatalogWarehouseOption[]>([]);
  const [bpCode, setBpCode] = useState('');
  const [postingDate, setPostingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [pySaleCondition, setPySaleCondition] = useState<'CONTADO' | 'CREDITO'>('CONTADO');
  const [currencyCode, setCurrencyCode] = useState<'PYG' | 'USD'>('PYG');
  const [remarks, setRemarks] = useState('');
  const [priceIncludesTax, setPriceIncludesTax] = useState(false);
  const [linesDraft, setLinesDraft] = useState<SalesLineDraft[]>(() => [createEmptySalesLine()]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmCancelEntry, setConfirmCancelEntry] = useState<number | null>(null);
  const [cancellingEntry, setCancellingEntry] = useState<number | null>(null);
  const [remisionDoc, setRemisionDoc] = useState<SalesDocHeaderSummaryDto | null>(null);
  const [remisionForm, setRemisionForm] = useState({
    driverDocNumber: '',
    driverName: '',
    vehiclePlate: '',
    originAddress: '',
    destAddress: '',
  });
  const [remisionBusy, setRemisionBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [printDoc, setPrintDoc] = useState<SalesDocHeaderSummaryDto | null>(null);
  const hydratedCopyKeyRef = useRef<string | null>(null);
  const isPrintableInvoice =
    defaultPayloadMode === 'INVOICE' || defaultPayloadMode === 'RESERVE_INVOICE';
  const cancelEndpointBase =
    defaultPayloadMode === 'QUOTATION'
      ? '/api/v1/sales/quotations'
      : defaultPayloadMode === 'ORDER'
        ? '/api/v1/sales/orders'
        : defaultPayloadMode === 'DELIVERY'
          ? '/api/v1/sales/deliveries'
          : defaultPayloadMode === 'INVOICE' || defaultPayloadMode === 'RESERVE_INVOICE'
            ? '/api/v1/sales/invoices'
            : defaultPayloadMode === 'RETURN'
              ? '/api/v1/sales/returns'
              : defaultPayloadMode === 'CREDIT_MEMO'
                ? '/api/v1/sales/credit-memos'
                : null;

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [r, compRes, bpRes, invItemsRes, whRes] = await Promise.all([
        mod05FetchJson<{ items: SalesDocHeaderSummaryDto[] }>(endpoint),
        isPrintableInvoice
          ? mod05FetchJson<{ company?: Mod01CompanyDto | null }>('/api/v1/admin/company-settings').catch(
              () => ({ company: null })
            )
          : Promise.resolve({ company: null }),
        mod05FetchJson<{ items?: CatalogBpOption[] }>('/api/v1/business-partners?type=CUSTOMER').catch(
          () => ({ items: [] })
        ),
        mod05FetchJson<{ items?: CatalogItemOption[] }>('/api/v1/inventory/items').catch(
          () => ({ items: [] })
        ),
        mod05FetchJson<{ warehouses?: CatalogWarehouseOption[] }>('/api/v1/inventory/warehouses').catch(
          () => ({ warehouses: [] })
        ),
      ]);
      setItems(r.items ?? []);
      if (compRes.company) setCompany(compRes.company);

      const loadedBps = Array.isArray(bpRes.items) ? bpRes.items : [];
      setBpOptions(loadedBps);
      setBpCode((prev) => prev || loadedBps[0]?.bpCode || 'CF-0001');

      const loadedItems = Array.isArray(invItemsRes.items) ? invItemsRes.items : [];
      setItemOptions(loadedItems);

      const loadedWhs = Array.isArray(whRes.warehouses) ? whRes.warehouses : [];
      setWarehouseOptions(loadedWhs);
      const defaultWhCode = loadedWhs[0]?.warehouseCode ?? '';
      setLinesDraft((prev) =>
        prev.map((ln) => ({
          ...ln,
          warehouseCode: ln.warehouseCode || defaultWhCode,
        }))
      );

      if (typeof window !== 'undefined') {
        const sp = new URLSearchParams(window.location.search);
        const copyObj = Number(sp.get('copyFromObjType') ?? 0);
        const copyEntry = Number(sp.get('copyFromDocEntry') ?? 0);
        const copyKey = copyObj > 0 && copyEntry > 0 ? `${copyObj}:${copyEntry}` : null;
        const srcEndpoint =
          copyObj === 23
            ? '/api/v1/sales/quotations'
            : copyObj === 17
              ? '/api/v1/sales/orders'
              : copyObj === 15
                ? '/api/v1/sales/deliveries'
                : null;
        if (srcEndpoint && copyKey && hydratedCopyKeyRef.current !== copyKey) {
          hydratedCopyKeyRef.current = copyKey;
          const srcRes = await mod05FetchJson<{ items?: SalesDocHeaderSummaryDto[] }>(srcEndpoint).catch(
            () => ({ items: [] })
          );
          const foundDoc = (srcRes.items ?? []).find((x) => x.docEntry === copyEntry);
          if (foundDoc) {
            setBpCode(foundDoc.bpCode);
            if (foundDoc.currencyCode === 'USD' || foundDoc.currencyCode === 'PYG') {
              setCurrencyCode(foundDoc.currencyCode);
            }
            if (foundDoc.pySaleCondition === 'CREDITO' || foundDoc.pySaleCondition === 'CONTADO') {
              setPySaleCondition(foundDoc.pySaleCondition);
            }
            if (foundDoc.remarks) setRemarks(foundDoc.remarks);
            const copiedLines = foundDoc.lines
              .filter((l) => Number(l.openQuantity ?? l.quantity) > 0)
              .map((l, idx) => ({
                id: `${Date.now()}-${idx}-${l.lineNum}`,
                itemCode: l.itemCode ?? '',
                description: l.description ?? '',
                warehouseCode: l.warehouseCode || defaultWhCode,
                quantity: String(l.openQuantity ?? l.quantity),
                unitPrice: String(l.unitPrice ?? '0'),
                discountPct: String(l.discountPct ?? '0'),
                taxCode: (l.taxCode === 'IVA5' ? 'IVA5' : l.taxCode === 'EXENTO' ? 'EXENTO' : 'IVA10') as SalesLineDraft['taxCode'],
                withoutQtyPosting: Boolean(l.withoutQtyPosting),
                baseObjType: copyObj,
                baseDocEntry: copyEntry,
                baseLineNum: l.lineNum,
              }));
            if (copiedLines.length > 0) {
              setLinesDraft(copiedLines);
              setOk(`Precargado desde documento #${foundDoc.docNum} (${copiedLines.length} línea/s abierta/s).`);
            }
          }
          sp.delete('copyFromObjType');
          sp.delete('copyFromDocEntry');
          const nextQs = sp.toString();
          window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}`
          );
        }
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando documentos');
    }
  }, [endpoint, isPrintableInvoice]);

  useEffect(() => {
    void load();
  }, [load]);

  const decimals = currencyCode === 'USD' ? 2 : 0;
  const currencyPrefix = currencyCode === 'USD' ? 'USD' : 'Gs.';

  const draftTotals = useMemo(() => {
    let sub = ErpDecimal.zero(decimals);
    let tax = ErpDecimal.zero(decimals);
    for (const ln of linesDraft) {
      const q = ErpDecimal.from(ln.quantity || '0', 4);
      const p = ErpDecimal.from(ln.unitPrice || '0', 4);
      const d = ErpDecimal.from(ln.discountPct || '0', 4);
      const tPct =
        ln.taxCode === 'IVA5'
          ? ErpDecimal.from('5', 2)
          : ln.taxCode === 'EXENTO'
            ? ErpDecimal.zero(2)
            : ErpDecimal.from('10', 2);
      const res = computeSalesLineAmounts({
        quantity: q.gt(0) ? q : ErpDecimal.zero(4),
        unitPrice: p.gt(0) ? p : ErpDecimal.zero(4),
        discountPct: d.gte(0) ? d : ErpDecimal.zero(4),
        taxRatePct: tPct,
        decimals,
        priceIncludesTax,
      });
      sub = sub.add(res.netDoc);
      tax = tax.add(res.taxDoc);
    }
    return {
      subtotal: sub.toFixed(decimals),
      taxTotal: tax.toFixed(decimals),
      docTotal: sub.add(tax).toFixed(decimals),
    };
  }, [decimals, linesDraft, priceIncludesTax]);

  const updateLine = (id: string, patch: Partial<SalesLineDraft>) => {
    setLinesDraft((prev) =>
      prev.map((ln) => (ln.id === id ? { ...ln, ...patch } : ln))
    );
  };

  const handleSelectCatalogItem = (lineId: string, selectedCode: string) => {
    const found = itemOptions.find((it) => it.itemCode === selectedCode);
    if (!found) {
      updateLine(lineId, { itemCode: selectedCode });
      return;
    }
    const rawTax = String(found.defaultTaxCode ?? 'IVA10').toUpperCase();
    const mappedTax: SalesLineDraft['taxCode'] =
      rawTax === 'IVA5' ? 'IVA5' : rawTax.startsWith('EXENT') ? 'EXENTO' : 'IVA10';
    const autoPrice =
      found.salesPriceLc !== undefined && found.salesPriceLc !== null && Number(found.salesPriceLc) > 0
        ? String(found.salesPriceLc)
        : found.standardCostLc !== undefined && found.standardCostLc !== null && Number(found.standardCostLc) > 0
          ? String(found.standardCostLc)
          : '0';
    updateLine(lineId, {
      itemCode: found.itemCode,
      description: found.itemName,
      taxCode: mappedTax,
      unitPrice: autoPrice,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = linesDraft.filter((ln) => ln.itemCode.trim().length > 0);
    if (!bpCode.trim() || validLines.length === 0) {
      setErr('Seleccioná un cliente y al menos un artículo antes de contabilizar.');
      return;
    }
    try {
      setSubmitting(true);
      setErr(null);
      setOk(null);
      const firstBase = validLines.find((l) => l.baseObjType && l.baseDocEntry);
      const payload: Record<string, unknown> = {
        bpCode: bpCode.trim(),
        postingDate: postingDate || new Date().toISOString().slice(0, 10),
        ...(dueDate ? { dueDate } : {}),
        pySaleCondition,
        currencyCode,
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
        ...(firstBase ? { baseObjType: firstBase.baseObjType, baseDocEntry: firstBase.baseDocEntry } : {}),
        priceIncludesTax,
        lines: validLines.map((ln) => ({
          itemCode: ln.itemCode.trim(),
          ...(ln.description.trim() ? { description: ln.description.trim() } : {}),
          ...(ln.warehouseCode.trim() ? { warehouseCode: ln.warehouseCode.trim() } : {}),
          ...(ln.baseObjType && ln.baseDocEntry && ln.baseLineNum
            ? {
                baseObjType: ln.baseObjType,
                baseDocEntry: ln.baseDocEntry,
                baseLineNum: ln.baseLineNum,
              }
            : {}),
          quantity: ln.quantity || '1',
          unitPrice: ln.unitPrice || '0',
          discountPct: ln.discountPct || '0',
          taxCode: ln.taxCode,
          withoutQtyPosting: ln.withoutQtyPosting,
        })),
      };
      if (defaultPayloadMode === 'DP_REQUEST') payload.dpType = 'REQUEST';
      if (defaultPayloadMode === 'DP_INVOICE') payload.dpType = 'INVOICE';
      if (defaultPayloadMode === 'RESERVE_INVOICE') payload.isReserveInvoice = true;

      const res = await mod05FetchJson<{ item: SalesDocHeaderSummaryDto }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setOk(`Documento #${res.item.docNum} registrado con estado ${res.item.docStatus}.`);
      setLinesDraft([createEmptySalesLine(warehouseOptions[0]?.warehouseCode ?? '')]);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error creando documento');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelDoc = async (docEntry: number) => {
    if (!cancelEndpointBase) return;
    try {
      setCancellingEntry(docEntry);
      setErr(null);
      setOk(null);
      const res = await mod05FetchJson<{ item?: SalesDocHeaderSummaryDto; docStatus?: string }>(
        `${cancelEndpointBase}/${docEntry}/cancel`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setConfirmCancelEntry(null);
      setOk(`Documento #${res.item?.docNum ?? docEntry} anulado correctamente.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'No se pudo anular el documento.');
    } finally {
      setCancellingEntry(null);
    }
  };

  const handleEmitRemision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remisionDoc) return;
    try {
      setRemisionBusy(true);
      setErr(null);
      const res = await mod05FetchJson<{ remision?: { remisionNumber?: string } }>(
        `/api/v1/sales/deliveries/${remisionDoc.docEntry}/remision`,
        {
          method: 'POST',
          body: JSON.stringify({
            driverDocNumber: remisionForm.driverDocNumber.trim(),
            driverName: remisionForm.driverName.trim(),
            vehiclePlate: remisionForm.vehiclePlate.trim().toUpperCase(),
            originAddress: remisionForm.originAddress.trim() || undefined,
            destAddress: remisionForm.destAddress.trim() || undefined,
          }),
        }
      );
      setOk(`Remisión ${res.remision?.remisionNumber ?? ''} emitida para entrega #${remisionDoc.docNum}.`);
      setRemisionDoc(null);
      setRemisionForm({ driverDocNumber: '', driverName: '', vehiclePlate: '', originAddress: '', destAddress: '' });
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'No se pudo emitir la remisión.');
    } finally {
      setRemisionBusy(false);
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div>
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">{title}</h2>
        <p className="text-[12px] text-[var(--studio-muted)]">{subtitle}</p>
      </div>
      <Mod05Notice error={err} ok={ok} />

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
          <div className="sm:col-span-2">
            <label htmlFor={`bp-${defaultPayloadMode}`} className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
              Cliente
            </label>
            {bpOptions.length > 0 ? (
              <select
                id={`bp-${defaultPayloadMode}`}
                className={MOD05_INPUT}
                value={bpCode}
                onChange={(e) => setBpCode(e.target.value)}
                required
              >
                {!bpOptions.some((b) => b.bpCode === bpCode) && bpCode && (
                  <option value={bpCode}>{bpCode}</option>
                )}
                {bpOptions.map((bp) => (
                  <option key={bp.bpCode} value={bp.bpCode}>
                    {bp.bpCode} — {bp.bpName}{bp.taxId ? ` (${bp.taxId})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`bp-${defaultPayloadMode}`}
                className={MOD05_INPUT}
                value={bpCode}
                onChange={(e) => setBpCode(e.target.value)}
                placeholder="Ej. CF-0001"
                required
              />
            )}
          </div>

          <div>
            <label htmlFor={`date-${defaultPayloadMode}`} className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
              Fecha Emisión
            </label>
            <input
              id={`date-${defaultPayloadMode}`}
              type="date"
              className={`${MOD05_INPUT} tabular-nums`}
              value={postingDate}
              onChange={(e) => setPostingDate(e.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor={`cond-${defaultPayloadMode}`} className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
              Condición / Moneda
            </label>
            <div className="flex gap-1.5">
              <select
                id={`cond-${defaultPayloadMode}`}
                className={MOD05_INPUT}
                value={pySaleCondition}
                onChange={(e) => setPySaleCondition(e.target.value as 'CONTADO' | 'CREDITO')}
              >
                <option value="CONTADO">Contado</option>
                <option value="CREDITO">Crédito</option>
              </select>
              <select
                aria-label="Moneda"
                className={MOD05_INPUT}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value as 'PYG' | 'USD')}
              >
                <option value="PYG">PYG</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={`due-${defaultPayloadMode}`} className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
              Vencimiento (opc.)
            </label>
            <input
              id={`due-${defaultPayloadMode}`}
              type="date"
              className={`${MOD05_INPUT} tabular-nums`}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          <label className="min-h-[40px] px-3 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] inline-flex items-center gap-2 text-[12px] font-medium text-[var(--studio-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={priceIncludesTax}
              onChange={(e) => setPriceIncludesTax(e.target.checked)}
            />
            <span>IVA incluido</span>
          </label>
        </div>

        <input
          aria-label="Observaciones del documento"
          className={MOD05_INPUT}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder="Observaciones o referencia comercial (opcional)"
        />

        <div className="space-y-2">
          {linesDraft.map((ln, idx) => (
            <div
              key={ln.id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)]"
            >
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Artículo {idx + 1}
                </label>
                {itemOptions.length > 0 ? (
                  <select
                    aria-label={`Artículo línea ${idx + 1}`}
                    className={MOD05_INPUT}
                    value={ln.itemCode}
                    onChange={(e) => handleSelectCatalogItem(ln.id, e.target.value)}
                    required
                  >
                    <option value="">Seleccionar artículo...</option>
                    {itemOptions.map((it) => (
                      <option key={it.itemCode} value={it.itemCode}>
                        {it.itemCode} — {it.itemName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={`Código artículo línea ${idx + 1}`}
                    className={MOD05_INPUT}
                    value={ln.itemCode}
                    onChange={(e) => updateLine(ln.id, { itemCode: e.target.value })}
                    placeholder="Código SKU"
                    required
                  />
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Almacén
                </label>
                {warehouseOptions.length > 0 ? (
                  <select
                    aria-label={`Almacén línea ${idx + 1}`}
                    className={MOD05_INPUT}
                    value={ln.warehouseCode}
                    onChange={(e) => updateLine(ln.id, { warehouseCode: e.target.value })}
                  >
                    {warehouseOptions.map((w) => (
                      <option key={w.warehouseCode} value={w.warehouseCode}>
                        {w.warehouseCode} — {w.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={`Almacén línea ${idx + 1}`}
                    className={MOD05_INPUT}
                    value={ln.warehouseCode}
                    onChange={(e) => updateLine(ln.id, { warehouseCode: e.target.value })}
                    placeholder="DEP-01"
                  />
                )}
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Cant.
                </label>
                <input
                  aria-label={`Cantidad línea ${idx + 1}`}
                  type="number"
                  step="any"
                  min="0.001"
                  className={`${MOD05_INPUT} tabular-nums`}
                  value={ln.quantity}
                  onChange={(e) => updateLine(ln.id, { quantity: e.target.value })}
                  required
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Precio Unit.
                </label>
                <input
                  aria-label={`Precio unitario línea ${idx + 1}`}
                  type="number"
                  step="any"
                  min="0"
                  className={`${MOD05_INPUT} tabular-nums`}
                  value={ln.unitPrice}
                  onChange={(e) => updateLine(ln.id, { unitPrice: e.target.value })}
                  required
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  % Desc.
                </label>
                <input
                  aria-label={`Descuento línea ${idx + 1}`}
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  className={`${MOD05_INPUT} tabular-nums`}
                  value={ln.discountPct}
                  onChange={(e) => updateLine(ln.id, { discountPct: e.target.value })}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  IVA
                </label>
                <select
                  aria-label={`Impuesto línea ${idx + 1}`}
                  className={MOD05_INPUT}
                  value={ln.taxCode}
                  onChange={(e) =>
                    updateLine(ln.id, {
                      taxCode: e.target.value as SalesLineDraft['taxCode'],
                    })
                  }
                >
                  <option value="IVA10">IVA 10%</option>
                  <option value="IVA5">IVA 5%</option>
                  <option value="EXENTO">Exento (0%)</option>
                </select>
              </div>

              <div className="sm:col-span-1 flex items-center justify-end gap-1.5">
                {defaultPayloadMode === 'CREDIT_MEMO' && (
                  <label className="inline-flex items-center gap-1 text-[11px] text-[var(--studio-ink)]">
                    <input
                      type="checkbox"
                      checked={ln.withoutQtyPosting}
                      onChange={(e) => updateLine(ln.id, { withoutQtyPosting: e.target.checked })}
                    />
                    <span>S/Stock</span>
                  </label>
                )}
                {linesDraft.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Eliminar línea ${idx + 1}`}
                    onClick={() =>
                      setLinesDraft((prev) => prev.filter((item) => item.id !== ln.id))
                    }
                    className="min-h-[38px] px-2 rounded-[8px] border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-red-500 hover:border-red-500/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="sm:col-span-12 flex justify-end text-[11px] text-[var(--studio-muted)] tabular-nums">
                {(() => {
                  const q = ErpDecimal.from(ln.quantity || '0', 4);
                  const p = ErpDecimal.from(ln.unitPrice || '0', 4);
                  const d = ErpDecimal.from(ln.discountPct || '0', 4);
                  const tPct =
                    ln.taxCode === 'IVA5'
                      ? ErpDecimal.from('5', 2)
                      : ln.taxCode === 'EXENTO'
                        ? ErpDecimal.zero(2)
                        : ErpDecimal.from('10', 2);
                  const calc = computeSalesLineAmounts({
                    quantity: q.gt(0) ? q : ErpDecimal.zero(4),
                    unitPrice: p.gt(0) ? p : ErpDecimal.zero(4),
                    discountPct: d.gte(0) ? d : ErpDecimal.zero(4),
                    taxRatePct: tPct,
                    decimals,
                    priceIncludesTax,
                  });
                  const shownAmt = priceIncludesTax ? calc.grossDoc : calc.netDoc;
                  return (
                    <span>
                      {priceIncludesTax ? 'Total línea (IVA incl.):' : 'Subtotal neto:'} {currencyPrefix}{' '}
                      {fmtMod05Num(shownAmt.toFixed(decimals), decimals)}
                    </span>
                  );
                })()}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={() =>
              setLinesDraft((prev) => [
                ...prev,
                createEmptySalesLine(warehouseOptions[0]?.warehouseCode ?? ''),
              ])
            }
            className={MOD05_BTN_SECONDARY}
          >
            <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Agregar línea</span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-[12px] text-[var(--studio-muted)] tabular-nums">
              <span>Neto: {currencyPrefix} {fmtMod05Num(draftTotals.subtotal, decimals)}</span>
              <span>IVA: {currencyPrefix} {fmtMod05Num(draftTotals.taxTotal, decimals)}</span>
              <span className="font-bold text-[var(--studio-ink)]">
                Total: {currencyPrefix} {fmtMod05Num(draftTotals.docTotal, decimals)}
              </span>
            </div>
            <button type="submit" disabled={submitting} className={MOD05_BTN_PRIMARY}>
              <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{submitting ? 'Contabilizando...' : 'Contabilizar'}</span>
            </button>
          </div>
        </div>
      </form>

      <ErpResponsiveTable
        rows={items}
        rowKey={(d) => `${d.objType}-${d.docEntry}`}
        tableClassName="w-full text-[12.5px] text-left"
        emptyText="Sin documentos registrados todavía."
        mobileTitle={(d) => `#${d.docNum} · ${d.bpName}`}
        mobileSubtitle={(d) => `${d.bpCode} · ${d.postingDate}`}
        mobileBadge={(d) => (
          <div className="flex flex-wrap items-center justify-end gap-1">
            {d.linkedRemisionNumber ? (
              <span className="text-[10.5px] font-mono font-semibold text-[#495F08] dark:text-[#B4D927]">
                Rem {d.linkedRemisionNumber}
              </span>
            ) : null}
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
              {d.docStatus}
            </span>
          </div>
        )}
        mobileActions={(d) => {
          const showO2cActions =
            d.docStatus === 'OPEN' &&
            (defaultPayloadMode === 'QUOTATION' ||
              defaultPayloadMode === 'ORDER' ||
              defaultPayloadMode === 'DELIVERY');
          const showRowActions =
            isPrintableInvoice || cancelEndpointBase || showO2cActions || Boolean(d.linkedRemisionNumber);
          if (!showRowActions) return null;
          return (
            <>
              {defaultPayloadMode === 'QUOTATION' && d.docStatus === 'OPEN' && (
                <Link
                  href={`/erp/sales/orders?copyFromObjType=23&copyFromDocEntry=${d.docEntry}`}
                  className={MOD05_BTN_SECONDARY}
                >
                  <span>Copiar a Pedido</span>
                </Link>
              )}
              {defaultPayloadMode === 'ORDER' && d.docStatus === 'OPEN' && (
                <>
                  <Link
                    href={`/erp/sales/deliveries?copyFromObjType=17&copyFromDocEntry=${d.docEntry}`}
                    className={MOD05_BTN_SECONDARY}
                  >
                    <span>Copiar a Entrega</span>
                  </Link>
                  <Link
                    href={`/erp/sales/invoices?copyFromObjType=17&copyFromDocEntry=${d.docEntry}`}
                    className={MOD05_BTN_PRIMARY}
                  >
                    <span>Copiar a Factura</span>
                  </Link>
                </>
              )}
              {defaultPayloadMode === 'DELIVERY' && d.docStatus === 'OPEN' && (
                <>
                  <Link
                    href={`/erp/sales/invoices?copyFromObjType=15&copyFromDocEntry=${d.docEntry}`}
                    className={MOD05_BTN_PRIMARY}
                  >
                    <span>Copiar a Factura</span>
                  </Link>
                  {!d.linkedRemisionNumber && (
                    <button type="button" onClick={() => setRemisionDoc(d)} className={MOD05_BTN_SECONDARY}>
                      <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Emitir Remisión</span>
                    </button>
                  )}
                </>
              )}
              {isPrintableInvoice && d.docStatus === 'OPEN' && Number(d.openAmountLc ?? d.docTotalLc) > 0 && (
                <Link
                  href={`/erp/banking/incoming-payments?invoiceDocEntry=${d.docEntry}&bpCode=${encodeURIComponent(d.bpCode)}&amount=${Math.round(Number(d.openAmountLc ?? d.docTotalLc))}`}
                  className={MOD05_BTN_PRIMARY}
                >
                  <span>Cobrar</span>
                </Link>
              )}
              {isPrintableInvoice && (
                <button type="button" onClick={() => setPrintDoc(d)} className={MOD05_BTN_SECONDARY}>
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Imprimir</span>
                </button>
              )}
              {cancelEndpointBase && d.docStatus !== 'CANCELLED' && (
                confirmCancelEntry === d.docEntry ? (
                  <>
                    <button
                      type="button"
                      disabled={cancellingEntry === d.docEntry}
                      onClick={() => void handleCancelDoc(d.docEntry)}
                      className="min-h-[40px] px-3 rounded-[7px] bg-red-600 hover:bg-red-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {cancellingEntry === d.docEntry ? 'Anulando...' : 'Confirmar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancelEntry(null)}
                      className="min-h-[40px] px-3 rounded-[7px] border border-[var(--studio-border)] text-[12px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                    >
                      No
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmCancelEntry(d.docEntry)} className={MOD05_BTN_SECONDARY}>
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Anular</span>
                  </button>
                )
              )}
            </>
          );
        }}
        columns={[
          {
            key: 'docNum',
            header: 'Nro',
            hideOnMobile: true,
            cellClassName: 'font-mono font-semibold text-[var(--studio-ink)]',
            render: (d) => `#${d.docNum}`,
          },
          {
            key: 'bp',
            header: 'Cliente',
            hideOnMobile: true,
            cellClassName: 'text-[var(--studio-ink)]',
            render: (d) => `${d.bpCode} — ${d.bpName}`,
          },
          {
            key: 'date',
            header: 'Fecha',
            hideOnMobile: true,
            cellClassName: 'text-[var(--studio-muted)] tabular-nums',
            render: (d) => d.postingDate,
          },
          {
            key: 'status',
            header: 'Estado',
            hideOnMobile: true,
            cellClassName: 'font-semibold text-[var(--studio-ink)]',
            render: (d) => (
              <>
                {d.docStatus}
                {d.linkedRemisionNumber ? (
                  <span className="ml-1.5 text-[10.5px] font-mono text-[#495F08] dark:text-[#B4D927]">
                    · Rem {d.linkedRemisionNumber}
                  </span>
                ) : null}
              </>
            ),
          },
          {
            key: 'total',
            header: 'Total LC',
            align: 'right',
            cellClassName: 'tabular-nums text-[var(--studio-ink)]',
            render: (d) => fmtMod05Num(d.docTotalLc),
          },
          ...(isPrintableInvoice ||
          cancelEndpointBase ||
          defaultPayloadMode === 'QUOTATION' ||
          defaultPayloadMode === 'ORDER' ||
          defaultPayloadMode === 'DELIVERY'
            ? [
                {
                  key: 'actions',
                  header: 'Acciones',
                  align: 'right' as const,
                  hideOnMobile: true,
                  render: (d: SalesDocHeaderSummaryDto) => {
                    const showO2cActions =
                      d.docStatus === 'OPEN' &&
                      (defaultPayloadMode === 'QUOTATION' ||
                        defaultPayloadMode === 'ORDER' ||
                        defaultPayloadMode === 'DELIVERY');
                    const showRowActions =
                      isPrintableInvoice || cancelEndpointBase || showO2cActions || Boolean(d.linkedRemisionNumber);
                    if (!showRowActions) return null;
                    return (
                      <div className="inline-flex flex-wrap items-center gap-1.5 justify-end">
                        {defaultPayloadMode === 'QUOTATION' && d.docStatus === 'OPEN' && (
                          <Link
                            href={`/erp/sales/orders?copyFromObjType=23&copyFromDocEntry=${d.docEntry}`}
                            className={MOD05_BTN_SECONDARY}
                          >
                            <span>Copiar a Pedido</span>
                          </Link>
                        )}
                        {defaultPayloadMode === 'ORDER' && d.docStatus === 'OPEN' && (
                          <>
                            <Link
                              href={`/erp/sales/deliveries?copyFromObjType=17&copyFromDocEntry=${d.docEntry}`}
                              className={MOD05_BTN_SECONDARY}
                            >
                              <span>Copiar a Entrega</span>
                            </Link>
                            <Link
                              href={`/erp/sales/invoices?copyFromObjType=17&copyFromDocEntry=${d.docEntry}`}
                              className={MOD05_BTN_PRIMARY}
                            >
                              <span>Copiar a Factura</span>
                            </Link>
                          </>
                        )}
                        {defaultPayloadMode === 'DELIVERY' && d.docStatus === 'OPEN' && (
                          <>
                            <Link
                              href={`/erp/sales/invoices?copyFromObjType=15&copyFromDocEntry=${d.docEntry}`}
                              className={MOD05_BTN_PRIMARY}
                            >
                              <span>Copiar a Factura</span>
                            </Link>
                            {!d.linkedRemisionNumber && (
                              <button
                                type="button"
                                onClick={() => setRemisionDoc(d)}
                                className={MOD05_BTN_SECONDARY}
                              >
                                <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Emitir Remisión</span>
                              </button>
                            )}
                          </>
                        )}
                        {isPrintableInvoice && d.docStatus === 'OPEN' && Number(d.openAmountLc ?? d.docTotalLc) > 0 && (
                          <Link
                            href={`/erp/banking/incoming-payments?invoiceDocEntry=${d.docEntry}&bpCode=${encodeURIComponent(d.bpCode)}&amount=${Math.round(Number(d.openAmountLc ?? d.docTotalLc))}`}
                            className={MOD05_BTN_PRIMARY}
                          >
                            <span>Cobrar</span>
                          </Link>
                        )}
                        {isPrintableInvoice && (
                          <button
                            type="button"
                            onClick={() => setPrintDoc(d)}
                            className={MOD05_BTN_SECONDARY}
                          >
                            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Imprimir</span>
                          </button>
                        )}
                        {cancelEndpointBase && d.docStatus !== 'CANCELLED' && (
                          confirmCancelEntry === d.docEntry ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={cancellingEntry === d.docEntry}
                                onClick={() => void handleCancelDoc(d.docEntry)}
                                className="min-h-[30px] px-2.5 rounded-[7px] bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                              >
                                {cancellingEntry === d.docEntry ? 'Anulando...' : 'Confirmar'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelEntry(null)}
                                className="min-h-[30px] px-2 rounded-[7px] border border-[var(--studio-border)] text-[11px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelEntry(d.docEntry)}
                              className={MOD05_BTN_SECONDARY}
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Anular</span>
                            </button>
                          )
                        )}
                      </div>
                    );
                  },
                },
              ]
            : []),
        ]}
      />
      {remisionDoc && (
        <form
          onSubmit={(e) => void handleEmitRemision(e)}
          className="rounded-[12px] p-4 border border-[#6E8B14]/45 bg-[var(--studio-canvas)] space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              Emitir Nota de Remisión — Entrega #{remisionDoc.docNum} ({remisionDoc.bpName})
            </h3>
            <button type="button" onClick={() => setRemisionDoc(null)} className={MOD05_BTN_SECONDARY}>
              Cerrar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <input
              aria-label="CI del chofer"
              className={MOD05_INPUT}
              placeholder="CI Chofer *"
              value={remisionForm.driverDocNumber}
              onChange={(e) => setRemisionForm((f) => ({ ...f, driverDocNumber: e.target.value }))}
              required
            />
            <input
              aria-label="Nombre del chofer"
              className={MOD05_INPUT}
              placeholder="Nombre Chofer *"
              value={remisionForm.driverName}
              onChange={(e) => setRemisionForm((f) => ({ ...f, driverName: e.target.value }))}
              required
            />
            <input
              aria-label="Chapa del vehículo"
              className={`${MOD05_INPUT} font-mono uppercase`}
              placeholder="Chapa Vehículo *"
              value={remisionForm.vehiclePlate}
              onChange={(e) => setRemisionForm((f) => ({ ...f, vehiclePlate: e.target.value }))}
              required
            />
            <input
              aria-label="Dirección de origen"
              className={MOD05_INPUT}
              placeholder="Dirección Origen"
              value={remisionForm.originAddress}
              onChange={(e) => setRemisionForm((f) => ({ ...f, originAddress: e.target.value }))}
            />
            <input
              aria-label="Dirección de destino"
              className={MOD05_INPUT}
              placeholder="Dirección Destino"
              value={remisionForm.destAddress}
              onChange={(e) => setRemisionForm((f) => ({ ...f, destAddress: e.target.value }))}
            />
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={remisionBusy} className={MOD05_BTN_PRIMARY}>
              <Truck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{remisionBusy ? 'Emitiendo...' : 'Emitir Nota de Remisión'}</span>
            </button>
          </div>
        </form>
      )}
      {printDoc && (
        <ErpPrintableDocumentModal
          open={Boolean(printDoc)}
          onClose={() => setPrintDoc(null)}
          kind="INVOICE"
          company={company}
          documentNumber={printDoc.pyVoucherNumber || String(printDoc.docNum)}
          timbradoNumber={printDoc.timbradoNumber ?? null}
          issueDate={printDoc.postingDate}
          saleCondition={printDoc.pySaleCondition ?? 'CONTADO'}
          receiptNumber={printDoc.receiptNumber ?? null}
          currencyCode={printDoc.currencyCode}
          counterpartyName={printDoc.bpName}
          counterpartyDoc={printDoc.bpTaxId ?? printDoc.bpCode}
          lines={printDoc.lines.map((l) => ({
            code: l.itemCode,
            description: l.description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            taxCode: l.taxCode,
            lineTotal: Number(l.lineTotalDoc) + Number(l.taxAmountDoc),
          }))}
          totals={printDoc.lines.reduce<PrintableDocumentTotals>(
            (acc, l) => {
              const code = (l.taxCode || 'IVA10').toUpperCase();
              const gross = Number(l.lineTotalDoc) + Number(l.taxAmountDoc);
              const tax = Number(l.taxAmountDoc);
              if (code === 'IVA10') {
                acc.gravada10Lc += gross;
                acc.iva10Lc += tax;
              } else if (code === 'IVA5') {
                acc.gravada5Lc += gross;
                acc.iva5Lc += tax;
              } else {
                acc.exentaLc += gross;
              }
              return acc;
            },
            {
              exentaLc: 0,
              gravada5Lc: 0,
              gravada10Lc: 0,
              iva5Lc: 0,
              iva10Lc: 0,
              totalLc: Number(printDoc.docTotalLc),
            }
          )}
          remarks={printDoc.remarks}
        />
      )}
    </div>
  );
}

function PosInvoiceWithPaymentScreen() {
  const [bpCode, setBpCode] = useState('CF-0001');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('3500000');
  const [cashSum, setCashSum] = useState('3850000');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const handlePos = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const today = new Date().toISOString().slice(0, 10);
      const res = await mod05FetchJson<{
        invoice: SalesDocHeaderSummaryDto;
        paymentTransId: number;
        reconNum: number;
      }>('/api/v1/sales/invoices/with-payment', {
        method: 'POST',
        body: JSON.stringify({
          invoice: {
            bpCode,
            postingDate: today,
            lines: [{ itemCode, quantity: qty, unitPrice }],
          },
          payment: {
            cashAccountCode: '1.1.01.001',
            cashSumDoc: cashSum,
          },
        }),
      });
      setOk(
        `Factura #${res.invoice.docNum} (${res.invoice.docStatus}) emitida, cobrada y reconciliada (#${res.reconNum}) en 1 transacción ACID.`
      );
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error en Factura + Pago POS');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        Factura con pago inmediato
      </h2>
      <Mod05Notice error={err} ok={ok} />
      <form onSubmit={handlePos} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cliente</label>
          <input className={MOD05_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo</label>
          <input className={MOD05_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cantidad</label>
          <input className={MOD05_INPUT} value={qty} onChange={(e) => setQty(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio Neto</label>
          <input className={MOD05_INPUT} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cobro Efectivo (con IVA)</label>
          <input className={MOD05_INPUT} value={cashSum} onChange={(e) => setCashSum(e.target.value)} required />
        </div>
        <div className="sm:col-span-5 flex justify-end">
          <button type="submit" className={MOD05_BTN_PRIMARY}>
            Emitir Factura + Cobro Atómico
          </button>
        </div>
      </form>
    </div>
  );
}

function DocGenWizardScreen() {
  const [deliveries, setDeliveries] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [run, setRun] = useState<DocGenerationRunDto | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod05FetchJson<{ items: SalesDocHeaderSummaryDto[] }>('/api/v1/sales/deliveries');
      setDeliveries((r.items ?? []).filter((d) => d.docStatus === 'OPEN'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error listando entregas abiertas');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRun = async (dryRun: boolean) => {
    try {
      setErr(null);
      const res = await mod05FetchJson<{ run: DocGenerationRunDto }>(
        '/api/v1/sales/wizard/document-generation',
        {
          method: 'POST',
          body: JSON.stringify({
            sourceObjType: 15,
            targetObjType: 13,
            consolidationMode: 'BY_BP',
            sourceDocEntries: deliveries.map((d) => d.docEntry),
            postingDate: new Date().toISOString().slice(0, 10),
            dryRun,
          }),
        }
      );
      setRun(res.run);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error en asistente masivo');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Facturación masiva
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            {deliveries.length} entregas listas para consolidar por cliente.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void handleRun(true)} className={MOD05_BTN_SECONDARY}>
            Simular Consolidación
          </button>
          <button type="button" onClick={() => void handleRun(false)} className={MOD05_BTN_PRIMARY}>
            <Wand2 className="w-3.5 h-3.5" />
            <span>Ejecutar Lote</span>
          </button>
        </div>
      </div>
      <Mod05Notice error={err} ok={run ? `Corrida #${run.runId}: estado ${run.status}, creados ${run.targetDocsCreated}` : null} />
      {run && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Cliente</th>
                <th className="py-2 pr-3">Entregas Fuente</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3">Factura Creada / Detalle</th>
              </tr>
            </thead>
            <tbody>
              {run.results.map((r, i) => (
                <tr key={`${r.bpId}-${i}`} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{r.bpCode}</td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{r.sourceDocEntries.join(', ')}</td>
                  <td className="py-2 pr-3">{r.status}</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">
                    {r.targetDocNum ? `Factura #${r.targetDocNum}` : r.errorMessage ?? 'Simulado'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RecurringAndDraftsScreen({ mode }: { mode: 'RECURRING' | 'DRAFTS' }) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const endpoint = mode === 'RECURRING' ? '/api/v1/sales/recurring-templates' : '/api/v1/sales/drafts';
  const load = useCallback(async () => {
    try {
      const r = await mod05FetchJson<{ items: Array<Record<string, unknown>> }>(endpoint);
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando lista');
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const executeRecurring = async () => {
    try {
      setErr(null);
      const r = await mod05FetchJson<{ executedCount: number }>(
        '/api/v1/sales/recurring-templates/execute',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setOk(`Transacciones periódicas ejecutadas: ${r.executedCount} documentos emitidos.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error ejecutando periódicas');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          {mode === 'RECURRING'
            ? 'Transacciones Periódicas de Ventas'
            : 'Documentos Preliminares de Ventas'}
        </h2>
        {mode === 'RECURRING' && (
          <button type="button" onClick={() => void executeRecurring()} className={MOD05_BTN_PRIMARY}>
            <Play className="w-3.5 h-3.5" />
            <span>Ejecutar Pendientes</span>
          </button>
        )}
      </div>
      <Mod05Notice error={err} ok={ok} />
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Código / Nro</th>
              <th className="py-2 pr-3">Cliente</th>
              <th className="py-2 pr-3">Objetivo</th>
              <th className="py-2 pr-3">Estado / Frecuencia</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={idx} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">
                  {String(it.code ?? `#${it.docNum}`)}
                </td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">
                  {String(it.bpCode)} — {String(it.bpName)}
                </td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">
                  {getErpDocumentTypeLabel(
                    it.targetObjType === null || it.targetObjType === undefined
                      ? null
                      : String(it.targetObjType)
                  )}
                </td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">
                  {String(it.frequency ?? it.status ?? '')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type SalesReportType =
  | 'sales-analysis'
  | 'open-items'
  | 'backorder'
  | 'gross-profit'
  | 'sales-tax-book';

const SALES_REPORT_TABS: Array<{ id: SalesReportType; label: string }> = [
  { id: 'sales-analysis', label: 'Análisis de Ventas' },
  { id: 'open-items', label: 'Documentos Abiertos' },
  { id: 'backorder', label: 'Pendientes de Entrega' },
  { id: 'gross-profit', label: 'Margen Bruto' },
  { id: 'sales-tax-book', label: 'Libro IVA Ventas' },
];

function Mod05SalesReportsView() {
  const [reportType, setReportType] = useState<SalesReportType>('sales-analysis');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (type: SalesReportType) => {
    try {
      setLoading(true);
      setErr(null);
      const res = await mod05FetchJson<{
        reportType: string;
        items: Array<Record<string, unknown>>;
      }>(`/api/v1/sales/reports/${type}`);
      setRows(Array.isArray(res.items) ? res.items : []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando reporte de ventas');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(reportType);
  }, [load, reportType]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const isNumericCol = (key: string) =>
    /(total|amount|count|qty|quantity|profit|gp|on_hand|tax|subtotal)/i.test(key);

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Informes de ventas
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Consultas en vivo sobre ventas, documentos abiertos y Libro IVA.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(reportType)}
          disabled={loading}
          className={MOD05_BTN_SECONDARY}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Tipos de reporte de ventas">
        {SALES_REPORT_TABS.map((tab) => {
          const active = reportType === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setReportType(tab.id)}
              className={`min-h-[34px] px-3 py-1.5 rounded-[9px] text-[12px] font-semibold border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                  : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)] hover:border-[#6E8B14]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <Mod05Notice error={err} ok={null} />

      {loading ? (
        <div className="py-8 text-center text-[13px] text-[var(--studio-muted)]">
          Consultando reporte en PostgreSQL...
        </div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-[13px] text-[var(--studio-muted)]">
          No hay registros disponibles para este reporte.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                {columns.map((col) => (
                  <th
                    key={col}
                    className={`py-2 pr-3 whitespace-nowrap ${
                      isNumericCol(col) ? 'text-right' : ''
                    }`}
                  >
                    {col.replace(/_/g, ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={idx} className="border-b border-[var(--studio-border)]/60">
                  {columns.map((col) => {
                    const val = row[col];
                    const numeric = isNumericCol(col);
                    return (
                      <td
                        key={col}
                        className={`py-2 pr-3 whitespace-nowrap text-[var(--studio-ink)] ${
                          numeric ? 'text-right tabular-nums' : ''
                        }`}
                      >
                        {numeric && val !== null && val !== undefined && val !== ''
                          ? fmtMod05Num(String(val))
                          : val === null || val === undefined
                            ? '—'
                            : String(val)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ErpSalesModule05Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderBody = () => {
    switch (clean) {
      case '/erp/sales':
        return <SalesOverviewHub />;
      case '/erp/sales/quotations':
        return (
          <GenericSalesDocScreen
            title="Ofertas de Venta"
            subtitle="Propuestas comerciales sin compromiso de stock ni contabilidad."
            endpoint="/api/v1/sales/quotations"
            defaultPayloadMode="QUOTATION"
          />
        );
      case '/erp/sales/orders':
        return (
          <GenericSalesDocScreen
            title="Pedidos de Clientes"
            subtitle="Pedidos confirmados con verificación de stock disponible."
            endpoint="/api/v1/sales/orders"
            defaultPayloadMode="ORDER"
          />
        );
      case '/erp/sales/deliveries':
        return (
          <GenericSalesDocScreen
            title="Entregas / Remisiones"
            subtitle="Salida de mercadería del depósito con registro de costo."
            endpoint="/api/v1/sales/deliveries"
            defaultPayloadMode="DELIVERY"
          />
        );
      case '/erp/sales/return-requests':
        return (
          <GenericSalesDocScreen
            title="Solicitudes de Devolución"
            subtitle="Autorizaciones previas sin modificar stock ni contabilidad."
            endpoint="/api/v1/sales/return-requests"
            defaultPayloadMode="RETURN_REQUEST"
          />
        );
      case '/erp/sales/returns':
        return (
          <GenericSalesDocScreen
            title="Devoluciones de Venta"
            subtitle="Reingreso de mercadería al depósito y ajuste contable."
            endpoint="/api/v1/sales/returns"
            defaultPayloadMode="RETURN"
          />
        );
      case '/erp/sales/down-payment-requests':
        return (
          <GenericSalesDocScreen
            title="Solicitudes de Anticipo"
            subtitle="Solicitud previa de anticipo antes del cobro."
            endpoint="/api/v1/sales/down-payments"
            defaultPayloadMode="DP_REQUEST"
          />
        );
      case '/erp/sales/down-payment-invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Anticipo"
            subtitle="Registro del anticipo recibido para descontar en la factura final."
            endpoint="/api/v1/sales/down-payments"
            defaultPayloadMode="DP_INVOICE"
          />
        );
      case '/erp/sales/invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Clientes"
            subtitle="Facturación con timbrado vigente, IVA Débito y cuentas por cobrar."
            endpoint="/api/v1/sales/invoices?pg=1"
            defaultPayloadMode="INVOICE"
          />
        );
      case '/erp/sales/invoices-with-payment':
        return <Mod05PosTerminalAndZCloseView />;
      case '/erp/sales/debit-memos':
        return <Mod05DebitMemosView />;
      case '/erp/sales/receipts':
        return <Mod05OfficialReceiptsView />;
      case '/erp/sales/reserve-invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Reserva"
            subtitle="Factura emitida con entrega pendiente de mercadería."
            endpoint="/api/v1/sales/invoices?pg=1"
            defaultPayloadMode="RESERVE_INVOICE"
          />
        );
      case '/erp/sales/credit-memos':
        return (
          <GenericSalesDocScreen
            title="Notas de Crédito"
            subtitle="Ajustes comerciales o devoluciones con crédito al cliente."
            endpoint="/api/v1/sales/credit-memos"
            defaultPayloadMode="CREDIT_MEMO"
          />
        );
      case '/erp/sales/doc-generation-wizard':
        return <DocGenWizardScreen />;
      case '/erp/sales/recurring':
        return <RecurringAndDraftsScreen mode="RECURRING" />;
      case '/erp/sales/drafts':
        return <RecurringAndDraftsScreen mode="DRAFTS" />;
      case '/erp/sales/reports':
        return <Mod05SalesReportsView />;
      default:
        return <SalesOverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Ofertas, pedidos, entregas, anticipos, facturas y notas de venta."
      >
        <Mod05SubNav pathname={clean} />
      </ErpModuleHeader>
      {renderBody()}
    </div>
  );
}
