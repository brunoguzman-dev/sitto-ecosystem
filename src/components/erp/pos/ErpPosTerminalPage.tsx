'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Keyboard,
  Layers,
  LayoutGrid,
  List,
  Minus,
  Moon,
  Package,
  PackagePlus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Split,
  Sun,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import { ErpPrintableDocumentModal } from '@/components/erp/core';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import type {
  InvBatchDto,
  InvBinLocationDto,
  InvItemDto,
  InvUomDto,
  InvWarehouseDto,
} from '@/modules/inventory/mod09-shared';
import type { SalesDocHeaderSummaryDto, SlsPosSessionDto } from '@/modules/sales/mod05-shared';
import {
  buildPosThermalTicket80mmText,
  computeMixedPaymentSettlement,
  computePosCartTotals,
  computePosCashReport,
  type PosCartLine,
  type PosCartTotals,
  type PosCashMovementDto,
  type PosCashMovementType,
} from '@/modules/sales/pos-agile-domain';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { PosGoodsReceiptModal } from './PosGoodsReceiptModal';
import { printPosThermalTicket80mm } from './pos-print-80mm';

interface OverviewBatchStockRow {
  batchId: number;
  itemId: number;
  warehouseId: number;
  warehouseCode: string;
  batchNumber: string;
  expirationDate: string | null;
  status: string;
  onHandQty: string;
}

interface OverviewWarehouseStockRow {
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
}

interface OverviewUomGroupRow {
  uomGroupId: number;
  code: string;
  name: string;
  baseUomId: number;
  lines: Array<Record<string, unknown>>;
}

interface OverviewItemPriceRow {
  priceListId: number;
  itemId: number;
  itemCode: string;
  uomId: number;
  uomCode: string;
  price: string;
}

interface InventoryOverviewResponse {
  uoms?: InvUomDto[];
  uomGroups?: OverviewUomGroupRow[];
  items?: InvItemDto[];
  warehouses?: InvWarehouseDto[];
  bins?: InvBinLocationDto[];
  warehouseStock?: OverviewWarehouseStockRow[];
  batches?: InvBatchDto[];
  batchStock?: OverviewBatchStockRow[];
  itemPrices?: OverviewItemPriceRow[];
}

interface PosUomFormatOption {
  uomId: number | null;
  uomCode: string;
  uomName: string;
  factor: number;
  unitPriceGrossPyg: number;
}

interface PosBatchOption {
  batchId: number;
  batchNumber: string;
  expirationDate: string | null;
  status: string;
  onHandQty: number;
}

interface PosCatalogProduct {
  itemId: string;
  numericItemId: number;
  code: string;
  barcode: string;
  name: string;
  brand?: string | null;
  imageUrl?: string | null;
  category: string;
  basePriceGrossPyg: number;
  unitPriceGrossPyg: number;
  vatRate: 0 | 5 | 10;
  trackingMethod: 'NONE' | 'BATCH' | 'SERIAL';
  stockByWarehouse: Record<number, number>;
  totalStock: number;
  formats: PosUomFormatOption[];
  defaultFormat: PosUomFormatOption;
  batchesByWarehouse: Record<number, PosBatchOption[]>;
  allBatches: PosBatchOption[];
}

const CATALOG_PAGE_SIZE = 24;

const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/45';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/60 text-[var(--studio-ink)] text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40';
const INPUT_CLS =
  'w-full min-h-[42px] px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13.5px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]';
const SELECT_COMPACT_CLS =
  'min-h-[32px] px-2 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';
const CARD_CLS =
  'rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)]';

function fmtGs(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return 'Gs. 0';
  return `Gs. ${Math.round(n).toLocaleString('es-PY')}`;
}

function fmtQty(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2);
}

function makeLineKey(
  itemId: string,
  uomCode?: string | null,
  batchNumber?: string | null
): string {
  return `${itemId}::${(uomCode || 'UN').trim().toUpperCase()}::${(batchNumber || 'AUTO').trim()}`;
}

type ActiveModal =
  | null
  | 'OPEN_SESSION'
  | 'PAYMENT'
  | 'TICKET'
  | 'MOVEMENT'
  | 'REPORT_X'
  | 'REPORT_Z'
  | 'MOBILE_TICKET'
  | 'GOODS_RECEIPT';

