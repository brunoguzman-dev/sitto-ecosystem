'use client';

import React, { useMemo, useState } from 'react';
import {
  Eye,
  LayoutGrid,
  List,
  Package,
  PackageMinus,
  PackagePlus,
  Repeat,
  Search,
} from 'lucide-react';
import type {
  InvItemDto,
  InvItemGroupDto,
  InvStockSemaphoreStatus,
} from '@/modules/inventory/mod09-shared';
import { fmtMod09Num, MOD09_BTN_SECONDARY, MOD09_INPUT, mod09FetchJson } from './mod09-client';
import type { Mod09GuidedActionType } from './Mod09GuidedMovementModal';

interface Mod09VisualCatalogSectionProps {
  items: InvItemDto[];
  itemGroups: InvItemGroupDto[];
  onQuickAction: (action: Mod09GuidedActionType, itemId: number) => void;
  onOpenDetail: (itemId: number) => void;
}

const SEMAPHORE_META: Record<
  InvStockSemaphoreStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  GREEN: {
    label: 'Disponible',
    dotClass: 'bg-[#6E8B14] dark:bg-[#B4D927]',
    badgeClass:
      'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]',
  },
  YELLOW: {
    label: 'Por reponer',
    dotClass: 'bg-[#B45309] dark:bg-amber-400',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-500/40 text-[#92400E] dark:text-amber-200',
  },
  RED: {
    label: 'Crítico / Sin stock',
    dotClass: 'bg-[#B42318] dark:bg-rose-400',
    badgeClass:
      'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200',
  },
};

