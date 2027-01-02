'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  BookOpen,
  ImagePlus,
  Lock,
  PackageMinus,
  PackagePlus,
  PlusCircle,
  RefreshCw,
  Repeat,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';
import { ErpResponsiveTable } from '@/components/erp/core';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import type {
  InvAllocationInput,
  InvBatchDto,
  InvBinLocationDto,
  InvItemDto,
  InvItemGroupDto,
  InvLocationDto,
  InvPickListDto,
  InvPyRemisionNoteDto,
  InvStockMoveDto,
  InvUomDto,
  InvWarehouseDto,
  PrcPriceListDto,
  ResolvedPriceResult,
} from '@/modules/inventory/mod09-shared';
import {
  PY_SIFEN_UNITS_2026,
} from '@/lib/paraguay-catalog-2026';
import {
  fmtMod09Num,
  MOD09_BTN_PRIMARY,
  MOD09_BTN_SECONDARY,
  MOD09_INPUT,
  mod09FetchJson,
  Mod09Notice,
  Mod09SubNav,
} from './mod09-client';
import { Mod09ParaguayRemisionesView } from './Mod09ParaguayRemisionesView';
import { Mod09ItemDetailDrawer } from './Mod09ItemDetailDrawer';
import {
  Mod09GuidedMovementModal,
  type Mod09GuidedActionType,
} from './Mod09GuidedMovementModal';
import { Mod09VisualCatalogSection } from './Mod09VisualCatalogSection';
import { Mod09BulkItemsPanel } from './Mod09BulkItemsPanel';
import { Mod09BulkReceiptPanel } from './Mod09BulkReceiptPanel';

interface Mod09OverviewPayload {
  uoms: InvUomDto[];
  itemGroups: InvItemGroupDto[];
  items: InvItemDto[];
  warehouses: InvWarehouseDto[];
  bins: InvBinLocationDto[];
  warehouseStock: Array<{
    itemId: number;
    itemCode: string;
    itemName: string;
    warehouseId: number;
    warehouseCode: string;
    inStockQty: string;
    committedQty: string;
    orderedQty: string;
    avgUnitCostLc: string;
    stockValueLc: string;
    isLocked: boolean;
  }>;
  batches: InvBatchDto[];
  serials: Array<{
    serialId: number;
    itemCode: string;
    serialNumber: string;
    status: string;
    admissionDate: string;
    unitCostLc: string;
  }>;
  adjustments: Array<{
    docEntry: number;
    objType: number;
    docNum: number;
    docNumFormatted: string;
    postingDate: string;
    totalValueLc: string;
    journalEntryId: number | null;
    remarks: string | null;
  }>;
  transfers: Array<{
    docEntry: number;
    objType: number;
    docNumFormatted: string;
    docStatus: string;
    postingDate: string;
    totalValueLc: string;
    remarks: string | null;
  }>;
  countings: Array<{
    docEntry: number;
    docNum: number;
    countingType: string;
    countDate: string;
    status: string;
    lines: Array<{
      lineNum: number;
      itemId: number;
      itemCode: string;
      warehouseCode: string;
      inWhseQtySnapshot: string;
      countedQty: string;
      varianceQty: string;
      lineStatus: string;
    }>;
  }>;
  stockPostings: Array<{
    docEntry: number;
    docNum: number;
    postingDate: string;
    countDate: string;
    totalVarianceValLc: string;
  }>;
  revaluations: Array<{
    docEntry: number;
    docNum: number;
    revalType: string;
    postingDate: string;
    totalRevalValueLc: string;
  }>;
  priceLists: PrcPriceListDto[];
  itemPrices: Array<{
    priceListId: number;
    itemId: number;
    itemCode: string;
    uomCode: string;
    price: string;
    isManualOverride: boolean;
  }>;
  pickLists: InvPickListDto[];
  remisionNotes?: InvPyRemisionNoteDto[];
  locations?: InvLocationDto[];
  stockMoves?: InvStockMoveDto[];
  kpis: {
    totalItems: number;
    totalWarehouses: number;
    totalStockValueLc: string;
    quarantineBatches: number;
    openPickLists: number;
    lowStockItems?: number;
    criticalStockItems?: number;
    totalMovesCount?: number;
  };
}

function useMod09Overview() {
  const [data, setData] = useState<Mod09OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setLoading(true);
      setErr(null);
      const res = await mod09FetchJson<Mod09OverviewPayload>('/api/v1/inventory/overview');
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando Inventario');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, err, reload };
}

