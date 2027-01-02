import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod05ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = 'Mod05ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type SalesDocStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';

export interface SalesLineInput {
  itemId?: number;
  itemCode?: string;
  bpCatalogNo?: string;
  description?: string;
  warehouseId?: number | null;
  warehouseCode?: string;
  quantity?: string | number;
  uomId?: number | null;
  uomCode?: string;
  uomFactor?: string | number;
  batchId?: number | null;
  batchNumber?: string | null;
  unitPrice?: string | number;
  discountPct?: string | number;
  taxCode?: string;
  accountCode?: string;
  withoutQtyPosting?: boolean;
  returnReasonText?: string;
  returnAction?: 'RETURN' | 'CREDIT_MEMO' | 'REPLACEMENT';
  baseObjType?: number;
  baseDocEntry?: number;
  baseLineNum?: number;
  procurePoVendorId?: number;
}

export interface SalesDocHeaderSummaryDto {
  objType: number;
  docEntry: number;
  docNum: number;
  docType: 'ITEM' | 'SERVICE';
  docStatus: SalesDocStatus;
  cancelStatus: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpTaxId: string | null;
  postingDate: string;
  dueDate: string;
  currencyCode: string;
  exchangeRate: string;
  subtotalDoc: string;
  taxTotalDoc: string;
  docTotalDoc: string;
  docTotalLc: string;
  grossProfitTotalLc?: string;
  openAmountLc?: string;
  isReserveInvoice?: boolean;
  isPosInvoicePayment?: boolean;
  usesGsniAccount?: boolean;
  dpType?: 'REQUEST' | 'INVOICE';
  openDrawAmountDoc?: string;
  reopenedBaseOrder?: boolean;
  journalEntryId?: number | null;
  blanketAgreementId?: number | null;
  sourceOpportunityId?: number | null;
  baseObjType?: number | null;
  baseDocEntry?: number | null;
  pyDocTypeCode?: 'FAC' | 'NCE' | 'NDE';
  timbradoId?: number | null;
  timbradoNumber?: string | null;
  pyVoucherNumber?: string | null;
  pySaleCondition?: 'CONTADO' | 'CREDITO';
  posSessionId?: number | null;
  linkedRemisionId?: number | null;
  linkedRemisionNumber?: string | null;
  receiptNumber?: string | null;
  debitMemoReason?: string | null;
  cashierUserId?: number;
  cashierName?: string | null;
  sellerUserId?: number;
  sellerName?: string | null;
  reprintCount?: number;
  paymentSplits?: PosPaymentSplitDto[];
  sifenCdc44?: string | null;
  sifenQrUrl?: string | null;
  sifenDocument?: {
    sifenDocId: number;
    cdc44: string;
    status: string;
    qrUrl: string;
  } | null;
  remarks: string | null;
  lines: Array<{
    lineNum: number;
    lineStatus?: string;
    treeType?: string;
    itemId: number | null;
    itemCode: string | null;
    bpCatalogNo?: string | null;
    description: string;
    warehouseCode: string;
    quantity: string;
    openQuantity?: string;
    unitPrice: string;
    discountPct?: string;
    uomCode?: string;
    batchNumber?: string | null;
    taxCode: string;
    lineTotalDoc: string;
    taxAmountDoc: string;
    grossProfitLc?: string;
    openReserveDelivQty?: string;
    withoutQtyPosting?: boolean;
    baseObjType?: number | null;
    baseDocEntry?: number | null;
    baseLineNum?: number | null;
  }>;
}

export interface SalesRelationshipMapDto {
  rootObjType: number;
  rootDocEntry: number;
  nodes: Array<{
    key: string;
    objType: number;
    docEntry: number;
    docNum: number;
    label: string;
    status: string;
    docTotalLc: string;
  }>;
  edges: Array<{
    fromKey: string;
    toKey: string;
    relationType: string;
  }>;
}

export interface DocGenerationRunDto {
  runId: number;
  runName: string;
  sourceObjType: number;
  targetObjType: number;
  consolidationMode:
    | 'NO_CONSOLIDATION'
    | 'BY_BP'
    | 'BY_BP_PAYMENT_TERMS'
    | 'BY_BP_SHIP_TO';
  postingDate: string;
  status: 'SIMULATED' | 'EXECUTED' | 'PARTIAL_FAILURE' | 'FAILED';
  sourceDocsCount: number;
  targetDocsCreated: number;
  results: Array<{
    bpId: number;
    bpCode: string;
    sourceDocEntries: number[];
    targetDocEntry: number | null;
    targetDocNum: number | null;
    status: 'CREATED' | 'SIMULATED' | 'ERROR';
    errorCode?: string;
    errorMessage?: string;
  }>;
}

