'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  CheckCircle2,
  Play,
  Plus,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  fmtMod11Num,
  fmtMod11Pyg,
  MOD11_BTN_DANGER,
  MOD11_BTN_PRIMARY,
  MOD11_BTN_SECONDARY,
  MOD11_INPUT,
  mod11FetchJson,
  Mod11Notice,
  type Mod11OverviewData,
} from './mod11-client';

export function Mod11ProductionOrdersView() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [items, setItems] = useState<Mod11OverviewData['items']>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [orderType, setOrderType] = useState<'STANDARD' | 'SPECIAL' | 'DISASSEMBLY'>('STANDARD');
  const [parentItemCode, setParentItemCode] = useState('IND-001');
  const [plannedQty, setPlannedQty] = useState('2');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  const [autoRelease, setAutoRelease] = useState(true);
  const [quickQty, setQuickQty] = useState('');
  const [quickBatch, setQuickBatch] = useState('');
  const [quickExpDate, setQuickExpDate] = useState('');
  const [quickCloseComplete, setQuickCloseComplete] = useState(true);

  const load = useCallback(async () => {
    try {
      const [ordRes, ov] = await Promise.all([
        mod11FetchJson<{ orders: Array<Record<string, unknown>> }>('/api/v1/production/orders'),
        mod11FetchJson<Mod11OverviewData>('/api/v1/production/overview'),
      ]);
      setOrders(ordRes.orders);
      setItems(ov.items);
      if (ordRes.orders.length > 0 && !selected) {
        setSelected(ordRes.orders[0]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Órdenes de Fabricación.');
    }
  }, [selected]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreateOrder = async () => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod11FetchJson<{ order: Record<string, unknown> }>('/api/v1/production/orders', {
        method: 'POST',
        body: JSON.stringify({
          orderType,
          parentItemCode,
          plannedQty,
          startDate,
          dueDate,
          autoRelease,
        }),
      });
      setSelected(res.order);
      setOk(`Orden ${String(res.order.doc_num_formatted)} creada (${String(res.order.status)}).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando Orden de Fabricación.');
    } finally {
      setBusy(false);
    }
  };

  const onTransition = async (docEntry: number, action: 'release' | 'close' | 'cancel') => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod11FetchJson<{ order: Record<string, unknown> }>(
        `/api/v1/production/orders/${docEntry}/${action}`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setSelected(res.order);
      setOk(`Orden ${String(res.order.doc_num_formatted)} actualizada a ${String(res.order.status)}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando transición de estado.');
    } finally {
      setBusy(false);
    }
  };

  const onQuickProduce = async (docEntry: number, withCustomOptions = false) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const payload = withCustomOptions
        ? {
            quantity: quickQty.trim() || undefined,
            batchNumber: quickBatch.trim() || undefined,
            expirationDate: quickExpDate.trim() || undefined,
            closeWhenComplete: quickCloseComplete,
          }
        : { closeWhenComplete: true };
      const res = await mod11FetchJson<{ receivedTotalValueLc: string; qtyReceived?: string }>(
        `/api/v1/production/orders/${docEntry}/quick-produce`,
        { method: 'POST', body: JSON.stringify(payload) }
      );
      if (withCustomOptions) {
        setQuickQty('');
        setQuickBatch('');
        setQuickExpDate('');
      }
      setOk(
        `Producción contabilizada e ingresada al inventario (${fmtMod11Pyg(res.receivedTotalValueLc)} PYG).`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando producción rápida.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Nueva Orden de Fabricación</h2>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Tipo</label>
            <select
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as 'STANDARD' | 'SPECIAL' | 'DISASSEMBLY')}
              className={MOD11_INPUT}
            >
              <option value="STANDARD">Estándar</option>
              <option value="SPECIAL">Especial</option>
              <option value="DISASSEMBLY">Desmontaje</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Producto</label>
            <input
              value={parentItemCode}
              onChange={(e) => setParentItemCode(e.target.value)}
              list="mod11-orders-items"
              className={MOD11_INPUT}
            />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad Planificada</label>
            <input value={plannedQty} onChange={(e) => setPlannedQty(e.target.value)} className={MOD11_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Inicio</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={MOD11_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Vencimiento</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={MOD11_INPUT} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-ink)] cursor-pointer">
            <input type="checkbox" checked={autoRelease} onChange={(e) => setAutoRelease(e.target.checked)} />
            <span>Liberar automáticamente al crear (compromete stock y capacidad)</span>
          </label>
          <button type="button" disabled={busy} onClick={onCreateOrder} className={MOD11_BTN_PRIMARY}>
            <Plus className="w-4 h-4" />
            <span>Crear Orden</span>
          </button>
        </div>
        <datalist id="mod11-orders-items">
          {items.map((it) => (
            <option key={it.item_id} value={it.item_code}>
              {it.name}
            </option>
          ))}
        </datalist>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Órdenes Registradas</h2>
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] studio-elevated">
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Orden</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Producto</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)]">Estado</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Plan / Comp.</th>
                  <th className="py-2 px-3 font-semibold text-[var(--studio-muted)] text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const de = Number(o.doc_entry);
                  const st = String(o.status);
                  const planN = Number(o.planned_qty ?? 0);
                  const compN = Number(o.completed_qty ?? 0);
                  const pct = planN > 0 ? Math.min(100, Math.round((compN / planN) * 100)) : 0;
                  return (
                    <tr
                      key={de}
                      tabIndex={0}
                      role="button"
                      onClick={() => setSelected(o)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelected(o);
                        }
                      }}
                      className="border-b border-[var(--studio-border)] last:border-0 hover:bg-[var(--studio-elevated)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6E8B14]"
                    >
                      <td className="py-2 px-3 font-bold font-mono text-[var(--studio-ink)]">{String(o.doc_num_formatted)}</td>
                      <td className="py-2 px-3">{String(o.parent_item_code)}</td>
                      <td className="py-2 px-3 text-[12px] font-semibold">{st}</td>
                      <td className="py-2 px-3 text-right tabular-nums min-w-[130px]">
                        <div>
                          {fmtMod11Num(o.completed_qty as string)} / {fmtMod11Num(o.planned_qty as string)}
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[var(--studio-border)] mt-1 overflow-hidden">
                          <div
                            className="h-full bg-[#6E8B14] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right space-x-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {(st === 'PLANNED' || st === 'RELEASED') && (
                          <button type="button" disabled={busy} onClick={() => onQuickProduce(de, false)} className={MOD11_BTN_PRIMARY}>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Producir</span>
                          </button>
                        )}
                        {st === 'PLANNED' && (
                          <button type="button" disabled={busy} onClick={() => onTransition(de, 'release')} className={MOD11_BTN_SECONDARY}>
                            <Play className="w-3 h-3" />
                            <span>Liberar</span>
                          </button>
                        )}
                        {st === 'RELEASED' && (
                          <button type="button" disabled={busy} onClick={() => onTransition(de, 'close')} className={MOD11_BTN_SECONDARY}>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Cerrar</span>
                          </button>
                        )}
                        {(st === 'PLANNED' || st === 'RELEASED') && (
                          <button type="button" disabled={busy} onClick={() => onTransition(de, 'cancel')} className={MOD11_BTN_DANGER}>
                            <XCircle className="w-3 h-3" />
                            <span>Cancelar</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Costos en proceso</h2>
          {selected ? (
            <div className="space-y-3 text-[12.5px]">
              <div className="space-y-2">
                <p className="font-bold text-[var(--studio-ink)]">
                  {String(selected.doc_num_formatted)} · {String(selected.order_type)}
                </p>
                <div className="flex justify-between">
                  <span className="text-[var(--studio-muted)]">Materiales emitidos:</span>
                  <span className="tabular-nums font-semibold">{fmtMod11Pyg(selected.actual_item_comp_cost_lc as string)} PYG</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--studio-muted)]">Recursos absorbidos:</span>
                  <span className="tabular-nums font-semibold">{fmtMod11Pyg(selected.actual_resource_cost_lc as string)} PYG</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--studio-muted)]">Producto recibido:</span>
                  <span className="tabular-nums font-semibold">{fmtMod11Pyg(selected.actual_product_cost_lc as string)} PYG</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--studio-muted)]">Subproductos:</span>
                  <span className="tabular-nums font-semibold">{fmtMod11Pyg(selected.actual_byproduct_cost_lc as string)} PYG</span>
                </div>
                <div className="flex justify-between border-t border-[var(--studio-border)] pt-2">
                  <span className="font-bold">Saldo WIP vivo:</span>
                  <span className="tabular-nums font-bold">{fmtMod11Pyg(selected.wip_balance_lc as string)} PYG</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-bold">Varianza liquidada:</span>
                  <span className="tabular-nums font-bold">{fmtMod11Pyg(selected.total_variance_lc as string)} PYG</span>
                </div>
              </div>

              {(String(selected.status) === 'PLANNED' || String(selected.status) === 'RELEASED') && (
                <div className="border-t border-[var(--studio-border)] pt-3 space-y-2">
                  <p className="text-[12px] font-bold text-[var(--studio-ink)]">
                    Producir y registrar ingreso al stock
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                        Cantidad (opc.)
                      </label>
                      <input
                        value={quickQty}
                        onChange={(e) => setQuickQty(e.target.value)}
                        placeholder="Pendiente total"
                        className={MOD11_INPUT}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                        Lote PT (opc.)
                      </label>
                      <input
                        value={quickBatch}
                        onChange={(e) => setQuickBatch(e.target.value)}
                        placeholder="Ej. PT-001"
                        className={MOD11_INPUT}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                      Vencimiento lote (opc.)
                    </label>
                    <input
                      type="date"
                      value={quickExpDate}
                      onChange={(e) => setQuickExpDate(e.target.value)}
                      className={MOD11_INPUT}
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11.5px] text-[var(--studio-body)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quickCloseComplete}
                      onChange={(e) => setQuickCloseComplete(e.target.checked)}
                    />
                    <span>Cerrar orden al completar cantidad planificada</span>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onQuickProduce(Number(selected.doc_entry), true)}
                    className={`${MOD11_BTN_PRIMARY} w-full justify-center`}
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    <span>Producir y registrar ingreso</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[12.5px] text-[var(--studio-muted)]">Seleccioná una orden para inspeccionar costos.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function Mod11IssueForProductionView() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [docEntry, setDocEntry] = useState('');
  const [lineType, setLineType] = useState<'ITEM' | 'RESOURCE' | 'PARENT_ITEM'>('ITEM');
  const [code, setCode] = useState('');
  const [qty, setQty] = useState('1');
  const [batchNumber, setBatchNumber] = useState('');
  const [mode, setMode] = useState<'ISSUE' | 'RETURN'>('ISSUE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    void mod11FetchJson<{ orders: Array<Record<string, unknown>> }>('/api/v1/production/orders')
      .then((res) => {
        const rel = res.orders.filter((o) => String(o.status) === 'RELEASED');
        setOrders(rel);
        if (rel.length > 0) setDocEntry(String(rel[0].doc_entry));
      })
      .catch(() => undefined);
  }, []);

  const onSubmit = async () => {
    if (!docEntry) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      if (mode === 'ISSUE') {
        const res = await mod11FetchJson<{ wipDeltaLc: string }>(
          `/api/v1/production/orders/${docEntry}/issue`,
          {
            method: 'POST',
            body: JSON.stringify({
              lines: [
                {
                  lineType,
                  itemCode: lineType !== 'RESOURCE' ? code : undefined,
                  resourceCode: lineType === 'RESOURCE' ? code : undefined,
                  quantity: qty,
                  batchNumber: batchNumber || undefined,
                },
              ],
            }),
          }
        );
        setOk(`Consumo de insumos contabilizado. Delta WIP: ${fmtMod11Pyg(res.wipDeltaLc)} PYG.`);
      } else {
        const res = await mod11FetchJson<{ returnedValueLc: string }>(
          `/api/v1/production/orders/${docEntry}/return-components`,
          {
            method: 'POST',
            body: JSON.stringify({
              lines: [{ itemCode: code, quantity: qty }],
            }),
          }
        );
        setOk(`Devolución de sobrantes registrada por ${fmtMod11Pyg(res.returnedValueLc)} PYG.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando movimiento de planta.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3 max-w-3xl">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            {mode === 'ISSUE' ? 'Consumo de Insumos para Producción' : 'Devolución de Insumos a Almacén'}
          </h2>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => setMode('ISSUE')} className={mode === 'ISSUE' ? MOD11_BTN_PRIMARY : MOD11_BTN_SECONDARY}>
              <ArrowUpFromLine className="w-3.5 h-3.5" />
              <span>Emisión</span>
            </button>
            <button type="button" onClick={() => setMode('RETURN')} className={mode === 'RETURN' ? MOD11_BTN_PRIMARY : MOD11_BTN_SECONDARY}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Devolución</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Orden Liberada</label>
            <select value={docEntry} onChange={(e) => setDocEntry(e.target.value)} className={MOD11_INPUT}>
              {orders.map((o) => (
                <option key={String(o.doc_entry)} value={String(o.doc_entry)}>
                  {String(o.doc_num_formatted)} — {String(o.parent_item_code)}
                </option>
              ))}
            </select>
          </div>
          {mode === 'ISSUE' && (
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Tipo de consumo</label>
              <select
                value={lineType}
                onChange={(e) => setLineType(e.target.value as 'ITEM' | 'RESOURCE' | 'PARENT_ITEM')}
                className={MOD11_INPUT}
              >
                <option value="ITEM">Materia Prima / Componente</option>
                <option value="RESOURCE">Recurso / Hora Máquina</option>
                <option value="PARENT_ITEM">Producto Padre (Desmontaje)</option>
              </select>
            </div>
          )}
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Código Artículo / Recurso</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ej. MP-CARCASA-01" className={MOD11_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad</label>
            <input value={qty} onChange={(e) => setQty(e.target.value)} className={MOD11_INPUT} />
          </div>
          {mode === 'ISSUE' && lineType !== 'RESOURCE' && (
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Lote consumido (opcional)</label>
              <input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="Ej. MP-LOT-9" className={MOD11_INPUT} />
            </div>
          )}
        </div>

        <button type="button" disabled={busy || !docEntry || !code.trim()} onClick={onSubmit} className={MOD11_BTN_PRIMARY}>
          <span>{mode === 'ISSUE' ? 'Registrar Emisión WIP' : 'Registrar Devolución a Almacén'}</span>
        </button>
      </section>
    </div>
  );
}

export function Mod11ReceiptFromProductionView() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [docEntry, setDocEntry] = useState('');
  const [receiptType, setReceiptType] = useState<'COMPLETED' | 'REJECTED'>('COMPLETED');
  const [qtyReceived, setQtyReceived] = useState('1');
  const [batchNumber, setBatchNumber] = useState('');
  const [autoClose, setAutoClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    void mod11FetchJson<{ orders: Array<Record<string, unknown>> }>('/api/v1/production/orders')
      .then((res) => {
        const rel = res.orders.filter((o) => String(o.status) === 'RELEASED');
        setOrders(rel);
        if (rel.length > 0) setDocEntry(String(rel[0].doc_entry));
      })
      .catch(() => undefined);
  }, []);

  const onReceive = async () => {
    if (!docEntry) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod11FetchJson<{
        receivedTotalValueLc: string;
        backflushItemCostLc: string;
        backflushResourceCostLc: string;
      }>(`/api/v1/production/orders/${docEntry}/receipt`, {
        method: 'POST',
        body: JSON.stringify({
          receiptType,
          qtyReceived,
          allocations: batchNumber.trim() ? [{ batchNumber: batchNumber.trim(), quantity: qtyReceived }] : [],
          autoCloseIfFullyReceived: autoClose,
        }),
      });
      setOk(
        `Ingreso contabilizado (${fmtMod11Pyg(res.receivedTotalValueLc)} PYG). Consumo automático MP: ${fmtMod11Pyg(res.backflushItemCostLc)}, Recursos: ${fmtMod11Pyg(res.backflushResourceCostLc)}.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando Ingreso de Producción.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3 max-w-3xl">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Ingreso de producto terminado
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Orden Liberada</label>
            <select value={docEntry} onChange={(e) => setDocEntry(e.target.value)} className={MOD11_INPUT}>
              {orders.map((o) => (
                <option key={String(o.doc_entry)} value={String(o.doc_entry)}>
                  {String(o.doc_num_formatted)} — {String(o.parent_item_code)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Tipo de Recibo</label>
            <select
              value={receiptType}
              onChange={(e) => setReceiptType(e.target.value as 'COMPLETED' | 'REJECTED')}
              className={MOD11_INPUT}
            >
              <option value="COMPLETED">Completado</option>
              <option value="REJECTED">Rechazado</option>
            </select>
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad Recibida</label>
            <input value={qtyReceived} onChange={(e) => setQtyReceived(e.target.value)} className={MOD11_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Lote Producto Terminado (opcional)</label>
            <input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="Ej. PT-LOT-1" className={MOD11_INPUT} />
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-ink)] cursor-pointer">
          <input type="checkbox" checked={autoClose} onChange={(e) => setAutoClose(e.target.checked)} />
          <span>Cerrar orden y liquidar varianza WIP al completar cantidad planificada</span>
        </label>
        <div>
          <button type="button" disabled={busy || !docEntry} onClick={onReceive} className={MOD11_BTN_PRIMARY}>
            <ArrowDownToLine className="w-4 h-4" />
            <span>Contabilizar Ingreso</span>
          </button>
        </div>
      </section>
    </div>
  );
}

export function Mod11ProductionReportsView() {
  const [reportType, setReportType] = useState<
    'open-orders' | 'variance-analysis' | 'component-shortage' | 'bom-explosion' | 'batch-genealogy'
  >('open-orders');
  const [batchNumber, setBatchNumber] = useState('');
  const [parentItemCode, setParentItemCode] = useState('IND-001');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [genealogy, setGenealogy] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runReport = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (parentItemCode) qs.set('parentItemCode', parentItemCode);
      if (batchNumber) qs.set('batchNumber', batchNumber);
      const res = await mod11FetchJson<Record<string, unknown>>(
        `/api/v1/production/reports/${reportType}?${qs.toString()}`
      );
      setRows((res.rows as Array<Record<string, unknown>>) ?? []);
      setGenealogy((res.genealogy as Record<string, unknown>) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando informe.');
    }
  }, [reportType, parentItemCode, batchNumber]);

  useEffect(() => {
    void runReport();
  }, [runReport]);

  const cols = rows.length > 0 ? Object.keys(rows[0]).slice(0, 8) : [];

  return (
    <div className="space-y-4">
      <Mod11Notice error={error} ok={null} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Informe de Manufactura</label>
            <select
              value={reportType}
              onChange={(e) =>
                setReportType(
                  e.target.value as
                    | 'open-orders'
                    | 'variance-analysis'
                    | 'component-shortage'
                    | 'bom-explosion'
                    | 'batch-genealogy'
                )
              }
              className={MOD11_INPUT}
            >
              <option value="open-orders">Partidas Abiertas de Producción</option>
              <option value="variance-analysis">Análisis de Costos y Varianzas WIP</option>
              <option value="component-shortage">Disponibilidad y Faltantes</option>
              <option value="bom-explosion">Explosión Multinivel BOM</option>
              <option value="batch-genealogy">Genealogía Bidireccional de Lotes</option>
            </select>
          </div>
          {reportType === 'bom-explosion' && (
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Artículo Padre</label>
              <input value={parentItemCode} onChange={(e) => setParentItemCode(e.target.value)} className={MOD11_INPUT} />
            </div>
          )}
          {reportType === 'batch-genealogy' && (
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Número de Lote</label>
              <input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="Ej. MP-LOT-9" className={MOD11_INPUT} />
            </div>
          )}
          <div>
            <button type="button" onClick={runReport} className={MOD11_BTN_PRIMARY}>
              <BarChart3 className="w-4 h-4" />
              <span>Ejecutar Consulta</span>
            </button>
          </div>
        </div>

        {genealogy && (
          <div className="rounded-[10px] border border-[var(--studio-border)] p-3 text-[12.5px] space-y-1">
            <p className="font-bold text-[var(--studio-ink)]">
              Lote rastreado: {String(genealogy.batchNumber)}
            </p>
            <p className="text-[var(--studio-body)]">
              Proveedores: {((genealogy.suppliers as string[]) ?? []).join(', ') || '—'} · Órdenes:{' '}
              {((genealogy.productionOrders as string[]) ?? []).join(', ') || '—'} · Clientes:{' '}
              {((genealogy.customers as string[]) ?? []).join(', ') || '—'}
            </p>
          </div>
        )}

        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] studio-elevated">
                {cols.map((c) => (
                  <th key={c} className="py-2 px-3 font-semibold text-[var(--studio-muted)]">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={idx} className="border-b border-[var(--studio-border)] last:border-0">
                  {cols.map((c) => (
                    <td key={c} className="py-2 px-3 tabular-nums text-[var(--studio-ink)]">
                      {r[c] === null || r[c] === undefined ? '—' : String(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={Math.max(1, cols.length)} className="py-4 px-3 text-center text-[var(--studio-muted)]">
                    Sin resultados para el filtro seleccionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
