'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  CheckCircle2,
  PackageMinus,
  PackagePlus,
  Repeat,
  X,
} from 'lucide-react';
import type {
  InvAllocationInput,
  InvItemDto,
  InvWarehouseDto,
} from '@/modules/inventory/mod09-shared';
import {
  fmtMod09Num,
  MOD09_BTN_PRIMARY,
  MOD09_BTN_SECONDARY,
  MOD09_INPUT,
  mod09FetchJson,
  Mod09Notice,
} from './mod09-client';

export type Mod09GuidedActionType = 'RECEIPT' | 'TRANSFER' | 'ADJUSTMENT';

export interface Mod09GuidedMovementModalProps {
  open: boolean;
  action: Mod09GuidedActionType;
  items: InvItemDto[];
  warehouses: InvWarehouseDto[];
  warehouseStock: Array<{
    itemId: number;
    warehouseId: number;
    inStockQty: string;
  }>;
  initialItemId?: number | null;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}

const ADJUSTMENT_REASONS = [
  { code: 'MERMA_ROTURA', label: 'Merma o rotura' },
  { code: 'VENCIMIENTO', label: 'Producto vencido o dañado' },
  { code: 'AJUSTE_INVENTARIO', label: 'Diferencia encontrada en depósito' },
  { code: 'CONSUMO_INTERNO', label: 'Uso interno del negocio' },
] as const;

