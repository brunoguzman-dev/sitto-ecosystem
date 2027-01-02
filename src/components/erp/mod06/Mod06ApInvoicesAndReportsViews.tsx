'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ClipboardCheck,
  DollarSign,
  FileCheck2,
  FileMinus2,
  Play,
  Repeat,
  Trash2,
} from 'lucide-react';
import { ErpResponsiveTable } from '@/components/erp/core';
import {
  MOD06_BTN_DANGER,
  MOD06_BTN_PRIMARY,
  MOD06_BTN_SECONDARY,
  MOD06_INPUT,
  Mod06Notice,
  Mod06RelationshipMapButton,
  fmtPyg,
  mod06FetchJson,
  mod06StopSubmit,
  type Mod06OverviewData,
} from './mod06-client';

// ----------------------------------------------------------------------------
// 10 & 11. Solicitud de Anticipo (204 REQUEST) y Factura de Anticipo (204 INVOICE)
// ----------------------------------------------------------------------------
function Mod06DownPaymentsSharedView({ dpType }: { dpType: 'REQUEST' | 'INVOICE' }) {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('7550');
  const [netAmountFc, setNetAmountFc] = useState('4000');
  const [taxCode, setTaxCode] = useState('IVA10');
  const [markAsPaid, setMarkAsPaid] = useState(dpType === 'INVOICE');
  const [remarks, setRemarks] = useState('Anticipo contractual a proveedor');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, res] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ downPayments: Array<Record<string, unknown>> }>(
          `/api/v1/purchasing/down-payments?dpType=${dpType}`
        ),
      ]);
      setOverview(ov);
      setRows(res.downPayments);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando anticipos.', ok: null });
    }
  }, [bpCode, dpType]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ docNum: number; grossAmountLc: string }>(
        '/api/v1/purchasing/down-payments',
        {
          method: 'POST',
          body: JSON.stringify({
            dpType,
            bpCode,
            currencyCode,
            exchangeRate,
            netAmountFc,
            taxCode,
            markAsPaid: dpType === 'INVOICE' ? markAsPaid : false,
            remarks,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `${dpType === 'REQUEST' ? 'Solicitud' : 'Factura'} de Anticipo #${res.docNum} creada por Gs. ${fmtPyg(res.grossAmountLc)}.`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando anticipo.', ok: null });
    }
  };

  const payDp = async (docEntry: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod06FetchJson(`/api/v1/purchasing/down-payments/${docEntry}/pay`, { method: 'POST', body: '{}' });
      setNotice({ error: null, ok: `Anticipo #${docEntry} pagado y habilitado para aplicar a facturas.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error registrando pago de anticipo.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          {dpType === 'REQUEST'
            ? 'Solicitudes de Anticipo a Proveedores'
            : 'Facturas de Anticipo a Proveedores'}
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          {dpType === 'REQUEST'
            ? 'Autorización previa de pago anticipado antes de emitir factura.'
            : 'Registrá el anticipo pagado para aplicarlo luego en facturas finales.'}
        </p>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
            <span>Proveedor</span>
            <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
              {(overview?.vendors ?? []).map((v) => <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Moneda</span>
            <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={MOD06_INPUT}>
              <option value="USD">USD</option>
              <option value="PYG">PYG</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Importe Neto ({currencyCode})</span>
            <input type="number" step="0.01" value={netAmountFc} onChange={(e) => setNetAmountFc(e.target.value)} className={MOD06_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Impuesto</span>
            <select value={taxCode} onChange={(e) => setTaxCode(e.target.value)} className={MOD06_INPUT}>
              <option value="IVA10">IVA 10%</option>
              <option value="IVA5">IVA 5%</option>
              <option value="EXENTO">EXENTO</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <input
              aria-label="Observaciones de anticipo"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className={`${MOD06_INPUT} w-full sm:w-72`}
            />
            {dpType === 'INVOICE' && (
              <label className="inline-flex items-center gap-2 text-[12px] font-semibold cursor-pointer">
                <input type="checkbox" checked={markAsPaid} onChange={(e) => setMarkAsPaid(e.target.checked)} />
                <span>Registrar Pago Bancario Inmediato (Pago 46)</span>
              </label>
            )}
          </div>
          <button type="submit" className={MOD06_BTN_PRIMARY}>
            {dpType === 'REQUEST' ? <DollarSign className="w-4 h-4" /> : <ClipboardCheck className="w-4 h-4" />}
            <span>{dpType === 'REQUEST' ? 'Crear Solicitud de Anticipo' : 'Contabilizar Factura Anticipo'}</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Anticipo #</th>
                <th className="py-2 pr-3">Proveedor</th>
                <th className="py-2 pr-3 text-right">Bruto PYG</th>
                <th className="py-2 pr-3 text-right">Pagado PYG</th>
                <th className="py-2 pr-3 text-right">Disponible PYG</th>
                <th className="py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={String(r.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">DP-{String(r.doc_num)}</td>
                  <td className="py-2 pr-3">{String(r.bp_name)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.gross_amount_lc))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.paid_amount_lc))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-bold text-[#556D10] dark:text-[#D9F99D]">
                    Gs. {fmtPyg(String(r.available_to_draw_lc))}
                  </td>
                  <td className="py-2 text-right">
                    {dpType === 'INVOICE' && Number(r.paid_amount_lc ?? 0) < Number(r.gross_amount_lc ?? 0) && (
                      <button type="button" onClick={() => void payDp(Number(r.doc_entry))} className={MOD06_BTN_SECONDARY}>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                        <span>Pagar Anticipo</span>
                      </button>
                    )}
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

export function Mod06DownPaymentRequestsView() {
  return <Mod06DownPaymentsSharedView dpType="REQUEST" />;
}

export function Mod06DownPaymentInvoicesView() {
  return <Mod06DownPaymentsSharedView dpType="INVOICE" />;
}

// ----------------------------------------------------------------------------
// 12 & 13. Factura de Proveedores (18) y Factura de Reserva (18R)
// ----------------------------------------------------------------------------
function Mod06ApInvoicesSharedView({ isReserveMode }: { isReserveMode: boolean }) {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [openGrpos, setOpenGrpos] = useState<Array<Record<string, unknown>>>([]);
  const [availableDps, setAvailableDps] = useState<Array<Record<string, unknown>>>([]);
  const [sourceMode, setSourceMode] = useState<'DIRECT' | 'GRPO'>(isReserveMode ? 'DIRECT' : 'GRPO');
  const [selectedGrpoEntry, setSelectedGrpoEntry] = useState('');
  const [grpoPriceOverrideFc, setGrpoPriceOverrideFc] = useState('');
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [bpRefNum, setBpRefNum] = useState(`001-002-${Math.floor(100000 + Math.random() * 800000)}`);
  const [vendorTimbrado, setVendorTimbrado] = useState('16849201');
  const [vendorTimbradoValidTo, setVendorTimbradoValidTo] = useState('2027-12-31');
  const [docType, setDocType] = useState<'ITEM' | 'SERVICE'>('ITEM');
  const [apDirectLines, setApDirectLines] = useState<
    Array<{ itemCode: string; description: string; quantity: string; unitPriceFc: string; taxCode: string }>
  >([{ itemCode: 'IND-001', description: 'Servicio Técnico Especializado', quantity: '5', unitPriceFc: '1080', taxCode: 'IVA10' }]);
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('7550');
  const [taxCode, setTaxCode] = useState('IVA10');
  const [selectedWhts, setSelectedWhts] = useState<string[]>([]);
  const [selectedDpEntry, setSelectedDpEntry] = useState('');
  const [dpDrawAmountLc, setDpDrawAmountLc] = useState('');
  const [lastResult, setLastResult] = useState<{
    priceDiffLc: string;
    fxDiffLc: string;
    invDiffPortionLc: string;
    cogsDiffPortionLc: string;
    createdAssetCodes: string[];
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const loadAvailableDps = useCallback(async (bpId: number) => {
    try {
      const res = await mod06FetchJson<{ availableDownPayments: Array<Record<string, unknown>> }>(
        `/api/v1/purchasing/down-payments/available/${bpId}`
      );
      setAvailableDps(res.availableDownPayments);
    } catch {
      setAvailableDps([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [ov, invRes, gRes] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ invoices: Array<Record<string, unknown>> }>(
          `/api/v1/purchasing/invoices?isReserve=${isReserveMode ? 'true' : 'false'}`
        ),
        mod06FetchJson<{ goodsReceipts: Array<Record<string, unknown>> }>('/api/v1/purchasing/goods-receipts'),
      ]);
      setOverview(ov);
      setInvoices(invRes.invoices);
      const pendingG = gRes.goodsReceipts.filter((g) => String(g.cancel_status) === 'NONE' && String(g.doc_status) === 'OPEN');
      setOpenGrpos(pendingG);
      if (!isReserveMode && pendingG.length) {
        const stillValid = pendingG.some((g) => String(g.doc_entry) === selectedGrpoEntry);
        const pickedGrpo = stillValid
          ? pendingG.find((g) => String(g.doc_entry) === selectedGrpoEntry)!
          : pendingG[0];
        if (!stillValid) {
          setSelectedGrpoEntry(String(pickedGrpo.doc_entry));
          setGrpoPriceOverrideFc('');
          setSourceMode('GRPO');
        }
        if (sourceMode === 'GRPO' || !stillValid) {
          if (pickedGrpo.currency_code) setCurrencyCode(String(pickedGrpo.currency_code));
          if (pickedGrpo.exchange_rate) setExchangeRate(String(pickedGrpo.exchange_rate));
          if (pickedGrpo.bp_id) await loadAvailableDps(Number(pickedGrpo.bp_id));
        }
      } else if (pendingG.length === 0) {
        setSelectedGrpoEntry('');
        setSourceMode('DIRECT');
      }
      if (isReserveMode || sourceMode === 'DIRECT' || pendingG.length === 0) {
        const curVendor = ov.vendors.find((v) => v.bpCode === bpCode) ?? ov.vendors[0];
        if (curVendor) {
          setBpCode(curVendor.bpCode);
          await loadAvailableDps(curVendor.bpId);
        }
      }
      if (ov.items.length) {
        setApDirectLines((prev) =>
          prev.map((l) =>
            ov.items.some((i) => i.itemCode === l.itemCode) ? l : { ...l, itemCode: ov.items[0].itemCode }
          )
        );
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando facturas.', ok: null });
    }
  }, [bpCode, isReserveMode, loadAvailableDps, selectedGrpoEntry, sourceMode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      let body: Record<string, unknown>;
      if (!isReserveMode && sourceMode === 'GRPO' && selectedGrpoEntry) {
        const g = openGrpos.find((x) => String(x.doc_entry) === selectedGrpoEntry);
        const grpoOpenLines = ((g?.lines as Array<Record<string, unknown>>) ?? []).filter(
          (l) => Number(l.open_qty ?? 0) > 0
        );
        const overrideNum = Number(grpoPriceOverrideFc);
        const lines = grpoOpenLines.map((l) => ({
          baseObjType: 20,
          baseDocEntry: Number(selectedGrpoEntry),
          baseLineNum: Number(l.line_num),
          itemCode: String(l.item_code),
          quantity: String(l.open_qty),
          unitPriceFc:
            grpoPriceOverrideFc.trim() !== '' &&
            Number.isFinite(overrideNum) &&
            overrideNum > 0 &&
            grpoOpenLines.length === 1
              ? grpoPriceOverrideFc.trim()
              : String(l.unit_price_fc),
          taxCode,
        }));
        body = {
          bpId: Number(g?.bp_id),
          bpRefNum,
          vendorTimbrado,
          vendorTimbradoValidTo: vendorTimbradoValidTo || null,
          isReserveInvoice: false,
          currencyCode,
          exchangeRate,
          postingDate: new Date().toISOString().slice(0, 10),
          whtCodes: selectedWhts,
          downPaymentsToDraw:
            selectedDpEntry && Number(dpDrawAmountLc) > 0
              ? [{ dpDocEntry: Number(selectedDpEntry), drawnGrossLc: dpDrawAmountLc }]
              : [],
          baseObjType: 20,
          baseDocEntry: Number(selectedGrpoEntry),
          lines,
        };
      } else {
        body = {
          bpCode,
          bpRefNum,
          vendorTimbrado,
          vendorTimbradoValidTo: vendorTimbradoValidTo || null,
          docType,
          isReserveInvoice: isReserveMode,
          currencyCode,
          exchangeRate,
          postingDate: new Date().toISOString().slice(0, 10),
          whtCodes: selectedWhts,
          downPaymentsToDraw:
            selectedDpEntry && Number(dpDrawAmountLc) > 0
              ? [{ dpDocEntry: Number(selectedDpEntry), drawnGrossLc: dpDrawAmountLc }]
              : [],
          lines: apDirectLines.map((l) =>
            docType === 'ITEM'
              ? { itemCode: l.itemCode, quantity: l.quantity, unitPriceFc: l.unitPriceFc, taxCode: l.taxCode }
              : { description: l.description || 'Servicio Técnico', quantity: l.quantity, unitPriceFc: l.unitPriceFc, taxCode: l.taxCode }
          ),
        };
      }

      const res = await mod06FetchJson<{
        docNum: number;
        netPayableLc: string;
        priceDiffLc: string;
        fxDiffLc: string;
        invDiffPortionLc: string;
        cogsDiffPortionLc: string;
        createdAssetCodes: string[];
      }>('/api/v1/purchasing/invoices', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setLastResult(res);
      setNotice({
        error: null,
        ok: `${isReserveMode ? 'Factura Reserva 18R' : 'Factura Proveedor'} #${res.docNum} contabilizada. CxP Neto: Gs. ${fmtPyg(res.netPayableLc)}.`,
      });
      setGrpoPriceOverrideFc('');
      setApDirectLines([
        {
          itemCode: overview?.items[0]?.itemCode ?? 'IND-001',
          description: 'Servicio Técnico Especializado',
          quantity: '1',
          unitPriceFc: '0',
          taxCode: 'IVA10',
        },
      ]);
      setBpRefNum(`001-002-${Math.floor(100000 + Math.random() * 800000)}`);
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error contabilizando factura.', ok: null });
    }
  };

  const cancelInv = async (docEntry: number) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ restoredDownPaymentLc: string }>(
        `/api/v1/purchasing/invoices/${docEntry}/cancel`,
        { method: 'POST', body: JSON.stringify({ reason: 'Anulación desde UI Compras' }) }
      );
      setNotice({
        error: null,
        ok: `Factura #${docEntry} cancelada, recepción reabierta y anticipos restaurados (Gs. ${fmtPyg(res.restoredDownPaymentLc)}).`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error anulando factura.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
            {isReserveMode
              ? 'Facturas de Reserva de Proveedores'
              : 'Facturas de Proveedores'}
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            {isReserveMode
              ? 'Registrá la cuenta por pagar sin mover inventario hasta recibir la mercadería.'
              : 'Registro de facturas con control de duplicados, retenciones y anticipos.'}
          </p>
        </div>
        {isReserveMode && (
          <Link href="/erp/purchasing/goods-receipts" className={MOD06_BTN_SECONDARY}>
            <span>Recibir Mercancía de Reserva</span>
          </Link>
        )}
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        {!isReserveMode && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSourceMode('GRPO')}
              className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
                sourceMode === 'GRPO'
                  ? 'bg-[#556D10] text-white border-[#556D10]'
                  : 'studio-elevated text-[var(--studio-ink)] border-[var(--studio-border)]'
              }`}
            >
              Basada en Recepción Pendiente ({openGrpos.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('DIRECT')}
              className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
                sourceMode === 'DIRECT'
                  ? 'bg-[#556D10] text-white border-[#556D10]'
                  : 'studio-elevated text-[var(--studio-ink)] border-[var(--studio-border)]'
              }`}
            >
              Factura Directa (Artículos / Activo Fijo / Servicio)
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {!isReserveMode && sourceMode === 'GRPO' ? (
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Recepción Base a Facturar</span>
              <select
                value={selectedGrpoEntry}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedGrpoEntry(val);
                  setGrpoPriceOverrideFc('');
                  const picked = openGrpos.find((x) => String(x.doc_entry) === val);
                  if (picked) {
                    if (picked.currency_code) setCurrencyCode(String(picked.currency_code));
                    if (picked.exchange_rate) setExchangeRate(String(picked.exchange_rate));
                    if (picked.bp_id) void loadAvailableDps(Number(picked.bp_id));
                  }
                }}
                className={MOD06_INPUT}
              >
                {openGrpos.map((g) => (
                  <option key={String(g.doc_entry)} value={String(g.doc_entry)}>
                    REC-{String(g.doc_num)} — {String(g.bp_name)} (Gs. {fmtPyg(String(g.subtotal_lc))})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Proveedor</span>
              <select
                value={bpCode}
                onChange={(e) => {
                  const code = e.target.value;
                  setBpCode(code);
                  const found = overview?.vendors.find((v) => v.bpCode === code);
                  if (found) void loadAvailableDps(found.bpId);
                }}
                className={MOD06_INPUT}
              >
                {(overview?.vendors ?? []).map((v) => <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Nro. Factura Proveedor (Guardia Duplicados)</span>
            <input value={bpRefNum} onChange={(e) => setBpRefNum(e.target.value)} className={MOD06_INPUT} required />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Timbrado DNIT (8 dígitos)</span>
            <input value={vendorTimbrado} onChange={(e) => setVendorTimbrado(e.target.value)} maxLength={8} className={`${MOD06_INPUT} font-mono tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Vigencia Timbrado Hasta</span>
            <input type="date" value={vendorTimbradoValidTo} onChange={(e) => setVendorTimbradoValidTo(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {sourceMode === 'DIRECT' && (
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Tipo de Documento</span>
              <select value={docType} onChange={(e) => setDocType(e.target.value as 'ITEM' | 'SERVICE')} className={MOD06_INPUT}>
                <option value="ITEM">Artículos / Inventario / AF</option>
                <option value="SERVICE">Servicios</option>
              </select>
            </label>
          )}
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Moneda / TC</span>
            <div className="flex gap-1.5">
              <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={MOD06_INPUT}>
                <option value="USD">USD</option>
                <option value="PYG">PYG</option>
              </select>
              <input aria-label="Tipo de cambio" type="number" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} disabled={currencyCode === 'PYG'} />
            </div>
          </label>
          {!isReserveMode && sourceMode === 'GRPO' && (
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Ajustar Precio 1ra Línea (opc., {currencyCode})</span>
              <input
                type="number"
                step="0.01"
                placeholder="Usar precio de la recepción"
                value={grpoPriceOverrideFc}
                onChange={(e) => setGrpoPriceOverrideFc(e.target.value)}
                className={`${MOD06_INPUT} tabular-nums`}
              />
            </label>
          )}
        </div>

        {(isReserveMode || sourceMode === 'DIRECT') && (
          <div className="space-y-2">
            {apDirectLines.map((ln, idx) => (
              <div key={idx} className="grid grid-cols-1 md:grid-cols-6 gap-2 items-end">
                {docType === 'ITEM' ? (
                  <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
                    <span>Artículo #{idx + 1}</span>
                    <select
                      value={ln.itemCode}
                      onChange={(e) => {
                        const next = [...apDirectLines];
                        next[idx] = { ...ln, itemCode: e.target.value };
                        setApDirectLines(next);
                      }}
                      className={MOD06_INPUT}
                    >
                      {(overview?.items ?? []).map((it) => (
                        <option key={it.itemId} value={it.itemCode}>{it.itemCode} — {it.name}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
                    <span>Descripción Servicio #{idx + 1}</span>
                    <input
                      value={ln.description}
                      onChange={(e) => {
                        const next = [...apDirectLines];
                        next[idx] = { ...ln, description: e.target.value };
                        setApDirectLines(next);
                      }}
                      className={MOD06_INPUT}
                    />
                  </label>
                )}
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Cantidad</span>
                  <input
                    type="number"
                    step="0.01"
                    value={ln.quantity}
                    onChange={(e) => {
                      const next = [...apDirectLines];
                      next[idx] = { ...ln, quantity: e.target.value };
                      setApDirectLines(next);
                    }}
                    className={`${MOD06_INPUT} tabular-nums`}
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Precio Unit. ({currencyCode})</span>
                  <input
                    type="number"
                    step="0.01"
                    value={ln.unitPriceFc}
                    onChange={(e) => {
                      const next = [...apDirectLines];
                      next[idx] = { ...ln, unitPriceFc: e.target.value };
                      setApDirectLines(next);
                    }}
                    className={`${MOD06_INPUT} tabular-nums`}
                  />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>IVA</span>
                  <select
                    value={ln.taxCode}
                    onChange={(e) => {
                      const next = [...apDirectLines];
                      next[idx] = { ...ln, taxCode: e.target.value };
                      setApDirectLines(next);
                    }}
                    className={MOD06_INPUT}
                  >
                    <option value="IVA10">IVA 10%</option>
                    <option value="IVA5">IVA 5%</option>
                    <option value="EXENTO">Exento</option>
                  </select>
                </label>
                {apDirectLines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setApDirectLines(apDirectLines.filter((_, i) => i !== idx))}
                    className={MOD06_BTN_SECONDARY}
                  >
                    Quitar
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setApDirectLines([
                  ...apDirectLines,
                  {
                    itemCode: overview?.items[0]?.itemCode ?? 'IND-001',
                    description: 'Servicio / Gasto Operativo',
                    quantity: '1',
                    unitPriceFc: '0',
                    taxCode,
                  },
                ])
              }
              className={MOD06_BTN_SECONDARY}
            >
              + Agregar línea
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div className="space-y-1 text-[12px] font-semibold">
            <span>Retenciones (WHT)</span>
            <div className="flex flex-wrap gap-2 pt-1">
              {(overview?.whtCodes ?? []).map((w) => {
                const active = selectedWhts.includes(w.code);
                return (
                  <button
                    key={w.wht_code_id}
                    type="button"
                    onClick={() =>
                      setSelectedWhts((prev) =>
                        prev.includes(w.code) ? prev.filter((x) => x !== w.code) : [...prev, w.code]
                      )
                    }
                    className={`px-2 py-1 rounded-[6px] text-[11px] font-semibold border cursor-pointer ${
                      active
                        ? 'bg-[#556D10] text-white border-[#556D10]'
                        : 'studio-elevated border-[var(--studio-border)]'
                    }`}
                  >
                    {w.code}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="space-y-1 text-[12px] font-semibold">
            <span>Aplicar Anticipo Pagado ({availableDps.length} disp.)</span>
            <div className="flex gap-1.5">
              <select value={selectedDpEntry} onChange={(e) => setSelectedDpEntry(e.target.value)} className={MOD06_INPUT}>
                <option value="">Ninguno</option>
                {availableDps.map((dp) => (
                  <option key={String(dp.doc_entry)} value={String(dp.doc_entry)}>
                    DP-{String(dp.doc_num)} (Gs. {fmtPyg(String(dp.available_to_draw_lc))})
                  </option>
                ))}
              </select>
              <input
                aria-label="Monto de anticipo a aplicar"
                type="number"
                placeholder="Monto PYG"
                value={dpDrawAmountLc}
                onChange={(e) => setDpDrawAmountLc(e.target.value)}
                className={`${MOD06_INPUT} tabular-nums`}
                disabled={!selectedDpEntry}
              />
            </div>
          </label>

          <div className="flex justify-end gap-2">
            {!isReserveMode && sourceMode === 'GRPO' && (
              <select
                aria-label="Código tributario"
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                className={`${MOD06_INPUT} w-32`}
              >
                <option value="IVA10">IVA 10%</option>
                <option value="IVA5">IVA 5%</option>
                <option value="EXENTO">EXENTO</option>
              </select>
            )}
            <button type="submit" className={MOD06_BTN_PRIMARY}>
              <FileCheck2 className="w-4 h-4" />
              <span>{isReserveMode ? 'Contabilizar Reserva' : 'Contabilizar Factura'}</span>
            </button>
          </div>
        </div>

        {lastResult && (
          <div className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] text-[12px] flex flex-wrap gap-4">
            <span>Dif. Precio: <strong>Gs. {fmtPyg(lastResult.priceDiffLc)}</strong></span>
            <span>Dif. Tipo Cambio: <strong>Gs. {fmtPyg(lastResult.fxDiffLc)}</strong></span>
            <span>A Inventario: <strong>Gs. {fmtPyg(lastResult.invDiffPortionLc)}</strong></span>
            <span>A Varianza COGS: <strong>Gs. {fmtPyg(lastResult.cogsDiffPortionLc)}</strong></span>
            {lastResult.createdAssetCodes.length > 0 && (
              <span className="text-[#556D10] dark:text-[#D9F99D]">
                Activos Fijos Capitalizados: <strong>{lastResult.createdAssetCodes.join(', ')}</strong>
              </span>
            )}
          </div>
        )}
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <ErpResponsiveTable
          rows={invoices}
          rowKey={(inv) => String(inv.doc_entry)}
          tableClassName="w-full text-[12px]"
          emptyText="Sin facturas de proveedor registradas."
          mobileTitle={(inv) =>
            `${inv.is_reserve_invoice ? 'Reserva' : 'FC'}-${String(inv.doc_num)} · ${String(inv.bp_name)}`
          }
          mobileSubtitle={(inv) => `Comp: ${String(inv.bp_ref_num ?? '-')}`}
          mobileBadge={(inv) => (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
              {String(inv.doc_status)}
            </span>
          )}
          mobileActions={(inv) => (
            <>
              <Mod06RelationshipMapButton objType={18} docEntry={Number(inv.doc_entry)} />
              {String(inv.doc_status) === 'OPEN' &&
                String(inv.cancel_status) === 'NONE' &&
                Math.max(0, Number(inv.net_payable_lc ?? 0) - Number(inv.paid_to_date_lc ?? 0)) > 0 && (
                  <Link
                    href={`/erp/banking/outgoing-payments?invoiceDocEntry=${String(inv.doc_entry)}&amount=${Math.round(Math.max(0, Number(inv.net_payable_lc ?? 0) - Number(inv.paid_to_date_lc ?? 0)))}`}
                    className={MOD06_BTN_PRIMARY}
                  >
                    <span>Pagar</span>
                  </Link>
                )}
              {String(inv.cancel_status) === 'NONE' && (
                <button type="button" onClick={() => void cancelInv(Number(inv.doc_entry))} className={MOD06_BTN_DANGER}>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Anular</span>
                </button>
              )}
            </>
          )}
          columns={[
            {
              key: 'num',
              header: 'Factura #',
              hideOnMobile: true,
              cellClassName: 'font-mono font-bold',
              render: (inv) => `${inv.is_reserve_invoice ? 'Reserva' : 'FC'}-${String(inv.doc_num)}`,
            },
            {
              key: 'vendor',
              header: 'Comprobante / Proveedor',
              hideOnMobile: true,
              render: (inv) => (
                <>
                  <span className="font-semibold">{String(inv.bp_name)}</span>
                  <span className="block text-[11px] font-mono text-[var(--studio-muted)]">
                    Ref: {String(inv.bp_ref_num ?? '-')}
                  </span>
                </>
              ),
            },
            {
              key: 'status',
              header: 'Estado',
              hideOnMobile: true,
              render: (inv) => String(inv.doc_status),
            },
            {
              key: 'wht',
              header: 'Retención + Anticipo',
              align: 'right',
              mobileFullWidth: true,
              mobileNoTruncate: true,
              cellClassName: 'tabular-nums text-[11.5px]',
              render: (inv) =>
                `Ret. Gs. ${fmtPyg(String(inv.wht_total_lc))} / Ant. Gs. ${fmtPyg(String(inv.dp_drawn_gross_lc))}`,
            },
            {
              key: 'net',
              header: 'CxP Neto PYG',
              align: 'right',
              cellClassName: 'tabular-nums font-bold',
              render: (inv) => `Gs. ${fmtPyg(String(inv.net_payable_lc))}`,
            },
            {
              key: 'actions',
              header: 'Acciones',
              align: 'right',
              hideOnMobile: true,
              render: (inv) => (
                <div className="inline-flex items-center gap-1.5">
                  <Mod06RelationshipMapButton objType={18} docEntry={Number(inv.doc_entry)} />
                  {String(inv.doc_status) === 'OPEN' &&
                    String(inv.cancel_status) === 'NONE' &&
                    Math.max(0, Number(inv.net_payable_lc ?? 0) - Number(inv.paid_to_date_lc ?? 0)) > 0 && (
                      <Link
                        href={`/erp/banking/outgoing-payments?invoiceDocEntry=${String(inv.doc_entry)}&amount=${Math.round(Math.max(0, Number(inv.net_payable_lc ?? 0) - Number(inv.paid_to_date_lc ?? 0)))}`}
                        className={MOD06_BTN_PRIMARY}
                      >
                        <span>Pagar</span>
                      </Link>
                    )}
                  {String(inv.cancel_status) === 'NONE' && (
                    <button type="button" onClick={() => void cancelInv(Number(inv.doc_entry))} className={MOD06_BTN_DANGER}>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Anular</span>
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}

export function Mod06ApInvoicesView() {
  return <Mod06ApInvoicesSharedView isReserveMode={false} />;
}

export function Mod06ApReserveInvoicesView() {
  return <Mod06ApInvoicesSharedView isReserveMode={true} />;
}

// ----------------------------------------------------------------------------
// 14. /erp/purchasing/credit-memos — Nota de Crédito de Proveedores (19)
// ----------------------------------------------------------------------------
export function Mod06ApCreditMemosView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [creditMemos, setCreditMemos] = useState<Array<Record<string, unknown>>>([]);
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [cmLines, setCmLines] = useState<Array<{ itemCode: string; quantity: string; unitPriceFc: string }>>([
    { itemCode: 'IND-001', quantity: '1', unitPriceFc: '500000' },
  ]);
  const [withoutQtyPosting, setWithoutQtyPosting] = useState(true);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, cmRes] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ creditMemos: Array<Record<string, unknown>> }>('/api/v1/purchasing/credit-memos'),
      ]);
      setOverview(ov);
      setCreditMemos(cmRes.creditMemos);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
      if (ov.items.length) {
        setCmLines((prev) =>
          prev.map((l) =>
            ov.items.some((i) => i.itemCode === l.itemCode) ? l : { ...l, itemCode: ov.items[0].itemCode }
          )
        );
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando NC.', ok: null });
    }
  }, [bpCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ docNum: number; totalLc: string }>(
        '/api/v1/purchasing/credit-memos',
        {
          method: 'POST',
          body: JSON.stringify({
            bpCode,
            withoutQtyPosting,
            currencyCode: 'PYG',
            lines: cmLines.map((l) => ({
              itemCode: l.itemCode,
              quantity: l.quantity,
              unitPriceFc: l.unitPriceFc,
              withoutQtyPosting,
            })),
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Nota de Crédito #${res.docNum} contabilizada por Gs. ${fmtPyg(res.totalLc)}.`,
      });
      setCmLines([{ itemCode: overview?.items[0]?.itemCode ?? 'IND-001', quantity: '1', unitPriceFc: '0' }]);
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error registrando NC.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Notas de Crédito de Proveedores
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Registrá devoluciones con salida de stock o descuentos por ajuste de valor.
        </p>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />
      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <label className="space-y-1 text-[12px] font-semibold block max-w-md">
          <span>Proveedor</span>
          <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
            {(overview?.vendors ?? []).map((v) => <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>)}
          </select>
        </label>
        <div className="space-y-2">
          {cmLines.map((ln, idx) => (
            <div key={idx} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Artículo #{idx + 1}</span>
                <select
                  value={ln.itemCode}
                  onChange={(e) => {
                    const next = [...cmLines];
                    next[idx] = { ...ln, itemCode: e.target.value };
                    setCmLines(next);
                  }}
                  className={MOD06_INPUT}
                >
                  {(overview?.items ?? []).map((it) => <option key={it.itemId} value={it.itemCode}>{it.itemCode} — {it.name}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Cantidad</span>
                <input
                  type="number"
                  step="0.01"
                  value={ln.quantity}
                  onChange={(e) => {
                    const next = [...cmLines];
                    next[idx] = { ...ln, quantity: e.target.value };
                    setCmLines(next);
                  }}
                  className={`${MOD06_INPUT} tabular-nums`}
                />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Monto / Precio Unit. PYG</span>
                <input
                  type="number"
                  value={ln.unitPriceFc}
                  onChange={(e) => {
                    const next = [...cmLines];
                    next[idx] = { ...ln, unitPriceFc: e.target.value };
                    setCmLines(next);
                  }}
                  className={`${MOD06_INPUT} tabular-nums`}
                />
              </label>
              {cmLines.length > 1 && (
                <button
                  type="button"
                  onClick={() => setCmLines(cmLines.filter((_, i) => i !== idx))}
                  className={MOD06_BTN_SECONDARY}
                >
                  Quitar
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setCmLines([...cmLines, { itemCode: overview?.items[0]?.itemCode ?? 'IND-001', quantity: '1', unitPriceFc: '0' }])
            }
            className={MOD06_BTN_SECONDARY}
          >
            + Agregar línea
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold cursor-pointer">
            <input type="checkbox" checked={withoutQtyPosting} onChange={(e) => setWithoutQtyPosting(e.target.checked)} />
            <span>Sin contabilización de cantidad (solo ajuste de valor, no reduce stock)</span>
          </label>
          <button type="submit" className={MOD06_BTN_PRIMARY}>
            <FileMinus2 className="w-4 h-4" />
            <span>Contabilizar Nota de Crédito</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">NC #</th>
                <th className="py-2 pr-3">Proveedor</th>
                <th className="py-2 pr-3">Modo Cantidad</th>
                <th className="py-2 pr-3">Asiento Contable</th>
                <th className="py-2 text-right">Total Crédito PYG</th>
              </tr>
            </thead>
            <tbody>
              {creditMemos.map((cm) => (
                <tr key={String(cm.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">CM-{String(cm.doc_num)}</td>
                  <td className="py-2 pr-3">{String(cm.bp_name)}</td>
                  <td className="py-2 pr-3">{Boolean(cm.without_qty_posting) ? 'Solo Valor (Rebate)' : 'Con Salida Stock'}</td>
                  <td className="py-2 pr-3 font-mono">{cm.journal_entry_id ? `#${cm.journal_entry_id}` : '-'}</td>
                  <td className="py-2 text-right tabular-nums">Gs. {fmtPyg(String(cm.total_lc))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 15. /erp/purchasing/recurring — Transacciones Periódicas
// ----------------------------------------------------------------------------
export function Mod06RecurringPurchasingView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [templates, setTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [code, setCode] = useState('ALQ-DEP-SUR');
  const [name, setName] = useState('Alquiler Depósito Logístico Villeta');
  const [bpCode, setBpCode] = useState('P-SUR-03');
  const [amountFc, setAmountFc] = useState('8500000');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, res] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ templates: Array<Record<string, unknown>> }>('/api/v1/purchasing/recurring-templates'),
      ]);
      setOverview(ov);
      setTemplates(res.templates);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando plantillas.', ok: null });
    }
  }, [bpCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      await mod06FetchJson('/api/v1/purchasing/recurring-templates', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name,
          bpCode,
          targetObjType: 18,
          frequency: 'MONTHLY',
          nextExecutionDate: new Date().toISOString().slice(0, 10),
          templatePayload: { currencyCode: 'PYG', amountFc, expenseAccountCode: '6.1.01.001' },
        }),
      });
      setNotice({ error: null, ok: `Plantilla '${code}' guardada.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error guardando plantilla.', ok: null });
    }
  };

  const executeNow = async (templateId: number) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ createdDocNum: number }>(
        `/api/v1/purchasing/recurring-templates/${templateId}/execute`,
        { method: 'POST', body: '{}' }
      );
      setNotice({ error: null, ok: `Ejecución completada: Factura Periódica #${res.createdDocNum} generada.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error ejecutando plantilla.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Compras periódicas
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Automatizá facturas recurrentes de alquileres, seguros o abonos mensuales.
        </p>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />
      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold">
          <span>Código Plantilla</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} className={MOD06_INPUT} required />
        </label>
        <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
          <span>Descripción / Concepto</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={MOD06_INPUT} required />
        </label>
        <label className="space-y-1 text-[12px] font-semibold">
          <span>Proveedor</span>
          <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
            {(overview?.vendors ?? []).map((v) => <option key={v.bpId} value={v.bpCode}>{v.bpCode}</option>)}
          </select>
        </label>
        <div className="flex gap-2 items-end">
          <label className="space-y-1 text-[12px] font-semibold flex-1">
            <span>Monto PYG</span>
            <input type="number" value={amountFc} onChange={(e) => setAmountFc(e.target.value)} className={MOD06_INPUT} />
          </label>
          <button type="submit" className={MOD06_BTN_PRIMARY}>
            <Repeat className="w-4 h-4" />
            <span>Crear</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Concepto</th>
                <th className="py-2 pr-3">Proveedor</th>
                <th className="py-2 pr-3">Próx. Ejecución</th>
                <th className="py-2 text-right">Ejecuciones</th>
              </tr>
            </thead>
            <tbody>
              {templates.map((t) => (
                <tr key={String(t.template_id)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">{String(t.code)}</td>
                  <td className="py-2 pr-3">{String(t.name)}</td>
                  <td className="py-2 pr-3">{String(t.bp_name)}</td>
                  <td className="py-2 pr-3 tabular-nums">{String(t.next_execution_date)}</td>
                  <td className="py-2 text-right">
                    <button type="button" onClick={() => void executeNow(Number(t.template_id))} className={MOD06_BTN_SECONDARY}>
                      <Play className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                      <span>Ejecutar ({String(t.execution_count)})</span>
                    </button>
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

// ----------------------------------------------------------------------------
// 16. /erp/purchasing/reports — Informes de Compras
// ----------------------------------------------------------------------------
export function Mod06PurchasingReportsView() {
  const [tab, setTab] = useState<'purchase-analysis' | 'open-items' | 'rfq-comparison' | 'landed-costs' | 'purchase-tax-book'>('purchase-analysis');
  const [reportData, setReportData] = useState<Record<string, unknown> | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const loadReport = useCallback(async (targetTab: typeof tab) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<Record<string, unknown>>(
        `/api/v1/purchasing/reports/${targetTab}`
      );
      setReportData(res);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando reporte.', ok: null });
    }
  }, []);

  useEffect(() => {
    void loadReport(tab);
  }, [loadReport, tab]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Informes de compras
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Gastos por proveedor, partidas abiertas, costos de importación y Libro IVA.
        </p>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />

      <div className="flex flex-wrap gap-2">
        {([
          { id: 'purchase-analysis', label: 'Análisis de Compras' },
          { id: 'open-items', label: 'Partidas Abiertas CxP' },
          { id: 'rfq-comparison', label: 'Histórico Comparativo RFQ' },
          { id: 'landed-costs', label: 'Precios de Entrega' },
          { id: 'purchase-tax-book', label: 'Libro IVA Compras y Retenciones' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
              tab === t.id
                ? 'bg-[#556D10] text-white border-[#556D10]'
                : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] overflow-x-auto">
        {tab === 'purchase-analysis' && (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Proveedor</th>
                <th className="py-2 pr-3 text-right">Facturas</th>
                <th className="py-2 pr-3 text-right">Gravado PYG</th>
                <th className="py-2 pr-3 text-right">IVA PYG</th>
                <th className="py-2 pr-3 text-right">WHT PYG</th>
                <th className="py-2 text-right">Total PYG</th>
              </tr>
            </thead>
            <tbody>
              {((reportData?.byVendor as Array<Record<string, unknown>>) ?? []).map((r) => (
                <tr key={String(r.bp_code)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{String(r.bp_name)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{String(r.docs_count)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.subtotal_lc))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.vat_lc))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.wht_lc))}</td>
                  <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtPyg(String(r.total_lc))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'open-items' && (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <th className="py-2 pr-3">Tipo Documento</th>
                  <th className="py-2 pr-3">Doc #</th>
                  <th className="py-2 pr-3">Contraparte</th>
                  <th className="py-2 pr-3">Fecha</th>
                  <th className="py-2 text-right">Importe Abierto PYG</th>
                </tr>
              </thead>
              <tbody>
                {((reportData?.rows as Array<Record<string, unknown>>) ?? []).map((r, idx) => (
                  <tr key={`${r.obj_type}-${r.doc_entry}-${idx}`} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 font-semibold">{String(r.doc_label)}</td>
                    <td className="py-2 pr-3 font-mono">#{String(r.doc_num)}</td>
                    <td className="py-2 pr-3">{String(r.counterparty)}</td>
                    <td className="py-2 pr-3 tabular-nums">{String(r.posting_date)}</td>
                    <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtPyg(String(r.amount_lc))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'rfq-comparison' && (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <th className="py-2 pr-3">Grupo</th>
                  <th className="py-2 pr-3">Proveedor</th>
                  <th className="py-2 pr-3">Artículo</th>
                  <th className="py-2 pr-3 text-right">Unit. PYG</th>
                  <th className="py-2 pr-3 text-right">Plazo</th>
                  <th className="py-2 text-right">Adjudicación</th>
                </tr>
              </thead>
              <tbody>
                {((reportData?.rows as Array<Record<string, unknown>>) ?? []).map((r, i) => (
                  <tr key={i} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 font-mono">{String(r.rfq_group_num)}</td>
                    <td className="py-2 pr-3">{String(r.bp_name)}</td>
                    <td className="py-2 pr-3">{String(r.description)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.unit_price_lc))}</td>
                    <td className="py-2 pr-3 text-right">{String(r.lead_time_days)} d</td>
                    <td className="py-2 text-right font-bold">{String(r.award_status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'landed-costs' && (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <th className="py-2 pr-3">LC #</th>
                  <th className="py-2 pr-3">Proveedor</th>
                  <th className="py-2 pr-3 text-right">FOB PYG</th>
                  <th className="py-2 pr-3 text-right">Aduana PYG</th>
                  <th className="py-2 text-right">Capitalizado Inv. PYG</th>
                </tr>
              </thead>
              <tbody>
                {((reportData?.landedCosts as Array<Record<string, unknown>>) ?? []).map((r) => (
                  <tr key={String(r.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 font-mono font-bold">LC-{String(r.doc_num)}</td>
                    <td className="py-2 pr-3">{String(r.vendor_bp_name)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.total_fob_lc))}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.actual_customs_lc))}</td>
                    <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtPyg(String(r.total_added_inv_lc))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'purchase-tax-book' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--studio-muted)]">
                Libro de Compras y Retenciones DNIT ({((reportData?.taxBookRows as Array<Record<string, unknown>>) ?? []).length} comprobantes)
              </span>
              <button
                type="button"
                onClick={() => {
                  const rows = (reportData?.taxBookRows as Array<Record<string, unknown>>) ?? [];
                  const header = ['Fecha', 'Comprobante', 'Timbrado', 'Proveedor', 'Gravado_PYG', 'IVA_PYG', 'Retencion_WHT_PYG'];
                  const csvRows = rows.map((r) => [
                    String(r.tax_date ?? ''),
                    String(r.bp_ref_num ?? ''),
                    String(r.vendor_timbrado ?? ''),
                    String(r.bp_name ?? '').replace(/"/g, '""'),
                    String(r.subtotal_lc ?? '0'),
                    String(r.vat_lc ?? '0'),
                    String(r.wht_total_lc ?? '0'),
                  ]);
                  const csv = '\uFEFF' + [header, ...csvRows].map((row) => row.map((v) => `"${v}"`).join(',')).join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `libro-iva-compras-py-${new Date().toISOString().slice(0, 10)}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className={MOD06_BTN_SECONDARY}
              >
                Exportar CSV (RG 90)
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                    <th className="py-2 pr-3">Fecha</th>
                    <th className="py-2 pr-3">Comprobante / Timbrado</th>
                    <th className="py-2 pr-3">Proveedor</th>
                    <th className="py-2 pr-3 text-right">Neto PYG</th>
                    <th className="py-2 pr-3 text-right">IVA Deducible</th>
                    <th className="py-2 text-right">Retención WHT</th>
                  </tr>
                </thead>
                <tbody>
                  {((reportData?.taxBookRows as Array<Record<string, unknown>>) ?? []).map((r) => (
                    <tr key={String(r.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                      <td className="py-2 pr-3 tabular-nums">{String(r.tax_date)}</td>
                      <td className="py-2 pr-3 font-mono">{String(r.bp_ref_num ?? '-')} ({String(r.vendor_timbrado ?? '-')})</td>
                      <td className="py-2 pr-3">{String(r.bp_name)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.subtotal_lc))}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(r.vat_lc))}</td>
                      <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtPyg(String(r.wht_total_lc))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
