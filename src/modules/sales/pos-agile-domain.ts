import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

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

    const lineGross = toSafePygDecimal(line.unitPriceGrossPyg)
      .mul(ErpDecimal.from(String(qtyNum), 4))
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
  companyRuc?: string;
  timbradoNumber?: string | null;
  receiptNumber?: string | null;
  registerCode: string;
  voucherNumber: string;
  issuedAt: Date;
  customerLabel: string;
  customerDoc?: string | null;
  lines: readonly PosCartLine[];
  totals: PosCartTotals;
  settlement: PosMixedPaymentResult;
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
    params.companyName.slice(0, 42),
    ...(params.companyRuc ? [`RUC: ${params.companyRuc}`] : []),
    ...(params.timbradoNumber ? [`Timbrado: ${params.timbradoNumber}`] : []),
    `${params.registerCode} · ${params.voucherNumber}`,
    ...(params.receiptNumber ? [`Recibo: ${params.receiptNumber}`] : []),
    `Fecha: ${dateStr}`,
    `Cliente: ${params.customerLabel.slice(0, 32)}`,
    ...(params.customerDoc ? [`Doc.: ${params.customerDoc}`] : []),
    sep,
  ];

  for (const l of params.lines) {
    const subtotal = Math.round(l.unitPriceGrossPyg * l.quantity);
    const uomSuffix = l.uomCode && l.uomCode.trim() ? ` ${l.uomCode.trim()}` : '';
    const left = `${l.name.slice(0, 18)} x${l.quantity}${uomSuffix}`;
    rows.push(padTicketRow(left, `Gs. ${fmtGsTicket(subtotal)}`));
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
  rows.push(sep);
  rows.push(padTicketRow('TOTAL A PAGAR:', `Gs. ${fmtGsTicket(params.totals.totalGrossPyg)}`));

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

  rows.push(sep);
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
  title = 'Ticket PDV 80mm'
): string {
  const safeTitle = escapeTicketHtml(title);
  const safeBody = escapeTicketHtml(ticketText);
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
    pre {
      margin: 0;
      font-family: inherit;
      font-size: 11px;
      line-height: 1.32;
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <main class="ticket-80mm"><pre>${safeBody}</pre></main>
</body>
</html>`;
}
