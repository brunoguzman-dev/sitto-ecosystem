'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  History,
  Keyboard,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  LogOut,
  Minus,
  Moon,
  Package,
  PackagePlus,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Split,
  Sun,
  Trash2,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import { ERP_INPUT } from '@/components/erp/ErpUiPrimitives';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import {
  enqueueOfflineSale,
  flushOfflineSalesQueue,
  listOfflineSales,
  type PosOfflineQueuedSale,
} from '@/lib/pos-offline-queue';
import { getActiveErpCompanyId, sittoErpFetch } from '@/lib/sitto-http-client';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import type {
  PosBootstrapPayload,
  PosLastClosedRegisterDto,
  PosOperatorDto,
  PosPaymentSplitMethod,
  PosReprintInvoiceSummaryDto,
  SalesDocHeaderSummaryDto,
  SlsPosSessionDto,
} from '@/modules/sales/mod05-shared';
import {
  buildPosOfflineQrUrl,
  buildPosThermalTicket80mmText,
  computePosCartTotals,
  computePosMultiPaymentSettlement,
  normalizePosInvoiceBuyer,
  POS_PAYMENT_METHOD_LABELS,
  POS_PAYMENT_METHODS,
  type PosCartLine,
  type PosCartTotals,
  type PosCashMovementDto,
  type PosPaymentMethodCode,
  type PosPaymentSplitInput,
} from '@/modules/sales/pos-agile-domain';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { printPosThermalTicket80mm } from './pos-print-80mm';

const PosShiftModals = dynamic(
  () => import('./PosShiftModals').then((m) => m.PosShiftModals),
  { ssr: false }
);

const PosGoodsReceiptModal = dynamic(
  () => import('./PosGoodsReceiptModal').then((m) => m.PosGoodsReceiptModal),
  { ssr: false }
);
const PosReprintModal = dynamic(
  () => import('./PosReprintModal').then((m) => m.PosReprintModal),
  { ssr: false }
);
const PosOperatorPinModal = dynamic(
  () => import('./PosOperatorPinModal').then((m) => m.PosOperatorPinModal),
  { ssr: false }
);
const ErpPrintableDocumentModal = dynamic(
  () =>
    import('@/components/erp/core/ErpPrintableDocumentModal').then(
      (m) => m.ErpPrintableDocumentModal
    ),
  { ssr: false }
);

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
  isInventoryItem: boolean;
  trackingMethod: 'NONE' | 'BATCH' | 'SERIAL';
  popularityScore30d: number;
  stockByWarehouse: Record<number, number>;
  totalStock: number;
  formats: PosUomFormatOption[];
  defaultFormat: PosUomFormatOption;
  batchesByWarehouse: Record<number, PosBatchOption[]>;
  allBatches: PosBatchOption[];
}

interface PaymentSplitDraft {
  key: string;
  method: PosPaymentMethodCode;
  amountStr: string;
  reference: string;
}

interface PrintableSaleSnapshot {
  documentNumber: string;
  timbradoNumber?: string | null;
  timbradoValidFrom?: string | null;
  issueDate: string;
  saleCondition?: string | null;
  receiptNumber?: string | null;
  currencyCode?: string;
  counterpartyName: string;
  counterpartyDoc?: string | null;
  cashierName?: string | null;
  sellerName?: string | null;
  cdc44?: string | null;
  qrUrl?: string | null;
  reprintNumber?: number | null;
  paymentSplits?: Array<{
    method: string;
    label: string;
    amountPyg: number;
    reference?: string | null;
  }>;
  lines: Array<{
    code?: string | null;
    description: string;
    quantity: number | string;
    unitPrice?: number | string;
    taxCode?: string | null;
    lineTotal?: number | string;
  }>;
  totals: {
    exentaLc: number;
    gravada5Lc: number;
    gravada10Lc: number;
    iva5Lc: number;
    iva10Lc: number;
    totalLc: number;
  };
  remarks?: string | null;
}

const CATALOG_PAGE_SIZE = 24;

const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/45';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/60 text-[var(--studio-ink)] text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40';
const INPUT_CLS = ERP_INPUT;
const SELECT_COMPACT_CLS =
  'min-h-[32px] px-2 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[16px] sm:text-[11.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';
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