export function Mod09GuidedMovementModal({
  open,
  action,
  items,
  warehouses,
  warehouseStock,
  initialItemId,
  onClose,
  onCompleted,
}: Mod09GuidedMovementModalProps) {
  const [itemId, setItemId] = useState<number>(initialItemId || items[0]?.itemId || 0);
  const [whId, setWhId] = useState<number>(warehouses[0]?.warehouseId || 0);
  const [toWhId, setToWhId] = useState<number>(
    warehouses[1]?.warehouseId || warehouses[0]?.warehouseId || 0
  );
  const [quantity, setQuantity] = useState<string>('1');
  const [unitCostLc, setUnitCostLc] = useState<string>('0');
  const [reasonCode, setReasonCode] = useState<string>('MERMA_ROTURA');
  const [remarks, setRemarks] = useState<string>('');
  const [batchNumber, setBatchNumber] = useState<string>('');
  const [expirationDate, setExpirationDate] = useState<string>('');
  const [serialListText, setSerialListText] = useState<string>('');
  const [scanInput, setScanInput] = useState<string>('');
  const [scanFeedback, setScanFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [step, setStep] = useState<'FORM' | 'CONFIRM'>('FORM');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultItem =
      items.find((i) => i.itemId === initialItemId) ?? items[0] ?? null;
    setItemId(defaultItem?.itemId ?? 0);
    setWhId(warehouses[0]?.warehouseId ?? 0);
    setToWhId(warehouses[1]?.warehouseId ?? warehouses[0]?.warehouseId ?? 0);
    setQuantity('1');
    setUnitCostLc(
      defaultItem && Number(defaultItem.effectiveCostLc) > 0
        ? String(Math.round(Number(defaultItem.effectiveCostLc)))
        : '0'
    );
    setReasonCode('MERMA_ROTURA');
    setRemarks('');
    setBatchNumber('');
    setExpirationDate('');
    setSerialListText('');
    setScanInput('');
    setScanFeedback(null);
    setStep('FORM');
    setErr(null);
  }, [open, action, initialItemId, items, warehouses]);

  const selectedItem = useMemo(
    () => items.find((i) => i.itemId === itemId) ?? null,
    [items, itemId]
  );

  useEffect(() => {
    if (!selectedItem || action !== 'RECEIPT') return;
    const eff = Number(selectedItem.effectiveCostLc || 0);
    if (eff > 0) {
      setUnitCostLc(String(Math.round(eff)));
    }
  }, [selectedItem, action]);

  const sourceWarehouse = useMemo(
    () => warehouses.find((w) => w.warehouseId === whId) ?? null,
    [warehouses, whId]
  );

  const destWarehouse = useMemo(
    () => warehouses.find((w) => w.warehouseId === toWhId) ?? null,
    [warehouses, toWhId]
  );

  const currentWhStock = useMemo(() => {
    if (!selectedItem || !whId) return 0;
    const row = warehouseStock.find(
      (s) => s.itemId === selectedItem.itemId && s.warehouseId === whId
    );
    return Number(row?.inStockQty ?? 0);
  }, [selectedItem, whId, warehouseStock]);

  if (!open) return null;

  const qtyNum = Number(quantity);
  const validQty = Number.isFinite(qtyNum) && qtyNum > 0;
  const costNum = Number(unitCostLc || 0);
  const unitCostEstimate =
    action === 'RECEIPT'
      ? Math.max(0, costNum)
      : Number(selectedItem?.effectiveCostLc ?? 0);
  const estimatedValue = validQty ? Math.round(qtyNum * unitCostEstimate) : 0;

  const title =
    action === 'RECEIPT'
      ? 'Recibir Mercancía'
      : action === 'TRANSFER'
        ? 'Transferir entre Depósitos'
        : 'Registrar Ajuste o Pérdida';

  const sourceLabel =
    action === 'RECEIPT'
      ? 'Proveedores / Compra'
      : `${sourceWarehouse?.warehouseCode ?? 'Depósito'} (${sourceWarehouse?.name ?? 'Origen'})`;

  const destLabel =
    action === 'RECEIPT'
      ? `${sourceWarehouse?.warehouseCode ?? 'Depósito'} (${sourceWarehouse?.name ?? 'Destino'})`
      : action === 'TRANSFER'
        ? `${destWarehouse?.warehouseCode ?? 'Depósito'} (${destWarehouse?.name ?? 'Destino'})`
        : 'Registro de Mermas y Ajustes';

  const resultingSourceQty =
    action === 'RECEIPT'
      ? currentWhStock + (validQty ? qtyNum : 0)
      : Math.max(0, currentWhStock - (validQty ? qtyNum : 0));

  const handleScanCheck = () => {
    const clean = scanInput.trim().toLowerCase();
    if (!clean) return;
    const found = items.find(
      (i) =>
        i.itemCode.toLowerCase() === clean ||
        (i.defaultBarcode && i.defaultBarcode.toLowerCase() === clean)
    );
    if (!found) {
      setScanFeedback({
        ok: false,
        text: `No encontramos ningún producto con código "${scanInput.trim()}".`,
      });
      return;
    }
    setItemId(found.itemId);
    setScanFeedback({
      ok: true,
      text: `Producto verificado: ${found.itemName} (${found.itemCode}).`,
    });
    setErr(null);
  };

  const validateBeforeConfirm = (): string | null => {
    if (!selectedItem) return 'Seleccioná un producto antes de continuar.';
    if (!whId) return 'Seleccioná un depósito.';
    if (!validQty) return 'La cantidad debe ser mayor a cero.';
    if (action === 'RECEIPT' && (!Number.isFinite(costNum) || costNum < 0)) {
      return 'Ingresá un costo unitario válido (0 o superior).';
    }
    if (action === 'TRANSFER') {
      if (!toWhId) return 'Seleccioná el depósito de destino.';
      if (whId === toWhId) {
        return 'El depósito de origen y el de destino deben ser diferentes.';
      }
    }
    if ((action === 'TRANSFER' || action === 'ADJUSTMENT') && qtyNum > currentWhStock) {
      return `Stock insuficiente en ${sourceWarehouse?.warehouseCode ?? 'depósito origen'} (disponible: ${fmtMod09Num(currentWhStock, 2)}).`;
    }
    if (selectedItem.trackingMethod === 'BATCH' && !batchNumber.trim()) {
      return 'Este producto lleva control por lotes: indicá el número de lote.';
    }
    if (selectedItem.trackingMethod === 'SERIAL') {
      if (!Number.isInteger(qtyNum)) {
        return 'Los productos con control por serie requieren una cantidad entera.';
      }
      const serials = serialListText
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (serials.length !== Math.round(qtyNum)) {
        return `Este producto requiere números de serie: ingresá ${Math.round(qtyNum)} serie(s) separadas por coma o salto de línea.`;
      }
      if (new Set(serials).size !== serials.length) {
        return 'Hay números de serie duplicados; cada serie debe ser única.';
      }
    }
    return null;
  };

  const handleGoConfirm = (ev: React.FormEvent) => {
    ev.preventDefault();
    const issue = validateBeforeConfirm();
    if (issue) {
      setErr(issue);
      return;
    }
    setErr(null);
    setStep('CONFIRM');
  };

  const handleSubmitConfirmed = async () => {
    if (!selectedItem) return;
    setBusy(true);
    setErr(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const allocations: InvAllocationInput[] = [];
      if (selectedItem.trackingMethod === 'BATCH' && batchNumber.trim()) {
        allocations.push({
          batchNumber: batchNumber.trim(),
          expirationDate: expirationDate || null,
          quantity: quantity.trim(),
        });
      } else if (selectedItem.trackingMethod === 'SERIAL') {
        allocations.push({
          serialNumbers: serialListText
            .split(/[,\n]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          quantity: quantity.trim(),
        });
      }

      if (action === 'RECEIPT') {
        const res = await mod09FetchJson<{ docNumFormatted: string }>(
          '/api/v1/inventory/goods-receipts',
          {
            method: 'POST',
            body: JSON.stringify({
              postingDate: today,
              reasonCode: 'RECEPCION_MERCADERIA',
              remarks: remarks.trim() || undefined,
              lines: [
                {
                  itemId: selectedItem.itemId,
                  warehouseId: whId,
                  quantity: quantity.trim(),
                  unitCostLc: unitCostLc.trim() || '0',
                  ...(allocations.length ? { allocations } : {}),
                },
              ],
            }),
          }
        );
        await onCompleted(
          `Mercancía recibida (${res.docNumFormatted}): +${fmtMod09Num(qtyNum, 2)} u. en ${sourceWarehouse?.warehouseCode ?? 'depósito'}.`
        );
      } else if (action === 'TRANSFER') {
        const res = await mod09FetchJson<{ docNumFormatted: string }>(
          '/api/v1/inventory/stock-transfers',
          {
            method: 'POST',
            body: JSON.stringify({
              postingDate: today,
              fromWarehouseId: whId,
              toWarehouseId: toWhId,
              remarks: remarks.trim() || undefined,
              lines: [
                {
                  itemId: selectedItem.itemId,
                  quantity: quantity.trim(),
                  ...(batchNumber.trim()
                    ? { batchNumber: batchNumber.trim(), expirationDate: expirationDate || null }
                    : {}),
                  ...(selectedItem.trackingMethod === 'SERIAL' && allocations[0]?.serialNumbers?.length
                    ? { serialNumbers: allocations[0].serialNumbers }
                    : {}),
                },
              ],
            }),
          }
        );
        await onCompleted(
          `Transferencia registrada (${res.docNumFormatted}): ${fmtMod09Num(qtyNum, 2)} u. de ${sourceWarehouse?.warehouseCode} a ${destWarehouse?.warehouseCode}.`
        );
      } else {
        const res = await mod09FetchJson<{ docNumFormatted: string }>(
          '/api/v1/inventory/goods-issues',
          {
            method: 'POST',
            body: JSON.stringify({
              postingDate: today,
              reasonCode,
              remarks: remarks.trim() || undefined,
              lines: [
                {
                  itemId: selectedItem.itemId,
                  warehouseId: whId,
                  quantity: quantity.trim(),
                  ...(allocations.length ? { allocations } : {}),
                },
              ],
            }),
          }
        );
        await onCompleted(
          `Ajuste/Pérdida registrado (${res.docNumFormatted}): -${fmtMod09Num(qtyNum, 2)} u. desde ${sourceWarehouse?.warehouseCode}.`
        );
      }
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo completar el movimiento.');
      setStep('FORM');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--studio-border)] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center text-[#6E8B14]">
              {action === 'RECEIPT' ? (
                <PackagePlus className="w-4 h-4" />
              ) : action === 'TRANSFER' ? (
                <Repeat className="w-4 h-4" />
              ) : (
                <PackageMinus className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2 className="text-[17px] font-bold text-[var(--studio-ink)]">{title}</h2>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Movimiento trazable con registro completo de origen y destino.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar asistente"
            className={MOD09_BTN_SECONDARY}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Ruta visual Origen -> Destino */}
        <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-[var(--studio-ink)]">{sourceLabel}</span>
          <ArrowRight className="w-4 h-4 text-[#6E8B14] shrink-0" aria-hidden="true" />
          <span className="font-semibold text-[#495F08] dark:text-[#B4D927]">{destLabel}</span>
        </div>

        <Mod09Notice error={err} ok={null} />

        {step === 'FORM' ? (
          <form onSubmit={handleGoConfirm} className="space-y-3.5">
            {/* Escáner guiado */}
            <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 space-y-2">
              <label
                htmlFor="mod09-guided-scan"
                className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--studio-ink)]"
              >
                <Barcode className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
                <span>Escanear o verificar código de barras / SKU (opcional)</span>
              </label>
              <div className="flex gap-2">
                <input
                  id="mod09-guided-scan"
                  className={`${MOD09_INPUT} font-mono`}
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleScanCheck();
                    }
                  }}
                  placeholder="Escaneá el código o escribí el SKU y presioná Enter..."
                />
                <button
                  type="button"
                  onClick={handleScanCheck}
                  className={MOD09_BTN_SECONDARY}
                >
                  Verificar
                </button>
              </div>
              {scanFeedback && (
                <p
                  className={`text-[11.5px] font-medium ${
                    scanFeedback.ok
                      ? 'text-[#495F08] dark:text-[#B4D927]'
                      : 'text-[#B42318] dark:text-rose-300'
                  }`}
                >
                  {scanFeedback.text}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                  Producto
                </label>
                <select
                  className={MOD09_INPUT}
                  value={itemId}
                  onChange={(e) => setItemId(Number(e.target.value))}
                  required
                >
                  {items.map((it) => (
                    <option key={it.itemId} value={it.itemId}>
                      {it.itemCode} — {it.itemName} (Stock total: {fmtMod09Num(it.totalInStockQty, 2)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                  {action === 'RECEIPT' ? 'Depósito de ingreso' : 'Depósito de origen'}
                </label>
                <select
                  className={MOD09_INPUT}
                  value={whId}
                  onChange={(e) => setWhId(Number(e.target.value))}
                  required
                >
                  {warehouses.map((w) => (
                    <option key={w.warehouseId} value={w.warehouseId}>
                      {w.warehouseCode} — {w.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-[var(--studio-muted)] tabular-nums">
                  Disponible en este depósito: <strong>{fmtMod09Num(currentWhStock, 2)}</strong> u.
                </p>
              </div>

              {action === 'TRANSFER' && (
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                    Depósito de destino
                  </label>
                  <select
                    className={MOD09_INPUT}
                    value={toWhId}
                    onChange={(e) => setToWhId(Number(e.target.value))}
                    required
                  >
                    {warehouses.map((w) => (
                      <option key={w.warehouseId} value={w.warehouseId}>
                        {w.warehouseCode} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                  Cantidad
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  className={`${MOD09_INPUT} tabular-nums`}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </div>

              {action === 'RECEIPT' && (
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                    Costo unitario (Gs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className={`${MOD09_INPUT} tabular-nums`}
                    value={unitCostLc}
                    onChange={(e) => setUnitCostLc(e.target.value)}
                    required
                  />
                </div>
              )}

              {action === 'ADJUSTMENT' && (
                <div>
                  <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                    Motivo del ajuste
                  </label>
                  <select
                    className={MOD09_INPUT}
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value)}
                  >
                    {ADJUSTMENT_REASONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedItem?.trackingMethod === 'BATCH' && (
                <>
                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                      Número de lote *
                    </label>
                    <input
                      className={`${MOD09_INPUT} font-mono`}
                      value={batchNumber}
                      onChange={(e) => setBatchNumber(e.target.value)}
                      placeholder="Ej. LOTE-2026-01"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                      Vencimiento (opcional)
                    </label>
                    <input
                      type="date"
                      className={`${MOD09_INPUT} tabular-nums`}
                      value={expirationDate}
                      onChange={(e) => setExpirationDate(e.target.value)}
                    />
                  </div>
                </>
              )}

              {selectedItem?.trackingMethod === 'SERIAL' && (
                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                    Números de serie (separados por coma) *
                  </label>
                  <input
                    className={`${MOD09_INPUT} font-mono`}
                    value={serialListText}
                    onChange={(e) => setSerialListText(e.target.value)}
                    placeholder="Ej. SN-001, SN-002"
                    required
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                  Nota o comprobante de respaldo (opcional)
                </label>
                <input
                  className={MOD09_INPUT}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Ej. Compra proveedor factura 001-002-000123 / reposición semanal"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--studio-border)]">
              <button type="button" onClick={onClose} className={MOD09_BTN_SECONDARY}>
                Cancelar
              </button>
              <button type="submit" className={MOD09_BTN_PRIMARY}>
                <span>Revisar y confirmar</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2.5 text-[13px]">
              <div className="font-bold text-[var(--studio-ink)]">
                Confirmá los datos antes de guardar
              </div>
              <div className="grid grid-cols-2 gap-y-2 text-[12.5px]">
                <span className="text-[var(--studio-muted)]">Producto:</span>
                <span className="font-semibold text-right text-[var(--studio-ink)]">
                  {selectedItem?.itemName} ({selectedItem?.itemCode})
                </span>
                <span className="text-[var(--studio-muted)]">Origen → Destino:</span>
                <span className="font-semibold text-right text-[var(--studio-ink)]">
                  {sourceLabel} → {destLabel}
                </span>
                <span className="text-[var(--studio-muted)]">Cantidad:</span>
                <span className="font-bold text-right tabular-nums text-[var(--studio-ink)]">
                  {fmtMod09Num(qtyNum, 2)} u.
                </span>
                <span className="text-[var(--studio-muted)]">Stock en depósito:</span>
                <span className="text-right tabular-nums text-[var(--studio-ink)]">
                  {fmtMod09Num(currentWhStock, 2)} →{' '}
                  <strong>{fmtMod09Num(resultingSourceQty, 2)}</strong> u.
                </span>
                <span className="text-[var(--studio-muted)]">Valor estimado:</span>
                <span className="font-bold text-right tabular-nums text-[#495F08] dark:text-[#B4D927]">
                  Gs. {fmtMod09Num(estimatedValue, 0)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStep('FORM')}
                className={MOD09_BTN_SECONDARY}
              >
                Volver a editar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSubmitConfirmed()}
                className={MOD09_BTN_PRIMARY}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{busy ? 'Guardando movimiento...' : 'Confirmar registro'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
