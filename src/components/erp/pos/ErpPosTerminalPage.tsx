'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  CreditCard,
  LayoutGrid,
  List,
  Minus,
  Moon,
  Package,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import { ErpPrintableDocumentModal } from '@/components/erp/core';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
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

interface PosCatalogProduct {
  itemId: string;
  code: string;
  barcode: string;
  name: string;
  brand?: string | null;
  imageUrl?: string | null;
  category: string;
  unitPriceGrossPyg: number;
  vatRate: 0 | 5 | 10;
  stock: number;
}

const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/45';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14]/60 text-[var(--studio-ink)] text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
const INPUT_CLS =
  'w-full min-h-[42px] px-3 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13.5px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]';
const CARD_CLS =
  'rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)]';

function fmtGs(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return 'Gs. 0';
  return `Gs. ${Math.round(n).toLocaleString('es-PY')}`;
}

type ActiveModal =
  | null
  | 'OPEN_SESSION'
  | 'PAYMENT'
  | 'TICKET'
  | 'MOVEMENT'
  | 'REPORT_X'
  | 'REPORT_Z'
  | 'MOBILE_TICKET';

export function ErpPosTerminalPage() {
  const { temaVisual, setTemaVisual, sesionAuthActiva } = useSittoOpsStore();
  const isDark = temaVisual === 'OSCURO';

  const [session, setSession] = useState<SlsPosSessionDto | null>(null);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [movements, setMovements] = useState<PosCashMovementDto[]>([]);
  const [products, setProducts] = useState<PosCatalogProduct[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [catalogView, setCatalogView] = useState<'GRID' | 'LIST'>('GRID');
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

  const posCategories = useMemo(() => {
    const uniq = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    return ['Todos', ...uniq];
  }, [products]);

  const loadPosAccessAndData = useCallback(async () => {
    setLoadError(null);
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
      const [sessRes, itemsRes, settingsRes] = await Promise.all([
        sittoErpFetch<{ sessions: SlsPosSessionDto[] }>('/api/v1/sales/pos-sessions'),
        sittoErpFetch<{
          items?: Array<{
            itemId: number;
            itemCode: string;
            itemName?: string | null;
            name?: string | null;
            defaultBarcode?: string | null;
            barcode?: string | null;
            brand?: string | null;
            imageUrl?: string | null;
            groupName?: string | null;
            salesPriceLc?: string | number | null;
            taxRatePct?: number | null;
            defaultTaxCode?: string | null;
            totalInStockQty?: string | number | null;
            onHandQty?: string | number | null;
          }>;
        }>('/api/v1/inventory/items').catch(() => ({ items: [] })),
        sittoErpFetch<{ company?: Mod01CompanyDto | null }>('/api/v1/admin/company-settings').catch(
          () => ({ company: null })
        ),
      ]);

      setCompany(settingsRes.company ?? null);

      const mappedProducts: PosCatalogProduct[] = (itemsRes.items ?? []).map((it) => {
        const taxCode = String(it.defaultTaxCode ?? '').toUpperCase();
        const derivedRate =
          it.taxRatePct !== null && it.taxRatePct !== undefined
            ? Number(it.taxRatePct)
            : taxCode === 'IVA5'
              ? 5
              : taxCode === 'EXENTA' || taxCode === 'EXENTO'
                ? 0
                : 10;
        return {
          itemId: String(it.itemId),
          code: String(it.itemCode),
          barcode: String(it.defaultBarcode ?? it.barcode ?? it.itemCode),
          name: String(it.itemName ?? it.name ?? it.itemCode),
          brand: it.brand ?? null,
          imageUrl: it.imageUrl ?? null,
          category: String(it.groupName || 'General'),
          unitPriceGrossPyg: Math.max(0, Math.round(Number(it.salesPriceLc ?? 0))),
          vatRate: derivedRate === 5 ? 5 : derivedRate === 0 ? 0 : 10,
          stock: Number(it.totalInStockQty ?? it.onHandQty ?? 0),
        };
      });
      setProducts(mappedProducts);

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
    }
  }, []);

  useEffect(() => {
    void loadPosAccessAndData();
  }, [loadPosAccessAndData]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('sitto-dark', isDark);
  }, [isDark]);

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
      return `${p.name} ${p.code} ${p.barcode}`.toLowerCase().includes(q);
    });
  }, [products, category, search]);

  const addProductToCart = useCallback((prod: PosCatalogProduct) => {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.itemId === prod.itemId);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          itemId: prod.itemId,
          code: prod.code,
          name: prod.name,
          unitPriceGrossPyg: prod.unitPriceGrossPyg,
          quantity: 1,
          vatRate: prod.vatRate,
        },
      ];
    });
  }, []);

  const updateLineQty = (itemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => (l.itemId === itemId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  };

  const removeLine = (itemId: string) => {
    setCart((prev) => prev.filter((l) => l.itemId !== itemId));
  };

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
  }, [session, cart.length, totals.totalGrossPyg]);

  // Atajos globales de mostrador (F2 Cobrar, F4 Sangría/Ingreso, Escape Cerrar)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'F2') {
        ev.preventDefault();
        openPaymentModal();
      } else if (ev.key === 'F4') {
        ev.preventDefault();
        if (session?.status === 'OPEN') setModal('MOVEMENT');
        else setModal('OPEN_SESSION');
      } else if (ev.key === 'Escape') {
        setModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPaymentModal, session?.status]);

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact =
      products.find((p) => p.barcode === q || p.code.toLowerCase() === q) ??
      filteredProducts[0];
    if (exact) {
      addProductToCart(exact);
      setSearch('');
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
              description: l.name,
              quantity: String(l.quantity),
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
                ? [{ accountCode: '1.1.01.002', amountDoc: String(cardAmount) }]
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
      setTicketText(txt);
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
      setModal('TICKET');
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
      <div className="p-4 border-b border-[var(--studio-border)] space-y-2">
        <label htmlFor="pos-customer" className="block text-[11.5px] font-semibold text-[var(--studio-muted)]">
          Cliente
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            id="pos-customer"
            type="text"
            value={customerLabel}
            onChange={(e) => setCustomerLabel(e.target.value)}
            className={`${INPUT_CLS} min-h-[38px] text-[12.5px]`}
          />
          <input
            type="text"
            placeholder="RUC o CI (opcional)"
            value={customerDoc}
            onChange={(e) => setCustomerDoc(e.target.value)}
            className={`${INPUT_CLS} min-h-[38px] text-[12.5px] font-mono`}
            aria-label="Documento del cliente"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {cart.length === 0 ? (
          <div className="py-12 text-center text-[13px] text-[var(--studio-muted)] space-y-1">
            <Receipt className="w-6 h-6 mx-auto opacity-50" aria-hidden="true" />
            <p>Escaneá o tocá un producto para empezar.</p>
          </div>
        ) : (
          cart.map((line) => (
            <div
              key={line.itemId}
              className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                  {line.name}
                </div>
                <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                  {fmtGs(line.unitPriceGrossPyg)} · IVA {line.vatRate}%
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label={`Restar ${line.name}`}
                  onClick={() => updateLineQty(line.itemId, -1)}
                  className="min-w-[36px] min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-6 text-center text-[13px] font-bold tabular-nums text-[var(--studio-ink)]">
                  {line.quantity}
                </span>
                <button
                  type="button"
                  aria-label={`Sumar ${line.name}`}
                  onClick={() => updateLineQty(line.itemId, 1)}
                  className="min-w-[36px] min-h-[36px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] inline-flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Quitar ${line.name}`}
                  onClick={() => removeLine(line.itemId)}
                  className="min-w-[36px] min-h-[36px] rounded-[8px] text-[var(--studio-muted)] hover:text-rose-500 inline-flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="p-4 border-t border-[var(--studio-border)] bg-[var(--studio-elevated)]/30 space-y-2.5">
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
          <span className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">
            {fmtGs(totals.totalGrossPyg)}
          </span>
        </div>
        <button
          type="button"
          onClick={openPaymentModal}
          className={`${BTN_PRIMARY} w-full min-h-[48px] text-[14.5px]`}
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
      <header className="sticky top-0 z-30 h-14 px-3 sm:px-4 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link href="/erp/sales" className={`${BTN_SECONDARY} min-h-[34px] px-2.5`}>
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">ERP</span>
          </Link>
          <div className="min-w-0">
            <h1 className="text-[14px] sm:text-[15px] font-bold truncate leading-tight">
              {session
                ? `${session.registerCode} · Turno #${session.sessionId}`
                : 'Caja PDV'}
            </h1>
            {loadError && (
              <span className="text-[10.5px] text-red-400 block leading-tight truncate max-w-[300px]">
                {loadError}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {session?.status === 'OPEN' ? (
            <>
              <button
                type="button"
                onClick={() => setModal('MOVEMENT')}
                className={`${BTN_SECONDARY} min-h-[34px] px-2.5 hidden sm:inline-flex`}
              >
                F4 Sangría / Ingreso
              </button>
              <button
                type="button"
                onClick={() => setModal('REPORT_X')}
                className={`${BTN_SECONDARY} min-h-[34px] px-2.5`}
              >
                Corte X
              </button>
              <button
                type="button"
                onClick={() => {
                  setCountedCash(String(cashSummary.expectedDrawerCashPyg));
                  setModal('REPORT_Z');
                }}
                className={`${BTN_SECONDARY} min-h-[34px] px-2.5`}
              >
                Corte Z
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setModal('OPEN_SESSION')}
              className={`${BTN_PRIMARY} min-h-[34px] px-3 text-[12px]`}
            >
              Abrir turno
            </button>
          )}
          <button
            type="button"
            onClick={() => setTemaVisual(isDark ? 'CLARO' : 'OSCURO')}
            aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            className="min-w-[34px] min-h-[34px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Split Desktop 62/38 */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Catálogo */}
        <section className="lg:col-span-7 xl:col-span-8 p-3 sm:p-4 pb-24 lg:pb-4 space-y-3 overflow-y-auto">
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
                placeholder="Lector o buscar por nombre o código de barras (Enter agrega)..."
                aria-label="Buscar producto o escanear código de barras"
                className={`${INPUT_CLS} pl-9`}
              />
            </div>
            <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setCatalogView('GRID')}
                aria-label="Vista en cuadrícula"
                className={`inline-flex items-center gap-1 min-h-[38px] px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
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
                onClick={() => setCatalogView('LIST')}
                aria-label="Vista en lista"
                className={`inline-flex items-center gap-1 min-h-[38px] px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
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

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {posCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`shrink-0 min-h-[36px] px-3 rounded-full border text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  category === cat
                    ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center space-y-2">
              <p className="text-[13.5px] font-semibold text-[var(--studio-ink)]">
                Sin artículos disponibles en el catálogo
              </p>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Cargá tus productos y precios reales desde Inventario para cobrar en mostrador.
              </p>
              <Link
                href="/erp/inventory/items"
                className={`${BTN_SECONDARY} mt-1 inline-flex`}
              >
                Ir a Inventario
              </Link>
            </div>
          ) : catalogView === 'GRID' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {filteredProducts.map((prod) => (
                <button
                  key={prod.itemId}
                  type="button"
                  onClick={() => addProductToCart(prod)}
                  className={`${CARD_CLS} p-2.5 text-left flex flex-col justify-between gap-2 hover:border-[#6E8B14] transition-colors cursor-pointer active:scale-[0.99]`}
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
                    <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[6px] bg-black/70 text-white text-[10.5px] font-semibold tabular-nums">
                      Stock {prod.stock}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-[13px] font-semibold text-[var(--studio-ink)] leading-snug line-clamp-2">
                      {prod.name}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                      {prod.code}
                      {prod.brand ? ` · ${prod.brand}` : ''} · IVA {prod.vatRate}%
                    </div>
                  </div>
                  <div className="flex items-end justify-between gap-1 pt-0.5">
                    <span className="text-[14.5px] font-bold tabular-nums text-[var(--studio-ink)]">
                      {fmtGs(prod.unitPriceGrossPyg)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredProducts.map((prod) => (
                <button
                  key={prod.itemId}
                  type="button"
                  onClick={() => addProductToCart(prod)}
                  className={`${CARD_CLS} w-full p-2.5 text-left flex items-center justify-between gap-3 hover:border-[#6E8B14] transition-colors cursor-pointer`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {prod.imageUrl ? (
                      <img
                        src={prod.imageUrl}
                        alt={prod.name}
                        className="w-11 h-11 rounded-[8px] object-cover border border-[var(--studio-border)] shrink-0 bg-[var(--studio-elevated)]"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] flex items-center justify-center shrink-0 text-[var(--studio-muted)]">
                        <Package className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-semibold text-[var(--studio-ink)] truncate">
                        {prod.name}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                        {prod.code}
                        {prod.brand ? ` · ${prod.brand}` : ''} · IVA {prod.vatRate}% · Stock {prod.stock}
                      </div>
                    </div>
                  </div>
                  <span className="text-[14.5px] font-bold tabular-nums text-[var(--studio-ink)] shrink-0">
                    {fmtGs(prod.unitPriceGrossPyg)}
                  </span>
                </button>
              ))}
            </div>
          )}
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
          <div className="bg-[var(--studio-surface)] rounded-t-[18px] h-[82dvh] flex flex-col overflow-hidden border-t border-[var(--studio-border)]">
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
          <form onSubmit={handleConfirmSale} className={`${CARD_CLS} w-full sm:max-w-lg rounded-b-none sm:rounded-[16px] p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[17px] font-bold">Cobro mixto</h2>
                <p className="text-[12.5px] text-[var(--studio-muted)] tabular-nums">
                  Total a cobrar: {fmtGs(totals.totalGrossPyg)}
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
              <button type="button" onClick={() => window.print()} className={`${BTN_SECONDARY} flex-1`}>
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
            description: l.name,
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
