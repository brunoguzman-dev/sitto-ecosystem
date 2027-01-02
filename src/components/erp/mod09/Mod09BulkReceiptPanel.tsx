'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  InvAllocationInput,
  InvBatchDto,
  InvBinLocationDto,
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
import { downloadCsvTemplate, parseDelimitedRows } from './mod09-bulk-csv';

interface BulkReceiptDraftLine {
  rowKey: string;
  itemId: number;
  warehouseId: number;
  quantity: string;
  unitCostLc: string;
  batchNumber: string;
  expirationDate: string;
  serialNumbersText: string;
  binId: string;
}

function makeReceiptLine(
  items: InvItemDto[],
  warehouses: InvWarehouseDto[],
  defaultWhId: number,
  seedItem?: InvItemDto
): BulkReceiptDraftLine {
  const item = seedItem ?? items[0];
  return {
    rowKey: `rcp-line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    itemId: item?.itemId ?? 0,
    warehouseId: defaultWhId || warehouses[0]?.warehouseId || 1,
    quantity: '1',
    unitCostLc: item?.standardCostLc && Number(item.standardCostLc) > 0
      ? String(Math.round(Number(item.standardCostLc)))
      : '50000',
    batchNumber: '',
    expirationDate: '',
    serialNumbersText: '',
    binId: '',
  };
}

export function Mod09BulkReceiptPanel({
  items,
  warehouses,
  bins,
  batches,
  onCompleted,
}: {
  items: InvItemDto[];
  warehouses: InvWarehouseDto[];
  bins: InvBinLocationDto[];
  batches: InvBatchDto[];
  onCompleted: (message: string) => Promise<void>;
}) {
  const defaultWhId = warehouses[0]?.warehouseId ?? 1;
  const [postingDate, setPostingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<BulkReceiptDraftLine[]>(() => [
    makeReceiptLine(items, warehouses, defaultWhId),
    makeReceiptLine(items, warehouses, defaultWhId),
  ]);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [confirmReady, setConfirmReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const itemMap = useMemo(() => new Map(items.map((it) => [it.itemId, it])), [items]);
  const whMap = useMemo(() => new Map(warehouses.map((w) => [w.warehouseId, w])), [warehouses]);

  const totals = useMemo(() => {
    let totalUnits = 0;
    let totalAmountLc = 0;
    for (const l of lines) {
      const q = Number(l.quantity || 0);
      const c = Number(l.unitCostLc || 0);
      if (Number.isFinite(q) && q > 0) totalUnits += q;
      if (Number.isFinite(q) && Number.isFinite(c) && q > 0 && c >= 0) {
        totalAmountLc += q * c;
      }
    }
    return { totalUnits, totalAmountLc };
  }, [lines]);

  const updateLine = (rowKey: string, patch: Partial<BulkReceiptDraftLine>) => {
    setConfirmReady(false);
    setLines((prev) => prev.map((l) => (l.rowKey === rowKey ? { ...l, ...patch } : l)));
  };

  const addLine = () => {
    setConfirmReady(false);
    setLines((prev) => [...prev, makeReceiptLine(items, warehouses, defaultWhId)]);
  };

  const duplicateLine = (rowKey: string) => {
    setConfirmReady(false);
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.rowKey === rowKey);
      if (idx < 0) return prev;
      const src = prev[idx];
      const dup: BulkReceiptDraftLine = {
        ...src,
        rowKey: `rcp-dup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        batchNumber: '',
        serialNumbersText: '',
      };
      return [...prev.slice(0, idx + 1), dup, ...prev.slice(idx + 1)];
    });
  };

  const removeLine = (rowKey: string) => {
    setConfirmReady(false);
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.rowKey !== rowKey)));
  };

  const importDelimited = (raw: string) => {
    const parsed = parseDelimitedRows(raw);
    if (!parsed.length) {
      setError('No se detectaron líneas válidas para importar.');
      return;
    }

    const headerProbe = parsed[0].map((c) => c.toLowerCase());
    const hasHeader =
      headerProbe.some((c) => c.includes('sku') || c.includes('codigo') || c.includes('código')) &&
      headerProbe.some((c) => c.includes('cant') || c.includes('qty') || c.includes('lote'));
    const dataRows = hasHeader ? parsed.slice(1) : parsed;
    if (!dataRows.length) {
      setError('El archivo solo contiene encabezados.');
      return;
    }

    const itemByCode = new Map(items.map((it) => [it.itemCode.trim().toUpperCase(), it]));
    const whByCode = new Map(warehouses.map((w) => [w.warehouseCode.trim().toUpperCase(), w]));
    const unmatched: string[] = [];
    const imported: BulkReceiptDraftLine[] = [];

    for (let i = 0; i < dataRows.length; i += 1) {
      const cols = dataRows[i];
      const sku = (cols[0] ?? '').trim().toUpperCase();
      const whCode = (cols[1] ?? '').trim().toUpperCase();
      const matchedItem = itemByCode.get(sku);
      if (!matchedItem) {
        unmatched.push(`Fila ${i + 1}: SKU '${cols[0] ?? ''}' no existe`);
        continue;
      }
      const matchedWh = whCode ? whByCode.get(whCode) : warehouses[0];
      if (!matchedWh) {
        unmatched.push(`Fila ${i + 1}: depósito '${cols[1] ?? ''}' no existe`);
        continue;
      }
      const binCode = (cols[7] ?? '').trim().toUpperCase();
      const matchedBin = binCode
        ? bins.find(
            (b) =>
              b.warehouseId === matchedWh.warehouseId &&
              b.binCode.trim().toUpperCase() === binCode
          )
        : undefined;

      imported.push({
        rowKey: `rcp-imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        itemId: matchedItem.itemId,
        warehouseId: matchedWh.warehouseId,
        quantity: (cols[2] ?? '1').trim() || '1',
        unitCostLc:
          (cols[3] ?? '').trim() ||
          (Number(matchedItem.standardCostLc || 0) > 0
            ? String(Math.round(Number(matchedItem.standardCostLc)))
            : '0'),
        batchNumber: (cols[4] ?? '').trim(),
        expirationDate: (cols[5] ?? '').trim(),
        serialNumbersText: (cols[6] ?? '').trim(),
        binId: matchedBin ? String(matchedBin.binId) : '',
      });
    }

    if (!imported.length) {
      setError(unmatched[0] ?? 'Ninguna fila coincidió con los SKUs del catálogo.');
      return;
    }

    setLines(imported);
    setConfirmReady(false);
    setShowPasteBox(false);
    setPasteText('');
    setError(
      unmatched.length > 0
        ? `Se importaron ${imported.length} línea(s); omitidas (${unmatched.length}): ${unmatched.slice(0, 3).join(' · ')}`
        : null
    );
    setOk(`${imported.length} línea(s) listas en la recepción masiva.`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importDelimited(text);
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const sku1 = items[0]?.itemCode ?? 'PROD-001';
    const sku2 = items[1]?.itemCode ?? sku1;
    const wh1 = warehouses[0]?.warehouseCode ?? 'WH-01';
    const wh2 = warehouses[1]?.warehouseCode ?? wh1;
    downloadCsvTemplate(
      'plantilla-recepcion-masiva.csv',
      ['SKU', 'DEPOSITO', 'CANTIDAD', 'COSTO_UNITARIO', 'LOTE', 'VENCIMIENTO', 'SERIES', 'UBICACION'],
      [
        [sku1, wh1, '12', '25000', 'LOTE-2026-A', '2027-06-30', '', ''],
        [sku1, wh2, '8', '25500', 'LOTE-2026-B', '2027-09-15', '', ''],
        [sku2, wh1, '5', '40000', '', '', '', ''],
      ]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lines.length) {
      setError('Agregá al menos una línea de recepción.');
      return;
    }

    const payloadLines: Array<{
      itemId: number;
      warehouseId: number;
      quantity: string;
      unitCostLc: string;
      allocations?: InvAllocationInput[];
    }> = [];

    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      const item = itemMap.get(l.itemId);
      if (!item) {
        setError(`Línea ${i + 1}: seleccioná un producto válido.`);
        return;
      }
      const numQty = Number(l.quantity);
      if (!Number.isFinite(numQty) || numQty <= 0) {
        setError(`Línea ${i + 1} (${item.itemCode}): la cantidad debe ser mayor a cero.`);
        return;
      }
      const numCost = Number(l.unitCostLc || 0);
      if (!Number.isFinite(numCost) || numCost < 0) {
        setError(`Línea ${i + 1} (${item.itemCode}): el costo unitario no puede ser negativo.`);
        return;
      }

      if (item.trackingMethod === 'BATCH' && !l.batchNumber.trim()) {
        setError(`Línea ${i + 1} (${item.itemCode}): este producto requiere número de lote.`);
        return;
      }

      const serials = l.serialNumbersText
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (item.trackingMethod === 'SERIAL') {
        if (!Number.isInteger(numQty)) {
          setError(`Línea ${i + 1} (${item.itemCode}): los artículos con serie requieren cantidad entera.`);
          return;
        }
        if (serials.length !== Math.round(numQty)) {
          setError(
            `Línea ${i + 1} (${item.itemCode}): ingresá ${Math.round(numQty)} número(s) de serie separados por coma.`
          );
          return;
        }
      }

      const alloc: InvAllocationInput = {
        quantity: l.quantity.trim(),
        ...(l.binId ? { binId: Number(l.binId) } : {}),
        ...(l.batchNumber.trim()
          ? {
              batchNumber: l.batchNumber.trim(),
              expirationDate: l.expirationDate || null,
            }
          : {}),
        ...(item.trackingMethod === 'SERIAL' && serials.length ? { serialNumbers: serials } : {}),
      };
      const hasAlloc = Boolean(alloc.binId || alloc.batchNumber || alloc.serialNumbers?.length);

      payloadLines.push({
        itemId: l.itemId,
        warehouseId: l.warehouseId,
        quantity: l.quantity.trim(),
        unitCostLc: l.unitCostLc.trim() || '0',
        ...(hasAlloc ? { allocations: [alloc] } : {}),
      });
    }

    if (!confirmReady) {
      setError(null);
      setConfirmReady(true);
      return;
    }

    setSubmitting(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod09FetchJson<{
        docNumFormatted: string;
        lineCount?: number;
        totalValueLc: string;
      }>('/api/v1/inventory/goods-receipts', {
        method: 'POST',
        body: JSON.stringify({
          postingDate: postingDate || new Date().toISOString().slice(0, 10),
          reasonCode: 'RECEPCION_MERCADERIA',
          remarks: remarks.trim() || null,
          lines: payloadLines,
        }),
      });
      const msg = `Recepción masiva ${res.docNumFormatted} registrada (${payloadLines.length} líneas · Gs. ${fmtMod09Num(res.totalValueLc, 0)}).`;
      setOk(msg);
      setConfirmReady(false);
      setLines([makeReceiptLine(items, warehouses, defaultWhId)]);
      setRemarks('');
      await onCompleted(msg);
    } catch (err) {
      setConfirmReady(false);
      setError(err instanceof Error ? err.message : 'Error registrando recepción masiva');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={error} ok={ok} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleDownloadTemplate} className={MOD09_BTN_SECONDARY}>
            <Download className="w-3.5 h-3.5" />
            <span>Plantilla CSV</span>
          </button>
          <label className={MOD09_BTN_SECONDARY}>
            <Upload className="w-3.5 h-3.5" />
            <span>Subir CSV</span>
            <input
              type="file"
              accept=".csv,.txt"
              onChange={(e) => void handleFileUpload(e)}
              className="hidden"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className={MOD09_BTN_SECONDARY}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Pegar desde Excel / Sheets</span>
          </button>
        </div>

        <button type="button" onClick={addLine} className={MOD09_BTN_SECONDARY}>
          <Plus className="w-3.5 h-3.5" />
          <span>Agregar línea</span>
        </button>
      </div>

      {showPasteBox && (
        <div className="studio-elevated rounded-[12px] p-3.5 border border-[var(--studio-border)] space-y-2">
          <p className="text-[12px] text-[var(--studio-muted)]">
            Pegá líneas desde Excel o CSV en orden: <span className="font-mono">SKU | DEPOSITO | CANTIDAD | COSTO_UNITARIO | LOTE | VENCIMIENTO | SERIES | UBICACION</span>
          </p>
          <textarea
            aria-label="Pegar líneas de recepción desde Excel o CSV"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'PROD-001\tWH-01\t12\t25000\tLOTE-A\t2027-06-30\nPROD-001\tWH-02\t8\t25500\tLOTE-B\t2027-09-15'}
            className={`${MOD09_INPUT} font-mono sm:text-[12px]`}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className={MOD09_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => importDelimited(pasteText)}
              className={MOD09_BTN_PRIMARY}
            >
              Importar líneas
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Fecha contable</label>
            <input
              type="date"
              value={postingDate}
              onChange={(e) => {
                setPostingDate(e.target.value);
                setConfirmReady(false);
              }}
              className={`${MOD09_INPUT} tabular-nums`}
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
              Observaciones / Remisión de proveedor
            </label>
            <input
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                setConfirmReady(false);
              }}
              placeholder="Ej. Recepción consolidada sucursales · Remisión #4520"
              className={MOD09_INPUT}
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)]">
          <table className="w-full text-left text-[12px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                <th className="py-2 px-2.5 w-8">#</th>
                <th className="py-2 px-2 min-w-[200px]">Producto *</th>
                <th className="py-2 px-2 min-w-[160px]">Depósito / Sucursal *</th>
                <th className="py-2 px-2 min-w-[90px] text-right">Cantidad *</th>
                <th className="py-2 px-2 min-w-[110px] text-right">Costo Unit. Gs.</th>
                <th className="py-2 px-2 min-w-[155px]">Lote / Series</th>
                <th className="py-2 px-2 min-w-[130px]">Vencimiento</th>
                <th className="py-2 px-2 min-w-[130px]">Ubicación / Bin</th>
                <th className="py-2 px-2 min-w-[110px] text-right">Subtotal Gs.</th>
                <th className="py-2 px-2 text-right w-20">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => {
                const item = itemMap.get(l.itemId);
                const wh = whMap.get(l.warehouseId);
                const lineBins = bins.filter(
                  (b) => b.warehouseId === l.warehouseId && !b.isInactive
                );
                const itemBatches = batches.filter((b) => b.itemId === l.itemId);
                const sub =
                  (Number(l.quantity || 0) || 0) * (Number(l.unitCostLc || 0) || 0);

                return (
                  <tr key={l.rowKey} className="border-b border-[var(--studio-border)]/60 align-top">
                    <td className="py-2 px-2.5 font-mono tabular-nums text-[var(--studio-muted)]">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-1.5">
                      <select
                        aria-label={`Producto línea ${idx + 1}`}
                        value={l.itemId}
                        onChange={(e) => {
                          const nextItemId = Number(e.target.value);
                          const nextItem = itemMap.get(nextItemId);
                          updateLine(l.rowKey, {
                            itemId: nextItemId,
                            unitCostLc:
                              nextItem && Number(nextItem.standardCostLc || 0) > 0
                                ? String(Math.round(Number(nextItem.standardCostLc)))
                                : l.unitCostLc,
                            batchNumber: '',
                            expirationDate: '',
                            serialNumbersText: '',
                          });
                        }}
                        className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                      >
                        {items.map((it) => (
                          <option key={it.itemId} value={it.itemId}>
                            {it.itemCode} — {it.itemName}
                            {it.trackingMethod === 'BATCH'
                              ? ' [Lote]'
                              : it.trackingMethod === 'SERIAL'
                                ? ' [Serie]'
                                : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-1.5">
                      <select
                        aria-label={`Depósito línea ${idx + 1}`}
                        value={l.warehouseId}
                        onChange={(e) =>
                          updateLine(l.rowKey, {
                            warehouseId: Number(e.target.value),
                            binId: '',
                          })
                        }
                        className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                      >
                        {warehouses.map((w) => (
                          <option key={w.warehouseId} value={w.warehouseId}>
                            {w.warehouseCode} — {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-1.5">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        aria-label={`Cantidad línea ${idx + 1}`}
                        value={l.quantity}
                        onChange={(e) => updateLine(l.rowKey, { quantity: e.target.value })}
                        className={`${MOD09_INPUT} text-right tabular-nums sm:text-[12px] py-1.5`}
                      />
                    </td>
                    <td className="py-1.5 px-1.5">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        aria-label={`Costo línea ${idx + 1}`}
                        value={l.unitCostLc}
                        onChange={(e) => updateLine(l.rowKey, { unitCostLc: e.target.value })}
                        className={`${MOD09_INPUT} text-right tabular-nums sm:text-[12px] py-1.5`}
                      />
                    </td>
                    <td className="py-1.5 px-1.5">
                      {item?.trackingMethod === 'SERIAL' ? (
                        <input
                          aria-label={`Series línea ${idx + 1}`}
                          value={l.serialNumbersText}
                          onChange={(e) =>
                            updateLine(l.rowKey, { serialNumbersText: e.target.value })
                          }
                          placeholder="SN-01, SN-02"
                          className={`${MOD09_INPUT} font-mono sm:text-[12px] py-1.5`}
                        />
                      ) : item?.trackingMethod === 'BATCH' ? (
                        <>
                          <input
                            list={`bulk-rcp-batches-${l.rowKey}`}
                            aria-label={`Lote línea ${idx + 1}`}
                            value={l.batchNumber}
                            onChange={(e) =>
                              updateLine(l.rowKey, { batchNumber: e.target.value })
                            }
                            placeholder="LOTE-2026-001 *"
                            className={`${MOD09_INPUT} font-mono sm:text-[12px] py-1.5`}
                          />
                          {itemBatches.length > 0 && (
                            <datalist id={`bulk-rcp-batches-${l.rowKey}`}>
                              {itemBatches.map((b) => (
                                <option key={b.batchId} value={b.batchNumber}>
                                  {b.batchNumber} ({b.onHandQty})
                                </option>
                              ))}
                            </datalist>
                          )}
                        </>
                      ) : (
                        <span className="inline-block py-2 px-1 text-[11px] text-[var(--studio-muted)]">
                          Sin lote / serie
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      {item?.trackingMethod === 'BATCH' ? (
                        <input
                          type="date"
                          aria-label={`Vencimiento línea ${idx + 1}`}
                          value={l.expirationDate}
                          onChange={(e) =>
                            updateLine(l.rowKey, { expirationDate: e.target.value })
                          }
                          className={`${MOD09_INPUT} tabular-nums sm:text-[12px] py-1.5`}
                        />
                      ) : (
                        <span className="inline-block py-2 px-1 text-[11px] text-[var(--studio-muted)]">
                          —
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5">
                      {wh?.enableBinLocations || lineBins.length > 0 ? (
                        <select
                          aria-label={`Ubicación línea ${idx + 1}`}
                          value={l.binId}
                          onChange={(e) => updateLine(l.rowKey, { binId: e.target.value })}
                          className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                        >
                          <option value="">Predeterminada</option>
                          {lineBins.map((b) => (
                            <option key={b.binId} value={b.binId}>
                              {b.binCode}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="inline-block py-2 px-1 text-[11px] text-[var(--studio-muted)]">
                          General
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                      {fmtMod09Num(sub, 0)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => duplicateLine(l.rowKey)}
                          title="Duplicar línea (para otro lote o depósito)"
                          aria-label={`Duplicar línea ${idx + 1}`}
                          className="p-1.5 rounded-[7px] hover:bg-[var(--studio-elevated)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLine(l.rowKey)}
                          disabled={lines.length <= 1}
                          title="Quitar línea"
                          aria-label={`Quitar línea ${idx + 1}`}
                          className="p-1.5 rounded-[7px] hover:bg-rose-500/10 text-[var(--studio-muted)] hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[12.5px] font-mono tabular-nums text-[var(--studio-muted)]">
            {lines.length} línea(s) · {fmtMod09Num(totals.totalUnits, 2)} unidades · Total contable:{' '}
            <strong className="text-[var(--studio-ink)]">Gs. {fmtMod09Num(totals.totalAmountLc, 0)}</strong>
          </p>

          <div className="flex items-center gap-2">
            {confirmReady ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmReady(false)}
                  className={MOD09_BTN_SECONDARY}
                >
                  Seguir editando
                </button>
                <button type="submit" disabled={submitting} className={MOD09_BTN_PRIMARY}>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{submitting ? 'Registrando...' : 'Confirmar recepción masiva'}</span>
                </button>
              </>
            ) : (
              <button type="submit" disabled={submitting} className={MOD09_BTN_PRIMARY}>
                Validar y registrar recepción
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
