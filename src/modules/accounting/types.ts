// ============================================================================
// SITTO ERP — MOTOR CONTABLE INTERNO (UNIVERSAL JOURNAL ACDOCA — SAP S/4HANA)
// Contabilidad de gestión interna de partida doble (Debe === Haber ACID),
// Plan de Cuentas base Paraguay editable, Cierre de Períodos, P&L por Centro
// de Costo, Aging CxC/CxP (30/60/90d) y Cashflow. Sin declaraciones SET/SIFEN.
// ============================================================================

import type {
  CostCenterId,
  CurrencyCode,
  MinorUnitAmount,
  UniversalJournalLineInput,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export interface ChartOfAccountRecord extends VersionedTenantEntity {
  code: string; // Ej: 1.1.01
  name: string;
  accountType: AccountType;
  isPostable: boolean;
  active: boolean;
  /** Cuenta asociativa/control CxC o CxP (requiere Business Partner obligatorio). */
  isControlAccount?: boolean;
  controlRole?: 'AR' | 'AP';
  /** Cuenta confidencial: solo ERP_ADMIN / SUPER_ADMIN / FINANCE_CONTROLLER pueden imputar. */
  isConfidential?: boolean;
  /** Cuenta congelada temporalmente: prohíbe nuevos asientos. */
  isFrozen?: boolean;
  /** Cuenta sujeta a control presupuestario en M2. */
  isBudgetRelevant?: boolean;
  /** Moneda permitida en la cuenta (MULTI = todas). */
  currencyCode?: CurrencyCode | 'MULTI';
}

export type FiscalPeriodStatus = 'OPEN' | 'CLOSED';

export interface FiscalPeriodRecord extends VersionedTenantEntity {
  year: number;
  month: number; // 1..12
  status: FiscalPeriodStatus;
  closedAtUtc: string | null;
  closedByUserId: UserId | null;
}

export type JournalSourceDocType =
  | 'MANUAL'
  | 'GRN'
  | 'PO'
  | 'DN'
  | 'WAL'
  | 'REVERSAL'
  | 'OPENING_BALANCE'
  | 'VOUCHER'
  | 'RECURRING'
  | 'FX_DIFF'
  | 'PERIOD_CLOSING'
  | 'ASSET_CAP'
  | 'ASSET_DEP'
  | 'ASSET_RET'
  | 'PMT_IN'
  | 'PMT_OUT'
  | 'DEPOSIT'
  | 'CHECK_BOUNCE'
  | 'BANK_RECON'
  | 'AR_INV'
  | 'AR_CN'
  | 'AR_DP'
  | 'AR_RET'
  | 'AP_INV'
  | 'AP_CN'
  | 'AP_DP'
  | 'AP_RET'
  | 'LANDED_COST'
  | 'INV_COUNT'
  | 'INV_REVAL'
  | 'PAYROLL'
  | 'NIIF15_POC'
  | 'PROD_ISSUE'
  | 'PROD_RECEIPT'
  | 'PROD_VAR'
  | 'SVC_EXPENSE';

export interface JournalEntryRecord extends VersionedTenantEntity {
  entryNumber: string; // AST-2026-000001
  postingDateIso: string; // YYYY-MM-DD
  fiscalYear: number;
  fiscalMonth: number;
  sourceDocType: JournalSourceDocType;
  sourceDocId: string;
  currency: CurrencyCode;
  totalDebitMinor: MinorUnitAmount;
  totalCreditMinor: MinorUnitAmount;
  status: 'POSTED' | 'VOIDED';
  reversedByEntryId: string | null;
  memo: string;
  lines: UniversalJournalLineInput[];
  postedByUserId: UserId;
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  totalDebitMinor: MinorUnitAmount;
  totalCreditMinor: MinorUnitAmount;
  /** Activos/Gastos: Debe - Haber; Pasivos/Patrimonio/Ingresos: Haber - Debe */
  naturalBalanceMinor: MinorUnitAmount;
}

export interface TrialBalanceReport {
  currency: CurrencyCode;
  totalDebitMinor: MinorUnitAmount;
  totalCreditMinor: MinorUnitAmount;
  balanced: boolean;
  rows: TrialBalanceRow[];
}

export interface ProfitAndLossLine {
  accountCode: string;
  accountName: string;
  amountMinor: MinorUnitAmount;
}

export interface ProfitAndLossReport {
  fromDateIso: string;
  toDateIso: string;
  currency: CurrencyCode;
  costCenterId?: CostCenterId;
  totalRevenueMinor: MinorUnitAmount;
  totalExpenseMinor: MinorUnitAmount;
  netIncomeMinor: MinorUnitAmount;
  netMarginPct: number;
  revenueLines: ProfitAndLossLine[];
  expenseLines: ProfitAndLossLine[];
}

export interface AgingItemRow {
  documentNumber: string;
  partnerName: string;
  dueDateIso: string;
  daysOverdue: number;
  bucket: '0_30' | '31_60' | '61_90' | 'OVER_90';
  amountMinor: MinorUnitAmount;
}

export interface AgingBucketSummary {
  current0To30Minor: MinorUnitAmount;
  days31To60Minor: MinorUnitAmount;
  days61To90Minor: MinorUnitAmount;
  over90DaysMinor: MinorUnitAmount;
  totalMinor: MinorUnitAmount;
  items: AgingItemRow[];
}

export interface CashflowProjectionReport {
  asOfDateIso: string;
  currency: CurrencyCode;
  expectedInflowsMinor: MinorUnitAmount;
  expectedOutflowsMinor: MinorUnitAmount;
  netProjectedCashflowMinor: MinorUnitAmount;
  receivablesAging: AgingBucketSummary;
  payablesAging: AgingBucketSummary;
}
