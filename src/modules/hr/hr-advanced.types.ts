// ============================================================================
// SITTO ERP — MÓDULO 13: RRHH AMPLIADO, ORGANIGRAMA, TIMESHEETS Y NÓMINA IPS
// ============================================================================

import type {
  CostCenterId,
  CurrencyCode,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export interface HrTimeSheetRecord extends VersionedTenantEntity {
  sheetNumber: string;
  sapObjType: 205;
  employeeId: string;
  userId: UserId;
  dateIso: string;
  startHour: string; // HH:mm
  endHour: string;   // HH:mm
  durationHours: number;
  projectCode?: string;
  billable: boolean;
  activityMemo: string;
}

export interface PayrollEmployeeLineInput {
  employeeId: string;
  employeeName: string;
  grossSalaryMinor: MinorUnitAmount;
  bonusesMinor?: MinorUnitAmount;
  otherDeductionsMinor?: MinorUnitAmount;
  /** Si se omite, calcula automáticamente IPS obrero (9%), IPS patronal (16.5%) y aguinaldo (8.33%). */
  ipsEmployeeMinor?: MinorUnitAmount;
  ipsEmployerMinor?: MinorUnitAmount;
  aguinaldoProvisionMinor?: MinorUnitAmount;
  netPayableMinor: MinorUnitAmount;
  costCenterId?: CostCenterId;
}

export interface HrPayrollBatchRecord extends VersionedTenantEntity {
  batchNumber: string;
  periodYearMonth: string; // YYYY-MM
  postingDateIso: string;
  currency: CurrencyCode;
  totalGrossAndBonusesMinor: MinorUnitAmount;
  totalIpsEmployeeMinor: MinorUnitAmount;
  totalIpsEmployerMinor: MinorUnitAmount;
  totalAguinaldoMinor: MinorUnitAmount;
  totalNetPayableMinor: MinorUnitAmount;
  linesCount: number;
  journalEntryId: string;
}
