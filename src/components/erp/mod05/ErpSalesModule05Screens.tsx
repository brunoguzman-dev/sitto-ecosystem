'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Play, PlusCircle, Printer, RefreshCw, Wand2 } from 'lucide-react';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { ErpPrintableDocumentModal, type PrintableDocumentTotals } from '@/components/erp/core';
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
            Operaciones Rápidas Order-to-Cash (PostgreSQL Real)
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
  const [bpCode, setBpCode] = useState('CF-0001');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('3500000');
  const [withoutQty, setWithoutQty] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [printDoc, setPrintDoc] = useState<SalesDocHeaderSummaryDto | null>(null);
  const isPrintableInvoice =
    defaultPayloadMode === 'INVOICE' || defaultPayloadMode === 'RESERVE_INVOICE';

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [r, compRes] = await Promise.all([
        mod05FetchJson<{ items: SalesDocHeaderSummaryDto[] }>(endpoint),
        isPrintableInvoice
          ? mod05FetchJson<{ company?: Mod01CompanyDto | null }>('/api/v1/admin/company-settings').catch(
              () => ({ company: null })
            )
          : Promise.resolve({ company: null }),
      ]);
      setItems(r.items ?? []);
      if (compRes.company) setCompany(compRes.company);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando documentos');
    }
  }, [endpoint, isPrintableInvoice]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const today = new Date().toISOString().slice(0, 10);
      const payload: Record<string, unknown> = {
        bpCode,
        postingDate: today,
        lines: [
          {
            itemCode,
            quantity,
            unitPrice,
            withoutQtyPosting: withoutQty,
          },
        ],
      };
      if (defaultPayloadMode === 'DP_REQUEST') payload.dpType = 'REQUEST';
      if (defaultPayloadMode === 'DP_INVOICE') payload.dpType = 'INVOICE';
      if (defaultPayloadMode === 'RESERVE_INVOICE') payload.isReserveInvoice = true;

      const res = await mod05FetchJson<{ item: SalesDocHeaderSummaryDto }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setOk(`Documento #${res.item.docNum} registrado con estado ${res.item.docStatus}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error creando documento');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div>
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">{title}</h2>
        <p className="text-[12px] text-[var(--studio-muted)]">{subtitle}</p>
      </div>
      <Mod05Notice error={err} ok={ok} />

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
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
          <input className={MOD05_INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio Unit.</label>
          <input className={MOD05_INPUT} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
        </div>
        <div className="flex items-center gap-2">
          {defaultPayloadMode === 'CREDIT_MEMO' && (
            <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--studio-ink)]">
              <input
                type="checkbox"
                checked={withoutQty}
                onChange={(e) => setWithoutQty(e.target.checked)}
              />
              <span>Sin Stock</span>
            </label>
          )}
          <button type="submit" className={MOD05_BTN_PRIMARY}>
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Contabilizar</span>
          </button>
        </div>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nro</th>
              <th className="py-2 pr-3">Cliente</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 pr-3 text-right">Total LC</th>
              {isPrintableInvoice && <th className="py-2 text-right">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={`${d.objType}-${d.docEntry}`} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">#{d.docNum}</td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{d.bpCode} — {d.bpName}</td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">{d.postingDate}</td>
                <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{d.docStatus}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">{fmtMod05Num(d.docTotalLc)}</td>
                {isPrintableInvoice && (
                  <td className="py-2 text-right">
                    <div className="inline-flex items-center gap-1.5 justify-end">
                      {d.docStatus === 'OPEN' && Number(d.openAmountLc ?? d.docTotalLc) > 0 && (
                        <Link
                          href={`/erp/banking/incoming-payments?invoiceDocEntry=${d.docEntry}&bpCode=${encodeURIComponent(d.bpCode)}&amount=${Math.round(Number(d.openAmountLc ?? d.docTotalLc))}`}
                          className={MOD05_BTN_PRIMARY}
                        >
                          <span>Cobrar</span>
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => setPrintDoc(d)}
                        className={MOD05_BTN_SECONDARY}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimir</span>
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
        Factura de Clientes + Pago Atómico (POS / Mostrador)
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
            Asistente de Generación Masiva de Documentos (SAVEPOINT por Cliente)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            {deliveries.length} entregas abiertas elegibles para consolidación a Factura por Cliente.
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
            Informes Comerciales y Libro IVA Ventas (PostgreSQL)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Consultas en tiempo real sobre documentos comerciales contabilizados del ciclo Order-to-Cash.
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
            subtitle="Propuestas comerciales preliminares sin compromiso de inventario ni contabilización."
            endpoint="/api/v1/sales/quotations"
            defaultPayloadMode="QUOTATION"
          />
        );
      case '/erp/sales/orders':
        return (
          <GenericSalesDocScreen
            title="Pedidos de Clientes"
            subtitle="Compromiso comercial con verificación de stock disponible para despacho."
            endpoint="/api/v1/sales/orders"
            defaultPayloadMode="ORDER"
          />
        );
      case '/erp/sales/deliveries':
        return (
          <GenericSalesDocScreen
            title="Entregas / Remisiones"
            subtitle="Salida física de almacén con contabilización automática de costo de mercaderías."
            endpoint="/api/v1/sales/deliveries"
            defaultPayloadMode="DELIVERY"
          />
        );
      case '/erp/sales/return-requests':
        return (
          <GenericSalesDocScreen
            title="Solicitudes de Devolución"
            subtitle="Autorizaciones previas de devolución de clientes sin afectación de stock ni libro mayor."
            endpoint="/api/v1/sales/return-requests"
            defaultPayloadMode="RETURN_REQUEST"
          />
        );
      case '/erp/sales/returns':
        return (
          <GenericSalesDocScreen
            title="Devoluciones de Venta"
            subtitle="Reingreso físico al almacén con reversión de costo de ventas y reapertura opcional del pedido."
            endpoint="/api/v1/sales/returns"
            defaultPayloadMode="RETURN"
          />
        );
      case '/erp/sales/down-payment-requests':
        return (
          <GenericSalesDocScreen
            title="Solicitudes de Anticipo de Clientes"
            subtitle="Emisión sin impacto contable inicial; se habilita para compensar tras cobro en Bancos."
            endpoint="/api/v1/sales/down-payments"
            defaultPayloadMode="DP_REQUEST"
          />
        );
      case '/erp/sales/down-payment-invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Anticipo de Clientes"
            subtitle="Contabilización inmediata contra Cuenta Puente de Anticipos y compensación en Factura Final."
            endpoint="/api/v1/sales/down-payments"
            defaultPayloadMode="DP_INVOICE"
          />
        );
      case '/erp/sales/invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Clientes"
            subtitle="Contabilización de cuentas por cobrar, ingresos, IVA Débito Fiscal y numeración timbrada."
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
            title="Facturas de Reserva de Clientes"
            subtitle="Reconoce cuentas por cobrar, ingreso e IVA manteniendo el despacho de inventario diferido."
            endpoint="/api/v1/sales/invoices?pg=1"
            defaultPayloadMode="RESERVE_INVOICE"
          />
        );
      case '/erp/sales/credit-memos':
        return (
          <GenericSalesDocScreen
            title="Notas de Crédito de Clientes"
            subtitle="Soporta ajuste financiero puro o devolución con reingreso y reconciliación automática."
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
