'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  Layers,
  Plus,
  Scale,
  ShieldCheck,
  ShoppingCart,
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
  fmtNum,
  fmtPyg,
  mod06FetchJson,
  mod06StopSubmit,
  type Mod06OverviewData,
} from './mod06-client';

// ----------------------------------------------------------------------------
// 1. /erp/purchasing — Centro Compras P2P
// ----------------------------------------------------------------------------
export function Mod06OverviewHub() {
  const [data, setData] = useState<Mod06OverviewData | null>(null);
  const [audit, setAudit] = useState<{
    isClean: boolean;
    discrepancies: Array<{ check: string; expectedLc: string; actualLc: string; diffLc: string }>;
    checkedJournalEntriesCount: number;
    clearingGlBalanceLc: string;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const ov = await mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview');
      setData(ov);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando resumen de Compras.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runIntegrityAudit = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<NonNullable<typeof audit>>(
        '/api/v1/purchasing/integrity-audit',
        { method: 'POST' }
      );
      setAudit(res);
      setNotice({
        error: res.isClean ? null : 'Se detectaron diferencias de conciliación.',
        ok: res.isClean
          ? `Auditoría triple limpia: ${res.checkedJournalEntriesCount} asientos de compras conciliados.`
          : null,
      });
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error ejecutando auditoría.',
        ok: null,
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
            Resumen de compras
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Seguimiento desde la solicitud interna hasta el pago a proveedores.
          </p>
        </div>
        <button type="button" onClick={() => void runIntegrityAudit()} className={MOD06_BTN_PRIMARY}>
          <ShieldCheck className="w-4 h-4" />
          <span>Auditoría de Integridad Compras</span>
        </button>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <section className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Solicitudes / RFQs Abiertas</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {data?.kpis.openPrCount ?? 0} PR / {data?.kpis.openRfqCount ?? 0} RFQ
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Órdenes / Recepciones</p>
          <p className="text-[20px] font-bold text-[#556D10] dark:text-[#D9F99D] tabular-nums">
            {data?.kpis.openPoCount ?? 0} OC / {data?.kpis.openGrpoCount ?? 0} Rec.
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Saldo CxP Abierto Proveedores</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            Gs. {fmtPyg(data?.kpis.openApBalanceLc)}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Cuenta Dotación (2.1.09.001)</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            Gs. {fmtPyg(data?.kpis.allocationClearingBalanceLc)}
          </p>
        </div>
      </section>

      {audit && (
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
              Conciliación de compras
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-[6px] text-[11px] font-bold ${
                audit.isClean
                  ? 'bg-[#556D10]/15 text-[#3B4D0B] dark:text-[#D9F99D]'
                  : 'bg-[#B42318]/15 text-[#B42318] dark:text-[#FCA5A5]'
              }`}
            >
              {audit.isClean ? '0 Discrepancias' : `${audit.discrepancies.length} Alertas`}
            </span>
          </div>
          {audit.discrepancies.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                    <th className="py-1.5">Control</th>
                    <th className="py-1.5 text-right">Esperado</th>
                    <th className="py-1.5 text-right">Actual</th>
                    <th className="py-1.5 text-right">Diferencia</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.discrepancies.map((d) => (
                    <tr key={d.check} className="border-b border-[var(--studio-border)]/50">
                      <td className="py-1.5 font-semibold">{d.check}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtPyg(d.expectedLc)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtPyg(d.actualLc)}</td>
                      <td className="py-1.5 text-right tabular-nums text-[#B42318] dark:text-[#FCA5A5]">{fmtPyg(d.diffLc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <Link
          href="/erp/purchasing/quotations/compare"
          className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] flex items-center justify-between gap-3 transition-colors"
        >
          <div className="space-y-1">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Comparar cotizaciones</h3>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Compará ofertas de proveedores y generá la orden de compra.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
        </Link>

        <Link
          href="/erp/purchasing/landed-costs"
          className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] flex items-center justify-between gap-3 transition-colors"
        >
          <div className="space-y-1">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Costos de importación</h3>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Prorrateá flete, seguro y aranceles sobre el costo de tus artículos.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
        </Link>

        <Link
          href="/erp/purchasing/invoices"
          className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] flex items-center justify-between gap-3 transition-colors"
        >
          <div className="space-y-1">
            <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Facturas y retenciones</h3>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Control de diferencias, retenciones, anticipos y activos fijos.
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
        </Link>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Artículos en pedido y costos
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Artículo</th>
                <th className="py-2 pr-3 text-right">Stock Físico</th>
                <th className="py-2 pr-3 text-right">En pedido</th>
                <th className="py-2 pr-3 text-right">Costo Prom. PYG</th>
                <th className="py-2 text-right">Últ. Compra PYG</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((it) => (
                <tr key={it.itemId} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">{it.itemCode}</td>
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">{it.name}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtNum(it.qtyOnHand)} {it.unitMeasure}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-[#556D10] dark:text-[#D9F99D]">
                    {fmtNum(it.qtyOrdered)}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(it.avgCostPyg)}</td>
                  <td className="py-2 text-right tabular-nums">Gs. {fmtPyg(it.lastPurchasePriceLc)}</td>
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
// 2. /erp/purchasing/requests — Solicitud de Compra (ObjType 1470000113)
// ----------------------------------------------------------------------------
function isoDaysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

export function Mod06PurchaseRequestsView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [requests, setRequests] = useState<Array<Record<string, unknown>>>([]);
  const [requesterName, setRequesterName] = useState('Mantenimiento Industrial');
  const [departmentCode, setDepartmentCode] = useState('PROD');
  const [reqDate, setReqDate] = useState(() => isoDaysFromNow(5));
  const [linesDraft, setLinesDraft] = useState<
    Array<{ itemCode: string; quantity: string; estUnitPriceFc: string; lineVendorCode: string }>
  >([{ itemCode: 'IND-001', quantity: '5', estUnitPriceFc: '8000000', lineVendorCode: '' }]);
  const [remarks, setRemarks] = useState('Requerimiento interno aprobado por jefatura de área');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, res] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ requests: Array<Record<string, unknown>> }>('/api/v1/purchasing/requests'),
      ]);
      setOverview(ov);
      setRequests(res.requests);
      if (ov.items.length) {
        setLinesDraft((prev) =>
          prev.map((l) =>
            ov.items.some((i) => i.itemCode === l.itemCode) ? l : { ...l, itemCode: ov.items[0].itemCode }
          )
        );
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando solicitudes.', ok: null });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ docEntry: number; docNum: number }>('/api/v1/purchasing/requests', {
        method: 'POST',
        body: JSON.stringify({
          requesterName,
          departmentCode,
          postingDate: isoDaysFromNow(0),
          reqDate,
          currencyCode: 'PYG',
          remarks,
          lines: linesDraft.map((l) => ({
            itemCode: l.itemCode,
            quantity: l.quantity,
            estUnitPriceFc: l.estUnitPriceFc,
            lineVendorCode: l.lineVendorCode || null,
          })),
        }),
      });
      setNotice({ error: null, ok: `Solicitud de Compra PR #${res.docNum} (${linesDraft.length} línea/s) creada correctamente.` });
      setLinesDraft([
        {
          itemCode: overview?.items[0]?.itemCode ?? 'IND-001',
          quantity: '1',
          estUnitPriceFc: '0',
          lineVendorCode: '',
        },
      ]);
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando solicitud.', ok: null });
    }
  };

  const cancelPr = async (docEntry: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod06FetchJson(`/api/v1/purchasing/requests/${docEntry}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ action: 'CANCEL' }),
      });
      setNotice({ error: null, ok: `Solicitud #${docEntry} cancelada.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cancelando PR.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Solicitudes de compra
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Requerimientos internos sin proveedor obligatorio ni impacto contable.
        </p>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
            <span>Solicitante</span>
            <input value={requesterName} onChange={(e) => setRequesterName(e.target.value)} className={MOD06_INPUT} required />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
            <span>Centro / Departamento</span>
            <select value={departmentCode} onChange={(e) => setDepartmentCode(e.target.value)} className={MOD06_INPUT}>
              <option value="PROD">PROD — Planta y Logística</option>
              <option value="ADM">ADM — Administración Central</option>
              <option value="COM">COM — Comercial</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
            <span>Fecha Requerida</span>
            <input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} className={MOD06_INPUT} required />
          </label>
        </div>

        <div className="space-y-2">
          {linesDraft.map((ln, idx) => (
            <div key={idx} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
              <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
                <span>Artículo #{idx + 1}</span>
                <select
                  value={ln.itemCode}
                  onChange={(e) => {
                    const next = [...linesDraft];
                    next[idx] = { ...ln, itemCode: e.target.value };
                    setLinesDraft(next);
                  }}
                  className={MOD06_INPUT}
                >
                  {(overview?.items ?? []).map((it) => (
                    <option key={it.itemId} value={it.itemCode}>
                      {it.itemCode} — {it.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
                <span>Cantidad</span>
                <input
                  type="number"
                  step="0.01"
                  value={ln.quantity}
                  onChange={(e) => {
                    const next = [...linesDraft];
                    next[idx] = { ...ln, quantity: e.target.value };
                    setLinesDraft(next);
                  }}
                  className={`${MOD06_INPUT} tabular-nums`}
                  required
                />
              </label>
              <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
                <span>Precio Estimado (PYG)</span>
                <input
                  type="number"
                  value={ln.estUnitPriceFc}
                  onChange={(e) => {
                    const next = [...linesDraft];
                    next[idx] = { ...ln, estUnitPriceFc: e.target.value };
                    setLinesDraft(next);
                  }}
                  className={`${MOD06_INPUT} tabular-nums`}
                  required
                />
              </label>
              <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-ink)]">
                <span>Proveedor Sugerido (Opcional)</span>
                <select
                  value={ln.lineVendorCode}
                  onChange={(e) => {
                    const next = [...linesDraft];
                    next[idx] = { ...ln, lineVendorCode: e.target.value };
                    setLinesDraft(next);
                  }}
                  className={MOD06_INPUT}
                >
                  <option value="">Sin proveedor definido aún</option>
                  {(overview?.vendors ?? []).map((v) => (
                    <option key={v.bpId} value={v.bpCode}>
                      {v.bpCode} — {v.bpName}
                    </option>
                  ))}
                </select>
              </label>
              {linesDraft.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLinesDraft(linesDraft.filter((_, i) => i !== idx))}
                  className={MOD06_BTN_SECONDARY}
                >
                  Quitar
                </button>
              )}
            </div>
          ))}
          <div>
            <button
              type="button"
              onClick={() =>
                setLinesDraft([
                  ...linesDraft,
                  {
                    itemCode: overview?.items[0]?.itemCode ?? 'IND-001',
                    quantity: '1',
                    estUnitPriceFc: '0',
                    lineVendorCode: '',
                  },
                ])
              }
              className={MOD06_BTN_SECONDARY}
            >
              + Agregar línea
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <input
            aria-label="Justificación del requerimiento"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Justificación del requerimiento"
            className={`${MOD06_INPUT} max-w-xl`}
          />
          <button type="submit" className={MOD06_BTN_PRIMARY}>
            <FilePlus2 className="w-4 h-4" />
            <span>Crear Solicitud de Compra</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Listado de Solicitudes de Compra</h3>
          <Link href="/erp/purchasing/quotations/compare" className={MOD06_BTN_SECONDARY}>
            <Scale className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
            <span>Ir al Asistente RFQ</span>
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">PR #</th>
                <th className="py-2 pr-3">Solicitante / Dpto</th>
                <th className="py-2 pr-3">Fecha Req.</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3 text-right">Estimado PYG</th>
                <th className="py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((pr) => (
                <tr key={String(pr.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">PR-{String(pr.doc_num)}</td>
                  <td className="py-2 pr-3">
                    <span className="font-semibold text-[var(--studio-ink)]">{String(pr.requester_name)}</span>
                    <span className="block text-[11px] text-[var(--studio-muted)]">{String(pr.department_code ?? 'GEN')} · {String(pr.remarks ?? '')}</span>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{String(pr.req_date)}</td>
                  <td className="py-2 pr-3">
                    <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold">
                      {String(pr.doc_status)}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(pr.total_estimated_lc))}</td>
                  <td className="py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Mod06RelationshipMapButton objType={1470000113} docEntry={Number(pr.doc_entry)} />
                      {String(pr.doc_status) === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => void cancelPr(Number(pr.doc_entry))}
                          className={MOD06_BTN_DANGER}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Cancelar</span>
                        </button>
                      )}
                    </div>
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
// 3. /erp/purchasing/quotations — Oferta de Compra (RFQ ObjType 540000006)
// ----------------------------------------------------------------------------
export function Mod06PurchaseQuotationsView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [quotations, setQuotations] = useState<Array<Record<string, unknown>>>([]);
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [rfqGroupNum, setRfqGroupNum] = useState(() => `RFQ-${new Date().getFullYear()}-IND`);
  const [currencyCode, setCurrencyCode] = useState('PYG');
  const [itemCode, setItemCode] = useState('IND-001');
  const [requestedQty, setRequestedQty] = useState('4');
  const [quotedUnitPriceFc, setQuotedUnitPriceFc] = useState('7900000');
  const [leadTimeDays, setLeadTimeDays] = useState('4');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, res] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ quotations: Array<Record<string, unknown>> }>('/api/v1/purchasing/quotations'),
      ]);
      setOverview(ov);
      setQuotations(res.quotations);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
      if (ov.items.length && !ov.items.some((i) => i.itemCode === itemCode)) setItemCode(ov.items[0].itemCode);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando RFQs.', ok: null });
    }
  }, [bpCode, itemCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ docNum: number; rfqGroupNum: string }>(
        '/api/v1/purchasing/quotations',
        {
          method: 'POST',
          body: JSON.stringify({
            bpCode,
            rfqGroupNum,
            currencyCode,
            postingDate: isoDaysFromNow(0),
            validUntil: isoDaysFromNow(15),
            lines: [
              {
                itemCode,
                requestedQty,
                quotedQty: requestedQty,
                quotedUnitPriceFc,
                leadTimeDays: Number(leadTimeDays),
              },
            ],
          }),
        }
      );
      setNotice({ error: null, ok: `Oferta RFQ #${res.docNum} guardada en grupo ${res.rfqGroupNum}.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando oferta RFQ.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
            Cotizaciones de compra
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Registrá propuestas de proveedores en PYG o USD para comparar precios.
          </p>
        </div>
        <Link href="/erp/purchasing/quotations/compare" className={MOD06_BTN_PRIMARY}>
          <Scale className="w-4 h-4" />
          <span>Asistente Generación y Comparación RFQ</span>
        </Link>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Proveedor</span>
            <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
              {(overview?.vendors ?? []).map((v) => (
                <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Grupo de cotización (RFQ)</span>
            <input value={rfqGroupNum} onChange={(e) => setRfqGroupNum(e.target.value)} className={MOD06_INPUT} required />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Moneda</span>
            <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={MOD06_INPUT}>
              <option value="PYG">PYG (Guaraníes)</option>
              <option value="USD">USD (Dólares)</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Plazo Entrega (Días)</span>
            <input type="number" value={leadTimeDays} onChange={(e) => setLeadTimeDays(e.target.value)} className={MOD06_INPUT} />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
            <span>Artículo Cotizado</span>
            <select value={itemCode} onChange={(e) => setItemCode(e.target.value)} className={MOD06_INPUT}>
              {(overview?.items ?? []).map((it) => (
                <option key={it.itemId} value={it.itemCode}>{it.itemCode} — {it.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Cantidad</span>
            <input type="number" value={requestedQty} onChange={(e) => setRequestedQty(e.target.value)} className={MOD06_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Precio Cotizado Unit.</span>
            <input type="number" step="0.01" value={quotedUnitPriceFc} onChange={(e) => setQuotedUnitPriceFc(e.target.value)} className={MOD06_INPUT} />
          </label>
        </div>

        <div className="flex justify-end">
          <button type="submit" className={MOD06_BTN_PRIMARY}>
            <Layers className="w-4 h-4" />
            <span>Registrar Cotización RFQ</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Ofertas Registradas</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">RFQ #</th>
                <th className="py-2 pr-3">Grupo</th>
                <th className="py-2 pr-3">Proveedor</th>
                <th className="py-2 pr-3">Moneda / Estado</th>
                <th className="py-2 pr-3 text-right">Total PYG</th>
                <th className="py-2 text-right">Trazabilidad</th>
              </tr>
            </thead>
            <tbody>
              {quotations.map((q) => (
                <tr key={String(q.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">RFQ-{String(q.doc_num)}</td>
                  <td className="py-2 pr-3 font-mono text-[11.5px]">{String(q.rfq_group_num ?? '-')}</td>
                  <td className="py-2 pr-3 font-semibold">{String(q.bp_name)}</td>
                  <td className="py-2 pr-3">
                    {String(q.currency_code)} · {String(q.doc_status)} ({String(q.award_status)})
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(q.total_lc))}</td>
                  <td className="py-2 text-right">
                    <Mod06RelationshipMapButton objType={540000006} docEntry={Number(q.doc_entry)} />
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
// 4. /erp/purchasing/quotations/compare — Asistente y Comparación RFQ
// ----------------------------------------------------------------------------
export function Mod06RfqCompareWizardView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [requests, setRequests] = useState<Array<Record<string, unknown>>>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [matrix, setMatrix] = useState<Array<{
    itemKey: string;
    itemCode: string | null;
    description: string;
    requestedQty: string;
    offers: Array<{
      quotationDocEntry: number;
      quotationDocNum: number;
      lineNum: number;
      bpCode: string;
      bpName: string;
      currencyCode: string;
      quotedUnitPriceFc: string;
      unitPriceLc: string;
      leadTimeDays: number;
      score: number;
      isBestPrice: boolean;
      isRecommended: boolean;
      docStatus: string;
    }>;
  }>>([]);
  const [selections, setSelections] = useState<Record<string, { quotationDocEntry: number; lineNum: number }>>({});
  const [basePrDocEntry, setBasePrDocEntry] = useState<string>('');
  const [wizardGroupNum, setWizardGroupNum] = useState(() => `RFQ-${new Date().getFullYear()}-AUTO-01`);
  const [selectedVendors, setSelectedVendors] = useState<string[]>(['P-SUR-01', 'P-SUR-02']);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const loadMatrix = useCallback(async (grp: string) => {
    if (!grp) return;
    try {
      const res = await mod06FetchJson<{ matrix: typeof matrix }>(
        `/api/v1/purchasing/quotations/compare/${encodeURIComponent(grp)}`
      );
      setMatrix(res.matrix);
      const initSel: Record<string, { quotationDocEntry: number; lineNum: number }> = {};
      for (const m of res.matrix) {
        const rec = m.offers.find((o) => o.isRecommended) ?? m.offers[0];
        if (rec) {
          initSel[m.itemKey] = { quotationDocEntry: rec.quotationDocEntry, lineNum: rec.lineNum };
        }
      }
      setSelections(initSel);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error comparando RFQ.', ok: null });
    }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [ov, prRes, repRes] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ requests: Array<Record<string, unknown>> }>('/api/v1/purchasing/requests'),
        mod06FetchJson<{ groups: string[] }>('/api/v1/purchasing/reports/rfq-comparison'),
      ]);
      setOverview(ov);
      setRequests(prRes.requests);
      if (prRes.requests.length && !basePrDocEntry) {
        setBasePrDocEntry(String(prRes.requests[0].doc_entry));
      }
      setGroups(repRes.groups);
      if (repRes.groups.length) {
        const targetGrp = selectedGroup || repRes.groups[0];
        setSelectedGroup(targetGrp);
        await loadMatrix(targetGrp);
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando asistente RFQ.', ok: null });
    }
  }, [basePrDocEntry, loadMatrix, selectedGroup]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const generateBatch = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ rfqGroupNum: string; quotations: Array<{ docNum: number; bpCode: string }> }>(
        '/api/v1/purchasing/quotations/wizard/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            rfqGroupNum: wizardGroupNum,
            basePrDocEntry: basePrDocEntry ? Number(basePrDocEntry) : null,
            vendorCodes: selectedVendors,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Asistente generó ${res.quotations.length} RFQs en grupo ${res.rfqGroupNum}.`,
      });
      setSelectedGroup(res.rfqGroupNum);
      await loadAll();
      await loadMatrix(res.rfqGroupNum);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error generando RFQs.', ok: null });
    }
  };

  const awardWinners = async () => {
    setNotice({ error: null, ok: null });
    try {
      const sels = Object.values(selections);
      const res = await mod06FetchJson<{
        createdOrders: Array<{ docNum: number; bpCode: string }>;
        closedQuotationDocEntries: number[];
      }>(`/api/v1/purchasing/quotations/compare/${encodeURIComponent(selectedGroup)}/award`, {
        method: 'POST',
        body: JSON.stringify({
          closeLosingRfqs: true,
          selections: sels,
        }),
      });
      setNotice({
        error: null,
        ok: `Adjudicación completada: ${res.createdOrders.length} Pedido(s) PO generado(s) y ${res.closedQuotationDocEntries.length} RFQs cerradas.`,
      });
      await loadMatrix(selectedGroup);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error adjudicando RFQ.', ok: null });
    }
  };

  const toggleVendor = (code: string) => {
    setSelectedVendors((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Comparar cotizaciones
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Solicitá precios a varios proveedores y convertí la mejor oferta en orden de compra.
        </p>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
          Paso 1: Generar cotizaciones
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Solicitud Base (PR)</span>
            <select value={basePrDocEntry} onChange={(e) => setBasePrDocEntry(e.target.value)} className={MOD06_INPUT}>
              {requests.map((pr) => (
                <option key={String(pr.doc_entry)} value={String(pr.doc_entry)}>
                  PR-{String(pr.doc_num)} ({String(pr.requester_name)})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Código Grupo Comparativo</span>
            <input value={wizardGroupNum} onChange={(e) => setWizardGroupNum(e.target.value)} className={MOD06_INPUT} />
          </label>
          <div className="space-y-1 text-[12px] font-semibold">
            <span>Proveedores Invitados</span>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(overview?.vendors ?? []).map((v) => {
                const on = selectedVendors.includes(v.bpCode);
                return (
                  <button
                    key={v.bpId}
                    type="button"
                    onClick={() => toggleVendor(v.bpCode)}
                    className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold border cursor-pointer ${
                      on
                        ? 'bg-[#556D10] text-white border-[#556D10]'
                        : 'studio-elevated text-[var(--studio-ink)] border-[var(--studio-border)]'
                    }`}
                  >
                    {v.bpCode}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={() => void generateBatch()} className={MOD06_BTN_PRIMARY}>
            <Plus className="w-4 h-4" />
            <span>Generar Lote de RFQs</span>
          </button>
        </div>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Paso 2: Comparar ofertas
            </h3>
            <select
              aria-label="Grupo de cotizaciones RFQ a comparar"
              value={selectedGroup}
              onChange={(e) => {
                setSelectedGroup(e.target.value);
                void loadMatrix(e.target.value);
              }}
              className={`${MOD06_INPUT} w-56`}
            >
              {groups.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
          {matrix.length > 0 && (
            <button type="button" onClick={() => void awardWinners()} className={MOD06_BTN_PRIMARY}>
              <CheckCircle2 className="w-4 h-4" />
              <span>Adjudicar Ganadores y Generar PO</span>
            </button>
          )}
        </div>

        {matrix.map((item) => (
          <div key={item.itemKey} className="rounded-[10px] studio-elevated p-3 space-y-2 border border-[var(--studio-border)]">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold text-[var(--studio-ink)]">
                {item.itemCode ? `${item.itemCode} — ` : ''}{item.description}
              </span>
              <span className="text-[12px] text-[var(--studio-muted)]">
                Cant. solicitada: {fmtNum(item.requestedQty)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                    <th className="py-1.5 pr-3">Elegir</th>
                    <th className="py-1.5 pr-3">Proveedor / RFQ</th>
                    <th className="py-1.5 pr-3 text-right">Precio Original</th>
                    <th className="py-1.5 pr-3 text-right">Normalizado PYG</th>
                    <th className="py-1.5 pr-3 text-right">Plazo (días)</th>
                    <th className="py-1.5 text-right">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {item.offers.map((o) => {
                    const checked =
                      selections[item.itemKey]?.quotationDocEntry === o.quotationDocEntry &&
                      selections[item.itemKey]?.lineNum === o.lineNum;
                    return (
                      <tr key={`${o.quotationDocEntry}-${o.lineNum}`} className="border-b border-[var(--studio-border)]/40">
                        <td className="py-1.5 pr-3">
                          <input
                            type="radio"
                            name={`win-${item.itemKey}`}
                            checked={checked}
                            onChange={() =>
                              setSelections((prev) => ({
                                ...prev,
                                [item.itemKey]: {
                                  quotationDocEntry: o.quotationDocEntry,
                                  lineNum: o.lineNum,
                                },
                              }))
                            }
                          />
                        </td>
                        <td className="py-1.5 pr-3 font-semibold">
                          {o.bpName} (RFQ-{o.quotationDocNum})
                          {o.isBestPrice && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-[#556D10]/15 text-[#3B4D0B] dark:text-[#D9F99D] text-[10.5px] font-bold">
                              Mejor Precio
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">
                          {o.currencyCode} {fmtNum(o.quotedUnitPriceFc)}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums font-bold">
                          Gs. {fmtPyg(o.unitPriceLc)}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{o.leadTimeDays} d</td>
                        <td className="py-1.5 text-right tabular-nums font-bold">{o.score}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 5. /erp/purchasing/orders — Pedido de Compra (ObjType 22)
// ----------------------------------------------------------------------------
export function Mod06PurchaseOrdersView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('7550');
  const [deliveryDate, setDeliveryDate] = useState(() => isoDaysFromNow(7));
  const [overReceiptTolPct, setOverReceiptTolPct] = useState('5');
  const [poLines, setPoLines] = useState<Array<{ itemCode: string; quantity: string; unitPriceFc: string }>>([
    { itemCode: 'IND-001', quantity: '10', unitPriceFc: '1050' },
  ]);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, res] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ orders: Array<Record<string, unknown>> }>('/api/v1/purchasing/orders'),
      ]);
      setOverview(ov);
      setOrders(res.orders);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
      if (ov.items.length) {
        setPoLines((prev) =>
          prev.map((l) =>
            ov.items.some((i) => i.itemCode === l.itemCode) ? l : { ...l, itemCode: ov.items[0].itemCode }
          )
        );
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando pedidos.', ok: null });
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
        '/api/v1/purchasing/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            bpCode,
            currencyCode,
            exchangeRate,
            postingDate: isoDaysFromNow(0),
            deliveryDate,
            lines: poLines.map((l) => ({
              itemCode: l.itemCode,
              quantity: l.quantity,
              unitPriceFc: l.unitPriceFc,
              overReceiptTolPct,
            })),
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Pedido de Compra PO #${res.docNum} (${poLines.length} línea/s) creado (Gs. ${fmtPyg(res.totalLc)}) incrementando Stock Ordenado.`,
      });
      setPoLines([
        {
          itemCode: overview?.items[0]?.itemCode ?? 'IND-001',
          quantity: '1',
          unitPriceFc: '0',
        },
      ]);
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando pedido.', ok: null });
    }
  };

  const cancelPo = async (docEntry: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod06FetchJson(`/api/v1/purchasing/orders/${docEntry}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ action: 'CANCEL' }),
      });
      setNotice({ error: null, ok: `Pedido #${docEntry} cancelado y cantidad ordenada liberada.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cancelando pedido.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Órdenes de compra
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Registrá pedidos a proveedores y habilitá la recepción en depósito.
        </p>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
            <span>Proveedor</span>
            <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
              {(overview?.vendors ?? []).map((v) => (
                <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>
              ))}
            </select>
          </label>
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
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Entrega Prevista</span>
            <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Tol. Sobrerrec. (%)</span>
            <input type="number" step="0.5" value={overReceiptTolPct} onChange={(e) => setOverReceiptTolPct(e.target.value)} className={`${MOD06_INPUT} tabular-nums`} />
          </label>
        </div>

        <div className="space-y-2">
          {poLines.map((ln, idx) => (
            <div key={idx} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
              <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
                <span>Artículo #{idx + 1}</span>
                <select
                  value={ln.itemCode}
                  onChange={(e) => {
                    const next = [...poLines];
                    next[idx] = { ...ln, itemCode: e.target.value };
                    setPoLines(next);
                  }}
                  className={MOD06_INPUT}
                >
                  {(overview?.items ?? []).map((it) => (
                    <option key={it.itemId} value={it.itemCode}>{it.itemCode} — {it.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Cantidad</span>
                <input
                  type="number"
                  step="0.01"
                  value={ln.quantity}
                  onChange={(e) => {
                    const next = [...poLines];
                    next[idx] = { ...ln, quantity: e.target.value };
                    setPoLines(next);
                  }}
                  className={`${MOD06_INPUT} tabular-nums`}
                />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Precio Unitario ({currencyCode})</span>
                <input
                  type="number"
                  step="0.01"
                  value={ln.unitPriceFc}
                  onChange={(e) => {
                    const next = [...poLines];
                    next[idx] = { ...ln, unitPriceFc: e.target.value };
                    setPoLines(next);
                  }}
                  className={`${MOD06_INPUT} tabular-nums`}
                />
              </label>
              {poLines.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPoLines(poLines.filter((_, i) => i !== idx))}
                  className={MOD06_BTN_SECONDARY}
                >
                  Quitar
                </button>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                setPoLines([
                  ...poLines,
                  { itemCode: overview?.items[0]?.itemCode ?? 'IND-001', quantity: '1', unitPriceFc: '0' },
                ])
              }
              className={MOD06_BTN_SECONDARY}
            >
              + Agregar línea
            </button>
            <button type="submit" className={MOD06_BTN_PRIMARY}>
              <ShoppingCart className="w-4 h-4" />
              <span>Emitir Pedido de Compra</span>
            </button>
          </div>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Pedidos de Compra Emitidos</h3>
          <Link href="/erp/purchasing/goods-receipts" className={MOD06_BTN_SECONDARY}>
            <span>Recibir Mercancía</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
          </Link>
        </div>
        <ErpResponsiveTable
          rows={orders}
          rowKey={(po) => String(po.doc_entry)}
          tableClassName="w-full text-[12px]"
          emptyText="Sin pedidos de compra emitidos."
          mobileTitle={(po) => `OC-${String(po.doc_num)} · ${String(po.bp_name)}`}
          mobileSubtitle={(po) => `Entrega prev. ${String(po.delivery_date)}`}
          mobileBadge={(po) => (
            <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold">
              {String(po.doc_status)}
            </span>
          )}
          mobileActions={(po) => (
            <>
              <Mod06RelationshipMapButton objType={22} docEntry={Number(po.doc_entry)} />
              {String(po.doc_status) === 'OPEN' && (
                <>
                  <Link
                    href={`/erp/purchasing/goods-receipts?poDocEntry=${String(po.doc_entry)}`}
                    className={MOD06_BTN_PRIMARY}
                  >
                    <span>Recibir</span>
                  </Link>
                  <button type="button" onClick={() => void cancelPo(Number(po.doc_entry))} className={MOD06_BTN_DANGER}>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Cancelar</span>
                  </button>
                </>
              )}
            </>
          )}
          columns={[
            {
              key: 'docNum',
              header: 'Orden #',
              hideOnMobile: true,
              cellClassName: 'font-mono font-bold',
              render: (po) => `OC-${String(po.doc_num)}`,
            },
            {
              key: 'vendor',
              header: 'Proveedor',
              hideOnMobile: true,
              cellClassName: 'font-semibold',
              render: (po) => String(po.bp_name),
            },
            {
              key: 'date',
              header: 'Entrega Prev.',
              hideOnMobile: true,
              cellClassName: 'tabular-nums',
              render: (po) => String(po.delivery_date),
            },
            {
              key: 'status',
              header: 'Estado',
              hideOnMobile: true,
              render: (po) => (
                <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold">
                  {String(po.doc_status)}
                </span>
              ),
            },
            {
              key: 'total',
              header: 'Total PYG',
              align: 'right',
              cellClassName: 'tabular-nums font-bold',
              render: (po) => `Gs. ${fmtPyg(String(po.total_lc))}`,
            },
            {
              key: 'actions',
              header: 'Acciones',
              align: 'right',
              hideOnMobile: true,
              render: (po) => (
                <div className="inline-flex items-center gap-1.5">
                  <Mod06RelationshipMapButton objType={22} docEntry={Number(po.doc_entry)} />
                  {String(po.doc_status) === 'OPEN' && (
                    <>
                      <Link
                        href={`/erp/purchasing/goods-receipts?poDocEntry=${String(po.doc_entry)}`}
                        className={MOD06_BTN_PRIMARY}
                      >
                        <span>Recibir</span>
                      </Link>
                      <button type="button" onClick={() => void cancelPo(Number(po.doc_entry))} className={MOD06_BTN_DANGER}>
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Cancelar</span>
                      </button>
                    </>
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
