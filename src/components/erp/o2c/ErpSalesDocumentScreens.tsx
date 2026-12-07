'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileCode2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  GoldenArrowLink,
  MarketingDocumentLayout,
  type FormMode,
  type JournalPreviewData,
  type RecordNavDirection,
} from '@/components/erp/core';
import {
  buildDocumentRelations,
  documentDownloadUrl,
  formatMoney,
  mapLinesToDocumentView,
  triggerFileDownload,
  useO2cWorkspaceData,
  type O2cFlow,
  type O2cStage,
} from './o2c-client';

const STAGE_ORDER: Record<O2cStage, number> = {
  QUOTATION: 1,
  ORDER: 2,
  DELIVERY: 3,
  INVOICE: 4,
  PAID: 5,
};

function readQueryParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

function navigateToRoute(href: string) {
  if (typeof window !== 'undefined') {
    window.location.assign(href);
  }
}

// ============================================================================
// 1. OFERTA DE VENTA (/erp/sales/quotations)
// ============================================================================

export function ErpSalesQuotationScreen() {
  const {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    loadState,
    executeAction,
  } = useO2cWorkspaceData();

  const [mode, setMode] = useState<FormMode>('VIEW_EDIT');
  const [selectedFlowId, setSelectedFlowId] = useState<number | null>(null);

  const [bpCode, setBpCode] = useState('C-SUR-03');
  const [currencyCode, setCurrencyCode] = useState<'PYG' | 'USD'>('PYG');
  const [exchangeRate, setExchangeRate] = useState('7550');
  const [postingDate, setPostingDate] = useState('2026-11-20');
  const [remarks, setRemarks] = useState('Provisión industrial B2B Paraguay');
  const [draftLines, setDraftLines] = useState<Array<{ itemCode: string; quantity: string }>>([
    { itemCode: 'IND-001', quantity: '1' },
  ]);

  useEffect(() => {
    const bpParam = readQueryParam('bpCode');
    const flowParam = Number(readQueryParam('flowId'));
    if (bpParam) {
      setBpCode(bpParam);
      setMode('CREATE');
    } else if (Number.isInteger(flowParam) && flowParam > 0) {
      setSelectedFlowId(flowParam);
      setMode('VIEW_EDIT');
    }
  }, []);

  const quotations = useMemo(
    () =>
      [...state.flows].sort((a, b) => {
        const aOpen = a.currentStage === 'QUOTATION' ? 0 : 1;
        const bOpen = b.currentStage === 'QUOTATION' ? 0 : 1;
        return aOpen - bOpen || b.flowId - a.flowId;
      }),
    [state.flows]
  );

  const activeFlow: O2cFlow | null = useMemo(
    () =>
      quotations.find((f) => f.flowId === selectedFlowId) ??
      quotations[0] ??
      null,
    [quotations, selectedFlowId]
  );

  const previewTotals = useMemo(() => {
    let sub10 = 0;
    let sub5 = 0;
    let exento = 0;
    const rate = Math.max(1, Number(exchangeRate) || 7550);
    for (const dl of draftLines) {
      const it = state.items.find((i) => i.itemCode === dl.itemCode);
      if (!it) continue;
      const qty = Math.max(0, Number(dl.quantity) || 0);
      const unitPyg =
        currencyCode === 'USD'
          ? Math.round(Number(it.unitPriceUsd) * rate)
          : Number(it.unitPricePyg);
      const lineSub = qty * unitPyg;
      if (it.taxRatePct === 10) sub10 += lineSub;
      else if (it.taxRatePct === 5) sub5 += lineSub;
      else exento += lineSub;
    }
    const iva10 = Math.round(sub10 * 0.1);
    const iva5 = Math.round(sub5 * 0.05);
    const totalPyg = sub10 + iva10 + sub5 + iva5 + exento;
    return { sub10, iva10, sub5, iva5, exento, totalPyg };
  }, [draftLines, state.items, currencyCode, exchangeRate]);

  const handleNavigateRecord = (dir: RecordNavDirection) => {
    if (quotations.length === 0 || !activeFlow) return;
    const idx = quotations.findIndex((q) => q.flowId === activeFlow.flowId);
    let nextIdx = idx;
    if (dir === 'FIRST') nextIdx = 0;
    else if (dir === 'LAST') nextIdx = quotations.length - 1;
    else if (dir === 'PREV') nextIdx = Math.max(0, idx - 1);
    else if (dir === 'NEXT') nextIdx = Math.min(quotations.length - 1, idx + 1);
    setSelectedFlowId(quotations[nextIdx].flowId);
  };

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await executeAction(
      {
        action: 'CREATE_QUOTATION',
        bpCode,
        currencyCode,
        exchangeRate,
        postingDate,
        remarks,
        lines: draftLines,
      },
      'Oferta de venta registrada en PostgreSQL. Puede copiarla a Pedido de venta.'
    );
    if (res.ok && res.flow) {
      setSelectedFlowId(res.flow.flowId);
      setMode('VIEW_EDIT');
    }
  };

  const handleCopyToOrder = async () => {
    if (!activeFlow) return;
    if (activeFlow.currentStage !== 'QUOTATION') {
      navigateToRoute(`/erp/sales/orders?flowId=${activeFlow.flowId}`);
      return;
    }
    const res = await executeAction(
      {
        action: 'CONVERT_TO_ORDER',
        flowId: activeFlow.flowId,
        date: postingDate,
      },
      `Oferta ${activeFlow.quotationNumber} copiada a Pedido de venta. Inventario comprometido.`
    );
    if (res.ok && res.flow) {
      navigateToRoute(`/erp/sales/orders?flowId=${res.flow.flowId}`);
    }
  };

  const isQuotationOpen = activeFlow?.currentStage === 'QUOTATION';
  const cur = activeFlow?.currencyCode ?? 'PYG';
  const taxTotal =
    Number(activeFlow?.iva10Lc ?? 0) + Number(activeFlow?.iva5Lc ?? 0);

  return (
    <div className="space-y-4">
      <section className="studio-card rounded-[14px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-[var(--studio-muted)]">
            <span>05. Ventas - Clientes</span>
            <span>/</span>
            <span className="font-bold text-[var(--studio-ink)]">Oferta de venta</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {quotations.slice(0, 6).map((f) => {
              const sel = activeFlow?.flowId === f.flowId && mode === 'VIEW_EDIT';
              return (
                <button
                  key={f.flowId}
                  type="button"
                  onClick={() => {
                    setSelectedFlowId(f.flowId);
                    setMode('VIEW_EDIT');
                  }}
                  className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-mono font-bold cursor-pointer transition-colors ${
                    sel
                      ? 'bg-[#556D10] text-white'
                      : 'studio-elevated text-[var(--studio-ink)] hover:border-[#6E8B14]'
                  }`}
                >
                  {f.quotationNumber ?? f.flowCode} · {f.currentStage === 'QUOTATION' ? 'Abierta' : 'Cerrada'}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === 'CREATE' ? 'VIEW_EDIT' : 'CREATE')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{mode === 'CREATE' ? 'Ver Oferta Seleccionada' : 'Nueva Oferta'}</span>
          </button>
        </div>
      </section>

      {statusMsg && (
        <div className="rounded-[10px] bg-[#556D10]/15 border border-[#6E8B14] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#B42318] dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {mode === 'CREATE' && (
        <form
          onSubmit={handleCreateQuotation}
          className="studio-card rounded-[16px] p-5 space-y-4 border border-[#6E8B14]/40"
        >
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Crear Nueva Oferta de venta
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Socio de Negocio *
              </label>
              <select
                value={bpCode}
                onChange={(e) => setBpCode(e.target.value)}
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)]"
              >
                {state.customers.map((c) => (
                  <option key={c.bpCode} value={c.bpCode}>
                    {c.bpCode} · {c.bpName} ({c.taxId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Moneda y Tasa USD
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={currencyCode}
                  onChange={(e) =>
                    setCurrencyCode(e.target.value === 'USD' ? 'USD' : 'PYG')
                  }
                  className="w-full px-2 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-bold text-[var(--studio-ink)]"
                >
                  <option value="PYG">PYG</option>
                  <option value="USD">USD</option>
                </select>
                <input
                  type="number"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  className="w-full px-2 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Fecha Contabilización
              </label>
              <input
                type="date"
                value={postingDate}
                onChange={(e) => setPostingDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Observaciones
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[var(--studio-ink)]">
                Líneas de artículos (Discriminación IVA 10%, IVA 5% y Exento)
              </span>
              <button
                type="button"
                onClick={() =>
                  setDraftLines((prev) => [
                    ...prev,
                    { itemCode: state.items[0]?.itemCode ?? 'IND-001', quantity: '1' },
                  ])
                }
                className="text-[11.5px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
              >
                + Agregar línea
              </button>
            </div>
            {draftLines.map((dl, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={dl.itemCode}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, itemCode: e.target.value } : row
                      )
                    )
                  }
                  className="col-span-8 px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)]"
                >
                  {state.items.map((it) => (
                    <option key={it.itemCode} value={it.itemCode}>
                      {it.itemCode} — {it.name} (IVA {it.taxRatePct === 0 ? 'Exento' : `${it.taxRatePct}%`} · Disp: {it.qtyAvailable})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  value={dl.quantity}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, quantity: e.target.value } : row
                      )
                    )
                  }
                  className="col-span-3 px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-right text-[var(--studio-ink)]"
                />
                <button
                  type="button"
                  disabled={draftLines.length <= 1}
                  onClick={() =>
                    setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="Eliminar línea"
                  className="col-span-1 flex items-center justify-center p-2 rounded-[8px] studio-elevated text-[#B42318] disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="rounded-[12px] studio-elevated p-3.5 flex flex-wrap items-center justify-between gap-3 text-[12px]">
            <div className="flex flex-wrap items-center gap-4 font-mono">
              <span>Grav. 10%: <strong>{formatMoney(previewTotals.sub10, 'PYG')}</strong></span>
              <span>IVA 10%: <strong>{formatMoney(previewTotals.iva10, 'PYG')}</strong></span>
              <span>Grav. 5%: <strong>{formatMoney(previewTotals.sub5, 'PYG')}</strong></span>
              <span>IVA 5%: <strong>{formatMoney(previewTotals.iva5, 'PYG')}</strong></span>
              <span>Exento: <strong>{formatMoney(previewTotals.exento, 'PYG')}</strong></span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono font-bold text-[13.5px] text-[var(--studio-ink)]">
                Total: {formatMoney(previewTotals.totalPyg, 'PYG')}
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-[9px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Registrando...' : 'Crear Oferta de venta'}
              </button>
            </div>
          </div>
        </form>
      )}

      {mode !== 'CREATE' && (
        <MarketingDocumentLayout
          header={{
            objType: 23,
            title: 'Oferta de venta',
            seriesLabel: 'OF-2026',
            docNumFormatted: activeFlow?.quotationNumber ?? 'OF-PENDIENTE',
            status: isQuotationOpen ? 'Abierto' : 'Cerrado',
            bpCode: activeFlow?.bpCode ?? 'C-SUR-03',
            bpName: activeFlow?.bpName ?? 'Frigorífico Guaraní S.A.',
            contactName: 'Comercial B2B',
            bpRefNum: activeFlow ? `${activeFlow.bpDocType} ${activeFlow.bpTaxId}` : 'RUC 80061908-0',
            currency: cur,
            exchangeRate: activeFlow?.exchangeRate ?? '7550.00',
            postingDateIso: activeFlow?.quotationDate ?? '2026-11-20',
            dueDateIso: activeFlow?.quotationDate ?? '2026-11-20',
            taxDateIso: activeFlow?.quotationDate ?? '2026-11-20',
            branchName: 'Casa Matriz Asunción',
          }}
          mode={mode}
          onModeChange={setMode}
          onNavigateRecord={handleNavigateRecord}
          canNavigate={quotations.length > 1}
          lines={
            activeFlow
              ? mapLinesToDocumentView(activeFlow.lines, cur)
              : []
          }
          totals={{
            subtotalDoc: formatMoney(
              Number(activeFlow?.totalLc ?? 0) - taxTotal,
              'PYG'
            ),
            discountTotalDoc: '0 PYG',
            freightTotalDoc: '0 PYG',
            taxTotalDoc: formatMoney(taxTotal, 'PYG'),
            whtTotalDoc: '0 PYG',
            docTotalDoc: activeFlow
              ? formatMoney(
                  cur === 'USD' ? activeFlow.totalFc : activeFlow.totalLc,
                  cur
                )
              : '0 PYG',
            balanceDueDoc: formatMoney(activeFlow?.totalLc ?? 0, 'PYG'),
          }}
          relations={buildDocumentRelations(activeFlow)}
          onCopyTo={activeFlow ? () => void handleCopyToOrder() : undefined}
          copyToLabel={
            isQuotationOpen
              ? 'Copiar a Pedido de venta'
              : 'Ver Pedido vinculado'
          }
          onPrint={
            activeFlow
              ? () =>
                  triggerFileDownload(
                    documentDownloadUrl(activeFlow.flowId, 'QUOTATION')
                  )
              : undefined
          }
        />
      )}
    </div>
  );
}

// ============================================================================
// 2. PEDIDO DE CLIENTE / PEDIDO DE VENTA (/erp/sales/orders)
// ============================================================================

export function ErpSalesOrderScreen() {
  const {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    loadState,
    executeAction,
  } = useO2cWorkspaceData();

  const [mode, setMode] = useState<FormMode>('VIEW_EDIT');
  const [selectedFlowId, setSelectedFlowId] = useState<number | null>(null);
  const [showCopyFromPicker, setShowCopyFromPicker] = useState(false);

  useEffect(() => {
    const flowParam = Number(readQueryParam('flowId'));
    if (Number.isInteger(flowParam) && flowParam > 0) {
      setSelectedFlowId(flowParam);
    }
  }, []);

  const orders = useMemo(
    () =>
      state.flows
        .filter((f) => STAGE_ORDER[f.currentStage] >= 2)
        .sort((a, b) => {
          const aOpen = a.currentStage === 'ORDER' ? 0 : 1;
          const bOpen = b.currentStage === 'ORDER' ? 0 : 1;
          return aOpen - bOpen || b.flowId - a.flowId;
        }),
    [state.flows]
  );

  const openQuotations = useMemo(
    () => state.flows.filter((f) => f.currentStage === 'QUOTATION'),
    [state.flows]
  );

  const activeOrder: O2cFlow | null = useMemo(
    () =>
      orders.find((f) => f.flowId === selectedFlowId) ?? orders[0] ?? null,
    [orders, selectedFlowId]
  );

  const handleNavigate = (dir: RecordNavDirection) => {
    if (orders.length === 0 || !activeOrder) return;
    const idx = orders.findIndex((o) => o.flowId === activeOrder.flowId);
    let nextIdx = idx;
    if (dir === 'FIRST') nextIdx = 0;
    else if (dir === 'LAST') nextIdx = orders.length - 1;
    else if (dir === 'PREV') nextIdx = Math.max(0, idx - 1);
    else if (dir === 'NEXT') nextIdx = Math.min(orders.length - 1, idx + 1);
    setSelectedFlowId(orders[nextIdx].flowId);
  };

  const handleCopyFromQuotation = async (quotationFlowId: number) => {
    const res = await executeAction(
      {
        action: 'CONVERT_TO_ORDER',
        flowId: quotationFlowId,
        date: '2026-11-20',
      },
      'Pedido de venta creado desde Oferta. Inventario comprometido y tarea asignada a Logística.'
    );
    if (res.ok && res.flow) {
      setSelectedFlowId(res.flow.flowId);
      setShowCopyFromPicker(false);
      setMode('VIEW_EDIT');
    }
  };

  const handleCopyToDelivery = () => {
    if (!activeOrder) return;
    if (activeOrder.currentStage === 'ORDER') {
      navigateToRoute(`/erp/sales/deliveries?copyFromFlowId=${activeOrder.flowId}`);
    } else {
      navigateToRoute(`/erp/sales/deliveries?flowId=${activeOrder.flowId}`);
    }
  };

  const cur = activeOrder?.currencyCode ?? 'PYG';
  const taxTotal =
    Number(activeOrder?.iva10Lc ?? 0) + Number(activeOrder?.iva5Lc ?? 0);

  return (
    <div className="space-y-4">
      <section className="studio-card rounded-[14px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-[var(--studio-muted)]">
            <span>05. Ventas - Clientes</span>
            <span>/</span>
            <span className="font-bold text-[var(--studio-ink)]">Pedido de venta</span>
            <span>/</span>
            <Link
              href="/erp/inventory/items"
              className="text-[#495F08] dark:text-[#CBE766] font-semibold hover:underline"
            >
              Ver stock comprometido &rarr;
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {orders.map((ord) => {
              const sel = activeOrder?.flowId === ord.flowId;
              return (
                <button
                  key={ord.flowId}
                  type="button"
                  onClick={() => setSelectedFlowId(ord.flowId)}
                  className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-mono font-bold cursor-pointer transition-colors ${
                    sel
                      ? 'bg-[#556D10] text-white'
                      : 'studio-elevated text-[var(--studio-ink)] hover:border-[#6E8B14]'
                  }`}
                >
                  {ord.orderNumber ?? ord.flowCode} · {ord.currentStage === 'ORDER' ? 'Pend. Entrega' : 'Entregado'}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCopyFromPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold cursor-pointer"
          >
            <span>Copiar desde Oferta ({openQuotations.length})</span>
          </button>
        </div>
      </section>

      {showCopyFromPicker && (
        <section className="studio-card rounded-[14px] p-4 space-y-2.5 border border-[#6E8B14]/40">
          <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
            Seleccionar Oferta de venta abierta para copiar a Pedido (Compromete Inventario)
          </h3>
          {openQuotations.length === 0 ? (
            <div className="text-[12px] text-[var(--studio-body)] flex items-center justify-between gap-2">
              <span>No hay Ofertas abiertas pendientes de pedido en PostgreSQL.</span>
              <Link
                href="/erp/sales/quotations"
                className="font-bold text-[#495F08] dark:text-[#CBE766] hover:underline"
              >
                Ir a Oferta de venta &rarr;
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {openQuotations.map((q) => (
                <div
                  key={q.flowId}
                  className="rounded-[10px] studio-elevated p-3 flex items-center justify-between gap-3"
                >
                  <div className="text-[12px]">
                    <p className="font-mono font-bold text-[var(--studio-ink)]">
                      {q.quotationNumber} · {q.bpName}
                    </p>
                    <p className="text-[var(--studio-muted)]">
                      {formatMoney(q.currencyCode === 'USD' ? q.totalFc : q.totalLc, q.currencyCode)} · {q.lines.length} línea(s)
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCopyFromQuotation(q.flowId)}
                    className="px-3 py-1.5 rounded-[8px] bg-[#556D10] hover:bg-[#44580C] text-white text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Copiar a Pedido &rarr;
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {statusMsg && (
        <div className="rounded-[10px] bg-[#556D10]/15 border border-[#6E8B14] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#B42318] dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      <MarketingDocumentLayout
        header={{
          objType: 17,
          title: 'Pedido de venta',
          seriesLabel: 'PED-2026',
          docNumFormatted: activeOrder?.orderNumber ?? 'PED-NUEVO',
          status: activeOrder?.currentStage === 'ORDER' ? 'Abierto' : 'Cerrado',
          bpCode: activeOrder?.bpCode ?? 'C-SUR-01',
          bpName: activeOrder?.bpName ?? 'Agroindustrial Chaco S.A.',
          contactName: 'Comercial / Logística',
          bpRefNum: activeOrder ? `${activeOrder.bpDocType} ${activeOrder.bpTaxId}` : 'RUC 80045112-0',
          currency: cur,
          exchangeRate: activeOrder?.exchangeRate ?? '7550.00',
          postingDateIso: activeOrder?.orderDate ?? '2026-11-20',
          dueDateIso: activeOrder?.orderDate ?? '2026-11-20',
          taxDateIso: activeOrder?.orderDate ?? '2026-11-20',
          branchName: 'Casa Matriz Asunción',
        }}
        mode={mode}
        onModeChange={setMode}
        onNavigateRecord={handleNavigate}
        canNavigate={orders.length > 1}
        lines={activeOrder ? mapLinesToDocumentView(activeOrder.lines, cur) : []}
        totals={{
          subtotalDoc: formatMoney(
            Number(activeOrder?.totalLc ?? 0) - taxTotal,
            'PYG'
          ),
          discountTotalDoc: '0 PYG',
          freightTotalDoc: '0 PYG',
          taxTotalDoc: formatMoney(taxTotal, 'PYG'),
          whtTotalDoc: '0 PYG',
          docTotalDoc: activeOrder
            ? formatMoney(
                cur === 'USD' ? activeOrder.totalFc : activeOrder.totalLc,
                cur
              )
            : '0 PYG',
          balanceDueDoc: formatMoney(activeOrder?.totalLc ?? 0, 'PYG'),
        }}
        relations={buildDocumentRelations(activeOrder)}
        onCopyFrom={() => setShowCopyFromPicker(true)}
        onCopyTo={handleCopyToDelivery}
        copyToLabel={
          activeOrder && activeOrder.currentStage !== 'ORDER'
            ? 'Copiar a Entrega (Ver vinculada)'
            : 'Copiar a Entrega'
        }
        onPrint={
          activeOrder
            ? () =>
                triggerFileDownload(
                  documentDownloadUrl(activeOrder.flowId, 'ORDER')
                )
            : undefined
        }
      />
    </div>
  );
}

// ============================================================================
// 3. ENTREGA / REMISIÓN (/erp/sales/deliveries)
// ============================================================================

export function ErpSalesDeliveryScreen() {
  const {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    loadState,
    executeAction,
    simulateJournal,
  } = useO2cWorkspaceData();

  const [mode, setMode] = useState<FormMode>('VIEW_EDIT');
  const [selectedFlowId, setSelectedFlowId] = useState<number | null>(null);
  const [showCopyFromPicker, setShowCopyFromPicker] = useState(false);
  const [simPreview, setSimPreview] = useState<JournalPreviewData | null>(null);
  const [deliveryDate, setDeliveryDate] = useState('2026-11-20');

  useEffect(() => {
    const copyFrom = Number(readQueryParam('copyFromFlowId'));
    const flowParam = Number(readQueryParam('flowId'));
    if (Number.isInteger(copyFrom) && copyFrom > 0) {
      setSelectedFlowId(copyFrom);
    } else if (Number.isInteger(flowParam) && flowParam > 0) {
      setSelectedFlowId(flowParam);
    }
  }, []);

  const deliveriesAndSourceOrders = useMemo(
    () =>
      state.flows
        .filter((f) => STAGE_ORDER[f.currentStage] >= 2)
        .sort((a, b) => {
          const aDel = a.currentStage === 'DELIVERY' ? 0 : 1;
          const bDel = b.currentStage === 'DELIVERY' ? 0 : 1;
          return aDel - bDel || b.flowId - a.flowId;
        }),
    [state.flows]
  );

  const openOrders = useMemo(
    () => state.flows.filter((f) => f.currentStage === 'ORDER'),
    [state.flows]
  );

  const activeFlow: O2cFlow | null = useMemo(
    () =>
      deliveriesAndSourceOrders.find((f) => f.flowId === selectedFlowId) ??
      deliveriesAndSourceOrders.find((f) => STAGE_ORDER[f.currentStage] >= 3) ??
      deliveriesAndSourceOrders[0] ??
      null,
    [deliveriesAndSourceOrders, selectedFlowId]
  );

  const isPostedDelivery = Boolean(
    activeFlow && STAGE_ORDER[activeFlow.currentStage] >= 3
  );

  const handleOpenPreview = async () => {
    if (!activeFlow) return;
    const sim = await simulateJournal(activeFlow.flowId, 'DELIVERY', {
      date: deliveryDate,
    });
    if (sim) setSimPreview(sim);
  };

  const handlePostDelivery = async () => {
    if (!activeFlow) return;
    const res = await executeAction(
      {
        action: 'CREATE_DELIVERY',
        flowId: activeFlow.flowId,
        date: deliveryDate,
      },
      `Entrega contabilizada para ${activeFlow.orderNumber ?? activeFlow.flowCode}. Inventario descontado y asiento COGS registrado en Finanzas.`
    );
    if (res.ok && res.flow) {
      setSelectedFlowId(res.flow.flowId);
    }
  };

  const handleNavigate = (dir: RecordNavDirection) => {
    if (deliveriesAndSourceOrders.length === 0 || !activeFlow) return;
    const idx = deliveriesAndSourceOrders.findIndex(
      (d) => d.flowId === activeFlow.flowId
    );
    let nextIdx = idx;
    if (dir === 'FIRST') nextIdx = 0;
    else if (dir === 'LAST') nextIdx = deliveriesAndSourceOrders.length - 1;
    else if (dir === 'PREV') nextIdx = Math.max(0, idx - 1);
    else if (dir === 'NEXT')
      nextIdx = Math.min(deliveriesAndSourceOrders.length - 1, idx + 1);
    setSelectedFlowId(deliveriesAndSourceOrders[nextIdx].flowId);
  };

  const cur = activeFlow?.currencyCode ?? 'PYG';
  const taxTotal =
    Number(activeFlow?.iva10Lc ?? 0) + Number(activeFlow?.iva5Lc ?? 0);

  return (
    <div className="space-y-4">
      <section className="studio-card rounded-[14px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-[var(--studio-muted)]">
            <span>05. Ventas - Clientes</span>
            <span>/</span>
            <span className="font-bold text-[var(--studio-ink)]">Entrega / Nota de Remisión</span>
            {activeFlow?.deliveryJeTransId && (
              <>
                <span>·</span>
                <GoldenArrowLink
                  code={`JDT-${activeFlow.deliveryJeTransId}`}
                  label={`Asiento COGS #${activeFlow.deliveryJeTransId}`}
                  entityType="ACCOUNT"
                />
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {deliveriesAndSourceOrders.map((f) => {
              const sel = activeFlow?.flowId === f.flowId;
              const isOrderOnly = f.currentStage === 'ORDER';
              return (
                <button
                  key={f.flowId}
                  type="button"
                  onClick={() => setSelectedFlowId(f.flowId)}
                  className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-mono font-bold cursor-pointer transition-colors ${
                    sel
                      ? 'bg-[#556D10] text-white'
                      : 'studio-elevated text-[var(--studio-ink)] hover:border-[#6E8B14]'
                  }`}
                >
                  {isOrderOnly
                    ? `${f.orderNumber} (Borrador Entrega)`
                    : `${f.deliveryNumber} · ${f.currentStage === 'DELIVERY' ? 'Abierta' : 'Facturada'}`}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="date"
            value={deliveryDate}
            onChange={(e) => setDeliveryDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
          />
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCopyFromPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold cursor-pointer"
          >
            <span>Copiar desde Pedido ({openOrders.length})</span>
          </button>
        </div>
      </section>

      {showCopyFromPicker && (
        <section className="studio-card rounded-[14px] p-4 space-y-2.5 border border-[#6E8B14]/40">
          <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
            Seleccionar Pedido de venta abierto para preparar Entrega
          </h3>
          {openOrders.length === 0 ? (
            <p className="text-[12px] text-[var(--studio-body)]">
              Todos los Pedidos de venta ya fueron entregados. Creá un Pedido nuevo desde Oferta de venta.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {openOrders.map((ord) => (
                <div
                  key={ord.flowId}
                  className="rounded-[10px] studio-elevated p-3 flex items-center justify-between gap-3"
                >
                  <div className="text-[12px]">
                    <p className="font-mono font-bold text-[var(--studio-ink)]">
                      {ord.orderNumber} · {ord.bpName}
                    </p>
                    <p className="text-[var(--studio-muted)]">
                      COGS estimado: {formatMoney(ord.cogsTotalLc, 'PYG')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFlowId(ord.flowId);
                      setShowCopyFromPicker(false);
                    }}
                    className="px-3 py-1.5 rounded-[8px] bg-[#556D10] text-white text-[11.5px] font-bold cursor-pointer"
                  >
                    Cargar en Entrega &rarr;
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {statusMsg && (
        <div className="rounded-[10px] bg-[#556D10]/15 border border-[#6E8B14] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#B42318] dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      <MarketingDocumentLayout
        header={{
          objType: 15,
          title: 'Entrega',
          seriesLabel: 'REM-2026',
          docNumFormatted: isPostedDelivery
            ? activeFlow?.deliveryNumber ?? 'REM-POSTED'
            : `BORRADOR desde ${activeOrderLabel(activeFlow)}`,
          status:
            activeFlow?.currentStage === 'DELIVERY' || !isPostedDelivery
              ? 'Abierto'
              : 'Cerrado',
          bpCode: activeFlow?.bpCode ?? 'C-SUR-01',
          bpName: activeFlow?.bpName ?? 'Agroindustrial Chaco S.A.',
          contactName: 'Logística Villeta',
          bpRefNum: activeFlow ? `${activeFlow.bpDocType} ${activeFlow.bpTaxId}` : 'RUC 80045112-0',
          currency: cur,
          exchangeRate: activeFlow?.exchangeRate ?? '7550.00',
          postingDateIso: activeFlow?.deliveryDate ?? deliveryDate,
          dueDateIso: activeFlow?.deliveryDate ?? deliveryDate,
          taxDateIso: activeFlow?.deliveryDate ?? deliveryDate,
          branchName: 'Centro Logístico Villeta',
        }}
        mode={mode}
        onModeChange={setMode}
        onNavigateRecord={handleNavigate}
        canNavigate={deliveriesAndSourceOrders.length > 1}
        lines={activeFlow ? mapLinesToDocumentView(activeFlow.lines, cur) : []}
        totals={{
          subtotalDoc: formatMoney(
            Number(activeFlow?.totalLc ?? 0) - taxTotal,
            'PYG'
          ),
          discountTotalDoc: '0 PYG',
          freightTotalDoc: '0 PYG',
          taxTotalDoc: formatMoney(taxTotal, 'PYG'),
          whtTotalDoc: '0 PYG',
          docTotalDoc: activeFlow
            ? formatMoney(
                cur === 'USD' ? activeFlow.totalFc : activeFlow.totalLc,
                cur
              )
            : '0 PYG',
          balanceDueDoc: formatMoney(activeFlow?.cogsTotalLc ?? 0, 'PYG'),
        }}
        journalPreview={simPreview}
        onOpenJournalPreview={() => void handleOpenPreview()}
        relations={buildDocumentRelations(activeFlow)}
        onCopyFrom={() => setShowCopyFromPicker(true)}
        onCopyTo={
          isPostedDelivery && activeFlow
            ? () => {
                if (activeFlow.currentStage === 'DELIVERY') {
                  navigateToRoute(`/erp/sales/invoices?copyFromFlowId=${activeFlow.flowId}`);
                } else {
                  navigateToRoute(`/erp/sales/invoices?flowId=${activeFlow.flowId}`);
                }
              }
            : undefined
        }
        copyToLabel={
          activeFlow && activeFlow.currentStage !== 'DELIVERY'
            ? 'Copiar a Factura (Ver emitida)'
            : 'Copiar a Factura de clientes'
        }
        onPrint={
          isPostedDelivery && activeFlow
            ? () =>
                triggerFileDownload(
                  documentDownloadUrl(activeFlow.flowId, 'DELIVERY')
                )
            : undefined
        }
        extraFooterActions={
          activeFlow && !isPostedDelivery ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handlePostDelivery()}
              className="px-4 py-1.5 rounded-[8px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span>{submitting ? 'Contabilizando...' : 'Contabilizar Entrega (COGS)'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : undefined
        }
      />
    </div>
  );
}

function activeOrderLabel(flow: O2cFlow | null): string {
  return flow?.orderNumber ?? flow?.flowCode ?? 'PED-PENDIENTE';
}

// ============================================================================
// 4. FACTURA DE CLIENTES / DE SIFEN KUDE + XML (/erp/sales/invoices)
// ============================================================================

export function ErpSalesInvoiceScreen() {
  const {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    loadState,
    executeAction,
    simulateJournal,
  } = useO2cWorkspaceData();

  const [mode, setMode] = useState<FormMode>('VIEW_EDIT');
  const [selectedFlowId, setSelectedFlowId] = useState<number | null>(null);
  const [showCopyFromPicker, setShowCopyFromPicker] = useState(false);
  const [simPreview, setSimPreview] = useState<JournalPreviewData | null>(null);
  const [invoiceDate, setInvoiceDate] = useState('2026-11-20');

  useEffect(() => {
    const copyFrom = Number(readQueryParam('copyFromFlowId'));
    const flowParam = Number(readQueryParam('flowId'));
    if (Number.isInteger(copyFrom) && copyFrom > 0) {
      setSelectedFlowId(copyFrom);
    } else if (Number.isInteger(flowParam) && flowParam > 0) {
      setSelectedFlowId(flowParam);
    }
  }, []);

  const invoiceEligibleFlows = useMemo(
    () =>
      state.flows
        .filter((f) => STAGE_ORDER[f.currentStage] >= 3)
        .sort((a, b) => {
          const aDel = a.currentStage === 'DELIVERY' ? 0 : 1;
          const bDel = b.currentStage === 'DELIVERY' ? 0 : 1;
          return aDel - bDel || b.flowId - a.flowId;
        }),
    [state.flows]
  );

  const openDeliveries = useMemo(
    () => state.flows.filter((f) => f.currentStage === 'DELIVERY'),
    [state.flows]
  );

  const activeFlow: O2cFlow | null = useMemo(
    () =>
      invoiceEligibleFlows.find((f) => f.flowId === selectedFlowId) ??
      invoiceEligibleFlows.find((f) => STAGE_ORDER[f.currentStage] >= 4) ??
      invoiceEligibleFlows[0] ??
      null,
    [invoiceEligibleFlows, selectedFlowId]
  );

  const isPostedInvoice = Boolean(
    activeFlow && STAGE_ORDER[activeFlow.currentStage] >= 4
  );

  const handleOpenPreview = async () => {
    if (!activeFlow) return;
    const sim = await simulateJournal(activeFlow.flowId, 'INVOICE', {
      date: invoiceDate,
    });
    if (sim) {
      setSimPreview(sim);
    }
  };

  const handlePostInvoice = async () => {
    if (!activeFlow) return;
    const res = await executeAction(
      {
        action: 'CREATE_INVOICE',
        flowId: activeFlow.flowId,
        date: invoiceDate,
      },
      'Factura Electrónica emitida con CDC de 44 dígitos, XML DE y asiento contable en Finanzas.'
    );
    if (res.ok && res.flow) {
      setSelectedFlowId(res.flow.flowId);
    }
  };

  const handleNavigate = (dir: RecordNavDirection) => {
    if (invoiceEligibleFlows.length === 0 || !activeFlow) return;
    const idx = invoiceEligibleFlows.findIndex(
      (f) => f.flowId === activeFlow.flowId
    );
    let nextIdx = idx;
    if (dir === 'FIRST') nextIdx = 0;
    else if (dir === 'LAST') nextIdx = invoiceEligibleFlows.length - 1;
    else if (dir === 'PREV') nextIdx = Math.max(0, idx - 1);
    else if (dir === 'NEXT')
      nextIdx = Math.min(invoiceEligibleFlows.length - 1, idx + 1);
    setSelectedFlowId(invoiceEligibleFlows[nextIdx].flowId);
  };

  const cur = activeFlow?.currencyCode ?? 'PYG';
  const taxTotal =
    Number(activeFlow?.iva10Lc ?? 0) + Number(activeFlow?.iva5Lc ?? 0);

  return (
    <div className="space-y-4">
      <section className="studio-card rounded-[14px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-[var(--studio-muted)]">
            <span>05. Ventas - Clientes</span>
            <span>/</span>
            <span className="font-bold text-[var(--studio-ink)]">Factura de clientes</span>
            <span>·</span>
            <span className="font-mono text-[11px]">
              Timbrado {state.company.timbradoNumber} · Modo {state.company.fiscalMode}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {invoiceEligibleFlows.map((f) => {
              const sel = activeFlow?.flowId === f.flowId;
              const isDraftInv = f.currentStage === 'DELIVERY';
              return (
                <button
                  key={f.flowId}
                  type="button"
                  onClick={() => setSelectedFlowId(f.flowId)}
                  className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-mono font-bold cursor-pointer transition-colors ${
                    sel
                      ? 'bg-[#556D10] text-white'
                      : 'studio-elevated text-[var(--studio-ink)] hover:border-[#6E8B14]'
                  }`}
                >
                  {isDraftInv
                    ? `${f.deliveryNumber} (Lista p/ Facturar)`
                    : `${f.invoiceNumber} · ${f.currentStage === 'PAID' ? 'Cobrada' : 'Abierta'}`}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="date"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
          />
          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCopyFromPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold cursor-pointer"
          >
            <span>Copiar desde Entrega ({openDeliveries.length})</span>
          </button>
          <Link
            href="/erp/sales/reports"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[12px] font-bold text-[var(--studio-ink)]"
          >
            <span>Libro IVA Ventas RG 90 &rarr;</span>
          </Link>
        </div>
      </section>

      {showCopyFromPicker && (
        <section className="studio-card rounded-[14px] p-4 space-y-2.5 border border-[#6E8B14]/40">
          <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
            Seleccionar Entrega abierta para emitir Factura de clientes
          </h3>
          {openDeliveries.length === 0 ? (
            <p className="text-[12px] text-[var(--studio-body)]">
              No hay Entregas pendientes de facturación. Contabilizá primero una Entrega desde Pedidos.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {openDeliveries.map((del) => (
                <div
                  key={del.flowId}
                  className="rounded-[10px] studio-elevated p-3 flex items-center justify-between gap-3"
                >
                  <div className="text-[12px]">
                    <p className="font-mono font-bold text-[var(--studio-ink)]">
                      {del.deliveryNumber} · {del.bpName}
                    </p>
                    <p className="text-[var(--studio-muted)]">
                      {formatMoney(del.currencyCode === 'USD' ? del.totalFc : del.totalLc, del.currencyCode)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFlowId(del.flowId);
                      setShowCopyFromPicker(false);
                    }}
                    className="px-3 py-1.5 rounded-[8px] bg-[#556D10] text-white text-[11.5px] font-bold cursor-pointer"
                  >
                    Preparar Factura &rarr;
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {statusMsg && (
        <div className="rounded-[10px] bg-[#556D10]/15 border border-[#6E8B14] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#B42318] dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      <MarketingDocumentLayout
        header={{
          objType: 13,
          title: 'Factura de clientes',
          seriesLabel: '001-001',
          docNumFormatted: isPostedInvoice
            ? activeFlow?.invoiceNumber ?? '001-001-0004600'
            : `BORRADOR desde ${activeFlow?.deliveryNumber ?? 'REM-PENDIENTE'}`,
          status:
            activeFlow?.currentStage === 'INVOICE' || !isPostedInvoice
              ? 'Abierto'
              : 'Cerrado',
          bpCode: activeFlow?.bpCode ?? 'C-SUR-02',
          bpName: activeFlow?.bpName ?? 'Constructora Del Este S.R.L.',
          contactName: 'Facturación DNIT PY',
          bpRefNum: activeFlow ? `${activeFlow.bpDocType} ${activeFlow.bpTaxId}` : 'RUC 80078341-7',
          currency: cur,
          exchangeRate: activeFlow?.exchangeRate ?? '7550.00',
          postingDateIso: activeFlow?.invoiceDate ?? invoiceDate,
          dueDateIso: activeFlow?.invoiceDate ?? invoiceDate,
          taxDateIso: activeFlow?.invoiceDate ?? invoiceDate,
          branchName: 'Casa Matriz Asunción',
        }}
        mode={mode}
        onModeChange={setMode}
        onNavigateRecord={handleNavigate}
        canNavigate={invoiceEligibleFlows.length > 1}
        lines={activeFlow ? mapLinesToDocumentView(activeFlow.lines, cur) : []}
        controlAccountCode="1.1.02.001"
        totals={{
          subtotalDoc: formatMoney(
            Number(activeFlow?.totalLc ?? 0) - taxTotal,
            'PYG'
          ),
          discountTotalDoc: '0 PYG',
          freightTotalDoc: '0 PYG',
          taxTotalDoc: formatMoney(taxTotal, 'PYG'),
          whtTotalDoc: '0 PYG',
          docTotalDoc: activeFlow
            ? formatMoney(
                cur === 'USD' ? activeFlow.totalFc : activeFlow.totalLc,
                cur
              )
            : '0 PYG',
          balanceDueDoc:
            activeFlow?.currentStage === 'PAID'
              ? '0 PYG'
              : formatMoney(activeFlow?.totalLc ?? 0, 'PYG'),
        }}
        journalPreview={simPreview}
        onOpenJournalPreview={() => void handleOpenPreview()}
        relations={buildDocumentRelations(activeFlow)}
        onCopyFrom={() => setShowCopyFromPicker(true)}
        onCopyTo={
          isPostedInvoice && activeFlow
            ? () =>
                navigateToRoute(
                  `/erp/banking/incoming-payments?flowId=${activeFlow.flowId}`
                )
            : undefined
        }
        copyToLabel={
          activeFlow && activeFlow.currentStage !== 'INVOICE'
            ? 'Copiar a Pago (Ver cobro)'
            : 'Copiar a Pago recibido'
        }
        onPrint={
          isPostedInvoice && activeFlow
            ? () =>
                triggerFileDownload(
                  documentDownloadUrl(activeFlow.flowId, 'KUDE')
                )
            : undefined
        }
        customContentPanel={
          activeFlow ? (
            <div className="rounded-[12px] studio-elevated p-3.5 space-y-2 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 font-mono">
                  <span>Grav. 10%: <strong>{formatMoney(activeFlow.gravado10Lc, 'PYG')}</strong></span>
                  <span>IVA 10%: <strong>{formatMoney(activeFlow.iva10Lc, 'PYG')}</strong></span>
                  <span>Grav. 5%: <strong>{formatMoney(activeFlow.gravado5Lc, 'PYG')}</strong></span>
                  <span>IVA 5%: <strong>{formatMoney(activeFlow.iva5Lc, 'PYG')}</strong></span>
                  <span>Exento: <strong>{formatMoney(activeFlow.exentoLc, 'PYG')}</strong></span>
                </div>
                {activeFlow.invoiceJeTransId && (
                  <GoldenArrowLink
                    code={`JDT-${activeFlow.invoiceJeTransId}`}
                    label={`Asiento S03 #${activeFlow.invoiceJeTransId}`}
                    entityType="ACCOUNT"
                  />
                )}
              </div>
              {activeFlow.cdc44 && (
                <div className="pt-1.5 border-t border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="text-[var(--studio-body)] break-all">
                    CDC (44): <strong className="text-[var(--studio-ink)]">{activeFlow.cdc44}</strong>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#556D10] text-white font-bold">
                    {activeFlow.fiscalStatus}
                  </span>
                </div>
              )}
            </div>
          ) : null
        }
        extraFooterActions={
          activeFlow ? (
            <>
              {!isPostedInvoice && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handlePostInvoice()}
                  className="px-4 py-1.5 rounded-[8px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {submitting
                      ? 'Emitiendo DE...'
                      : 'Emitir Factura de clientes (DE + KuDE)'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {isPostedInvoice && (
                <>
                  <a
                    href={documentDownloadUrl(activeFlow.flowId, 'KUDE')}
                    download
                    className="px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar KuDE (PDF)</span>
                  </a>
                  <a
                    href={documentDownloadUrl(activeFlow.flowId, 'XML')}
                    download
                    className="px-3 py-1.5 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    <span>Descargar XML DE</span>
                  </a>
                </>
              )}
            </>
          ) : undefined
        }
      />
    </div>
  );
}
