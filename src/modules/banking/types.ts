// ============================================================================
// SITTO ERP — MÓDULO 07: BANCOS, COBRANZAS, PAGOS, CHEQUES Y EXTRACTOS BSP
// Cobertura SAP B1 Module 07 (ObjType 24/46/25/57) + ISO 20022 pain.001.001.09
// + PCI-DSS (solo last4) + Conciliación Bancaria SHA-256 + Flujo NIC 7.
// ============================================================================

import type {
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type PaymentType = 'INCOMING' | 'OUTGOING';
export type PaymentMeans =
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'CHECK'
  | 'ENDORSED_CHECK'
  | 'CARD';

export type PaymentStatus = 'POSTED' | 'CANCELED';

export interface HouseBankAccountRecord extends VersionedTenantEntity {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  iban?: string;
  bic?: string;
  currency: CurrencyCode;
  glAccountCode: string;
  currentBookBalanceMinor: MinorUnitAmount;
  nextCheckNumber: number;
  active: boolean;
}

export interface PaymentInvoiceAllocation {
  docType: 'AR_INV' | 'AP_INV' | 'SO' | 'PO' | 'CREDIT_MEMO';
  docId: string;
  docNumber: string;
  appliedGrossMinor: MinorUnitAmount;
  cashDiscountMinor: MinorUnitAmount;
  netAppliedMinor: MinorUnitAmount;
  historicalRate?: number;
}

export interface PaymentCheckInput {
  checkNumber: string;
  bankCode?: string;
  dueDateIso: string;
  amountMinor: MinorUnitAmount;
  endorsementCheckId?: string;
}

export interface PaymentCardInput {
  cardBrand: string;
  last4: string;
  voucherCode: string;
  amountMinor: MinorUnitAmount;
  authCode?: string;
  /** Campos prohibidos por PCI-DSS: su sola presencia dispara rechazo inmediato. */
  pan?: string;
  cardNumber?: string;
  cvv?: string;
}

export interface BankPaymentRecord extends VersionedTenantEntity {
  paymentNumber: string;
  sapObjType: 24 | 46;
  paymentType: PaymentType;
  partnerId: string;
  partnerName: string;
  postingDateIso: string;
  currency: CurrencyCode;
  docRate: number;
  totalGrossMinor: MinorUnitAmount;
  cashDiscountMinor: MinorUnitAmount;
  whtDeductedMinor: MinorUnitAmount;
  netPaidMinor: MinorUnitAmount;
  realizedFxDiffMinor: MinorUnitAmount;
  isOnAccount: boolean;
  means: PaymentMeans;
  houseBankAccountId?: string;
  transferReference?: string;
  cardLast4?: string;
  cardVoucherCode?: string;
  allocations: PaymentInvoiceAllocation[];
  checkIds: string[];
  journalEntryId: string;
  fxJournalEntryId?: string;
  status: PaymentStatus;
  canceledByEntryId?: string;
  canceledAtUtc?: string;
}

export type BankCheckStatus =
  | 'IN_HAND'
  | 'DEPOSITED'
  | 'CLEARED'
  | 'ENDORSED'
  | 'BOUNCED'
  | 'CANCELED';

export interface BankCheckRecord extends VersionedTenantEntity {
  direction: 'RECEIVED' | 'ISSUED';
  checkNumber: string;
  bankCode: string;
  houseBankAccountId?: string;
  partnerId: string;
  partnerName: string;
  receiptPaymentId?: string;
  issuePaymentId?: string;
  endorsedToPaymentId?: string;
  depositId?: string;
  dueDateIso: string;
  currency: CurrencyCode;
  amountMinor: MinorUnitAmount;
  status: BankCheckStatus;
  journalEntryId?: string;
}

export interface BankDepositResult {
  depositId: string;
  depositNumber: string;
  grossDepositMinor: MinorUnitAmount;
  commissionMinor: MinorUnitAmount;
  commissionVatMinor: MinorUnitAmount;
  netBankCreditMinor: MinorUnitAmount;
  depositedCheckIds: string[];
  journalEntryId: string;
}

export interface PaymentWizardOpenItem {
  docId: string;
  docNumber: string;
  docType: 'AP_INV' | 'PO' | 'AR_INV' | 'SO' | 'CREDIT_MEMO';
  partnerId: string;
  partnerName: string;
  currency: CurrencyCode;
  openMinor: MinorUnitAmount;
  dueDateIso: string;
  paymentBlock?: boolean;
  ibanOrAccount?: string;
}

export interface PaymentWizardPartnerPlan {
  partnerId: string;
  partnerName: string;
  currency: CurrencyCode;
  grossInvoicesMinor: MinorUnitAmount;
  creditMemosNettedMinor: MinorUnitAmount;
  netToPayMinor: MinorUnitAmount;
  ibanOrAccount?: string;
  items: PaymentWizardOpenItem[];
}

export interface PaymentWizardRecommendation {
  plans: PaymentWizardPartnerPlan[];
  excludedBlockedItems: PaymentWizardOpenItem[];
  totalPlannedMinor: MinorUnitAmount;
}

export type BankStatementLineStatus =
  | 'UNMATCHED'
  | 'MATCHED_AUTO'
  | 'MATCHED_MANUAL'
  | 'POSTED_BANK_FEE';

export interface BankStatementLine {
  lineNo: number;
  valueDateIso: string;
  amountMinor: number; // positivo = crédito banco, negativo = débito banco
  reference: string;
  memo: string;
  status: BankStatementLineStatus;
  matchedPaymentId?: string;
  feeAccountCode?: string;
}

export interface BankStatementRecord extends VersionedTenantEntity {
  statementNumber: string;
  houseBankAccountId: string;
  statementDateIso: string;
  fileHashSha256: string;
  openingBalanceMinor: MinorUnitAmount;
  closingBalanceMinor: MinorUnitAmount;
  status: 'DRAFT' | 'FINALIZED';
  lines: BankStatementLine[];
  reconciliationEntryIds: string[];
}

export interface CashFlowSecurityBucket {
  level: 1 | 2 | 3 | 4 | 5;
  label: string;
  inflowMinor: MinorUnitAmount;
  outflowMinor: MinorUnitAmount;
  netMinor: MinorUnitAmount;
}

export interface CashFlowForecastReport {
  asOfDateIso: string;
  currency: CurrencyCode;
  buckets: CashFlowSecurityBucket[];
  openingCashMinor: MinorUnitAmount;
  projectedClosingCashMinor: MinorUnitAmount;
}
