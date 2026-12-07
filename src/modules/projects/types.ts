// ============================================================================
// SITTO ERP — MÓDULO 14: GESTIÓN DE PROYECTOS WBS, EVM Y NIIF 15 (OBJ 234000021)
// ============================================================================

import type {
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export interface WbsStage {
  stageId: string;
  name: string;
  dependsOnStageIds: string[];
  plannedCostMinor: MinorUnitAmount;
  actualCostMinor: MinorUnitAmount;
  percentComplete: number;
  status: 'OPEN' | 'COMPLETED';
}

export interface ProjectBillableItem {
  itemId: string;
  description: string;
  amountMinor: MinorUnitAmount;
  billed: boolean;
  billedInvoiceId?: string;
}

export interface WbsProjectRecord extends VersionedTenantEntity {
  projectCode: string;
  sapObjType: 234000021;
  name: string;
  parentProjectId?: string;
  depthLevel: number;
  partnerId?: string;
  currency: CurrencyCode;
  contractValueMinor: MinorUnitAmount;
  budgetedTotalCostMinor: MinorUnitAmount;
  actualCostMinor: MinorUnitAmount;
  recognizedRevenueMinor: MinorUnitAmount;
  percentComplete: number;
  stages: WbsStage[];
  billableItems: ProjectBillableItem[];
  status: 'ACTIVE' | 'CLOSED';
}

export interface ProjectEvmReport {
  projectId: string;
  projectCode: string;
  plannedValueMinor: MinorUnitAmount;
  earnedValueMinor: MinorUnitAmount;
  actualCostMinor: MinorUnitAmount;
  cpi: number;
  spi: number;
  estimateAtCompletionMinor: MinorUnitAmount;
  projectedMarginMinor: MinorUnitAmount;
}
