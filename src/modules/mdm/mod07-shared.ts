import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import type {
  PyCreditEnforcement,
  PyPaymentConditionCode,
  PyTaxDocType,
  PyTaxpayerType,
} from '@/lib/paraguay-catalog-2026';

export class Mod07ApiError extends Error {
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
    this.name = 'Mod07ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type BpType = 'CUSTOMER' | 'VENDOR' | 'LEAD';
export type BpEntityClass = 'COMPANY' | 'PRIVATE' | 'GOVERNMENT' | 'EMPLOYEE';
export type BpConsolidationType = 'PAYMENT' | 'DELIVERY';
export type EffectiveDiscountRule =
  | 'LOWEST'
  | 'HIGHEST'
  | 'AVERAGE'
  | 'TOTAL'
  | 'MULTIPLIED';
export type BlanketAgreementScope = 'SALES' | 'PURCHASING';
export type BlanketAgreementType = 'GENERAL' | 'SPECIFIC';
export type BlanketAgreementMethod = 'ITEM' | 'MONETARY';
export type BlanketAgreementStatus =
  | 'DRAFT'
  | 'APPROVED'
  | 'ON_HOLD'
  | 'TERMINATED'
  | 'CANCELLED';

export interface BpGroupDto {
  bpGroupId: number;
  companyId: number;
  code: string;
  name: string;
  groupType: 'CUSTOMER' | 'VENDOR';
  defaultPriceListId: number | null;
  defaultEffectiveDisc: EffectiveDiscountRule;
  isActive: boolean;
}

export interface BpContactDto {
  contactId: number;
  contactCode: string;
  firstName: string | null;
  lastName: string | null;
  position: string | null;
  phone1: string | null;
  mobilePhone: string | null;
  email: string | null;
  isDefault: boolean;
  marketingConsent: boolean;
  isActive: boolean;
}

export interface BpAddressDto {
  addressId: number;
  addressType: 'BILL_TO' | 'SHIP_TO';
  addressName: string;
  street: string | null;
  city: string | null;
  stateCode: string | null;
  countryCode: string;
  zipCode: string | null;
  pyDepartmentCode: number | null;
  pyDistrictName: string | null;
  taxCodeOverrideId: number | null;
  glnCode: string | null;
  isDefault: boolean;
}

export interface BpBankAccountDto {
  bpBankId: number;
  bankCountryCode: string;
  bankCode: string;
  accountNumber: string;
  accountHolderName: string | null;
  iban: string | null;
  bicSwift: string | null;
  isDefault: boolean;
}

export interface BpMasterDto {
  bpId: number;
  companyId: number;
  bpCode: string;
  bpType: BpType;
  bpName: string;
  foreignName: string | null;
  bpGroupId: number | null;
  entityClass: BpEntityClass;
  currencyCode: string;
  taxId: string | null;
  additionalId: string | null;
  taxDocType: PyTaxDocType;
  pyTaxpayerType: PyTaxpayerType;
  creditLimitEnforcement: PyCreditEnforcement;
  paymentConditionCode: PyPaymentConditionCode;
  defaultWhtCode: string | null;
  vendorTimbradoNumber: string | null;
  vendorTimbradoValidTo: string | null;
  vendorTimbradoExpired: boolean;
  pyDepartmentCode: number | null;
  pyCityName: string | null;
  phone1: string | null;
  mobilePhone: string | null;
  email: string | null;
  website: string | null;
  salespersonId: number | null;
  territoryId: number | null;
  industryId: number | null;
  consolidatingBpId: number | null;
  consolidatingBpCode: string | null;
  consolidationType: BpConsolidationType | null;
  paymentTermsId: number | null;
  priceListId: number | null;
  discountPct: string;
  effectiveDiscountRule: EffectiveDiscountRule;
  creditLimitLc: string;
  commitmentLimitLc: string;
  dunningTermId: number | null;
  interestRatePct: string;
  avgPaymentDelayDays: number;
  priorityNum: number;
  defaultPaymentMethod: string | null;
  paymentBlockCode: string | null;
  isSinglePayment: boolean;
  controlAccountId: number | null;
  controlAccountCode: string | null;
  dpClearingAccountCode: string | null;
  taxStatus: 'LIABLE' | 'EXEMPT' | 'EU';
  defaultTaxCode: string | null;
  whtLiable: boolean;
  propertiesFlags: number[];
  accountBalanceLc: string;
  accountBalanceSc: string;
  deliveriesBalanceLc: string;
  ordersBalanceLc: string;
  uncollectedChecksLc: string;
  isActive: boolean;
  isFrozen: boolean;
  frozenFrom: string | null;
  frozenTo: string | null;
  frozenRemarks: string | null;
  marketingConsent: boolean;
  hasTransactions: boolean;
  remarks: string | null;
  contacts: BpContactDto[];
  addresses: BpAddressDto[];
  bankAccounts: BpBankAccountDto[];
  paymentMethodCodes: string[];
  branchIds: number[];
}

export interface BpBalanceSummaryDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: BpType;
  consolidatingBpId: number | null;
  consolidationType: BpConsolidationType | null;
  childBpIds: number[];
  accountBalanceLc: string;
  accountBalanceSc: string;
  deliveriesBalanceLc: string;
  ordersBalanceLc: string;
  uncollectedChecksLc: string;
  creditLimitLc: string;
  commitmentLimitLc: string;
  consolidatedAccountBalanceLc: string;
  consolidatedExposureLc: string;
  availableCreditLc: string;
  isCreditLimitExceeded: boolean;
  avgPaymentDelayDays: number;
}