export function ErpPosTerminalPage() {
  const { temaVisual, setTemaVisual, sesionAuthActiva } = useSittoOpsStore();
  const isDark = temaVisual === 'OSCURO';

  const [session, setSession] = useState<SlsPosSessionDto | null>(null);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [movements, setMovements] = useState<PosCashMovementDto[]>([]);
  const [products, setProducts] = useState<PosCatalogProduct[]>([]);
  const [warehouses, setWarehouses] = useState<InvWarehouseDto[]>([]);
  const [activeWarehouseId, setActiveWarehouseId] = useState<number | null>(null);
  const [rawItems, setRawItems] = useState<InvItemDto[]>([]);
  const [rawBins, setRawBins] = useState<InvBinLocationDto[]>([]);
  const [rawBatches, setRawBatches] = useState<InvBatchDto[]>([]);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [catalogView, setCatalogView] = useState<'GRID' | 'LIST'>('GRID');
  const userPickedViewRef = useRef(false);
  const [catalogPage, setCatalogPage] = useState(0);
  const [activeCatalogIdx, setActiveCatalogIdx] = useState(0);
  const [selectedLineKey, setSelectedLineKey] = useState<string | null>(null);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [autoPrint80mm, setAutoPrint80mm] = useState(true);

  const [printA4Open, setPrintA4Open] = useState(false);
  const [lastSaleDoc, setLastSaleDoc] = useState<{
    invoice: SalesDocHeaderSummaryDto;
    receiptNumber: string;
    voucherNumber: string;
    lines: PosCartLine[];
    totals: PosCartTotals;
    customerLabel: string;
    customerDoc: string | null;
  } | null>(null);
  const [accessState, setAccessState] = useState<{
    checked: boolean;
    account: { handle: string; fullName: string; email: string } | null;
    entitlements: SittoProductEntitlementsDto | null;
    latestRequest: ErpAccessRequestDto | null;
  }>({ checked: false, account: null, entitlements: null, latestRequest: null });

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('Todos');
  const [customerLabel, setCustomerLabel] = useState('Consumidor Final / Innominado');
  const [customerDoc, setCustomerDoc] = useState('');
  const [cart, setCart] = useState<PosCartLine[]>([]);

  const [modal, setModal] = useState<ActiveModal>(null);
  const [busy, setBusy] = useState(false);
  const [ticketText, setTicketText] = useState('');
  const [lastTicketTitle, setLastTicketTitle] = useState('Ticket PDV 80mm');
  const [localVoucherSeq, setLocalVoucherSeq] = useState(125);

  // Abrir turno
  const [openRegister, setOpenRegister] = useState('CAJA-001');
  const [openCashier, setOpenCashier] = useState(sesionAuthActiva?.nombre ?? 'Cajero Principal');
  const [openFloat, setOpenFloat] = useState('300000');

  // Cobro mixto
  const [payCash, setPayCash] = useState('');
  const [paySipap, setPaySipap] = useState('');
  const [payCard, setPayCard] = useState('');
  const [payCheck, setPayCheck] = useState('');

  // Sangría / Ingreso
  const [movType, setMovType] = useState<PosCashMovementType>('CASH_OUT');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');

  // Corte Z
  const [countedCash, setCountedCash] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const quickMenuRef = useRef<HTMLDivElement>(null);
  const catalogRowRefs = useRef<Array<HTMLDivElement | HTMLButtonElement | null>>([]);
  const cartSelectRefs = useRef<Record<string, HTMLSelectElement | null>>({});

  const posCategories = useMemo(() => {
    const uniq = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    return ['Todos', ...uniq];
  }, [products]);

  const loadPosAccessAndData = useCallback(async () => {
    setLoadError(null);
    setRefreshingCatalog(true);
    try {
      const accessRes = await fetch('/api/v1/iam/id/erp-access-request', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (accessRes.ok) {
        const accessData = (await accessRes.json()) as {
          account?: { handle: string; fullName: string; email: string };
          entitlements?: SittoProductEntitlementsDto;
          latestRequest?: ErpAccessRequestDto | null;
        };
        setAccessState({
          checked: true,
          account: accessData.account ?? null,
          entitlements: accessData.entitlements ?? null,
          latestRequest: accessData.latestRequest ?? null,
        });
        if (accessData.entitlements && !accessData.entitlements.erpAccess) {
          return;
        }
      } else {
        setAccessState((prev) => ({ ...prev, checked: true }));
      }
    } catch {
      setAccessState((prev) => ({ ...prev, checked: true }));
    }

    try {
      const [sessRes, overviewRes, settingsRes] = await Promise.all([
        sittoErpFetch<{ sessions: SlsPosSessionDto[] }>('/api/v1/sales/pos-sessions'),
        sittoErpFetch<InventoryOverviewResponse>('/api/v1/inventory/overview').catch(
          (): InventoryOverviewResponse => ({})
        ),
        sittoErpFetch<{ company?: Mod01CompanyDto | null }>('/api/v1/admin/company-settings').catch(
          () => ({ company: null })
        ),
      ]);

      setCompany(settingsRes.company ?? null);

      const activeWarehouses = (overviewRes.warehouses ?? []).filter((w) => w.isActive !== false);
      setWarehouses(activeWarehouses);
      setRawItems(overviewRes.items ?? []);
      setRawBins(overviewRes.bins ?? []);
      setRawBatches(overviewRes.batches ?? []);

      const uomMap = new Map<number, InvUomDto>(
        (overviewRes.uoms ?? []).map((u) => [u.uomId, u])
      );
      const uomGroupMap = new Map<number, OverviewUomGroupRow>(
        (overviewRes.uomGroups ?? []).map((g) => [g.uomGroupId, g])
      );
      const priceListMap = new Map<string, number>();
      for (const ip of overviewRes.itemPrices ?? []) {
        const key = `${ip.itemId}::${ip.uomId}`;
        if (!priceListMap.has(key) && Number(ip.price) > 0) {
          priceListMap.set(key, Math.round(Number(ip.price)));
        }
      }

      const whStockByItem = new Map<number, Record<number, number>>();
      for (const ws of overviewRes.warehouseStock ?? []) {
        const curr = whStockByItem.get(ws.itemId) ?? {};
        curr[ws.warehouseId] = (curr[ws.warehouseId] ?? 0) + Number(ws.inStockQty ?? 0);
        whStockByItem.set(ws.itemId, curr);
      }

      const batchesByItemWh = new Map<number, Record<number, PosBatchOption[]>>();
      const allBatchesByItem = new Map<number, PosBatchOption[]>();

      for (const bs of overviewRes.batchStock ?? []) {
        const qty = Number(bs.onHandQty ?? 0);
        if (qty <= 0 || bs.status !== 'RELEASED') continue;
        const opt: PosBatchOption = {
          batchId: bs.batchId,
          batchNumber: bs.batchNumber,
          expirationDate: bs.expirationDate,
          status: bs.status,
          onHandQty: qty,
        };
        const whMap = batchesByItemWh.get(bs.itemId) ?? {};
        const list = whMap[bs.warehouseId] ?? [];
        list.push(opt);
        whMap[bs.warehouseId] = list;
        batchesByItemWh.set(bs.itemId, whMap);
      }

      for (const b of overviewRes.batches ?? []) {
        const qty = Number(b.onHandQty ?? 0);
        if (qty <= 0 || b.status !== 'RELEASED') continue;
        const list = allBatchesByItem.get(b.itemId) ?? [];
        list.push({
          batchId: b.batchId,
          batchNumber: b.batchNumber,
          expirationDate: b.expirationDate,
          status: b.status,
          onHandQty: qty,
        });
        allBatchesByItem.set(b.itemId, list);
      }

      const sortFefo = (a: PosBatchOption, b: PosBatchOption) => {
        if (a.expirationDate && b.expirationDate) {
          return a.expirationDate.localeCompare(b.expirationDate);
        }
        if (a.expirationDate) return -1;
        if (b.expirationDate) return 1;
        return a.batchId - b.batchId;
      };

      const mappedProducts: PosCatalogProduct[] = (overviewRes.items ?? [])
        .filter((it) => it.isActive !== false && it.isFrozen !== true && it.isSalesItem !== false)
        .map((it) => {
          const taxCode = String(it.defaultTaxCode ?? '').toUpperCase();
          const derivedRate =
            it.taxRatePct !== null && it.taxRatePct !== undefined
              ? Number(it.taxRatePct)
              : taxCode === 'IVA5'
                ? 5
                : taxCode === 'EXENTA' || taxCode === 'EXENTO'
                  ? 0
                  : 10;

          const basePrice = Math.max(0, Math.round(Number(it.salesPriceLc ?? 0)));
          const grp = uomGroupMap.get(it.uomGroupId);
          const baseUomId = grp?.baseUomId ?? it.invUomId ?? null;
          const baseUom = baseUomId ? uomMap.get(baseUomId) : undefined;
          const baseFormat: PosUomFormatOption = {
            uomId: baseUomId,
            uomCode: baseUom?.uomCode ?? 'UN',
            uomName: baseUom?.uomName ?? 'Unidad',
            factor: 1,
            unitPriceGrossPyg:
              (baseUomId ? priceListMap.get(`${it.itemId}::${baseUomId}`) : undefined) ??
              basePrice,
          };

          const formatsMap = new Map<string, PosUomFormatOption>();
          formatsMap.set(baseFormat.uomCode, baseFormat);

          for (const rawLine of grp?.lines ?? []) {
            const altUomId = Number(rawLine.altUomId ?? rawLine.alt_uom_id ?? 0);
            const altQty = Number(rawLine.altQty ?? rawLine.alt_qty ?? 1);
            const baseQty = Number(rawLine.baseQty ?? rawLine.base_qty ?? 1);
            if (!altUomId || altQty <= 0 || baseQty <= 0) continue;
            const factor = baseQty / altQty;
            const altUom = uomMap.get(altUomId);
            const code = altUom?.uomCode ?? `UOM-${altUomId}`;
            const explicitPrice = priceListMap.get(`${it.itemId}::${altUomId}`);
            formatsMap.set(code, {
              uomId: altUomId,
              uomCode: code,
              uomName: altUom?.uomName ?? code,
              factor,
              unitPriceGrossPyg: explicitPrice ?? Math.round(basePrice * factor),
            });
          }

          if (it.salesUomId && it.salesUomId !== baseUomId) {
            const sUom = uomMap.get(it.salesUomId);
            if (sUom && !formatsMap.has(sUom.uomCode)) {
              const explicitPrice = priceListMap.get(`${it.itemId}::${it.salesUomId}`);
              formatsMap.set(sUom.uomCode, {
                uomId: sUom.uomId,
                uomCode: sUom.uomCode,
                uomName: sUom.uomName,
                factor: 1,
                unitPriceGrossPyg: explicitPrice ?? basePrice,
              });
            }
          }

          const formats = Array.from(formatsMap.values());
          const preferredSalesUom = it.salesUomId ? uomMap.get(it.salesUomId) : undefined;
          const defaultFormat =
            (preferredSalesUom
              ? formats.find((f) => f.uomCode === preferredSalesUom.uomCode)
              : undefined) ?? formats[0];

          const whBatchMap = batchesByItemWh.get(it.itemId) ?? {};
          for (const key of Object.keys(whBatchMap)) {
            whBatchMap[Number(key)].sort(sortFefo);
          }
          const globalBatches = (allBatchesByItem.get(it.itemId) ?? []).sort(sortFefo);

          return {
            itemId: String(it.itemId),
            numericItemId: it.itemId,
            code: String(it.itemCode),
            barcode: String(it.defaultBarcode ?? it.itemCode),
            name: String(it.itemName ?? it.itemCode),
            brand: it.brand ?? null,
            imageUrl: it.imageUrl ?? null,
            category: String(it.groupName || 'General'),
            basePriceGrossPyg: basePrice,
            unitPriceGrossPyg: defaultFormat.unitPriceGrossPyg,
            vatRate: derivedRate === 5 ? 5 : derivedRate === 0 ? 0 : 10,
            trackingMethod: it.trackingMethod ?? 'NONE',
            stockByWarehouse: whStockByItem.get(it.itemId) ?? {},
            totalStock: Number(it.totalInStockQty ?? 0),
            formats,
            defaultFormat,
            batchesByWarehouse: whBatchMap,
            allBatches: globalBatches,
          };
        });

      setProducts(mappedProducts);
      if (!userPickedViewRef.current && mappedProducts.length > 12) {
        setCatalogView('LIST');
      }

      setActiveWarehouseId((prev) => {
        if (prev && activeWarehouses.some((w) => w.warehouseId === prev)) {
          return prev;
        }
        const withStock = activeWarehouses.find((w) =>
          (overviewRes.warehouseStock ?? []).some(
            (ws) => ws.warehouseId === w.warehouseId && Number(ws.inStockQty) > 0
          )
        );
        return withStock?.warehouseId ?? activeWarehouses[0]?.warehouseId ?? null;
      });

      const open = (sessRes.sessions ?? []).find((s) => s.status === 'OPEN') ?? null;
      setSession(open);
      if (open) {
        const rep = await sittoErpFetch<{
          session: SlsPosSessionDto;
          movements: PosCashMovementDto[];
        }>(`/api/v1/sales/pos-sessions/${open.sessionId}/movements`);
        setSession(rep.session);
        setMovements(rep.movements ?? []);
      } else {
        setMovements([]);
      }
    } catch (err) {
      setSession(null);
      setMovements([]);
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la caja ni el catálogo de artículos reales.'
      );
    } finally {
      setRefreshingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadPosAccessAndData();
  }, [loadPosAccessAndData]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('sitto-dark', isDark);
  }, [isDark]);

  // Cerrar menú de acciones rápidas al hacer clic afuera
  useEffect(() => {
    if (!quickMenuOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      if (
        quickMenuRef.current &&
        ev.target instanceof Node &&
        !quickMenuRef.current.contains(ev.target)
      ) {
        setQuickMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [quickMenuOpen]);

  const activeWarehouse = useMemo(
    () => warehouses.find((w) => w.warehouseId === activeWarehouseId) ?? null,
    [warehouses, activeWarehouseId]
  );

  const getProductStock = useCallback(
    (prod: PosCatalogProduct): number => {
      if (activeWarehouseId !== null) {
        return prod.stockByWarehouse[activeWarehouseId] ?? 0;
      }
      return prod.totalStock;
    },
    [activeWarehouseId]
  );

  const getProductBatches = useCallback(
    (prod: PosCatalogProduct): PosBatchOption[] => {
      if (activeWarehouseId !== null) {
        return prod.batchesByWarehouse[activeWarehouseId] ?? [];
      }
      return prod.allBatches;
    },
    [activeWarehouseId]
  );

  const productById = useMemo(
    () => new Map(products.map((p) => [p.itemId, p])),
    [products]
  );

  const totals = useMemo(() => computePosCartTotals(cart), [cart]);

  const settlement = useMemo(
    () =>
      computeMixedPaymentSettlement(totals.totalGrossPyg, {
        cashTenderedPyg: Number(payCash || 0),
        sipapQrPyg: Number(paySipap || 0),
        cardPyg: Number(payCard || 0),
        deferredCheckPyg: Number(payCheck || 0),
      }),
    [totals.totalGrossPyg, payCash, paySipap, payCard, payCheck]
  );

  const cashSummary = useMemo(() => {
    if (!session) {
      return computePosCashReport({
        openingFloatPyg: 0,
        cashSalesPyg: 0,
        sipapQrSalesPyg: 0,
        cardSalesPyg: 0,
        checkSalesPyg: 0,
        movements: [],
        countedCashPyg: null,
      });
    }
    const netMovs = movements.reduce(
      (s, m) => s + (m.movementType === 'CASH_IN' ? Number(m.amountLc) : -Number(m.amountLc)),
      0
    );
    const cashSales = Math.max(0, Number(session.expectedCashLc) - netMovs);
    return computePosCashReport({
      openingFloatPyg: session.openingFloatLc,
      cashSalesPyg: cashSales,
      sipapQrSalesPyg: session.expectedTransferLc,
      cardSalesPyg: session.expectedCardLc,
      checkSalesPyg: session.expectedCheckLc,
      movements,
      countedCashPyg: modal === 'REPORT_Z' && countedCash !== '' ? countedCash : null,
    });
  }, [session, movements, modal, countedCash]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'Todos' && p.category !== category) return false;
      if (!q) return true;
      return `${p.name} ${p.code} ${p.barcode} ${p.brand ?? ''}`.toLowerCase().includes(q);
    });
  }, [products, category, search]);

  const totalCatalogPages = Math.max(1, Math.ceil(filteredProducts.length / CATALOG_PAGE_SIZE));
  const pagedProducts = useMemo(() => {
    const start = catalogPage * CATALOG_PAGE_SIZE;
    return filteredProducts.slice(start, start + CATALOG_PAGE_SIZE);
  }, [filteredProducts, catalogPage]);

  // Reiniciar página y cursor al filtrar
  useEffect(() => {
    setCatalogPage(0);
    setActiveCatalogIdx(0);
  }, [search, category]);

  useEffect(() => {
    if (activeCatalogIdx >= pagedProducts.length) {
      setActiveCatalogIdx(Math.max(0, pagedProducts.length - 1));
    }
  }, [activeCatalogIdx, pagedProducts.length]);

  useEffect(() => {
    const el = catalogRowRefs.current[activeCatalogIdx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeCatalogIdx]);

  // Calcular consumo acumulado en carrito por producto y por lote para validaciones en vivo
  const cartUsage = useMemo(() => {
    const byItem = new Map<string, number>();
    const byBatch = new Map<string, number>();
    for (const l of cart) {
      const baseUnits = l.quantity * (l.uomFactor ?? 1);
      byItem.set(l.itemId, (byItem.get(l.itemId) ?? 0) + baseUnits);
      if (l.batchNumber) {
        const bKey = `${l.itemId}::${l.batchNumber}`;
        byBatch.set(bKey, (byBatch.get(bKey) ?? 0) + baseUnits);
      }
    }
    return { byItem, byBatch };
  }, [cart]);

  const addProductToCart = useCallback(
    (
      prod: PosCatalogProduct,
      opts?: { format?: PosUomFormatOption; batch?: PosBatchOption | null; forceNewLine?: boolean }
    ) => {
      const format = opts?.format ?? prod.defaultFormat;
      const availBatches = getProductBatches(prod);

      setCart((prev) => {
        let chosenBatch: PosBatchOption | null = opts?.batch ?? null;
        if (chosenBatch === null && opts?.batch === undefined && availBatches.length > 0) {
          // Elegir automáticamente el primer lote FEFO con saldo libre suficiente
          const usedByBatch = new Map<string, number>();
          for (const line of prev) {
            if (line.itemId === prod.itemId && line.batchNumber) {
              usedByBatch.set(
                line.batchNumber,
                (usedByBatch.get(line.batchNumber) ?? 0) + line.quantity * (line.uomFactor ?? 1)
              );
            }
          }
          chosenBatch =
            availBatches.find(
              (b) => b.onHandQty - (usedByBatch.get(b.batchNumber) ?? 0) >= format.factor
            ) ?? availBatches[0];
        }

        const targetKey = makeLineKey(
          prod.itemId,
          format.uomCode,
          chosenBatch?.batchNumber ?? null
        );
        const existingIdx = opts?.forceNewLine
          ? -1
          : prev.findIndex((l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === targetKey);

        if (existingIdx >= 0) {
          const next = prev.map((l, i) =>
            i === existingIdx ? { ...l, quantity: l.quantity + 1 } : l
          );
          setSelectedLineKey(targetKey);
          return next;
        }

        // Si forceNewLine y la combinación ya existe, elegir otro lote o formato libre
        let finalBatch = chosenBatch;
        let finalFormat = format;
        if (opts?.forceNewLine && availBatches.length > 1) {
          const usedBatches = new Set(
            prev.filter((l) => l.itemId === prod.itemId && l.batchNumber).map((l) => l.batchNumber)
          );
          const altBatch = availBatches.find((b) => !usedBatches.has(b.batchNumber));
          if (altBatch) finalBatch = altBatch;
        } else if (opts?.forceNewLine && prod.formats.length > 1) {
          const usedUoms = new Set(
            prev.filter((l) => l.itemId === prod.itemId).map((l) => l.uomCode)
          );
          const altFormat = prod.formats.find((f) => !usedUoms.has(f.uomCode));
          if (altFormat) finalFormat = altFormat;
        }

        const finalKey = makeLineKey(
          prod.itemId,
          finalFormat.uomCode,
          finalBatch?.batchNumber ?? null
        );
        if (prev.some((l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === finalKey)) {
          const next = prev.map((l) =>
            (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === finalKey
              ? { ...l, quantity: l.quantity + 1 }
              : l
          );
          setSelectedLineKey(finalKey);
          return next;
        }

        setSelectedLineKey(finalKey);
        return [
          ...prev,
          {
            lineKey: finalKey,
            itemId: prod.itemId,
            code: prod.code,
            name: prod.name,
            unitPriceGrossPyg: finalFormat.unitPriceGrossPyg,
            baseUnitPriceGrossPyg: prod.basePriceGrossPyg,
            quantity: 1,
            vatRate: prod.vatRate,
            uomId: finalFormat.uomId,
            uomCode: finalFormat.uomCode,
            uomName: finalFormat.uomName,
            uomFactor: finalFormat.factor,
            batchId: finalBatch?.batchId ?? null,
            batchNumber: finalBatch?.batchNumber ?? null,
            batchExpirationDate: finalBatch?.expirationDate ?? null,
            trackingMethod: prod.trackingMethod,
          },
        ];
      });
    },
    [getProductBatches]
  );

  const updateLineQty = useCallback((lineKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) =>
          (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === lineKey
            ? { ...l, quantity: l.quantity + delta }
            : l
        )
        .filter((l) => l.quantity > 0)
    );
  }, []);

  const removeLine = useCallback((lineKey: string) => {
    setCart((prev) => {
      const next = prev.filter(
        (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) !== lineKey
      );
      setSelectedLineKey((curr) =>
        curr === lineKey ? (next[next.length - 1]?.lineKey ?? null) : curr
      );
      return next;
    });
  }, []);

  const updateLineFormat = useCallback(
    (lineKey: string, uomCode: string) => {
      setCart((prev) =>
        prev.map((l) => {
          const currentKey = l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber);
          if (currentKey !== lineKey) return l;
          const prod = productById.get(l.itemId);
          const nextFmt = prod?.formats.find((f) => f.uomCode === uomCode);
          if (!nextFmt) return l;
          const nextKey = makeLineKey(l.itemId, nextFmt.uomCode, l.batchNumber);
          setSelectedLineKey(nextKey);
          return {
            ...l,
            lineKey: nextKey,
            uomId: nextFmt.uomId,
            uomCode: nextFmt.uomCode,
            uomName: nextFmt.uomName,
            uomFactor: nextFmt.factor,
            unitPriceGrossPyg: nextFmt.unitPriceGrossPyg,
          };
        })
      );
    },
    [productById]
  );

  const updateLineBatch = useCallback(
    (lineKey: string, batchNumber: string) => {
      setCart((prev) =>
        prev.map((l) => {
          const currentKey = l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber);
          if (currentKey !== lineKey) return l;
          const prod = productById.get(l.itemId);
          const batches = prod ? getProductBatches(prod) : [];
          const picked = batchNumber
            ? batches.find((b) => b.batchNumber === batchNumber) ?? null
            : null;
          const nextKey = makeLineKey(
            l.itemId,
            l.uomCode,
            picked?.batchNumber ?? null
          );
          setSelectedLineKey(nextKey);
          return {
            ...l,
            lineKey: nextKey,
            batchId: picked?.batchId ?? null,
            batchNumber: picked?.batchNumber ?? null,
            batchExpirationDate: picked?.expirationDate ?? null,
          };
        })
      );
    },
    [getProductBatches, productById]
  );

  const stockWarnings = useMemo(() => {
    const warnings: string[] = [];
    for (const [itemId, usedQty] of Array.from(cartUsage.byItem.entries())) {
      const prod = productById.get(itemId);
      if (!prod) continue;
      const avail = getProductStock(prod);
      if (avail > 0 && usedQty > avail) {
        warnings.push(
          `${prod.name}: requerido ${fmtQty(usedQty)} UN, disponible en depósito ${fmtQty(avail)} UN.`
        );
      }
    }
    for (const [bKey, usedQty] of Array.from(cartUsage.byBatch.entries())) {
      const [itemId, batchNum] = bKey.split('::');
      const prod = productById.get(itemId);
      if (!prod) continue;
      const b = getProductBatches(prod).find((x) => x.batchNumber === batchNum);
      if (b && usedQty > b.onHandQty) {
        warnings.push(
          `Lote ${batchNum} (${prod.code}): requerido ${fmtQty(usedQty)} UN, disponible ${fmtQty(b.onHandQty)} UN.`
        );
      }
    }
    return warnings;
  }, [cartUsage, getProductBatches, getProductStock, productById]);

  const openPaymentModal = useCallback(() => {
    if (!session || session.status !== 'OPEN') {
      setModal('OPEN_SESSION');
      return;
    }
    if (cart.length === 0) {
      emitSittoToast({ titulo: 'Agregá al menos un producto al ticket', nivel: 'info' });
      return;
    }
    setPayCash(String(totals.totalGrossPyg));
    setPaySipap('');
    setPayCard('');
    setPayCheck('');
    setModal('PAYMENT');
    window.setTimeout(() => {
      cashInputRef.current?.focus();
      cashInputRef.current?.select();
    }, 40);
  }, [session, cart.length, totals.totalGrossPyg]);

  const handleReprintLastTicket = useCallback(() => {
    if (!ticketText) {
      emitSittoToast({
        titulo: 'Todavía no hay un ticket emitido en este turno',
        nivel: 'info',
      });
      return;
    }
    printPosThermalTicket80mm(ticketText, lastTicketTitle);
    emitSittoToast({ titulo: 'Enviando copia 80mm a impresora', nivel: 'success' });
  }, [lastTicketTitle, ticketText]);

  // Atajos globales de teclado para flujo rápido de caja sin mouse
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const tagName = target?.tagName ?? '';
      const isTextInput =
        tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || Boolean(target?.isContentEditable);

      if (ev.key === 'Escape') {
        if (quickMenuOpen) {
          setQuickMenuOpen(false);
          return;
        }
        if (modal) {
          setModal(null);
        }
        return;
      }

      if (ev.key === 'F1' || (ev.key === '/' && !isTextInput && !modal)) {
        ev.preventDefault();
        setQuickMenuOpen(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (ev.key === 'F2') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        openPaymentModal();
        return;
      }

      if (ev.key === 'F3' && !modal) {
        ev.preventDefault();
        const activeKey = selectedLineKey ?? cart[cart.length - 1]?.lineKey;
        if (activeKey && cartSelectRefs.current[activeKey]) {
          cartSelectRefs.current[activeKey]?.focus();
        }
        return;
      }

      if (ev.key === 'F4') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        if (session?.status === 'OPEN') setModal('MOVEMENT');
        else setModal('OPEN_SESSION');
        return;
      }

      if (ev.key === 'F6') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        setModal('GOODS_RECEIPT');
        return;
      }

      if (ev.key === 'F8') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        if (session?.status === 'OPEN') {
          setCountedCash(String(cashSummary.expectedDrawerCashPyg));
          setModal('REPORT_Z');
        } else {
          setModal('OPEN_SESSION');
        }
        return;
      }

      if (ev.key === 'F9') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        handleReprintLastTicket();
        return;
      }

      // Navegación del catálogo y carrito cuando no hay modal abierto
      if (modal) return;

      if (ev.altKey && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        if (cart.length === 0) return;
        ev.preventDefault();
        const currIdx = cart.findIndex(
          (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === selectedLineKey
        );
        const nextIdx =
          ev.key === 'ArrowDown'
            ? (currIdx + 1) % cart.length
            : (currIdx - 1 + cart.length) % cart.length;
        const chosen = cart[nextIdx];
        setSelectedLineKey(
          chosen.lineKey ?? makeLineKey(chosen.itemId, chosen.uomCode, chosen.batchNumber)
        );
        return;
      }

      if (
        (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') &&
        (!isTextInput || target === searchInputRef.current)
      ) {
        if (pagedProducts.length === 0) return;
        ev.preventDefault();
        setActiveCatalogIdx((curr) =>
          ev.key === 'ArrowDown'
            ? Math.min(pagedProducts.length - 1, curr + 1)
            : Math.max(0, curr - 1)
        );
        return;
      }

      if (ev.key === 'Enter' && !isTextInput) {
        const focusedProd = pagedProducts[activeCatalogIdx];
        if (focusedProd) {
          ev.preventDefault();
          addProductToCart(focusedProd);
          emitSittoToast({ titulo: `Agregado: ${focusedProd.name}`, nivel: 'success' });
        }
        return;
      }

      if (!isTextInput && cart.length > 0) {
        const activeKey =
          selectedLineKey ??
          cart[cart.length - 1].lineKey ??
          makeLineKey(
            cart[cart.length - 1].itemId,
            cart[cart.length - 1].uomCode,
            cart[cart.length - 1].batchNumber
          );
        if (ev.key === '+' || ev.key === '=') {
          ev.preventDefault();
          updateLineQty(activeKey, 1);
        } else if (ev.key === '-') {
          ev.preventDefault();
          updateLineQty(activeKey, -1);
        } else if (ev.key === 'Delete') {
          ev.preventDefault();
          removeLine(activeKey);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeCatalogIdx,
    addProductToCart,
    cart,
    cashSummary.expectedDrawerCashPyg,
    handleReprintLastTicket,
    modal,
    openPaymentModal,
    pagedProducts,
    quickMenuOpen,
    removeLine,
    selectedLineKey,
    session?.status,
    updateLineQty,
  ]);

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const q = search.trim().toLowerCase();
    const exact = q
      ? products.find(
          (p) => p.barcode.toLowerCase() === q || p.code.toLowerCase() === q
        ) ?? pagedProducts[activeCatalogIdx] ?? filteredProducts[0]
      : pagedProducts[activeCatalogIdx];
    if (exact) {
      addProductToCart(exact);
      if (q) setSearch('');
      emitSittoToast({ titulo: `Agregado: ${exact.name}`, nivel: 'success' });
    }
  };

  const handleOpenSession = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    try {
      const res = await sittoErpFetch<{ session: SlsPosSessionDto }>(
        '/api/v1/sales/pos-sessions',
        {
          method: 'POST',
          body: JSON.stringify({
            registerCode: openRegister.trim().toUpperCase(),
            cashierName: openCashier.trim(),
            openingFloatLc: Number(openFloat || 0),
          }),
        }
      );
      setSession(res.session);
      setMovements([]);
      setModal(null);
      emitSittoToast({ titulo: `Turno #${res.session.sessionId} abierto`, nivel: 'success' });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo abrir el turno',
        mensaje: err instanceof Error ? err.message : 'Verificá los datos.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSale = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!session || !settlement.valid || !settlement.isSettled) return;
    setBusy(true);
    try {
      const fallbackVoucher = `001-001-${String(localVoucherSeq).padStart(7, '0')}`;
      const cardAmount = Number(payCard || 0);
      const res = await sittoErpFetch<{
        invoice: SalesDocHeaderSummaryDto;
        paymentTransId: number;
        reconNum: number;
        receiptNumber: string;
        changeGivenLc: string;
      }>('/api/v1/sales/invoices/with-payment', {
        method: 'POST',
        body: JSON.stringify({
          invoice: {
            bpCode: 'CF-0001',
            docType: 'ITEM',
            isPosInvoicePayment: true,
            pySaleCondition: 'CONTADO',
            posSessionId: session.sessionId,
            postingDate: new Date().toISOString().slice(0, 10),
            currencyCode: 'PYG',
            remarks: `PDV ${session.registerCode} · ${customerLabel}${customerDoc ? ` (${customerDoc})` : ''}`,
            lines: cart.map((l) => ({
              itemCode: l.code,
              description: l.uomCode && l.uomCode !== 'UN' ? `${l.name} (${l.uomCode})` : l.name,
              warehouseId: activeWarehouseId,
              warehouseCode: activeWarehouse?.warehouseCode,
              quantity: String(l.quantity),
              uomId: l.uomId ?? undefined,
              uomCode: l.uomCode ?? 'UN',
              uomFactor: String(l.uomFactor ?? 1),
              batchId: l.batchId ?? undefined,
              batchNumber: l.batchNumber ?? undefined,
              unitPrice: String(l.unitPriceGrossPyg),
              taxCode: l.vatRate === 10 ? 'IVA10' : l.vatRate === 5 ? 'IVA5' : 'EXENTO',
            })),
          },
          payment: {
            cashSumDoc: String(settlement.cashAppliedPyg),
            tenderedCashDoc: String(settlement.cashTenderedPyg),
            transferSumDoc: String(Number(paySipap || 0)),
            creditCards:
              cardAmount > 0
                ? [{ accountCode: '1.1.01.002', creditSumDoc: String(cardAmount) }]
                : undefined,
            checkSumDoc: String(Number(payCheck || 0)),
            posSessionId: session.sessionId,
          },
        }),
      });
      await loadPosAccessAndData();

      const voucher = res.invoice?.pyVoucherNumber || `#${res.invoice?.docNum ?? fallbackVoucher}`;
      const issuerName = company?.legalName || company?.tradeName || 'Sitto ERP';
      const issuerRuc = company?.taxId || undefined;
      const snapshotLines = [...cart];
      const snapshotTotals = { ...totals };
      const snapshotCustomer = customerLabel;
      const snapshotDoc = customerDoc.trim() || null;

      const txt = buildPosThermalTicket80mmText({
        companyName: issuerName,
        companyRuc: issuerRuc,
        timbradoNumber: res.invoice?.timbradoNumber ?? null,
        receiptNumber: res.receiptNumber,
        registerCode: session.registerCode,
        voucherNumber: voucher,
        issuedAt: new Date(),
        customerLabel: snapshotCustomer,
        customerDoc: snapshotDoc,
        lines: snapshotLines,
        totals: snapshotTotals,
        settlement,
        sipapQrPyg: Number(paySipap || 0),
        cardPyg: cardAmount,
        deferredCheckPyg: Number(payCheck || 0),
      });
      const printTitle = `Ticket ${voucher}`;
      setTicketText(txt);
      setLastTicketTitle(printTitle);
      setLastSaleDoc({
        invoice: res.invoice,
        receiptNumber: res.receiptNumber,
        voucherNumber: voucher,
        lines: snapshotLines,
        totals: snapshotTotals,
        customerLabel: snapshotCustomer,
        customerDoc: snapshotDoc,
      });
      setLocalVoucherSeq((n) => n + 1);
      setCart([]);
      setSelectedLineKey(null);
      setModal('TICKET');

      if (autoPrint80mm) {
        printPosThermalTicket80mm(txt, printTitle);
      }

      emitSittoToast({
        titulo: 'Venta registrada',
        mensaje: `Comprobante ${voucher} · ${fmtGs(snapshotTotals.totalGrossPyg)}`,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo confirmar el cobro',
        mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRecordMovement = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!session) return;
    const amt = Number(movAmount || 0);
    if (amt <= 0 || movReason.trim().length < 3) {
      emitSittoToast({ titulo: 'Ingresá monto positivo y motivo (mín. 3 letras)', nivel: 'warning' });
      return;
    }
    setBusy(true);
    try {
      const res = await sittoErpFetch<{
        movement: PosCashMovementDto;
        session: SlsPosSessionDto;
      }>(`/api/v1/sales/pos-sessions/${session.sessionId}/movements`, {
        method: 'POST',
        body: JSON.stringify({
          movementType: movType,
          amountLc: amt,
          reason: movReason.trim(),
        }),
      });
      setSession(res.session);
      setMovements((prev) => [res.movement, ...prev]);
      setMovAmount('');
      setMovReason('');
      setModal(null);
      emitSittoToast({
        titulo: movType === 'CASH_IN' ? 'Ingreso registrado en caja' : 'Sangría registrada',
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'Error al registrar movimiento',
        mensaje: err instanceof Error ? err.message : 'Intentá nuevamente.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShiftZ = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!session) return;
    setBusy(true);
    try {
      const res = await sittoErpFetch<{ session: SlsPosSessionDto }>(
        `/api/v1/sales/pos-sessions/${session.sessionId}/close`,
        {
          method: 'POST',
          body: JSON.stringify({
            countedCashLc: Number(countedCash || 0),
            closingDate: new Date().toISOString().slice(0, 10),
          }),
        }
      );
      setSession(res.session);
      setModal(null);
      emitSittoToast({
        titulo: 'Corte Z completado',
        mensaje: `Diferencia de caja: ${fmtGs(cashSummary.variancePyg ?? 0)}`,
        nivel: 'success',
      });
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudo cerrar el turno',
        mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
        nivel: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const TicketContent = (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-[var(--studio-border)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="pos-customer" className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
            Cliente
          </label>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCart([]);
                setSelectedLineKey(null);
              }}
              className="text-[11px] font-semibold text-[var(--studio-muted)] hover:text-rose-500 cursor-pointer"
            >
              Vaciar ticket
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            id="pos-customer"
            type="text"
            value={customerLabel}
            onChange={(e) => setCustomerLabel(e.target.value)}
            className={`${INPUT_CLS} min-h-[36px] text-[12.5px]`}
          />
          <input
            type="text"
            placeholder="RUC o CI (opcional)"
            value={customerDoc}
            onChange={(e) => setCustomerDoc(e.target.value)}
            className={`${INPUT_CLS} min-h-[36px] text-[12.5px] font-mono`}
            aria-label="Documento del cliente"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {cart.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[var(--studio-muted)] space-y-1.5">
            <Receipt className="w-6 h-6 mx-auto opacity-50" aria-hidden="true" />
            <p>Escaneá, elegí con flechas o tocá un producto.</p>
            <p className="text-[11.5px]">Presioná Enter para sumar rápido al ticket.</p>
          </div>
        ) : (
          cart.map((line) => {
            const lineKey = line.lineKey ?? makeLineKey(line.itemId, line.uomCode, line.batchNumber);
            const prod = productById.get(line.itemId);
            const formats = prod?.formats ?? [];
            const batches = prod ? getProductBatches(prod) : [];
            const isSelected = selectedLineKey === lineKey;
            const showBatchPicker = line.trackingMethod === 'BATCH' || batches.length > 0;
            const showFormatPicker = formats.length > 1;
            const canSplit = (prod?.trackingMethod === 'BATCH' && batches.length > 1) || formats.length > 1;

            return (
              <div
                key={lineKey}
                onClick={() => setSelectedLineKey(lineKey)}
                className={`rounded-[10px] border p-2.5 space-y-2 transition-colors ${
                  isSelected
                    ? 'border-[#6E8B14] bg-[var(--studio-elevated)]/65'
                    : 'border-[var(--studio-border)] bg-[var(--studio-elevated)]/35'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[var(--studio-ink)] leading-snug truncate">
                      {line.name}
                    </div>
                    <div className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                      {fmtGs(line.unitPriceGrossPyg)} · {line.uomCode ?? 'UN'}
                      {(line.uomFactor ?? 1) > 1 ? ` (x${fmtQty(line.uomFactor ?? 1)} UN)` : ''} · IVA {line.vatRate}%
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Restar ${line.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLineQty(lineKey, -1);
                      }}
                      className="min-w-[32px] min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-[13px] font-bold tabular-nums text-[var(--studio-ink)]">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label={`Sumar ${line.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLineQty(lineKey, 1);
                      }}
                      className="min-w-[32px] min-h-[32px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Quitar ${line.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLine(lineKey);
                      }}
                      className="min-w-[30px] min-h-[32px] rounded-[7px] text-[var(--studio-muted)] hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {(showFormatPicker || showBatchPicker) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--studio-border)]/70">
                    {showFormatPicker && (
                      <select
                        ref={(el) => {
                          if (!showBatchPicker) cartSelectRefs.current[lineKey] = el;
                        }}
                        aria-label={`Formato de ${line.name}`}
                        value={line.uomCode ?? 'UN'}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateLineFormat(lineKey, e.target.value)}
                        className={`${SELECT_COMPACT_CLS} font-semibold`}
                      >
                        {formats.map((f) => (
                          <option key={f.uomCode} value={f.uomCode}>
                            {f.uomCode} (x{fmtQty(f.factor)}) · {fmtGs(f.unitPriceGrossPyg)}
                          </option>
                        ))}
                      </select>
                    )}

                    {showBatchPicker && (
                      <select
                        ref={(el) => {
                          cartSelectRefs.current[lineKey] = el;
                        }}
                        aria-label={`Lote de ${line.name}`}
                        value={line.batchNumber ?? ''}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateLineBatch(lineKey, e.target.value)}
                        className={`${SELECT_COMPACT_CLS} font-mono max-w-[205px]`}
                      >
                        <option value="">FEFO automático</option>
                        {batches.map((b) => (
                          <option key={b.batchNumber} value={b.batchNumber}>
                            {b.batchNumber} · {fmtQty(b.onHandQty)} disp
                            {b.expirationDate ? ` · Vto ${b.expirationDate}` : ''}
                          </option>
                        ))}
                      </select>
                    )}

                    {canSplit && prod && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          addProductToCart(prod, { forceNewLine: true });
                        }}
                        title="Agregar otra línea con distinto lote o formato"
                        className="inline-flex items-center gap-1 min-h-[28px] px-2 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                      >
                        <Split className="w-3 h-3" aria-hidden="true" />
                        <span>+ Lote/Fmt</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {stockWarnings.length > 0 && (
          <div className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11.5px] text-[var(--studio-ink)] space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Revisá disponibilidad de stock</span>
            </div>
            {stockWarnings.map((w, idx) => (
              <div key={idx} className="tabular-nums text-[var(--studio-body)]">
                {w}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-3.5 border-t border-[var(--studio-border)] bg-[var(--studio-elevated)]/30 space-y-2">
        <div className="space-y-1 text-[12px] text-[var(--studio-muted)] tabular-nums">
          <div className="flex justify-between">
            <span>IVA 5% incluido</span>
            <span>{fmtGs(totals.iva5Pyg)}</span>
          </div>
          <div className="flex justify-between">
            <span>IVA 10% incluido</span>
            <span>{fmtGs(totals.iva10Pyg)}</span>
          </div>
        </div>
        <div className="flex items-baseline justify-between gap-2 pt-1">
          <span className="text-[13px] font-bold text-[var(--studio-body)]">TOTAL</span>
          <span className="text-[23px] font-bold tabular-nums text-[var(--studio-ink)]">
            {fmtGs(totals.totalGrossPyg)}
          </span>
        </div>
        <button
          type="button"
          onClick={openPaymentModal}
          className={`${BTN_PRIMARY} w-full min-h-[46px] text-[14px]`}
        >
          <span>F2 · COBRAR</span>
          <span className="tabular-nums">{fmtGs(totals.totalGrossPyg)}</span>
        </button>
      </div>
    </div>
  );

  if (
    accessState.checked &&
    accessState.entitlements &&
    accessState.account &&
    !accessState.entitlements.erpAccess
  ) {
    return (
      <ErpAccessRequestView
        account={accessState.account}
        entitlements={accessState.entitlements}
        latestRequest={accessState.latestRequest}
        onRefresh={loadPosAccessAndData}
      />
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--studio-canvas)] text-[var(--studio-ink)]">
      {/* Topbar compacta sin sidebar ERP */}
      <header className="sticky top-0 z-30 min-h-14 px-3 sm:px-4 py-1.5 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link href="/erp/sales" className={`${BTN_SECONDARY} min-h-[36px] px-2.5 shrink-0`}>
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">ERP</span>
          </Link>
          <div className="min-w-0">
            <h1 className="text-[14px] sm:text-[15px] font-bold truncate leading-tight tabular-nums">
              {session ? `${session.registerCode} · Turno #${session.sessionId}` : 'Caja PDV'}
            </h1>
            {loadError ? (
              <span className="text-[10.5px] text-rose-500 block leading-tight truncate max-w-[260px]">
                {loadError}
              </span>
            ) : (
              <span className="text-[11px] text-[var(--studio-muted)] hidden sm:block leading-tight tabular-nums truncate">
                {products.length} artículos · {activeWarehouse ? activeWarehouse.name : 'Todos los depósitos'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {warehouses.length > 0 && (
            <select
              aria-label="Depósito activo del PDV"
              value={activeWarehouseId ?? ''}
              onChange={(e) => setActiveWarehouseId(e.target.value ? Number(e.target.value) : null)}
              className={`${SELECT_COMPACT_CLS} min-h-[36px] max-w-[125px] sm:max-w-[175px] font-semibold`}
            >
              {warehouses.map((w) => (
                <option key={w.warehouseId} value={w.warehouseId}>
                  {w.warehouseCode} · {w.name}
                </option>
              ))}
            </select>
          )}

          {session?.status === 'OPEN' ? (
            <button
              type="button"
              onClick={() => setModal('GOODS_RECEIPT')}
              className={`${BTN_SECONDARY} min-h-[36px] px-2.5 hidden md:inline-flex`}
            >
              <PackagePlus className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
              <span>Recepción (F6)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setModal('OPEN_SESSION')}
              className={`${BTN_PRIMARY} min-h-[36px] px-3 text-[12px]`}
            >
              Abrir turno
            </button>
          )}

          {/* Menú de Acciones Rápidas (Cierre + Recepción + Movimientos + Reimpresión) */}
          <div className="relative" ref={quickMenuRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={quickMenuOpen}
              onClick={() => setQuickMenuOpen((v) => !v)}
              className={`${BTN_SECONDARY} min-h-[36px] px-2.5`}
            >
              <Zap className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
              <span className="hidden sm:inline">Acciones</span>
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {quickMenuOpen && (
              <div
                role="menu"
                aria-label="Menú de acciones rápidas del PDV"
                className="absolute right-0 mt-1.5 w-72 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-1.5 z-50 space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setModal('GOODS_RECEIPT');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <PackagePlus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                    <span>Cargar recepción mercaderías</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-[var(--studio-muted)]">F6</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={session?.status !== 'OPEN'}
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setModal('MOVEMENT');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] disabled:opacity-45 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <Banknote className="w-4 h-4" aria-hidden="true" />
                    <span>Sangría / Ingreso de caja</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-[var(--studio-muted)]">F4</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={session?.status !== 'OPEN'}
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setModal('REPORT_X');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] disabled:opacity-45 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <Receipt className="w-4 h-4" aria-hidden="true" />
                    <span>Corte X (Arqueo parcial)</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={session?.status !== 'OPEN'}
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setCountedCash(String(cashSummary.expectedDrawerCashPyg));
                    setModal('REPORT_Z');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] disabled:opacity-45 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <Receipt className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                    <span>Corte Z (Cierre de turno)</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-[var(--studio-muted)]">F8</kbd>
                </button>

                <div className="my-1 border-t border-[var(--studio-border)]" />

                <button
                  type="button"
                  role="menuitem"
                  disabled={!ticketText}
                  onClick={() => {
                    setQuickMenuOpen(false);
                    handleReprintLastTicket();
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] disabled:opacity-45 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <Printer className="w-4 h-4" aria-hidden="true" />
                    <span>Reimprimir último 80mm</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-[var(--studio-muted)]">F9</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    void loadPosAccessAndData();
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <RefreshCw
                      className={`w-4 h-4 ${refreshingCatalog ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Sincronizar catálogo y lotes</span>
                  </span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setTemaVisual(isDark ? 'CLARO' : 'OSCURO')}
            aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            className="min-w-[36px] min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Split Desktop 62/38 */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Catálogo */}
        <section className="lg:col-span-7 xl:col-span-8 p-3 sm:p-4 pb-24 lg:pb-4 space-y-3 overflow-y-auto flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="F1 o / · Buscar nombre, SKU o escanear código (↑↓ elige, Enter agrega)"
                aria-label="Buscar producto o escanear código de barras"
                className={`${INPUT_CLS} pl-9`}
              />
            </div>
            <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5 self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => {
                  userPickedViewRef.current = true;
                  setCatalogView('GRID');
                }}
                aria-label="Vista en cuadrícula"
                className={`inline-flex items-center gap-1 min-h-[36px] px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
                  catalogView === 'GRID'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-ink)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cuadrícula</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  userPickedViewRef.current = true;
                  setCatalogView('LIST');
                }}
                aria-label="Vista en lista compacta"
                className={`inline-flex items-center gap-1 min-h-[36px] px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
                  catalogView === 'LIST'
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-ink)]'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Lista</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex gap-1.5 overflow-x-auto pb-1 flex-1 min-w-0">
              {posCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`shrink-0 min-h-[34px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                    category === cat
                      ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                      : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredProducts.length > CATALOG_PAGE_SIZE && (
              <div className="flex items-center gap-1.5 text-[11.5px] tabular-nums text-[var(--studio-muted)] shrink-0">
                <span>
                  {catalogPage * CATALOG_PAGE_SIZE + 1}–
                  {Math.min((catalogPage + 1) * CATALOG_PAGE_SIZE, filteredProducts.length)} de{' '}
                  {filteredProducts.length}
                </span>
                <button
                  type="button"
                  aria-label="Página anterior de catálogo"
                  disabled={catalogPage === 0}
                  onClick={() => {
                    setCatalogPage((p) => Math.max(0, p - 1));
                    setActiveCatalogIdx(0);
                  }}
                  className="min-w-[30px] min-h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Página siguiente de catálogo"
                  disabled={catalogPage + 1 >= totalCatalogPages}
                  onClick={() => {
                    setCatalogPage((p) => Math.min(totalCatalogPages - 1, p + 1));
                    setActiveCatalogIdx(0);
                  }}
                  className="min-w-[30px] min-h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 min-h-0">
            {pagedProducts.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center space-y-2">
                <p className="text-[13.5px] font-semibold text-[var(--studio-ink)]">
                  Sin artículos disponibles en el catálogo
                </p>
                <p className="text-[12.5px] text-[var(--studio-muted)]">
                  Cargá productos en Inventario o registrá una recepción rápida de mercaderías.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setModal('GOODS_RECEIPT')}
                    className={BTN_PRIMARY}
                  >
                    <PackagePlus className="w-4 h-4" aria-hidden="true" />
                    <span>Cargar recepción</span>
                  </button>
                  <Link href="/erp/inventory/items" className={BTN_SECONDARY}>
                    Ir a Inventario
                  </Link>
                </div>
              </div>
            ) : catalogView === 'GRID' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {pagedProducts.map((prod, idx) => {
                  const whStock = getProductStock(prod);
                  const whBatches = getProductBatches(prod);
                  const isFocused = idx === activeCatalogIdx;
                  return (
                    <button
                      key={prod.itemId}
                      ref={(el) => {
                        catalogRowRefs.current[idx] = el;
                      }}
                      type="button"
                      onClick={() => {
                        setActiveCatalogIdx(idx);
                        addProductToCart(prod);
                      }}
                      className={`${CARD_CLS} p-2.5 text-left flex flex-col justify-between gap-2 hover:border-[#6E8B14] transition-colors cursor-pointer active:scale-[0.99] ${
                        isFocused ? 'ring-2 ring-[#6E8B14] border-[#6E8B14]' : ''
                      }`}
                    >
                      <div className="relative w-full h-24 rounded-[9px] overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] flex items-center justify-center">
                        {prod.imageUrl ? (
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Package className="w-6 h-6 text-[var(--studio-muted)]" />
                        )}
                        <span
                          className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[6px] text-[10.5px] font-semibold tabular-nums ${
                            whStock > 0
                              ? 'bg-black/75 text-white'
                              : 'bg-rose-600 text-white'
                          }`}
                        >
                          Stock {fmtQty(whStock)}
                        </span>
                        {whBatches.length > 0 && (
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-[6px] bg-black/70 text-white text-[10px] font-semibold tabular-nums inline-flex items-center gap-1">
                            <Layers className="w-2.5 h-2.5" aria-hidden="true" />
                            <span>{whBatches.length} lote{whBatches.length > 1 ? 's' : ''}</span>
                          </span>
                        )}
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-[13px] font-semibold text-[var(--studio-ink)] leading-snug line-clamp-2">
                          {prod.name}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                          {prod.code}
                          {prod.formats.length > 1 ? ` · ${prod.formats.length} fmt` : ''} · IVA {prod.vatRate}%
                        </div>
                      </div>
                      <div className="flex items-end justify-between gap-1 pt-0.5">
                        <span className="text-[14.5px] font-bold tabular-nums text-[var(--studio-ink)]">
                          {fmtGs(prod.unitPriceGrossPyg)}
                        </span>
                        <span className="text-[11px] text-[var(--studio-muted)]">
                          /{prod.defaultFormat.uomCode}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1.5">
                {pagedProducts.map((prod, idx) => {
                  const whStock = getProductStock(prod);
                  const whBatches = getProductBatches(prod);
                  const isFocused = idx === activeCatalogIdx;
                  return (
                    <div
                      key={prod.itemId}
                      ref={(el) => {
                        catalogRowRefs.current[idx] = el;
                      }}
                      onClick={() => {
                        setActiveCatalogIdx(idx);
                        addProductToCart(prod);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          addProductToCart(prod);
                        }
                      }}
                      className={`${CARD_CLS} w-full px-3 py-2 text-left flex items-center justify-between gap-3 hover:border-[#6E8B14] transition-colors cursor-pointer ${
                        isFocused ? 'ring-2 ring-[#6E8B14] border-[#6E8B14]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {prod.imageUrl ? (
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="w-10 h-10 rounded-[8px] object-cover border border-[var(--studio-border)] shrink-0 bg-[var(--studio-elevated)]"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] flex items-center justify-center shrink-0 text-[var(--studio-muted)]">
                            <Package className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13.5px] font-semibold text-[var(--studio-ink)] truncate">
                              {prod.name}
                            </span>
                            {whBatches.length > 0 && (
                              <span className="px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10.5px] font-semibold tabular-nums">
                                {whBatches.length} lote{whBatches.length > 1 ? 's' : ''}
                              </span>
                            )}
                            {prod.formats.length > 1 && (
                              <span className="px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10.5px] font-semibold tabular-nums">
                                {prod.formats.map((f) => f.uomCode).join('/')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--studio-muted)] truncate tabular-nums">
                            {prod.code}
                            {prod.brand ? ` · ${prod.brand}` : ''} · IVA {prod.vatRate}% · Stock{' '}
                            <span
                              className={
                                whStock > 0
                                  ? 'text-[#495F08] dark:text-[#B4D927] font-semibold'
                                  : 'text-rose-500 font-semibold'
                              }
                            >
                              {fmtQty(whStock)}
                            </span>
                            {whBatches[0] ? ` · Próx: ${whBatches[0].batchNumber}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-[14px] font-bold tabular-nums text-[var(--studio-ink)]">
                            {fmtGs(prod.unitPriceGrossPyg)}
                          </div>
                          <div className="text-[10.5px] text-[var(--studio-muted)]">
                            /{prod.defaultFormat.uomCode}
                          </div>
                        </div>
                        {prod.formats.length > 1 && (
                          <div className="hidden xl:flex items-center gap-1">
                            {prod.formats.slice(0, 2).map((fmt) => (
                              <button
                                key={fmt.uomCode}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  addProductToCart(prod, { format: fmt });
                                }}
                                className="min-h-[28px] px-2 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold cursor-pointer"
                              >
                                +{fmt.uomCode}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Barra discreta de atajos para operación rápida por teclado */}
          <div className="hidden lg:flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11px] text-[var(--studio-muted)]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--studio-body)]">
              <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Atajos:</span>
            </span>
            <span className="font-mono truncate">
              F1 / Buscar · ↑↓ Elegir · Enter Agregar · Alt+↑↓ Línea · +/- Cant · F3 Lote/Fmt · F2 Cobrar · F6 Recepción · F8 Cierre · F9 80mm
            </span>
          </div>
        </section>

        {/* Ticket Desktop */}
        <aside className="hidden lg:flex lg:col-span-5 xl:col-span-4 border-l border-[var(--studio-border)] bg-[var(--studio-surface)] flex-col min-h-[calc(100dvh-56px)]">
          {TicketContent}
        </aside>
      </main>

      {/* Barra sticky móvil (375px) */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[var(--studio-surface)] border-t border-[var(--studio-border)]">
        <button
          type="button"
          onClick={() => setModal('MOBILE_TICKET')}
          className={`${BTN_PRIMARY} w-full min-h-[52px] justify-between px-4`}
        >
          <span className="tabular-nums">
            Ticket ({totals.itemCount}) · {fmtGs(totals.totalGrossPyg)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span>Cobrar</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* Drawer Ticket Móvil */}
      {modal === 'MOBILE_TICKET' && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label="Ticket actual"
        >
          <div className="bg-[var(--studio-surface)] rounded-t-[18px] h-[85dvh] flex flex-col overflow-hidden border-t border-[var(--studio-border)]">
            <div className="px-4 py-3 border-b border-[var(--studio-border)] flex items-center justify-between">
              <h2 className="text-[16px] font-bold">Ticket ({totals.itemCount})</h2>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Cerrar ticket"
                className="p-1.5 rounded-[8px] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{TicketContent}</div>
          </div>
        </div>
      )}

      {/* Modal Abrir Turno */}
      {modal === 'OPEN_SESSION' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleOpenSession} className={`${CARD_CLS} w-full max-w-sm p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold">Abrir turno de caja</h2>
              <button type="button" onClick={() => setModal(null)} aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[12px] font-semibold mb-1">Código de caja</label>
                <input className={`${INPUT_CLS} font-mono`} value={openRegister} onChange={(e) => setOpenRegister(e.target.value)} required />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Cajero</label>
                <input className={INPUT_CLS} value={openCashier} onChange={(e) => setOpenCashier(e.target.value)} required />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Fondo inicial (Gs.)</label>
                <input type="number" min="0" className={`${INPUT_CLS} tabular-nums`} value={openFloat} onChange={(e) => setOpenFloat(e.target.value)} required />
              </div>
            </div>
            <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
              {busy ? 'Abriendo...' : 'Abrir caja'}
            </button>
          </form>
        </div>
      )}

      {/* Modal Cobro Mixto (F2) */}
      {modal === 'PAYMENT' && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleConfirmSale}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && settlement.valid && settlement.isSettled && !busy) {
                e.preventDefault();
                e.currentTarget.requestSubmit();
              }
            }}
            className={`${CARD_CLS} w-full sm:max-w-lg rounded-b-none sm:rounded-[16px] p-5 space-y-4`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[17px] font-bold">Cobro mixto</h2>
                <p className="text-[12.5px] text-[var(--studio-muted)] tabular-nums">
                  Total a cobrar: {fmtGs(totals.totalGrossPyg)} · Ctrl+Enter confirma
                </p>
              </div>
              <button type="button" onClick={() => setModal(null)} aria-label="Cerrar cobro">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center gap-1.5 text-[12px] font-semibold mb-1">
                  <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Efectivo recibido (Gs.)</span>
                </label>
                <input
                  ref={cashInputRef}
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className={`${INPUT_CLS} tabular-nums`}
                  value={payCash}
                  onChange={(e) => setPayCash(e.target.value)}
                />
                <div className="flex gap-1.5 mt-1.5">
                  <button type="button" onClick={() => setPayCash(String(totals.totalGrossPyg))} className={`${BTN_SECONDARY} min-h-[28px] px-2 text-[11px]`}>
                    Exacto
                  </button>
                  <button type="button" onClick={() => setPayCash(String(Number(payCash || 0) + 50000))} className={`${BTN_SECONDARY} min-h-[28px] px-2 text-[11px] tabular-nums`}>
                    +50k
                  </button>
                  <button type="button" onClick={() => setPayCash(String(Number(payCash || 0) + 100000))} className={`${BTN_SECONDARY} min-h-[28px] px-2 text-[11px] tabular-nums`}>
                    +100k
                  </button>
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-[12px] font-semibold mb-1">
                  <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>SIPAP / QR (Gs.)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className={`${INPUT_CLS} tabular-nums`}
                  value={paySipap}
                  onChange={(e) => setPaySipap(e.target.value)}
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-[12px] font-semibold mb-1">
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tarjeta Débito / Crédito (Gs.)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className={`${INPUT_CLS} tabular-nums`}
                  value={payCard}
                  onChange={(e) => setPayCard(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold mb-1">
                  Cheque diferido (Gs.)
                </label>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className={`${INPUT_CLS} tabular-nums`}
                  value={payCheck}
                  onChange={(e) => setPayCheck(e.target.value)}
                />
              </div>
            </div>

            {!settlement.valid && (
              <p className="text-[12.5px] font-medium text-[#B42318] dark:text-rose-300">
                {settlement.error}
              </p>
            )}

            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/60 p-3.5 grid grid-cols-2 gap-3 tabular-nums">
              <div>
                <span className="text-[11.5px] text-[var(--studio-muted)] block">Saldo restante</span>
                <span className="text-[18px] font-bold text-[var(--studio-ink)]">
                  {fmtGs(settlement.remainingPyg)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[11.5px] text-[var(--studio-muted)] block">Vuelto</span>
                <span className="text-[18px] font-bold text-[#495F08] dark:text-[#CBE766]">
                  {fmtGs(settlement.changePyg)}
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 text-[12.5px] text-[var(--studio-body)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoPrint80mm}
                onChange={(e) => setAutoPrint80mm(e.target.checked)}
                className="w-4 h-4 accent-[#6E8B14]"
              />
              <span>Imprimir automáticamente ticket térmico 80mm al confirmar</span>
            </label>

            <button
              type="submit"
              disabled={busy || !settlement.valid || !settlement.isSettled}
              className={`${BTN_PRIMARY} w-full min-h-[48px]`}
            >
              {busy ? 'Registrando...' : 'Confirmar cobro e imprimir ticket (80mm)'}
            </button>
          </form>
        </div>
      )}

      {/* Modal Ticket 80mm */}
      {modal === 'TICKET' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true">
          <div className={`${CARD_CLS} w-full max-w-sm p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold">Ticket emitido (80mm)</h2>
              <button type="button" onClick={() => setModal(null)} aria-label="Cerrar ticket">
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre">
              {ticketText}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => printPosThermalTicket80mm(ticketText, lastTicketTitle)}
                className={`${BTN_SECONDARY} flex-1`}
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Imprimir 80mm</span>
              </button>
              {lastSaleDoc && (
                <button
                  type="button"
                  onClick={() => setPrintA4Open(true)}
                  className={`${BTN_SECONDARY} flex-1`}
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  <span>A4 / Oficio</span>
                </button>
              )}
              <button type="button" onClick={() => setModal(null)} className={`${BTN_PRIMARY} flex-1`}>
                Nueva venta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Sangría / Ingreso (F4) */}
      {modal === 'MOVEMENT' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleRecordMovement} className={`${CARD_CLS} w-full max-w-sm p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold">Movimiento de caja</h2>
              <button type="button" onClick={() => setModal(null)} aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([
                { id: 'CASH_OUT', label: 'Sangría (Retiro)' },
                { id: 'CASH_IN', label: 'Ingreso cambio' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMovType(opt.id)}
                  className={`min-h-[40px] rounded-[9px] border text-[12.5px] font-semibold cursor-pointer ${
                    movType === opt.id
                      ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                      : 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1">Monto (Gs.)</label>
              <input type="number" min="1" required className={`${INPUT_CLS} tabular-nums`} value={movAmount} onChange={(e) => setMovAmount(e.target.value)} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold mb-1">Motivo</label>
              <input type="text" required placeholder="Ej. Retiro a bóveda / sencillo" className={INPUT_CLS} value={movReason} onChange={(e) => setMovReason(e.target.value)} />
            </div>
            <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
              {busy ? 'Guardando...' : 'Registrar movimiento'}
            </button>
          </form>
        </div>
      )}

      {/* Modales Corte X y Corte Z */}
      {(modal === 'REPORT_X' || modal === 'REPORT_Z') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCloseShiftZ} className={`${CARD_CLS} w-full max-w-md p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-bold">
                {modal === 'REPORT_X' ? 'Corte X (Parcial)' : 'Corte Z (Cierre de turno)'}
              </h2>
              <button type="button" onClick={() => setModal(null)} aria-label="Cerrar">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 text-[13px] tabular-nums">
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Fondo inicial</span>
                <span>{fmtGs(cashSummary.openingFloatPyg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Ventas en efectivo</span>
                <span>{fmtGs(cashSummary.cashSalesPyg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">SIPAP / QR</span>
                <span>{fmtGs(cashSummary.sipapQrSalesPyg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Tarjeta</span>
                <span>{fmtGs(cashSummary.cardSalesPyg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Ingresos de caja</span>
                <span>{fmtGs(cashSummary.totalCashInPyg)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--studio-muted)]">Sangrías / Retiros</span>
                <span>−{fmtGs(cashSummary.totalCashOutPyg)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[var(--studio-border)] font-bold text-[15px]">
                <span>Efectivo esperado</span>
                <span>{fmtGs(cashSummary.expectedDrawerCashPyg)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setModal('GOODS_RECEIPT')}
              className={`${BTN_SECONDARY} w-full justify-between`}
            >
              <span className="inline-flex items-center gap-2">
                <PackagePlus className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                <span>Cargar recepción de mercaderías antes de cerrar</span>
              </span>
              <span className="font-mono text-[11px] text-[var(--studio-muted)]">F6</span>
            </button>

            {modal === 'REPORT_Z' ? (
              <div className="space-y-3 pt-2 border-t border-[var(--studio-border)]">
                <div>
                  <label className="block text-[12px] font-semibold mb-1">
                    Efectivo contado en caja (Gs.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    className={`${INPUT_CLS} tabular-nums`}
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                  />
                </div>
                <div className="flex justify-between text-[13px] font-semibold tabular-nums">
                  <span>Diferencia</span>
                  <span>
                    {fmtGs(cashSummary.variancePyg ?? 0)}{' '}
                    ({cashSummary.varianceStatus === 'EXACT'
                      ? 'Cuadrado'
                      : cashSummary.varianceStatus === 'SURPLUS'
                        ? 'Sobrante'
                        : 'Faltante'})
                  </span>
                </div>
                <button type="submit" disabled={busy} className={`${BTN_PRIMARY} w-full`}>
                  {busy ? 'Cerrando turno...' : 'Confirmar Corte Z y cerrar caja'}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setModal(null)} className={`${BTN_SECONDARY} w-full`}>
                Cerrar vista
              </button>
            )}
          </form>
        </div>
      )}

      <PosGoodsReceiptModal
        open={modal === 'GOODS_RECEIPT'}
        onClose={() => setModal(null)}
        items={rawItems}
        warehouses={warehouses}
        bins={rawBins}
        batches={rawBatches}
        onCompleted={async (msg) => {
          await loadPosAccessAndData();
          emitSittoToast({
            titulo: 'Recepción cargada y catálogo PDV actualizado',
            mensaje: msg,
            nivel: 'success',
          });
        }}
      />

      {lastSaleDoc && (
        <ErpPrintableDocumentModal
          open={printA4Open}
          onClose={() => setPrintA4Open(false)}
          kind="INVOICE"
          company={company}
          documentNumber={lastSaleDoc.voucherNumber}
          timbradoNumber={lastSaleDoc.invoice?.timbradoNumber ?? null}
          issueDate={lastSaleDoc.invoice?.postingDate ?? new Date().toISOString().slice(0, 10)}
          saleCondition={lastSaleDoc.invoice?.pySaleCondition ?? 'CONTADO'}
          receiptNumber={lastSaleDoc.receiptNumber}
          currencyCode={lastSaleDoc.invoice?.currencyCode ?? 'PYG'}
          counterpartyName={lastSaleDoc.customerLabel}
          counterpartyDoc={lastSaleDoc.customerDoc}
          lines={lastSaleDoc.lines.map((l) => ({
            code: l.code,
            description: `${l.name}${l.uomCode && l.uomCode !== 'UN' ? ` (${l.uomCode})` : ''}${l.batchNumber ? ` · Lote ${l.batchNumber}` : ''}`,
            quantity: l.quantity,
            unitPrice: l.unitPriceGrossPyg,
            taxCode: l.vatRate === 10 ? 'IVA10' : l.vatRate === 5 ? 'IVA5' : 'EXENTA',
            lineTotal: Math.round(l.unitPriceGrossPyg * l.quantity),
          }))}
          totals={{
            exentaLc: lastSaleDoc.totals.totalExentaPyg,
            gravada5Lc: lastSaleDoc.totals.totalGravada5Pyg,
            gravada10Lc: lastSaleDoc.totals.totalGravada10Pyg,
            iva5Lc: lastSaleDoc.totals.iva5Pyg,
            iva10Lc: lastSaleDoc.totals.iva10Pyg,
            totalLc: lastSaleDoc.totals.totalGrossPyg,
          }}
          remarks={lastSaleDoc.invoice?.remarks ?? null}
        />
      )}
    </div>
  );
}
