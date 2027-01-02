'use client';

import React, { useState } from 'react';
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
  InvItemDto,
  InvItemGroupDto,
  InvTrackingMethod,
  InvValuationMethod,
} from '@/modules/inventory/mod09-shared';
import {
  MOD09_BTN_PRIMARY,
  MOD09_BTN_SECONDARY,
  MOD09_INPUT,
  mod09FetchJson,
  Mod09Notice,
} from './mod09-client';
import { downloadCsvTemplate, parseDelimitedRows } from './mod09-bulk-csv';

interface BulkItemDraftRow {
  rowKey: string;
  itemCode: string;
  itemName: string;
  itemGroupId: string;
  trackingMethod: InvTrackingMethod;
  valuationMethod: InvValuationMethod;
  standardCostLc: string;
  salesPriceLc: string;
  minStockQty: string;
  defaultTaxCode: string;
  defaultBarcode: string;
}

function makeEmptyRow(idx: number, defaultGroupId: string): BulkItemDraftRow {
  return {
    rowKey: `bulk-item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    itemCode: '',
    itemName: '',
    itemGroupId: defaultGroupId,
    trackingMethod: 'NONE',
    valuationMethod: 'MOVING_AVERAGE',
    standardCostLc: '',
    salesPriceLc: '',
    minStockQty: '5',
    defaultTaxCode: 'IVA10',
    defaultBarcode: '',
  };
}

function normalizeTracking(raw: string): InvTrackingMethod {
  const up = raw.trim().toUpperCase();
  if (up === 'BATCH' || up === 'LOTE' || up === 'LOTES') return 'BATCH';
  if (up === 'SERIAL' || up === 'SERIE' || up === 'SERIES') return 'SERIAL';
  return 'NONE';
}

function normalizeValuation(raw: string): InvValuationMethod {
  const up = raw.trim().toUpperCase();
  if (up === 'FIFO' || up === 'PEPS') return 'FIFO';
  if (up === 'STANDARD' || up === 'ESTANDAR' || up === 'ESTÁNDAR') return 'STANDARD';
  return 'MOVING_AVERAGE';
}

export function Mod09BulkItemsPanel({
  itemGroups,
  onCompleted,
}: {
  itemGroups: InvItemGroupDto[];
  onCompleted: (message: string) => Promise<void>;
}) {
  const defaultGroupId = itemGroups[0] ? String(itemGroups[0].itemGroupId) : '';
  const [rows, setRows] = useState<BulkItemDraftRow[]>(() => [
    makeEmptyRow(1, defaultGroupId),
    makeEmptyRow(2, defaultGroupId),
    makeEmptyRow(3, defaultGroupId),
  ]);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const updateRow = (rowKey: string, patch: Partial<BulkItemDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    setRows((prev) => [...prev, makeEmptyRow(prev.length + 1, defaultGroupId)]);
  };

  const duplicateRow = (rowKey: string) => {
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.rowKey === rowKey);
      if (idx < 0) return prev;
      const src = prev[idx];
      const copy: BulkItemDraftRow = {
        ...src,
        rowKey: `bulk-item-${Date.now()}-dup-${Math.random().toString(36).slice(2, 6)}`,
        itemCode: src.itemCode ? `${src.itemCode}-COP` : '',
      };
      return [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)];
    });
  };

  const removeRow = (rowKey: string) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.rowKey !== rowKey)));
  };

  const importParsedText = (raw: string) => {
    const parsed = parseDelimitedRows(raw);
    if (!parsed.length) {
      setError('No se detectaron filas válidas en el texto o archivo.');
      return;
    }

    const headerProbe = parsed[0].map((c) => c.toLowerCase());
    const hasHeader =
      headerProbe.some((c) => c.includes('sku') || c.includes('codigo') || c.includes('código')) &&
      headerProbe.some((c) => c.includes('nombre') || c.includes('producto') || c.includes('name'));
    const dataRows = hasHeader ? parsed.slice(1) : parsed;
    if (!dataRows.length) {
      setError('El archivo solo contiene encabezados sin filas de productos.');
      return;
    }

    const groupLookup = new Map<string, string>();
    for (const g of itemGroups) {
      groupLookup.set(g.code.toLowerCase(), String(g.itemGroupId));
      groupLookup.set(g.name.toLowerCase(), String(g.itemGroupId));
    }

    const nextRows: BulkItemDraftRow[] = dataRows.map((cols, idx) => {
      const code = (cols[0] ?? '').trim();
      const name = (cols[1] ?? '').trim();
      const groupRaw = (cols[2] ?? '').trim().toLowerCase();
      const resolvedGroupId = groupLookup.get(groupRaw) ?? defaultGroupId;
      return {
        rowKey: `bulk-imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        itemCode: code,
        itemName: name,
        itemGroupId: resolvedGroupId,
        trackingMethod: normalizeTracking(cols[3] ?? 'NONE'),
        valuationMethod: normalizeValuation(cols[4] ?? 'MOVING_AVERAGE'),
        standardCostLc: (cols[5] ?? '').trim(),
        salesPriceLc: (cols[6] ?? '').trim(),
        minStockQty: (cols[7] ?? '5').trim() || '5',
        defaultTaxCode: ((cols[8] ?? 'IVA10').trim().toUpperCase() || 'IVA10'),
        defaultBarcode: (cols[9] ?? '').trim(),
      };
    });

    setRows(nextRows);
    setError(null);
    setOk(`${nextRows.length} fila(s) cargadas en la grilla. Revisalas y pulsá Guardar artículos.`);
    setShowPasteBox(false);
    setPasteText('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importParsedText(text);
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const defaultGrpCode = itemGroups[0]?.code ?? 'GENERAL';
    downloadCsvTemplate(
      'plantilla-carga-masiva-articulos.csv',
      [
        'SKU',
        'NOMBRE',
        'CATEGORIA',
        'CONTROL',
        'VALUACION',
        'COSTO_GS',
        'PRECIO_VENTA_GS',
        'STOCK_MIN',
        'IVA',
        'CODIGO_BARRAS',
      ],
      [
        ['MED-001', 'Amoxicilina 500mg Caja x 20', defaultGrpCode, 'BATCH', 'FIFO', '18000', '32000', '10', 'IVA5', '7840001000011'],
        ['CAF-500', 'Café Molido Premium 500g', defaultGrpCode, 'NONE', 'MOVING_AVERAGE', '24000', '45000', '5', 'IVA10', '7840001000028'],
        ['NB-I5', 'Notebook Corporativa 15.6"', defaultGrpCode, 'SERIAL', 'FIFO', '3800000', '5200000', '2', 'IVA10', ''],
      ]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nonEmpty = rows.filter((r) => r.itemCode.trim() || r.itemName.trim());
    if (!nonEmpty.length) {
      setError('Completá al menos una fila con SKU y Nombre antes de guardar.');
      return;
    }
    const invalidIdx = nonEmpty.findIndex((r) => !r.itemCode.trim() || !r.itemName.trim());
    if (invalidIdx >= 0) {
      setError(`Fila ${invalidIdx + 1}: tanto el SKU como el Nombre del producto son obligatorios.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod09FetchJson<{
        createdCount: number;
        skippedCount: number;
        created: InvItemDto[];
        skipped: Array<{ rowIndex: number; itemCode: string; reason: string }>;
      }>('/api/v1/inventory/items/bulk', {
        method: 'POST',
        body: JSON.stringify({
          skipDuplicates,
          items: nonEmpty.map((r) => ({
            itemCode: r.itemCode.trim(),
            itemName: r.itemName.trim(),
            ...(r.itemGroupId ? { itemGroupId: Number(r.itemGroupId) } : {}),
            trackingMethod: r.trackingMethod,
            valuationMethod: r.valuationMethod,
            standardCostLc: r.standardCostLc.trim() ? Number(r.standardCostLc) : 0,
            salesPriceLc: r.salesPriceLc.trim() ? Number(r.salesPriceLc) : null,
            minStockQty: r.minStockQty.trim() ? Number(r.minStockQty) : 0,
            defaultTaxCode: r.defaultTaxCode,
            defaultBarcode: r.defaultBarcode.trim() || null,
          })),
        }),
      });

      const summaryMsg =
        res.skippedCount > 0
          ? `${res.createdCount} artículo(s) creados y ${res.skippedCount} omitido(s) por SKU duplicado.`
          : `${res.createdCount} artículo(s) cargados masivamente al catálogo.`;
      setOk(summaryMsg);
      setRows([makeEmptyRow(1, defaultGroupId), makeEmptyRow(2, defaultGroupId)]);
      await onCompleted(summaryMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error en carga masiva de artículos');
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

        <button type="button" onClick={addRow} className={MOD09_BTN_SECONDARY}>
          <Plus className="w-3.5 h-3.5" />
          <span>Agregar fila</span>
        </button>
      </div>

      {showPasteBox && (
        <div className="studio-elevated rounded-[12px] p-3.5 border border-[var(--studio-border)] space-y-2">
          <p className="text-[12px] text-[var(--studio-muted)]">
            Pegá filas desde Excel o CSV en orden: <span className="font-mono">SKU | NOMBRE | CATEGORIA | CONTROL (NONE/BATCH/SERIAL) | VALUACION | COSTO_GS | PRECIO_GS | STOCK_MIN | IVA | BARCODE</span>
          </p>
          <textarea
            aria-label="Pegar filas desde Excel o CSV"
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'MED-001\tAmoxicilina 500mg\tGENERAL\tBATCH\tFIFO\t18000\t32000\t10\tIVA5'}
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
              onClick={() => importParsedText(pasteText)}
              className={MOD09_BTN_PRIMARY}
            >
              Importar a la grilla
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)]">
          <table className="w-full text-left text-[12px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                <th className="py-2 px-2.5 w-8">#</th>
                <th className="py-2 px-2.5 min-w-[120px]">SKU *</th>
                <th className="py-2 px-2.5 min-w-[200px]">Nombre *</th>
                <th className="py-2 px-2.5 min-w-[130px]">Categoría</th>
                <th className="py-2 px-2.5 min-w-[130px]">Control</th>
                <th className="py-2 px-2.5 min-w-[130px]">Valuación</th>
                <th className="py-2 px-2.5 min-w-[105px] text-right">Costo Gs.</th>
                <th className="py-2 px-2.5 min-w-[105px] text-right">Precio Gs.</th>
                <th className="py-2 px-2.5 min-w-[85px] text-right">Mín.</th>
                <th className="py-2 px-2.5 min-w-[90px]">IVA</th>
                <th className="py-2 px-2.5 min-w-[120px]">Cód. Barras</th>
                <th className="py-2 px-2.5 text-right w-20">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
                <tr key={r.rowKey} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-1.5 px-2.5 font-mono tabular-nums text-[var(--studio-muted)]">
                    {idx + 1}
                  </td>
                  <td className="py-1.5 px-1.5">
                    <input
                      aria-label={`SKU fila ${idx + 1}`}
                      value={r.itemCode}
                      onChange={(e) => updateRow(r.rowKey, { itemCode: e.target.value })}
                      placeholder="SKU-001"
                      className={`${MOD09_INPUT} font-mono sm:text-[12px] py-1.5`}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <input
                      aria-label={`Nombre fila ${idx + 1}`}
                      value={r.itemName}
                      onChange={(e) => updateRow(r.rowKey, { itemName: e.target.value })}
                      placeholder="Descripción del producto"
                      className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <select
                      aria-label={`Categoría fila ${idx + 1}`}
                      value={r.itemGroupId}
                      onChange={(e) => updateRow(r.rowKey, { itemGroupId: e.target.value })}
                      className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                    >
                      {itemGroups.map((g) => (
                        <option key={g.itemGroupId} value={String(g.itemGroupId)}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 px-1.5">
                    <select
                      aria-label={`Control fila ${idx + 1}`}
                      value={r.trackingMethod}
                      onChange={(e) =>
                        updateRow(r.rowKey, {
                          trackingMethod: e.target.value as InvTrackingMethod,
                        })
                      }
                      className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                    >
                      <option value="NONE">Estándar</option>
                      <option value="BATCH">Con Lote</option>
                      <option value="SERIAL">Con Serie</option>
                    </select>
                  </td>
                  <td className="py-1.5 px-1.5">
                    <select
                      aria-label={`Valuación fila ${idx + 1}`}
                      value={r.valuationMethod}
                      onChange={(e) =>
                        updateRow(r.rowKey, {
                          valuationMethod: e.target.value as InvValuationMethod,
                        })
                      }
                      className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                    >
                      <option value="MOVING_AVERAGE">Promedio</option>
                      <option value="FIFO">FIFO</option>
                      <option value="STANDARD">Estándar</option>
                    </select>
                  </td>
                  <td className="py-1.5 px-1.5">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label={`Costo fila ${idx + 1}`}
                      value={r.standardCostLc}
                      onChange={(e) => updateRow(r.rowKey, { standardCostLc: e.target.value })}
                      placeholder="0"
                      className={`${MOD09_INPUT} text-right tabular-nums sm:text-[12px] py-1.5`}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <input
                      type="number"
                      min="0"
                      step="100"
                      aria-label={`Precio venta fila ${idx + 1}`}
                      value={r.salesPriceLc}
                      onChange={(e) => updateRow(r.rowKey, { salesPriceLc: e.target.value })}
                      placeholder="0"
                      className={`${MOD09_INPUT} text-right tabular-nums sm:text-[12px] py-1.5`}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label={`Stock mínimo fila ${idx + 1}`}
                      value={r.minStockQty}
                      onChange={(e) => updateRow(r.rowKey, { minStockQty: e.target.value })}
                      className={`${MOD09_INPUT} text-right tabular-nums sm:text-[12px] py-1.5`}
                    />
                  </td>
                  <td className="py-1.5 px-1.5">
                    <select
                      aria-label={`IVA fila ${idx + 1}`}
                      value={r.defaultTaxCode}
                      onChange={(e) => updateRow(r.rowKey, { defaultTaxCode: e.target.value })}
                      className={`${MOD09_INPUT} sm:text-[12px] py-1.5`}
                    >
                      <option value="IVA10">10%</option>
                      <option value="IVA5">5%</option>
                      <option value="EXENTA">Exenta</option>
                    </select>
                  </td>
                  <td className="py-1.5 px-1.5">
                    <input
                      aria-label={`Código de barras fila ${idx + 1}`}
                      value={r.defaultBarcode}
                      onChange={(e) => updateRow(r.rowKey, { defaultBarcode: e.target.value })}
                      placeholder="Opcional"
                      className={`${MOD09_INPUT} font-mono sm:text-[12px] py-1.5`}
                    />
                  </td>
                  <td className="py-1.5 px-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => duplicateRow(r.rowKey)}
                        title="Duplicar fila"
                        aria-label={`Duplicar fila ${idx + 1}`}
                        className="p-1.5 rounded-[7px] hover:bg-[var(--studio-elevated)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRow(r.rowKey)}
                        disabled={rows.length <= 1}
                        title="Quitar fila"
                        aria-label={`Quitar fila ${idx + 1}`}
                        className="p-1.5 rounded-[7px] hover:bg-rose-500/10 text-[var(--studio-muted)] hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] cursor-pointer">
            <input
              type="checkbox"
              checked={skipDuplicates}
              onChange={(e) => setSkipDuplicates(e.target.checked)}
            />
            <span>Omitir SKUs que ya existan en el catálogo</span>
          </label>

          <button type="submit" disabled={submitting} className={MOD09_BTN_PRIMARY}>
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {submitting
                ? 'Guardando lote...'
                : `Guardar ${rows.filter((r) => r.itemCode.trim() || r.itemName.trim()).length} artículo(s)`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
