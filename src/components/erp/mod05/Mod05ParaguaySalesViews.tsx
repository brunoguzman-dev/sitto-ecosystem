'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Banknote,
  Calculator,
  CheckCircle2,
  CreditCard,
  FilePlus2,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  computeParaguayCustomerWht2026,
  computeParaguayDebitMemoInterest2026,
  computeParaguayPosSettlement2026,
} from '@/lib/paraguay-catalog-2026';
import type {
  SalesDocHeaderSummaryDto,
  SlsOfficialReceiptDto,
  SlsPosSessionDto,
} from '@/modules/sales/mod05-shared';
import {
  fmtMod05Num,
  MOD05_BTN_PRIMARY,
  MOD05_BTN_SECONDARY,
  MOD05_INPUT,
  mod05FetchJson,
  Mod05Notice,
} from './mod05-client';

const STUDIO_LABEL =
  'block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1';
const STUDIO_CARD =
  'studio-card rounded-[14px] p-4 sm:p-5 border border-[var(--studio-border)] bg-[var(--studio-surface)]';
const STUDIO_PANEL =
  'rounded-[12px] p-3.5 border border-[var(--studio-border)] bg-[var(--studio-elevated)]';
const STUDIO_PRIMARY_BTN =
  'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-[10px] text-[13px] font-semibold text-white bg-[#6E8B14] hover:bg-[#5E7711] disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40 cursor-pointer';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function fmtPyg(val: string | number | null | undefined): string {
  return `Gs. ${fmtMod05Num(val ?? 0, 0)}`;
}

/* -------------------------------------------------------------------------- */
/*  1. Notas de Débito de Clientes (NDE Paraguay / RG 90 Código 111)          */
/* -------------------------------------------------------------------------- */