export function computeGrossProfitMetrics(params: {
  netRevenueLc: string;
  baseCostTotalLc: string;
  formula?: 'SALES_PRICE' | 'BASE_PRICE';
}): { grossProfitLc: string; grossProfitPct: string } {
  const net = ErpDecimal.from(params.netRevenueLc, 4);
  const cost = ErpDecimal.from(params.baseCostTotalLc, 4);
  const gp = net.sub(cost);
  const denom =
    params.formula === 'BASE_PRICE' ? cost : net;
  const pct = denom.isZero()
    ? ErpDecimal.zero(2)
    : gp.div(denom, 6).mul('100', 4).round(2);
  return {
    grossProfitLc: gp.toFixed(2),
    grossProfitPct: pct.toFixed(2),
  };
}

export function buildInstallmentSchedule(params: {
  totalDoc: string;
  totalLc: string;
  postingDate: string;
  dueDate: string;
  numInstallments?: number;
  dueDates?: string[];
  decimals?: number;
}): Array<{
  installmentId: number;
  dueDate: string;
  percentage: string;
  totalDoc: string;
  totalLc: string;
}> {
  const n = Math.max(1, params.numInstallments ?? 1);
  const dec = params.decimals ?? 2;
  const totDoc = ErpDecimal.from(params.totalDoc, 4);
  const totLc = ErpDecimal.from(params.totalLc, 4);
  const pctEach = ErpDecimal.from('100', 4).div(String(n), 4);

  let usedDoc = ErpDecimal.zero(4);
  let usedLc = ErpDecimal.zero(4);
  const out: Array<{
    installmentId: number;
    dueDate: string;
    percentage: string;
    totalDoc: string;
    totalLc: string;
  }> = [];

  for (let i = 1; i <= n; i++) {
    const isLast = i === n;
    const amtDoc = isLast
      ? totDoc.sub(usedDoc)
      : totDoc.div(String(n), dec).round(dec);
    const amtLc = isLast
      ? totLc.sub(usedLc)
      : totLc.div(String(n), dec).round(dec);
    usedDoc = usedDoc.add(amtDoc);
    usedLc = usedLc.add(amtLc);
    out.push({
      installmentId: i,
      dueDate: params.dueDates?.[i - 1] ?? params.dueDate ?? params.postingDate,
      percentage: pctEach.toFixed(2),
      totalDoc: amtDoc.toFixed(dec),
      totalLc: amtLc.toFixed(dec),
    });
  }
  return out;
}

export interface SlsPosSessionDto {
  sessionId: number;
  registerCode: string;
  shiftLabel: 'MANANA' | 'TARDE' | 'NOCHE' | 'COMPLETO';
  cashierUserId: number;
  cashierOperatorId: number | null;
  cashierName: string;
  previousSessionId: number | null;
  handoverVarianceLc: string;
  openedAt: string;
  closedAt: string | null;
  openingFloatLc: string;
  openingDenominations: Record<string, number>;
  openingPosBatchLc: string;
  openingTransferLc: string;
  expectedCashLc: string;
  expectedCardLc: string;
  expectedTransferLc: string;
  expectedCheckLc: string;
  expectedWhtLc: string;
  countedCashLc: string | null;
  closingDenominations: Record<string, number> | null;
  countedPosTotalLc: string | null;
  countedTransferTotalLc: string | null;
  countedCheckTotalLc: string | null;
  cashVarianceLc: string | null;
  posVarianceLc: string | null;
  transferVarianceLc: string | null;
  checkVarianceLc: string | null;
  closingRetainedFloatLc: string | null;
  cashToRemitLc: string | null;
  closedByOperatorId: number | null;
  closedByName: string | null;
  blindCloseApplied: boolean;
  salesCount: number;
  totalSalesLc: string;
  zClosureJeId: number | null;
  status: 'OPEN' | 'CLOSED';
  remarks: string | null;
}

export interface SlsOfficialReceiptDto {
  receiptId: number;
  receiptNumber: string;
  receiptDate: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpTaxId: string | null;
  invoiceDocEntry: number | null;
  invoiceVoucherNumber: string | null;
  currencyCode: string;
  exchangeRate: string;
  cashAmountLc: string;
  transferAmountLc: string;
  cardAmountLc: string;
  checkAmountLc: string;
  whtIvaAmountLc: string;
  whtCertNumber: string | null;
  totalCollectedLc: string;
  changeGivenLc: string;
  posSessionId: number | null;
  journalEntryId: number | null;
  reconNum: number | null;
  status: 'POSTED' | 'CANCELLED';
  remarks: string | null;
}

