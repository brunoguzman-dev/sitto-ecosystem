// ============================================================================
// SITTO ERP — MÓDULO 03: OPORTUNIDADES DE VENTA Y CRM (SAP OBJTYPE 97, 33, 391)
// Pipeline ponderado con ErpDecimal, conversión automática Lead->Cliente y ROI.
// ============================================================================

import type {
  CurrencyCode,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type OpportunityStageCode =
  | 'LEAD'
  | 'PROPOSAL'
  | 'NEGOTIATION'
  | 'WON'
  | 'LOST';

export interface OpportunityRecord extends VersionedTenantEntity {
  opportunityNumber: string;
  sapObjType: 97;
  name: string;
  partnerId: string;
  partnerName: string;
  ownerUserId: UserId;
  stage: OpportunityStageCode;
  closingPercent: number;
  currency: CurrencyCode;
  potentialAmountMinor: MinorUnitAmount;
  weightedAmountMinor: MinorUnitAmount;
  expectedCloseDateIso: string;
  status: 'OPEN' | 'WON' | 'LOST';
  lostReason?: string;
  campaignId?: string;
  linkedDocIds: string[];
}

export type CrmActivityType = 'CALL' | 'MEETING' | 'TASK' | 'NOTE' | 'FOLLOW_UP';
export type CrmRecurrence = 'NONE' | 'WEEKLY' | 'MONTHLY';

export interface CrmActivityRecord extends VersionedTenantEntity {
  partnerId: string;
  opportunityId?: string;
  assignedUserId: UserId;
  activityType: CrmActivityType;
  subject: string;
  scheduledDateIso: string;
  recurrence: CrmRecurrence;
  completed: boolean;
  notes?: string;
}

export interface CrmCampaignRecord extends VersionedTenantEntity {
  campaignNumber: string;
  name: string;
  channel: 'EMAIL' | 'EVENTO' | 'OUTBOUND' | 'PARTNER_WORKSPACE' | 'DIGITAL';
  startDateIso: string;
  endDateIso: string;
  currency: CurrencyCode;
  budgetCostMinor: MinorUnitAmount;
  attributedRevenueMinor: MinorUnitAmount;
  roiPercent: number;
  targetPartnerIds: string[];
  status: 'PLANNED' | 'ACTIVE' | 'FINISHED';
}
