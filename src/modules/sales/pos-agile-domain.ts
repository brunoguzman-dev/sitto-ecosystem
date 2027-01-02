import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { validateParaguayRuc } from '@/lib/paraguay-catalog-2026';

export type PosVatRate = 0 | 5 | 10;

export type PosCashMovementType = 'CASH_IN' | 'CASH_OUT';

export interface PosCartLine {
  lineKey?: string;
  itemId: string;
  code: string;
  name: string;
  unitPriceGrossPyg: number;
  baseUnitPriceGrossPyg?: number;
  quantity: number;
  discountPct?: number;
  vatRate: PosVatRate;
  uomId?: number | null;
  uomCode?: string;
  uomName?: string;
  uomFactor?: number;
  batchId?: number | null;
  batchNumber?: string | null;
  batchExpirationDate?: string | null;
  trackingMethod?: 'NONE' | 'BATCH' | 'SERIAL';
}

export interface PosCartTotals {
  totalGrossPyg: number;
  totalExentaPyg: number;
  totalGravada5Pyg: number;
  iva5Pyg: number;
  totalGravada10Pyg: number;
  iva10Pyg: number;
  totalIvaPyg: number;
  itemCount: number;
}

export type PosPaymentMethodCode =
  | 'CASH'
  | 'DEBIT_CARD'
  | 'CREDIT_CARD'
  | 'QR_DEBIT'
  | 'QR_CREDIT'
  | 'TRANSFER_SIPAP'
  | 'CHECK';

export interface PosPaymentMethodMeta {
  code: PosPaymentMethodCode;
  label: string;
  shortLabel: string;
  refPlaceholder: string;
}

export const POS_PAYMENT_METHODS: readonly PosPaymentMethodMeta[] = [
  { code: 'CASH', label: 'Efectivo', shortLabel: 'Efectivo', refPlaceholder: '' },
  { code: 'DEBIT_CARD', label: 'Tarjeta Débito (TD)', shortLabel: 'TD', refPlaceholder: 'Últ. 4 díg. / Boleta' },
  { code: 'CREDIT_CARD', label: 'Tarjeta Crédito (TC)', shortLabel: 'TC', refPlaceholder: 'Últ. 4 díg. / Boleta' },
  { code: 'QR_DEBIT', label: 'QR Débito', shortLabel: 'QR Débito', refPlaceholder: 'ID op. QR (opc.)' },
  { code: 'QR_CREDIT', label: 'QR Crédito', shortLabel: 'QR Crédito', refPlaceholder: 'ID op. QR (opc.)' },
  { code: 'TRANSFER_SIPAP', label: 'Transferencia / SIPAP', shortLabel: 'Transferencia', refPlaceholder: 'Nro. comprobante (opc.)' },
  { code: 'CHECK', label: 'Cheque', shortLabel: 'Cheque', refPlaceholder: 'Banco / Nro. cheque (opc.)' },
];

export const POS_PAYMENT_METHOD_LABELS: Record<PosPaymentMethodCode, string> = {
  CASH: 'Efectivo',
  DEBIT_CARD: 'Tarjeta Débito (TD)',
  CREDIT_CARD: 'Tarjeta Crédito (TC)',
  QR_DEBIT: 'QR Débito',
  QR_CREDIT: 'QR Crédito',
  TRANSFER_SIPAP: 'Transferencia / SIPAP',
  CHECK: 'Cheque',
};

export interface PosPaymentSplitInput {
  method: PosPaymentMethodCode;
  amountPyg: number;
  reference?: string | null;
  brandOrBank?: string | null;
}

export interface PosMultiPaymentResult extends PosMixedPaymentResult {
  byMethod: Record<PosPaymentMethodCode, number>;
  splits: PosPaymentSplitInput[];
}

export function computePosMultiPaymentSettlement(
  totalGrossPyg: number,
  splits: readonly PosPaymentSplitInput[]
): PosMultiPaymentResult {
  const byMethod: Record<PosPaymentMethodCode, number> = {
    CASH: 0,
    DEBIT_CARD: 0,
    CREDIT_CARD: 0,
    QR_DEBIT: 0,
    QR_CREDIT: 0,
    TRANSFER_SIPAP: 0,
    CHECK: 0,
  };
  const cleanSplits: PosPaymentSplitInput[] = [];
  for (const s of splits) {
    const amt = Math.max(0, Math.round(Number(s.amountPyg || 0)));
    if (amt <= 0) continue;
    byMethod[s.method] = (byMethod[s.method] ?? 0) + amt;
    cleanSplits.push({
      method: s.method,
      amountPyg: amt,
      reference: s.reference?.trim() || null,
      brandOrBank: s.brandOrBank?.trim() || null,
    });
  }

  const base = computeMixedPaymentSettlement(totalGrossPyg, {
    cashTenderedPyg: byMethod.CASH,
    sipapQrPyg: byMethod.TRANSFER_SIPAP + byMethod.QR_DEBIT + byMethod.QR_CREDIT,
    cardPyg: byMethod.DEBIT_CARD + byMethod.CREDIT_CARD,
    deferredCheckPyg: byMethod.CHECK,
  });

  return {
    ...base,
    byMethod,
    splits: cleanSplits,
  };
}

