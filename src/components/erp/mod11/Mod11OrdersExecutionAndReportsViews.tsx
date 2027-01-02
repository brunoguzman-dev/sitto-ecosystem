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
  mod11TodayIso,
  type Mod11OverviewData,
} from './mod11-client';
import { ErpResponsiveTable } from '@/components/erp/core/ErpResponsiveTable';

export function Mod11ProductionOrdersView() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [items, setItems] = useState<Mod11OverviewData['items']>([]);
  const [warehouses, setWarehouses] = useState<NonNullable<Mod11OverviewData['warehouses']>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [orderType, setOrderType] = useState<'STANDARD' | 'SPECIAL' | 'DISASSEMBLY'>('STANDARD');
  const [parentItemCode, setParentItemCode] = useState('');
  const [warehouseCode, setWarehouseCode] = useState('');
  const [plannedQty, setPlannedQty] = useState('1');
  const [postingDate, setPostingDate] = useState(() => mod11TodayIso());
  const [startDate, setStartDate] = useState(() => mod11TodayIso());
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
      setWarehouses(ov.warehouses ?? []);
      if (ov.items.length > 0) {
        setParentItemCode((prev) => prev || ov.items[0].item_code);
      }
      if (ov.warehouses?.length) {
        setWarehouseCode((prev) => prev || ov.warehouses![0].warehouseCode);
      }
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
          warehouseCode: warehouseCode || undefined,
          plannedQty,
          postingDate,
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
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Producto</label>
            <input
              value={parentItemCode}
              onChange={(e) => setParentItemCode(e.target.value)}
              list="mod11-orders-items"
              placeholder="Seleccionar artículo"
              className={MOD11_INPUT}
            />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Almacén</label>
            <select aria-label="Almacén de producción" value={warehouseCode} onChange={(e) => setWarehouseCode(e.target.value)} className={MOD11_INPUT}>
              {warehouses.map((w) => (
                <option key={w.warehouseCode} value={w.warehouseCode}>
                  {w.warehouseCode} — {w.name}
                </option>
              ))}
              {warehouses.length === 0 && <option value="">Principal</option>}
            </select>
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Cantidad Planificada</label>
            <input value={plannedQty} onChange={(e) => setPlannedQty(e.target.value)} className={MOD11_INPUT} />
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Inicio / Contab.</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPostingDate(e.target.value);
              }}
              className={MOD11_INPUT}
            />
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
          <ErpResponsiveTable
            rows={orders}
            rowKey={(o) => String(o.doc_entry)}
            emptyText="Sin órdenes de fabricación registradas."
            mobileTitle={(o) => `${String(o.doc_num_formatted)} · ${String(o.parent_item_code)}`}
            mobileSubtitle={(o) => `Completado: ${fmtMod11Num(o.completed_qty as string)} / ${fmtMod11Num(o.planned_qty as string)}`}
            mobileBadge={(o) => (
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
                {String(o.status)}
              </span>
            )}
            mobileActions={(o) => {
              const de = Number(o.doc_entry);
              const st = String(o.status);
              return (
                <>
                  <button type="button" onClick={() => setSelected(o)} className={MOD11_BTN_SECONDARY}>
                    <span>Costos WIP</span>
                  </button>
                  {(st === 'PLANNED' || st === 'RELEASED') && (
                    <button type="button" disabled={busy} onClick={() => onQuickProduce(de, false)} className={MOD11_BTN_PRIMARY}>
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      <span>Producir</span>
                    </button>
                  )}
                  {st === 'PLANNED' && (
                    <button type="button" disabled={busy} onClick={() => onTransition(de, 'release')} className={MOD11_BTN_SECONDARY}>
                      <Play className="w-3 h-3" aria-hidden="true" />
                      <span>Liberar</span>
                    </button>
                  )}
                  {st === 'RELEASED' && (
                    <button type="button" disabled={busy} onClick={() => onTransition(de, 'close')} className={MOD11_BTN_SECONDARY}>
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      <span>Cerrar</span>
                    </button>
                  )}
                  {(st === 'PLANNED' || st === 'RELEASED') && (
                    <button type="button" disabled={busy} onClick={() => onTransition(de, 'cancel')} className={MOD11_BTN_DANGER}>
                      <XCircle className="w-3 h-3" aria-hidden="true" />
                      <span>Cancelar</span>
                    </button>
                  )}
                </>
              );
            }}
            columns={[
              {
                key: 'doc',
                header: 'Orden',
                hideOnMobile: true,
                cellClassName: 'font-bold font-mono text-[var(--studio-ink)]',
                render: (o) => (
                  <button type="button" onClick={() => setSelected(o)} className="hover:underline cursor-pointer text-left">
                    {String(o.doc_num_formatted)}
                  </button>
                ),
              },
              { key: 'prod', header: 'Producto', hideOnMobile: true, render: (o) => String(o.parent_item_code) },
              { key: 'st', header: 'Estado', hideOnMobile: true, cellClassName: 'text-[12px] font-semibold', render: (o) => String(o.status) },
              {
                key: 'pct',
                header: 'Plan / Comp.',
                align: 'right',
                cellClassName: 'tabular-nums min-w-[130px]',
                render: (o) => {
                  const planN = Number(o.planned_qty ?? 0);
                  const compN = Number(o.completed_qty ?? 0);
                  const pct = planN > 0 ? Math.min(100, Math.round((compN / planN) * 100)) : 0;
                  return (
                    <div>
                      <div>
                        {fmtMod11Num(o.completed_qty as string)} / {fmtMod11Num(o.planned_qty as string)}
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--studio-border)] mt-1 overflow-hidden">
                        <div className="h-full bg-[#6E8B14] transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'act',
                header: 'Acciones',
                align: 'right',
                hideOnMobile: true,
                render: (o) => {
                  const de = Number(o.doc_entry);
                  const st = String(o.status);
                  return (
                    <div className="inline-flex flex-wrap justify-end gap-1">
                      {(st === 'PLANNED' || st === 'RELEASED') && (
                        <button type="button" disabled={busy} onClick={() => onQuickProduce(de, false)} className={MOD11_BTN_PRIMARY}>
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          <span>Producir</span>
                        </button>
                      )}
                      {st === 'PLANNED' && (
                        <button type="button" disabled={busy} onClick={() => onTransition(de, 'release')} className={MOD11_BTN_SECONDARY}>
                          <Play className="w-3 h-3" aria-hidden="true" />
                          <span>Liberar</span>
                        </button>
                      )}
                      {st === 'RELEASED' && (
                        <button type="button" disabled={busy} onClick={() => onTransition(de, 'close')} className={MOD11_BTN_SECONDARY}>
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          <span>Cerrar</span>
                        </button>
                      )}
                      {(st === 'PLANNED' || st === 'RELEASED') && (
                        <button type="button" disabled={busy} onClick={() => onTransition(de, 'cancel')} className={MOD11_BTN_DANGER}>
                          <XCircle className="w-3 h-3" aria-hidden="true" />
                          <span>Cancelar</span>
                        </button>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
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

interface IssueDraftRow {
  orderLineNum?: number;
  lineType: 'ITEM' | 'RESOURCE' | 'PARENT_ITEM';
  code: string;
  warehouseCode: string;
  quantity: string;
  batchNumber: string;
}

export function Mod11IssueForProductionView() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [items, setItems] = useState<Mod11OverviewData['items']>([]);
  const [resources, setResources] = useState<Mod11OverviewData['resources']>([]);
  const [warehouses, setWarehouses] = useState<NonNullable<Mod11OverviewData['warehouses']>>([]);
  const [docEntry, setDocEntry] = useState('');
  const [postingDate, setPostingDate] = useState(() => mod11TodayIso());
  const [mode, setMode] = useState<'ISSUE' | 'RETURN'>('ISSUE');
  const [draftLines, setDraftLines] = useState<IssueDraftRow[]>([
    { lineType: 'ITEM', code: '', warehouseCode: '', quantity: '1', batchNumber: '' },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    void mod11FetchJson<Mod11OverviewData>('/api/v1/production/overview')
      .then((ov) => {
        const rel = ov.orders.filter((o) => String(o.status) === 'RELEASED');
        setOrders(rel);
        setItems(ov.items);
        setResources(ov.resources);
        setWarehouses(ov.warehouses ?? []);
        if (rel.length > 0) setDocEntry(String(rel[0].doc_entry));
        if (ov.warehouses?.length) {
          setDraftLines((prev) =>
            prev.map((p) => (p.warehouseCode ? p : { ...p, warehouseCode: ov.warehouses![0].warehouseCode }))
          );
        }
      })
      .catch(() => undefined);
  }, []);

  const loadOrderLines = async (targetEntry: string) => {
    if (!targetEntry) return;
    try {
      const detail = await mod11FetchJson<{ order: Record<string, unknown> }>(
        `/api/v1/production/orders/${targetEntry}`
      );
      const ordLines = (detail.order?.lines as Array<Record<string, unknown>> | undefined) ?? [];
      const orderWh = String(detail.order?.warehouse_code || warehouses[0]?.warehouseCode || '');
      const candidates = ordLines.filter(
        (ln) => (ln.line_type === 'ITEM' || ln.line_type === 'RESOURCE') && Number(ln.planned_qty ?? 0) > 0
      );
      if (candidates.length > 0) {
        setDraftLines(
          candidates.map((ln) => {
            const openQ = Math.max(0, Number(ln.planned_qty ?? 0) - Number(ln.issued_qty ?? 0));
            return {
              orderLineNum: Number(ln.line_num),
              lineType: ln.line_type === 'RESOURCE' ? 'RESOURCE' : 'ITEM',
              code: String(ln.line_type === 'RESOURCE' ? ln.resource_code ?? '' : ln.item_code ?? ''),
              warehouseCode: String(ln.warehouse_code || orderWh),
              quantity: String(openQ > 0 ? openQ : Number(ln.planned_qty ?? 1)),
              batchNumber: '',
            };
          })
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando líneas de la orden.');
    }
  };

  const onSubmit = async () => {
    const validLines = draftLines.filter((l) => l.code.trim() && Number(l.quantity) > 0);
    if (!docEntry || validLines.length === 0) return;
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
              postingDate,
              lines: validLines.map((l) => ({
                orderLineNum: l.orderLineNum,
                lineType: l.lineType,
                itemCode: l.lineType !== 'RESOURCE' ? l.code.trim() : undefined,
                resourceCode: l.lineType === 'RESOURCE' ? l.code.trim() : undefined,
                warehouseCode: l.warehouseCode || undefined,
                quantity: l.quantity,
                batchNumber: l.batchNumber.trim() || undefined,
              })),
            }),
          }
        );
        setOk(`Consumo de ${validLines.length} línea(s) contabilizado. Delta WIP: ${fmtMod11Pyg(res.wipDeltaLc)} PYG.`);
      } else {
        const res = await mod11FetchJson<{ returnedValueLc: string }>(
          `/api/v1/production/orders/${docEntry}/return-components`,
          {
            method: 'POST',
            body: JSON.stringify({
              postingDate,
              lines: validLines
                .filter((l) => l.lineType !== 'RESOURCE')
                .map((l) => ({
                  orderLineNum: l.orderLineNum,
                  itemCode: l.code.trim(),
                  warehouseCode: l.warehouseCode || undefined,
                  quantity: l.quantity,
                })),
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

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            {mode === 'ISSUE' ? 'Consumo Multilínea de Insumos y Recursos' : 'Devolución Multilínea de Insumos a Almacén'}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setMode('ISSUE')} className={mode === 'ISSUE' ? MOD11_BTN_PRIMARY : MOD11_BTN_SECONDARY}>
              <ArrowUpFromLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Emisión</span>
            </button>
            <button type="button" onClick={() => setMode('RETURN')} className={mode === 'RETURN' ? MOD11_BTN_PRIMARY : MOD11_BTN_SECONDARY}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Devolución</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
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
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Fecha Contable</label>
            <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={MOD11_INPUT} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!docEntry}
              onClick={() => void loadOrderLines(docEntry)}
              className={MOD11_BTN_SECONDARY}
            >
              <span>Cargar líneas de orden</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setDraftLines((prev) => [
                  ...prev,
                  { lineType: 'ITEM', code: '', warehouseCode: warehouses[0]?.warehouseCode ?? '', quantity: '1', batchNumber: '' },
                ])
              }
              className={MOD11_BTN_SECONDARY}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Agregar línea</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {draftLines.map((ln, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-[10px] border border-[var(--studio-border)] p-2.5">
              {mode === 'ISSUE' && (
                <select
                  aria-label={`Tipo de consumo línea ${idx + 1}`}
                  value={ln.lineType}
                  onChange={(e) =>
                    setDraftLines((prev) =>
                      prev.map((p, i) => (i === idx ? { ...p, lineType: e.target.value as IssueDraftRow['lineType'] } : p))
                    )
                  }
                  className={`${MOD11_INPUT} sm:col-span-2`}
                >
                  <option value="ITEM">Componente</option>
                  <option value="RESOURCE">Recurso</option>
                  <option value="PARENT_ITEM">Padre (Desm.)</option>
                </select>
              )}
              <input
                aria-label={`Código de artículo o recurso línea ${idx + 1}`}
                value={ln.code}
                onChange={(e) =>
                  setDraftLines((prev) => prev.map((p, i) => (i === idx ? { ...p, code: e.target.value } : p)))
                }
                list={ln.lineType === 'RESOURCE' ? 'mod11-issue-rsc' : 'mod11-issue-items'}
                placeholder="Artículo / Recurso"
                className={`${MOD11_INPUT} ${mode === 'ISSUE' ? 'sm:col-span-3' : 'sm:col-span-4'}`}
              />
              <select
                aria-label={`Almacén línea ${idx + 1}`}
                value={ln.warehouseCode}
                onChange={(e) =>
                  setDraftLines((prev) => prev.map((p, i) => (i === idx ? { ...p, warehouseCode: e.target.value } : p)))
                }
                className={`${MOD11_INPUT} sm:col-span-3`}
              >
                {warehouses.map((w) => (
                  <option key={w.warehouseCode} value={w.warehouseCode}>
                    {w.warehouseCode}
                  </option>
                ))}
                {warehouses.length === 0 && <option value="">Almacén orden</option>}
              </select>
              <input
                aria-label={`Cantidad línea ${idx + 1}`}
                value={ln.quantity}
                onChange={(e) =>
                  setDraftLines((prev) => prev.map((p, i) => (i === idx ? { ...p, quantity: e.target.value } : p)))
                }
                placeholder="Cant."
                className={`${MOD11_INPUT} sm:col-span-2`}
              />
              {mode === 'ISSUE' && (
                <input
                  aria-label={`Lote línea ${idx + 1}`}
                  value={ln.batchNumber}
                  onChange={(e) =>
                    setDraftLines((prev) => prev.map((p, i) => (i === idx ? { ...p, batchNumber: e.target.value } : p)))
                  }
                  placeholder="Lote (opcional)"
                  className={`${MOD11_INPUT} sm:col-span-1`}
                />
              )}
              <button
                type="button"
                onClick={() => setDraftLines((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                className={`${MOD11_BTN_SECONDARY} sm:col-span-1 justify-center`}
                aria-label={`Quitar línea ${idx + 1}`}
              >
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>

        <datalist id="mod11-issue-items">
          {items.map((it) => (
            <option key={it.item_id} value={it.item_code}>
              {it.name}
            </option>
          ))}
        </datalist>
        <datalist id="mod11-issue-rsc">
          {resources.map((r) => (
            <option key={r.resource_id} value={r.resource_code}>
              {r.resource_name}
            </option>
          ))}
        </datalist>

        <button
          type="button"
          disabled={busy || !docEntry || draftLines.every((l) => !l.code.trim())}
          onClick={onSubmit}
          className={MOD11_BTN_PRIMARY}
        >
          <span>{mode === 'ISSUE' ? 'Registrar Emisión WIP' : 'Registrar Devolución a Almacén'}</span>
        </button>
      </section>
    </div>
  );
}

interface ReceiptLotDraft {
  batchNumber: string;
  quantity: string;
  expirationDate: string;
}

export function Mod11ReceiptFromProductionView() {
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [warehouses, setWarehouses] = useState<NonNullable<Mod11OverviewData['warehouses']>>([]);
  const [docEntry, setDocEntry] = useState('');
  const [warehouseCode, setWarehouseCode] = useState('');
  const [postingDate, setPostingDate] = useState(() => mod11TodayIso());
  const [receiptType, setReceiptType] = useState<'COMPLETED' | 'REJECTED'>('COMPLETED');
  const [qtyReceived, setQtyReceived] = useState('1');
  const [allocations, setAllocations] = useState<ReceiptLotDraft[]>([
    { batchNumber: '', quantity: '1', expirationDate: '' },
  ]);
  const [autoClose, setAutoClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    void mod11FetchJson<Mod11OverviewData>('/api/v1/production/overview')
      .then((ov) => {
        const rel = ov.orders.filter((o) => String(o.status) === 'RELEASED');
        setOrders(rel);
        setWarehouses(ov.warehouses ?? []);
        if (rel.length > 0) setDocEntry(String(rel[0].doc_entry));
        if (ov.warehouses?.length) setWarehouseCode(ov.warehouses[0].warehouseCode);
      })
      .catch(() => undefined);
  }, []);

  const onReceive = async () => {
    if (!docEntry) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const validAllocs = allocations
        .filter((a) => a.batchNumber.trim() && Number(a.quantity) > 0)
        .map((a) => ({
          batchNumber: a.batchNumber.trim(),
          quantity: a.quantity,
          expirationDate: a.expirationDate.trim() || null,
        }));
      const res = await mod11FetchJson<{
        receivedTotalValueLc: string;
        backflushItemCostLc: string;
        backflushResourceCostLc: string;
      }>(`/api/v1/production/orders/${docEntry}/receipt`, {
        method: 'POST',
        body: JSON.stringify({
          postingDate,
          warehouseCode: warehouseCode || undefined,
          receiptType,
          qtyReceived,
          allocations: validAllocs,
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
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Almacén Destino</label>
            <select aria-label="Almacén de ingreso" value={warehouseCode} onChange={(e) => setWarehouseCode(e.target.value)} className={MOD11_INPUT}>
              {warehouses.map((w) => (
                <option key={w.warehouseCode} value={w.warehouseCode}>
                  {w.warehouseCode} — {w.name}
                </option>
              ))}
              {warehouses.length === 0 && <option value="">Almacén de orden</option>}
            </select>
          </div>
          <div>
            <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Fecha Contable</label>
            <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={MOD11_INPUT} />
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
        </div>

        <div className="space-y-2 border-t border-[var(--studio-border)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[var(--studio-ink)]">Desglose de Lotes (opcional / multi-lote)</span>
            <button
              type="button"
              onClick={() => setAllocations((prev) => [...prev, { batchNumber: '', quantity: '1', expirationDate: '' }])}
              className={MOD11_BTN_SECONDARY}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lote</span>
            </button>
          </div>
          {allocations.map((al, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-10 gap-2 items-center">
              <input
                aria-label={`Número de lote ${idx + 1}`}
                value={al.batchNumber}
                onChange={(e) =>
                  setAllocations((prev) => prev.map((p, i) => (i === idx ? { ...p, batchNumber: e.target.value } : p)))
                }
                placeholder="Lote PT (opcional)"
                className={`${MOD11_INPUT} sm:col-span-4`}
              />
              <input
                aria-label={`Cantidad lote ${idx + 1}`}
                value={al.quantity}
                onChange={(e) =>
                  setAllocations((prev) => prev.map((p, i) => (i === idx ? { ...p, quantity: e.target.value } : p)))
                }
                placeholder="Cant."
                className={`${MOD11_INPUT} sm:col-span-2`}
              />
              <input
                type="date"
                aria-label={`Vencimiento lote ${idx + 1}`}
                value={al.expirationDate}
                onChange={(e) =>
                  setAllocations((prev) => prev.map((p, i) => (i === idx ? { ...p, expirationDate: e.target.value } : p)))
                }
                className={`${MOD11_INPUT} sm:col-span-3`}
              />
              <button
                type="button"
                onClick={() => setAllocations((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                className={`${MOD11_BTN_SECONDARY} sm:col-span-1 justify-center`}
                aria-label={`Quitar lote ${idx + 1}`}
              >
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-ink)] cursor-pointer">
          <input type="checkbox" checked={autoClose} onChange={(e) => setAutoClose(e.target.checked)} />
          <span>Cerrar orden y liquidar varianza WIP al completar cantidad planificada</span>
        </label>
        <div>
          <button type="button" disabled={busy || !docEntry} onClick={onReceive} className={MOD11_BTN_PRIMARY}>
            <ArrowDownToLine className="w-4 h-4" aria-hidden="true" />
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
  const [items, setItems] = useState<Mod11OverviewData['items']>([]);
  const [batchNumber, setBatchNumber] = useState('');
  const [parentItemCode, setParentItemCode] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [genealogy, setGenealogy] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void mod11FetchJson<Mod11OverviewData>('/api/v1/production/overview')
      .then((ov) => {
        setItems(ov.items);
        if (ov.items.length > 0) setParentItemCode((prev) => prev || ov.items[0].item_code);
      })
      .catch(() => undefined);
  }, []);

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
              <input
                value={parentItemCode}
                onChange={(e) => setParentItemCode(e.target.value)}
                list="mod11-rpt-items"
                placeholder="Seleccionar artículo"
                className={MOD11_INPUT}
              />
              <datalist id="mod11-rpt-items">
                {items.map((it) => (
                  <option key={it.item_id} value={it.item_code}>
                    {it.name}
                  </option>
                ))}
              </datalist>
            </div>
          )}
          {reportType === 'batch-genealogy' && (
            <div>
              <label className="text-[11.5px] font-semibold text-[var(--studio-muted)] block mb-1">Número de Lote</label>
              <input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="Ingresar número de lote" className={MOD11_INPUT} />
            </div>
          )}
          <div>
            <button type="button" onClick={runReport} className={MOD11_BTN_PRIMARY}>
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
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

        <ErpResponsiveTable
          rows={rows}
          rowKey={(_r, idx) => idx}
          emptyText="Sin resultados para el filtro seleccionado."
          mobileTitle={(r) => (cols[0] && r[cols[0]] !== undefined ? String(r[cols[0]]) : 'Registro')}
          mobileSubtitle={(r) =>
            cols
              .slice(1, 3)
              .map((c) => `${c}: ${r[c] === null || r[c] === undefined ? '—' : String(r[c])}`)
              .join(' · ')
          }
          columns={cols.map((c) => ({
            key: c,
            header: c,
            cellClassName: 'tabular-nums text-[var(--studio-ink)]',
            render: (r: Record<string, unknown>) => (r[c] === null || r[c] === undefined ? '—' : String(r[c])),
          }))}
        />
      </section>
    </div>
  );
}
