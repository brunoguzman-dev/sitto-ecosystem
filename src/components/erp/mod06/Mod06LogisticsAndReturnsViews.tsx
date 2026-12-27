'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Calculator,
  PackageCheck,
  PackageMinus,
  Ship,
  Trash2,
  Undo2,
} from 'lucide-react';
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
import { Mod06CustomsClearancePanel } from './Mod06ParaguayPurchasingViews';

// ----------------------------------------------------------------------------
// 6. /erp/purchasing/goods-receipts — Entrada de Mercancías OP (ObjType 20)
// ----------------------------------------------------------------------------
export function Mod06GoodsReceiptsView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [grpos, setGrpos] = useState<Array<Record<string, unknown>>>([]);
  const [openOrders, setOpenOrders] = useState<Array<Record<string, unknown>>>([]);
  const [reserveInvoices, setReserveInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [sourceMode, setSourceMode] = useState<'DIRECT' | 'PO' | 'RESERVE'>('PO');
  const [selectedPoEntry, setSelectedPoEntry] = useState('');
  const [selectedResEntry, setSelectedResEntry] = useState('');
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [itemCode, setItemCode] = useState('IND-001');
  const [quantity, setQuantity] = useState('5');
  const [unitPriceFc, setUnitPriceFc] = useState('1000');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('7550');
  const [freightCapLc, setFreightCapLc] = useState('0');
  const [bpRefNum, setBpRefNum] = useState('REM-001-00981');
  const [warehouseCode, setWarehouseCode] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, gRes, poRes, resInv] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ goodsReceipts: Array<Record<string, unknown>> }>('/api/v1/purchasing/goods-receipts'),
        mod06FetchJson<{ orders: Array<Record<string, unknown>> }>('/api/v1/purchasing/orders'),
        mod06FetchJson<{ invoices: Array<Record<string, unknown>> }>('/api/v1/purchasing/invoices?isReserve=true'),
      ]);
      setOverview(ov);
      setGrpos(gRes.goodsReceipts);
      if ((ov.warehouses?.length ?? 0) > 0 && !warehouseCode) {
        setWarehouseCode(ov.warehouses![0].warehouseCode);
      }
      const openPos = poRes.orders.filter((o) => String(o.doc_status) === 'OPEN');
      setOpenOrders(openPos);
      const poFromQuery =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('poDocEntry')
          : null;
      if (poFromQuery && openPos.some((o) => String(o.doc_entry) === poFromQuery)) {
        setSourceMode('PO');
        setSelectedPoEntry(poFromQuery);
      } else if (openPos.length && !selectedPoEntry) {
        setSelectedPoEntry(String(openPos[0].doc_entry));
      } else if (openPos.length === 0) {
        setSourceMode('DIRECT');
      }
      const openRes = resInv.invoices.filter((i) =>
        ((i.lines as Array<Record<string, unknown>>) ?? []).some((l) => Number(l.open_qty ?? 0) > 0)
      );
      setReserveInvoices(openRes);
      if (openRes.length && !selectedResEntry) setSelectedResEntry(String(openRes[0].doc_entry));
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
      if (ov.items.length && !ov.items.some((i) => i.itemCode === itemCode)) setItemCode(ov.items[0].itemCode);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando recepciones.', ok: null });
    }
  }, [bpCode, itemCode, selectedPoEntry, selectedResEntry, warehouseCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      let payload: Record<string, unknown>;
      if (sourceMode === 'PO' && selectedPoEntry) {
        const po = openOrders.find((o) => String(o.doc_entry) === selectedPoEntry);
        const lines = ((po?.lines as Array<Record<string, unknown>>) ?? [])
          .filter((l) => Number(l.open_qty ?? 0) > 0)
          .map((l) => ({
            baseObjType: 22,
            baseDocEntry: Number(selectedPoEntry),
            baseLineNum: Number(l.line_num),
            itemCode: String(l.item_code),
            quantity: Number(quantity) > 0 && Number((po?.lines as unknown[])?.length ?? 1) === 1 ? quantity : String(l.open_qty),
            unitPriceFc: String(l.unit_price_fc),
            warehouseCode: warehouseCode || undefined,
            batchNumber: batchNumber.trim() || undefined,
            expirationDate: expirationDate.trim() || undefined,
          }));
        payload = {
          bpId: Number(po?.bp_id),
          bpRefNum,
          warehouseCode: warehouseCode || undefined,
          currencyCode: String(po?.currency_code ?? 'USD'),
          exchangeRate: String(po?.exchange_rate ?? '7550'),
          freightCapLc,
          baseObjType: 22,
          baseDocEntry: Number(selectedPoEntry),
          lines,
        };
      } else if (sourceMode === 'RESERVE' && selectedResEntry) {
        const ri = reserveInvoices.find((i) => String(i.doc_entry) === selectedResEntry);
        const lines = ((ri?.lines as Array<Record<string, unknown>>) ?? [])
          .filter((l) => Number(l.open_qty ?? 0) > 0)
          .map((l) => ({
            baseObjType: 18,
            baseDocEntry: Number(selectedResEntry),
            baseLineNum: Number(l.line_num),
            itemCode: String(l.item_code),
            quantity: String(l.open_qty),
            unitPriceFc: String(l.unit_price_fc),
            warehouseCode: warehouseCode || undefined,
            batchNumber: batchNumber.trim() || undefined,
            expirationDate: expirationDate.trim() || undefined,
          }));
        payload = {
          bpId: Number(ri?.bp_id),
          bpRefNum,
          warehouseCode: warehouseCode || undefined,
          currencyCode: String(ri?.currency_code ?? 'PYG'),
          exchangeRate: String(ri?.exchange_rate ?? '1'),
          baseObjType: 18,
          baseDocEntry: Number(selectedResEntry),
          lines,
        };
      } else {
        payload = {
          bpCode,
          bpRefNum,
          warehouseCode: warehouseCode || undefined,
          currencyCode,
          exchangeRate,
          freightCapLc,
          lines: [
            {
              itemCode,
              quantity,
              unitPriceFc,
              warehouseCode: warehouseCode || undefined,
              batchNumber: batchNumber.trim() || undefined,
              expirationDate: expirationDate.trim() || undefined,
            },
          ],
        };
      }

      const res = await mod06FetchJson<{ docNum: number; totalInventoryLc: string; journalEntryId: number | null }>(
        '/api/v1/purchasing/goods-receipts',
        { method: 'POST', body: JSON.stringify(payload) }
      );
      setBatchNumber('');
      setExpirationDate('');
      setNotice({
        error: null,
        ok: `Recepción #${res.docNum} contabilizada e ingresada al inventario real (Gs. ${fmtPyg(res.totalInventoryLc)}, Asiento #${res.journalEntryId ?? '-'}).`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error registrando recepción.', ok: null });
    }
  };

  const cancelGrpo = async (docEntry: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod06FetchJson(`/api/v1/purchasing/goods-receipts/${docEntry}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelación desde UI Recepciones' }),
      });
      setNotice({ error: null, ok: `Recepción #${docEntry} cancelada y asiento revertido.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cancelando recepción.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Recepciones de Mercancía (Compras)
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Registra ingreso físico directo al inventario real y almacenes con control de lote/vencimiento y asiento contable automático.
        </p>
      </div>

      <Mod06Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap gap-2">
          {([
            { id: 'PO', label: `Desde Orden de Compra (${openOrders.length})` },
            { id: 'RESERVE', label: `Desde Factura de Reserva (${reserveInvoices.length})` },
            { id: 'DIRECT', label: 'Recepción Directa' },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSourceMode(m.id)}
              className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
                sourceMode === m.id
                  ? 'bg-[#556D10] text-white border-[#556D10]'
                  : 'studio-elevated text-[var(--studio-ink)] border-[var(--studio-border)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {sourceMode === 'PO' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Pedido Base Abierto (PO)</span>
              <select value={selectedPoEntry} onChange={(e) => setSelectedPoEntry(e.target.value)} className={MOD06_INPUT}>
                {openOrders.length === 0 ? (
                  <option value="">Sin pedidos abiertos</option>
                ) : (
                  openOrders.map((po) => (
                    <option key={String(po.doc_entry)} value={String(po.doc_entry)}>
                      PO-{String(po.doc_num)} — {String(po.bp_name)} (Gs. {fmtPyg(String(po.total_lc))})
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Cantidad a Recibir (1ra línea si aplica)</span>
              <input type="number" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={MOD06_INPUT} />
            </label>
          </div>
        )}

        {sourceMode === 'RESERVE' && (
          <label className="space-y-1 text-[12px] font-semibold block">
            <span>Factura de Reserva Pendiente de Recepción</span>
            <select value={selectedResEntry} onChange={(e) => setSelectedResEntry(e.target.value)} className={MOD06_INPUT}>
              {reserveInvoices.length === 0 ? (
                <option value="">Sin facturas de reserva pendientes</option>
              ) : (
                reserveInvoices.map((ri) => (
                  <option key={String(ri.doc_entry)} value={String(ri.doc_entry)}>
                    18R-{String(ri.doc_num)} — {String(ri.bp_name)} (Gs. {fmtPyg(String(ri.total_lc))})
                  </option>
                ))
              )}
            </select>
          </label>
        )}

        {sourceMode === 'DIRECT' && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Proveedor</span>
              <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
                {(overview?.vendors ?? []).map((v) => (
                  <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Artículo</span>
              <select value={itemCode} onChange={(e) => setItemCode(e.target.value)} className={MOD06_INPUT}>
                {(overview?.items ?? []).map((it) => (
                  <option key={it.itemId} value={it.itemCode}>{it.itemCode} — {it.name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Cantidad</span>
              <input type="number" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={MOD06_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Moneda</span>
              <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={MOD06_INPUT}>
                <option value="USD">USD</option>
                <option value="PYG">PYG</option>
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Tipo Cambio</span>
              <input type="number" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className={MOD06_INPUT} disabled={currencyCode === 'PYG'} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Precio Unitario</span>
              <input type="number" step="0.01" value={unitPriceFc} onChange={(e) => setUnitPriceFc(e.target.value)} className={MOD06_INPUT} />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Almacén Destino (Inventario Mod 09)</span>
            <select value={warehouseCode} onChange={(e) => setWarehouseCode(e.target.value)} className={MOD06_INPUT}>
              {(overview?.warehouses ?? [{ warehouseCode: 'WH-01', name: 'Almacén Principal' }]).map((wh) => (
                <option key={wh.warehouseCode} value={wh.warehouseCode}>
                  {wh.warehouseCode} — {wh.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Nro. de Lote (opcional)</span>
            <input
              value={batchNumber}
              onChange={(e) => setBatchNumber(e.target.value)}
              placeholder="Ej. LOT-IMP-01"
              className={MOD06_INPUT}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Vencimiento Lote (opcional)</span>
            <input
              type="date"
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              className={MOD06_INPUT}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Nro. Remisión Proveedor</span>
            <input value={bpRefNum} onChange={(e) => setBpRefNum(e.target.value)} className={MOD06_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Flete Capitalizable Inicial (PYG)</span>
            <input type="number" value={freightCapLc} onChange={(e) => setFreightCapLc(e.target.value)} className={MOD06_INPUT} />
          </label>
          <div className="flex justify-end">
            <button type="submit" className={MOD06_BTN_PRIMARY}>
              <PackageCheck className="w-4 h-4" />
              <span>Registrar Recepción</span>
            </button>
          </div>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Entradas de Mercancías Registradas</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Recepción #</th>
                <th className="py-2 pr-3">Proveedor</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3 text-right">Asiento JE</th>
                <th className="py-2 pr-3 text-right">Valor Inventario PYG</th>
                <th className="py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {grpos.map((g) => (
                <tr key={String(g.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono font-bold">REC-{String(g.doc_num)}</td>
                  <td className="py-2 pr-3 font-semibold">{String(g.bp_name)}</td>
                  <td className="py-2 pr-3">
                    <span className="px-2 py-0.5 rounded-[6px] studio-elevated text-[11px] font-bold">{String(g.doc_status)}</span>
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">{g.journal_entry_id ? `#${g.journal_entry_id}` : '-'}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(g.total_inventory_lc))}</td>
                  <td className="py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Mod06RelationshipMapButton objType={20} docEntry={Number(g.doc_entry)} />
                      {String(g.cancel_status) === 'NONE' && (
                        <button type="button" onClick={() => void cancelGrpo(Number(g.doc_entry))} className={MOD06_BTN_DANGER}>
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
// 7. /erp/purchasing/return-requests — Solicitud de Devolución (ObjType 234000032)
// ----------------------------------------------------------------------------
export function Mod06ReturnRequestsView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [itemCode, setItemCode] = useState('IND-001');
  const [quantity, setQuantity] = useState('1');
  const [reasonCode, setReasonCode] = useState('DEFECTO_CALIDAD');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, res] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ returnRequests: Array<Record<string, unknown>> }>('/api/v1/purchasing/return-requests'),
      ]);
      setOverview(ov);
      setRows(res.returnRequests);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
      if (ov.items.length && !ov.items.some((i) => i.itemCode === itemCode)) setItemCode(ov.items[0].itemCode);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando solicitudes RMA.', ok: null });
    }
  }, [bpCode, itemCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<{ docNum: number }>('/api/v1/purchasing/return-requests', {
        method: 'POST',
        body: JSON.stringify({
          bpCode,
          reasonCode,
          lines: [{ itemCode, quantity }],
        }),
      });
      setNotice({ error: null, ok: `Solicitud de Devolución RMA #${res.docNum} registrada.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando RMA.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Solicitudes de Devolución a Proveedor
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Autoriza la devolución logística sin mover stock físico ni contabilizar hasta confirmar la salida en Devolución de Mercancías.
        </p>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />
      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold">
          <span>Proveedor</span>
          <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
            {(overview?.vendors ?? []).map((v) => <option key={v.bpId} value={v.bpCode}>{v.bpCode} — {v.bpName}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-semibold">
          <span>Artículo</span>
          <select value={itemCode} onChange={(e) => setItemCode(e.target.value)} className={MOD06_INPUT}>
            {(overview?.items ?? []).map((it) => <option key={it.itemId} value={it.itemCode}>{it.itemCode}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-semibold">
          <span>Cantidad</span>
          <input type="number" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={MOD06_INPUT} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold">
          <span>Motivo RMA</span>
          <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className={MOD06_INPUT}>
            <option value="DEFECTO_CALIDAD">Defecto de Calidad</option>
            <option value="DANO_TRANSITO">Daño en Transporte</option>
            <option value="ESPECIFICACION_INCORRECTA">Especificación Incorrecta</option>
          </select>
        </label>
        <button type="submit" className={MOD06_BTN_PRIMARY}>
          <Undo2 className="w-4 h-4" />
          <span>Crear RMA</span>
        </button>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <th className="py-2 pr-3">RMA #</th>
              <th className="py-2 pr-3">Proveedor</th>
              <th className="py-2 pr-3">Motivo</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 text-right">Valor Estimado PYG</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-mono font-bold">RMA-{String(r.doc_num)}</td>
                <td className="py-2 pr-3">{String(r.bp_name)}</td>
                <td className="py-2 pr-3">{String(r.reason_code)}</td>
                <td className="py-2 pr-3">{String(r.doc_status)}</td>
                <td className="py-2 text-right tabular-nums">Gs. {fmtPyg(String(r.total_lc))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 8. /erp/purchasing/goods-returns — Devolución de Mercancías (ObjType 21)
// ----------------------------------------------------------------------------
export function Mod06GoodsReturnsView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [returns, setReturns] = useState<Array<Record<string, unknown>>>([]);
  const [grpos, setGrpos] = useState<Array<Record<string, unknown>>>([]);
  const [selectedGrpo, setSelectedGrpo] = useState('');
  const [bpCode, setBpCode] = useState('P-SUR-01');
  const [itemCode, setItemCode] = useState('IND-001');
  const [quantity, setQuantity] = useState('1');
  const [reopenBasePo, setReopenBasePo] = useState(true);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, retRes, gRes] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ goodsReturns: Array<Record<string, unknown>> }>('/api/v1/purchasing/goods-returns'),
        mod06FetchJson<{ goodsReceipts: Array<Record<string, unknown>> }>('/api/v1/purchasing/goods-receipts'),
      ]);
      setOverview(ov);
      setReturns(retRes.goodsReturns);
      const openG = gRes.goodsReceipts.filter((g) => String(g.cancel_status) === 'NONE' && String(g.doc_status) === 'OPEN');
      setGrpos(openG);
      if (ov.vendors.length && !ov.vendors.some((v) => v.bpCode === bpCode)) setBpCode(ov.vendors[0].bpCode);
      if (ov.items.length && !ov.items.some((i) => i.itemCode === itemCode)) setItemCode(ov.items[0].itemCode);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando devoluciones.', ok: null });
    }
  }, [bpCode, itemCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod06StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const baseG = selectedGrpo ? grpos.find((g) => String(g.doc_entry) === selectedGrpo) : null;
      const firstLine = ((baseG?.lines as Array<Record<string, unknown>>) ?? [])[0];
      const res = await mod06FetchJson<{ docNum: number; totalReturnedLc: string; journalEntryId: number | null }>(
        '/api/v1/purchasing/goods-returns',
        {
          method: 'POST',
          body: JSON.stringify({
            bpId: baseG ? Number(baseG.bp_id) : undefined,
            bpCode: baseG ? undefined : bpCode,
            reopenBasePo,
            baseObjType: baseG ? 20 : null,
            baseDocEntry: baseG ? Number(baseG.doc_entry) : null,
            lines: [
              {
                itemCode: firstLine ? String(firstLine.item_code) : itemCode,
                quantity,
                baseObjType: baseG ? 20 : null,
                baseDocEntry: baseG ? Number(baseG.doc_entry) : null,
                baseLineNum: firstLine ? Number(firstLine.line_num) : null,
              },
            ],
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Devolución #${res.docNum} contabilizada (Gs. ${fmtPyg(res.totalReturnedLc)}, Asiento #${res.journalEntryId ?? '-'}).`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error registrando devolución.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Devolución de Mercancías a Proveedor
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Reversa el stock físico y descarga la cuenta de Dotación (2.1.09.001), permitiendo reabrir automáticamente el saldo del Pedido base (PO).
        </p>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />
      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
            <span>Recepción Base (Opcional para vínculo directo)</span>
            <select value={selectedGrpo} onChange={(e) => setSelectedGrpo(e.target.value)} className={MOD06_INPUT}>
              <option value="">Salida manual por Proveedor / Artículo</option>
              {grpos.map((g) => (
                <option key={String(g.doc_entry)} value={String(g.doc_entry)}>
                  REC-{String(g.doc_num)} — {String(g.bp_name)}
                </option>
              ))}
            </select>
          </label>
          {!selectedGrpo && (
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Proveedor</span>
              <select value={bpCode} onChange={(e) => setBpCode(e.target.value)} className={MOD06_INPUT}>
                {(overview?.vendors ?? []).map((v) => <option key={v.bpId} value={v.bpCode}>{v.bpCode}</option>)}
              </select>
            </label>
          )}
          {!selectedGrpo && (
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Artículo</span>
              <select value={itemCode} onChange={(e) => setItemCode(e.target.value)} className={MOD06_INPUT}>
                {(overview?.items ?? []).map((it) => <option key={it.itemId} value={it.itemCode}>{it.itemCode}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Cantidad Devuelta</span>
            <input type="number" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={MOD06_INPUT} />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer">
            <input type="checkbox" checked={reopenBasePo} onChange={(e) => setReopenBasePo(e.target.checked)} />
            <span>Reabrir saldo pendiente del Pedido de Compra base (reopenBasePO)</span>
          </label>
          <button type="submit" className={MOD06_BTN_PRIMARY}>
            <PackageMinus className="w-4 h-4" />
            <span>Registrar Devolución</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <th className="py-2 pr-3">Dev. #</th>
              <th className="py-2 pr-3">Proveedor</th>
              <th className="py-2 pr-3">Reabre PO</th>
              <th className="py-2 pr-3">Asiento JE</th>
              <th className="py-2 text-right">Valor Devuelto PYG</th>
            </tr>
          </thead>
          <tbody>
            {returns.map((r) => (
              <tr key={String(r.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-mono font-bold">RET-{String(r.doc_num)}</td>
                <td className="py-2 pr-3">{String(r.bp_name)}</td>
                <td className="py-2 pr-3">{Boolean(r.reopen_base_po) ? 'Sí' : 'No'}</td>
                <td className="py-2 pr-3 font-mono">{r.journal_entry_id ? `#${r.journal_entry_id}` : '-'}</td>
                <td className="py-2 text-right tabular-nums">Gs. {fmtPyg(String(r.total_returned_lc))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 9. /erp/purchasing/landed-costs — Precios de Entrega (ObjType 69)
// ----------------------------------------------------------------------------
export function Mod06LandedCostsView() {
  const [overview, setOverview] = useState<Mod06OverviewData | null>(null);
  const [lcMode, setLcMode] = useState<'STANDARD' | 'SOFIA_DNA'>('STANDARD');
  const [grpos, setGrpos] = useState<Array<Record<string, unknown>>>([]);
  const [landedCosts, setLandedCosts] = useState<Array<Record<string, unknown>>>([]);
  const [selectedGrpoEntry, setSelectedGrpoEntry] = useState('');
  const [customsRatePct, setCustomsRatePct] = useState('12');
  const [freightDoc, setFreightDoc] = useState('450');
  const [dispatchDoc, setDispatchDoc] = useState('180');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('7550');
  const [actualCustomsLc, setActualCustomsLc] = useState('');
  const [preview, setPreview] = useState<{
    totalFobLc: string;
    totalBeforeCustomsLc: string;
    projectedCustomsLc: string;
    actualCustomsLc: string;
    totalAfterCustomsLc: string;
    totalAddedToInventoryLc: string;
    totalAddedToVarianceLc: string;
    lines: Array<{
      itemCode: string;
      lineQty: string;
      qtyStillInStock: string;
      fobValueLc: string;
      cifValueLc: string;
      customsDutyLc: string;
      addedToInventoryLc: string;
      addedToVarianceLc: string;
    }>;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const [ov, gRes, lcRes] = await Promise.all([
        mod06FetchJson<Mod06OverviewData>('/api/v1/purchasing/overview'),
        mod06FetchJson<{ goodsReceipts: Array<Record<string, unknown>> }>('/api/v1/purchasing/goods-receipts'),
        mod06FetchJson<{ landedCosts: Array<Record<string, unknown>> }>('/api/v1/purchasing/landed-costs'),
      ]);
      setOverview(ov);
      const validGrpos = gRes.goodsReceipts.filter((g) => String(g.cancel_status) === 'NONE');
      setGrpos(validGrpos);
      if (validGrpos.length && !selectedGrpoEntry) setSelectedGrpoEntry(String(validGrpos[0].doc_entry));
      setLandedCosts(lcRes.landedCosts);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando Landed Costs.', ok: null });
    }
  }, [selectedGrpoEntry]);

  useEffect(() => {
    void load();
  }, [load]);

  const buildPayload = (simulate: boolean) => {
    const g = grpos.find((x) => String(x.doc_entry) === selectedGrpoEntry);
    const lines = ((g?.lines as Array<Record<string, unknown>>) ?? []).map((l) => ({
      baseObjType: 20,
      baseDocEntry: Number(selectedGrpoEntry),
      baseLineNum: Number(l.line_num),
      customsRatePct,
      weightTotal: String(l.weight_total ?? '100'),
      volumeTotal: String(l.volume_total ?? '2'),
    }));
    return {
      bpId: g ? Number(g.bp_id) : overview?.vendors[0]?.bpId,
      currencyCode,
      exchangeRate,
      postingDate: '2026-11-20',
      actualCustomsLc: actualCustomsLc.trim() || null,
      simulate,
      baseLines: lines,
      charges: [
        { lcTypeCode: 'FLETE-INT', allocMethod: 'CASH_VALUE_BEFORE_CUSTOMS', includeForCustoms: true, amountDoc: freightDoc },
        { lcTypeCode: 'DESPACHO-LOC', allocMethod: 'EQUAL', includeForCustoms: false, amountDoc: dispatchDoc },
      ],
    };
  };

  const runPreviewOrPost = async (simulate: boolean) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod06FetchJson<NonNullable<typeof preview> & { docNum?: number; journalEntryId?: number }>(
        '/api/v1/purchasing/landed-costs',
        { method: 'POST', body: JSON.stringify(buildPayload(simulate)) }
      );
      setPreview(res);
      if (!simulate) {
        setNotice({
          error: null,
          ok: `Precios de Entrega LC #${res.docNum} contabilizado (Inventario +Gs. ${fmtPyg(res.totalAddedToInventoryLc)}, Varianza +Gs. ${fmtPyg(res.totalAddedToVarianceLc)}, Asiento #${res.journalEntryId}).`,
        });
        await load();
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error calculando Landed Cost.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Precios de Entrega y Costos de Importación
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Motor de 5 fases (FOB, Grupo A Pre-Aduana, Base CIF y Arancel, Grupo B Post-Aduana y Prorrateo Inventario vs Stock Vendido) o liquidación de Despacho DNA / SOFIA.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setLcMode('STANDARD')}
          className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
            lcMode === 'STANDARD'
              ? 'bg-[#6E8B14] text-white border-[#6E8B14]'
              : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
          }`}
        >
          Prorrateo Estándar 5 Fases
        </button>
        <button
          type="button"
          onClick={() => setLcMode('SOFIA_DNA')}
          className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
            lcMode === 'SOFIA_DNA'
              ? 'bg-[#6E8B14] text-white border-[#6E8B14]'
              : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
          }`}
        >
          Despacho Importación DNA / SOFIA
        </button>
      </div>
      <Mod06Notice error={notice.error} ok={notice.ok} />

      {lcMode === 'SOFIA_DNA' ? (
        <Mod06CustomsClearancePanel overview={overview} grpos={grpos} onPosted={load} />
      ) : (
        <>
      <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Recepción Base de Importación</span>
            <select value={selectedGrpoEntry} onChange={(e) => setSelectedGrpoEntry(e.target.value)} className={MOD06_INPUT}>
              {grpos.map((g) => (
                <option key={String(g.doc_entry)} value={String(g.doc_entry)}>
                  REC-{String(g.doc_num)} — {String(g.bp_name)} (Gs. {fmtPyg(String(g.subtotal_lc))})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Moneda Gastos</span>
            <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={MOD06_INPUT}>
              <option value="USD">USD</option>
              <option value="PYG">PYG</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Tipo Cambio</span>
            <input type="number" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className={MOD06_INPUT} disabled={currencyCode === 'PYG'} />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Flete Pre-Aduana ({currencyCode})</span>
            <input type="number" value={freightDoc} onChange={(e) => setFreightDoc(e.target.value)} className={MOD06_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Arancel Aduana s/ CIF (%)</span>
            <input type="number" value={customsRatePct} onChange={(e) => setCustomsRatePct(e.target.value)} className={MOD06_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Despacho Post-Aduana ({currencyCode})</span>
            <input type="number" value={dispatchDoc} onChange={(e) => setDispatchDoc(e.target.value)} className={MOD06_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Aduana Real PYG (Opcional)</span>
            <input type="number" placeholder="Auto CIF × %" value={actualCustomsLc} onChange={(e) => setActualCustomsLc(e.target.value)} className={MOD06_INPUT} />
          </label>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => void runPreviewOrPost(true)} disabled={!selectedGrpoEntry} className={MOD06_BTN_SECONDARY}>
            <Calculator className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Previsualizar Prorrateo 5 Fases</span>
          </button>
          <button type="button" onClick={() => void runPreviewOrPost(false)} disabled={!selectedGrpoEntry} className={MOD06_BTN_PRIMARY}>
            <Ship className="w-4 h-4" />
            <span>Contabilizar Landed Cost</span>
          </button>
        </div>

        {preview && (
          <div className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] space-y-2">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[12px]">
              <div>FOB Base: <strong>Gs. {fmtPyg(preview.totalFobLc)}</strong></div>
              <div>Pre-Aduana: <strong>Gs. {fmtPyg(preview.totalBeforeCustomsLc)}</strong></div>
              <div>Aduana CIF: <strong>Gs. {fmtPyg(preview.actualCustomsLc)}</strong></div>
              <div>A Inventario: <strong className="text-[#556D10] dark:text-[#D9F99D]">Gs. {fmtPyg(preview.totalAddedToInventoryLc)}</strong></div>
              <div>A Varianza (Vendido): <strong>Gs. {fmtPyg(preview.totalAddedToVarianceLc)}</strong></div>
            </div>
          </div>
        )}
      </div>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)]">
        <h3 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Documentos de Precios de Entrega</h3>
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <th className="py-2 pr-3">LC #</th>
              <th className="py-2 pr-3">Proveedor</th>
              <th className="py-2 pr-3 text-right">Aduana PYG</th>
              <th className="py-2 pr-3 text-right">A Inventario PYG</th>
              <th className="py-2 pr-3 text-right">A Varianza PYG</th>
              <th className="py-2 text-right">Trazabilidad</th>
            </tr>
          </thead>
          <tbody>
            {landedCosts.map((lc) => (
              <tr key={String(lc.doc_entry)} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-mono font-bold">LC-{String(lc.doc_num)}</td>
                <td className="py-2 pr-3">{String(lc.vendor_bp_name)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(lc.actual_customs_lc))}</td>
                <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(lc.total_added_inv_lc))}</td>
                <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtPyg(String(lc.total_added_var_lc))}</td>
                <td className="py-2 text-right">
                  <Mod06RelationshipMapButton objType={69} docEntry={Number(lc.doc_entry)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
        </>
      )}
    </div>
  );
}