export interface SlsPosCashMovementDto {
  movementId: number;
  sessionId: number;
  movementType: 'CASH_IN' | 'CASH_OUT';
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

export type PosPaymentSplitMethod =
  | 'CASH'
  | 'DEBIT_CARD'
  | 'CREDIT_CARD'
  | 'QR_DEBIT'
  | 'QR_CREDIT'
  | 'TRANSFER_SIPAP'
  | 'CHECK';

export interface PosPaymentSplitDto {
  splitId?: number;
  method: PosPaymentSplitMethod;
  amountDoc: string;
  amountLc: string;
  referenceText?: string | null;
  brandOrBank?: string | null;
}

export interface PosOperatorDto {
  operatorId: number;
  userId: number;
  operatorCode: string;
  displayName: string;
  operatorRole: 'CASHIER' | 'ATC_SELLER' | 'SUPERVISOR';
  isActive: boolean;
  operatorToken?: string;
}

export interface PosLastClosedRegisterDto {
  sessionId: number;
  registerCode: string;
  closedAt: string | null;
  retainedFloatLc: string;
  countedPosTotalLc: string | null;
  countedTransferTotalLc: string | null;
  closedByName: string | null;
}

export interface PosReprintInvoiceSummaryDto {
  docEntry: number;
  docNum: number;
  pyVoucherNumber: string | null;
  receiptNumber: string | null;
  timbradoNumber: string | null;
  timbradoValidFrom: string | null;
  postingDate: string;
  createdAt?: string | null;
  bpName: string;
  bpTaxId: string | null;
  currencyCode: string;
  pySaleCondition: 'CONTADO' | 'CREDITO';
  docTotalDoc: string;
  subtotalDoc: string;
  taxTotalDoc: string;
  cashierName: string | null;
  sellerName: string | null;
  reprintCount: number;
  sifenCdc44: string | null;
  sifenQrUrl: string | null;
  paymentSplits: PosPaymentSplitDto[];
  lines: SalesDocHeaderSummaryDto['lines'];
}

export interface PosBootstrapCatalogItemDto {
  itemId: number;
  itemCode: string;
  itemName: string;
  defaultBarcode: string | null;
  brand: string | null;
  imageUrl: string | null;
  groupName: string | null;
  uomGroupId: number;
  invUomId: number;
  salesUomId: number;
  defaultTaxCode: string;
  taxRatePct: number;
  trackingMethod: 'NONE' | 'BATCH' | 'SERIAL';
  isInventoryItem?: boolean;
  salesPriceLc: string;
  totalInStockQty: string;
  popularityScore30d: number;
}

export interface PosBootstrapPayload {
  companySummary: {
    legalName: string;
    taxId: string;
  };
  activeTimbrado: {
    timbradoId: number;
    timbradoNumber: string;
    validFrom: string;
    validTo: string;
  } | null;
  openSession: SlsPosSessionDto | null;
  movements: SlsPosCashMovementDto[];
  paymentTotalsByMethod: Record<PosPaymentSplitMethod, string>;
  operators: PosOperatorDto[];
  lastClosedByRegister: Record<string, PosLastClosedRegisterDto>;
  security: {
    canSeeExpectedTotals: boolean;
    blindCloseForCashier: boolean;
    hasActiveOperators: boolean;
    hasActiveSupervisors: boolean;
    verifiedOperator: PosOperatorDto | null;
  };
  warehouses: Array<{
    warehouseId: number;
    warehouseCode: string;
    name: string;
    isActive: boolean;
  }>;
  uoms: Array<{
    uomId: number;
    uomCode: string;
    uomName: string;
    isActive: boolean;
  }>;
  uomGroups: Array<{
    uomGroupId: number;
    code: string;
    name: string;
    baseUomId: number;
    lines: Array<{
      altUomId: number;
      altQty: string;
      baseQty: string;
    }>;
  }>;
  itemPrices: Array<{
    priceListId: number;
    itemId: number;
    uomId: number;
    price: string;
  }>;
  warehouseStock: Array<{
    itemId: number;
    warehouseId: number;
    inStockQty: string;
  }>;
  batchStock: Array<{
    batchId: number;
    itemId: number;
    warehouseId: number;
    warehouseCode: string;
    batchNumber: string;
    expirationDate: string | null;
    status: string;
    onHandQty: string;
  }>;
  items: PosBootstrapCatalogItemDto[];
}
