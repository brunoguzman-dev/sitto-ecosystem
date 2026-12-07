// ============================================================================
// SITTO ERP — MÓDULO 06: SOCIOS DE NEGOCIO 360° AVANZADO
// Acuerdos Globales (Blanket Agreements 1250000025), Congelamiento por Rango,
// Jerarquía de Consolidación, Reconciliación Interna, Reclamación (Dunning)
// e Informe de Antigüedad (Aging Report).
// ============================================================================

import type {
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type BlanketAgreementMethod = 'MONETARY' | 'ITEMS';
export type BlanketAgreementStatus = 'DRAFT' | 'APPROVED' | 'TERMINATED' | 'ON_HOLD';

export interface BlanketAgreementLine {
  itemId?: string;
  description: string;
  plannedQty: number;
  consumedQty: number;
  unitPriceMinor: MinorUnitAmount;
  plannedAmountMinor: MinorUnitAmount;
  consumedAmountMinor: MinorUnitAmount;
}

export interface BlanketAgreementRecord extends VersionedTenantEntity {
  agreementNumber: string;
  sapObjType: 1250000025;
  partnerId: string;
  partnerName: string;
  agreementType: 'SALES' | 'PURCHASE';
  method: BlanketAgreementMethod;
  startDateIso: string;
  endDateIso: string;
  currency: CurrencyCode;
  plannedTotalMinor: MinorUnitAmount;
  consumedTotalMinor: MinorUnitAmount;
  status: BlanketAgreementStatus;
  lines: BlanketAgreementLine[];
}

export interface BpReconciliationLine {
  docType: 'AR_INV' | 'AR_CN' | 'AP_INV' | 'AP_CN' | 'PMT_IN' | 'PMT_OUT' | 'MANUAL';
  docId: string;
  docNumber: string;
  debitAppliedMinor: MinorUnitAmount;
  creditAppliedMinor: MinorUnitAmount;
}

export interface BpReconciliationRecord extends VersionedTenantEntity {
  reconciliationNumber: string;
  reconcileDateIso: string;
  partnerId: string;
  currency: CurrencyCode;
  totalReconciledMinor: MinorUnitAmount;
  lines: BpReconciliationLine[];
  memo: string;
}

export interface DunningNoticeItem {
  docId: string;
  docNumber: string;
  partnerId: string;
  partnerName: string;
  dueDateIso: string;
  daysOverdue: number;
  dunningLevel: 1 | 2 | 3 | 4;
  principalOpenMinor: MinorUnitAmount;
  interestMinor: MinorUnitAmount;
  feeMinor: MinorUnitAmount;
  totalDueMinor: MinorUnitAmount;
}

export interface DunningRunRecord extends VersionedTenantEntity {
  runNumber: string;
  runDateIso: string;
  currency: CurrencyCode;
  annualInterestRatePct: number;
  feePerLevelMinor: MinorUnitAmount;
  totalInterestPostedMinor: MinorUnitAmount;
  notices: DunningNoticeItem[];
  interestJournalEntryId?: string;
}

export interface BpAgingRow {
  partnerId: string;
  partnerName: string;
  currency: CurrencyCode;
  currentMinor: MinorUnitAmount;
  days1To30Minor: MinorUnitAmount;
  days31To60Minor: MinorUnitAmount;
  days61To90Minor: MinorUnitAmount;
  over90Minor: MinorUnitAmount;
  totalOpenMinor: MinorUnitAmount;
}
