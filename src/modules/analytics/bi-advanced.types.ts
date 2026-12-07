// ============================================================================
// SITTO ERP — MÓDULO 15: BI AVANZADO, QUERY MANAGER, ESTADOS Y COPILOTO IA
// ============================================================================

import type {
  CurrencyCode,
  ErpTableName,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export interface BiSavedQueryRecord extends VersionedTenantEntity {
  queryCode: string;
  name: string;
  targetTable: ErpTableName;
  sqlPreview: string;
  selectedFields: string[];
  limit: number;
  active: boolean;
}

export interface SandboxedQueryResult {
  table: ErpTableName;
  rowCount: number;
  columns: string[];
  rows: Record<string, unknown>[];
}

export interface FinancialStatementsReport {
  currency: CurrencyCode;
  asOfDateIso: string;
  balanceSheet: {
    totalAssetsMinor: MinorUnitAmount;
    totalLiabilitiesMinor: MinorUnitAmount;
    totalEquityMinor: MinorUnitAmount;
    currentNetIncomeMinor: MinorUnitAmount;
    balanceEquationHolds: boolean;
    accounts: { code: string; name: string; accountType: string; balanceMinor: MinorUnitAmount }[];
  };
  profitAndLoss: {
    totalRevenueMinor: MinorUnitAmount;
    totalExpenseMinor: MinorUnitAmount;
    netIncomeMinor: MinorUnitAmount;
  };
}

export interface CopilotQueryResponse {
  question: string;
  answer: string;
  metrics: { label: string; value: string }[];
  sources: string[];
}