export function formatSifenCdc44(cdc44: string | null | undefined): string {
  const clean = String(cdc44 ?? '').replace(/\s+/g, '');
  if (!clean) return '';
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

export function buildPosOfflineQrUrl(params: {
  ruc?: string | null;
  voucherNumber: string;
  timbradoNumber?: string | null;
  totalPyg: number;
  issuedAtIso: string;
  cdc44?: string | null;
  existingQrUrl?: string | null;
}): string {
  if (params.existingQrUrl && params.existingQrUrl.trim()) {
    return params.existingQrUrl.trim();
  }
  const cdc = params.cdc44 && params.cdc44.trim()
    ? params.cdc44.trim()
    : `01${(params.ruc ?? '80000000').replace(/\D/g, '').padStart(8, '0').slice(0, 8)}001001${params.voucherNumber.replace(/\D/g, '').padStart(7, '0').slice(-7)}${params.issuedAtIso.replace(/\D/g, '').slice(0, 8)}1000000000`.padEnd(44, '0').slice(0, 44);
  const qs = new URLSearchParams({
    nVersion: '150',
    Id: cdc,
    dFeEmiDE: params.issuedAtIso.slice(0, 10),
    dTotGralOpe: String(Math.round(params.totalPyg)),
    timb: String(params.timbradoNumber ?? 'OFFLINE'),
  });
  return `https://ekuatia.set.gov.py/consultas/qr?${qs.toString()}`;
}

export interface PosMixedPaymentInput {
  cashTenderedPyg?: number;
  sipapQrPyg?: number;
  cardPyg?: number;
  deferredCheckPyg?: number;
}

export interface PosMixedPaymentResult {
  valid: boolean;
  error?: string;
  totalGrossPyg: number;
  nonCashTotalPyg: number;
  cashTenderedPyg: number;
  cashAppliedPyg: number;
  changePyg: number;
  remainingPyg: number;
  isSettled: boolean;
}

export interface PosCashMovementDto {
  movementId: number;
  sessionId: number;
  movementType: PosCashMovementType;
  amountLc: string;
  reason: string;
  journalEntryId?: number | null;
  cashierOperatorId?: number | null;
  cashierName?: string | null;
  authorizedByOperatorId?: number | null;
  authorizedByName?: string | null;
  createdBy: number;
  createdAt: string;
}

export interface PosCashReportSummary {
  openingFloatPyg: number;
  cashSalesPyg: number;
  sipapQrSalesPyg: number;
  cardSalesPyg: number;
  checkSalesPyg: number;
  totalSalesPyg: number;
  totalCashInPyg: number;
  totalCashOutPyg: number;
  expectedDrawerCashPyg: number;
  countedCashPyg: number | null;
  variancePyg: number | null;
  varianceStatus: 'OPEN' | 'EXACT' | 'SURPLUS' | 'SHORTAGE';
}

function toSafePygDecimal(value: number | string | null | undefined): ErpDecimal {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return ErpDecimal.zero(0);
  return ErpDecimal.from(String(Math.round(num)), 0);
}

/**
 * Calcula neto gravado, IVA y total bruto de una línea comercial con aritmética exacta.
 * - `priceIncludesTax = true` (PDV / minorista PY): `unitPrice` ya contiene IVA (10% -> /11, 5% -> /21).
 *   Garantiza invariante exacto `netDoc + taxDoc === grossDoc`.
 * - `priceIncludesTax = false` (B2B estándar): `unitPrice` es neto y el IVA se agrega encima.
 */
export function computeSalesLineAmounts(input: {
  quantity: ErpDecimal;
  unitPrice: ErpDecimal;
  discountPct: ErpDecimal;
  taxRatePct: ErpDecimal;
  decimals: number;
  priceIncludesTax: boolean;
}): { netDoc: ErpDecimal; taxDoc: ErpDecimal; grossDoc: ErpDecimal } {
  const clampedDisc = input.discountPct.lt(0)
    ? ErpDecimal.zero(6)
    : input.discountPct.gt(100)
      ? ErpDecimal.from('100', 6)
      : input.discountPct;
  const discountFactor = ErpDecimal.from('1', 6).sub(clampedDisc.div('100', 8));
  const rawAmt = input.quantity
    .mul(input.unitPrice, 6)
    .mul(discountFactor.lt(0) ? ErpDecimal.zero(6) : discountFactor, 6);

  if (input.priceIncludesTax) {
    const grossDoc = rawAmt.round(input.decimals);
    let taxDoc: ErpDecimal;
    if (input.taxRatePct.eq(10)) {
      taxDoc = grossDoc.div('11', 6).round(input.decimals);
    } else if (input.taxRatePct.eq(5)) {
      taxDoc = grossDoc.div('21', 6).round(input.decimals);
    } else if (input.taxRatePct.gt(0)) {
      const denom = ErpDecimal.from('100', 6).add(input.taxRatePct);
      taxDoc = grossDoc.mul(input.taxRatePct, 6).div(denom, 6).round(input.decimals);
    } else {
      taxDoc = ErpDecimal.zero(input.decimals);
    }
    const netDoc = grossDoc.sub(taxDoc);
    return { netDoc, taxDoc, grossDoc };
  }

  const netDoc = rawAmt.round(input.decimals);
  const taxDoc = netDoc.mul(input.taxRatePct.div('100', 8), 6).round(input.decimals);
  const grossDoc = netDoc.add(taxDoc);
  return { netDoc, taxDoc, grossDoc };
}

/**
 * Calcula totales de carrito PDV con precios IVA incluido (estándar minorista Paraguay).
 * - IVA 10%: bruto / 11
 * - IVA 5%: bruto / 21
 * - Exenta (0%): 0
 */
export function computePosCartTotals(lines: readonly PosCartLine[]): PosCartTotals {
  let totalGross = ErpDecimal.zero(0);
  let totalExenta = ErpDecimal.zero(0);
  let totalGravada5 = ErpDecimal.zero(0);
  let iva5 = ErpDecimal.zero(0);
  let totalGravada10 = ErpDecimal.zero(0);
  let iva10 = ErpDecimal.zero(0);
  let itemCount = 0;

  for (const line of lines) {
    const qtyNum = Math.max(0, Number(line.quantity) || 0);
    if (qtyNum === 0) continue;
    itemCount += qtyNum;

    const discPct = Math.min(100, Math.max(0, Number(line.discountPct ?? 0) || 0));
    const discMult = ErpDecimal.from('1', 6).sub(
      ErpDecimal.from(String(discPct), 4).div('100', 8)
    );
    const lineGross = toSafePygDecimal(line.unitPriceGrossPyg)
      .mul(ErpDecimal.from(String(qtyNum), 4))
      .mul(discMult)
      .round(0);
    totalGross = totalGross.add(lineGross);

    if (line.vatRate === 10) {
      totalGravada10 = totalGravada10.add(lineGross);
      iva10 = iva10.add(lineGross.div('11', 6).round(0));
    } else if (line.vatRate === 5) {
      totalGravada5 = totalGravada5.add(lineGross);
      iva5 = iva5.add(lineGross.div('21', 6).round(0));
    } else {
      totalExenta = totalExenta.add(lineGross);
    }
  }

  const totalIva = iva5.add(iva10);
  return {
    totalGrossPyg: Number(totalGross.toFixed(0)),
    totalExentaPyg: Number(totalExenta.toFixed(0)),
    totalGravada5Pyg: Number(totalGravada5.toFixed(0)),
    iva5Pyg: Number(iva5.toFixed(0)),
    totalGravada10Pyg: Number(totalGravada10.toFixed(0)),
    iva10Pyg: Number(iva10.toFixed(0)),
    totalIvaPyg: Number(totalIva.toFixed(0)),
    itemCount,
  };
}

export function computeMixedPaymentSettlement(
  totalGrossPyg: number,
  payment: PosMixedPaymentInput
): PosMixedPaymentResult {
  const total = toSafePygDecimal(totalGrossPyg);
  const cashTendered = toSafePygDecimal(payment.cashTenderedPyg);
  const sipapQr = toSafePygDecimal(payment.sipapQrPyg);
  const card = toSafePygDecimal(payment.cardPyg);
  const check = toSafePygDecimal(payment.deferredCheckPyg);

  if (cashTendered.lt(0) || sipapQr.lt(0) || card.lt(0) || check.lt(0)) {
    return {
      valid: false,
      error: 'Los montos de pago no pueden ser negativos.',
      totalGrossPyg: Number(total.toFixed(0)),
      nonCashTotalPyg: 0,
      cashTenderedPyg: 0,
      cashAppliedPyg: 0,
      changePyg: 0,
      remainingPyg: Number(total.toFixed(0)),
      isSettled: false,
    };
  }

  const nonCash = sipapQr.add(card).add(check);
  if (nonCash.gt(total)) {
    return {
      valid: false,
      error: 'Los medios electrónicos o cheques no pueden superar el total a cobrar.',
      totalGrossPyg: Number(total.toFixed(0)),
      nonCashTotalPyg: Number(nonCash.toFixed(0)),
      cashTenderedPyg: Number(cashTendered.toFixed(0)),
      cashAppliedPyg: 0,
      changePyg: 0,
      remainingPyg: 0,
      isSettled: false,
    };
  }

  const remainingAfterNonCash = total.sub(nonCash);
  const cashApplied = cashTendered.gt(remainingAfterNonCash)
    ? remainingAfterNonCash
    : cashTendered;
  const change = cashTendered.gt(remainingAfterNonCash)
    ? cashTendered.sub(remainingAfterNonCash)
    : ErpDecimal.zero(0);
  const remaining = total.sub(nonCash).sub(cashApplied);

  return {
    valid: true,
    totalGrossPyg: Number(total.toFixed(0)),
    nonCashTotalPyg: Number(nonCash.toFixed(0)),
    cashTenderedPyg: Number(cashTendered.toFixed(0)),
    cashAppliedPyg: Number(cashApplied.toFixed(0)),
    changePyg: Number(change.toFixed(0)),
    remainingPyg: Number(remaining.toFixed(0)),
    isSettled: remaining.isZero() && total.gt(0),
  };
}

export function computePosCashReport(params: {
  openingFloatPyg: number | string;
  cashSalesPyg: number | string;
  sipapQrSalesPyg: number | string;
  cardSalesPyg: number | string;
  checkSalesPyg: number | string;
  movements: ReadonlyArray<Pick<PosCashMovementDto, 'movementType' | 'amountLc'>>;
  countedCashPyg?: number | string | null;
}): PosCashReportSummary {
  const opening = toSafePygDecimal(params.openingFloatPyg);
  const cashSales = toSafePygDecimal(params.cashSalesPyg);
  const sipapSales = toSafePygDecimal(params.sipapQrSalesPyg);
  const cardSales = toSafePygDecimal(params.cardSalesPyg);
  const checkSales = toSafePygDecimal(params.checkSalesPyg);

  let totalIn = ErpDecimal.zero(0);
  let totalOut = ErpDecimal.zero(0);

  for (const m of params.movements) {
    const amt = toSafePygDecimal(m.amountLc);
    if (m.movementType === 'CASH_IN') totalIn = totalIn.add(amt);
    else totalOut = totalOut.add(amt);
  }

  const expectedDrawer = opening.add(cashSales).add(totalIn).sub(totalOut);
  const totalSales = cashSales.add(sipapSales).add(cardSales).add(checkSales);

  if (
    params.countedCashPyg === undefined ||
    params.countedCashPyg === null ||
    String(params.countedCashPyg).trim() === ''
  ) {
    return {
      openingFloatPyg: Number(opening.toFixed(0)),
      cashSalesPyg: Number(cashSales.toFixed(0)),
      sipapQrSalesPyg: Number(sipapSales.toFixed(0)),
      cardSalesPyg: Number(cardSales.toFixed(0)),
      checkSalesPyg: Number(checkSales.toFixed(0)),
      totalSalesPyg: Number(totalSales.toFixed(0)),
      totalCashInPyg: Number(totalIn.toFixed(0)),
      totalCashOutPyg: Number(totalOut.toFixed(0)),
      expectedDrawerCashPyg: Number(expectedDrawer.toFixed(0)),
      countedCashPyg: null,
      variancePyg: null,
      varianceStatus: 'OPEN',
    };
  }

  const counted = toSafePygDecimal(params.countedCashPyg);
  const variance = counted.sub(expectedDrawer);
  const varianceStatus = variance.isZero()
    ? 'EXACT'
    : variance.gt(0)
      ? 'SURPLUS'
      : 'SHORTAGE';

  return {
    openingFloatPyg: Number(opening.toFixed(0)),
    cashSalesPyg: Number(cashSales.toFixed(0)),
    sipapQrSalesPyg: Number(sipapSales.toFixed(0)),
    cardSalesPyg: Number(cardSales.toFixed(0)),
    checkSalesPyg: Number(checkSales.toFixed(0)),
    totalSalesPyg: Number(totalSales.toFixed(0)),
    totalCashInPyg: Number(totalIn.toFixed(0)),
    totalCashOutPyg: Number(totalOut.toFixed(0)),
    expectedDrawerCashPyg: Number(expectedDrawer.toFixed(0)),
    countedCashPyg: Number(counted.toFixed(0)),
    variancePyg: Number(variance.toFixed(0)),
    varianceStatus,
  };
}

function fmtGsTicket(val: number): string {
  return Math.round(val).toLocaleString('es-PY');
}

function padTicketRow(left: string, right: string, width = 42): string {
  const space = Math.max(1, width - left.length - right.length);
  return `${left.slice(0, Math.max(1, width - right.length - 1))}${' '.repeat(space)}${right}`;
}

export function buildPosThermalTicket80mmText(params: {
  companyName: string;
  tradeName?: string | null;
  companyRuc?: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  timbradoNumber?: string | null;
  timbradoValidFrom?: string | null;
  saleCondition?: string | null;
  receiptNumber?: string | null;
  registerCode: string;
  voucherNumber: string;
  issuedAt: Date;
  customerLabel: string;
  customerDoc?: string | null;
  cashierName?: string | null;
  sellerName?: string | null;
  cdc44?: string | null;
  fiscalMode?: string | null;
  reprintNumber?: number | null;
  lines: readonly PosCartLine[];
  totals: PosCartTotals;
  settlement: PosMixedPaymentResult;
  paymentSplits?: readonly PosPaymentSplitInput[];
  sipapQrPyg?: number;
  cardPyg?: number;
  deferredCheckPyg?: number;
}): string {
  const sep = '-'.repeat(42);
  const dateStr = params.issuedAt.toLocaleString('es-PY', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const rows: string[] = [
    ...(params.reprintNumber && params.reprintNumber > 0
      ? [`*** COPIA / REIMPRESION #${params.reprintNumber} ***`, sep]
      : []),
    params.companyName.slice(0, 42),
    ...(params.tradeName && params.tradeName !== params.companyName
      ? [params.tradeName.slice(0, 42)]
      : []),
    ...(params.companyRuc ? [`RUC: ${params.companyRuc}`] : []),
    ...(params.companyAddress ? [params.companyAddress.slice(0, 42)] : []),
    ...(params.companyPhone ? [`Tel.: ${params.companyPhone.slice(0, 36)}`] : []),
    ...(params.timbradoNumber
      ? [
          `Timbrado: ${params.timbradoNumber}${
            params.timbradoValidFrom ? ` (Vig. ${params.timbradoValidFrom})` : ''
          }`.slice(0, 42),
        ]
      : []),
    `KuDE FACTURA ${params.saleCondition ? `(${params.saleCondition})` : '(CONTADO)'}`.slice(0, 42),
    `${params.registerCode} · ${params.voucherNumber}`,
    ...(params.receiptNumber ? [`Recibo: ${params.receiptNumber}`] : []),
    `Fecha: ${dateStr}`,
    ...(params.cashierName ? [`Cajero: ${params.cashierName.slice(0, 34)}`] : []),
    ...(params.sellerName && params.sellerName !== params.cashierName
      ? [`ATC/Vend.: ${params.sellerName.slice(0, 31)}`]
      : []),
    `Cliente: ${params.customerLabel.slice(0, 32)}`,
    ...(params.customerDoc ? [`RUC/CI: ${params.customerDoc}`] : []),
    sep,
  ];

  for (const l of params.lines) {
    const discPct = Math.min(100, Math.max(0, Number(l.discountPct ?? 0) || 0));
    const subtotal = Math.round(l.unitPriceGrossPyg * l.quantity * (1 - discPct / 100));
    const uomSuffix = l.uomCode && l.uomCode.trim() ? ` ${l.uomCode.trim()}` : '';
    const left = `${l.name.slice(0, 18)} x${l.quantity}${uomSuffix}`;
    rows.push(padTicketRow(left, `Gs. ${fmtGsTicket(subtotal)}`));
    if (discPct > 0) {
      rows.push(`  Desc. aplicado: ${discPct}%`.slice(0, 42));
    }
    if (l.batchNumber && l.batchNumber.trim()) {
      const expSuffix = l.batchExpirationDate ? ` (Vto ${l.batchExpirationDate})` : '';
      rows.push(`  Lote: ${l.batchNumber.trim()}${expSuffix}`.slice(0, 42));
    }
  }

  rows.push(sep);
  rows.push(padTicketRow('Exenta:', `Gs. ${fmtGsTicket(params.totals.totalExentaPyg)}`));
  rows.push(
    padTicketRow('Grav. 5% (IVA incl.):', `Gs. ${fmtGsTicket(params.totals.totalGravada5Pyg)}`)
  );
  rows.push(
    padTicketRow('Grav. 10% (IVA incl.):', `Gs. ${fmtGsTicket(params.totals.totalGravada10Pyg)}`)
  );
  rows.push(padTicketRow('Liquidación IVA 5%:', `Gs. ${fmtGsTicket(params.totals.iva5Pyg)}`));
  rows.push(padTicketRow('Liquidación IVA 10%:', `Gs. ${fmtGsTicket(params.totals.iva10Pyg)}`));
  rows.push(padTicketRow('TOTAL IVA:', `Gs. ${fmtGsTicket(params.totals.totalIvaPyg)}`));
  rows.push(sep);
  rows.push(padTicketRow('TOTAL A PAGAR:', `Gs. ${fmtGsTicket(params.totals.totalGrossPyg)}`));

  if (params.paymentSplits && params.paymentSplits.length > 0) {
    for (const sp of params.paymentSplits) {
      if (sp.amountPyg <= 0) continue;
      const lbl = POS_PAYMENT_METHOD_LABELS[sp.method] ?? sp.method;
      rows.push(padTicketRow(`${lbl}:`, `Gs. ${fmtGsTicket(sp.amountPyg)}`));
      if (sp.reference) {
        rows.push(`  Ref: ${sp.reference.slice(0, 35)}`);
      }
    }
    if (params.settlement.changePyg > 0) {
      rows.push(padTicketRow('Vuelto:', `Gs. ${fmtGsTicket(params.settlement.changePyg)}`));
    }
  } else {
    if (params.settlement.cashTenderedPyg > 0) {
      rows.push(
        padTicketRow('Efectivo recibido:', `Gs. ${fmtGsTicket(params.settlement.cashTenderedPyg)}`)
      );
      rows.push(padTicketRow('Vuelto:', `Gs. ${fmtGsTicket(params.settlement.changePyg)}`));
    }
    if ((params.sipapQrPyg ?? 0) > 0) {
      rows.push(padTicketRow('SIPAP / QR:', `Gs. ${fmtGsTicket(params.sipapQrPyg ?? 0)}`));
    }
    if ((params.cardPyg ?? 0) > 0) {
      rows.push(padTicketRow('Tarjeta:', `Gs. ${fmtGsTicket(params.cardPyg ?? 0)}`));
    }
    if ((params.deferredCheckPyg ?? 0) > 0) {
      rows.push(padTicketRow('Cheque diferido:', `Gs. ${fmtGsTicket(params.deferredCheckPyg ?? 0)}`));
    }
  }

  rows.push(sep);
  if (params.cdc44 && params.cdc44.trim()) {
    rows.push('CDC SIFEN:');
    const formatted = formatSifenCdc44(params.cdc44);
    rows.push(formatted.slice(0, 42));
    if (formatted.length > 42) {
      rows.push(formatted.slice(42, 84).trim());
    }
  } else {
    rows.push(
      params.fiscalMode === 'OFFLINE_VALIDATED'
        ? 'Comprobante KuDE · Modo OFFLINE_VALIDATED'
        : 'Representacion Grafica KuDE SIFEN v150'
    );
  }
  rows.push('Consulte validez en ekuatia.set.gov.py');
  rows.push('Gracias por su compra.');
  return rows.join('\n');
}

function escapeTicketHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPosThermalTicket80mmHtml(
  ticketText: string,
  title = 'Ticket PDV 80mm',
  kudeOpts?: {
    qrSvg?: string | null;
    cdc44?: string | null;
    reprintNumber?: number | null;
  }
): string {
  const safeTitle = escapeTicketHtml(title);
  const safeBody = escapeTicketHtml(ticketText);
  const reprintBanner =
    kudeOpts?.reprintNumber && kudeOpts.reprintNumber > 0
      ? `<div class="reprint-badge">COPIA / REIMPRESIÓN #${kudeOpts.reprintNumber}</div>`
      : '';
  const qrSection =
    kudeOpts?.qrSvg || kudeOpts?.cdc44
      ? `<section class="kude-qr-box">
          ${kudeOpts.qrSvg ? `<div class="qr-svg">${kudeOpts.qrSvg}</div>` : ''}
          ${
            kudeOpts.cdc44
              ? `<div class="cdc">CDC: ${escapeTicketHtml(formatSifenCdc44(kudeOpts.cdc44))}</div>`
              : ''
          }
          <div class="qr-note">Consulte en ekuatia.set.gov.py/consultas</div>
        </section>`
      : '';
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 76mm;
      background: #ffffff;
      color: #000000;
      font-family: 'Courier New', Courier, monospace;
      font-size: 11px;
      line-height: 1.32;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ticket-80mm {
      width: 76mm;
      padding: 2mm 1mm 6mm;
      margin: 0 auto;
    }
    .reprint-badge {
      border: 1px solid #000000;
      text-align: center;
      font-weight: bold;
      padding: 2px 4px;
      margin-bottom: 4px;
      font-size: 10.5px;
    }
    pre {
      margin: 0;
      font-family: inherit;
      font-size: 11px;
      line-height: 1.32;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .kude-qr-box {
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px dashed #000000;
      text-align: center;
    }
    .qr-svg svg {
      width: 34mm;
      height: 34mm;
      display: inline-block;
    }
    .cdc {
      margin-top: 4px;
      font-size: 9px;
      line-height: 1.25;
      word-break: break-word;
    }
    .qr-note {
      margin-top: 3px;
      font-size: 9px;
    }
  </style>
</head>
<body>
  <main class="ticket-80mm">${reprintBanner}<pre>${safeBody}</pre>${qrSection}</main>
</body>
</html>`;
}

export const PYG_CASH_DENOMINATIONS = [
  100000,
  50000,
  20000,
  10000,
  5000,
  2000,
  1000,
  500,
  100,
  50,
] as const;

export type PosShiftLabel = 'MANANA' | 'TARDE' | 'NOCHE' | 'COMPLETO';

export const POS_SHIFT_LABELS: Record<PosShiftLabel, string> = {
  MANANA: 'Mañana',
  TARDE: 'Tarde',
  NOCHE: 'Noche',
  COMPLETO: 'Jornada Completa',
};

export type PosDenominationCounts = Record<string, number>;

export function computePygDenominationsTotal(
  counts: PosDenominationCounts | null | undefined
): {
  totalPyg: number;
  normalizedCounts: Record<string, number>;
  totalPieces: number;
} {
  let total = ErpDecimal.zero(0);
  let totalPieces = 0;
  const normalizedCounts: Record<string, number> = {};

  for (const denom of PYG_CASH_DENOMINATIONS) {
    const key = String(denom);
    const rawQty = counts?.[key] ?? 0;
    const qtyNum = Number.isFinite(Number(rawQty))
      ? Math.max(0, Math.floor(Number(rawQty)))
      : 0;
    normalizedCounts[key] = qtyNum;
    if (qtyNum > 0) {
      totalPieces += qtyNum;
      total = total.add(
        ErpDecimal.from(String(denom), 0).mul(ErpDecimal.from(String(qtyNum), 0), 0)
      );
    }
  }

  return {
    totalPyg: Number(total.toFixed(0)),
    normalizedCounts,
    totalPieces,
  };
}

export interface PosChannelReconciliationDto {
  openingFloatPyg: number;
  cashSalesPyg: number;
  totalCashInPyg: number;
  totalCashOutPyg: number;
  expectedCashDrawerPyg: number;
  countedCashPyg: number;
  cashVariancePyg: number;
  retainedFloatPyg: number;
  cashToRemitPyg: number;
  openingPosBatchPyg: number;
  expectedPosSalesPyg: number;
  countedPosReadingPyg: number;
  declaredPosTurnPyg: number;
  posVariancePyg: number;
  openingTransferPyg: number;
  expectedTransferSalesPyg: number;
  countedTransferReadingPyg: number;
  declaredTransferTurnPyg: number;
  transferVariancePyg: number;
  expectedCheckPyg: number;
  countedCheckPyg: number;
  checkVariancePyg: number;
  totalExpectedPyg: number;
  totalDeclaredPyg: number;
  totalVariancePyg: number;
  hasAnyVariance: boolean;
}

export function computePosMultiChannelReconciliation(params: {
  openingFloatPyg: number | string;
  cashSalesPyg: number | string;
  totalCashInPyg: number | string;
  totalCashOutPyg: number | string;
  countedCashPyg: number | string;
  retainedFloatPyg?: number | string | null;
  openingPosBatchPyg?: number | string | null;
  expectedPosSalesPyg?: number | string | null;
  countedPosReadingPyg?: number | string | null;
  openingTransferPyg?: number | string | null;
  expectedTransferSalesPyg?: number | string | null;
  countedTransferReadingPyg?: number | string | null;
  expectedCheckPyg?: number | string | null;
  countedCheckPyg?: number | string | null;
}): PosChannelReconciliationDto {
  const openingFloat = toSafePygDecimal(params.openingFloatPyg);
  const cashSales = toSafePygDecimal(params.cashSalesPyg);
  const cashIn = toSafePygDecimal(params.totalCashInPyg);
  const cashOut = toSafePygDecimal(params.totalCashOutPyg);
  const countedCash = toSafePygDecimal(params.countedCashPyg);

  const retainedFloat =
    params.retainedFloatPyg !== undefined && params.retainedFloatPyg !== null
      ? toSafePygDecimal(params.retainedFloatPyg)
      : countedCash;
  const cashToRemit = countedCash.sub(retainedFloat);

  const expectedCashDrawer = openingFloat.add(cashSales).add(cashIn).sub(cashOut);
  const cashVariance = countedCash.sub(expectedCashDrawer);

  const openingPosBatch = toSafePygDecimal(params.openingPosBatchPyg ?? 0);
  const expectedPosSales = toSafePygDecimal(params.expectedPosSalesPyg ?? 0);
  const countedPosReading =
    params.countedPosReadingPyg !== undefined && params.countedPosReadingPyg !== null
      ? toSafePygDecimal(params.countedPosReadingPyg)
      : openingPosBatch.add(expectedPosSales);
  const declaredPosTurn = countedPosReading.sub(openingPosBatch);
  const posVariance = declaredPosTurn.sub(expectedPosSales);

  const openingTransfer = toSafePygDecimal(params.openingTransferPyg ?? 0);
  const expectedTransferSales = toSafePygDecimal(params.expectedTransferSalesPyg ?? 0);
  const countedTransferReading =
    params.countedTransferReadingPyg !== undefined && params.countedTransferReadingPyg !== null
      ? toSafePygDecimal(params.countedTransferReadingPyg)
      : openingTransfer.add(expectedTransferSales);
  const declaredTransferTurn = countedTransferReading.sub(openingTransfer);
  const transferVariance = declaredTransferTurn.sub(expectedTransferSales);

  const expectedCheck = toSafePygDecimal(params.expectedCheckPyg ?? 0);
  const countedCheck =
    params.countedCheckPyg !== undefined && params.countedCheckPyg !== null
      ? toSafePygDecimal(params.countedCheckPyg)
      : expectedCheck;
  const checkVariance = countedCheck.sub(expectedCheck);

  const totalExpected = expectedCashDrawer
    .add(expectedPosSales)
    .add(expectedTransferSales)
    .add(expectedCheck);
  const totalDeclared = countedCash
    .add(declaredPosTurn)
    .add(declaredTransferTurn)
    .add(countedCheck);
  const totalVariance = totalDeclared.sub(totalExpected);

  const hasAnyVariance =
    !cashVariance.isZero() ||
    !posVariance.isZero() ||
    !transferVariance.isZero() ||
    !checkVariance.isZero();

  return {
    openingFloatPyg: Number(openingFloat.toFixed(0)),
    cashSalesPyg: Number(cashSales.toFixed(0)),
    totalCashInPyg: Number(cashIn.toFixed(0)),
    totalCashOutPyg: Number(cashOut.toFixed(0)),
    expectedCashDrawerPyg: Number(expectedCashDrawer.toFixed(0)),
    countedCashPyg: Number(countedCash.toFixed(0)),
    cashVariancePyg: Number(cashVariance.toFixed(0)),
    retainedFloatPyg: Number(retainedFloat.toFixed(0)),
    cashToRemitPyg: Number(cashToRemit.toFixed(0)),
    openingPosBatchPyg: Number(openingPosBatch.toFixed(0)),
    expectedPosSalesPyg: Number(expectedPosSales.toFixed(0)),
    countedPosReadingPyg: Number(countedPosReading.toFixed(0)),
    declaredPosTurnPyg: Number(declaredPosTurn.toFixed(0)),
    posVariancePyg: Number(posVariance.toFixed(0)),
    openingTransferPyg: Number(openingTransfer.toFixed(0)),
    expectedTransferSalesPyg: Number(expectedTransferSales.toFixed(0)),
    countedTransferReadingPyg: Number(countedTransferReading.toFixed(0)),
    declaredTransferTurnPyg: Number(declaredTransferTurn.toFixed(0)),
    transferVariancePyg: Number(transferVariance.toFixed(0)),
    expectedCheckPyg: Number(expectedCheck.toFixed(0)),
    countedCheckPyg: Number(countedCheck.toFixed(0)),
    checkVariancePyg: Number(checkVariance.toFixed(0)),
    totalExpectedPyg: Number(totalExpected.toFixed(0)),
    totalDeclaredPyg: Number(totalDeclared.toFixed(0)),
    totalVariancePyg: Number(totalVariance.toFixed(0)),
    hasAnyVariance,
  };
}

export function buildPosClosureZTicket80mmText(params: {
  companyName: string;
  companyRuc?: string | null;
  registerCode: string;
  sessionId: number;
  shiftLabel: PosShiftLabel;
  cashierName: string;
  closedByName?: string | null;
  openedAt: string;
  closedAt: string;
  salesCount: number;
  totalSalesPyg: number;
  closingDenominations?: PosDenominationCounts | null;
  reconciliation: PosChannelReconciliationDto;
  remarks?: string | null;
}): string {
  const sep = '-'.repeat(42);
  const dblSep = '='.repeat(42);
  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('es-PY', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
    } catch {
      return iso.slice(0, 16);
    }
  };
  const fmtDiff = (val: number) =>
    `${val > 0 ? '+' : ''}Gs. ${fmtGsTicket(val)}`;

  const r = params.reconciliation;
  const rows: string[] = [
    params.companyName.slice(0, 42),
    ...(params.companyRuc ? [`RUC: ${params.companyRuc}`] : []),
    'CIERRE DE TURNO - CORTE Z',
    dblSep,
    `Caja: ${params.registerCode}   Turno #${params.sessionId}`,
    `Franja: ${POS_SHIFT_LABELS[params.shiftLabel] ?? params.shiftLabel}`,
    `Cajero: ${params.cashierName.slice(0, 34)}`,
    ...(params.closedByName && params.closedByName !== params.cashierName
      ? [`Cerrado por: ${params.closedByName.slice(0, 29)}`]
      : []),
    `Apertura: ${fmtDate(params.openedAt)}`,
    `Cierre:   ${fmtDate(params.closedAt)}`,
    padTicketRow('Comprobantes:', `${params.salesCount} emitidos`),
    padTicketRow('Total Ventas:', `Gs. ${fmtGsTicket(params.totalSalesPyg)}`),
    sep,
  ];

  const denoms = params.closingDenominations ?? {};
  const denomRows = PYG_CASH_DENOMINATIONS.filter((d) => Number(denoms[String(d)] ?? 0) > 0);
  if (denomRows.length > 0) {
    rows.push('ARQUEO EFECTIVO (DENOMINACIONES PYG)');
    for (const d of denomRows) {
      const qty = Math.floor(Number(denoms[String(d)] ?? 0));
      rows.push(
        padTicketRow(
          `  ${fmtGsTicket(d)} x ${qty}`,
          `Gs. ${fmtGsTicket(d * qty)}`
        )
      );
    }
    rows.push(sep);
  }

  rows.push('ENCUADRE EFECTIVO');
  rows.push(padTicketRow('Fondo inicial:', `Gs. ${fmtGsTicket(r.openingFloatPyg)}`));
  rows.push(padTicketRow('Ventas efectivo:', `Gs. ${fmtGsTicket(r.cashSalesPyg)}`));
  rows.push(padTicketRow('Ingresos cambio:', `Gs. ${fmtGsTicket(r.totalCashInPyg)}`));
  rows.push(padTicketRow('Sangrias / retiros:', `-Gs. ${fmtGsTicket(r.totalCashOutPyg)}`));
  rows.push(padTicketRow('Esperado en caja:', `Gs. ${fmtGsTicket(r.expectedCashDrawerPyg)}`));
  rows.push(padTicketRow('Contado fisico:', `Gs. ${fmtGsTicket(r.countedCashPyg)}`));
  rows.push(padTicketRow('Diferencia efectivo:', fmtDiff(r.cashVariancePyg)));
  rows.push(sep);
  rows.push('RENDICION DE EFECTIVO');
  rows.push(padTicketRow('Fondo prox. turno:', `Gs. ${fmtGsTicket(r.retainedFloatPyg)}`));
  rows.push(padTicketRow('Efectivo a rendir:', `Gs. ${fmtGsTicket(r.cashToRemitPyg)}`));
  rows.push(sep);

  rows.push('ENCUADRE MEDIOS ELECTRONICOS');
  rows.push(padTicketRow('POS lectura inic.:', `Gs. ${fmtGsTicket(r.openingPosBatchPyg)}`));
  rows.push(padTicketRow('POS lectura cierre:', `Gs. ${fmtGsTicket(r.countedPosReadingPyg)}`));
  rows.push(padTicketRow('POS neto turno:', `Gs. ${fmtGsTicket(r.declaredPosTurnPyg)}`));
  rows.push(padTicketRow('POS esperado:', `Gs. ${fmtGsTicket(r.expectedPosSalesPyg)}`));
  rows.push(padTicketRow('Dif. POS Tarjetas:', fmtDiff(r.posVariancePyg)));
  rows.push(padTicketRow('Transf/QR inic.:', `Gs. ${fmtGsTicket(r.openingTransferPyg)}`));
  rows.push(padTicketRow('Transf/QR cierre:', `Gs. ${fmtGsTicket(r.countedTransferReadingPyg)}`));
  rows.push(padTicketRow('Transf/QR neto:', `Gs. ${fmtGsTicket(r.declaredTransferTurnPyg)}`));
  rows.push(padTicketRow('Transf/QR esperado:', `Gs. ${fmtGsTicket(r.expectedTransferSalesPyg)}`));
  rows.push(padTicketRow('Dif. Transf/QR:', fmtDiff(r.transferVariancePyg)));
  rows.push(padTicketRow('Cheques esperado:', `Gs. ${fmtGsTicket(r.expectedCheckPyg)}`));
  rows.push(padTicketRow('Cheques contado:', `Gs. ${fmtGsTicket(r.countedCheckPyg)}`));
  rows.push(padTicketRow('Dif. Cheques:', fmtDiff(r.checkVariancePyg)));
  rows.push(dblSep);
  rows.push(padTicketRow('DIFERENCIA TOTAL:', fmtDiff(r.totalVariancePyg)));

  if (params.remarks && params.remarks.trim()) {
    rows.push(sep);
    rows.push(`Obs: ${params.remarks.trim().slice(0, 120)}`);
  }

    rows.push('');
  rows.push('_____________________   ____________________');
  rows.push('    Firma Cajero           Recibido por');
  rows.push('');
  return rows.join('\n');
}

export interface PosBuyerNormalizedResult {
  valid: boolean;
  isNamedBuyer: boolean;
  buyerName: string;
  buyerTaxId: string;
  docKind: 'CONSUMIDOR_FINAL' | 'RUC' | 'CI';
  code?: 'SLS_INVALID_BUYER_TAX_ID' | 'SLS_POS_BUYER_NAME_REQUIRED';
  error?: string;
}

/**
 * Valida y normaliza la identidad del comprador en Caja PDV (DNIT RG 90):
 * - Vacío, `44444401-7`, `444444017` o `0` -> Consumidor Final (`44444401-7`).
 * - Con guion (`-`) -> Valida RUC paraguayo Módulo 11.
 * - Solo dígitos (5..10) -> Cédula de Identidad paraguaya.
 * - Si el comprador es nominado (RUC o CI), exige nombre o razón social distinto de "Consumidor Final".
 */
export function normalizePosInvoiceBuyer(input: {
  buyerName?: string | null;
  buyerTaxId?: string | null;
}): PosBuyerNormalizedResult {
  const rawName = String(input.buyerName ?? '').trim().replace(/\s+/g, ' ');
  const rawDoc = String(input.buyerTaxId ?? '').trim().replace(/\s+/g, '');

  const isCfPlaceholder =
    !rawDoc ||
    rawDoc === '0' ||
    rawDoc === '44444401-7' ||
    rawDoc === '444444017';

  if (isCfPlaceholder) {
    return {
      valid: true,
      isNamedBuyer: false,
      buyerName: rawName || 'Consumidor Final / Innominado',
      buyerTaxId: '44444401-7',
      docKind: 'CONSUMIDOR_FINAL',
    };
  }

  let formattedDoc = rawDoc;
  let docKind: 'RUC' | 'CI' = 'CI';

  if (rawDoc.includes('-')) {
    const check = validateParaguayRuc(rawDoc);
    if (!check.valid) {
      return {
        valid: false,
        isNamedBuyer: true,
        buyerName: rawName,
        buyerTaxId: rawDoc,
        docKind: 'RUC',
        code: 'SLS_INVALID_BUYER_TAX_ID',
        error: check.error ?? 'RUC paraguayo inválido (Módulo 11).',
      };
    }
    formattedDoc = check.formatted;
    docKind = 'RUC';
  } else if (/^[1-9][0-9]{4,9}$/.test(rawDoc)) {
    docKind = 'CI';
  } else {
    return {
      valid: false,
      isNamedBuyer: true,
      buyerName: rawName,
      buyerTaxId: rawDoc,
      docKind: 'CI',
      code: 'SLS_INVALID_BUYER_TAX_ID',
      error:
        'Ingresá un RUC válido con guion y dígito verificador (ej. 80012345-7) o una C.I. numérica de 5 a 10 dígitos.',
    };
  }

  const lowerName = rawName.toLowerCase();
  const isDefaultCfName =
    !rawName ||
    lowerName === 'consumidor final' ||
    lowerName === 'consumidor final / innominado' ||
    lowerName === 'innominado';
  if (isDefaultCfName || rawName.length < 2) {
    return {
      valid: false,
      isNamedBuyer: true,
      buyerName: rawName,
      buyerTaxId: formattedDoc,
      docKind,
      code: 'SLS_POS_BUYER_NAME_REQUIRED',
      error:
        'Ingresá la razón social o nombre del cliente para emitir factura con RUC/CI.',
    };
  }

  return {
    valid: true,
    isNamedBuyer: true,
    buyerName: rawName.slice(0, 200),
    buyerTaxId: formattedDoc,
    docKind,
  };
}
