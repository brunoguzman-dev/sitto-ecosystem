// ============================================================================
// SITTO ERP — MÓDULO 02: FINANZAS AVANZADAS, PRESUPUESTOS, COSTOS 5D Y NIC 16
// ============================================================================

import type {
  CostCenterId,
  CurrencyCode,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
  UniversalJournalLineInput,
} from '@/erp/kernel';

export interface JournalVoucherEntryDraft {
  postingDateIso: string;
  memo: string;
  lines: UniversalJournalLineInput[];
  sourceDocId?: string;
  isSalesDocument?: boolean;
}

export interface JournalVoucherBatchRecord extends VersionedTenantEntity {
  batchNumber: string;
  memo: string;
  status: 'OPEN' | 'POSTED' | 'VOIDED';
  draftEntries: JournalVoucherEntryDraft[];
  postedEntryIds: string[];
  createdByUserId: UserId;
  postedAtUtc?: string;
}

export type RecurringFrequency = 'MONTHLY' | 'WEEKLY' | 'QUARTERLY' | 'ANNUALLY';

export interface RecurringPostingTemplateRecord extends VersionedTenantEntity {
  code: string;
  description: string;
  frequency: RecurringFrequency;
  startDateIso: string;
  nextExecutionDateIso: string;
  endDateIso?: string;
  active: boolean;
  executionCount: number;
  lastExecutedEntryId?: string;
  lines: UniversalJournalLineInput[];
}

export interface CostDistributionAllocationLine {
  costCenterId: CostCenterId;
  costCenterCode: string;
  factorPercent: number;
}

export interface CostDistributionRuleRecord extends VersionedTenantEntity {
  ruleCode: string;
  description: string;
  dimension: 1 | 2 | 3 | 4 | 5;
  validFromIso: string;
  validToIso: string;
  active: boolean;
  allocations: CostDistributionAllocationLine[];
}

export interface CostAllocationSummaryRow {
  dimension: number;
  costCenterId: string;
  costCenterCode: string;
  allocatedDebitMinor: MinorUnitAmount;
  allocatedCreditMinor: MinorUnitAmount;
  netCostMinor: MinorUnitAmount;
}

export type BudgetExceedAction = 'BLOCK' | 'WARNING' | 'IGNORE';

export interface AccountBudgetRecord extends VersionedTenantEntity {
  accountCode: string;
  fiscalYear: number;
  costCenterId?: CostCenterId;
  currency: CurrencyCode;
  annualLimitMinor: MinorUnitAmount;
  monthlyLimitMinor: MinorUnitAmount;
  actionOnExceed: BudgetExceedAction;
}

export type FixedAssetDepreciationMethod =
  | 'STRAIGHT_LINE'
  | 'DECLINING_BALANCE'
  | 'NO_DEPRECIATION';

export type FixedAssetNic16Class =
  | 'IT_EQUIPMENT'
  | 'FURNITURE'
  | 'VEHICLE'
  | 'MACHINERY'
  | 'BUILDING';

export type FixedAssetNic16Status = 'NEW' | 'CAPITALIZED' | 'RETIRED';

export interface FixedAssetTransactionRecord {
  id: string;
  txType:
    | 'CAPITALIZATION'
    | 'DEPRECIATION'
    | 'RETIREMENT_SALE'
    | 'RETIREMENT_SCRAPPING';
  postingDateIso: string;
  amountMinor: MinorUnitAmount;
  journalEntryId: string;
  memo: string;
}

export interface FixedAssetNic16Record extends VersionedTenantEntity {
  assetCode: string;
  description: string;
  assetClass: FixedAssetNic16Class;
  currency: CurrencyCode;
  acquisitionDateIso: string;
  capitalizationDateIso?: string;
  usefulLifeMonths: number;
  method: FixedAssetDepreciationMethod;
  /** Porcentaje de amortización decreciente anual (ej. 200 = saldo doblemente decreciente). */
  decliningFactorPercent: number;
  /** Cuando true, conmuta automáticamente a línea recta cuando SL > DB. */
  switchToStraightLine: boolean;
  salvageValueMinor: MinorUnitAmount;
  acquisitionCostMinor: MinorUnitAmount;
  accumulatedDepreciationMinor: MinorUnitAmount;
  netBookValueMinor: MinorUnitAmount;
  depreciatedMonths: number;
  assetAccountCode: string;
  accumDepAccountCode: string;
  depExpenseAccountCode: string;
  clearingAccountCode: string;
  costCenterId?: CostCenterId;
  status: FixedAssetNic16Status;
  retirementDateIso?: string;
  transactions: FixedAssetTransactionRecord[];
}

export interface DepreciationSimulationLine {
  periodIndex: number;
  depreciationMinor: MinorUnitAmount;
  accumulatedMinor: MinorUnitAmount;
  netBookValueMinor: MinorUnitAmount;
  switchedToStraightLine: boolean;
}
