// ============================================================================
// SITTO ERP — MÓDULO 12: SERVICIO POSTVENTA, GARANTÍAS Y RELOJ SLA (176/190/191)
// ============================================================================

import type { CurrencyCode, MinorUnitAmount, VersionedTenantEntity } from '@/erp/kernel';

export interface ServiceEquipmentCardRecord extends VersionedTenantEntity {
  equipmentCode: string;
  sapObjType: 176;
  serialNumber: string;
  itemId: string;
  itemGroup?: string;
  partnerId: string;
  partnerName: string;
  warrantyStartDateIso: string;
  warrantyEndDateIso: string;
  status: 'ACTIVE' | 'RETURNED' | 'TERMINATED';
}

export type ServiceContractCoverage = 'SERIAL_NUMBER' | 'ITEM_GROUP' | 'CUSTOMER';

export interface ServiceContractRecord extends VersionedTenantEntity {
  contractNumber: string;
  sapObjType: 190;
  coverageScope: ServiceContractCoverage;
  partnerId: string;
  serialNumber?: string;
  itemGroup?: string;
  startDateIso: string;
  endDateIso: string;
  responseSlaBusinessHours: number;
  resolutionSlaBusinessHours: number;
  partsCovered: boolean;
  laborCovered: boolean;
  status: 'APPROVED' | 'ON_HOLD' | 'TERMINATED';
}

export type ServiceCallStatus = 'OPEN' | 'IN_PROGRESS' | 'ON_HOLD' | 'CLOSED';

export interface ServiceCallRecord extends VersionedTenantEntity {
  callNumber: string;
  sapObjType: 191;
  partnerId: string;
  partnerName: string;
  equipmentCardId?: string;
  serialNumber?: string;
  resolvedContractId?: string;
  queueCode: string;
  subject: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: ServiceCallStatus;
  openedAtIso: string;
  lastActiveTimestampMs: number;
  elapsedActiveMinutes: number;
  slaResolutionTargetHours: number;
  slaBreached: boolean;
  resolutionSummary?: string;
  totalExpenseMinor: MinorUnitAmount;
}

export interface ServiceExpenseInput {
  callId: string;
  postingDateIso: string;
  amountMinor: MinorUnitAmount;
  currency?: CurrencyCode;
  memo: string;
}