function makeSplitRow(method: PosPaymentMethodCode, amountPyg: number): PaymentSplitDraft {
  return {
    key: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    method,
    amountStr: amountPyg > 0 ? String(Math.round(amountPyg)) : '',
    reference: '',
  };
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
  | 'GOODS_RECEIPT'
  | 'REPRINT'
  | 'OPERATOR_PIN';

function mapPosCatalogPayload(
  payload: {
    items: PosBootstrapPayload['items'];
    itemPrices: PosBootstrapPayload['itemPrices'];
    warehouseStock: PosBootstrapPayload['warehouseStock'];
    batchStock: PosBootstrapPayload['batchStock'];
  },
  uomMap: Map<number, PosBootstrapPayload['uoms'][number]>,
  uomGroupMap: Map<number, PosBootstrapPayload['uomGroups'][number]>
): PosCatalogProduct[] {
  const priceListMap = new Map<string, number>();
  for (const ip of payload.itemPrices ?? []) {
    const key = `${ip.itemId}::${ip.uomId}`;
    if (!priceListMap.has(key) && Number(ip.price) > 0) {
      priceListMap.set(key, Math.round(Number(ip.price)));
    }
  }

  const whStockByItem = new Map<number, Record<number, number>>();
  for (const ws of payload.warehouseStock ?? []) {
    const curr = whStockByItem.get(ws.itemId) ?? {};
    curr[ws.warehouseId] = (curr[ws.warehouseId] ?? 0) + Number(ws.inStockQty ?? 0);
    whStockByItem.set(ws.itemId, curr);
  }

  const batchesByItemWh = new Map<number, Record<number, PosBatchOption[]>>();
  const allBatchesByItem = new Map<number, PosBatchOption[]>();
  for (const bs of payload.batchStock ?? []) {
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

    const gList = allBatchesByItem.get(bs.itemId) ?? [];
    const existing = gList.find((x) => x.batchNumber === opt.batchNumber);
    if (!existing) {
      gList.push({ ...opt });
    } else {
      existing.onHandQty += opt.onHandQty;
    }
    allBatchesByItem.set(bs.itemId, gList);
  }

  return (payload.items ?? []).map((it) => {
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
        (baseUomId ? priceListMap.get(`${it.itemId}::${baseUomId}`) : undefined) ?? basePrice,
    };

    const formatsMap = new Map<string, PosUomFormatOption>();
    formatsMap.set(baseFormat.uomCode, baseFormat);

    for (const rawLine of grp?.lines ?? []) {
      const altQty = Number(rawLine.altQty ?? 1);
      const baseQty = Number(rawLine.baseQty ?? 1);
      if (!rawLine.altUomId || altQty <= 0 || baseQty <= 0) continue;
      const factor = baseQty / altQty;
      const altUom = uomMap.get(rawLine.altUomId);
      const code = altUom?.uomCode ?? `UOM-${rawLine.altUomId}`;
      const explicitPrice = priceListMap.get(`${it.itemId}::${rawLine.altUomId}`);
      formatsMap.set(code, {
        uomId: rawLine.altUomId,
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
      vatRate: it.taxRatePct === 5 ? 5 : it.taxRatePct === 0 ? 0 : 10,
      isInventoryItem: it.isInventoryItem !== false,
      trackingMethod: it.trackingMethod ?? 'NONE',
      popularityScore30d: Number(it.popularityScore30d ?? 0),
      stockByWarehouse: whStockByItem.get(it.itemId) ?? {},
      totalStock: Number(it.totalInStockQty ?? 0),
      formats,
      defaultFormat,
      batchesByWarehouse: batchesByItemWh.get(it.itemId) ?? {},
      allBatches: allBatchesByItem.get(it.itemId) ?? [],
    };
  });
}

function mergeServerCatalogResults(
  prev: PosCatalogProduct[],
  incoming: PosCatalogProduct[]
): PosCatalogProduct[] {
  if (!incoming.length) return prev;
  const merged = new Map<string, PosCatalogProduct>();
  for (const p of prev) {
    merged.set(p.itemId, p);
  }
  for (const p of incoming) {
    merged.set(p.itemId, p);
  }
  return Array.from(merged.values());
}

export function ErpPosTerminalPage() {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const isDark = temaVisual === 'OSCURO';

  const [session, setSession] = useState<SlsPosSessionDto | null>(null);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [activeTimbrado, setActiveTimbrado] = useState<PosBootstrapPayload['activeTimbrado']>(null);
  const [movements, setMovements] = useState<PosCashMovementDto[]>([]);
  const [paymentTotalsByMethod, setPaymentTotalsByMethod] = useState<
    Record<PosPaymentSplitMethod, string>
  >({
    CASH: '0',
    DEBIT_CARD: '0',
    CREDIT_CARD: '0',
    QR_DEBIT: '0',
    QR_CREDIT: '0',
    TRANSFER_SIPAP: '0',
    CHECK: '0',
  });
  const [operators, setOperators] = useState<PosOperatorDto[]>([]);
  const [operatorToken, setOperatorToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const cid = getActiveErpCompanyId() ?? 'default';
    return window.sessionStorage.getItem(`sitto_pos_op_token_${cid}`);
  });
  const operatorTokenRef = useRef<string | null>(operatorToken);
  const [lastClosedByRegister, setLastClosedByRegister] = useState<
    Record<string, PosLastClosedRegisterDto>
  >({});
  const [posSecurity, setPosSecurity] = useState<{
    canSeeExpectedTotals: boolean;
    hasActiveSupervisors: boolean;
  }>({ canSeeExpectedTotals: true, hasActiveSupervisors: false });
  const [activeCashier, setActiveCashier] = useState<{
    operatorId: number | null;
    userId: number;
    displayName: string;
    role: string;
  }>(() => ({
    operatorId: null,
    userId: 0,
    displayName: sesionAuthActiva?.nombre ?? 'Cajero Principal',
    role: 'CASHIER',
  }));
  const [selectedSellerKey, setSelectedSellerKey] = useState<string>('SAME_AS_CASHIER');

  const persistOperatorToken = useCallback((nextToken: string | null) => {
    operatorTokenRef.current = nextToken;
    setOperatorToken(nextToken);
    if (typeof window === 'undefined') return;
    const cid = getActiveErpCompanyId() ?? 'default';
    const key = `sitto_pos_op_token_${cid}`;
    if (nextToken && nextToken.trim().length > 0) {
      window.sessionStorage.setItem(key, nextToken.trim());
    } else {
      window.sessionStorage.removeItem(key);
    }
  }, []);

  const [rbacInfo, setRbacInfo] = useState<{
    roleCode: string;
    effectivePermissions: string[];
    allowedPosRegisters: string[] | null;
  }>({ roleCode: 'OWNER_ADMIN', effectivePermissions: [], allowedPosRegisters: null });

  const [products, setProducts] = useState<PosCatalogProduct[]>([]);
  const uomMapRef = useRef<Map<number, PosBootstrapPayload['uoms'][number]>>(new Map());
  const uomGroupMapRef = useRef<Map<number, PosBootstrapPayload['uomGroups'][number]>>(new Map());
  const [warehouses, setWarehouses] = useState<PosBootstrapPayload['warehouses']>([]);
  const [activeWarehouseId, setActiveWarehouseId] = useState<number | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [catalogView, setCatalogView] = useState<'GRID' | 'LIST'>('GRID');
  const userPickedViewRef = useRef(false);
  const [catalogPage, setCatalogPage] = useState(0);
  const [activeCatalogIdx, setActiveCatalogIdx] = useState(0);
  const [selectedLineKey, setSelectedLineKey] = useState<string | null>(null);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [autoPrint80mm, setAutoPrint80mm] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState<PosOfflineQueuedSale[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const [printableSnapshot, setPrintableSnapshot] = useState<PrintableSaleSnapshot | null>(null);
  const [printA4Open, setPrintA4Open] = useState(false);

  const [accessState, setAccessState] = useState<{
    checked: boolean;
    account: { handle: string; fullName: string; email: string } | null;
    entitlements: SittoProductEntitlementsDto | null;
    latestRequest: ErpAccessRequestDto | null;
  }>({ checked: false, account: null, entitlements: null, latestRequest: null });

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('Todos');
  const [customerOptions, setCustomerOptions] = useState<
    Array<{ bpCode: string; bpName: string; taxId?: string | null }>
  >([]);
  const [selectedCustomerBpCode, setSelectedCustomerBpCode] = useState<string>('CF-0001');
  const [customerLabel, setCustomerLabel] = useState('Consumidor Final / Innominado');
  const [customerDoc, setCustomerDoc] = useState('');
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [discountDrafts, setDiscountDrafts] = useState<Record<string, string>>({});
  const pendingSelectedLineKeyRef = useRef<string | null | undefined>(undefined);
  const reprintingLastRef = useRef(false);

  useEffect(() => {
    if (pendingSelectedLineKeyRef.current !== undefined) {
      const nextKey = pendingSelectedLineKeyRef.current;
      pendingSelectedLineKeyRef.current = undefined;
      setSelectedLineKey(nextKey);
    }
  }, [cart]);

  const [modal, setModal] = useState<ActiveModal>(null);
  const [busy, setBusy] = useState(false);
  const [ticketText, setTicketText] = useState('');
  const [lastInvoiceDocEntry, setLastInvoiceDocEntry] = useState<number | null>(null);
  const [lastTicketTitle, setLastTicketTitle] = useState('Ticket PDV 80mm');
  const [lastTicketKude, setLastTicketKude] = useState<{
    qrUrl?: string | null;
    cdc44?: string | null;
    reprintNumber?: number | null;
  }>({});
  const [localVoucherSeq, setLocalVoucherSeq] = useState(125);

  // Caja predeterminada para reimpresiones cuando aún no hay turno abierto
  const [openRegister, setOpenRegister] = useState('CAJA-001');

  // Cobro mixto (7 medios)
  const [paymentSplitsDraft, setPaymentSplitsDraft] = useState<PaymentSplitDraft[]>([
    makeSplitRow('CASH', 0),
  ]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const firstPaymentInputRef = useRef<HTMLInputElement>(null);
  const quickMenuRef = useRef<HTMLDivElement>(null);
  const catalogRowRefs = useRef<Array<HTMLDivElement | HTMLButtonElement | null>>([]);
  const cartSelectRefs = useRef<Record<string, HTMLSelectElement | null>>({});
  const checkoutIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const buyerValidation = useMemo(
    () =>
      normalizePosInvoiceBuyer({
        buyerName: customerLabel,
        buyerTaxId: customerDoc,
      }),
    [customerLabel, customerDoc]
  );

  const canAccessErpBackoffice = useMemo(() => {
    if (rbacInfo.effectivePermissions.length === 0) return true;
    return rbacInfo.effectivePermissions.includes('ERP.DASHBOARD.VIEW');
  }, [rbacInfo.effectivePermissions]);

  const canManageOperators = useMemo(() => {
    if (rbacInfo.effectivePermissions.length === 0) return true;
    return (
      rbacInfo.effectivePermissions.includes('POS.SESSION.MANAGE') ||
      rbacInfo.effectivePermissions.includes('ADM.USERS.MANAGE')
    );
  }, [rbacInfo.effectivePermissions]);

  const posCategories = useMemo(() => {
    const uniq = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    return ['Todos', ...uniq];
  }, [products]);

  const loadPosAccessAndData = useCallback(async (overrideToken?: string | null) => {
    setLoadError(null);
    setRefreshingCatalog(true);
    const tokenToSend = overrideToken !== undefined ? overrideToken : operatorTokenRef.current;
    try {
      const [accessRes, bootRes, bpRes] = await Promise.all([
        fetch('/api/v1/iam/id/erp-access-request', {
          credentials: 'same-origin',
          cache: 'no-store',
        }).catch(() => null),
        sittoErpFetch<
          PosBootstrapPayload & {
            company?: Mod01CompanyDto | null;
            rbac?: {
              roleCode: string;
              effectivePermissions: string[];
              allowedPosRegisters: string[] | null;
            };
          }
        >('/api/v1/sales/pos-bootstrap', {
          headers: tokenToSend ? { 'x-pos-operator-token': tokenToSend } : undefined,
        }),
        sittoErpFetch<{ items?: Array<{ bpCode: string; bpName: string; taxId?: string | null }> }>(
          '/api/v1/business-partners?type=CUSTOMER'
        ).catch(() => ({ items: [] })),
      ]);
      if (Array.isArray(bpRes?.items)) {
        setCustomerOptions(bpRes.items);
      }

      if (accessRes && accessRes.ok) {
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

      const fallbackCompany: Mod01CompanyDto | null =
        bootRes.company ??
        (bootRes.companySummary
          ? ({
              companyId: 0,
              companyCode: 'POS',
              legalName: bootRes.companySummary.legalName,
              tradeName: bootRes.companySummary.legalName,
              taxId: bootRes.companySummary.taxId,
              defaultCurrency: 'PYG',
              decimalsAmounts: 0,
              defaultPaperFormat: 'A4',
            } as unknown as Mod01CompanyDto)
          : null);
      setCompany(fallbackCompany);
      setActiveTimbrado(bootRes.activeTimbrado ?? null);
      if (bootRes.rbac) {
        setRbacInfo(bootRes.rbac);
        if (bootRes.rbac.allowedPosRegisters && bootRes.rbac.allowedPosRegisters.length > 0) {
          setOpenRegister(bootRes.rbac.allowedPosRegisters[0]);
        }
      }

      setOperators(bootRes.operators ?? []);
      setLastClosedByRegister(bootRes.lastClosedByRegister ?? {});
      if (bootRes.security) {
        setPosSecurity({
          canSeeExpectedTotals: Boolean(bootRes.security.canSeeExpectedTotals),
          hasActiveSupervisors: Boolean(bootRes.security.hasActiveSupervisors),
        });
        if (bootRes.security.verifiedOperator) {
          const vOp = bootRes.security.verifiedOperator;
          setActiveCashier({
            operatorId: vOp.operatorId,
            userId: vOp.userId,
            displayName: vOp.displayName,
            role: vOp.operatorRole,
          });
        }
      }
      if (bootRes.openSession) {
        setSession(bootRes.openSession);
        setMovements(bootRes.movements ?? []);
        if (!bootRes.security?.verifiedOperator) {
          setActiveCashier((prev) =>
            prev.operatorId
              ? prev
              : {
                  operatorId: bootRes.openSession?.cashierOperatorId ?? null,
                  userId: bootRes.openSession?.cashierUserId ?? 0,
                  displayName: bootRes.openSession?.cashierName ?? prev.displayName,
                  role: 'CASHIER',
                }
          );
        }
      } else {
        setSession(null);
        setMovements([]);
      }
      setPaymentTotalsByMethod(
        bootRes.paymentTotalsByMethod ?? {
          CASH: '0',
          DEBIT_CARD: '0',
          CREDIT_CARD: '0',
          QR_DEBIT: '0',
          QR_CREDIT: '0',
          TRANSFER_SIPAP: '0',
          CHECK: '0',
        }
      );

      const activeWarehouses = (bootRes.warehouses ?? []).filter((w) => w.isActive !== false);
      setWarehouses(activeWarehouses);

      const uomMap = new Map((bootRes.uoms ?? []).map((u) => [u.uomId, u]));
      const uomGroupMap = new Map((bootRes.uomGroups ?? []).map((g) => [g.uomGroupId, g]));
      uomMapRef.current = uomMap;
      uomGroupMapRef.current = uomGroupMap;

      const mappedProducts = mapPosCatalogPayload(bootRes, uomMap, uomGroupMap);

      setProducts(mappedProducts);
      if (!userPickedViewRef.current && mappedProducts.length > 12) {
        setCatalogView('LIST');
      }

      setActiveWarehouseId((prev) => {
        if (prev && activeWarehouses.some((w) => w.warehouseId === prev)) {
          return prev;
        }
        const withStock = activeWarehouses.find((w) =>
          (bootRes.warehouseStock ?? []).some(
            (ws) => ws.warehouseId === w.warehouseId && Number(ws.inStockQty) > 0
          )
        );
        return withStock?.warehouseId ?? activeWarehouses[0]?.warehouseId ?? null;
      });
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

  const resolvedSeller = useMemo(() => {
    if (selectedSellerKey === 'SAME_AS_CASHIER') {
      return {
        userId: activeCashier.userId,
        displayName: activeCashier.displayName,
      };
    }
    const found = operators.find((op) => String(op.operatorId) === selectedSellerKey);
    if (found) {
      return {
        userId: found.userId || activeCashier.userId,
        displayName: found.displayName,
      };
    }
    return {
      userId: activeCashier.userId,
      displayName: activeCashier.displayName,
    };
  }, [activeCashier.displayName, activeCashier.userId, operators, selectedSellerKey]);

  const totals = useMemo(() => computePosCartTotals(cart), [cart]);

  const parsedPaymentSplits = useMemo<PosPaymentSplitInput[]>(
    () =>
      paymentSplitsDraft
        .map((s) => ({
          method: s.method,
          amountPyg: Math.max(0, Math.round(Number(s.amountStr || 0))),
          reference: s.reference.trim() || null,
        }))
        .filter((s) => s.amountPyg > 0),
    [paymentSplitsDraft]
  );

  const settlement = useMemo(
    () => computePosMultiPaymentSettlement(totals.totalGrossPyg, parsedPaymentSplits),
    [totals.totalGrossPyg, parsedPaymentSplits]
  );

  const hasActiveCatalogFilter = search.trim() !== '' || category !== 'Todos';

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
          : prev.findIndex(
              (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === targetKey
            );

        if (existingIdx >= 0) {
          const next = prev.map((l, i) =>
            i === existingIdx ? { ...l, quantity: l.quantity + 1 } : l
          );
          pendingSelectedLineKeyRef.current = targetKey;
          return next;
        }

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
        if (
          prev.some(
            (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === finalKey
          )
        ) {
          const next = prev.map((l) =>
            (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === finalKey
              ? { ...l, quantity: l.quantity + 1 }
              : l
          );
          pendingSelectedLineKeyRef.current = finalKey;
          return next;
        }

        pendingSelectedLineKeyRef.current = finalKey;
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
    setQtyDrafts((prev) => {
      if (!(lineKey in prev)) return prev;
      const next = { ...prev };
      delete next[lineKey];
      return next;
    });
    setCart((prev) =>
      prev
        .map((l) =>
          (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === lineKey
            ? { ...l, quantity: Number((l.quantity + delta).toFixed(3)) }
            : l
        )
        .filter((l) => l.quantity > 0)
    );
  }, []);

  const setLineQty = useCallback((lineKey: string, rawVal: string) => {
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setCart((prev) =>
      prev.map((l) =>
        (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === lineKey
          ? { ...l, quantity: parsed }
          : l
      )
    );
  }, []);

  const setLineDiscount = useCallback((lineKey: string, rawVal: string) => {
    const parsed = Number(rawVal);
    const clamped = Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0;
    setCart((prev) =>
      prev.map((l) =>
        (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === lineKey
          ? { ...l, discountPct: clamped }
          : l
      )
    );
  }, []);

  const removeLine = useCallback((lineKey: string) => {
    setQtyDrafts((prev) => {
      if (!(lineKey in prev)) return prev;
      const next = { ...prev };
      delete next[lineKey];
      return next;
    });
    setDiscountDrafts((prev) => {
      if (!(lineKey in prev)) return prev;
      const next = { ...prev };
      delete next[lineKey];
      return next;
    });
    setCart((prev) => {
      const next = prev.filter(
        (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) !== lineKey
      );
      if (selectedLineKey === lineKey) {
        pendingSelectedLineKeyRef.current = next[next.length - 1]?.lineKey ?? null;
      }
      return next;
    });
  }, [selectedLineKey]);

  const updateLineFormat = useCallback(
    (lineKey: string, uomCode: string) => {
      setQtyDrafts((prev) => {
        if (!(lineKey in prev)) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setDiscountDrafts((prev) => {
        if (!(lineKey in prev)) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setCart((prev) => {
        const idx = prev.findIndex(
          (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === lineKey
        );
        if (idx < 0) return prev;
        const target = prev[idx];
        const prod = productById.get(target.itemId);
        const nextFmt = prod?.formats.find((f) => f.uomCode === uomCode);
        if (!nextFmt) return prev;
        let nextKey = makeLineKey(target.itemId, nextFmt.uomCode, target.batchNumber);
        const dupIdx = prev.findIndex(
          (l, i) =>
            i !== idx &&
            (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === nextKey
        );
        if (dupIdx >= 0 && (prev[dupIdx].discountPct ?? 0) === (target.discountPct ?? 0)) {
          pendingSelectedLineKeyRef.current = nextKey;
          return prev
            .map((l, i) =>
              i === dupIdx ? { ...l, quantity: Number((l.quantity + target.quantity).toFixed(3)) } : l
            )
            .filter((_, i) => i !== idx);
        }
        if (dupIdx >= 0) {
          nextKey = `${nextKey}::${Date.now().toString(36)}-${idx}`;
        }
        pendingSelectedLineKeyRef.current = nextKey;
        const updatedLine: PosCartLine = {
          ...target,
          lineKey: nextKey,
          uomId: nextFmt.uomId,
          uomCode: nextFmt.uomCode,
          uomName: nextFmt.uomName,
          uomFactor: nextFmt.factor,
          unitPriceGrossPyg: nextFmt.unitPriceGrossPyg,
        };
        return prev.map((l, i) => (i === idx ? updatedLine : l));
      });
    },
    [productById]
  );

  const updateLineBatch = useCallback(
    (lineKey: string, batchNumber: string) => {
      setQtyDrafts((prev) => {
        if (!(lineKey in prev)) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setDiscountDrafts((prev) => {
        if (!(lineKey in prev)) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setCart((prev) => {
        const idx = prev.findIndex(
          (l) => (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === lineKey
        );
        if (idx < 0) return prev;
        const target = prev[idx];
        const prod = productById.get(target.itemId);
        const batches = prod ? getProductBatches(prod) : [];
        const picked = batchNumber
          ? batches.find((b) => b.batchNumber === batchNumber) ?? null
          : null;
        let nextKey = makeLineKey(target.itemId, target.uomCode, picked?.batchNumber ?? null);
        const dupIdx = prev.findIndex(
          (l, i) =>
            i !== idx &&
            (l.lineKey ?? makeLineKey(l.itemId, l.uomCode, l.batchNumber)) === nextKey
        );
        if (dupIdx >= 0 && (prev[dupIdx].discountPct ?? 0) === (target.discountPct ?? 0)) {
          pendingSelectedLineKeyRef.current = nextKey;
          return prev
            .map((l, i) =>
              i === dupIdx ? { ...l, quantity: Number((l.quantity + target.quantity).toFixed(3)) } : l
            )
            .filter((_, i) => i !== idx);
        }
        if (dupIdx >= 0) {
          nextKey = `${nextKey}::${Date.now().toString(36)}-${idx}`;
        }
        pendingSelectedLineKeyRef.current = nextKey;
        const updatedLine: PosCartLine = {
          ...target,
          lineKey: nextKey,
          batchId: picked?.batchId ?? null,
          batchNumber: picked?.batchNumber ?? null,
          batchExpirationDate: picked?.expirationDate ?? null,
        };
        return prev.map((l, i) => (i === idx ? updatedLine : l));
      });
    },
    [getProductBatches, productById]
  );

  const stockWarnings = useMemo(() => {
    const warnings: string[] = [];
    for (const [itemId, usedQty] of Array.from(cartUsage.byItem.entries())) {
      const prod = productById.get(itemId);
      if (!prod || !prod.isInventoryItem) continue;
      const avail = getProductStock(prod);
      if (usedQty > avail) {
        warnings.push(
          `${prod.name}: requerido ${fmtQty(usedQty)} UN, disponible en depósito ${fmtQty(avail)} UN.`
        );
      }
    }
    for (const [bKey, usedQty] of Array.from(cartUsage.byBatch.entries())) {
      const [itemId, batchNum] = bKey.split('::');
      const prod = productById.get(itemId);
      if (!prod || !prod.isInventoryItem) continue;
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
    if (!session || session.status !== 'OPEN' || !activeCashier.displayName.trim()) {
      setModal('OPEN_SESSION');
      emitSittoToast({
        titulo: 'Turno de caja requerido',
        mensaje: 'Abrí un turno con cajero verificado antes de registrar cobros.',
        nivel: 'warning',
      });
      return;
    }
    if (cart.length === 0) {
      emitSittoToast({ titulo: 'Agregá al menos un producto al ticket', nivel: 'info' });
      return;
    }
    if (!buyerValidation.valid) {
      emitSittoToast({
        titulo: 'Datos fiscales del comprador incompletos',
        mensaje: buyerValidation.error ?? 'Verificá el RUC/CI y nombre del cliente.',
        nivel: 'warning',
      });
      return;
    }
    setPaymentSplitsDraft([makeSplitRow('CASH', totals.totalGrossPyg)]);
    setModal('PAYMENT');
    window.setTimeout(() => {
      firstPaymentInputRef.current?.focus();
      firstPaymentInputRef.current?.select();
    }, 45);
  }, [session, activeCashier.displayName, cart.length, buyerValidation, totals.totalGrossPyg]);

  const handleQuickAddPaymentMethod = (method: PosPaymentMethodCode) => {
    setPaymentSplitsDraft((prev) => {
      if (prev.length === 1 && prev[0].method === 'CASH' && Number(prev[0].amountStr || 0) === totals.totalGrossPyg && settlement.isSettled) {
        return [{ ...prev[0], method }];
      }
      const rem = settlement.remainingPyg;
      const existingIdx = prev.findIndex((r) => r.method === method && Number(r.amountStr || 0) === 0);
      if (existingIdx >= 0) {
        return prev.map((r, i) =>
          i === existingIdx ? { ...r, amountStr: String(rem > 0 ? rem : 0) } : r
        );
      }
      return [...prev, makeSplitRow(method, rem > 0 ? rem : 0)];
    });
  };

  const handleReprintLastTicket = useCallback(async () => {
    if (reprintingLastRef.current) return;
    if (!ticketText) {
      setModal('REPRINT');
      return;
    }
    reprintingLastRef.current = true;
    try {
      let nextReprintNo = lastTicketKude.reprintNumber ?? null;
      if (lastInvoiceDocEntry) {
        try {
          const res = await sittoErpFetch<{ reprintNumber: number }>('/api/v1/sales/pos-reprints', {
            method: 'POST',
            body: JSON.stringify({
              docEntry: lastInvoiceDocEntry,
              paperFormat: '80MM',
              printedByUserId: activeCashier.userId,
              printedByName: activeCashier.displayName,
            }),
          });
          nextReprintNo = res.reprintNumber;
          setLastTicketKude((prev) => ({ ...prev, reprintNumber: nextReprintNo }));
        } catch {
          // Offline / error de red no bloquea la reimpresión local del último comprobante
        }
      } else {
        nextReprintNo = (lastTicketKude.reprintNumber ?? 0) + 1;
        setLastTicketKude((prev) => ({ ...prev, reprintNumber: nextReprintNo }));
      }
      void printPosThermalTicket80mm(ticketText, lastTicketTitle, {
        ...lastTicketKude,
        reprintNumber: nextReprintNo,
      });
      emitSittoToast({
        titulo: nextReprintNo ? `Enviando copia #${nextReprintNo} (80mm)` : 'Enviando copia 80mm a impresora',
        nivel: 'success',
      });
    } finally {
      reprintingLastRef.current = false;
    }
  }, [activeCashier.displayName, activeCashier.userId, lastInvoiceDocEntry, lastTicketKude, lastTicketTitle, ticketText]);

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

      if (ev.key === 'F7') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        setModal('REPRINT');
        return;
      }

      if (ev.key === 'F8') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        if (session?.status === 'OPEN') {
          setModal('REPORT_Z');
        } else {
          setModal('OPEN_SESSION');
        }
        return;
      }

      if (ev.key === 'F9') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        void handleReprintLastTicket();
        return;
      }

      if (ev.key === 'F10') {
        ev.preventDefault();
        setQuickMenuOpen(false);
        setModal('OPERATOR_PIN');
        return;
      }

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

  const searchServerCatalog = useCallback(
    async (query: string): Promise<PosCatalogProduct[]> => {
      const qTrim = query.trim();
      if (!qTrim) return [];
      const whParam = activeWarehouseId ? `&warehouseId=${activeWarehouseId}` : '';
      const res = await sittoErpFetch<{
        items: PosBootstrapPayload['items'];
        itemPrices: PosBootstrapPayload['itemPrices'];
        warehouseStock: PosBootstrapPayload['warehouseStock'];
        batchStock: PosBootstrapPayload['batchStock'];
      }>(`/api/v1/sales/pos-catalog?q=${encodeURIComponent(qTrim)}&limit=15${whParam}`);
      const mapped = mapPosCatalogPayload(res, uomMapRef.current, uomGroupMapRef.current);
      if (mapped.length > 0) {
        setProducts((prev) => mergeServerCatalogResults(prev, mapped));
      }
      return mapped;
    },
    [activeWarehouseId]
  );

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2 || filteredProducts.length >= 5) return;
    const timer = window.setTimeout(() => {
      void searchServerCatalog(q).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filteredProducts.length, search, searchServerCatalog]);

  const handleSearchKeyDown = async (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const q = search.trim().toLowerCase();
    let exact: PosCatalogProduct | undefined = q
      ? products.find(
          (p) => p.barcode.toLowerCase() === q || p.code.toLowerCase() === q
        ) ?? pagedProducts[activeCatalogIdx] ?? filteredProducts[0]
      : pagedProducts[activeCatalogIdx];
    if (!exact && q) {
      try {
        const remote = await searchServerCatalog(search.trim());
        exact =
          remote.find(
            (p) => p.barcode.toLowerCase() === q || p.code.toLowerCase() === q
          ) ?? remote[0];
      } catch {
        exact = undefined;
      }
    }
    if (exact) {
      addProductToCart(exact);
      if (q) setSearch('');
      emitSittoToast({ titulo: `Agregado: ${exact.name}`, nivel: 'success' });
    } else if (q) {
      emitSittoToast({
        titulo: 'Código o artículo no encontrado',
        mensaje: `No existe coincidencia activa para "${search.trim()}".`,
        nivel: 'warning',
      });
    }
  };

  const refreshOfflineQueue = useCallback(() => {
    setOfflineQueue(listOfflineSales());
  }, []);

  const syncOfflineQueue = useCallback(
    async (silent = false) => {
      const pending = listOfflineSales();
      if (pending.length === 0) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!silent) {
          emitSittoToast({
            titulo: 'Sin conexión a internet',
            mensaje: 'La cola offline se sincronizará automáticamente al volver la red.',
            nivel: 'warning',
          });
        }
        return;
      }
      setSyncingQueue(true);
      try {
        const result = await flushOfflineSalesQueue(async (queuedItem) => {
          await sittoErpFetch('/api/v1/sales/invoices/with-payment', {
            method: 'POST',
            skipIdempotencyKey: true,
            headers: {
              'Idempotency-Key': queuedItem.idempotencyKey,
              ...(operatorTokenRef.current
                ? { 'x-pos-operator-token': operatorTokenRef.current }
                : {}),
            },
            body: queuedItem.payloadJson,
          });
        });
        refreshOfflineQueue();
        if (result.synced > 0) {
          await loadPosAccessAndData();
          emitSittoToast({
            titulo: `Cola sincronizada (${result.synced})`,
            mensaje:
              result.remaining > 0
                ? `${result.synced} venta(s) enviadas. Quedan ${result.remaining} pendiente(s).`
                : 'Todas las ventas offline se registraron en el servidor.',
            nivel: result.remaining > 0 ? 'warning' : 'success',
          });
        } else if (!silent && result.failed > 0) {
          emitSittoToast({
            titulo: 'No se pudo sincronizar la cola',
            mensaje: `${result.failed} comprobante(s) siguen en espera.`,
            nivel: 'error',
          });
        }
      } finally {
        setSyncingQueue(false);
      }
    },
    [loadPosAccessAndData, refreshOfflineQueue]
  );

  useEffect(() => {
    refreshOfflineQueue();
    if (typeof window === 'undefined') return;
    setIsOnline(window.navigator.onLine);
    const onOnline = () => {
      setIsOnline(true);
      void syncOfflineQueue(false);
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshOfflineQueue, syncOfflineQueue]);

  const handleConfirmSale = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!session || session.status !== 'OPEN' || !activeCashier.displayName.trim()) {
      setModal('OPEN_SESSION');
      emitSittoToast({
        titulo: 'Turno cerrado o sin cajero',
        mensaje: 'Abrí una sesión de caja antes de emitir comprobantes.',
        nivel: 'warning',
      });
      return;
    }
    if (!buyerValidation.valid) {
      emitSittoToast({
        titulo: 'Datos fiscales del comprador inválidos',
        mensaje: buyerValidation.error ?? 'Verificá RUC o razón social antes de cobrar.',
        nivel: 'warning',
      });
      return;
    }
    if (!settlement.valid || !settlement.isSettled) return;
    setBusy(true);
    let requestBodyJson = '';
    let idempKey = '';
    let fallbackVoucher = '';
    try {
      const fingerprint = JSON.stringify({
        s: session.sessionId,
        bp: selectedCustomerBpCode || 'CF-0001',
        b: buyerValidation.buyerTaxId,
        n: buyerValidation.buyerName,
        wh: activeWarehouseId,
        sel: resolvedSeller.userId,
        l: cart.map((c) => [
          c.code,
          c.quantity,
          c.unitPriceGrossPyg,
          c.discountPct ?? 0,
          c.batchNumber ?? '',
          c.uomCode ?? '',
        ]),
        p: settlement.splits.map((sp) => [sp.method, sp.amountPyg, sp.reference ?? '']),
      });
      if (!checkoutIdempotencyRef.current || checkoutIdempotencyRef.current.fingerprint !== fingerprint) {
        const genKey =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `pos-${crypto.randomUUID()}`
            : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        checkoutIdempotencyRef.current = { fingerprint, key: genKey };
      }
      idempKey = checkoutIdempotencyRef.current.key;
      const headers: Record<string, string> = {
        'Idempotency-Key': idempKey,
        ...(operatorToken ? { 'x-pos-operator-token': operatorToken } : {}),
      };

      fallbackVoucher = `001-001-${String(localVoucherSeq).padStart(7, '0')}`;
      requestBodyJson = JSON.stringify({
        invoice: {
          bpCode: selectedCustomerBpCode || 'CF-0001',
          buyerName: buyerValidation.buyerName,
          buyerTaxId: buyerValidation.buyerTaxId,
          docType: 'ITEM',
          isPosInvoicePayment: true,
          priceIncludesTax: true,
          pySaleCondition: 'CONTADO',
          posSessionId: session.sessionId,
          cashierUserId: activeCashier.userId,
          cashierName: activeCashier.displayName,
          sellerUserId: resolvedSeller.userId,
          sellerName: resolvedSeller.displayName,
          postingDate: new Date().toISOString().slice(0, 10),
          currencyCode: 'PYG',
          remarks: `PDV ${session.registerCode} · ${buyerValidation.buyerName} (${buyerValidation.buyerTaxId})`,
          lines: cart.map((l) => ({
            itemCode: l.code,
            description: l.uomCode && l.uomCode !== 'UN' ? `${l.name} (${l.uomCode})` : l.name,
            warehouseId: activeWarehouseId,
            warehouseCode: activeWarehouse?.warehouseCode,
            quantity: String(l.quantity),
            discountPct: String(l.discountPct ?? 0),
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
          paymentSplits: settlement.splits,
          posSessionId: session.sessionId,
        },
      });
      const res = await sittoErpFetch<{
        invoice: SalesDocHeaderSummaryDto;
        paymentTransId: number;
        reconNum: number;
        receiptNumber: string;
        changeGivenLc: string;
      }>('/api/v1/sales/invoices/with-payment', {
        method: 'POST',
        skipIdempotencyKey: true,
        headers,
        body: requestBodyJson,
      });
      checkoutIdempotencyRef.current = null;
      setLastInvoiceDocEntry(res.invoice?.docEntry ?? null);
      await loadPosAccessAndData();

      const voucher = res.invoice?.pyVoucherNumber || `#${res.invoice?.docNum ?? fallbackVoucher}`;
      const issuerName = company?.legalName || company?.tradeName || 'Sitto ERP';
      const issuerAddress = [company?.addressStreet, company?.pyCityName ?? company?.addressCity]
        .filter(Boolean)
        .join(' · ');
      const issuerRuc = company?.taxId || undefined;
      const snapshotLines = [...cart];
      const snapshotTotals = { ...totals };
      const snapshotCustomer = res.invoice?.bpName?.trim() || buyerValidation.buyerName;
      const snapshotDoc = res.invoice?.bpTaxId?.trim() || buyerValidation.buyerTaxId || null;
      const snapshotSplits = settlement.splits.map((s) => ({
        method: s.method,
        label: POS_PAYMENT_METHOD_LABELS[s.method] ?? s.method,
        amountPyg: s.amountPyg,
        reference: s.reference ?? null,
      }));
      const issuedIso = res.invoice?.postingDate ?? new Date().toISOString().slice(0, 10);
      const cdc44 = res.invoice?.sifenDocument?.cdc44 ?? res.invoice?.sifenCdc44 ?? null;
      const qrUrl = buildPosOfflineQrUrl({
        ruc: issuerRuc ?? null,
        voucherNumber: voucher,
        timbradoNumber: res.invoice?.timbradoNumber ?? activeTimbrado?.timbradoNumber ?? null,
        totalPyg: snapshotTotals.totalGrossPyg,
        issuedAtIso: issuedIso,
        cdc44,
        existingQrUrl: res.invoice?.sifenDocument?.qrUrl ?? res.invoice?.sifenQrUrl ?? null,
      });

      const txt = buildPosThermalTicket80mmText({
        companyName: issuerName,
        tradeName: company?.tradeName ?? null,
        companyRuc: issuerRuc,
        companyAddress: issuerAddress || null,
        companyPhone: company?.phone ?? null,
        timbradoNumber: res.invoice?.timbradoNumber ?? activeTimbrado?.timbradoNumber ?? null,
        timbradoValidFrom: activeTimbrado?.validFrom ?? null,
        saleCondition: res.invoice?.pySaleCondition ?? 'CONTADO',
        receiptNumber: res.receiptNumber,
        registerCode: session.registerCode,
        voucherNumber: voucher,
        issuedAt: new Date(),
        customerLabel: snapshotCustomer,
        customerDoc: snapshotDoc,
        cashierName: activeCashier.displayName,
        sellerName: resolvedSeller.displayName,
        cdc44,
        fiscalMode: 'OFFLINE_VALIDATED',
        lines: snapshotLines,
        totals: snapshotTotals,
        settlement,
        paymentSplits: settlement.splits,
      });

      const printTitle = `Ticket ${voucher}`;
      setTicketText(txt);
      setLastTicketTitle(printTitle);
      setLastTicketKude({ qrUrl, cdc44, reprintNumber: null });
      setPrintableSnapshot({
        documentNumber: voucher,
        timbradoNumber: res.invoice?.timbradoNumber ?? activeTimbrado?.timbradoNumber ?? null,
        timbradoValidFrom: activeTimbrado?.validFrom ?? null,
        issueDate: issuedIso,
        saleCondition: res.invoice?.pySaleCondition ?? 'CONTADO',
        receiptNumber: res.receiptNumber,
        currencyCode: res.invoice?.currencyCode ?? 'PYG',
        counterpartyName: snapshotCustomer,
        counterpartyDoc: snapshotDoc,
        cashierName: activeCashier.displayName,
        sellerName: resolvedSeller.displayName,
        cdc44,
        qrUrl,
        reprintNumber: null,
        paymentSplits: snapshotSplits,
        lines: snapshotLines.map((l) => ({
          code: l.code,
          description: `${l.name}${l.uomCode && l.uomCode !== 'UN' ? ` (${l.uomCode})` : ''}${l.batchNumber ? ` · Lote ${l.batchNumber}` : ''}`,
          quantity: l.quantity,
          unitPrice: l.unitPriceGrossPyg,
          discountPct: l.discountPct ?? 0,
          taxCode: l.vatRate === 10 ? 'IVA10' : l.vatRate === 5 ? 'IVA5' : 'EXENTA',
          lineTotal: Math.round(
            l.unitPriceGrossPyg * l.quantity * (1 - Math.min(100, Math.max(0, l.discountPct ?? 0)) / 100)
          ),
        })),
        totals: {
          exentaLc: snapshotTotals.totalExentaPyg,
          gravada5Lc: snapshotTotals.totalGravada5Pyg,
          gravada10Lc: snapshotTotals.totalGravada10Pyg,
          iva5Lc: snapshotTotals.iva5Pyg,
          iva10Lc: snapshotTotals.iva10Pyg,
          totalLc: snapshotTotals.totalGrossPyg,
        },
        remarks: res.invoice?.remarks ?? null,
      });
      setLocalVoucherSeq((n) => n + 1);
      setCart([]);
      setQtyDrafts({});
      setDiscountDrafts({});
      setSelectedCustomerBpCode('CF-0001');
      setCustomerLabel('Consumidor Final / Innominado');
      setCustomerDoc('');
      setSelectedLineKey(null);
      setModal('TICKET');

      if (autoPrint80mm) {
        void printPosThermalTicket80mm(txt, printTitle, { qrUrl, cdc44, reprintNumber: null });
      }

      emitSittoToast({
        titulo: 'Venta registrada',
        mensaje: `Comprobante ${voucher} · ${fmtGs(snapshotTotals.totalGrossPyg)}`,
        nivel: 'success',
      });
    } catch (err) {
      const isOfflineNetworkError =
        Boolean(requestBodyJson && idempKey) &&
        ((typeof navigator !== 'undefined' && !navigator.onLine) ||
          err instanceof TypeError ||
          (err instanceof Error &&
            /failed to fetch|network|fetch|load failed|timeout|502|503|504/i.test(err.message)));

      if (isOfflineNetworkError) {
        const nextQueue = enqueueOfflineSale({
          queueId: idempKey,
          idempotencyKey: idempKey,
          queuedAtIso: new Date().toISOString(),
          payloadJson: requestBodyJson,
          buyerName: buyerValidation.buyerName,
          totalGrossPyg: totals.totalGrossPyg,
          voucherPreview: fallbackVoucher,
        });
        setOfflineQueue(nextQueue);
        const offlineVoucher = `${fallbackVoucher} (OFFLINE)`;
        const snapshotLines = [...cart];
        const snapshotTotals = { ...totals };
        const issuerName = company?.legalName || company?.tradeName || 'Sitto ERP';
        const issuerAddress = [company?.addressStreet, company?.pyCityName ?? company?.addressCity]
          .filter(Boolean)
          .join(' · ');
        const offlineTxt = buildPosThermalTicket80mmText({
          companyName: issuerName,
          tradeName: company?.tradeName ?? null,
          companyRuc: company?.taxId ?? undefined,
          companyAddress: issuerAddress || null,
          companyPhone: company?.phone ?? null,
          timbradoNumber: activeTimbrado?.timbradoNumber ?? null,
          timbradoValidFrom: activeTimbrado?.validFrom ?? null,
          saleCondition: 'CONTADO',
          receiptNumber: `OFF-${Date.now().toString(36).toUpperCase()}`,
          registerCode: session.registerCode,
          voucherNumber: offlineVoucher,
          issuedAt: new Date(),
          customerLabel: buyerValidation.buyerName,
          customerDoc: buyerValidation.buyerTaxId || null,
          cashierName: activeCashier.displayName,
          sellerName: resolvedSeller.displayName,
          cdc44: null,
          fiscalMode: 'OFFLINE_VALIDATED',
          lines: snapshotLines,
          totals: snapshotTotals,
          settlement,
          paymentSplits: settlement.splits,
        });
        setTicketText(offlineTxt);
        setLastTicketTitle(`Contingencia ${offlineVoucher}`);
        setLastInvoiceDocEntry(null);
        setPrintableSnapshot(null);
        setLastTicketKude({ qrUrl: null, cdc44: null, reprintNumber: null });
        checkoutIdempotencyRef.current = null;
        setLocalVoucherSeq((n) => n + 1);
        setCart([]);
        setQtyDrafts({});
        setDiscountDrafts({});
        setSelectedCustomerBpCode('CF-0001');
        setCustomerLabel('Consumidor Final / Innominado');
        setCustomerDoc('');
        setSelectedLineKey(null);
        setModal('TICKET');
        emitSittoToast({
          titulo: 'Venta guardada en cola offline',
          mensaje: `Sin red: comprobante ${offlineVoucher} listo para sincronizar al reconectar.`,
          nivel: 'warning',
        });
      } else {
        emitSittoToast({
          titulo: 'No se pudo confirmar el cobro',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenA4Reprint = (inv: PosReprintInvoiceSummaryDto, reprintNumber: number) => {
    const invLines: PosCartLine[] = (inv.lines ?? []).map((l) => {
      const tc = String(l.taxCode ?? 'IVA10').toUpperCase();
      const qty = Number(l.quantity) > 0 ? Number(l.quantity) : 1;
      const persistedGross = Number(l.lineTotalDoc) + Number(l.taxAmountDoc);
      const lineGross = Number.isFinite(persistedGross)
        ? Math.round(persistedGross)
        : Math.round(Number(l.unitPrice || 0) * qty);
      const discountPct = Number(l.discountPct ?? 0);
      const unitPriceGross =
        persistedGross === 0 && discountPct === 0
          ? 0
          : Number(l.unitPrice || 0) > 0
            ? Math.round(Number(l.unitPrice))
            : Math.round(lineGross / qty);
      return {
        itemId: String(l.itemId ?? l.lineNum),
        code: l.itemCode ?? String(l.lineNum),
        name: l.description,
        unitPriceGrossPyg: unitPriceGross,
        quantity: qty,
        discountPct,
        vatRate: tc === 'IVA5' ? 5 : tc === 'EXENTA' || tc === 'EXENTO' ? 0 : 10,
      };
    });
    const invTotals = computePosCartTotals(invLines);
    const voucher = inv.pyVoucherNumber || `#${inv.docNum}`;
    const qrUrl = buildPosOfflineQrUrl({
      ruc: company?.taxId ?? null,
      voucherNumber: voucher,
      timbradoNumber: inv.timbradoNumber ?? activeTimbrado?.timbradoNumber ?? null,
      totalPyg: Number(inv.docTotalDoc || invTotals.totalGrossPyg),
      issuedAtIso: inv.postingDate,
      cdc44: inv.sifenCdc44 ?? null,
      existingQrUrl: inv.sifenQrUrl ?? null,
    });
    setPrintableSnapshot({
      documentNumber: voucher,
      timbradoNumber: inv.timbradoNumber,
      timbradoValidFrom: activeTimbrado?.validFrom ?? inv.timbradoValidFrom ?? null,
      issueDate: inv.postingDate,
      saleCondition: inv.pySaleCondition,
      receiptNumber: inv.receiptNumber,
      currencyCode: inv.currencyCode,
      counterpartyName: inv.bpName,
      counterpartyDoc: inv.bpTaxId,
      cashierName: inv.cashierName,
      sellerName: inv.sellerName,
      cdc44: inv.sifenCdc44,
      qrUrl,
      reprintNumber,
      paymentSplits: inv.paymentSplits.map((s) => ({
        method: s.method,
        label: POS_PAYMENT_METHOD_LABELS[s.method as PosPaymentMethodCode] ?? s.method,
        amountPyg: Math.round(Number(s.amountLc || s.amountDoc || 0)),
        reference: s.referenceText ?? null,
      })),
      lines: inv.lines.map((l) => {
        const qty = Number(l.quantity) > 0 ? Number(l.quantity) : 1;
        const persistedGross = Number(l.lineTotalDoc) + Number(l.taxAmountDoc);
        const lineGross = Number.isFinite(persistedGross)
          ? Math.round(persistedGross)
          : Math.round(Number(l.unitPrice || 0) * qty);
        const discountPct = Number(l.discountPct ?? 0);
        const unitPriceGross =
          persistedGross === 0 && discountPct === 0
            ? 0
            : Number(l.unitPrice || 0) > 0
              ? Math.round(Number(l.unitPrice))
              : Math.round(lineGross / qty);
        return {
          code: l.itemCode,
          description: l.description,
          quantity: l.quantity,
          unitPrice: String(unitPriceGross),
          discountPct,
          taxCode: l.taxCode,
          lineTotal: lineGross,
        };
      }),
      totals: {
        exentaLc: invTotals.totalExentaPyg,
        gravada5Lc: invTotals.totalGravada5Pyg,
        gravada10Lc: invTotals.totalGravada10Pyg,
        iva5Lc: invTotals.iva5Pyg,
        iva10Lc: invTotals.iva10Pyg,
        totalLc: Number(inv.docTotalDoc || invTotals.totalGrossPyg),
      },
    });
    setModal(null);
    setPrintA4Open(true);
  };

  const TicketContent = (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-[var(--studio-border)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="pos-customer" className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
            Cliente y trazabilidad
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
        {customerOptions.length > 0 && (
          <select
            aria-label="Seleccionar cliente registrado"
            value={selectedCustomerBpCode}
            onChange={(e) => {
              const code = e.target.value;
              setSelectedCustomerBpCode(code);
              if (code === 'CF-0001') {
                setCustomerLabel('Consumidor Final / Innominado');
                setCustomerDoc('');
              } else {
                const picked = customerOptions.find((c) => c.bpCode === code);
                if (picked) {
                  setCustomerLabel(picked.bpName);
                  setCustomerDoc(picked.taxId ?? '');
                }
              }
            }}
            className={`${SELECT_COMPACT_CLS} w-full font-semibold`}
          >
            <option value="CF-0001">Consumidor Final / Innominado</option>
            {customerOptions
              .filter((c) => c.bpCode !== 'CF-0001')
              .map((c) => (
                <option key={c.bpCode} value={c.bpCode}>
                  {c.bpName}{c.taxId ? ` · RUC ${c.taxId}` : ''}
                </option>
              ))}
          </select>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            id="pos-customer"
            type="text"
            placeholder="Razón social / Nombre"
            value={customerLabel}
            onChange={(e) => {
              setCustomerLabel(e.target.value);
              setSelectedCustomerBpCode('CF-0001');
            }}
            className={`${INPUT_CLS} min-h-[36px] sm:text-[12.5px]`}
          />
          <input
            type="text"
            placeholder="RUC o CI (opcional)"
            value={customerDoc}
            onChange={(e) => {
              setCustomerDoc(e.target.value);
              setSelectedCustomerBpCode('CF-0001');
            }}
            aria-invalid={!buyerValidation.valid}
            className={`${INPUT_CLS} min-h-[36px] sm:text-[12.5px] font-mono ${!buyerValidation.valid ? 'border-rose-500/70' : ''}`}
            aria-label="Documento del cliente"
          />
        </div>
        {!buyerValidation.valid && buyerValidation.error && (
          <p className="text-[11.5px] text-rose-600 dark:text-rose-400 font-medium" role="alert">
            {buyerValidation.error}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 text-[11.5px]">
          <span className="text-[var(--studio-muted)] shrink-0">ATC / Vendedor:</span>
          <select
            aria-label="Vendedor o ATC asignado a la venta"
            value={selectedSellerKey}
            onChange={(e) => setSelectedSellerKey(e.target.value)}
            className={`${SELECT_COMPACT_CLS} flex-1 min-w-0 font-semibold`}
          >
            <option value="SAME_AS_CASHIER">
              Mismo cajero ({activeCashier.displayName})
            </option>
            {operators.map((op) => (
              <option key={op.operatorId} value={String(op.operatorId)}>
                {op.displayName} ({op.operatorRole === 'ATC_SELLER' ? 'ATC' : op.operatorCode})
              </option>
            ))}
          </select>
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
                tabIndex={0}
                role="button"
                onClick={() => setSelectedLineKey(lineKey)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedLineKey(lineKey);
                  }
                }}
                className={`rounded-[10px] border p-2.5 space-y-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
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
                      className="min-w-[30px] min-h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Cantidad de ${line.name}`}
                      value={qtyDrafts[lineKey] ?? String(line.quantity)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setQtyDrafts((prev) => ({ ...prev, [lineKey]: raw }));
                        const normalized = raw.replace(',', '.').trim();
                        if (normalized !== '' && !normalized.endsWith('.')) {
                          setLineQty(lineKey, normalized);
                        }
                      }}
                      onBlur={() =>
                        setQtyDrafts((prev) => {
                          if (!(lineKey in prev)) return prev;
                          const next = { ...prev };
                          delete next[lineKey];
                          return next;
                        })
                      }
                      className="w-12 h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-center text-[16px] sm:text-[12.5px] font-bold tabular-nums text-[var(--studio-ink)] px-1"
                    />
                    <button
                      type="button"
                      aria-label={`Sumar ${line.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLineQty(lineKey, 1);
                      }}
                      className="min-w-[30px] min-h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="text"
                      inputMode="decimal"
                      title="% Descuento"
                      aria-label={`Descuento % de ${line.name}`}
                      placeholder="%"
                      value={discountDrafts[lineKey] ?? String(line.discountPct ?? 0)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDiscountDrafts((prev) => ({ ...prev, [lineKey]: raw }));
                        const normalized = raw.replace(',', '.').trim();
                        if (normalized === '') {
                          setLineDiscount(lineKey, '0');
                        } else if (!normalized.endsWith('.')) {
                          const parsed = Number(normalized);
                          if (Number.isFinite(parsed)) {
                            setLineDiscount(lineKey, normalized);
                          }
                        }
                      }}
                      onBlur={() =>
                        setDiscountDrafts((prev) => {
                          if (!(lineKey in prev)) return prev;
                          const next = { ...prev };
                          delete next[lineKey];
                          return next;
                        })
                      }
                      className="w-11 h-[30px] rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-center text-[16px] sm:text-[11.5px] tabular-nums text-[var(--studio-muted)] px-1"
                    />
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
      {/* Topbar compacta adaptada al rol (aislada para CASHIER_POS / ATC_SELLER) */}
      <header className="sticky top-0 z-30 min-h-14 px-3 sm:px-4 py-1.5 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {canAccessErpBackoffice ? (
            <Link href="/erp/sales" className={`${BTN_SECONDARY} min-h-[36px] px-2.5 shrink-0`}>
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">ERP</span>
            </Link>
          ) : (
            <Link href="/erp/gate" className={`${BTN_SECONDARY} min-h-[36px] px-2.5 shrink-0`}>
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Salir</span>
            </Link>
          )}
          <div className="min-w-0">
            <h1 className="text-[14px] sm:text-[15px] font-bold truncate leading-tight tabular-nums">
              {session ? `${session.registerCode} · Turno #${session.sessionId}` : 'Caja PDV'}
            </h1>
            {loadError ? (
              <span className="text-[10.5px] text-rose-600 dark:text-rose-400 block leading-tight truncate max-w-[260px]">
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
          {!isOnline && (
            <span
              role="status"
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-[8px] border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[11px] font-bold"
            >
              <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Offline</span>
            </span>
          )}

          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={syncingQueue}
              onClick={() => void syncOfflineQueue(false)}
              className={`${BTN_SECONDARY} min-h-[36px] px-2.5 border-amber-500/45 text-amber-600 dark:text-amber-300 tabular-nums`}
              title="Sincronizar ventas pendientes guardadas en cola offline"
            >
              <CloudUpload className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-pulse' : ''}`} aria-hidden="true" />
              <span>Sincronizar cola ({offlineQueue.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setModal('OPERATOR_PIN')}
            className={`${BTN_SECONDARY} min-h-[36px] px-2.5 hidden sm:inline-flex`}
            title="Cambiar operador de mostrador por PIN (F10)"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
            <span className="max-w-[120px] truncate">{activeCashier.displayName}</span>
          </button>

          {warehouses.length > 0 && (
            <select
              aria-label="Depósito activo del PDV"
              value={activeWarehouseId ?? ''}
              onChange={(e) => setActiveWarehouseId(e.target.value ? Number(e.target.value) : null)}
              className={`${SELECT_COMPACT_CLS} min-h-[36px] max-w-[120px] sm:max-w-[165px] font-semibold`}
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
              onClick={() => setModal('REPRINT')}
              className={`${BTN_SECONDARY} min-h-[36px] px-2.5 hidden md:inline-flex`}
            >
              <History className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
              <span>Reimprimir (F7)</span>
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

          {/* Menú de Acciones Rápidas */}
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
                    setModal('REPRINT');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <History className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                    <span>Reimpresiones (10/pág o Nro.)</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-[var(--studio-muted)]">F7</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setModal('OPERATOR_PIN');
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-[12.5px] font-semibold">
                    <KeyRound className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                    <span>Cambiar operador / PIN</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-[var(--studio-muted)]">F10</kbd>
                </button>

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
                  onClick={() => {
                    setQuickMenuOpen(false);
                    void handleReprintLastTicket();
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-[9px] hover:bg-[var(--studio-elevated)] flex items-center justify-between gap-2 cursor-pointer"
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

            <div className="flex items-center gap-2 text-[11.5px] tabular-nums text-[var(--studio-muted)] shrink-0">
              {!hasActiveCatalogFilter && products.length > 0 && (
                <span className="hidden sm:inline">Orden: más populares (30d)</span>
              )}
              {filteredProducts.length > CATALOG_PAGE_SIZE && (
                <>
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
                </>
              )}
            </div>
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
                  {canAccessErpBackoffice && (
                    <Link href="/erp/inventory/items" className={BTN_SECONDARY}>
                      Ir a Inventario
                    </Link>
                  )}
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
                        {prod.isInventoryItem ? (
                          <span
                            className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[6px] text-[10.5px] font-semibold tabular-nums ${
                              whStock > 0 ? 'bg-black/75 text-white' : 'bg-rose-600 text-white'
                            }`}
                          >
                            Stock {fmtQty(whStock)}
                          </span>
                        ) : (
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[6px] text-[10.5px] font-semibold bg-black/70 text-white">
                            Servicio
                          </span>
                        )}
                        {!hasActiveCatalogFilter && prod.popularityScore30d > 0 && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[6px] bg-[#6E8B14] text-white text-[10px] font-semibold">
                            Popular
                          </span>
                        )}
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
                            {!hasActiveCatalogFilter && prod.popularityScore30d > 0 && (
                              <span className="px-1.5 py-0.5 rounded-[5px] bg-[#6E8B14]/15 text-[#495F08] dark:text-[#B4D927] text-[10.5px] font-semibold">
                                Popular
                              </span>
                            )}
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
                            {prod.brand ? ` · ${prod.brand}` : ''} · IVA {prod.vatRate}% ·{' '}
                            {prod.isInventoryItem ? (
                              <>
                                Stock{' '}
                                <span
                                  className={
                                      whStock > 0
                                      ? 'text-[#495F08] dark:text-[#B4D927] font-semibold'
                                      : 'text-rose-600 dark:text-rose-400 font-semibold'
                                  }
                                >
                                  {fmtQty(whStock)}
                                </span>
                              </>
                            ) : (
                              <span>Servicio</span>
                            )}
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

          <div className="hidden lg:flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11px] text-[var(--studio-muted)]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--studio-body)]">
              <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Atajos:</span>
            </span>
            <span className="font-mono truncate">
              F1 / Buscar · ↑↓ Elegir · Enter Agregar · F2 Cobrar · F6 Recepción · F7 Reimprimir · F8 Cierre · F10 PIN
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

      {/* Modal Cobro Ágil Multi-Medio (7 medios: Efectivo, TD, TC, QR Débito, QR Crédito, Transferencia, Cheque) */}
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
            className={`${CARD_CLS} w-full sm:max-w-xl max-h-[92dvh] rounded-b-none sm:rounded-[16px] p-4 sm:p-5 flex flex-col gap-3.5 overflow-hidden`}
          >
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-[17px] font-bold">Cobro</h2>
                <p className="text-[12.5px] text-[var(--studio-muted)] tabular-nums">
                  Total a cobrar: {fmtGs(totals.totalGrossPyg)} · Cajero: {activeCashier.displayName} · Ctrl+Enter confirma
                </p>
              </div>
              <button type="button" onClick={() => setModal(null)} aria-label="Cerrar cobro">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Botones rápidos de 1 clic para los 7 medios */}
            <div className="flex flex-wrap gap-1.5 shrink-0">
              {POS_PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm.code}
                  type="button"
                  onClick={() => handleQuickAddPaymentMethod(pm.code)}
                  className={`${BTN_SECONDARY} min-h-[34px] px-2.5 text-[11.5px]`}
                >
                  <Plus className="w-3 h-3 text-[#6E8B14]" aria-hidden="true" />
                  <span>{pm.shortLabel}</span>
                </button>
              ))}
            </div>

            {/* Lista dinámica de líneas de pago */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {paymentSplitsDraft.map((sp, idx) => {
                const meta = POS_PAYMENT_METHODS.find((m) => m.code === sp.method) ?? POS_PAYMENT_METHODS[0];
                return (
                  <div
                    key={sp.key}
                    className="rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-2.5 space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <div className="sm:col-span-4">
                        <select
                          aria-label={`Medio de pago #${idx + 1}`}
                          value={sp.method}
                          onChange={(e) => {
                            const nextMethod = e.target.value as PosPaymentMethodCode;
                            setPaymentSplitsDraft((prev) =>
                              prev.map((row) =>
                                row.key === sp.key ? { ...row, method: nextMethod } : row
                              )
                            );
                          }}
                          className={`${INPUT_CLS} min-h-[40px] sm:text-[12px] font-semibold`}
                        >
                          {POS_PAYMENT_METHODS.map((m) => (
                            <option key={m.code} value={m.code}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-4">
                        <input
                          ref={idx === 0 ? firstPaymentInputRef : undefined}
                          type="number"
                          min="0"
                          inputMode="numeric"
                          aria-label={`Monto en ${meta.label}`}
                          placeholder="Monto Gs."
                          className={`${INPUT_CLS} min-h-[40px] tabular-nums font-semibold`}
                          value={sp.amountStr}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPaymentSplitsDraft((prev) =>
                              prev.map((row) =>
                                row.key === sp.key ? { ...row, amountStr: val } : row
                              )
                            );
                          }}
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-center justify-end gap-1">
                        {settlement.remainingPyg > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPaymentSplitsDraft((prev) =>
                                prev.map((row) =>
                                  row.key === sp.key
                                    ? {
                                        ...row,
                                        amountStr: String(
                                          Math.round(Number(row.amountStr || 0) + settlement.remainingPyg)
                                        ),
                                      }
                                    : row
                                )
                              )
                            }
                            className="min-h-[32px] px-2 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11px] font-semibold cursor-pointer"
                          >
                            Completar
                          </button>
                        )}
                        {paymentSplitsDraft.length > 1 && (
                          <button
                            type="button"
                            aria-label="Quitar medio de pago"
                            onClick={() =>
                              setPaymentSplitsDraft((prev) => prev.filter((row) => row.key !== sp.key))
                            }
                            className="min-w-[32px] min-h-[32px] rounded-[7px] text-[var(--studio-muted)] hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {sp.method === 'CASH' ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPaymentSplitsDraft((prev) =>
                              prev.map((row) =>
                                row.key === sp.key
                                  ? {
                                      ...row,
                                      amountStr: String(
                                        Math.max(0, totals.totalGrossPyg - settlement.nonCashTotalPyg)
                                      ),
                                    }
                                  : row
                              )
                            )
                          }
                          className={`${BTN_SECONDARY} min-h-[28px] px-2 text-[11px]`}
                        >
                          Exacto
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPaymentSplitsDraft((prev) =>
                              prev.map((row) =>
                                row.key === sp.key
                                  ? { ...row, amountStr: String(Number(row.amountStr || 0) + 50000) }
                                  : row
                              )
                            )
                          }
                          className={`${BTN_SECONDARY} min-h-[28px] px-2 text-[11px] tabular-nums`}
                        >
                          +50k
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPaymentSplitsDraft((prev) =>
                              prev.map((row) =>
                                row.key === sp.key
                                  ? { ...row, amountStr: String(Number(row.amountStr || 0) + 100000) }
                                  : row
                              )
                            )
                          }
                          className={`${BTN_SECONDARY} min-h-[28px] px-2 text-[11px] tabular-nums`}
                        >
                          +100k
                        </button>
                      </div>
                    ) : (
                      <input
                        type="text"
                        placeholder={meta.refPlaceholder}
                        value={sp.reference}
                        onChange={(e) => {
                          const ref = e.target.value;
                          setPaymentSplitsDraft((prev) =>
                            prev.map((row) =>
                              row.key === sp.key ? { ...row, reference: ref } : row
                            )
                          );
                        }}
                        className={`${INPUT_CLS} min-h-[34px] sm:text-[12px]`}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {!settlement.valid && (
              <p className="text-[12.5px] font-medium text-[#B42318] dark:text-rose-300 shrink-0">
                {settlement.error}
              </p>
            )}

            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/60 p-3 grid grid-cols-2 gap-3 tabular-nums shrink-0">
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

            <label className="flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={autoPrint80mm}
                onChange={(e) => setAutoPrint80mm(e.target.checked)}
                className="w-4 h-4 accent-[#6E8B14]"
              />
              <span>Imprimir automáticamente ticket térmico KuDE 80mm al confirmar</span>
            </label>

            <button
              type="submit"
              disabled={busy || !settlement.valid || !settlement.isSettled}
              className={`${BTN_PRIMARY} w-full min-h-[46px] shrink-0`}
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
            <pre className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-[55dvh] whitespace-pre">
              {ticketText}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleReprintLastTicket()}
                className={`${BTN_SECONDARY} flex-1`}
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Imprimir 80mm</span>
              </button>
              {printableSnapshot && (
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
      <PosShiftModals
        mode={
          modal === 'OPEN_SESSION' ||
          modal === 'MOVEMENT' ||
          modal === 'REPORT_X' ||
          modal === 'REPORT_Z'
            ? modal
            : null
        }
        onClose={() => setModal(null)}
        company={company}
        session={session}
        movements={movements}
        operators={operators}
        activeCashier={activeCashier}
        operatorToken={operatorToken}
        allowedPosRegisters={rbacInfo.allowedPosRegisters}
        lastClosedByRegister={lastClosedByRegister}
        canSeeExpectedTotals={posSecurity.canSeeExpectedTotals}
        hasActiveSupervisors={posSecurity.hasActiveSupervisors}
        paymentTotalsByMethod={paymentTotalsByMethod}
        onOpenOperatorModal={() => setModal('OPERATOR_PIN')}
        onOpenGoodsReceipt={() => setModal('GOODS_RECEIPT')}
        onSessionOpened={(openedSess, nextToken) => {
          setSession(openedSess);
          setMovements([]);
          setOpenRegister(openedSess.registerCode);
          if (nextToken) persistOperatorToken(nextToken);
          const resolvedRole =
            operators.find((o) => o.operatorId === openedSess.cashierOperatorId)?.operatorRole ??
            activeCashier.role;
          setActiveCashier({
            operatorId: openedSess.cashierOperatorId,
            userId: openedSess.cashierUserId,
            displayName: openedSess.cashierName,
            role: resolvedRole,
          });
          void loadPosAccessAndData(nextToken ?? operatorTokenRef.current);
        }}
        onMovementRecorded={(mov, updSess) => {
          setSession(updSess);
          setMovements((prev) => [mov, ...prev]);
        }}
        onSessionClosed={(closedSess) => {
          setSession(closedSess);
          void loadPosAccessAndData();
        }}
      />

      <PosGoodsReceiptModal
        open={modal === 'GOODS_RECEIPT'}
        onClose={() => setModal(null)}
        onCompleted={async (msg) => {
          await loadPosAccessAndData();
          emitSittoToast({
            titulo: 'Recepción cargada y catálogo PDV actualizado',
            mensaje: msg,
            nivel: 'success',
          });
        }}
      />

      <PosReprintModal
        open={modal === 'REPRINT'}
        onClose={() => setModal(null)}
        company={company}
        registerCode={session?.registerCode ?? openRegister}
        activeCashierName={activeCashier.displayName}
        activeCashierUserId={activeCashier.userId}
        timbradoValidFrom={activeTimbrado?.validFrom ?? null}
        onOpenA4Reprint={handleOpenA4Reprint}
      />

      <PosOperatorPinModal
        open={modal === 'OPERATOR_PIN'}
        onClose={() => setModal(null)}
        operators={operators}
        activeOperator={activeCashier}
        sessionId={session?.sessionId ?? null}
        canManageOperators={canManageOperators}
        onOperatorVerified={(op, nextToken) => {
          persistOperatorToken(nextToken);
          setActiveCashier({
            operatorId: op.operatorId,
            userId: op.userId,
            displayName: op.displayName,
            role: op.operatorRole,
          });
          void loadPosAccessAndData(nextToken);
        }}
        onOperatorSaved={(op) => {
          setOperators((prev) => {
            const exists = prev.some((x) => x.operatorId === op.operatorId);
            return exists
              ? prev.map((x) => (x.operatorId === op.operatorId ? op : x))
              : [...prev, op];
          });
        }}
      />

      {printableSnapshot && (
        <ErpPrintableDocumentModal
          open={printA4Open}
          onClose={() => setPrintA4Open(false)}
          kind="INVOICE"
          company={company}
          documentNumber={printableSnapshot.documentNumber}
          timbradoNumber={printableSnapshot.timbradoNumber ?? null}
          timbradoValidFrom={printableSnapshot.timbradoValidFrom ?? null}
          issueDate={printableSnapshot.issueDate}
          saleCondition={printableSnapshot.saleCondition ?? 'CONTADO'}
          receiptNumber={printableSnapshot.receiptNumber ?? null}
          currencyCode={printableSnapshot.currencyCode ?? 'PYG'}
          counterpartyName={printableSnapshot.counterpartyName}
          counterpartyDoc={printableSnapshot.counterpartyDoc ?? null}
          cashierName={printableSnapshot.cashierName ?? null}
          sellerName={printableSnapshot.sellerName ?? null}
          cdc44={printableSnapshot.cdc44 ?? null}
          qrUrl={printableSnapshot.qrUrl ?? null}
          reprintNumber={printableSnapshot.reprintNumber ?? null}
          paymentSplits={printableSnapshot.paymentSplits}
          lines={printableSnapshot.lines}
          totals={printableSnapshot.totals}
          remarks={printableSnapshot.remarks ?? null}
        />
      )}
    </div>
  );
}
