'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { ERP_INPUT } from '@/components/erp/ErpUiPrimitives';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import type { PosReprintInvoiceSummaryDto } from '@/modules/sales/mod05-shared';
import {
  buildPosOfflineQrUrl,
  buildPosThermalTicket80mmText,
  computeMixedPaymentSettlement,
  computePosCartTotals,
  POS_PAYMENT_METHOD_LABELS,
  type PosCartLine,
  type PosPaymentMethodCode,
} from '@/modules/sales/pos-agile-domain';
import { printPosThermalTicket80mm } from './pos-print-80mm';

const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/60 text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed';
const INPUT_CLS = ERP_INPUT;

function fmtGs(val: number | string | null | undefined): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return 'Gs. 0';
  return `Gs. ${Math.round(n).toLocaleString('es-PY')}`;
}

export function PosReprintModal({
  open,
  onClose,
  company,
  registerCode,
  activeCashierName,
  activeCashierUserId,
  timbradoValidFrom,
  onOpenA4Reprint,
}: {
  open: boolean;
  onClose: () => void;
  company: Mod01CompanyDto | null;
  registerCode: string;
  activeCashierName: string;
  activeCashierUserId: number;
  timbradoValidFrom?: string | null;
  onOpenA4Reprint: (invoice: PosReprintInvoiceSummaryDto, reprintNumber: number) => void;
}) {
  const [mode, setMode] = useState<'RECENT' | 'BY_NUMBER'>('RECENT');
  const [invoiceQuery, setInvoiceQuery] = useState('');
  const invoiceQueryRef = useRef('');
  invoiceQueryRef.current = invoiceQuery;
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [invoices, setInvoices] = useState<PosReprintInvoiceSummaryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [printingId, setPrintingId] = useState<number | null>(null);

  const loadInvoices = useCallback(
    async (targetPage: number, q: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: '10',
        });
        if (q.trim()) {
          params.set('q', q.trim());
        }
        const res = await sittoErpFetch<{
          invoices: PosReprintInvoiceSummaryDto[];
          totalCount: number;
          page: number;
          totalPages: number;
        }>(`/api/v1/sales/pos-reprints?${params.toString()}`);
        setInvoices(res.invoices ?? []);
        setTotalCount(res.totalCount ?? 0);
        setPage(res.page ?? targetPage);
        setTotalPages(Math.max(1, res.totalPages ?? 1));
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudieron cargar las facturas',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    void loadInvoices(1, mode === 'BY_NUMBER' ? invoiceQueryRef.current : '');
  }, [open, mode, loadInvoices]);

  if (!open) return null;

  const handleSearchSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    void loadInvoices(1, invoiceQuery);
  };

  const handleReprint = async (
    inv: PosReprintInvoiceSummaryDto,
    paperFormat: '80MM' | 'A4'
  ) => {
    setPrintingId(inv.docEntry);
    try {
      const res = await sittoErpFetch<{
        reprintNumber: number;
        invoice: PosReprintInvoiceSummaryDto;
      }>('/api/v1/sales/pos-reprints', {
        method: 'POST',
        body: JSON.stringify({
          docEntry: inv.docEntry,
          paperFormat,
          printedByUserId: activeCashierUserId,
          printedByName: activeCashierName,
        }),
      });
      const updated = res.invoice;
      const reprintNumber = res.reprintNumber;

      setInvoices((prev) =>
        prev.map((row) =>
          row.docEntry === inv.docEntry ? { ...row, reprintCount: reprintNumber } : row
        )
      );

      if (paperFormat === 'A4') {
        onOpenA4Reprint(updated, reprintNumber);
        emitSittoToast({
          titulo: `Reimpresión #${reprintNumber} lista (A4 / Oficio)`,
          nivel: 'success',
        });
        return;
      }

      const cartLines: PosCartLine[] = (updated.lines ?? []).map((l) => {
        const tc = String(l.taxCode ?? 'IVA10').toUpperCase();
        const vatRate = tc === 'IVA5' ? 5 : tc === 'EXENTA' || tc === 'EXENTO' ? 0 : 10;
        const qty = Number(l.quantity) > 0 ? Number(l.quantity) : 1;
        const persistedGross = Number(l.lineTotalDoc) + Number(l.taxAmountDoc);
        const lineGross = Number.isFinite(persistedGross)
          ? Math.round(persistedGross)
          : Math.round(Number(l.unitPrice || 0) * qty);
        const discountPct = Number(l.discountPct ?? 0);
        const unitPriceGross =
          persistedGross === 0 && discountPct === 0
            ? 0
            : Number(l.unitPrice || 0) > 0
              ? Math.round(Number(l.unitPrice))
              : Math.round(lineGross / qty);
        return {
          itemId: String(l.itemId ?? l.lineNum),
          code: l.itemCode ?? String(l.lineNum),
          name: l.description,
          unitPriceGrossPyg: unitPriceGross,
          quantity: qty,
          discountPct,
          vatRate,
        };
      });
      const totals = computePosCartTotals(cartLines);
      const splits = (updated.paymentSplits ?? []).map((sp) => ({
        method: sp.method as PosPaymentMethodCode,
        amountPyg: Math.round(Number(sp.amountLc || sp.amountDoc || 0)),
        reference: sp.referenceText ?? null,
        brandOrBank: sp.brandOrBank ?? null,
      }));
      const cashTendered = splits
        .filter((s) => s.method === 'CASH')
        .reduce((a, b) => a + b.amountPyg, 0);
      const sipapQr = splits
        .filter((s) => s.method === 'TRANSFER_SIPAP' || s.method === 'QR_DEBIT' || s.method === 'QR_CREDIT')
        .reduce((a, b) => a + b.amountPyg, 0);
      const card = splits
        .filter((s) => s.method === 'DEBIT_CARD' || s.method === 'CREDIT_CARD')
        .reduce((a, b) => a + b.amountPyg, 0);
      const chk = splits
        .filter((s) => s.method === 'CHECK')
        .reduce((a, b) => a + b.amountPyg, 0);
      const hasPersistedSplits = splits.length > 0;
      const settlement = computeMixedPaymentSettlement(totals.totalGrossPyg, {
        cashTenderedPyg: hasPersistedSplits
          ? cashTendered
          : updated.pySaleCondition === 'CREDITO'
            ? 0
            : totals.totalGrossPyg,
        sipapQrPyg: sipapQr,
        cardPyg: card,
        deferredCheckPyg: chk,
      });

      const voucher = updated.pyVoucherNumber || `#${updated.docNum}`;
      const issuerName = company?.legalName || company?.tradeName || 'Sitto ERP';
      const issuerAddress = [company?.addressStreet, company?.pyCityName ?? company?.addressCity]
        .filter(Boolean)
        .join(' · ');

      const createdAtDate = updated.createdAt ? new Date(updated.createdAt) : null;
      const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(updated.postingDate || '').slice(0, 10));
      const localIssuedAt =
        createdAtDate && !Number.isNaN(createdAtDate.getTime())
          ? createdAtDate
          : dateMatch
            ? new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]), 12, 0, 0)
            : new Date(updated.postingDate);

      const txt = buildPosThermalTicket80mmText({
        companyName: issuerName,
        tradeName: company?.tradeName ?? null,
        companyRuc: company?.taxId || undefined,
        companyAddress: issuerAddress || null,
        companyPhone: company?.phone ?? null,
        timbradoNumber: updated.timbradoNumber,
        timbradoValidFrom: timbradoValidFrom ?? updated.timbradoValidFrom ?? null,
        saleCondition: updated.pySaleCondition,
        receiptNumber: updated.receiptNumber,
        registerCode,
        voucherNumber: voucher,
        issuedAt: localIssuedAt,
        customerLabel: updated.bpName,
        customerDoc: updated.bpTaxId,
        cashierName: updated.cashierName ?? activeCashierName,
        sellerName: updated.sellerName ?? null,
        cdc44: updated.sifenCdc44 ?? null,
        fiscalMode: 'OFFLINE_VALIDATED',
        reprintNumber: null,
        lines: cartLines,
        totals,
        settlement,
        paymentSplits: splits,
      });

      const qrUrl = buildPosOfflineQrUrl({
        ruc: company?.taxId ?? null,
        voucherNumber: voucher,
        timbradoNumber: updated.timbradoNumber,
        totalPyg: Number(updated.docTotalDoc || totals.totalGrossPyg),
        issuedAtIso: updated.postingDate,
        cdc44: updated.sifenCdc44 ?? null,
        existingQrUrl: updated.sifenQrUrl ?? null,
      });

      await printPosThermalTicket80mm(txt, `Copia #${reprintNumber} · ${voucher}`, {
        qrUrl,
        cdc44: updated.sifenCdc44 ?? null,
        reprintNumber,
      });
      emitSittoToast({
        titulo: `Reimpresión 80mm #${reprintNumber} enviada`,
        mensaje: `Comprobante ${voucher}`,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'Error al reimprimir comprobante',
        mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
        nivel: 'error',
      });
    } finally {
      setPrintingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Reimpresiones de facturas PDV"
    >
      <div className="w-full sm:max-w-4xl max-h-[90dvh] rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Printer className="w-4 h-4 text-[#6E8B14] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-[16px] sm:text-[17px] font-bold truncate">
                Reimpresión de facturas
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)] truncate">
                Consultá las últimas 10 facturas o buscá por número.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reimpresiones"
            className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 sm:p-4 border-b border-[var(--studio-border)] bg-[var(--studio-surface)]/70 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMode('RECENT');
                  setInvoiceQuery('');
                }}
                className={`min-h-[34px] px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
                  mode === 'RECENT'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-ink)]'
                }`}
              >
                Últimas 10 por página
              </button>
              <button
                type="button"
                onClick={() => setMode('BY_NUMBER')}
                className={`min-h-[34px] px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
                  mode === 'BY_NUMBER'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-ink)]'
                }`}
              >
                Buscar por Nro. de factura
              </button>
            </div>

            <div className="flex items-center gap-2 text-[12px] tabular-nums text-[var(--studio-muted)]">
              <span>
                Página {page} de {totalPages} ({totalCount} comprobantes)
              </span>
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => void loadInvoices(page - 1, mode === 'BY_NUMBER' ? invoiceQuery : '')}
                aria-label="Página anterior"
                className="min-w-[32px] min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={loading || page >= totalPages}
                onClick={() => void loadInvoices(page + 1, mode === 'BY_NUMBER' ? invoiceQuery : '')}
                aria-label="Página siguiente"
                className="min-w-[32px] min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {mode === 'BY_NUMBER' && (
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={invoiceQuery}
                  onChange={(e) => setInvoiceQuery(e.target.value)}
                  placeholder="Ej. 001-001-0000012, recibo o nombre de cliente..."
                  aria-label="Buscar por número de factura"
                  className={`${INPUT_CLS} pl-9 font-mono`}
                />
              </div>
              <button type="submit" disabled={loading} className={BTN_PRIMARY}>
                Buscar
              </button>
            </form>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          {loading ? (
            <div className="py-10 text-center text-[13px] text-[var(--studio-muted)]">
              Cargando historial de facturas...
            </div>
          ) : invoices.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-[13px] text-[var(--studio-muted)]">
              No se encontraron facturas para los criterios indicados.
            </div>
          ) : (
            invoices.map((inv) => (
              <div
                key={inv.docEntry}
                className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[13px] font-bold text-[var(--studio-ink)]">
                      {inv.pyVoucherNumber || `#${inv.docNum}`}
                    </span>
                    <span className="text-[11.5px] tabular-nums text-[var(--studio-muted)]">
                      {inv.postingDate}
                    </span>
                    {inv.reprintCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10.5px] font-semibold tabular-nums">
                        {inv.reprintCount} reimpr.
                      </span>
                    )}
                  </div>
                  <div className="text-[12.5px] text-[var(--studio-body)] truncate">
                    {inv.bpName}
                    {inv.bpTaxId ? ` · RUC/CI ${inv.bpTaxId}` : ''}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--studio-muted)]">
                    {inv.cashierName && <span>Cajero: {inv.cashierName}</span>}
                    {inv.sellerName && inv.sellerName !== inv.cashierName && (
                      <span>ATC: {inv.sellerName}</span>
                    )}
                    {inv.paymentSplits.length > 0 && (
                      <span className="tabular-nums">
                        {inv.paymentSplits
                          .map(
                            (s) =>
                              `${POS_PAYMENT_METHOD_LABELS[s.method as PosPaymentMethodCode] ?? s.method} ${fmtGs(s.amountLc)}`
                          )
                          .join(' + ')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                  <span className="text-[14.5px] font-bold tabular-nums text-[var(--studio-ink)] mr-1">
                    {fmtGs(inv.docTotalDoc)}
                  </span>
                  <button
                    type="button"
                    disabled={printingId === inv.docEntry}
                    onClick={() => void handleReprint(inv, '80MM')}
                    className={BTN_PRIMARY}
                  >
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>80mm</span>
                  </button>
                  <button
                    type="button"
                    disabled={printingId === inv.docEntry}
                    onClick={() => void handleReprint(inv, 'A4')}
                    className={BTN_SECONDARY}
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>A4 / Oficio</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