export interface BpCreditEvaluationDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  creditLimitLc: string;
  commitmentLimitLc: string;
  currentBalanceLc: string;
  ordersBalanceLc: string;
  deliveriesBalanceLc: string;
  uncollectedChecksLc: string;
  additionalAmountLc: string;
  projectedExposureLc: string;
  availableCreditLc: string;
  enforcement: PyCreditEnforcement;
  action: 'ALLOW' | 'WARN' | 'BLOCK';
  allowed: boolean;
  reason: string | null;
}

export interface BpCatalogNumberDto {
  catalogId: number;
  companyId: number;
  bpId: number;
  bpCode: string;
  bpName: string;
  itemId: number;
  itemCode: string;
  itemName: string;
  bpCatalogNo: string;
  bpItemDescription: string | null;
  bpBarcode: string | null;
  isDefault: boolean;
}

export interface BlanketAgreementScheduleDto {
  scheduleSeq: number;
  frequency:
    | 'DAILY'
    | 'WEEKLY'
    | 'MONTHLY'
    | 'QUARTERLY'
    | 'SEMIANNUALLY'
    | 'ANNUALLY'
    | 'ONE_TIME';
  fromDate: string;
  toDate: string;
  releaseInfo: string | null;
  plannedQty: string;
  plannedAmountDoc: string;
}

export interface BlanketAgreementLineDto {
  agreementId: number;
  lineNum: number;
  itemId: number | null;
  itemCode: string | null;
  description: string | null;
  uomCode: string | null;
  plannedQty: string;
  unitPriceDoc: string;
  cumulOrderedQty: string;
  cumulDeliveredQty: string;
  cumulInvoicedQty: string;
  cumulReturnedQty: string;
  openQty: string;
  plannedAmountDoc: string;
  discountPct: string;
  cumulOrderedAmtDoc: string;
  cumulDeliveredAmtDoc: string;
  cumulInvoicedAmtDoc: string;
  cumulReturnedAmtDoc: string;
  openAmountDoc: string;
  warehouseCode: string | null;
  schedules: BlanketAgreementScheduleDto[];
}

export interface BlanketAgreementDto {
  agreementId: number;
  companyId: number;
  agreementNum: number;
  agreementScope: BlanketAgreementScope;
  agreementType: BlanketAgreementType;
  agreementMethod: BlanketAgreementMethod;
  status: BlanketAgreementStatus;
  bpId: number;
  bpCode: string;
  bpName: string;
  currencyCode: string;
  description: string | null;
  startDate: string;
  endDate: string;
  signingDate: string | null;
  terminationDate: string | null;
  paymentTermsId: number | null;
  ignorePricesInAgr: boolean;
  renewalReminder: boolean;
  remindDaysBefore: number;
  remarks: string | null;
  lines: BlanketAgreementLineDto[];
  fulfillmentCount: number;
}

export interface BpReconOpenItemDto {
  transId: number;
  lineId: number;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: BpType;
  accountCode: string;
  postingDate: string;
  dueDate: string | null;
  sourceObjType: number;
  sourceDocEntry: number | null;
  ref1: string | null;
  memo: string;
  isCredit: boolean;
  originalAmountLc: string;
  openBalanceLc: string;
  currencyCode: string;
}

