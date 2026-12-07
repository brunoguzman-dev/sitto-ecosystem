'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  Landmark,
  RefreshCw,
  Scale,
} from 'lucide-react';
import {
  GoldenArrowLink,
  JournalPreviewModal,
  type JournalPreviewData,
} from '@/components/erp/core';
import {
  documentDownloadUrl,
  formatMoney,
  useO2cWorkspaceData,
  type O2cFlow,
} from './o2c-client';

function readFlowParam(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = Number(new URLSearchParams(window.location.search).get('flowId'));
  return Number.isInteger(raw) && raw > 0 ? raw : null;
}

// ============================================================================
// 5. PAGOS RECIBIDOS (/erp/banking/incoming-payments)
// ============================================================================

export function ErpIncomingPaymentScreen() {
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

  const [selectedFlowId, setSelectedFlowId] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('TRANSFERENCIA_SIPAP');
  const [paymentDate, setPaymentDate] = useState('2026-11-20');
  const [simPreview, setSimPreview] = useState<JournalPreviewData | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    const id = readFlowParam();
    if (id) setSelectedFlowId(id);
  }, []);

  const invoicedAndPaid = useMemo(
    () =>
      state.flows
        .filter((f) => f.currentStage === 'INVOICE' || f.currentStage === 'PAID')
        .sort((a, b) => {
          const aPend = a.currentStage === 'INVOICE' ? 0 : 1;
          const bPend = b.currentStage === 'INVOICE' ? 0 : 1;
          return aPend - bPend || b.flowId - a.flowId;
        }),
    [state.flows]
  );

  const activeFlow: O2cFlow | null = useMemo(
    () =>
      invoicedAndPaid.find((f) => f.flowId === selectedFlowId) ??
      invoicedAndPaid.find((f) => f.currentStage === 'INVOICE') ??
      invoicedAndPaid[0] ??
      null,
    [invoicedAndPaid, selectedFlowId]
  );

  const handleSimulatePayment = async () => {
    if (!activeFlow) return;
    const sim = await simulateJournal(activeFlow.flowId, 'PAID', {
      date: paymentDate,
      paymentMethod,
    });
    if (sim) {
      setSimPreview(sim);
      setPreviewOpen(true);
    }
  };

  const handleRecordPayment = async () => {
    if (!activeFlow) return;
    await executeAction(
      {
        action: 'RECORD_PAYMENT',
        flowId: activeFlow.flowId,
        date: paymentDate,
        paymentMethod,
      },
      `Pago recibido registrado para factura ${activeFlow.invoiceNumber}. Saldo deudor cancelado y asiento contabilizado.`
    );
  };

  return (
    <div className="space-y-5">
      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[12px] text-[var(--studio-muted)]">
              <span>08. Gestión de Bancos</span>
              <span>/</span>
              <span className="font-bold text-[var(--studio-ink)]">Pagos recibidos</span>
              <span>·</span>
              <span>ObjType #24</span>
            </div>
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[var(--studio-ink)]">
              Pagos recibidos — Cobranza de Facturas de Clientes
            </h1>
            <p className="text-[12.5px] text-[var(--studio-body)]">
              Acreditación bancaria automática sobre Cuenta Control Clientes (1.1.02.001) en PYG (Banco Itaú 1.1.01.001) o USD (Banco Continental 1.1.01.002).
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadState()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>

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
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Lista de facturas abiertas + recibos */}
        <section className="lg:col-span-5 studio-card rounded-[16px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
              <Landmark className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
              <span>Facturas emitidas ({invoicedAndPaid.length})</span>
            </h2>
          </div>
          <div className="space-y-2">
            {invoicedAndPaid.map((f) => {
              const sel = activeFlow?.flowId === f.flowId;
              const isPaid = f.currentStage === 'PAID';
              return (
                <button
                  key={f.flowId}
                  type="button"
                  onClick={() => setSelectedFlowId(f.flowId)}
                  className={`w-full text-left p-3 rounded-[11px] border transition-colors cursor-pointer space-y-1 ${
                    sel
                      ? 'border-[#6E8B14] bg-[#556D10]/10'
                      : 'border-[var(--studio-border)] studio-elevated hover:border-[#6E8B14]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] font-bold text-[var(--studio-ink)]">
                      {f.invoiceNumber}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-[5px] text-[10px] font-bold ${
                        isPaid
                          ? 'bg-[#556D10] text-white'
                          : 'bg-amber-500/15 text-[#B45309] dark:text-amber-300 border border-amber-500/35'
                      }`}
                    >
                      {isPaid ? `Cobrada (${f.paymentNumber})` : 'Pendiente cobro'}
                    </span>
                  </div>
                  <p className="text-[12px] font-semibold text-[var(--studio-ink)] truncate">
                    {f.bpName}
                  </p>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[var(--studio-muted)]">
                    <span>{f.bpDocType} {f.bpTaxId}</span>
                    <span className="font-bold text-[var(--studio-ink)]">
                      {formatMoney(f.currencyCode === 'USD' ? f.totalFc : f.totalLc, f.currencyCode)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Detalle del Pago Recibido */}
        <section className="lg:col-span-7 studio-card rounded-[16px] p-5 space-y-4">
          {!activeFlow ? (
            <p className="text-[13px] text-[var(--studio-muted)]">
              No hay facturas emitidas disponibles para cobranza. Emití primero una Factura de clientes.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--studio-border)] pb-3">
                <div>
                  <span className="text-[11px] font-mono text-[var(--studio-muted)] uppercase">
                    Comprobante de Ingreso · {activeFlow.flowCode}
                  </span>
                  <h2 className="text-[17px] font-bold text-[var(--studio-ink)]">
                    {activeFlow.bpName} · Factura {activeFlow.invoiceNumber}
                  </h2>
                  <p className="text-[12px] font-mono text-[var(--studio-body)]">
                    {activeFlow.bpDocType} {activeFlow.bpTaxId} · Moneda {activeFlow.currencyCode} (Tasa {activeFlow.exchangeRate})
                  </p>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[16px] font-bold text-[var(--studio-ink)]">
                    {formatMoney(
                      activeFlow.currencyCode === 'USD'
                        ? activeFlow.totalFc
                        : activeFlow.totalLc,
                      activeFlow.currencyCode
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--studio-muted)]">
                    Equiv.: {formatMoney(activeFlow.totalLc, 'PYG')}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px]">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Medio de Pago
                  </label>
                  <select
                    value={activeFlow.paymentMethod ?? paymentMethod}
                    disabled={activeFlow.currentStage === 'PAID'}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] font-semibold text-[var(--studio-ink)] disabled:opacity-70"
                  >
                    <option value="TRANSFERENCIA_SIPAP">TRANSFERENCIA SIPAP</option>
                    <option value="CHEQUE_DEL_DIA">CHEQUE AL DÍA</option>
                    <option value="EFECTIVO_CAJA">EFECTIVO CAJA</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Fecha de Acreditación
                  </label>
                  <input
                    type="date"
                    value={activeFlow.paymentDate ?? paymentDate}
                    disabled={activeFlow.currentStage === 'PAID'}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] font-mono text-[var(--studio-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                    Cuenta Bancaria Destino
                  </label>
                  <div className="px-3 py-2 rounded-[8px] studio-elevated font-mono font-semibold text-[var(--studio-ink)]">
                    {activeFlow.paymentAccountCode ??
                      (activeFlow.currencyCode === 'USD'
                        ? '1.1.01.002 · Banco Continental USD'
                        : '1.1.01.001 · Banco Itaú PYG')}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--studio-border)]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSimulatePayment()}
                    className="px-3 py-1.5 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Scale className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                    <span>Vista previa de asiento</span>
                  </button>

                  {activeFlow.paymentJeTransId && (
                    <GoldenArrowLink
                      code={`JDT-${activeFlow.paymentJeTransId}`}
                      label={`Asiento Pago #${activeFlow.paymentJeTransId}`}
                      entityType="ACCOUNT"
                    />
                  )}
                </div>

                {activeFlow.currentStage === 'INVOICE' ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleRecordPayment()}
                    className="px-4 py-2 rounded-[9px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? 'Contabilizando...' : 'Registrar Pago Recibido'}
                  </button>
                ) : (
                  <a
                    href={documentDownloadUrl(activeFlow.flowId, 'RECEIPT')}
                    download
                    className="px-4 py-2 rounded-[9px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar Recibo de Pago (PDF)</span>
                  </a>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <JournalPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Vista previa de asiento — Pago Recibido"
        preview={simPreview}
      />
    </div>
  );
}

