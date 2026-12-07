// ============================================================================
// SITTO ERP — MÓDULO 01: ADMINISTRACIÓN DEL SISTEMA, PERÍODOS Y GOBERNANZA
// Tipos de configuración inmutable post-transacción, períodos de contabilización,
// series documentales SAP ObjType, saldos iniciales, suplentes y alertas seguras.
// ============================================================================

import type {
  BranchId,
  CurrencyCode,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type RateCalculationMethod = 'DIRECT' | 'INDIRECT';
export type InventoryValuationMethod = 'MOVING_AVERAGE' | 'FIFO' | 'STANDARD';
export type NegativeStockMode = 'BLOCK' | 'BY_WAREHOUSE' | 'GLOBAL';
export type CreditLimitCheckScope = 'NONE' | 'INVOICE' | 'DELIVERY' | 'ORDER';
export type CreditLimitMode = 'IGNORE' | 'WARNING' | 'BLOCK';

export interface CompanySettingsRecord extends VersionedTenantEntity {
  companyName: string;
  /** En V1 (Paraguay MiPyME) el RUC es estrictamente opcional. */
  taxIdOpt?: string;
  /** Campo bloqueado tras la primera contabilización o movimiento de stock. */
  localCurrency: CurrencyCode;
  /** Campo bloqueado tras la primera contabilización o movimiento de stock. */
  systemCurrency: CurrencyCode;
  defaultRateMethod: RateCalculationMethod;
  /** Campo bloqueado tras el primer movimiento de stock. */
  valuationMethod: InventoryValuationMethod;
  /** Campo bloqueado tras la primera contabilización. */
  perpetualInventory: boolean;
  allowNegativeStock: boolean;
  negativeStockMode: NegativeStockMode;
  creditLimitCheckScope: CreditLimitCheckScope;
  creditLimitMode: CreditLimitMode;
  /** Campo bloqueado tras la primera contabilización. */
  useSegmentedCoa: boolean;
  decimalTotals: number;
  decimalPrices: number;
  decimalRates: number;
  decimalQuantities: number;
  decimalPercents: number;
  multiBranchEnabled: boolean;
  fiscalYearStartMonth: number;
  countryCode: string;
}

export type PostingPeriodStatus =
  | 'UNLOCKED'
  | 'UNLOCKED_EXCEPT_SALES'
  | 'CLOSING_PERIOD'
  | 'LOCKED'
  | 'ARCHIVED';

export interface PostingPeriodRecord extends VersionedTenantEntity {
  periodCode: string; // Ej: 2026-01
  periodName: string;
  fiscalYear: number;
  monthIndex: number;
  startDateIso: string;
  endDateIso: string;
  dueDateFromIso: string;
  dueDateToIso: string;
  status: PostingPeriodStatus;
}

export interface DocumentSeriesConfigRecord extends VersionedTenantEntity {
  seriesName: string;
  sapObjType: number;
  docSubType?: string;
  prefix: string;
  suffix?: string;
  initialNumber: number;
  nextNumber: number;
  lastNumber: number;
  branchId?: BranchId;
  periodIndicator: string;
  isDefault: boolean;
  locked: boolean;
  numDigits: number;
}

export type AllowedAlertTable =
  | 'stock_balances'
  | 'journal_entries'
  | 'bank_payments'
  | 'purchase_orders'
  | 'sales_orders'
  | 'fixed_assets_nic16'
  | 'business_partners';

export type AlertFrequency = 'IMMEDIATE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface AlertRuleRecord extends VersionedTenantEntity {
  name: string;
  description?: string;
  active: boolean;
  triggerType: 'SYSTEM_EVENT' | 'QUERY_THRESHOLD';
  eventType?: string;
  allowedTable?: AllowedAlertTable;
  queryCondition?: string;
  frequency: AlertFrequency;
  recipientUserIds: UserId[];
  lastTriggeredAtUtc?: string;
}

export interface ApprovalSubstituteRecord extends VersionedTenantEntity {
  authorizerUserId: UserId;
  substituteUserId: UserId;
  validFromIso: string;
  validToIso: string;
  active: boolean;
  reason?: string;
}

export type OpeningBalanceType = 'GL_ACCOUNT' | 'BUSINESS_PARTNER' | 'INVENTORY';

export interface GlOpeningBalanceLine {
  accountCode: string;
  debitMinor?: MinorUnitAmount;
  creditMinor?: MinorUnitAmount;
  currency?: CurrencyCode;
  costCenterId?: string;
  memo?: string;
}

export interface BpOpeningBalanceLine {
  partnerId: string;
  role: 'CUSTOMER' | 'SUPPLIER';
  /** Saldo de apertura positivo: CxC para CUSTOMER, CxP para SUPPLIER. */
  balanceMinor: MinorUnitAmount;
  currency?: CurrencyCode;
  accountCode?: string;
  memo?: string;
}

export interface InventoryOpeningBalanceLine {
  itemId: string;
  warehouseId: string;
  quantity: number;
  unitCostMinor: MinorUnitAmount;
  memo?: string;
}

export interface IntegrityAnomaly {
  code: string;
  severity: 'CRITICAL' | 'WARNING';
  entityType: string;
  entityId: string;
  message: string;
}

export interface IntegrityAuditReport {
  tenantId: string;
  healthy: boolean;
  checkedAtUtc: string;
  metrics: {
    journalEntriesChecked: number;
    stockBalancesChecked: number;
    postingPeriodsChecked: number;
    chartAccountsChecked: number;
  };
  anomalies: IntegrityAnomaly[];
}