function Mod09HubView({ data, reload }: { data: Mod09OverviewPayload; reload: () => Promise<void> }) {
  const [bootstrapping, setBootstrapping] = useState(false);
  const [bootMsg, setBootMsg] = useState<string | null>(null);
  const [bootErr, setBootErr] = useState<string | null>(null);
  const [guidedModal, setGuidedModal] = useState<{
    open: boolean;
    action: Mod09GuidedActionType;
    itemId?: number | null;
  }>({ open: false, action: 'RECEIPT', itemId: null });
  const [activeDetailItemId, setActiveDetailItemId] = useState<number | null>(null);

  const runPyBootstrap = async () => {
    setBootstrapping(true);
    setBootMsg(null);
    setBootErr(null);
    try {
      const res = await mod09FetchJson<{
        uomsSeeded: number;
        itemGroupsSeeded: number;
        warehousesSeeded: number;
        priceListsSeeded: number;
      }>('/api/v1/inventory/py-bootstrap', { method: 'POST' });
      setBootMsg(
        `Catálogo base sincronizado: ${res.uomsSeeded} unidades, ${res.itemGroupsSeeded} categorías, ${res.warehousesSeeded} depósitos y ${res.priceListsSeeded} listas.`
      );
      await reload();
    } catch (e) {
      setBootErr(e instanceof Error ? e.message : 'Error inicializando catálogo base.');
    } finally {
      setBootstrapping(false);
    }
  };

  const alertItemsCount = (data.kpis.lowStockItems ?? 0) + (data.kpis.criticalStockItems ?? 0);

  return (
    <div className="space-y-4">
      <Mod09Notice error={bootErr} ok={bootMsg} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Valor Total en Inventario</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod09Num(data.kpis.totalStockValueLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
            {data.kpis.totalItems} productos en {data.kpis.totalWarehouses} depósitos
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Alertas de Reposición</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            {alertItemsCount}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
            {data.kpis.criticalStockItems ?? 0} críticos · {data.kpis.lowStockItems ?? 0} por reponer
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Movimientos Trazados</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            {data.kpis.totalMovesCount ?? (data.stockMoves?.length ?? 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">
            Doble entrada Origen → Destino · {data.kpis.quarantineBatches} lotes en cuarentena
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Acciones Rápidas</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setGuidedModal({ open: true, action: 'RECEIPT', itemId: null })}
              className={MOD09_BTN_PRIMARY}
            >
              <PackagePlus className="w-3.5 h-3.5" />
              <span>Recibir Mercancía</span>
            </button>
            <button
              type="button"
              onClick={() => setGuidedModal({ open: true, action: 'TRANSFER', itemId: null })}
              className={MOD09_BTN_SECONDARY}
            >
              <Repeat className="w-3.5 h-3.5" />
              <span>Transferir</span>
            </button>
            <button
              type="button"
              onClick={() => setGuidedModal({ open: true, action: 'ADJUSTMENT', itemId: null })}
              className={MOD09_BTN_SECONDARY}
            >
              <PackageMinus className="w-3.5 h-3.5" />
              <span>Ajuste / Pérdida</span>
            </button>
            <Link href="/erp/inventory/items" className={MOD09_BTN_SECONDARY}>
              + Nuevo producto
            </Link>
            {data.warehouses.length === 0 && (
              <button
                type="button"
                onClick={() => void runPyBootstrap()}
                disabled={bootstrapping}
                className={MOD09_BTN_SECONDARY}
              >
                {bootstrapping ? 'Creando...' : 'Preparar depósitos base'}
              </button>
            )}
          </div>
        </div>
      </div>

      <Mod09VisualCatalogSection
        items={data.items}
        itemGroups={data.itemGroups}
        onQuickAction={(action, id) => setGuidedModal({ open: true, action, itemId: id })}
        onOpenDetail={(id) => setActiveDetailItemId(id)}
      />

      {/* Trazabilidad de Doble Entrada */}
      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Movimientos de stock
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Registro trazable de entradas, salidas y traslados por depósito.
            </p>
          </div>
          <button type="button" onClick={() => void reload()} className={MOD09_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Operación</th>
                <th className="py-2 pr-3">Producto</th>
                <th className="py-2 pr-3">Origen → Destino</th>
                <th className="py-2 pr-3">Lote / Serie</th>
                <th className="py-2 pr-3 text-right">Cantidad</th>
                <th className="py-2 text-right">Valor Gs.</th>
              </tr>
            </thead>
            <tbody>
              {(data.stockMoves ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-5 text-center text-[var(--studio-muted)]">
                    Aún no registraste movimientos. Usá &ldquo;Recibir Mercancía&rdquo; para ingresar tu primer stock.
                  </td>
                </tr>
              ) : (
                (data.stockMoves ?? []).slice(0, 25).map((mv) => (
                  <tr key={mv.moveId} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 tabular-nums text-[12px]">{mv.postingDate}</td>
                    <td className="py-2 pr-3">
                      <span className="font-semibold text-[var(--studio-ink)]">
                        {mv.moveType === 'RECEIPT'
                          ? 'Recepción'
                          : mv.moveType === 'INTERNAL_TRANSFER'
                            ? 'Transferencia'
                            : mv.moveType === 'DELIVERY'
                              ? 'Entrega'
                              : mv.moveType === 'ADJUSTMENT_GAIN'
                                ? 'Ajuste +'
                                : mv.moveType === 'COUNT_VARIANCE'
                                  ? 'Conteo'
                                  : 'Ajuste / Merma'}
                      </span>
                      {mv.docRef && (
                        <span className="ml-1.5 font-mono text-[11px] text-[var(--studio-muted)]">
                          {mv.docRef}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <span className="font-mono text-[11.5px]">{mv.itemCode}</span>
                      {mv.itemName ? ` — ${mv.itemName}` : ''}
                    </td>
                    <td className="py-2 pr-3 font-medium">
                      {mv.sourceLocationName} → {mv.destLocationName}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11.5px]">
                      {mv.batchNumber ?? mv.serialNumber ?? '—'}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums font-semibold">
                      {fmtMod09Num(mv.quantity, 2)}
                    </td>
                    <td className="py-2 text-right tabular-nums font-bold">
                      Gs. {fmtMod09Num(mv.totalValueLc, 0)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Existencias por Producto y Depósito</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Producto</th>
                <th className="py-2 pr-3">Depósito</th>
                <th className="py-2 pr-3 text-right">En Stock</th>
                <th className="py-2 pr-3 text-right">Costo Prom.</th>
                <th className="py-2 text-right">Valor Stock</th>
              </tr>
            </thead>
            <tbody>
              {data.warehouseStock.map((s) => (
                <tr key={`${s.itemId}-${s.warehouseId}`} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono text-[12px]">{s.itemCode}</td>
                  <td className="py-2 pr-3 font-semibold">{s.itemName}</td>
                  <td className="py-2 pr-3">{s.warehouseCode}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod09Num(s.inStockQty, 2)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">Gs. {fmtMod09Num(s.avgUnitCostLc, 0)}</td>
                  <td className="py-2 text-right tabular-nums font-bold">Gs. {fmtMod09Num(s.stockValueLc, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Mod09GuidedMovementModal
        open={guidedModal.open}
        action={guidedModal.action}
        items={data.items}
        warehouses={data.warehouses}
        warehouseStock={data.warehouseStock}
        initialItemId={guidedModal.itemId}
        onClose={() => setGuidedModal((prev) => ({ ...prev, open: false }))}
        onCompleted={async (message) => {
          setBootMsg(message);
          await reload();
        }}
      />
      <Mod09ItemDetailDrawer
        itemId={activeDetailItemId}
        itemGroups={data.itemGroups}
        onClose={() => setActiveDetailItemId(null)}
        onUpdated={reload}
      />
    </div>
  );
}

function Mod09PgItemPanel({ data, reload }: { data: Mod09OverviewPayload; reload: () => Promise<void> }) {
  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemGroupId, setItemGroupId] = useState<string>(
    data.itemGroups[0] ? String(data.itemGroups[0].itemGroupId) : ''
  );
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [description, setDescription] = useState('');
  const [standardCostLc, setStandardCostLc] = useState('');
  const [salesPriceLc, setSalesPriceLc] = useState('');
  const [minStockQty, setMinStockQty] = useState('5');
  const [valMethod, setValMethod] = useState<'MOVING_AVERAGE' | 'FIFO'>('MOVING_AVERAGE');
  const [trkMethod, setTrkMethod] = useState<'NONE' | 'BATCH' | 'SERIAL'>('NONE');
  const [ncmCode, setNcmCode] = useState('');
  const [sifenUomCode, setSifenUomCode] = useState('77');
  const [defaultTaxCode, setDefaultTaxCode] = useState('IVA10');
  const [barcode, setBarcode] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [activeDetailItemId, setActiveDetailItemId] = useState<number | null>(null);
  const [guidedModal, setGuidedModal] = useState<{
    open: boolean;
    action: Mod09GuidedActionType;
    itemId?: number | null;
  }>({ open: false, action: 'RECEIPT', itemId: null });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [entryMode, setEntryMode] = useState<'SINGLE' | 'BULK'>('SINGLE');

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const created = await mod09FetchJson<InvItemDto>('/api/v1/inventory/items', {
        method: 'POST',
        body: JSON.stringify({
          itemCode,
          itemName,
          ...(itemGroupId ? { itemGroupId: Number(itemGroupId) } : {}),
          brand: brand.trim() || null,
          model: model.trim() || null,
          description: description.trim() || null,
          standardCostLc: standardCostLc.trim() ? Number(standardCostLc) : 0,
          salesPriceLc: salesPriceLc.trim() ? Number(salesPriceLc) : null,
          minStockQty: minStockQty.trim() ? Number(minStockQty) : 0,
          valuationMethod: valMethod,
          trackingMethod: trkMethod,
          ncmCode: ncmCode.trim() || null,
          sifenUomCode,
          defaultTaxCode,
          defaultBarcode: barcode || null,
        }),
      });
      if (pendingFile) {
        const fd = new FormData();
        fd.append('file', pendingFile);
        fd.append('setPrimary', 'true');
        await mod09FetchJson(`/api/v1/inventory/items/${created.itemId}/media`, {
          method: 'POST',
          body: fd,
        });
      }
      setMsg(`Producto ${created.itemName} (${created.itemCode}) guardado correctamente.`);
      setItemCode('');
      setItemName('');
      setBrand('');
      setModel('');
      setDescription('');
      setStandardCostLc('');
      setSalesPriceLc('');
      setMinStockQty('5');
      setNcmCode('');
      setBarcode('');
      setPendingFile(null);
      await reload();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Error creando producto');
    }
  };

  return (
    <div className="space-y-4">
      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              {entryMode === 'BULK' ? 'Carga Masiva de Artículos' : 'Alta Rápida de Producto'}
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              {entryMode === 'BULK'
                ? 'Cargá varios productos desde la grilla editable o archivo CSV.'
                : 'Cargá los datos principales, costo, stock mínimo y foto del producto.'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Modo de carga de artículos"
            className="inline-flex rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={entryMode === 'SINGLE'}
              onClick={() => setEntryMode('SINGLE')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold transition-colors cursor-pointer ${
                entryMode === 'SINGLE'
                  ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              Alta individual
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={entryMode === 'BULK'}
              onClick={() => setEntryMode('BULK')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold transition-colors cursor-pointer ${
                entryMode === 'BULK'
                  ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              Carga masiva
            </button>
          </div>
        </div>

        <Mod09Notice error={err} ok={msg} />
        {entryMode === 'BULK' ? (
          <Mod09BulkItemsPanel
            itemGroups={data.itemGroups}
            onCompleted={async (message) => {
              setMsg(message);
              await reload();
            }}
          />
        ) : (
        <form onSubmit={create} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código SKU *</label>
            <input className={`${MOD09_INPUT} font-mono`} value={itemCode} onChange={(e) => setItemCode(e.target.value)} placeholder="Ej. PROD-101" aria-label="Código SKU" required />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Nombre del producto *</label>
            <input className={MOD09_INPUT} value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Ej. Café Molido Premium 500g" aria-label="Nombre del producto" required />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Categoría</label>
            <select className={MOD09_INPUT} value={itemGroupId} onChange={(e) => setItemGroupId(e.target.value)} aria-label="Categoría de producto">
              {data.itemGroups.map((g) => (
                <option key={g.itemGroupId} value={String(g.itemGroupId)}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código de barras</label>
            <input className={`${MOD09_INPUT} font-mono`} value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="EAN / Barcode" aria-label="Código de barras" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Costo unitario (Gs.)</label>
            <input type="number" min="0" step="1" className={`${MOD09_INPUT} tabular-nums`} value={standardCostLc} onChange={(e) => setStandardCostLc(e.target.value)} placeholder="Ej. 25000" aria-label="Costo unitario en guaraníes" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio venta (Gs.)</label>
            <input type="number" min="0" step="100" className={`${MOD09_INPUT} tabular-nums`} value={salesPriceLc} onChange={(e) => setSalesPriceLc(e.target.value)} placeholder="Ej. 45000" aria-label="Precio venta en guaraníes" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Stock mínimo (semáforo)</label>
            <input type="number" min="0" step="1" className={`${MOD09_INPUT} tabular-nums`} value={minStockQty} onChange={(e) => setMinStockQty(e.target.value)} placeholder="Ej. 5" aria-label="Stock mínimo" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Marca</label>
            <input className={MOD09_INPUT} value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Opcional" aria-label="Marca" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Modelo / Presentación</label>
            <input className={MOD09_INPUT} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Opcional" aria-label="Modelo" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Control de lotes o series</label>
            <select className={MOD09_INPUT} value={trkMethod} onChange={(e) => setTrkMethod(e.target.value as 'NONE' | 'BATCH' | 'SERIAL')} aria-label="Control de lotes o series">
              <option value="NONE">Sin lote ni serie</option>
              <option value="BATCH">Con Lote y Vencimiento</option>
              <option value="SERIAL">Con Número de Serie</option>
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">IVA aplicable</label>
            <select className={MOD09_INPUT} value={defaultTaxCode} onChange={(e) => setDefaultTaxCode(e.target.value)} aria-label="IVA por defecto">
              <option value="IVA10">IVA 10%</option>
              <option value="IVA5">IVA 5%</option>
              <option value="EXENTA">Exenta IVA</option>
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Unidad de medida</label>
            <select className={MOD09_INPUT} value={sifenUomCode} onChange={(e) => setSifenUomCode(e.target.value)} aria-label="Unidad de Medida">
              {PY_SIFEN_UNITS_2026.map((u) => (
                <option key={u.sifenCode} value={u.sifenCode}>
                  {u.name} ({u.symbol})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Método de costo</label>
            <select className={MOD09_INPUT} value={valMethod} onChange={(e) => setValMethod(e.target.value as 'MOVING_AVERAGE' | 'FIFO')} aria-label="Método de costo">
              <option value="MOVING_AVERAGE">Promedio Ponderado</option>
              <option value="FIFO">Primero en entrar (FIFO)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código NCM (opcional)</label>
            <input className={`${MOD09_INPUT} font-mono`} value={ncmCode} onChange={(e) => setNcmCode(e.target.value)} placeholder="8 dígitos (ej. 84713019)" aria-label="Partida Arancelaria NCM" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Descripción breve</label>
            <input className={MOD09_INPUT} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Detalles o medidas" aria-label="Descripción técnica" />
          </div>
          <div className="md:col-span-3 flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-[9px] studio-elevated border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer hover:border-[#6E8B14]">
              <ImagePlus className="w-4 h-4 text-[#6E8B14]" />
              <span>{pendingFile ? `Foto: ${pendingFile.name}` : 'Adjuntar foto del producto (opcional)'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setPendingFile(e.target.files?.[0] ?? null)}
              />
            </label>
            {pendingFile && (
              <button type="button" onClick={() => setPendingFile(null)} className="text-[11.5px] text-[var(--studio-muted)] hover:underline cursor-pointer">
                Quitar foto
              </button>
            )}
          </div>
          <div className="flex justify-end">
            <button type="submit" className={MOD09_BTN_PRIMARY}>
              <PlusCircle className="w-4 h-4" /> Guardar producto
            </button>
          </div>
        </form>
        )}
      </section>

      <Mod09VisualCatalogSection
        items={data.items}
        itemGroups={data.itemGroups}
        onQuickAction={(action, id) => setGuidedModal({ open: true, action, itemId: id })}
        onOpenDetail={(id) => setActiveDetailItemId(id)}
      />

      <Mod09GuidedMovementModal
        open={guidedModal.open}
        action={guidedModal.action}
        items={data.items}
        warehouses={data.warehouses}
        warehouseStock={data.warehouseStock}
        initialItemId={guidedModal.itemId}
        onClose={() => setGuidedModal((prev) => ({ ...prev, open: false }))}
        onCompleted={async (message) => {
          setMsg(message);
          await reload();
        }}
      />
      <Mod09ItemDetailDrawer
        itemId={activeDetailItemId}
        itemGroups={data.itemGroups}
        onClose={() => setActiveDetailItemId(null)}
        onUpdated={reload}
      />
    </div>
  );
}

function Mod09WarehousesBinsView({ data, reload }: { data: Mod09OverviewPayload; reload: () => Promise<void> }) {
  const [newWhCode, setNewWhCode] = useState('WH-01');
  const [newWhName, setNewWhName] = useState('Depósito Central');
  const [newWhCity, setNewWhCity] = useState('Asunción');
  const [newWhAddress, setNewWhAddress] = useState('');
  const [newWhBins, setNewWhBins] = useState(false);
  const [creatingWh, setCreatingWh] = useState(false);
  const [whId, setWhId] = useState<number>(data.warehouses[0]?.warehouseId ?? 1);
  const [pasillos, setPasillos] = useState<string>('A01,A02');
  const [estantes, setEstantes] = useState<string>('R01,R02');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const createWh = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingWh(true);
    setErr(null);
    setMsg(null);
    try {
      const created = await mod09FetchJson<InvWarehouseDto>('/api/v1/inventory/warehouses', {
        method: 'POST',
        body: JSON.stringify({
          warehouseCode: newWhCode.trim(),
          name: newWhName.trim(),
          cityName: newWhCity.trim() || 'Asunción',
          streetAddress: newWhAddress.trim() || null,
          enableBinLocations: newWhBins,
        }),
      });
      setMsg(`Depósito ${created.warehouseCode} (${created.name}) creado correctamente.`);
      setNewWhCode('');
      setNewWhName('');
      setNewWhAddress('');
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo crear el depósito.');
    } finally {
      setCreatingWh(false);
    }
  };

  const enableLate = async (id: number) => {
    try {
      setErr(null);
      const res = await mod09FetchJson<{ migratedQty: string }>(`/api/v1/inventory/warehouses/${id}/enable-bins`, {
        method: 'POST',
      });
      setMsg(`Ubicaciones activadas en almacén #${id}. Stock migrado a SYSTEM_BIN: ${res.migratedQty}`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  const generateBins = async () => {
    try {
      setErr(null);
      const res = await mod09FetchJson<{ bins: InvBinLocationDto[] }>(`/api/v1/inventory/warehouses/${whId}/bins`, {
        method: 'POST',
        body: JSON.stringify({
          bulk: {
            sublevel1List: pasillos.split(',').map((s) => s.trim()).filter(Boolean),
            sublevel2List: estantes.split(',').map((s) => s.trim()).filter(Boolean),
          },
        }),
      });
      setMsg(`${res.bins.length} ubicaciones generadas masivamente.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error generando bins');
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={err} ok={msg} />
      <form onSubmit={createWh} className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div>
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Crear depósito</h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Registrá un depósito (ej. WH-01) para recibir mercadería y controlar stock.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código *</label>
            <input className={`${MOD09_INPUT} font-mono`} value={newWhCode} onChange={(e) => setNewWhCode(e.target.value)} placeholder="Ej. WH-01" required />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Nombre *</label>
            <input className={MOD09_INPUT} value={newWhName} onChange={(e) => setNewWhName(e.target.value)} placeholder="Ej. Depósito Central" required />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Ciudad</label>
            <input className={MOD09_INPUT} value={newWhCity} onChange={(e) => setNewWhCity(e.target.value)} placeholder="Asunción" />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Dirección (opcional)</label>
            <input className={MOD09_INPUT} value={newWhAddress} onChange={(e) => setNewWhAddress(e.target.value)} placeholder="Calle / Sucursal" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={newWhBins} onChange={(e) => setNewWhBins(e.target.checked)} />
              <span>Usar ubicaciones</span>
            </label>
            <button type="submit" disabled={creatingWh} className={MOD09_BTN_PRIMARY}>
              <PlusCircle className="w-4 h-4" />
              <span>{creatingWh ? 'Creando...' : 'Crear depósito'}</span>
            </button>
          </div>
        </div>
      </form>
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Depósitos y ubicaciones</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Nombre</th>
                <th className="py-2 pr-3">GL Inv.</th>
                <th className="py-2 pr-3">Bins</th>
                <th className="py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {data.warehouses.map((w) => (
                <tr key={w.warehouseId} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-mono">{w.warehouseCode}</td>
                  <td className="py-2 pr-3 font-semibold">{w.name}</td>
                  <td className="py-2 pr-3 font-mono">{w.glInventoryAcctCode}</td>
                  <td className="py-2 pr-3">{w.enableBinLocations ? `Activos (${w.autoAllocOnIssue})` : 'Desactivados'}</td>
                  <td className="py-2 text-right">
                    {!w.enableBinLocations && (
                      <button type="button" onClick={() => void enableLate(w.warehouseId)} className={MOD09_BTN_SECONDARY}>
                        Activar Ubicaciones (SYSTEM_BIN)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 border-t border-[var(--studio-border)]">
          <select aria-label="Depósito para ubicaciones" className={MOD09_INPUT} value={whId} onChange={(e) => setWhId(Number(e.target.value))}>
            {data.warehouses.map((w) => (
              <option key={w.warehouseId} value={w.warehouseId}>
                {w.warehouseCode} — {w.name}
              </option>
            ))}
          </select>
          <input aria-label="Pasillos nivel 1" className={MOD09_INPUT} value={pasillos} onChange={(e) => setPasillos(e.target.value)} placeholder="Nivel 1 (A01,A02)" />
          <input aria-label="Estantes nivel 2" className={MOD09_INPUT} value={estantes} onChange={(e) => setEstantes(e.target.value)} placeholder="Nivel 2 (R01,R02)" />
          <button type="button" onClick={() => void generateBins()} className={MOD09_BTN_PRIMARY}>
            Generar Bins Cartesianos
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2">
          {data.bins.map((b) => (
            <span
              key={b.binId}
              className="px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] font-mono"
            >
              {b.binCode} {b.itemRestriction !== 'NONE' ? `[${b.itemRestriction}]` : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Mod09BatchesSerialsView({ data, reload }: { data: Mod09OverviewPayload; reload: () => Promise<void> }) {
  const [traceQ, setTraceQ] = useState('');
  const [traceRes, setTraceRes] = useState<Array<Record<string, unknown>> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const changeStatus = async (batchId: number, status: 'RELEASED' | 'NOT_ACCESSIBLE' | 'LOCKED') => {
    try {
      setErr(null);
      await mod09FetchJson(`/api/v1/inventory/batches/${batchId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMsg(`Lote #${batchId} actualizado a ${status}.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  const runTrace = async () => {
    if (!traceQ.trim()) return;
    try {
      setErr(null);
      const res = await mod09FetchJson<{ traceLog: Array<Record<string, unknown>> }>(
        `/api/v1/inventory/trace?type=BATCH&q=${encodeURIComponent(traceQ.trim())}`
      );
      setTraceRes(res.traceLog ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error consultando trazabilidad');
      setTraceRes(null);
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Lotes y números de serie</h2>
          <div className="flex gap-2">
            <input
              aria-label="Código de lote a rastrear"
              className="px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[16px] sm:text-[13px]"
              value={traceQ}
              onChange={(e) => setTraceQ(e.target.value)}
              placeholder="Buscar lote para rastrear..."
            />
            <button type="button" onClick={() => void runTrace()} className={MOD09_BTN_PRIMARY}>
              Rastrear lote
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Lote</th>
                <th className="py-2 pr-3">Artículo</th>
                <th className="py-2 pr-3">Vencimiento (FEFO)</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3 text-right">Stock</th>
                <th className="py-2 text-right">Cuarentena</th>
              </tr>
            </thead>
            <tbody>
              {data.batches.map((b) => (
                <tr key={b.batchId} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{b.batchNumber}</td>
                  <td className="py-2 pr-3 font-mono">{b.itemCode}</td>
                  <td className="py-2 pr-3 tabular-nums">{b.expirationDate ?? 'Sin vencimiento'}</td>
                  <td className="py-2 pr-3">{b.status}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod09Num(b.onHandQty, 2)}</td>
                  <td className="py-2 text-right flex justify-end gap-1">
                    {b.status === 'RELEASED' ? (
                      <button type="button" onClick={() => void changeStatus(b.batchId, 'NOT_ACCESSIBLE')} className={MOD09_BTN_SECONDARY}>
                        <ShieldAlert className="w-3.5 h-3.5" /> Cuarentena
                      </button>
                    ) : (
                      <button type="button" onClick={() => void changeStatus(b.batchId, 'RELEASED')} className={MOD09_BTN_SECONDARY}>
                        <Unlock className="w-3.5 h-3.5" /> Liberar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {data.serials.length > 0 && (
          <div className="pt-3 border-t border-[var(--studio-border)] space-y-2">
            <h3 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
              Números de serie registrados ({data.serials.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[12px]">
              {data.serials.slice(0, 18).map((s) => (
                <div
                  key={s.serialId}
                  className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono font-semibold text-[var(--studio-ink)]">{s.serialNumber}</div>
                    <div className="text-[11px] text-[var(--studio-muted)]">
                      {s.itemCode} · {s.admissionDate}
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)]">
                    {s.status === 'AVAILABLE' ? 'Disponible' : s.status === 'ALLOCATED' ? 'Reservado' : 'Entregado'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {traceRes && (
          <div className="pt-3 border-t border-[var(--studio-border)] space-y-1.5">
            <div className="text-[13px] font-bold text-[var(--studio-ink)]">Libro de Trazabilidad Recall ({traceRes.length} eventos)</div>
            {traceRes.map((t, idx) => (
              <div key={idx} className="text-[12px] text-[var(--studio-body)] flex gap-3">
                <span className="tabular-nums">{String(t.postingDate)}</span>
                <span className="font-bold">{String(t.direction)}</span>
                <span>{getErpDocumentTypeLabel(Number(t.objType))} #{String(t.docNum)}</span>
                <span>Almacén {String(t.warehouseCode)}</span>
                <span className="tabular-nums">Cant: {String(t.quantity)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Mod09MovementsView({
  mode,
  data,
  reload,
}: {
  mode: 'receipt' | 'issue' | 'transfer-req' | 'transfer';
  data: Mod09OverviewPayload;
  reload: () => Promise<void>;
}) {
  const [itemId, setItemId] = useState<number>(data.items[0]?.itemId ?? 0);
  const [whId, setWhId] = useState<number>(data.warehouses[0]?.warehouseId ?? 1);
  const [toWhId, setToWhId] = useState<number>(data.warehouses[1]?.warehouseId ?? data.warehouses[0]?.warehouseId ?? 1);
  const [qty, setQty] = useState<string>('1');
  const [cost, setCost] = useState<string>('50000');
  const [reasonCode, setReasonCode] = useState<string>('MERMA_ROTURA');
  const [postingDate, setPostingDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState<string>('');
  const [batchNumber, setBatchNumber] = useState<string>('');
  const [expirationDate, setExpirationDate] = useState<string>('');
  const [serialNumbersText, setSerialNumbersText] = useState<string>('');
  const [binId, setBinId] = useState<string>('');
  const [toBinId, setToBinId] = useState<string>('');
  const [confirmReady, setConfirmReady] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [receiptEntryMode, setReceiptEntryMode] = useState<'SINGLE' | 'BULK'>('SINGLE');

  const selectedItem = data.items.find((it) => it.itemId === itemId) ?? null;
  const sourceWh = data.warehouses.find((w) => w.warehouseId === whId) ?? null;
  const destWh = data.warehouses.find((w) => w.warehouseId === toWhId) ?? null;
  const sourceBins = data.bins.filter((b) => b.warehouseId === whId && !b.isInactive);
  const destBins = data.bins.filter((b) => b.warehouseId === toWhId && !b.isInactive);
  const itemBatches = data.batches.filter((b) => b.itemId === itemId);

  const actionTitle =
    mode === 'receipt'
      ? 'Recibir Mercancía (Proveedores → Depósito)'
      : mode === 'issue'
        ? 'Ajuste / Pérdida de Stock (Depósito → Merma)'
        : mode === 'transfer'
          ? 'Transferir entre Depósitos (Origen → Destino)'
          : 'Solicitar Traslado entre Depósitos';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQty = Number(qty);
    if (!Number.isFinite(numQty) || numQty <= 0) {
      setErr('Indicá una cantidad mayor a cero.');
      return;
    }
    if (itemId <= 0 || whId <= 0) {
      setErr('Seleccioná un producto y un depósito válidos.');
      return;
    }
    if (
      (mode === 'transfer' || mode === 'transfer-req') &&
      whId === toWhId &&
      !(mode === 'transfer' && binId && toBinId && binId !== toBinId)
    ) {
      setErr(
        mode === 'transfer-req'
          ? 'Para solicitar un traslado elegí un depósito de destino distinto al de origen.'
          : 'Elegí un depósito de destino distinto al de origen (o ubicaciones/bins distintos dentro del mismo depósito).'
      );
      return;
    }
    if (selectedItem?.trackingMethod === 'BATCH' && !batchNumber.trim()) {
      setErr('Este producto requiere control por lote: ingresá el número de lote.');
      return;
    }
    const parsedSerials = serialNumbersText
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (selectedItem?.trackingMethod === 'SERIAL') {
      if (!Number.isInteger(numQty)) {
        setErr('Los productos con control por serie requieren una cantidad entera.');
        return;
      }
      if (parsedSerials.length !== Math.round(numQty)) {
        setErr(
          `Este producto requiere control por serie: ingresá ${Math.round(numQty)} número(s) de serie separados por coma.`
        );
        return;
      }
    }
    if (!confirmReady) {
      setErr(null);
      setConfirmReady(true);
      return;
    }
    try {
      setErr(null);
      const effectiveDate = postingDate || new Date().toISOString().slice(0, 10);
      const cleanRemarks = remarks.trim() || null;
      const allocation: InvAllocationInput = {
        quantity: qty,
        ...(binId ? { binId: Number(binId) } : {}),
        ...(batchNumber.trim()
          ? {
              batchNumber: batchNumber.trim(),
              expirationDate: expirationDate || null,
            }
          : {}),
        ...(selectedItem?.trackingMethod === 'SERIAL' && parsedSerials.length
          ? { serialNumbers: parsedSerials }
          : {}),
      };
      const hasAllocation = Boolean(
        allocation.binId || allocation.batchNumber || allocation.serialNumbers?.length
      );

      if (mode === 'receipt') {
        const res = await mod09FetchJson<{ docNumFormatted: string }>('/api/v1/inventory/goods-receipts', {
          method: 'POST',
          body: JSON.stringify({
            postingDate: effectiveDate,
            reasonCode: 'RECEPCION_MERCADERIA',
            remarks: cleanRemarks,
            lines: [
              {
                itemId,
                warehouseId: whId,
                quantity: qty,
                unitCostLc: cost,
                ...(hasAllocation ? { allocations: [allocation] } : {}),
              },
            ],
          }),
        });
        setMsg(`Recepción ${res.docNumFormatted} registrada con trazabilidad de doble entrada.`);
      } else if (mode === 'issue') {
        const res = await mod09FetchJson<{ docNumFormatted: string }>('/api/v1/inventory/goods-issues', {
          method: 'POST',
          body: JSON.stringify({
            postingDate: effectiveDate,
            reasonCode,
            remarks: cleanRemarks,
            lines: [
              {
                itemId,
                warehouseId: whId,
                quantity: qty,
                ...(hasAllocation ? { allocations: [allocation] } : {}),
              },
            ],
          }),
        });
        setMsg(`Ajuste / pérdida ${res.docNumFormatted} registrado.`);
      } else {
        const endpoint = mode === 'transfer' ? '/api/v1/inventory/stock-transfers' : '/api/v1/inventory/transfer-requests';
        const res = await mod09FetchJson<{ docNumFormatted: string }>(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            postingDate: effectiveDate,
            fromWarehouseId: whId,
            toWarehouseId: toWhId,
            remarks: cleanRemarks,
            lines: [
              {
                itemId,
                quantity: qty,
                ...(binId ? { fromBinId: Number(binId) } : {}),
                ...(toBinId ? { toBinId: Number(toBinId) } : {}),
                ...(batchNumber.trim()
                  ? {
                      batchId: itemBatches.find((b) => b.batchNumber === batchNumber.trim())?.batchId ?? null,
                      batchNumber: batchNumber.trim(),
                      expirationDate: expirationDate || null,
                    }
                  : {}),
                ...(selectedItem?.trackingMethod === 'SERIAL' && parsedSerials.length
                  ? { serialNumbers: parsedSerials }
                  : {}),
              },
            ],
          }),
        });
        setMsg(`Movimiento ${res.docNumFormatted} registrado entre depósitos.`);
      }
      setConfirmReady(false);
      setBatchNumber('');
      setExpirationDate('');
      setSerialNumbersText('');
      setRemarks('');
      await reload();
    } catch (error) {
      setConfirmReady(false);
      setErr(error instanceof Error ? error.message : 'Error en movimiento');
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">{actionTitle}</h2>
          {mode === 'receipt' && (
            <div
              role="tablist"
              aria-label="Modo de recepción de mercancía"
              className="inline-flex rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-1 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={receiptEntryMode === 'SINGLE'}
                onClick={() => setReceiptEntryMode('SINGLE')}
                className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold transition-colors cursor-pointer ${
                  receiptEntryMode === 'SINGLE'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                Carga individual
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={receiptEntryMode === 'BULK'}
                onClick={() => setReceiptEntryMode('BULK')}
                className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold transition-colors cursor-pointer ${
                  receiptEntryMode === 'BULK'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                Carga masiva (Multi-artículo / Multi-lote)
              </button>
            </div>
          )}
        </div>

        {mode === 'receipt' && receiptEntryMode === 'BULK' ? (
          <Mod09BulkReceiptPanel
            items={data.items}
            warehouses={data.warehouses}
            bins={data.bins}
            batches={data.batches}
            onCompleted={async (message) => {
              setMsg(message);
              await reload();
            }}
          />
        ) : (
        <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Producto</label>
            <select
              className={MOD09_INPUT}
              value={itemId}
              onChange={(e) => {
                setItemId(Number(e.target.value));
                setBatchNumber('');
                setExpirationDate('');
                setSerialNumbersText('');
                setConfirmReady(false);
              }}
            >
              {data.items.map((it) => (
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
          </div>
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
              {mode === 'receipt' ? 'Depósito de ingreso' : 'Depósito origen'}
            </label>
            <select
              className={MOD09_INPUT}
              value={whId}
              onChange={(e) => {
                setWhId(Number(e.target.value));
                setBinId('');
                setConfirmReady(false);
              }}
            >
              {data.warehouses.map((w) => (
                <option key={w.warehouseId} value={w.warehouseId}>
                  {w.warehouseCode} — {w.name}
                </option>
              ))}
            </select>
          </div>
          {(mode === 'transfer' || mode === 'transfer-req') && (
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Depósito destino</label>
              <select
                className={MOD09_INPUT}
                value={toWhId}
                onChange={(e) => {
                  setToWhId(Number(e.target.value));
                  setToBinId('');
                  setConfirmReady(false);
                }}
              >
                {data.warehouses.map((w) => (
                  <option key={w.warehouseId} value={w.warehouseId}>
                    {w.warehouseCode} — {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cantidad</label>
            <input type="number" min="0.01" step="any" className={`${MOD09_INPUT} tabular-nums`} value={qty} onChange={(e) => { setQty(e.target.value); setConfirmReady(false); }} />
          </div>
          {mode === 'receipt' && (
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Costo unitario (Gs.)</label>
              <input type="number" min="0" step="1" className={`${MOD09_INPUT} tabular-nums`} value={cost} onChange={(e) => { setCost(e.target.value); setConfirmReady(false); }} />
            </div>
          )}
          {mode === 'issue' && (
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Motivo</label>
              <select className={MOD09_INPUT} value={reasonCode} onChange={(e) => { setReasonCode(e.target.value); setConfirmReady(false); }}>
                <option value="MERMA_ROTURA">Merma o rotura</option>
                <option value="VENCIMIENTO">Producto vencido</option>
                <option value="AJUSTE_INVENTARIO">Diferencia en depósito</option>
                <option value="CONSUMO_INTERNO">Consumo interno</option>
              </select>
            </div>
          )}
          <div className="flex items-end gap-2">
            {confirmReady ? (
              <>
                <button type="button" onClick={() => setConfirmReady(false)} className={MOD09_BTN_SECONDARY}>
                  Editar
                </button>
                <button type="submit" className={MOD09_BTN_PRIMARY}>
                  Confirmar ahora
                </button>
              </>
            ) : (
              <button type="submit" className={MOD09_BTN_PRIMARY}>
                <ArrowLeftRight className="w-4 h-4" /> Registrar
              </button>
            )}
          </div>
        </div>

        {/* Parámetros de trazabilidad (Lote, Serie, Ubicaciones/Bins) y fecha/observación */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2 border-t border-[var(--studio-border)]">
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Fecha contable</label>
            <input
              type="date"
              className={`${MOD09_INPUT} tabular-nums`}
              value={postingDate}
              onChange={(e) => {
                setPostingDate(e.target.value);
                setConfirmReady(false);
              }}
            />
          </div>

          {selectedItem?.trackingMethod === 'BATCH' && (
            <>
              <div>
                <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                  Número de lote *
                </label>
                <input
                  list={`mod09-batches-${itemId}`}
                  className={`${MOD09_INPUT} font-mono`}
                  placeholder="Ej. LOTE-2026-001"
                  value={batchNumber}
                  onChange={(e) => {
                    setBatchNumber(e.target.value);
                    setConfirmReady(false);
                  }}
                  required
                />
                {itemBatches.length > 0 && (
                  <datalist id={`mod09-batches-${itemId}`}>
                    {itemBatches.map((b) => (
                      <option key={b.batchId} value={b.batchNumber}>
                        {b.batchNumber} (Stock: {b.onHandQty})
                      </option>
                    ))}
                  </datalist>
                )}
              </div>
              <div>
                <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
                  Vencimiento de lote (opcional)
                </label>
                <input
                  type="date"
                  className={`${MOD09_INPUT} tabular-nums`}
                  value={expirationDate}
                  onChange={(e) => {
                    setExpirationDate(e.target.value);
                    setConfirmReady(false);
                  }}
                />
              </div>
            </>
          )}

          {selectedItem?.trackingMethod === 'SERIAL' && (
            <div className="md:col-span-2">
              <label className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1">
                Números de serie * ({Math.max(1, Math.round(Number(qty) || 1))} separados por coma)
              </label>
              <input
                className={`${MOD09_INPUT} font-mono`}
                placeholder="Ej. SN-0001, SN-0002"
                value={serialNumbersText}
                onChange={(e) => {
                  setSerialNumbersText(e.target.value);
                  setConfirmReady(false);
                }}
                required
              />
            </div>
          )}

          {(sourceWh?.enableBinLocations || sourceBins.length > 0) && (
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
                {mode === 'receipt' ? 'Ubicación / Bin ingreso' : 'Ubicación / Bin origen'}
              </label>
              <select
                className={MOD09_INPUT}
                value={binId}
                onChange={(e) => {
                  setBinId(e.target.value);
                  setConfirmReady(false);
                }}
              >
                <option value="">Predeterminada del depósito</option>
                {sourceBins.map((b) => (
                  <option key={b.binId} value={b.binId}>
                    {b.binCode}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(mode === 'transfer' || mode === 'transfer-req') &&
            (destWh?.enableBinLocations || destBins.length > 0) && (
              <div>
                <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
                  Ubicación / Bin destino
                </label>
                <select
                  className={MOD09_INPUT}
                  value={toBinId}
                  onChange={(e) => {
                    setToBinId(e.target.value);
                    setConfirmReady(false);
                  }}
                >
                  <option value="">Predeterminada destino</option>
                  {destBins.map((b) => (
                    <option key={b.binId} value={b.binId}>
                      {b.binCode}
                    </option>
                  ))}
                </select>
              </div>
            )}

          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Observaciones (opcional)</label>
            <input
              className={MOD09_INPUT}
              placeholder="Ej. Remisión proveedor #104"
              value={remarks}
              onChange={(e) => {
                setRemarks(e.target.value);
                setConfirmReady(false);
              }}
            />
          </div>
        </div>

        {confirmReady && (
          <p className="text-[12px] font-medium text-[#495F08] dark:text-[#B4D927]">
            Confirmá la operación para impactar stock, trazabilidad de doble entrada y contabilidad.
          </p>
        )}
      </form>
        )}
      </div>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Comprobantes Recientes</h3>
        <ErpResponsiveTable<{
          docEntry: number;
          docNumFormatted: string;
          postingDate: string;
          totalValueLc: string;
        }>
          rows={mode === 'transfer' || mode === 'transfer-req' ? data.transfers : data.adjustments}
          rowKey={(d) => d.docEntry}
          emptyText="Sin comprobantes registrados todavía."
          mobileTitle={(d) => d.docNumFormatted}
          mobileSubtitle={(d) => d.postingDate}
          columns={[
            {
              key: 'doc',
              header: 'Documento',
              hideOnMobile: true,
              cellClassName: 'font-semibold',
              render: (d) => d.docNumFormatted,
            },
            {
              key: 'date',
              header: 'Fecha',
              cellClassName: 'tabular-nums',
              render: (d) => d.postingDate,
            },
            {
              key: 'val',
              header: 'Valor Contable',
              align: 'right',
              cellClassName: 'tabular-nums font-semibold',
              render: (d) => `Gs. ${fmtMod09Num(d.totalValueLc, 0)}`,
            },
          ]}
        />
      </div>
    </div>
  );
}

function Mod09CountingPostingRevalView({
  mode,
  data,
  reload,
}: {
  mode: 'counting' | 'posting' | 'reval';
  data: Mod09OverviewPayload;
  reload: () => Promise<void>;
}) {
  const [itemId, setItemId] = useState<number>(data.items[0]?.itemId ?? 0);
  const [whId, setWhId] = useState<number>(data.warehouses[0]?.warehouseId ?? 0);
  const [val, setVal] = useState<string>('10');
  const [countLines, setCountLines] = useState<
    Array<{ itemId: number; warehouseId: number; binId: string; countedQty: string }>
  >([
    {
      itemId: data.items[0]?.itemId ?? 0,
      warehouseId: data.warehouses[0]?.warehouseId ?? 0,
      binId: '',
      countedQty: '10',
    },
  ]);
  const [freeze, setFreeze] = useState<boolean>(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const firstItemId = data.items[0]?.itemId ?? 0;
    const firstWhId = data.warehouses[0]?.warehouseId ?? 0;
    if (firstItemId > 0 && itemId <= 0) setItemId(firstItemId);
    if (firstWhId > 0 && whId <= 0) setWhId(firstWhId);
    setCountLines((prev) =>
      prev.map((l) => ({
        ...l,
        itemId: l.itemId > 0 ? l.itemId : firstItemId,
        warehouseId: l.warehouseId > 0 ? l.warehouseId : firstWhId,
      }))
    );
  }, [data.items, data.warehouses, itemId, whId]);

  const createCount = async () => {
    try {
      setErr(null);
      const validLines = countLines
        .filter((l) => l.itemId > 0 && l.warehouseId > 0 && Number.isFinite(Number(l.countedQty)) && Number(l.countedQty) >= 0)
        .map((l) => ({
          itemId: l.itemId,
          warehouseId: l.warehouseId,
          ...(l.binId ? { binId: Number(l.binId) } : {}),
          countedQty: l.countedQty,
        }));
      if (!validLines.length) {
        setErr('Agregá al menos una línea de conteo con producto, depósito y cantidad >= 0.');
        return;
      }
      await mod09FetchJson('/api/v1/inventory/countings', {
        method: 'POST',
        body: JSON.stringify({
          countDate: new Date().toISOString().slice(0, 10),
          freezeItems: freeze,
          lines: validLines,
        }),
      });
      setMsg(`Hoja de conteo creada (${validLines.length} línea(s)).`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  const postCounting = async (cntEntry: number) => {
    try {
      setErr(null);
      await mod09FetchJson('/api/v1/inventory/stock-postings', {
        method: 'POST',
        body: JSON.stringify({ countingDocEntry: cntEntry, postingDate: new Date().toISOString().slice(0, 10) }),
      });
      setMsg(`Varianza del conteo #${cntEntry} contabilizada exactamente en stock y Mayor.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error contabilizando varianza');
    }
  };

  const createReval = async () => {
    try {
      setErr(null);
      if (itemId <= 0 || whId <= 0) {
        setErr('Seleccioná un producto y un depósito válidos para revaluar.');
        return;
      }
      await mod09FetchJson('/api/v1/inventory/revaluations', {
        method: 'POST',
        body: JSON.stringify({
          revalType: 'PRICE_CHANGE',
          postingDate: new Date().toISOString().slice(0, 10),
          lines: [{ itemId, warehouseId: whId, newUnitCostLc: val }],
        }),
      });
      setMsg('Revaluación de inventario contabilizada.');
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error en revaluación');
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={err} ok={msg} />
      {mode === 'counting' && (
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          {countLines.map((ln, idx) => {
            const whBins = data.bins.filter((b) => b.warehouseId === ln.warehouseId && !b.isInactive);
            return (
              <div key={idx} className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end">
                <select
                  className={MOD09_INPUT}
                  aria-label={`Producto conteo línea ${idx + 1}`}
                  value={ln.itemId}
                  onChange={(e) => {
                    const next = [...countLines];
                    next[idx] = { ...ln, itemId: Number(e.target.value) };
                    setCountLines(next);
                  }}
                >
                  {data.items.map((it) => (
                    <option key={it.itemId} value={it.itemId}>
                      {it.itemCode} — {it.itemName}
                    </option>
                  ))}
                </select>
                <select
                  className={MOD09_INPUT}
                  aria-label={`Depósito conteo línea ${idx + 1}`}
                  value={ln.warehouseId}
                  onChange={(e) => {
                    const next = [...countLines];
                    next[idx] = { ...ln, warehouseId: Number(e.target.value), binId: '' };
                    setCountLines(next);
                  }}
                >
                  {data.warehouses.map((w) => (
                    <option key={w.warehouseId} value={w.warehouseId}>
                      {w.warehouseCode}
                    </option>
                  ))}
                </select>
                <select
                  className={MOD09_INPUT}
                  aria-label={`Ubicación bin conteo línea ${idx + 1}`}
                  value={ln.binId}
                  onChange={(e) => {
                    const next = [...countLines];
                    next[idx] = { ...ln, binId: e.target.value };
                    setCountLines(next);
                  }}
                >
                  <option value="">Sin ubicación específica</option>
                  {whBins.map((b) => (
                    <option key={b.binId} value={b.binId}>
                      {b.binCode}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className={`${MOD09_INPUT} tabular-nums`}
                  aria-label={`Cantidad contada línea ${idx + 1}`}
                  value={ln.countedQty}
                  onChange={(e) => {
                    const next = [...countLines];
                    next[idx] = { ...ln, countedQty: e.target.value };
                    setCountLines(next);
                  }}
                  placeholder="Cantidad contada"
                />
                {countLines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setCountLines(countLines.filter((_, i) => i !== idx))}
                    className={MOD09_BTN_SECONDARY}
                  >
                    Quitar
                  </button>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--studio-border)]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setCountLines([
                    ...countLines,
                    {
                      itemId: data.items[0]?.itemId ?? 0,
                      warehouseId: data.warehouses[0]?.warehouseId ?? 0,
                      binId: '',
                      countedQty: '0',
                    },
                  ])
                }
                className={MOD09_BTN_SECONDARY}
              >
                + Agregar línea
              </button>
              <label className="flex items-center gap-1 text-[12px]">
                <input type="checkbox" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} />
                <Lock className="w-3 h-3" /> Freeze
              </label>
            </div>
            <button type="button" onClick={() => void createCount()} className={MOD09_BTN_PRIMARY}>
              Crear Conteo
            </button>
          </div>
        </div>
      )}
      {mode === 'reval' && (
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <select aria-label="Artículo a revalorizar" className={MOD09_INPUT} value={itemId} onChange={(e) => setItemId(Number(e.target.value))}>
            {data.items.map((it) => (
              <option key={it.itemId} value={it.itemId}>
                {it.itemCode} — {it.itemName}
              </option>
            ))}
          </select>
          <select aria-label="Depósito de revalorización" className={MOD09_INPUT} value={whId} onChange={(e) => setWhId(Number(e.target.value))}>
            {data.warehouses.map((w) => (
              <option key={w.warehouseId} value={w.warehouseId}>
                {w.warehouseCode}
              </option>
            ))}
          </select>
          <input
            aria-label="Nuevo costo unitario LC"
            className={MOD09_INPUT}
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder="Nuevo costo unitario LC"
          />
          <button type="button" onClick={() => void createReval()} className={MOD09_BTN_PRIMARY}>
            Actualizar Costo Unitario
          </button>
        </div>
      )}

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
          {mode === 'reval' ? 'Historial de Revaluaciones' : 'Conteos y Contabilizaciones'}
        </h3>
        {mode === 'reval'
          ? data.revaluations.map((r) => (
              <div key={r.docEntry} className="text-[12.5px] p-2 rounded border border-[var(--studio-border)] flex justify-between">
                <span>REV-{r.docNum} · {r.revalType}</span>
                <span className="tabular-nums font-bold">{fmtMod09Num(r.totalRevalValueLc, 0)}</span>
              </div>
            ))
          : data.countings.map((c) => (
              <div key={c.docEntry} className="text-[12.5px] p-2.5 rounded border border-[var(--studio-border)] flex items-center justify-between">
                <div>
                  <span className="font-bold">Conteo #{c.docNum}</span> · {c.countDate} · {c.status} · {c.lines.length} líneas
                </div>
                {c.status === 'OPEN' && (
                  <button type="button" onClick={() => void postCounting(c.docEntry)} className={MOD09_BTN_PRIMARY}>
                    Aplicar diferencia al stock
                  </button>
                )}
              </div>
            ))}
      </div>
    </div>
  );
}

function Mod09PricingPickReportsView({
  mode,
  data,
  reload,
}: {
  mode: 'pricing' | 'pick' | 'reports';
  data: Mod09OverviewPayload;
  reload: () => Promise<void>;
}) {
  const [plId, setPlId] = useState<number>(data.priceLists[0]?.priceListId ?? 1);
  const [itemId, setItemId] = useState<number>(data.items[0]?.itemId ?? 0);
  const [price, setPrice] = useState<string>('120000');
  const [resolvedPrice, setResolvedPrice] = useState<ResolvedPriceResult | null>(null);
  const [auditDate, setAuditDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [reportType, setReportType] = useState<'historical-audit' | 'libro-inventario-ley1034'>('historical-audit');
  const [auditReport, setAuditReport] = useState<Record<string, unknown> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadAudit = useCallback(async (dt: string, rType: 'historical-audit' | 'libro-inventario-ley1034') => {
    const res = await mod09FetchJson<Record<string, unknown>>(
      `/api/v1/inventory/reports?type=${rType}&asOfDate=${dt}`
    );
    setAuditReport(res);
  }, []);

  useEffect(() => {
    if (mode === 'reports') void loadAudit(auditDate, reportType);
  }, [mode, auditDate, reportType, loadAudit]);

  if (mode === 'pricing') {
    return (
      <div className="space-y-4">
        <Mod09Notice error={null} ok={msg} />
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <select aria-label="Lista de precios" className={MOD09_INPUT} value={plId} onChange={(e) => setPlId(Number(e.target.value))}>
            {data.priceLists.map((pl) => (
              <option key={pl.priceListId} value={pl.priceListId}>
                {pl.name} (x{pl.factor})
              </option>
            ))}
          </select>
          <select aria-label="Artículo de la lista" className={MOD09_INPUT} value={itemId} onChange={(e) => setItemId(Number(e.target.value))}>
            {data.items.map((it) => (
              <option key={it.itemId} value={it.itemId}>
                {it.itemCode} — {it.itemName}
              </option>
            ))}
          </select>
          <input aria-label="Precio unitario de lista" className={MOD09_INPUT} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Precio" />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await mod09FetchJson('/api/v1/inventory/pricing/item-prices', {
                  method: 'POST',
                  body: JSON.stringify({ priceListId: plId, itemId, price }),
                });
                setMsg('Precio guardado y propagado en cascada a listas derivadas.');
                await reload();
              }}
              className={MOD09_BTN_PRIMARY}
            >
              Guardar y Propagar
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await mod09FetchJson<ResolvedPriceResult>(
                  `/api/v1/inventory/pricing/resolve?itemId=${itemId}&quantity=1`
                );
                setResolvedPrice(res);
              }}
              className={MOD09_BTN_SECONDARY}
            >
              Simular 6 Niveles
            </button>
          </div>
        </div>

        {resolvedPrice && (
          <div className="studio-card rounded-[12px] p-3 border border-[#556D10] text-[13px]">
            Resolución: <strong>{fmtMod09Num(resolvedPrice.netUnitPrice, 0)}</strong> {resolvedPrice.currencyCode} · Nivel:{' '}
            <strong>{resolvedPrice.sourceLevel}</strong> · Descuento: {resolvedPrice.discountPct}% · Bonificado: {resolvedPrice.freeQty}
          </div>
        )}

        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
          <h3 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Listas de Precios Activas</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Lista</th>
                  <th className="py-2 pr-3">Base</th>
                  <th className="py-2 pr-3">Factor</th>
                  <th className="py-2">Redondeo</th>
                </tr>
              </thead>
              <tbody>
                {data.priceLists.map((pl) => (
                  <tr key={pl.priceListId} className="border-b border-[var(--studio-border)]/50">
                    <td className="py-2 pr-3 font-semibold">{pl.name}</td>
                    <td className="py-2 pr-3">{pl.basePriceListId ? `#${pl.basePriceListId}` : 'Lista Base'}</td>
                    <td className="py-2 pr-3 tabular-nums">{pl.factor}</td>
                    <td className="py-2">{pl.roundingMethod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'pick') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <Mod09Notice error={null} ok={msg} />
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Preparación de pedidos</h2>
        {data.pickLists.map((pk) => (
          <div key={pk.pickEntry} className="p-3 rounded border border-[var(--studio-border)] flex flex-wrap justify-between items-center gap-2">
            <div>
              <span className="font-bold">Pick List #{pk.pickEntry}</span> · {pk.pickDate} · {pk.status} · {pk.lines.length} líneas
            </div>
            {pk.status === 'PICKED' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await mod09FetchJson<{ generatedDeliveries: number[] }>(
                    `/api/v1/inventory/pick-lists/${pk.pickEntry}/generate-deliveries`,
                    { method: 'POST', body: JSON.stringify({ postingDate: new Date().toISOString().slice(0, 10) }) }
                  );
                  setMsg(`Entregas generadas: ${res.generatedDeliveries.join(', ')}`);
                  await reload();
                }}
                className={MOD09_BTN_PRIMARY}
              >
                Generar Entregas de Mercadería
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }

  const rows = Array.isArray(auditReport?.rows) ? (auditReport!.rows as Array<Record<string, unknown>>) : [];
  const totalBookVal = String(auditReport?.auditTotalValueLc ?? auditReport?.bookTotalValueLc ?? 0);
  const totalGlVal = String(auditReport?.glAccountBalanceLc ?? auditReport?.glInventoryBalanceLc ?? 0);

  const exportCsv = () => {
    const header =
      reportType === 'libro-inventario-ley1034'
        ? ['Codigo', 'Descripcion', 'NCM', 'SIFEN_UoM', 'UoM', 'Valuacion', 'Almacen', 'Cantidad', 'Costo_Unit_PYG', 'Valor_Total_PYG']
        : ['Codigo', 'Descripcion', 'Almacen', 'Stock_Historico', 'Valor_Historico_PYG'];
    const csvRows = rows.map((r) =>
      reportType === 'libro-inventario-ley1034'
        ? [
            String(r.item_code ?? ''),
            String(r.item_name ?? '').replace(/"/g, '""'),
            String(r.ncm_code ?? ''),
            String(r.sifen_uom_code ?? '77'),
            String(r.uom_code ?? 'UN'),
            String(r.valuation_method ?? ''),
            String(r.warehouse_code ?? ''),
            String(r.qty_as_of ?? '0'),
            String(r.unit_cost_lc ?? '0'),
            String(r.value_as_of_lc ?? '0'),
          ]
        : [
            String(r.item_code ?? ''),
            String(r.item_name ?? '').replace(/"/g, '""'),
            String(r.warehouse_code ?? ''),
            String(r.qty_as_of ?? '0'),
            String(r.value_as_of_lc ?? '0'),
          ]
    );
    const csv = '\uFEFF' + [header, ...csvRows].map((row) => row.map((v) => `"${v}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${reportType}-${auditDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3 overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Auditoría de inventario</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setReportType('historical-audit')}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
              reportType === 'historical-audit'
                ? 'bg-[#6E8B14] text-white border-[#6E8B14]'
                : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            Auditoría Histórica Stock vs Contabilidad
          </button>
          <button
            type="button"
            onClick={() => setReportType('libro-inventario-ley1034')}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
              reportType === 'libro-inventario-ley1034'
                ? 'bg-[#6E8B14] text-white border-[#6E8B14]'
                : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            Libro de Inventario Ley N.° 1.034/83
          </button>
          <input
            type="date"
            aria-label="Fecha de corte del informe de inventario"
            className="px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] text-[16px] sm:text-[13px] tabular-nums"
            value={auditDate}
            onChange={(e) => setAuditDate(e.target.value)}
          />
          <button type="button" onClick={exportCsv} className={MOD09_BTN_SECONDARY}>
            Exportar CSV
          </button>
        </div>
      </div>
      {Boolean(auditReport?.legalBasis) && (
        <div className="text-[12px] text-[var(--studio-muted)]">
          {String(auditReport?.legalBasis)}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
        <div className="p-3 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
          Valor Stock a Fecha: <strong className="tabular-nums">{fmtMod09Num(totalBookVal, 0)}</strong>
        </div>
        <div className="p-3 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
          Saldo Mayor Contable de Inventario: <strong className="tabular-nums">{fmtMod09Num(totalGlVal, 0)}</strong>
        </div>
        <div className="p-3 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
          Diferencia Reconciliación: <strong className="tabular-nums">{fmtMod09Num(String(auditReport?.reconciliationDiffLc ?? 0), 2)}</strong>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Artículo</th>
              {reportType === 'libro-inventario-ley1034' && <th className="py-2 pr-3">NCM / SIFEN</th>}
              <th className="py-2 pr-3">Almacén</th>
              <th className="py-2 pr-3 text-right">Stock Histórico</th>
              {reportType === 'libro-inventario-ley1034' && <th className="py-2 pr-3 text-right">Costo Unit. LC</th>}
              <th className="py-2 text-right">Valor Histórico LC</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">{String(r.item_code)} — {String(r.item_name)}</td>
                {reportType === 'libro-inventario-ley1034' && (
                  <td className="py-2 pr-3 font-mono text-[11.5px]">
                    {r.ncm_code ? String(r.ncm_code) : '-'} · {String(r.uom_code ?? 'UN')} ({String(r.sifen_uom_code ?? '77')})
                  </td>
                )}
                <td className="py-2 pr-3">{String(r.warehouse_code)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{fmtMod09Num(String(r.qty_as_of), 2)}</td>
                {reportType === 'libro-inventario-ley1034' && (
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod09Num(String(r.unit_cost_lc ?? 0), 2)}</td>
                )}
                <td className="py-2 text-right tabular-nums">{fmtMod09Num(String(r.value_as_of_lc), 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ErpInventoryModule09Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');
  const { data, loading, err, reload } = useMod09Overview();

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Productos, depósitos, lotes, movimientos y listas de precios."
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            <Mod09SubNav pathname={clean} />
          </div>
          <Link
            href="/docs/guides/inventario-paso-a-paso"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#6E8B14]" />
            <span>Guía paso a paso</span>
          </Link>
        </div>
      </ErpModuleHeader>

      {err && <Mod09Notice error={err} ok={null} />}

      {clean === '/erp/inventory/remisiones' ? (
        <Mod09ParaguayRemisionesView data={data} reload={reload} loading={loading} />
      ) : !data ? (
        <div className="studio-card rounded-[14px] p-6 text-[13px] text-[var(--studio-muted)] border border-[var(--studio-border)]">
          {loading ? 'Cargando datos de Inventario y WMS...' : 'No se pudieron cargar los datos de Inventario.'}
        </div>
      ) : clean === '/erp/inventory/items' ? (
        <Mod09PgItemPanel data={data} reload={reload} />
      ) : clean === '/erp/inventory' ? (
        <Mod09HubView data={data} reload={reload} />
      ) : clean === '/erp/inventory/warehouses-bins' ? (
        <Mod09WarehousesBinsView data={data} reload={reload} />
      ) : clean === '/erp/inventory/batches-serials' ? (
        <Mod09BatchesSerialsView data={data} reload={reload} />
      ) : clean === '/erp/inventory/goods-receipts' ? (
        <Mod09MovementsView mode="receipt" data={data} reload={reload} />
      ) : clean === '/erp/inventory/goods-issues' ? (
        <Mod09MovementsView mode="issue" data={data} reload={reload} />
      ) : clean === '/erp/inventory/transfer-requests' ? (
        <Mod09MovementsView mode="transfer-req" data={data} reload={reload} />
      ) : clean === '/erp/inventory/stock-transfers' ? (
        <Mod09MovementsView mode="transfer" data={data} reload={reload} />
      ) : clean === '/erp/inventory/countings' ? (
        <Mod09CountingPostingRevalView mode="counting" data={data} reload={reload} />
      ) : clean === '/erp/inventory/stock-postings' ? (
        <Mod09CountingPostingRevalView mode="posting" data={data} reload={reload} />
      ) : clean === '/erp/inventory/revaluations' ? (
        <Mod09CountingPostingRevalView mode="reval" data={data} reload={reload} />
      ) : clean === '/erp/inventory/pricing' ? (
        <Mod09PricingPickReportsView mode="pricing" data={data} reload={reload} />
      ) : clean === '/erp/inventory/pick-pack' ? (
        <Mod09PricingPickReportsView mode="pick" data={data} reload={reload} />
      ) : (
        <Mod09PricingPickReportsView mode="reports" data={data} reload={reload} />
      )}
    </div>
  );
}