// ============================================================================
// 6. INFORMES DE VENTAS / LIBRO IVA VENTAS RG 90 (/erp/sales/reports)
// ============================================================================

export function ErpSalesReportsScreen() {
  const { state, loading, loadState } = useO2cWorkspaceData();

  const invoicedFlows = useMemo(
    () => state.flows.filter((f) => Boolean(f.invoiceNumber && f.cdc44)),
    [state.flows]
  );

  const summary = useMemo(() => {
    return invoicedFlows.reduce(
      (acc, f) => ({
        grav10: acc.grav10 + Number(f.gravado10Lc),
        iva10: acc.iva10 + Number(f.iva10Lc),
        grav5: acc.grav5 + Number(f.gravado5Lc),
        iva5: acc.iva5 + Number(f.iva5Lc),
        exento: acc.exento + Number(f.exentoLc),
        total: acc.total + Number(f.totalLc),
      }),
      { grav10: 0, iva10: 0, grav5: 0, iva5: 0, exento: 0, total: 0 }
    );
  }, [invoicedFlows]);

  return (
    <div className="space-y-5">
      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[12px] text-[var(--studio-muted)]">
              <span>05. Ventas - Clientes</span>
              <span>/</span>
              <span className="font-bold text-[var(--studio-ink)]">
                Informes de ventas · Libro IVA Ventas (RG 90 DNIT)
              </span>
            </div>
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[var(--studio-ink)]">
              Libro IVA Ventas — Resolución General N° 90 (Paraguay)
            </h1>
            <p className="text-[12.5px] text-[var(--studio-body)]">
              Emisor <strong className="text-[var(--studio-ink)]">{state.company.legalName}</strong> · RUC{' '}
              <span className="font-mono font-bold">{state.company.taxId}</span> · Timbrado{' '}
              <span className="font-mono font-bold">{state.company.timbradoNumber}</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadState()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
            <a
              href="/api/v1/finance/demo-o2c/rg90?format=CSV"
              download
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Exportar RG 90 (CSV)</span>
            </a>
            <a
              href="/api/v1/finance/demo-o2c/rg90?format=JSON"
              download
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[12px] font-bold text-[var(--studio-ink)]"
            >
              <FileCode2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
              <span>Exportar RG 90 (JSON)</span>
            </a>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-[12px]">
          {[
            { label: 'Gravado 10%', value: formatMoney(summary.grav10, 'PYG') },
            { label: 'IVA Débito 10%', value: formatMoney(summary.iva10, 'PYG') },
            { label: 'Gravado 5%', value: formatMoney(summary.grav5, 'PYG') },
            { label: 'IVA Débito 5%', value: formatMoney(summary.iva5, 'PYG') },
            { label: 'Exento', value: formatMoney(summary.exento, 'PYG') },
            { label: 'Total Ventas PYG', value: formatMoney(summary.total, 'PYG') },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-[12px] studio-elevated p-3 space-y-1">
              <span className="text-[11px] text-[var(--studio-muted)] block">{kpi.label}</span>
              <span className="font-mono font-bold text-[13px] text-[var(--studio-ink)] tabular-nums">
                {kpi.value}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="studio-card rounded-[16px] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14.5px] font-bold text-[var(--studio-ink)]">
            Registro de Comprobantes Electrónicos Emitidos ({invoicedFlows.length})
          </h2>
          <Link
            href="/erp/sales/invoices"
            className="text-[12px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline"
          >
            Ir a Factura de clientes &rarr;
          </Link>
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)]">
          <table className="w-full text-left border-collapse text-[11.5px]">
            <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Comprobante</th>
                <th className="px-3 py-2 font-semibold">Fecha</th>
                <th className="px-3 py-2 font-semibold">Receptor / RUC-CI</th>
                <th className="px-3 py-2 font-semibold">CDC (44 dígitos)</th>
                <th className="px-3 py-2 font-semibold text-right">Grav. 10%</th>
                <th className="px-3 py-2 font-semibold text-right">IVA 10%</th>
                <th className="px-3 py-2 font-semibold text-right">Grav. 5% + IVA</th>
                <th className="px-3 py-2 font-semibold text-right">Exento</th>
                <th className="px-3 py-2 font-semibold text-right">Total PYG</th>
                <th className="px-3 py-2 font-semibold">Estado</th>
                <th className="px-3 py-2 font-semibold text-right">DE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]">
              {invoicedFlows.map((f) => (
                <tr key={f.flowId} className="hover:bg-[var(--studio-elevated)]/60">
                  <td className="px-3 py-2.5 font-mono font-bold text-[var(--studio-ink)]">
                    <Link href={`/erp/sales/invoices?flowId=${f.flowId}`} className="hover:underline">
                      {f.invoiceNumber}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 font-mono">{f.invoiceDate}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[var(--studio-ink)]">{f.bpName}</div>
                    <div className="font-mono text-[10.5px] text-[var(--studio-muted)]">
                      {f.bpDocType} {f.bpTaxId}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[10.5px] text-[var(--studio-body)]">
                    {f.cdc44}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-right tabular-nums">
                    {formatMoney(f.gravado10Lc, 'PYG')}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-right tabular-nums">
                    {formatMoney(f.iva10Lc, 'PYG')}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-right tabular-nums">
                    {formatMoney(Number(f.gravado5Lc) + Number(f.iva5Lc), 'PYG')}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-right tabular-nums">
                    {formatMoney(f.exentoLc, 'PYG')}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold text-right tabular-nums text-[var(--studio-ink)]">
                    {formatMoney(f.totalLc, 'PYG')}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="px-2 py-0.5 rounded-[5px] bg-[#556D10]/15 text-[#495F08] dark:text-[#CBE766] font-bold text-[10.5px]">
                      {f.currentStage === 'PAID' ? 'Cobrada' : 'Emitida'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono space-x-2">
                    <a
                      href={documentDownloadUrl(f.flowId, 'KUDE')}
                      download
                      className="text-[#495F08] dark:text-[#CBE766] font-bold hover:underline"
                    >
                      KuDE
                    </a>
                    <a
                      href={documentDownloadUrl(f.flowId, 'XML')}
                      download
                      className="text-[var(--studio-ink)] font-bold hover:underline"
                    >
                      XML
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