export function Mod09VisualCatalogSection({
  items,
  itemGroups,
  onQuickAction,
  onOpenDetail,
}: Mod09VisualCatalogSectionProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [semaphoreFilter, setSemaphoreFilter] = useState<'ALL' | InvStockSemaphoreStatus>('ALL');
  const [viewMode, setViewMode] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [scanMsg, setScanMsg] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (groupFilter !== 'ALL' && String(it.itemGroupId) !== groupFilter) return false;
      if (semaphoreFilter !== 'ALL' && it.stockSemaphore !== semaphoreFilter) return false;
      if (!q) return true;
      return (
        it.itemName.toLowerCase().includes(q) ||
        it.itemCode.toLowerCase().includes(q) ||
        (it.defaultBarcode && it.defaultBarcode.toLowerCase().includes(q)) ||
        (it.brand && it.brand.toLowerCase().includes(q))
      );
    });
  }, [items, search, groupFilter, semaphoreFilter]);

  const handleBarcodeLookup = async () => {
    const code = search.trim();
    if (!code) return;
    const localMatch = items.find(
      (i) =>
        i.itemCode.toLowerCase() === code.toLowerCase() ||
        (i.defaultBarcode && i.defaultBarcode.toLowerCase() === code.toLowerCase())
    );
    if (localMatch) {
      setScanMsg(`Encontrado: ${localMatch.itemName} (${localMatch.itemCode})`);
      onOpenDetail(localMatch.itemId);
      return;
    }
    try {
      const res = await mod09FetchJson<{ item: InvItemDto }>(
        `/api/v1/inventory/lookup-barcode/${encodeURIComponent(code)}`
      );
      setScanMsg(`Encontrado: ${res.item.itemName} (${res.item.itemCode})`);
      onOpenDetail(res.item.itemId);
    } catch {
      setScanMsg(`No se encontró un producto exacto con código "${code}".`);
    }
  };

  return (
    <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Catálogo Visual y Semáforo de Stock
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Controlá existencias por color, escaneá códigos de barras y ejecutá movimientos en un clic.
          </p>
        </div>
        <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('CARDS')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
              viewMode === 'CARDS' ? 'bg-[#6E8B14] text-white' : 'text-[var(--studio-ink)]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Tarjetas</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('TABLE')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
              viewMode === 'TABLE' ? 'bg-[#6E8B14] text-white' : 'text-[var(--studio-ink)]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Tabla</span>
          </button>
        </div>
      </div>

      {/* Filtros en una línea limpia */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
        <div className="md:col-span-5 relative flex gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setScanMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleBarcodeLookup();
                }
              }}
              placeholder="Buscar por nombre, SKU o escanear código..."
              aria-label="Buscar producto o escanear código"
              className={`${MOD09_INPUT} pl-9`}
            />
          </div>
          <button
            type="button"
            onClick={() => void handleBarcodeLookup()}
            className={MOD09_BTN_SECONDARY}
          >
            Escanear
          </button>
        </div>

        <div className="md:col-span-3">
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            aria-label="Filtrar por categoría"
            className={MOD09_INPUT}
          >
            <option value="ALL">Todas las categorías</option>
            {itemGroups.map((g) => (
              <option key={g.itemGroupId} value={String(g.itemGroupId)}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-4 flex flex-wrap gap-1.5 justify-start md:justify-end">
          {(
            [
              { id: 'ALL', label: 'Todos' },
              { id: 'GREEN', label: 'Disponible' },
              { id: 'YELLOW', label: 'Por reponer' },
              { id: 'RED', label: 'Crítico' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSemaphoreFilter(f.id)}
              className={`px-2.5 py-1.5 rounded-[8px] border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                semaphoreFilter === f.id
                  ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                  : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {scanMsg && <p className="text-[12px] font-medium text-[#495F08] dark:text-[#B4D927]">{scanMsg}</p>}

      {filteredItems.length === 0 ? (
        <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-[13px] text-[var(--studio-muted)]">
          No hay productos que coincidan con el filtro aplicado.
        </div>
      ) : viewMode === 'CARDS' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredItems.map((it) => {
            const sem = SEMAPHORE_META[it.stockSemaphore];
            return (
              <article
                key={it.itemId}
                className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="relative h-32 rounded-[10px] overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] flex items-center justify-center">
                    {it.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.imageUrl}
                        alt={it.itemName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-8 h-8 text-[var(--studio-muted)] opacity-60" aria-hidden="true" />
                    )}
                    <span
                      className={`absolute top-2 left-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] border text-[11px] font-semibold ${sem.badgeClass}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${sem.dotClass}`} />
                      <span>{sem.label}</span>
                    </span>
                    {it.trackingMethod !== 'NONE' && (
                      <span className="absolute top-2 right-2 px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-canvas)]/90 text-[10.5px] font-semibold text-[var(--studio-ink)]">
                        {it.trackingMethod === 'BATCH' ? 'Lote' : 'Serie'}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--studio-muted)]">
                      <span>{it.itemCode}</span>
                      {it.groupName && (
                        <span className="font-sans truncate max-w-[130px]">{it.groupName}</span>
                      )}
                    </div>
                    <h3 className="text-[14px] font-bold text-[var(--studio-ink)] leading-snug line-clamp-2">
                      {it.itemName}
                    </h3>
                    {(it.brand || it.defaultBarcode) && (
                      <p className="text-[11px] text-[var(--studio-muted)] font-mono truncate">
                        {[it.brand, it.defaultBarcode].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[var(--studio-border)] text-[11.5px] tabular-nums">
                    <div>
                      <span className="text-[10.5px] text-[var(--studio-muted)] block">Stock</span>
                      <strong className="text-[var(--studio-ink)]">
                        {fmtMod09Num(it.totalInStockQty, 2)}
                      </strong>
                      {Number(it.minStockQty) > 0 && (
                        <span className="text-[10px] text-[var(--studio-muted)] block">
                          Mín {fmtMod09Num(it.minStockQty, 0)}
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[10.5px] text-[var(--studio-muted)] block">Costo</span>
                      <span className="font-semibold text-[var(--studio-ink)]">
                        {Number(it.effectiveCostLc) > 0
                          ? `Gs. ${fmtMod09Num(it.effectiveCostLc, 0)}`
                          : '—'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10.5px] text-[var(--studio-muted)] block">Precio</span>
                      <span className="font-bold text-[#495F08] dark:text-[#B4D927]">
                        {it.salesPriceLc ? `Gs. ${fmtMod09Num(it.salesPriceLc, 0)}` : '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onQuickAction('RECEIPT', it.itemId)}
                    title="Recibir Mercancía"
                    aria-label={`Recibir mercancía de ${it.itemName}`}
                    className="min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <PackagePlus className="w-3.5 h-3.5 text-[#6E8B14]" />
                    <span className="hidden xl:inline">Recibir</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction('TRANSFER', it.itemId)}
                    title="Transferir entre Depósitos"
                    aria-label={`Transferir ${it.itemName}`}
                    className="min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">Mover</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickAction('ADJUSTMENT', it.itemId)}
                    title="Ajuste / Pérdida"
                    aria-label={`Registrar ajuste o pérdida de ${it.itemName}`}
                    className="min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <PackageMinus className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">Ajuste</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDetail(it.itemId)}
                    title="Ver ficha técnica"
                    aria-label={`Ver ficha técnica de ${it.itemName}`}
                    className="min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">Ficha</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Producto</th>
                <th className="py-2 pr-3">SKU / Código</th>
                <th className="py-2 pr-3">Categoría</th>
                <th className="py-2 pr-3">Semáforo</th>
                <th className="py-2 pr-3 text-right">Stock / Mín.</th>
                <th className="py-2 pr-3 text-right">Costo</th>
                <th className="py-2 pr-3 text-right">Precio</th>
                <th className="py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((it) => {
                const sem = SEMAPHORE_META[it.stockSemaphore];
                return (
                  <tr key={it.itemId} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2.5">
                        {it.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={it.imageUrl}
                            alt={it.itemName}
                            className="w-9 h-9 rounded-[8px] object-cover border border-[var(--studio-border)]"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center text-[var(--studio-muted)]">
                            <Package className="w-4 h-4" />
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-[var(--studio-ink)]">{it.itemName}</div>
                          {it.brand && (
                            <div className="text-[11px] text-[var(--studio-muted)]">{it.brand}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11.5px]">
                      <div>{it.itemCode}</div>
                      {it.defaultBarcode && (
                        <div className="text-[10.5px] text-[var(--studio-muted)]">
                          {it.defaultBarcode}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-[12px]">{it.groupName ?? 'General'}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] border text-[11px] font-semibold ${sem.badgeClass}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${sem.dotClass}`} />
                        <span>{sem.label}</span>
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      <strong>{fmtMod09Num(it.totalInStockQty, 2)}</strong>
                      <span className="text-[11px] text-[var(--studio-muted)]">
                        {' '}
                        / {fmtMod09Num(it.minStockQty, 0)}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {Number(it.effectiveCostLc) > 0
                        ? `Gs. ${fmtMod09Num(it.effectiveCostLc, 0)}`
                        : '—'}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums font-semibold">
                      {it.salesPriceLc ? `Gs. ${fmtMod09Num(it.salesPriceLc, 0)}` : '—'}
                    </td>
                    <td className="py-2 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => onQuickAction('RECEIPT', it.itemId)}
                          className={MOD09_BTN_SECONDARY}
                        >
                          Recibir
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenDetail(it.itemId)}
                          className={MOD09_BTN_SECONDARY}
                        >
                          Ver ficha
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
