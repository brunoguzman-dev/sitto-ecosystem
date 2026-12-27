'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ImagePlus,
  Package,
  RefreshCw,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';
import {
  computeStockSemaphore,
  type InvItemDetailPayload,
  type InvItemGroupDto,
} from '@/modules/inventory/mod09-shared';
import {
  fmtMod09Num,
  MOD09_BTN_PRIMARY,
  MOD09_BTN_SECONDARY,
  MOD09_INPUT,
  mod09FetchJson,
  Mod09Notice,
} from './mod09-client';

interface Mod09ItemDetailDrawerProps {
  itemId: number | null;
  itemGroups?: InvItemGroupDto[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

export function Mod09ItemDetailDrawer({
  itemId,
  itemGroups = [],
  onClose,
  onUpdated,
}: Mod09ItemDetailDrawerProps) {
  const [detail, setDetail] = useState<InvItemDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyMedia, setBusyMedia] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [description, setDescription] = useState('');
  const [salesPriceLc, setSalesPriceLc] = useState('');
  const [standardCostLc, setStandardCostLc] = useState('');
  const [minStockQty, setMinStockQty] = useState('');
  const [reorderPointQty, setReorderPointQty] = useState('');
  const [itemGroupId, setItemGroupId] = useState<string>('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadDetail = useCallback(async (id: number) => {
    try {
      setLoading(true);
      setErr(null);
      const res = await mod09FetchJson<InvItemDetailPayload>(`/api/v1/inventory/items/${id}`);
      setDetail(res);
      setSelectedUrl(res.item.imageUrl ?? res.item.mediaGallery[0]?.url ?? null);
      setBrand(res.item.brand ?? '');
      setModel(res.item.model ?? '');
      setDescription(res.item.description ?? '');
      setSalesPriceLc(res.item.salesPriceLc ?? res.prices[0]?.price ?? '');
      setStandardCostLc(res.item.standardCostLc ?? '0');
      setMinStockQty(res.item.minStockQty ?? '0');
      setReorderPointQty(res.item.reorderPointQty ?? '0');
      setItemGroupId(String(res.item.itemGroupId));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo cargar la ficha técnica.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (itemId) {
      setMsg(null);
      setErr(null);
      void loadDetail(itemId);
    } else {
      setDetail(null);
    }
  }, [itemId, loadDetail]);

  if (!itemId) return null;

  const handleUploadImage = async (file: File | null) => {
    if (!file || !itemId) return;
    setBusyMedia(true);
    setErr(null);
    setMsg(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('setAsPrimary', 'true');
      await mod09FetchJson(`/api/v1/inventory/items/${itemId}/media`, {
        method: 'POST',
        body: form,
      });
      await loadDetail(itemId);
      await onUpdated();
      setMsg('Imagen optimizada y agregada a la galería del producto.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo subir la imagen.');
    } finally {
      setBusyMedia(false);
    }
  };

  const handleDeleteMedia = async (mediaId: string) => {
    if (!itemId) return;
    setBusyMedia(true);
    setErr(null);
    setMsg(null);
    try {
      await mod09FetchJson(
        `/api/v1/inventory/items/${itemId}/media?mediaId=${encodeURIComponent(mediaId)}`,
        { method: 'DELETE' }
      );
      await loadDetail(itemId);
      await onUpdated();
      setMsg('Imagen eliminada de la ficha.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo eliminar la imagen.');
    } finally {
      setBusyMedia(false);
    }
  };

  const handleSaveSpecs = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!itemId) return;
    setSavingMeta(true);
    setErr(null);
    setMsg(null);
    try {
      await mod09FetchJson(`/api/v1/inventory/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          brand: brand.trim() || null,
          model: model.trim() || null,
          description: description.trim() || null,
          ...(itemGroupId ? { itemGroupId: Number(itemGroupId) } : {}),
          ...(standardCostLc.trim() !== '' ? { standardCostLc: standardCostLc.trim() } : {}),
          ...(minStockQty.trim() !== '' ? { minStockQty: minStockQty.trim() } : {}),
          ...(reorderPointQty.trim() !== '' ? { reorderPointQty: reorderPointQty.trim() } : {}),
          ...(salesPriceLc.trim() !== '' ? { salesPriceLc: salesPriceLc.trim() } : {}),
        }),
      });
      await loadDetail(itemId);
      await onUpdated();
      setMsg('Ficha técnica y precio base actualizados.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error guardando ficha técnica.');
    } finally {
      setSavingMeta(false);
    }
  };

  const item = detail?.item;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ficha técnica detallada de producto"
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex justify-end"
    >
      <div className="w-full max-w-3xl h-full overflow-y-auto bg-[var(--studio-canvas)] border-l border-[var(--studio-border)] p-4 sm:p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--studio-border)] pb-3">
          <div className="min-w-0 space-y-0.5">
            <span className="font-mono text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927]">
              {item ? item.itemCode : `Artículo #${itemId}`}
              {item?.groupName ? ` · ${item.groupName}` : ''}
            </span>
            <h2 className="text-[19px] font-bold text-[var(--studio-ink)] leading-snug truncate">
              {item ? item.itemName : 'Cargando ficha del producto...'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDetail(itemId)}
              disabled={loading}
              aria-label="Actualizar ficha"
              className={MOD09_BTN_SECONDARY}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ficha técnica"
              className={MOD09_BTN_SECONDARY}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <Mod09Notice error={err} ok={msg} />

        {loading && !detail ? (
          <div className="py-12 text-center text-[13px] text-[var(--studio-muted)]">
            Cargando galería, existencias y trazabilidad...
          </div>
        ) : item && detail ? (
          <div className="space-y-5">
            {/* Galería Visual + Resumen Rápido */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5 space-y-2.5">
                <div className="aspect-[4/3] rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center overflow-hidden p-2">
                  {selectedUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selectedUrl}
                      alt={item.itemName}
                      className="w-full h-full object-contain rounded-[8px]"
                    />
                  ) : (
                    <div className="text-center text-[12px] text-[var(--studio-muted)] space-y-1.5">
                      <Package className="w-8 h-8 mx-auto opacity-50" aria-hidden="true" />
                      <p>Sin fotografía cargada</p>
                    </div>
                  )}
                </div>

                {item.mediaGallery.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {item.mediaGallery.map((m) => (
                      <div key={m.id} className="relative group">
                        <button
                          type="button"
                          onClick={() => setSelectedUrl(m.url)}
                          className={`w-14 h-14 rounded-[8px] border overflow-hidden bg-[var(--studio-surface)] ${
                            selectedUrl === m.url
                              ? 'border-[#6E8B14] ring-2 ring-[#6E8B14]/35'
                              : 'border-[var(--studio-border)]'
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={m.url} alt={m.caption ?? item.itemName} className="w-full h-full object-cover" />
                        </button>
                        <button
                          type="button"
                          disabled={busyMedia}
                          onClick={() => void handleDeleteMedia(m.id)}
                          aria-label="Eliminar imagen"
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <label className={`${MOD09_BTN_SECONDARY} w-full justify-center`}>
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{busyMedia ? 'Optimizando imagen...' : 'Adjuntar foto (máx. 6)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={busyMedia}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      void handleUploadImage(f);
                    }}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="md:col-span-7 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                    <div className="text-[11px] text-[var(--studio-muted)]">Stock actual</div>
                    <div className="text-[17px] font-bold tabular-nums text-[var(--studio-ink)]">
                      {fmtMod09Num(item.totalInStockQty, 2)}
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                    <div className="text-[11px] text-[var(--studio-muted)]">Semáforo</div>
                    {(() => {
                      const sem = computeStockSemaphore({
                        inStockQty: item.totalInStockQty,
                        minStockQty: item.minStockQty,
                        reorderPointQty: item.reorderPointQty,
                      });
                      const color =
                        sem.status === 'GREEN'
                          ? 'text-[#495F08] dark:text-[#B4D927]'
                          : sem.status === 'YELLOW'
                            ? 'text-[#B45309] dark:text-amber-300'
                            : 'text-[#B42318] dark:text-rose-300';
                      return <div className={`text-[13px] font-bold mt-0.5 ${color}`}>{sem.label}</div>;
                    })()}
                  </div>
                  <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                    <div className="text-[11px] text-[var(--studio-muted)]">Costo referencia</div>
                    <div className="text-[16px] font-bold tabular-nums text-[var(--studio-ink)]">
                      Gs. {fmtMod09Num(item.effectiveCostLc, 0)}
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                    <div className="text-[11px] text-[var(--studio-muted)]">Precio venta base</div>
                    <div className="text-[16px] font-bold tabular-nums text-[#495F08] dark:text-[#B4D927]">
                      Gs. {fmtMod09Num(item.salesPriceLc ?? '0', 0)}
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleSaveSpecs}
                  className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--studio-ink)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
                      Ficha técnica, stock mínimo y precios
                    </span>
                    <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                      {item.defaultTaxCode} · Barcode {item.defaultBarcode ?? 'N/A'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {itemGroups.length > 0 && (
                      <select
                        value={itemGroupId}
                        onChange={(e) => setItemGroupId(e.target.value)}
                        aria-label="Categoría del producto"
                        className={MOD09_INPUT}
                      >
                        {itemGroups.map((g) => (
                          <option key={g.itemGroupId} value={String(g.itemGroupId)}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Marca"
                      aria-label="Marca del producto"
                      className={MOD09_INPUT}
                    />
                    <input
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="Modelo"
                      aria-label="Modelo del producto"
                      className={MOD09_INPUT}
                    />
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={standardCostLc}
                      onChange={(e) => setStandardCostLc(e.target.value)}
                      placeholder="Costo unitario Gs."
                      aria-label="Costo unitario de referencia en Guaraníes"
                      className={`${MOD09_INPUT} tabular-nums`}
                    />
                    <input
                      type="number"
                      min={0}
                      step="100"
                      value={salesPriceLc}
                      onChange={(e) => setSalesPriceLc(e.target.value)}
                      placeholder="Precio venta Gs."
                      aria-label="Precio de venta base en Guaraníes"
                      className={`${MOD09_INPUT} tabular-nums`}
                    />
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={minStockQty}
                      onChange={(e) => setMinStockQty(e.target.value)}
                      placeholder="Stock mínimo"
                      aria-label="Stock mínimo para alerta semáforo"
                      className={`${MOD09_INPUT} tabular-nums`}
                    />
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={reorderPointQty}
                      onChange={(e) => setReorderPointQty(e.target.value)}
                      placeholder="Punto reposición"
                      aria-label="Punto de reposición en unidades"
                      className={`${MOD09_INPUT} tabular-nums`}
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Especificaciones técnicas, presentación, medidas o garantía..."
                    aria-label="Descripción técnica"
                    className={MOD09_INPUT}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] text-[var(--studio-muted)]">
                      Valuación: <strong>{item.valuationMethod}</strong> · Tracking: <strong>{item.trackingMethod}</strong>
                    </div>
                    <button type="submit" disabled={savingMeta} className={MOD09_BTN_PRIMARY}>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{savingMeta ? 'Guardando...' : 'Actualizar ficha'}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>

            {/* Stock y costos por almacén */}
            <section className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5">
                  <Boxes className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                  <span>Existencias y costos por depósito</span>
                </h3>
                <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                  Valor total: Gs. {fmtMod09Num(item.stockValueLc, 0)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                      <th className="py-1.5 pr-3">Depósito</th>
                      <th className="py-1.5 pr-3 text-right">Stock</th>
                      <th className="py-1.5 pr-3 text-right">Comprom.</th>
                      <th className="py-1.5 pr-3 text-right">En Pedido</th>
                      <th className="py-1.5 pr-3 text-right">Costo Prom.</th>
                      <th className="py-1.5 text-right">Valor Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.warehouseStock.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-3 text-center text-[var(--studio-muted)]">
                          Sin movimientos de depósito registrados aún.
                        </td>
                      </tr>
                    ) : (
                      detail.warehouseStock.map((w) => (
                        <tr key={w.warehouseId} className="border-b border-[var(--studio-border)]/50">
                          <td className="py-1.5 pr-3 font-medium">
                            {w.warehouseCode} — {w.warehouseName}
                          </td>
                          <td className="py-1.5 pr-3 text-right tabular-nums font-semibold">
                            {fmtMod09Num(w.inStockQty, 2)}
                          </td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">
                            {fmtMod09Num(w.committedQty, 2)}
                          </td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">
                            {fmtMod09Num(w.orderedQty, 2)}
                          </td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">
                            Gs. {fmtMod09Num(w.avgUnitCostLc, 0)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums font-bold">
                            Gs. {fmtMod09Num(w.stockValueLc, 0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Códigos de barras, precios y trazabilidad lotes/series */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <section className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2">
                <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Listas de precios y códigos de barras
                </h3>
                {detail.prices.length === 0 ? (
                  <p className="text-[12px] text-[var(--studio-muted)]">Sin precios asignados.</p>
                ) : (
                  <ul className="space-y-1 text-[12px]">
                    {detail.prices.map((p) => (
                      <li key={`${p.priceListId}-${p.uomCode}`} className="flex justify-between">
                        <span>{p.listName} ({p.uomCode})</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {p.currencyCode} {fmtMod09Num(p.price, 0)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {detail.barcodes.length > 0 && (
                  <div className="pt-2 border-t border-[var(--studio-border)] flex flex-wrap gap-1.5">
                    {detail.barcodes.map((b) => (
                      <span
                        key={b.barcodeId}
                        className="px-2 py-0.5 rounded bg-[var(--studio-elevated)] border border-[var(--studio-border)] font-mono text-[11px]"
                      >
                        {b.barcode} ({b.uomCode})
                      </span>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2">
                <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Lotes y números de serie ({detail.batches.length + detail.serials.length})
                </h3>
                {detail.batches.length === 0 && detail.serials.length === 0 ? (
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    Artículo sin lotes ni series registrados.
                  </p>
                ) : (
                  <ul className="space-y-1 text-[12px] max-h-32 overflow-y-auto">
                    {detail.batches.map((b) => (
                      <li key={`b-${b.batchId}`} className="flex justify-between">
                        <span className="font-mono">Lote {b.batchNumber}</span>
                        <span className="tabular-nums">
                          {fmtMod09Num(b.onHandQty, 2)} · {b.status}
                        </span>
                      </li>
                    ))}
                    {detail.serials.map((s) => (
                      <li key={`s-${s.serialId}`} className="flex justify-between">
                        <span className="font-mono">Serie {s.serialNumber}</span>
                        <span>{s.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Movimientos de Doble Entrada (Origen -> Destino) */}
            <section className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2.5">
              <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5">
                <ArrowRight className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                <span>Trazabilidad de Doble Entrada (Origen → Destino)</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-[11.5px]">
                  <thead>
                    <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                      <th className="py-1.5 pr-2">Fecha</th>
                      <th className="py-1.5 pr-2">Origen → Destino</th>
                      <th className="py-1.5 pr-2">Ref.</th>
                      <th className="py-1.5 pr-2 text-right">Cant.</th>
                      <th className="py-1.5 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.stockMoves ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-3 text-center text-[var(--studio-muted)]">
                          Sin traslados de doble entrada registrados aún para este producto.
                        </td>
                      </tr>
                    ) : (
                      (detail.stockMoves ?? []).map((mv) => (
                        <tr key={mv.moveId} className="border-b border-[var(--studio-border)]/50">
                          <td className="py-1.5 pr-2 tabular-nums">{mv.postingDate}</td>
                          <td className="py-1.5 pr-2 font-medium text-[var(--studio-ink)]">
                            {mv.sourceLocationName} → {mv.destLocationName}
                          </td>
                          <td className="py-1.5 pr-2 font-mono">{mv.docRef ?? `#${mv.docNum}`}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums font-semibold">
                            {fmtMod09Num(mv.quantity, 2)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums">
                            Gs. {fmtMod09Num(mv.totalValueLc, 0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Kardex reciente */}
            <section className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2.5">
              <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5">
                <ImagePlus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                <span>Trazabilidad de movimientos (Kardex reciente)</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-[11.5px]">
                  <thead>
                    <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                      <th className="py-1.5 pr-2">Fecha</th>
                      <th className="py-1.5 pr-2">Operación</th>
                      <th className="py-1.5 pr-2">Depósito</th>
                      <th className="py-1.5 pr-2 text-right">Entrada</th>
                      <th className="py-1.5 pr-2 text-right">Salida</th>
                      <th className="py-1.5 pr-2 text-right">Costo U.</th>
                      <th className="py-1.5 text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.recentAuditLog.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-3 text-center text-[var(--studio-muted)]">
                          Sin movimientos en el Kardex de este producto.
                        </td>
                      </tr>
                    ) : (
                      detail.recentAuditLog.map((a) => (
                        <tr key={a.transSeq} className="border-b border-[var(--studio-border)]/50">
                          <td className="py-1.5 pr-2 tabular-nums">{a.postingDate}</td>
                          <td className="py-1.5 pr-2">
                            {getErpDocumentTypeLabel(a.objType)} #{a.docNum || a.docEntry}
                          </td>
                          <td className="py-1.5 pr-2 font-mono">{a.warehouseCode || '-'}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums text-[#495F08] dark:text-[#B4D927]">
                            {Number(a.inQty) > 0 ? `+${fmtMod09Num(a.inQty, 2)}` : '-'}
                          </td>
                          <td className="py-1.5 pr-2 text-right tabular-nums text-rose-600 dark:text-rose-400">
                            {Number(a.outQty) > 0 ? `-${fmtMod09Num(a.outQty, 2)}` : '-'}
                          </td>
                          <td className="py-1.5 pr-2 text-right tabular-nums">
                            Gs. {fmtMod09Num(a.unitCostLc, 0)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums font-bold">
                            {fmtMod09Num(a.qtyAfter, 2)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
