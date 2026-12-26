'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  Eye,
  ImagePlus,
  Lock,
  Package,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import type {
  InvBatchDto,
  InvBinLocationDto,
  InvItemDto,
  InvItemGroupDto,
  InvPickListDto,
  InvPyRemisionNoteDto,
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
  kpis: {
    totalItems: number;
    totalWarehouses: number;
    totalStockValueLc: string;
    quarantineBatches: number;
    openPickLists: number;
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
        `Catálogo Paraguay 2026 sincronizado: ${res.uomsSeeded} UoM SIFEN, ${res.itemGroupsSeeded} grupos, ${res.warehousesSeeded} almacenes, ${res.priceListsSeeded} listas PYG.`
      );
      await reload();
    } catch (e) {
      setBootErr(e instanceof Error ? e.message : 'Error inicializando catálogo base.');
    } finally {
      setBootstrapping(false);
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={bootErr} ok={bootMsg} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Valor Inventario en Libros</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod09Num(data.kpis.totalStockValueLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">
            {data.kpis.totalItems} artículos en {data.kpis.totalWarehouses} almacenes
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Lotes en Cuarentena</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            {data.kpis.quarantineBatches}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">Estado NOT_ACCESSIBLE bloqueado para entrega</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Pick Lists Abiertos</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            {data.kpis.openPickLists}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">Gestor de Preparación y Empaque</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Accesos Rápidos</div>
          <div className="flex flex-wrap gap-2">
            <Link href="/erp/inventory/goods-receipts" className={MOD09_BTN_PRIMARY}>
              Entrada (59)
            </Link>
            <Link href="/erp/inventory/remisiones" className={MOD09_BTN_SECONDARY}>
              Remisiones NRE
            </Link>
            <button
              type="button"
              onClick={() => void runPyBootstrap()}
              disabled={bootstrapping}
              className={MOD09_BTN_SECONDARY}
            >
              {bootstrapping ? 'Inicializando...' : 'Catálogo Base PY 2026'}
            </button>
          </div>
        </div>
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Existencias por Artículo y Almacén</h2>
          <button type="button" onClick={() => void reload()} className={MOD09_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Artículo</th>
                <th className="py-2 pr-3">Almacén</th>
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
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod09Num(s.avgUnitCostLc, 0)}</td>
                  <td className="py-2 text-right tabular-nums font-bold">{fmtMod09Num(s.stockValueLc, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Mod09PgItemPanel({ data, reload }: { data: Mod09OverviewPayload; reload: () => Promise<void> }) {
  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [description, setDescription] = useState('');
  const [salesPriceLc, setSalesPriceLc] = useState('');
  const [valMethod, setValMethod] = useState<'MOVING_AVERAGE' | 'FIFO'>('MOVING_AVERAGE');
  const [trkMethod, setTrkMethod] = useState<'NONE' | 'BATCH' | 'SERIAL'>('NONE');
  const [ncmCode, setNcmCode] = useState('');
  const [sifenUomCode, setSifenUomCode] = useState('77');
  const [defaultTaxCode, setDefaultTaxCode] = useState('IVA10');
  const [barcode, setBarcode] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [activeDetailItemId, setActiveDetailItemId] = useState<number | null>(null);
  const [scanCode, setScanCode] = useState('');
  const [scanResult, setScanResult] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const created = await mod09FetchJson<InvItemDto>('/api/v1/inventory/items', {
        method: 'POST',
        body: JSON.stringify({
          itemCode,
          itemName,
          brand: brand.trim() || null,
          model: model.trim() || null,
          description: description.trim() || null,
          salesPriceLc: salesPriceLc.trim() ? Number(salesPriceLc) : null,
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
      setMsg(`Artículo ${created.itemCode} guardado correctamente (#${created.itemId}).`);
      setItemCode('');
      setItemName('');
      setBrand('');
      setModel('');
      setDescription('');
      setSalesPriceLc('');
      setNcmCode('');
      setBarcode('');
      setPendingFile(null);
      await reload();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Error creando artículo');
    }
  };

  const lookup = async () => {
    if (!scanCode.trim()) return;
    try {
      setErr(null);
      const res = await mod09FetchJson<{ item: InvItemDto; uomCode: string; resolvedPrice: ResolvedPriceResult }>(
        `/api/v1/inventory/lookup-barcode/${encodeURIComponent(scanCode.trim())}`
      );
      setScanResult(`${res.item.itemCode} — ${res.item.itemName} (${res.uomCode}) · Precio: ${fmtMod09Num(res.resolvedPrice.netUnitPrice, 0)}`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Código no encontrado');
      setScanResult(null);
    }
  };

  return (
    <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Maestro de Artículos y Códigos de Barras</h2>
      <Mod09Notice error={err} ok={msg} />
      <form onSubmit={create} className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <input className={MOD09_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} placeholder="Código Ej. SKU-101" aria-label="Código artículo" required />
        <input className={MOD09_INPUT} value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Nombre del artículo" aria-label="Nombre del artículo" required />
        <input className={MOD09_INPUT} value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Marca (opcional)" aria-label="Marca" />
        <input className={MOD09_INPUT} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Modelo (opcional)" aria-label="Modelo" />
        <select className={MOD09_INPUT} value={valMethod} onChange={(e) => setValMethod(e.target.value as 'MOVING_AVERAGE' | 'FIFO')} aria-label="Método de valuación">
          <option value="MOVING_AVERAGE">Promedio Ponderado</option>
          <option value="FIFO">FIFO Capas</option>
        </select>
        <select className={MOD09_INPUT} value={trkMethod} onChange={(e) => setTrkMethod(e.target.value as 'NONE' | 'BATCH' | 'SERIAL')} aria-label="Tipo de seguimiento">
          <option value="NONE">Sin Seguimiento</option>
          <option value="BATCH">Por Lotes</option>
          <option value="SERIAL">Por Serie</option>
        </select>
        <input className={`${MOD09_INPUT} font-mono`} value={ncmCode} onChange={(e) => setNcmCode(e.target.value)} placeholder="NCM 8 díg. (ej. 84713019)" aria-label="Partida Arancelaria NCM" />
        <select className={MOD09_INPUT} value={sifenUomCode} onChange={(e) => setSifenUomCode(e.target.value)} aria-label="Unidad de Medida SIFEN">
          {PY_SIFEN_UNITS_2026.map((u) => (
            <option key={u.sifenCode} value={u.sifenCode}>
              {u.sifenCode} — {u.name} ({u.symbol})
            </option>
          ))}
        </select>
        <select className={MOD09_INPUT} value={defaultTaxCode} onChange={(e) => setDefaultTaxCode(e.target.value)} aria-label="IVA por defecto">
          <option value="IVA10">IVA 10%</option>
          <option value="IVA5">IVA 5%</option>
          <option value="EXENTA">Exenta IVA</option>
        </select>
        <input type="number" min="0" step="100" className={`${MOD09_INPUT} tabular-nums`} value={salesPriceLc} onChange={(e) => setSalesPriceLc(e.target.value)} placeholder="Precio venta Gs." aria-label="Precio venta en guaraníes" />
        <input className={MOD09_INPUT} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Especificaciones o descripción breve" aria-label="Descripción técnica" />
        <div className="flex gap-2">
          <input className={MOD09_INPUT} value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="EAN/Barcode" aria-label="Código de barras" />
        </div>
        <div className="md:col-span-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-[9px] studio-elevated border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer hover:border-[#6E8B14]">
            <ImagePlus className="w-4 h-4 text-[#6E8B14]" />
            <span>{pendingFile ? `Foto: ${pendingFile.name}` : 'Adjuntar foto inicial (opcional)'}</span>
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
            <PlusCircle className="w-4 h-4" /> Guardar artículo
          </button>
        </div>
      </form>

      <div className="flex flex-wrap gap-2 items-center pt-2 border-t border-[var(--studio-border)]">
        <input
          className="px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] w-64"
          value={scanCode}
          onChange={(e) => setScanCode(e.target.value)}
          placeholder="Buscar por código de barras..."
        />
        <button type="button" onClick={() => void lookup()} className={MOD09_BTN_SECONDARY}>
          <Search className="w-3.5 h-3.5" /> Validar Barcode
        </button>
        {scanResult && <span className="text-[12.5px] font-semibold text-[#556D10]">{scanResult}</span>}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Imagen</th>
              <th className="py-2 pr-3">Código</th>
              <th className="py-2 pr-3">Descripción</th>
              <th className="py-2 pr-3">NCM / SIFEN</th>
              <th className="py-2 pr-3">IVA</th>
              <th className="py-2 pr-3">Valuación</th>
              <th className="py-2 pr-3">Tracking</th>
              <th className="py-2 pr-3 text-right">Precio Venta</th>
              <th className="py-2 pr-3 text-right">Stock Total</th>
              <th className="py-2 text-right">Ficha</th>
            </tr>
          </thead>
          <tbody>
            {data.items.slice(0, 20).map((it) => (
              <tr key={it.itemId} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3">
                  {it.imageUrl ? (
                    <img
                      src={it.imageUrl}
                      alt={it.itemName}
                      className="w-10 h-10 rounded-[8px] object-cover border border-[var(--studio-border)] bg-[var(--studio-surface)]"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center text-[var(--studio-muted)]">
                      <Package className="w-4 h-4" />
                    </div>
                  )}
                </td>
                <td className="py-2 pr-3 font-mono">{it.itemCode}</td>
                <td className="py-2 pr-3">
                  <div className="font-semibold text-[var(--studio-ink)]">{it.itemName}</div>
                  {(it.brand || it.model) && (
                    <div className="text-[11px] text-[var(--studio-muted)]">
                      {[it.brand, it.model].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </td>
                <td className="py-2 pr-3 font-mono text-[11.5px]">
                  {it.ncmCode ?? '-'} · UoM {it.sifenUomCode}
                </td>
                <td className="py-2 pr-3">{it.defaultTaxCode}</td>
                <td className="py-2 pr-3">{it.valuationMethod}</td>
                <td className="py-2 pr-3">{it.trackingMethod}</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {it.salesPriceLc ? `Gs. ${fmtMod09Num(it.salesPriceLc, 0)}` : '—'}
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">{fmtMod09Num(it.totalInStockQty, 2)}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => setActiveDetailItemId(it.itemId)}
                    className={MOD09_BTN_SECONDARY}
                    aria-label={`Ver ficha técnica de ${it.itemName}`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ver ficha</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Mod09ItemDetailDrawer
        itemId={activeDetailItemId}
        onClose={() => setActiveDetailItemId(null)}
        onUpdated={reload}
      />
    </section>
  );
}

function Mod09WarehousesBinsView({ data, reload }: { data: Mod09OverviewPayload; reload: () => Promise<void> }) {
  const [whId, setWhId] = useState<number>(data.warehouses[0]?.warehouseId ?? 1);
  const [pasillos, setPasillos] = useState<string>('A01,A02');
  const [estantes, setEstantes] = useState<string>('R01,R02');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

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
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Almacenes y Generador de Ubicaciones 4 Niveles</h2>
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
          <select className={MOD09_INPUT} value={whId} onChange={(e) => setWhId(Number(e.target.value))}>
            {data.warehouses.map((w) => (
              <option key={w.warehouseId} value={w.warehouseId}>
                {w.warehouseCode} — {w.name}
              </option>
            ))}
          </select>
          <input className={MOD09_INPUT} value={pasillos} onChange={(e) => setPasillos(e.target.value)} placeholder="Nivel 1 (A01,A02)" />
          <input className={MOD09_INPUT} value={estantes} onChange={(e) => setEstantes(e.target.value)} placeholder="Nivel 2 (R01,R02)" />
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
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Control de Lotes (10000044), Cuarentena FEFO y Trazabilidad Recall</h2>
          <div className="flex gap-2">
            <input
              className="px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px]"
              value={traceQ}
              onChange={(e) => setTraceQ(e.target.value)}
              placeholder="Nro. Lote para Recall..."
            />
            <button type="button" onClick={() => void runTrace()} className={MOD09_BTN_PRIMARY}>
              Rastrear Recall
            </button>
          </div>
        </div>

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
  const [qty, setQty] = useState<string>('10');
  const [cost, setCost] = useState<string>('50000');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const today = new Date().toISOString().slice(0, 10);
      if (mode === 'receipt') {
        const res = await mod09FetchJson<{ docNumFormatted: string }>('/api/v1/inventory/goods-receipts', {
          method: 'POST',
          body: JSON.stringify({ postingDate: today, lines: [{ itemId, warehouseId: whId, quantity: qty, unitCostLc: cost }] }),
        });
        setMsg(`Entrada ${res.docNumFormatted} contabilizada.`);
      } else if (mode === 'issue') {
        const res = await mod09FetchJson<{ docNumFormatted: string }>('/api/v1/inventory/goods-issues', {
          method: 'POST',
          body: JSON.stringify({ postingDate: today, lines: [{ itemId, warehouseId: whId, quantity: qty }] }),
        });
        setMsg(`Salida ${res.docNumFormatted} contabilizada.`);
      } else {
        const endpoint = mode === 'transfer' ? '/api/v1/inventory/stock-transfers' : '/api/v1/inventory/transfer-requests';
        const res = await mod09FetchJson<{ docNumFormatted: string }>(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            postingDate: today,
            fromWarehouseId: whId,
            toWarehouseId: toWhId,
            lines: [{ itemId, quantity: qty }],
          }),
        });
        setMsg(`Documento ${res.docNumFormatted} creado.`);
      }
      await reload();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Error en movimiento');
    }
  };

  return (
    <div className="space-y-4">
      <Mod09Notice error={err} ok={msg} />
      <form onSubmit={submit} className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-5 gap-3">
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Artículo</label>
          <select className={MOD09_INPUT} value={itemId} onChange={(e) => setItemId(Number(e.target.value))}>
            {data.items.map((it) => (
              <option key={it.itemId} value={it.itemId}>
                {it.itemCode} — {it.itemName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
            {mode === 'transfer' || mode === 'transfer-req' ? 'Almacén Origen' : 'Almacén'}
          </label>
          <select className={MOD09_INPUT} value={whId} onChange={(e) => setWhId(Number(e.target.value))}>
            {data.warehouses.map((w) => (
              <option key={w.warehouseId} value={w.warehouseId}>
                {w.warehouseCode}
              </option>
            ))}
          </select>
        </div>
        {(mode === 'transfer' || mode === 'transfer-req') && (
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Almacén Destino</label>
            <select className={MOD09_INPUT} value={toWhId} onChange={(e) => setToWhId(Number(e.target.value))}>
              {data.warehouses.map((w) => (
                <option key={w.warehouseId} value={w.warehouseId}>
                  {w.warehouseCode}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cantidad</label>
          <input className={MOD09_INPUT} value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        {mode === 'receipt' && (
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Costo Unitario</label>
            <input className={MOD09_INPUT} value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
        )}
        <div className="flex items-end">
          <button type="submit" className={MOD09_BTN_PRIMARY}>
            <ArrowLeftRight className="w-4 h-4" /> Ejecutar
          </button>
        </div>
      </form>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Documentos Recientes</h3>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Documento</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 text-right">Valor Contable</th>
            </tr>
          </thead>
          <tbody>
            {(mode === 'transfer' || mode === 'transfer-req' ? data.transfers : data.adjustments).map((d) => (
              <tr key={d.docEntry} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">{d.docNumFormatted}</td>
                <td className="py-2 pr-3 tabular-nums">{d.postingDate}</td>
                <td className="py-2 text-right tabular-nums">{fmtMod09Num(d.totalValueLc, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
  const [whId, setWhId] = useState<number>(data.warehouses[0]?.warehouseId ?? 1);
  const [val, setVal] = useState<string>('10');
  const [freeze, setFreeze] = useState<boolean>(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const createCount = async () => {
    try {
      setErr(null);
      await mod09FetchJson('/api/v1/inventory/countings', {
        method: 'POST',
        body: JSON.stringify({
          countDate: new Date().toISOString().slice(0, 10),
          freezeItems: freeze,
          lines: [{ itemId, warehouseId: whId, countedQty: val }],
        }),
      });
      setMsg('Hoja de conteo creada.');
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
      {mode !== 'posting' && (
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <select className={MOD09_INPUT} value={itemId} onChange={(e) => setItemId(Number(e.target.value))}>
            {data.items.map((it) => (
              <option key={it.itemId} value={it.itemId}>
                {it.itemCode} — {it.itemName}
              </option>
            ))}
          </select>
          <select className={MOD09_INPUT} value={whId} onChange={(e) => setWhId(Number(e.target.value))}>
            {data.warehouses.map((w) => (
              <option key={w.warehouseId} value={w.warehouseId}>
                {w.warehouseCode}
              </option>
            ))}
          </select>
          <input
            className={MOD09_INPUT}
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder={mode === 'counting' ? 'Cantidad contada' : 'Nuevo costo unitario LC'}
          />
          {mode === 'counting' ? (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[12px]">
                <input type="checkbox" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} />
                <Lock className="w-3 h-3" /> Freeze
              </label>
              <button type="button" onClick={() => void createCount()} className={MOD09_BTN_PRIMARY}>
                Crear Conteo
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => void createReval()} className={MOD09_BTN_PRIMARY}>
              Revaluar Costo (162)
            </button>
          )}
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
                    Contabilizar Stock (10000071)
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
          <select className={MOD09_INPUT} value={plId} onChange={(e) => setPlId(Number(e.target.value))}>
            {data.priceLists.map((pl) => (
              <option key={pl.priceListId} value={pl.priceListId}>
                {pl.name} (x{pl.factor})
              </option>
            ))}
          </select>
          <select className={MOD09_INPUT} value={itemId} onChange={(e) => setItemId(Number(e.target.value))}>
            {data.items.map((it) => (
              <option key={it.itemId} value={it.itemId}>
                {it.itemCode} — {it.itemName}
              </option>
            ))}
          </select>
          <input className={MOD09_INPUT} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Precio" />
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
    );
  }

  if (mode === 'pick') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <Mod09Notice error={null} ok={msg} />
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Gestor de Preparación y Empaque</h2>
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
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Informe de Auditoría Histórica de Stock Reconciliado a GL</h2>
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
            Auditoría Histórica Stock vs GL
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
            className="px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] text-[13px] tabular-nums"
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
          Saldo Mayor GL Inventario: <strong className="tabular-nums">{fmtMod09Num(totalGlVal, 0)}</strong>
        </div>
        <div className="p-3 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)]">
          Diferencia Reconciliación: <strong className="tabular-nums">{fmtMod09Num(String(auditReport?.reconciliationDiffLc ?? 0), 2)}</strong>
        </div>
      </div>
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
        subtitle={resolved.module.summary}
      >
        <Mod09SubNav pathname={clean} />
      </ErpModuleHeader>

      {err && <Mod09Notice error={err} ok={null} />}

      {clean === '/erp/inventory/remisiones' ? (
        <Mod09ParaguayRemisionesView data={data} reload={reload} loading={loading} />
      ) : loading || !data ? (
        <div className="studio-card rounded-[14px] p-6 text-[13px] text-[var(--studio-muted)] border border-[var(--studio-border)]">
          Cargando datos de Inventario y WMS...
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
