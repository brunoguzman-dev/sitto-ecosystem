// ============================================================================
// SITTO ERP — MÓDULOS 09, 10, 11: RECURSOS (290), PRODUCCIÓN (66/202) Y MRP
// ============================================================================

import type {
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type ResourceType = 'MACHINE' | 'LABOR' | 'OTHER';

export interface ProductionResourceRecord extends VersionedTenantEntity {
  resourceCode: string;
  sapObjType: 290;
  name: string;
  resourceType: ResourceType;
  linkedEmployeeId?: string;
  linkedFixedAssetId?: string;
  unitOfMeasure: string;
  standardCostPerUnitMinor: MinorUnitAmount;
  costComponents: { name: string; amountMinor: MinorUnitAmount }[];
  currency: CurrencyCode;
  active: boolean;
}

export interface ResourceDailyCapacityRecord extends VersionedTenantEntity {
  resourceId: string;
  dateIso: string;
  capacityUnits: number;
  committedUnits: number;
  consumedUnits: number;
}

export interface BomComponentLine {
  lineNo: number;
  lineType: 'ITEM' | 'RESOURCE';
  refId: string; // itemId o resourceId
  code: string;
  name: string;
  warehouseId?: string;
  quantityPerParent: number;
  issueMethod: 'BACKFLUSH' | 'MANUAL';
  standardUnitCostMinor: MinorUnitAmount;
}

export interface ProductionBomRecord extends VersionedTenantEntity {
  bomCode: string;
  sapObjType: 66;
  parentItemId: string;
  parentSku: string;
  bomType: 'PRODUCTION' | 'SALES' | 'ASSEMBLY' | 'TEMPLATE';
  warehouseId: string;
  currency: CurrencyCode;
  rolledUpUnitCostMinor: MinorUnitAmount;
  lines: BomComponentLine[];
  active: boolean;
}

export type ProductionOrderStatus = 'PLANNED' | 'RELEASED' | 'CLOSED' | 'CANCELED';

export interface ProductionOrderRecord extends VersionedTenantEntity {
  orderNumber: string;
  sapObjType: 202;
  bomId: string;
  parentItemId: string;
  parentSku: string;
  warehouseId: string;
  currency: CurrencyCode;
  plannedQty: number;
  completedQty: number;
  startDateIso: string;
  dueDateIso: string;
  totalIssuedMinor: MinorUnitAmount;
  totalReceivedMinor: MinorUnitAmount;
  wipVarianceMinor: MinorUnitAmount;
  status: ProductionOrderStatus;
  journalEntryIds: string[];
}

export interface MrpItemParamInput {
  itemId: string;
  sku: string;
  warehouseId: string;
  defaultSupplierPartnerId?: string;
  grossDemandQty: number;
  forecastQty?: number;
  consumedForecastQty?: number;
  safetyStockQty: number;
  minOrderQty: number;
  orderMultipleQty: number;
  leadTimeDays: number;
  dueDateIso: string;
}

export interface MrpRecommendationRecord extends VersionedTenantEntity {
  scenarioId: string;
  itemId: string;
  sku: string;
  lowLevelCode: number;
  recommendationType: 'PURCHASE_ORDER' | 'PRODUCTION_ORDER';
  recommendedQty: number;
  orderReleaseDateIso: string;
  dueDateIso: string;
  peggingSource: string;
  converted: boolean;
  convertedDocId?: string;
}

export interface MrpScenarioRecord extends VersionedTenantEntity {
  scenarioName: string;
  runDateIso: string;
  horizonEndDateIso: string;
  recommendationsCount: number;
}