export interface BpDunningLevelDto {
  levelNum: number;
  letterName: string;
  effectiveAfterDays: number;
  minBalanceLc: string;
  feeAmountLc: string;
  calculateInterest: boolean;
  emailSubjectTpl?: string | null;
}

export interface BpDunningTermDto {
  dunningTermId: number;
  companyId: number;
  code: string;
  name: string;
  groupingMethod:
    | 'ONE_LETTER_PER_BP'
    | 'ONE_LETTER_PER_LEVEL'
    | 'ONE_LETTER_PER_INVOICE';
  daysInYear: 360 | 365;
  daysInMonth: number;
  annualInterestPct: string;
  feePerLetterLc: string;
  minBalanceLc: string;
  autoPostType: 'NONE' | 'INTEREST_ONLY' | 'FEE_ONLY' | 'INTEREST_AND_FEE';
  interestAccountCode: string;
  feeAccountCode: string;
  includeCreditMemos: boolean;
  includeUnreconPmts: boolean;
  levels: BpDunningLevelDto[];
}

export interface BpDunningRunLineDto {
  lineNum: number;
  bpId: number;
  bpCode: string;
  bpName: string;
  docObjType: number;
  docEntry: number;
  docNum: number;
  installmentId: number;
  dueDate: string;
  overdueDays: number;
  prevDunningLevel: number;
  newDunningLevel: number;
  openAmountLc: string;
  interestAmountLc: string;
  feeAmountLc: string;
  isSelected: boolean;
  generatedInvEntry: number | null;
  letterSentAt: string | null;
}

export interface BpDunningRunDto {
  runId: number;
  runCode: string;
  runDate: string;
  status: 'DRAFT' | 'RECOMMENDED' | 'EXECUTED' | 'CANCELLED';
  totalCustomers: number;
  totalOverdueLc: string;
  totalInterestLc: string;
  totalFeesLc: string;
  executedAt: string | null;
  lines: BpDunningRunLineDto[];
}

export interface HistoricalAgingRowDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: BpType;
  totalOpenLc: string;
  futureNotDueLc: string;
  bucket1To30Lc: string;
  bucket31To60Lc: string;
  bucket61To90Lc: string;
  bucketOver90Lc: string;
}

export interface HistoricalAgingReportDto {
  agingDate: string;
  bpType: 'CUSTOMER' | 'VENDOR';
  dateBasis: 'DUE_DATE' | 'POSTING_DATE' | 'TAX_DATE';
  controlAccountBalanceLc: string;
  agingTotalLc: string;
  varianceLc: string;
  rows: HistoricalAgingRowDto[];
}

export function computeSimpleMoratoryInterestLc(params: {
  openAmountLc: string;
  annualRatePct: string;
  interestDays: number;
  daysInYear: number;
  decimals?: number;
}): string {
  const dec = params.decimals ?? 2;
  if (params.interestDays <= 0) return ErpDecimal.zero(dec).toFixed(dec);
  const openAmt = ErpDecimal.from(params.openAmountLc, 6);
  const rate = ErpDecimal.from(params.annualRatePct, 6);
  if (openAmt.lte(0) || rate.lte(0)) return ErpDecimal.zero(dec).toFixed(dec);
  const interest = openAmt
    .mul(rate.div('100', 8), 8)
    .mul(String(params.interestDays), 8)
    .div(String(params.daysInYear), 8);
  return interest.round(dec).toFixed(dec);
}

export type AgingBucketKey =
  | 'FUTURE_NOT_DUE'
  | 'BUCKET_1_30'
  | 'BUCKET_31_60'
  | 'BUCKET_61_90'
  | 'BUCKET_OVER_90';

export function classifyAgingBucket(daysPast: number): AgingBucketKey {
  if (daysPast <= 0) return 'FUTURE_NOT_DUE';
  if (daysPast <= 30) return 'BUCKET_1_30';
  if (daysPast <= 60) return 'BUCKET_31_60';
  if (daysPast <= 90) return 'BUCKET_61_90';
  return 'BUCKET_OVER_90';
}

export function diffCalendarDays(laterDateIso: string, earlierDateIso: string): number {
  const a = new Date(`${laterDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${earlierDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((a - b) / 86_400_000);
}