export function Mod05DebitMemosView() {
  const [items, setItems] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [invoices, setInvoices] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [baseInvoiceDocEntry, setBaseInvoiceDocEntry] = useState<string>('');
  const [bpCode, setBpCode] = useState('');
  const [postingDate, setPostingDate] = useState<string>(() => todayIso());
  const [dueDate, setDueDate] = useState<string>(() => todayIso());
  const [reason, setReason] = useState('Intereses moratorios por vencimiento');
  const [description, setDescription] = useState('Interés moratorio y recargo administrativo');
  const [taxCode, setTaxCode] = useState<'IVA10' | 'IVA5' | 'EXENTO'>('IVA10');
  const [unitPrice, setUnitPrice] = useState('100000');

  // Calculadora auxiliar de interés moratorio PY
  const [calcPrincipal, setCalcPrincipal] = useState('1000000');
  const [calcMonthlyPct, setCalcMonthlyPct] = useState('2.5');
  const [calcDaysLate, setCalcDaysLate] = useState('30');

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setErr(null);
      const [ndeRes, invRes] = await Promise.all([
        mod05FetchJson<{ items: SalesDocHeaderSummaryDto[] }>('/api/v1/sales/debit-memos'),
        mod05FetchJson<{ items?: SalesDocHeaderSummaryDto[]; invoices?: SalesDocHeaderSummaryDto[] }>(
          '/api/v1/sales/invoices?pg=1'
        ),
      ]);
      setItems(ndeRes.items ?? []);
      setInvoices(invRes.items ?? invRes.invoices ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando Notas de Débito');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setPostingDate(todayIso());
    setDueDate(todayIso());
    void loadData();
  }, [loadData]);

  const vatRatePct: 10 | 5 | 0 = taxCode === 'IVA10' ? 10 : taxCode === 'IVA5' ? 5 : 0;

  const interestCalc = useMemo(
    () =>
      computeParaguayDebitMemoInterest2026({
        principalPyg: Number(calcPrincipal || 0),
        monthlyInterestRatePct: Number(calcMonthlyPct || 0),
        daysLate: Number(calcDaysLate || 0),
        vatRatePct,
      }),
    [calcPrincipal, calcMonthlyPct, calcDaysLate, vatRatePct]
  );

  const previewTotals = useMemo(() => {
    const net = Math.max(0, Math.round(Number(unitPrice || 0)));
    const vat = Math.round((net * vatRatePct) / 100);
    return { net, vat, total: net + vat };
  }, [unitPrice, vatRatePct]);

  const handleSelectBaseInvoice = (docEntryStr: string) => {
    setBaseInvoiceDocEntry(docEntryStr);
    const found = invoices.find((inv) => String(inv.docEntry) === docEntryStr);
    if (found) {
      setBpCode(found.bpCode);
      setCalcPrincipal(String(Math.round(Number(found.openAmountLc || found.docTotalLc || 0))));
    }
  };

  const handleApplyInterest = () => {
    setUnitPrice(String(interestCalc.interestNetPyg));
    setDescription(
      `Interés moratorio ${calcMonthlyPct}% mensual (${calcDaysLate} días) sobre capital Gs. ${fmtMod05Num(calcPrincipal, 0)}`
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setErr(null);
      setOk(null);
      const selectedBase = baseInvoiceDocEntry ? Number(baseInvoiceDocEntry) : null;
      const res = await mod05FetchJson<{ item: SalesDocHeaderSummaryDto }>(
        '/api/v1/sales/debit-memos',
        {
          method: 'POST',
          body: JSON.stringify({
            ...(selectedBase ? { baseInvoiceDocEntry: selectedBase } : {}),
            ...(bpCode.trim() ? { bpCode: bpCode.trim() } : {}),
            postingDate,
            dueDate: dueDate || postingDate,
            reason: reason.trim(),
            lines: [
              {
                description: description.trim() || reason.trim(),
                quantity: '1',
                unitPrice: String(Math.max(1, Number(unitPrice || 0))),
                taxCode,
              },
            ],
          }),
        }
      );
      setOk(
        `Nota de Débito ${res.item.pyVoucherNumber ?? `#${res.item.docNum}`} emitida correctamente.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo emitir la Nota de Débito');
    } finally {
      setSubmitting(false);
    }
  };

  const totalNdePyg = useMemo(
    () => items.reduce((acc, doc) => acc + Number(doc.docTotalLc || 0), 0),
    [items]
  );

  return (
    <div className="space-y-4">
      <div className={STUDIO_CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.025em] text-[var(--studio-ink)]">
              Notas de débito
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] mt-0.5">
              Emisión con timbrado vigente y registro automático en Libro Ventas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-[var(--studio-border)] text-[var(--studio-body)] bg-[var(--studio-elevated)] tabular-nums">
              {items.length} NDE · {fmtPyg(totalNdePyg)}
            </span>
            <button
              type="button"
              onClick={() => void loadData()}
              className={`${MOD05_BTN_SECONDARY} min-h-[40px]`}
              disabled={loading}
              aria-label="Actualizar listado de Notas de Débito"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      </div>

      <Mod05Notice error={err} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={(e) => void handleCreate(e)} className={`${STUDIO_CARD} lg:col-span-5 space-y-3`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <FilePlus2 className="w-4 h-4 text-[#6E8B14]" />
              <span>Emitir nota de débito</span>
            </h3>
            <span className="text-[11px] font-mono text-[var(--studio-muted)]">DNIT NDE</span>
          </div>

          <div>
            <label htmlFor="nde-base-inv" className={STUDIO_LABEL}>
              Factura Base (opcional)
            </label>
            <select
              id="nde-base-inv"
              value={baseInvoiceDocEntry}
              onChange={(e) => handleSelectBaseInvoice(e.target.value)}
              className={`${MOD05_INPUT} w-full min-h-[40px]`}
            >
              <option value="">-- Seleccionar factura cliente --</option>
              {invoices.map((inv) => (
                <option key={inv.docEntry} value={String(inv.docEntry)}>
                  {inv.pyVoucherNumber ?? `FAC #${inv.docNum}`} · {inv.bpCode} ({fmtPyg(inv.docTotalLc)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nde-bp-code" className={STUDIO_LABEL}>
                Código Cliente
              </label>
              <input
                id="nde-bp-code"
                type="text"
                value={bpCode}
                onChange={(e) => setBpCode(e.target.value)}
                placeholder="Ej. CLI-001"
                className={`${MOD05_INPUT} w-full min-h-[40px]`}
              />
            </div>
            <div>
              <label htmlFor="nde-tax-code" className={STUDIO_LABEL}>
                Alícuota IVA
              </label>
              <select
                id="nde-tax-code"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value as 'IVA10' | 'IVA5' | 'EXENTO')}
                className={`${MOD05_INPUT} w-full min-h-[40px]`}
              >
                <option value="IVA10">IVA 10%</option>
                <option value="IVA5">IVA 5%</option>
                <option value="EXENTO">Exenta 0%</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nde-post-date" className={STUDIO_LABEL}>
                Fecha Emisión
              </label>
              <input
                id="nde-post-date"
                type="date"
                value={postingDate}
                onChange={(e) => setPostingDate(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
                required
              />
            </div>
            <div>
              <label htmlFor="nde-due-date" className={STUDIO_LABEL}>
                Fecha Vencimiento
              </label>
              <input
                id="nde-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="nde-reason" className={STUDIO_LABEL}>
              Motivo Tributario (Mín. 3 caracteres)
            </label>
            <input
              id="nde-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={`${MOD05_INPUT} w-full min-h-[40px]`}
              required
            />
          </div>

          <div className={STUDIO_PANEL}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[12px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5 text-[#6E8B14]" />
                <span>Calculadora de Interés Moratorio</span>
              </span>
              <button
                type="button"
                onClick={handleApplyInterest}
                className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer"
              >
                Aplicar cálculo
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="nde-calc-cap" className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                  Capital Gs.
                </label>
                <input
                  id="nde-calc-cap"
                  type="number"
                  min={0}
                  value={calcPrincipal}
                  onChange={(e) => setCalcPrincipal(e.target.value)}
                  className={`${MOD05_INPUT} w-full tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="nde-calc-pct" className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                  % Mensual
                </label>
                <input
                  id="nde-calc-pct"
                  type="number"
                  step="0.1"
                  min={0}
                  value={calcMonthlyPct}
                  onChange={(e) => setCalcMonthlyPct(e.target.value)}
                  className={`${MOD05_INPUT} w-full tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="nde-calc-days" className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                  Días Mora
                </label>
                <input
                  id="nde-calc-days"
                  type="number"
                  min={0}
                  value={calcDaysLate}
                  onChange={(e) => setCalcDaysLate(e.target.value)}
                  className={`${MOD05_INPUT} w-full tabular-nums`}
                />
              </div>
            </div>
            <p className="text-[11.5px] text-[var(--studio-muted)] mt-2 tabular-nums">
              Interés neto sugerido: <strong className="text-[var(--studio-ink)]">{fmtPyg(interestCalc.interestNetPyg)}</strong> · IVA: {fmtPyg(interestCalc.vatAmountPyg)}
            </p>
          </div>

          <div>
            <label htmlFor="nde-desc" className={STUDIO_LABEL}>
              Descripción de Línea
            </label>
            <input
              id="nde-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${MOD05_INPUT} w-full min-h-[40px]`}
              required
            />
          </div>

          <div>
            <label htmlFor="nde-unit-price" className={STUDIO_LABEL}>
              Monto Neto Gravado / Exento (Gs.)
            </label>
            <input
              id="nde-unit-price"
              type="number"
              min={1}
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              required
            />
          </div>

          <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between text-[12.5px] tabular-nums">
            <span className="text-[var(--studio-muted)]">
              Neto {fmtPyg(previewTotals.net)} + IVA {vatRatePct}% {fmtPyg(previewTotals.vat)}
            </span>
            <strong className="text-[var(--studio-ink)] font-bold">
              Total {fmtPyg(previewTotals.total)}
            </strong>
          </div>

          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className={`${STUDIO_PRIMARY_BTN} w-full`}
          >
            <FilePlus2 className="w-4 h-4" />
            <span>{submitting ? 'Emitiendo NDE...' : 'Emitir Nota de Débito'}</span>
          </button>
        </form>

        <div className={`${STUDIO_CARD} lg:col-span-7`}>
          <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] pb-2 mb-3 border-b border-[var(--studio-border)]">
            Registro de Notas de Débito Emitidas
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Comprobante</th>
                  <th className="py-2 pr-3">Timbrado</th>
                  <th className="py-2 pr-3">Cliente</th>
                  <th className="py-2 pr-3">Fecha</th>
                  <th className="py-2 pr-3">Motivo</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2 pl-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[var(--studio-muted)]">
                      {loading ? 'Cargando Notas de Débito...' : 'No hay Notas de Débito registradas todavía.'}
                    </td>
                  </tr>
                ) : (
                  items.map((doc) => (
                    <tr key={doc.docEntry} className="border-b border-[var(--studio-border)]/60">
                      <td className="py-2 pr-3 font-mono text-[var(--studio-ink)]">
                        {doc.pyVoucherNumber ?? `NDE-${doc.docNum}`}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">
                        {doc.timbradoNumber ?? 'S/T'}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-[var(--studio-ink)]">{doc.bpCode}</div>
                        <div className="text-[11px] text-[var(--studio-muted)] truncate max-w-[160px]">
                          {doc.bpName}
                        </div>
                      </td>
                      <td className="py-2 pr-3 tabular-nums text-[var(--studio-muted)]">
                        {doc.postingDate}
                      </td>
                      <td className="py-2 pr-3 text-[var(--studio-body)] truncate max-w-[180px]">
                        {doc.debitMemoReason ?? doc.remarks ?? 'Ajuste'}
                      </td>
                      <td className="py-2 pr-3 text-right font-semibold tabular-nums text-[var(--studio-ink)]">
                        {fmtPyg(doc.docTotalLc)}
                      </td>
                      <td className="py-2 pl-2">
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium border border-[var(--studio-border)] text-[var(--studio-body)]">
                          {doc.docStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  2. Cobranzas y Recibos Oficiales (Incluye Retenciones IVA Sufridas)       */
/* -------------------------------------------------------------------------- */

export function Mod05OfficialReceiptsView() {
  const [receipts, setReceipts] = useState<SlsOfficialReceiptDto[]>([]);
  const [invoices, setInvoices] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [sessions, setSessions] = useState<SlsPosSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [invoiceDocEntry, setInvoiceDocEntry] = useState<string>('');
  const [receiptDate, setReceiptDate] = useState<string>(() => todayIso());
  const [posSessionId, setPosSessionId] = useState<string>('');
  const [tenderedCashLc, setTenderedCashLc] = useState('0');
  const [transferAmountLc, setTransferAmountLc] = useState('0');
  const [transferAccountCode, setTransferAccountCode] = useState('1.1.01.002');
  const [cardAmountLc, setCardAmountLc] = useState('0');
  const [checkAmountLc, setCheckAmountLc] = useState('0');

  const [hasWht, setHasWht] = useState(false);
  const [whtRatePct, setWhtRatePct] = useState<30 | 70 | 100>(30);
  const [whtCertNumber, setWhtCertNumber] = useState('');
  const [whtRetainedLc, setWhtRetainedLc] = useState('0');
  const [remarks, setRemarks] = useState('');

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setErr(null);
      const [recRes, invRes, sesRes] = await Promise.all([
        mod05FetchJson<{ receipts: SlsOfficialReceiptDto[] }>('/api/v1/sales/receipts'),
        mod05FetchJson<{ items?: SalesDocHeaderSummaryDto[]; invoices?: SalesDocHeaderSummaryDto[] }>(
          '/api/v1/sales/invoices?pg=1'
        ),
        mod05FetchJson<{ sessions: SlsPosSessionDto[] }>('/api/v1/sales/pos-sessions'),
      ]);
      const invList = invRes.items ?? invRes.invoices ?? [];
      setReceipts(recRes.receipts ?? []);
      setInvoices(invList);
      setSessions(sesRes.sessions ?? []);
      const openInv = invList.find(
        (i) => i.docStatus === 'OPEN' && Number(i.openAmountLc) > 0
      );
      if (openInv) {
        setInvoiceDocEntry((prev) => {
          if (prev) return prev;
          setTransferAmountLc(String(Math.round(Number(openInv.openAmountLc))));
          return String(openInv.docEntry);
        });
      }
      const openSes = (sesRes.sessions ?? []).find((s) => s.status === 'OPEN');
      if (openSes) {
        setPosSessionId((prev) => prev || String(openSes.sessionId));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando cobranzas y recibos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setReceiptDate(todayIso());
    void loadData();
  }, [loadData]);

  const openInvoices = useMemo(
    () => invoices.filter((i) => i.docStatus === 'OPEN' && Number(i.openAmountLc) > 0),
    [invoices]
  );

  const selectedInvoice = useMemo(
    () => openInvoices.find((i) => String(i.docEntry) === invoiceDocEntry) ?? null,
    [openInvoices, invoiceDocEntry]
  );

  const invoiceVatPyg = useMemo(() => {
    if (!selectedInvoice) return 0;
    const vatDoc = Number(selectedInvoice.taxTotalDoc || 0);
    const rate = Number(selectedInvoice.exchangeRate || 1);
    return Math.max(0, Math.round(vatDoc * rate));
  }, [selectedInvoice]);

  const suggestedWht = useMemo(
    () =>
      computeParaguayCustomerWht2026({
        invoiceVatPyg,
        withholdingRatePct: whtRatePct,
      }),
    [invoiceVatPyg, whtRatePct]
  );

  const handleSelectInvoice = (entry: string) => {
    setInvoiceDocEntry(entry);
    const inv = openInvoices.find((i) => String(i.docEntry) === entry);
    if (inv) {
      const openRounded = Math.round(Number(inv.openAmountLc));
      setTenderedCashLc('0');
      setTransferAmountLc(String(openRounded));
      setCardAmountLc('0');
      setCheckAmountLc('0');
      setWhtRetainedLc('0');
    }
  };

  const handleApplyWhtSuggestion = () => {
    if (!selectedInvoice) return;
    setHasWht(true);
    setWhtRetainedLc(String(suggestedWht.retainedVatPyg));
    const openRounded = Math.round(Number(selectedInvoice.openAmountLc));
    const remainder = Math.max(0, openRounded - suggestedWht.retainedVatPyg);
    setTransferAmountLc(String(remainder));
    setTenderedCashLc('0');
  };

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceDocEntry) {
      setErr('Seleccione una factura abierta con saldo pendiente.');
      return;
    }
    try {
      setSubmitting(true);
      setErr(null);
      setOk(null);
      const res = await mod05FetchJson<{
        receipt: SlsOfficialReceiptDto;
        invoice: SalesDocHeaderSummaryDto;
      }>('/api/v1/sales/receipts', {
        method: 'POST',
        body: JSON.stringify({
          invoiceDocEntry: Number(invoiceDocEntry),
          receiptDate,
          posSessionId: posSessionId ? Number(posSessionId) : null,
          tenderedCashLc: tenderedCashLc || '0',
          transferAmountLc: transferAmountLc || '0',
          transferAccountCode,
          cardAmountLc: cardAmountLc || '0',
          checkAmountLc: checkAmountLc || '0',
          whtSuffered: hasWht
            ? {
                certificateNumber: whtCertNumber.trim(),
                taxType: 'IVA',
                whtCode: suggestedWht.whtCode,
                ratePct: whtRatePct,
                retainedAmountLc: whtRetainedLc || '0',
              }
            : null,
          remarks: remarks.trim() || null,
        }),
      });
      setOk(
        `Recibo Oficial ${res.receipt.receiptNumber} emitido. Saldo restante de factura: ${fmtPyg(res.invoice.openAmountLc)}.`
      );
      setInvoiceDocEntry('');
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando cobranza');
    } finally {
      setSubmitting(false);
    }
  };

  const totalCollectedSum = useMemo(
    () => receipts.reduce((acc, r) => acc + Number(r.totalCollectedLc || 0), 0),
    [receipts]
  );
  const totalWhtSum = useMemo(
    () => receipts.reduce((acc, r) => acc + Number(r.whtIvaAmountLc || 0), 0),
    [receipts]
  );

  return (
    <div className="space-y-4">
      <div className={STUDIO_CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.025em] text-[var(--studio-ink)]">
              Cobranzas y recibos
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] mt-0.5">
              Cancelación de cuotas, emisión de recibo oficial y retenciones IVA.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-body)] tabular-nums">
              {receipts.length} Recibos · {fmtPyg(totalCollectedSum)}
            </span>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)] tabular-nums">
              Ret. IVA Sufridas: {fmtPyg(totalWhtSum)}
            </span>
            <button
              type="button"
              onClick={() => void loadData()}
              className={`${MOD05_BTN_SECONDARY} min-h-[40px]`}
              disabled={loading}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      </div>

      <Mod05Notice error={err} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={(e) => void handleCollect(e)} className={`${STUDIO_CARD} lg:col-span-5 space-y-3`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <Receipt className="w-4 h-4 text-[#6E8B14]" />
              <span>Registrar Cobranza y Emitir Recibo</span>
            </h3>
            <span className="text-[11px] text-[var(--studio-muted)] tabular-nums">
              {openInvoices.length} pendientes
            </span>
          </div>

          <div>
            <label htmlFor="rec-invoice" className={STUDIO_LABEL}>
              Factura de Cliente con Saldo Abierto
            </label>
            <select
              id="rec-invoice"
              value={invoiceDocEntry}
              onChange={(e) => handleSelectInvoice(e.target.value)}
              className={`${MOD05_INPUT} w-full min-h-[40px]`}
              required
            >
              <option value="">-- Seleccionar factura pendiente --</option>
              {openInvoices.map((inv) => (
                <option key={inv.docEntry} value={String(inv.docEntry)}>
                  {inv.pyVoucherNumber ?? `FAC #${inv.docNum}`} · {inv.bpCode} · Saldo {fmtPyg(inv.openAmountLc)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rec-date" className={STUDIO_LABEL}>
                Fecha del Recibo
              </label>
              <input
                id="rec-date"
                type="date"
                value={receiptDate}
                onChange={(e) => setReceiptDate(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
                required
              />
            </div>
            <div>
              <label htmlFor="rec-session" className={STUDIO_LABEL}>
                Caja POS Asociada (opcional)
              </label>
              <select
                id="rec-session"
                value={posSessionId}
                onChange={(e) => setPosSessionId(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px]`}
              >
                <option value="">Sin turno de caja POS</option>
                {sessions
                  .filter((s) => s.status === 'OPEN')
                  .map((s) => (
                    <option key={s.sessionId} value={String(s.sessionId)}>
                      {s.registerCode} · Turno #{s.sessionId} ({s.cashierName})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rec-cash" className={STUDIO_LABEL}>
                Efectivo Entregado (Gs.)
              </label>
              <input
                id="rec-cash"
                type="number"
                min={0}
                value={tenderedCashLc}
                onChange={(e) => setTenderedCashLc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="rec-transfer" className={STUDIO_LABEL}>
                Transferencia SIPAP (Gs.)
              </label>
              <input
                id="rec-transfer"
                type="number"
                min={0}
                value={transferAmountLc}
                onChange={(e) => setTransferAmountLc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="rec-card" className={STUDIO_LABEL}>
                Tarjeta POS (Gs.)
              </label>
              <input
                id="rec-card"
                type="number"
                min={0}
                value={cardAmountLc}
                onChange={(e) => setCardAmountLc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="rec-check" className={STUDIO_LABEL}>
                Cheque Recibido (Gs.)
              </label>
              <input
                id="rec-check"
                type="number"
                min={0}
                value={checkAmountLc}
                onChange={(e) => setCheckAmountLc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="rec-bank-acct" className={STUDIO_LABEL}>
              Cuenta Bancaria de Imputación SIPAP
            </label>
            <input
              id="rec-bank-acct"
              type="text"
              value={transferAccountCode}
              onChange={(e) => setTransferAccountCode(e.target.value)}
              className={`${MOD05_INPUT} w-full min-h-[40px] font-mono`}
            />
          </div>

          <div className={STUDIO_PANEL}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasWht}
                  onChange={(e) => setHasWht(e.target.checked)}
                  className="rounded border-[var(--studio-border)] accent-[#6E8B14]"
                />
                <span>Cliente presentó Retención IVA Sufrida</span>
              </label>
              {selectedInvoice && (
                <button
                  type="button"
                  onClick={handleApplyWhtSuggestion}
                  className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer tabular-nums"
                >
                  Sugerir {whtRatePct}% ({fmtPyg(suggestedWht.retainedVatPyg)})
                </button>
              )}
            </div>

            {hasWht && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                <div>
                  <label htmlFor="rec-wht-cert" className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    Comprobante DNIT
                  </label>
                  <input
                    id="rec-wht-cert"
                    type="text"
                    value={whtCertNumber}
                    onChange={(e) => setWhtCertNumber(e.target.value)}
                    placeholder="001-002-0000123"
                    className={`${MOD05_INPUT} w-full font-mono`}
                    required={hasWht}
                  />
                </div>
                <div>
                  <label htmlFor="rec-wht-rate" className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    Alícuota Ley 6380
                  </label>
                  <select
                    id="rec-wht-rate"
                    value={String(whtRatePct)}
                    onChange={(e) => setWhtRatePct(Number(e.target.value) as 30 | 70 | 100)}
                    className={`${MOD05_INPUT} w-full tabular-nums`}
                  >
                    <option value="30">30% IVA</option>
                    <option value="70">70% IVA</option>
                    <option value="100">100% IVA</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rec-wht-amt" className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    Importe Retenido (Gs.)
                  </label>
                  <input
                    id="rec-wht-amt"
                    type="number"
                    min={0}
                    value={whtRetainedLc}
                    onChange={(e) => setWhtRetainedLc(e.target.value)}
                    className={`${MOD05_INPUT} w-full tabular-nums`}
                    required={hasWht}
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="rec-remarks" className={STUDIO_LABEL}>
              Observaciones (opcional)
            </label>
            <input
              id="rec-remarks"
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Ej. Pago cuota 1/1 vía transferencia"
              className={`${MOD05_INPUT} w-full min-h-[40px]`}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className={`${STUDIO_PRIMARY_BTN} w-full`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'Registrando Cobro...' : 'Registrar Cobranza y Emitir Recibo'}</span>
          </button>
        </form>

        <div className={`${STUDIO_CARD} lg:col-span-7`}>
          <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] pb-2 mb-3 border-b border-[var(--studio-border)]">
            Historial de Recibos Oficiales Emitidos
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Recibo Oficial</th>
                  <th className="py-2 pr-3">Fecha</th>
                  <th className="py-2 pr-3">Cliente</th>
                  <th className="py-2 pr-3">Factura</th>
                  <th className="py-2 pr-3 text-right">Ret. IVA</th>
                  <th className="py-2 pr-3 text-right">Total Aplicado</th>
                  <th className="py-2 pl-2 text-right">Asiento</th>
                </tr>
              </thead>
              <tbody>
                {receipts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[var(--studio-muted)]">
                      {loading ? 'Cargando Recibos Oficiales...' : 'No se han emitido Recibos Oficiales todavía.'}
                    </td>
                  </tr>
                ) : (
                  receipts.map((rec) => (
                    <tr key={rec.receiptId} className="border-b border-[var(--studio-border)]/60">
                      <td className="py-2 pr-3 font-mono text-[var(--studio-ink)]">
                        {rec.receiptNumber}
                      </td>
                      <td className="py-2 pr-3 tabular-nums text-[var(--studio-muted)]">
                        {rec.receiptDate}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-[var(--studio-ink)]">{rec.bpCode}</div>
                        <div className="text-[11px] text-[var(--studio-muted)] truncate max-w-[150px]">
                          {rec.bpName}
                        </div>
                      </td>
                      <td className="py-2 pr-3 font-mono text-[var(--studio-body)]">
                        {rec.invoiceVoucherNumber ?? (rec.invoiceDocEntry ? `FAC #${rec.invoiceDocEntry}` : '—')}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-muted)]">
                        {Number(rec.whtIvaAmountLc) > 0 ? fmtPyg(rec.whtIvaAmountLc) : '—'}
                      </td>
                      <td className="py-2 pr-3 text-right font-semibold tabular-nums text-[var(--studio-ink)]">
                        {fmtPyg(rec.totalCollectedLc)}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-[var(--studio-muted)]">
                        {rec.journalEntryId ? `#${rec.journalEntryId}` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  3. Terminal POS Mostrador, Pago Atómico y Cierre Z de Caja                */
/* -------------------------------------------------------------------------- */

interface PosLineDraft {
  id: number;
  itemCode: string;
  description: string;
  quantity: string;
  unitPrice: string;
  warehouseCode: string;
  taxCode: 'IVA10' | 'IVA5' | 'EXENTO';
}

export function Mod05PosTerminalAndZCloseView() {
  const [sessions, setSessions] = useState<SlsPosSessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const nextLineIdRef = useRef(2);
  const cashTouchedRef = useRef(false);

  // Apertura de turno
  const [registerCode, setRegisterCode] = useState('CAJA-01');
  const [cashierName, setCashierName] = useState('Cajero Principal');
  const [openingFloatLc, setOpeningFloatLc] = useState('500000');

  // Cierre Z
  const [countedCashLc, setCountedCashLc] = useState('0');
  const [zRemarks, setZRemarks] = useState('Cierre Z turno mostrador');

  // Factura + Pago POS Multimedio
  const [bpCode, setBpCode] = useState('CF-0001');
  const [customerOptions, setCustomerOptions] = useState<Array<{ bpCode: string; bpName: string; taxId?: string | null }>>([]);
  const [itemOptions, setItemOptions] = useState<Array<{ itemCode: string; itemName: string; salesPriceLc?: string | number | null }>>([]);
  const [warehouseOptions, setWarehouseOptions] = useState<Array<{ warehouseCode: string; name: string }>>([]);
  const [postingDate, setPostingDate] = useState(() => todayIso());
  const [remarks, setRemarks] = useState('Venta Mostrador POS');
  const [lines, setLines] = useState<PosLineDraft[]>([
    {
      id: 1,
      itemCode: '',
      description: '',
      quantity: '1',
      unitPrice: '0',
      warehouseCode: 'WH-01',
      taxCode: 'IVA10',
    },
  ]);

  const [cashPygTendered, setCashPygTendered] = useState('0');
  const [cashUsdTendered, setCashUsdTendered] = useState('0');
  const [usdExchangeRate, setUsdExchangeRate] = useState('7600');
  const [transferSumDoc, setTransferSumDoc] = useState('0');
  const [transferAccountCode, setTransferAccountCode] = useState('1.1.01.002');
  const [cardSumDoc, setCardSumDoc] = useState('0');
  const [cardVoucherNum, setCardVoucherNum] = useState('');
  const [checkSumDoc, setCheckSumDoc] = useState('0');

  const loadSessions = useCallback(async () => {
    try {
      setLoading(true);
      const [r, bpRes, invRes, whRes] = await Promise.all([
        mod05FetchJson<{ sessions: SlsPosSessionDto[] }>('/api/v1/sales/pos-sessions'),
        mod05FetchJson<{ items?: Array<{ bpCode: string; bpName: string; taxId?: string | null }> }>('/api/v1/business-partners?type=CUSTOMER').catch(() => ({ items: [] })),
        mod05FetchJson<{ items?: Array<{ itemCode: string; itemName: string; salesPriceLc?: string | number | null }> }>('/api/v1/inventory/items').catch(() => ({ items: [] })),
        mod05FetchJson<{ warehouses?: Array<{ warehouseCode: string; name: string }> }>('/api/v1/inventory/warehouses').catch(() => ({ warehouses: [] })),
      ]);
      const list = r.sessions ?? [];
      setSessions(list);
      const bps = Array.isArray(bpRes.items) ? bpRes.items : [];
      setCustomerOptions(bps);
      if (bps.length > 0) {
        setBpCode((prev) => (prev && bps.some((b) => b.bpCode === prev) ? prev : bps[0].bpCode));
      }
      const catalogItems = Array.isArray(invRes.items) ? invRes.items : [];
      setItemOptions(catalogItems);
      const whs = Array.isArray(whRes.warehouses) ? whRes.warehouses : [];
      setWarehouseOptions(whs);
      const defaultWh = whs[0]?.warehouseCode ?? 'WH-01';
      if (catalogItems.length > 0) {
        setLines((prev) =>
          prev.map((ln) =>
            ln.itemCode
              ? { ...ln, warehouseCode: ln.warehouseCode || defaultWh }
              : {
                  ...ln,
                  itemCode: catalogItems[0].itemCode,
                  description: catalogItems[0].itemName,
                  unitPrice: String(catalogItems[0].salesPriceLc ?? '0'),
                  warehouseCode: defaultWh,
                }
          )
        );
      }
      const open = list.find((s) => s.status === 'OPEN');
      if (open) {
        const expectedTotal =
          Number(open.openingFloatLc || 0) + Number(open.expectedCashLc || 0);
        setCountedCashLc(String(Math.round(expectedTotal)));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando turnos POS');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setPostingDate(todayIso());
    void loadSessions();
  }, [loadSessions]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === 'OPEN') ?? null,
    [sessions]
  );

  const invoiceEstimate = useMemo(() => {
    let netPyg = 0;
    let vatPyg = 0;
    for (const l of lines) {
      const q = Math.max(0, Number(l.quantity || 0));
      const p = Math.max(0, Number(l.unitPrice || 0));
      const lineNet = Math.round(q * p);
      const rate = l.taxCode === 'IVA10' ? 0.1 : l.taxCode === 'IVA5' ? 0.05 : 0;
      netPyg += lineNet;
      vatPyg += Math.round(lineNet * rate);
    }
    return { netPyg, vatPyg, totalPyg: netPyg + vatPyg };
  }, [lines]);

  useEffect(() => {
    if (!cashTouchedRef.current && Number(cashUsdTendered || 0) === 0 && Number(transferSumDoc || 0) === 0 && Number(cardSumDoc || 0) === 0 && Number(checkSumDoc || 0) === 0 && invoiceEstimate.totalPyg > 0) {
      setCashPygTendered(String(invoiceEstimate.totalPyg));
    }
  }, [cardSumDoc, cashUsdTendered, checkSumDoc, invoiceEstimate.totalPyg, transferSumDoc]);

  const posSettlement = useMemo(
    () =>
      computeParaguayPosSettlement2026({
        invoiceTotalPyg: invoiceEstimate.totalPyg,
        tenderedCashPyg: Number(cashPygTendered || 0),
        cashUsd: Number(cashUsdTendered || 0),
        usdExchangeRate: Number(usdExchangeRate || 7600),
        transferPyg: Number(transferSumDoc || 0),
        cardPyg: Number(cardSumDoc || 0),
        checkPyg: Number(checkSumDoc || 0),
      }),
    [
      invoiceEstimate.totalPyg,
      cashPygTendered,
      cashUsdTendered,
      usdExchangeRate,
      transferSumDoc,
      cardSumDoc,
      checkSumDoc,
    ]
  );

  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setErr(null);
      setOk(null);
      const r = await mod05FetchJson<{ session: SlsPosSessionDto }>('/api/v1/sales/pos-sessions', {
        method: 'POST',
        body: JSON.stringify({
          registerCode,
          cashierName,
          openingFloatLc,
        }),
      });
      setOk(`Turno #${r.session.sessionId} abierto en caja ${r.session.registerCode}.`);
      await loadSessions();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo abrir el turno POS');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseZ = async () => {
    if (!activeSession) return;
    try {
      setSubmitting(true);
      setErr(null);
      setOk(null);
      const r = await mod05FetchJson<{ session: SlsPosSessionDto }>(
        `/api/v1/sales/pos-sessions/${activeSession.sessionId}/close`,
        {
          method: 'POST',
          body: JSON.stringify({
            countedCashLc,
            closingDate: postingDate,
            remarks: zRemarks,
          }),
        }
      );
      setOk(
        `Cierre Z ejecutado en ${r.session.registerCode} (#${r.session.sessionId}). Diferencia arqueo: ${fmtPyg(r.session.cashVarianceLc)}.`
      );
      await loadSessions();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error ejecutando Cierre Z');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddLine = () => {
    const firstItem = itemOptions[0];
    setLines((prev) => [
      ...prev,
      {
        id: nextLineIdRef.current++,
        itemCode: firstItem?.itemCode ?? '',
        description: firstItem?.itemName ?? '',
        quantity: '1',
        unitPrice: firstItem?.salesPriceLc ? String(firstItem.salesPriceLc) : '0',
        warehouseCode: warehouseOptions[0]?.warehouseCode ?? 'WH-01',
        taxCode: 'IVA10',
      },
    ]);
  };

  const handleRemoveLine = (id: number) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  };

  const handlePosCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!posSettlement.valid || posSettlement.totalAppliedPyg <= 0) {
      setErr(posSettlement.error ?? 'Ingresá un monto de cobro mayor a cero.');
      return;
    }
    try {
      setSubmitting(true);
      setErr(null);
      setOk(null);
      const cardVal = Math.max(0, Math.round(Number(cardSumDoc || 0)));
      const res = await mod05FetchJson<{
        invoice: SalesDocHeaderSummaryDto;
        paymentTransId: number;
        reconNum: number;
        changeGivenLc?: string;
        receiptNumber?: string;
      }>('/api/v1/sales/invoices/with-payment', {
        method: 'POST',
        body: JSON.stringify({
          invoice: {
            bpCode: bpCode.trim(),
            postingDate,
            currencyCode: 'PYG',
            pySaleCondition: 'CONTADO',
            remarks,
            lines: lines.map((l) => ({
              itemCode: l.itemCode.trim(),
              description: l.description.trim() || l.itemCode.trim(),
              warehouseCode: l.warehouseCode.trim() || (warehouseOptions[0]?.warehouseCode ?? 'WH-01'),
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              taxCode: l.taxCode,
            })),
          },
          payment: {
            cashAccountCode: '1.1.01.001',
            tenderedCashDoc: String(posSettlement.totalCashTenderedPyg),
            transferAccountCode: transferAccountCode.trim() || '1.1.01.002',
            transferSumDoc: transferSumDoc || '0',
            checkSumDoc: checkSumDoc || '0',
            posSessionId: activeSession ? activeSession.sessionId : null,
            creditCards:
              cardVal > 0
                ? [{ voucherNum: cardVoucherNum.trim() || 'POS-VOUCHER', creditSumDoc: String(cardVal) }]
                : [],
          },
        }),
      });
      setOk(
        `Factura POS ${res.invoice.pyVoucherNumber ?? `#${res.invoice.docNum}`} · Recibo ${res.receiptNumber ?? `#${res.paymentTransId}`} · Recon #${res.reconNum}${Number(res.changeGivenLc ?? 0) > 0 ? ` · Vuelto ${fmtPyg(res.changeGivenLc)}` : ''}.`
      );
      const defaultItem = itemOptions[0];
      cashTouchedRef.current = false;
      setLines([
        {
          id: nextLineIdRef.current++,
          itemCode: defaultItem?.itemCode ?? '',
          description: defaultItem?.itemName ?? '',
          quantity: '1',
          unitPrice: defaultItem?.salesPriceLc ? String(defaultItem.salesPriceLc) : '0',
          warehouseCode: warehouseOptions[0]?.warehouseCode ?? 'WH-01',
          taxCode: 'IVA10',
        },
      ]);
      setCashUsdTendered('0');
      setTransferSumDoc('0');
      setCardSumDoc('0');
      setCardVoucherNum('');
      setCheckSumDoc('0');
      await loadSessions();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error en Factura + Pago Atómico');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className={STUDIO_CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.025em] text-[var(--studio-ink)]">
              Venta mostrador y cobro
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] mt-0.5">
              Facturación contado, cobro combinado, control de turno y cierre Z.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/erp/pos" className={STUDIO_PRIMARY_BTN}>
              <span>Abrir Terminal PDV Ágil</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
            {activeSession ? (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[#495F08] dark:text-[#B4D927] tabular-nums">
                Turno #{activeSession.sessionId} · {activeSession.registerCode} OPEN
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                Sin turno abierto
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadSessions()}
              className={`${MOD05_BTN_SECONDARY} min-h-[40px]`}
              disabled={loading}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      </div>

      <Mod05Notice error={err} ok={ok} />

      {/* Gestión de Turno / Cierre Z */}
      <div className={STUDIO_CARD}>
        {!activeSession ? (
          <form onSubmit={(e) => void handleOpenSession(e)} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label htmlFor="pos-reg" className={STUDIO_LABEL}>
                Código Caja / Punto
              </label>
              <input
                id="pos-reg"
                type="text"
                value={registerCode}
                onChange={(e) => setRegisterCode(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] font-mono`}
                required
              />
            </div>
            <div>
              <label htmlFor="pos-cashier" className={STUDIO_LABEL}>
                Cajero Asignado
              </label>
              <input
                id="pos-cashier"
                type="text"
                value={cashierName}
                onChange={(e) => setCashierName(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px]`}
                required
              />
            </div>
            <div>
              <label htmlFor="pos-float" className={STUDIO_LABEL}>
                Fondo Inicial Apertura (Gs.)
              </label>
              <input
                id="pos-float"
                type="number"
                min={0}
                value={openingFloatLc}
                onChange={(e) => setOpeningFloatLc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className={STUDIO_PRIMARY_BTN}
            >
              <Unlock className="w-4 h-4" />
              <span>Abrir Turno de Caja</span>
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 tabular-nums">
              <div className={STUDIO_PANEL}>
                <div className="text-[11px] text-[var(--studio-muted)]">Fondo Inicial</div>
                <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                  {fmtPyg(activeSession.openingFloatLc)}
                </div>
              </div>
              <div className={STUDIO_PANEL}>
                <div className="text-[11px] text-[var(--studio-muted)]">Efectivo Esperado</div>
                <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                  {fmtPyg(Number(activeSession.openingFloatLc) + Number(activeSession.expectedCashLc))}
                </div>
              </div>
              <div className={STUDIO_PANEL}>
                <div className="text-[11px] text-[var(--studio-muted)]">Transferencias SIPAP</div>
                <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                  {fmtPyg(activeSession.expectedTransferLc)}
                </div>
              </div>
              <div className={STUDIO_PANEL}>
                <div className="text-[11px] text-[var(--studio-muted)]">Tarjetas POS</div>
                <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                  {fmtPyg(activeSession.expectedCardLc)}
                </div>
              </div>
              <div className={STUDIO_PANEL}>
                <div className="text-[11px] text-[var(--studio-muted)]">Cheques / Retenciones</div>
                <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                  {fmtPyg(Number(activeSession.expectedCheckLc) + Number(activeSession.expectedWhtLc))}
                </div>
              </div>
              <div className={STUDIO_PANEL}>
                <div className="text-[11px] text-[var(--studio-muted)]">Tickets Emitidos</div>
                <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                  {activeSession.salesCount} ({fmtPyg(activeSession.totalSalesLc)})
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end pt-2 border-t border-[var(--studio-border)]">
              <div>
                <label htmlFor="pos-counted-cash" className={STUDIO_LABEL}>
                  Efectivo Contado Físico en Gaveta (Gs.)
                </label>
                <input
                  id="pos-counted-cash"
                  type="number"
                  min={0}
                  value={countedCashLc}
                  onChange={(e) => setCountedCashLc(e.target.value)}
                  className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="pos-z-remarks" className={STUDIO_LABEL}>
                  Observación de Arqueo / Cierre Z
                </label>
                <input
                  id="pos-z-remarks"
                  type="text"
                  value={zRemarks}
                  onChange={(e) => setZRemarks(e.target.value)}
                  className={`${MOD05_INPUT} w-full min-h-[40px]`}
                />
              </div>
              <button
                type="button"
                onClick={() => void handleCloseZ()}
                disabled={submitting}
                className={`${MOD05_BTN_PRIMARY} min-h-[40px] justify-center`}
              >
                <Lock className="w-4 h-4" />
                <span>Ejecutar Cierre Z de Caja</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Formulario Factura + Pago Atómico */}
      <form onSubmit={(e) => void handlePosCheckout(e)} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${STUDIO_CARD} lg:col-span-7 space-y-3`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)]">
              Detalle de Venta Mostrador
            </h3>
            <button
              type="button"
              onClick={handleAddLine}
              className={`${MOD05_BTN_SECONDARY} text-[12px]`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar línea</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="pos-bp" className={STUDIO_LABEL}>
                Cliente
              </label>
              {customerOptions.length > 0 ? (
                <select
                  id="pos-bp"
                  value={bpCode}
                  onChange={(e) => setBpCode(e.target.value)}
                  className={`${MOD05_INPUT} w-full min-h-[40px]`}
                  required
                >
                  {customerOptions.map((c) => (
                    <option key={c.bpCode} value={c.bpCode}>
                      {c.bpCode} — {c.bpName}{c.taxId ? ` (${c.taxId})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="pos-bp"
                  type="text"
                  value={bpCode}
                  onChange={(e) => setBpCode(e.target.value)}
                  className={`${MOD05_INPUT} w-full min-h-[40px]`}
                  required
                />
              )}
            </div>
            <div>
              <label htmlFor="pos-date" className={STUDIO_LABEL}>
                Fecha Emisión
              </label>
              <input
                id="pos-date"
                type="date"
                value={postingDate}
                onChange={(e) => setPostingDate(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
                required
              />
            </div>
            <div>
              <label htmlFor="pos-remarks" className={STUDIO_LABEL}>
                Concepto / Referencia
              </label>
              <input
                id="pos-remarks"
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px]`}
              />
            </div>
          </div>

          <div className="space-y-2">
            {lines.map((line, idx) => (
              <div
                key={line.id}
                className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]"
              >
                <div className="col-span-2 sm:col-span-3">
                  <label htmlFor={`pos-item-${line.id}`} className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    Artículo #{idx + 1}
                  </label>
                  {itemOptions.length > 0 ? (
                    <select
                      id={`pos-item-${line.id}`}
                      value={line.itemCode}
                      onChange={(e) => {
                        const chosen = itemOptions.find((it) => it.itemCode === e.target.value);
                        setLines((prev) =>
                          prev.map((l) =>
                            l.id === line.id
                              ? {
                                  ...l,
                                  itemCode: e.target.value,
                                  description: chosen?.itemName ?? e.target.value,
                                  unitPrice:
                                    chosen && chosen.salesPriceLc !== undefined && chosen.salesPriceLc !== null && Number(chosen.salesPriceLc) > 0
                                      ? String(chosen.salesPriceLc)
                                      : '0',
                                  warehouseCode: l.warehouseCode || (warehouseOptions[0]?.warehouseCode ?? 'WH-01'),
                                }
                              : l
                          )
                        );
                      }}
                      className={`${MOD05_INPUT} w-full`}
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
                      id={`pos-item-${line.id}`}
                      type="text"
                      value={line.itemCode}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) => (l.id === line.id ? { ...l, itemCode: e.target.value } : l))
                        )
                      }
                      placeholder="Código SKU"
                      className={`${MOD05_INPUT} w-full`}
                      required
                    />
                  )}
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label htmlFor={`pos-qty-${line.id}`} className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    Cant.
                  </label>
                  <input
                    id={`pos-qty-${line.id}`}
                    type="number"
                    min="0.01"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, quantity: e.target.value } : l))
                      )
                    }
                    className={`${MOD05_INPUT} w-full tabular-nums`}
                    required
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <label htmlFor={`pos-price-${line.id}`} className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    Precio Neto Gs.
                  </label>
                  <input
                    id={`pos-price-${line.id}`}
                    type="number"
                    min={0}
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, unitPrice: e.target.value } : l))
                      )
                    }
                    className={`${MOD05_INPUT} w-full tabular-nums`}
                    required
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <label htmlFor={`pos-tax-${line.id}`} className="block text-[10.5px] text-[var(--studio-muted)] mb-0.5">
                    IVA
                  </label>
                  <select
                    id={`pos-tax-${line.id}`}
                    value={line.taxCode}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id
                            ? { ...l, taxCode: e.target.value as 'IVA10' | 'IVA5' | 'EXENTO' }
                            : l
                        )
                      )
                    }
                    className={`${MOD05_INPUT} w-full`}
                  >
                    <option value="IVA10">10%</option>
                    <option value="IVA5">5%</option>
                    <option value="EXENTO">Exenta</option>
                  </select>
                </div>
                <div className="col-span-1 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleRemoveLine(line.id)}
                    aria-label={`Eliminar línea ${idx + 1}`}
                    disabled={lines.length <= 1}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-[8px] border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-red-500 disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex flex-wrap items-center justify-between gap-2 text-[13px] tabular-nums">
            <span className="text-[var(--studio-muted)]">
              Subtotal Neto: {fmtPyg(invoiceEstimate.netPyg)} · IVA Estimado: {fmtPyg(invoiceEstimate.vatPyg)}
            </span>
            <strong className="text-[15px] font-bold text-[var(--studio-ink)]">
              Total a Cobrar: {fmtPyg(invoiceEstimate.totalPyg)}
            </strong>
          </div>
        </div>

        <div className={`${STUDIO_CARD} lg:col-span-5 space-y-3`}>
          <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] pb-2 border-b border-[var(--studio-border)] flex items-center gap-1.5">
            <Banknote className="w-4 h-4 text-[#6E8B14]" />
            <span>Medios de pago</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label htmlFor="pos-cash-pyg" className="text-[11.5px] font-semibold text-[var(--studio-body)]">
                  Efectivo Recibido PYG
                </label>
                <button
                  type="button"
                  onClick={() => {
                    cashTouchedRef.current = true;
                    setCashPygTendered(String(invoiceEstimate.totalPyg));
                  }}
                  className="text-[11px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer"
                >
                  Exacto
                </button>
              </div>
              <input
                id="pos-cash-pyg"
                type="number"
                min={0}
                value={cashPygTendered}
                onChange={(e) => {
                  cashTouchedRef.current = true;
                  setCashPygTendered(e.target.value);
                }}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="pos-cash-usd" className={STUDIO_LABEL}>
                Efectivo USD (T/C {usdExchangeRate})
              </label>
              <input
                id="pos-cash-usd"
                type="number"
                min={0}
                step="0.01"
                value={cashUsdTendered}
                onChange={(e) => setCashUsdTendered(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="pos-usd-rate" className={STUDIO_LABEL}>
                Tipo Cambio Efectivo USD
              </label>
              <input
                id="pos-usd-rate"
                type="number"
                min={1}
                value={usdExchangeRate}
                onChange={(e) => setUsdExchangeRate(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="pos-sipap" className={STUDIO_LABEL}>
                Transferencia SIPAP / QR (Gs.)
              </label>
              <input
                id="pos-sipap"
                type="number"
                min={0}
                value={transferSumDoc}
                onChange={(e) => setTransferSumDoc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="pos-card-amt" className={STUDIO_LABEL}>
                Tarjeta Débito/Crédito (Gs.)
              </label>
              <input
                id="pos-card-amt"
                type="number"
                min={0}
                value={cardSumDoc}
                onChange={(e) => setCardSumDoc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="pos-card-voucher" className={STUDIO_LABEL}>
                Cupón / Lote POS
              </label>
              <input
                id="pos-card-voucher"
                type="text"
                value={cardVoucherNum}
                onChange={(e) => setCardVoucherNum(e.target.value)}
                placeholder="Ej. L01-0045"
                className={`${MOD05_INPUT} w-full min-h-[40px] font-mono`}
              />
            </div>
            <div>
              <label htmlFor="pos-check" className={STUDIO_LABEL}>
                Cheque al Día (Gs.)
              </label>
              <input
                id="pos-check"
                type="number"
                min={0}
                value={checkSumDoc}
                onChange={(e) => setCheckSumDoc(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="pos-bank-acct" className={STUDIO_LABEL}>
                Cuenta Banco SIPAP
              </label>
              <input
                id="pos-bank-acct"
                type="text"
                value={transferAccountCode}
                onChange={(e) => setTransferAccountCode(e.target.value)}
                className={`${MOD05_INPUT} w-full min-h-[40px] font-mono`}
              />
            </div>
          </div>

          <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-1 text-[12.5px] tabular-nums">
            <div className="flex justify-between">
              <span className="text-[var(--studio-muted)]">Medios no efectivo:</span>
              <span className="text-[var(--studio-body)]">{fmtPyg(posSettlement.nonCashTotalPyg)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--studio-muted)]">Efectivo aplicado:</span>
              <span className="text-[var(--studio-body)]">{fmtPyg(posSettlement.appliedCashPyg)}</span>
            </div>
            <div className="flex justify-between font-bold text-[#495F08] dark:text-[#B4D927]">
              <span>Vuelto al cliente:</span>
              <span>{fmtPyg(posSettlement.changeGivenPyg)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--studio-muted)]">Saldo pendiente post-cobro:</span>
              <span className="text-[var(--studio-ink)]">{fmtPyg(posSettlement.remainingOpenPyg)}</span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !posSettlement.valid || posSettlement.totalAppliedPyg <= 0}
            aria-busy={submitting}
            className={`${STUDIO_PRIMARY_BTN} w-full`}
          >
            <CreditCard className="w-4 h-4" />
            <span>{submitting ? 'Procesando POS...' : 'Emitir Factura + Cobro Atómico'}</span>
          </button>
        </div>
      </form>

      {/* Historial de Turnos POS y Cierres Z */}
      <div className={STUDIO_CARD}>
        <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] pb-2 mb-3 border-b border-[var(--studio-border)]">
          Turnos y cierres Z
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Turno</th>
                <th className="py-2 pr-3">Caja / Cajero</th>
                <th className="py-2 pr-3 text-right">Fondo Inicial</th>
                <th className="py-2 pr-3 text-right">Efectivo Cobrado</th>
                <th className="py-2 pr-3 text-right">Arqueo Contado</th>
                <th className="py-2 pr-3 text-right">Diferencia Z</th>
                <th className="py-2 pr-3 text-right">Ventas</th>
                <th className="py-2 pl-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-5 text-center text-[var(--studio-muted)]">
                    No hay turnos de caja registrados todavía.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.sessionId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono tabular-nums text-[var(--studio-ink)]">
                      #{s.sessionId}
                    </td>
                    <td className="py-2 pr-3">
                      <span className="font-mono font-semibold text-[var(--studio-ink)]">
                        {s.registerCode}
                      </span>{' '}
                      <span className="text-[var(--studio-muted)]">· {s.cashierName}</span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-body)]">
                      {fmtPyg(s.openingFloatLc)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-body)]">
                      {fmtPyg(s.expectedCashLc)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">
                      {s.countedCashLc !== null ? fmtPyg(s.countedCashLc) : '—'}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-muted)]">
                      {s.cashVarianceLc !== null ? fmtPyg(s.cashVarianceLc) : '—'}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">
                      {s.salesCount} ({fmtPyg(s.totalSalesLc)})
                    </td>
                    <td className="py-2 pl-2">
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono border border-[var(--studio-border)] text-[var(--studio-body)]">
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
