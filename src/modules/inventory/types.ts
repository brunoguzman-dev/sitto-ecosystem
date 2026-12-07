// ============================================================================
// SITTO ERP — MÓDULO DE INVENTARIO MULTI-ALMACÉN, KARDEX CPP Y ACTIVOS FIJOS
// Estándar SAP MM/WM: Stock por depósito, reserva ATP, Kardex inmutable con
// Costo Promedio Ponderado (Moving Average Price), transferencias ACID,
// alertas de punto de reorden y custodia de activos fijos.
// ============================================================================

import type {
  BranchId,
  CostCenterId,
  CurrencyCode,
  ItemId,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
  WarehouseId,
} from '@/erp/kernel';

export interface StockBalanceRecord extends VersionedTenantEntity {
  itemId: ItemId;
  warehouseId: WarehouseId;
  currency: CurrencyCode;
  /** Existencia física total en depósito. */
  onHandQty: number;
  /** Unidades comprometidas por pedidos de venta (ATP). */
  reservedQty: number;
  /** Invariante ACID: availableToPromiseQty === onHandQty - reservedQty */
  availableToPromiseQty: number;
  /** Costo Promedio Ponderado unitario (Moving Average Price) en unidad mínima entera. */
  avgUnitCostMinor: MinorUnitAmount;
  /** Valorización total del stock en depósito (onHandQty * avgUnitCostMinor). */
  totalValuationMinor: MinorUnitAmount;
}

export type InventoryMovementType =
  | 'RECEIPT_IN'
  | 'ISSUE_OUT'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'PHYSICAL_ADJUSTMENT_IN'
  | 'PHYSICAL_ADJUSTMENT_OUT';

export interface InventoryMovementRecord extends VersionedTenantEntity {
  movementNumber: string; // KDX-2026-000001
  movementType: InventoryMovementType;
  itemId: ItemId;
  warehouseId: WarehouseId;
  counterpartWarehouseId?: WarehouseId;
  quantity: number;
  unitCostMinor: MinorUnitAmount;
  totalValueMinor: MinorUnitAmount;
  currency: CurrencyCode;
  balanceAfterQty: number;
  avgCostAfterMinor: MinorUnitAmount;
  referenceDocType?: 'PO' | 'GRN' | 'SO' | 'DN' | 'MANUAL';
  referenceDocId?: string;
  memo: string;
  postedByUserId: UserId;
}

export interface ReorderAlertItem {
  itemId: ItemId;
  sku: string;
  itemName: string;
  totalOnHandQty: number;
  totalAvailableQty: number;
  reorderPoint: number;
  deficitQty: number;
}

export type FixedAssetCategory =
  | 'EQUIPO_IT'
  | 'MOBILIARIO'
  | 'VEHICULO'
  | 'MAQUINARIA'
  | 'OTRO';

export type FixedAssetStatus =
  | 'IN_STOCK'
  | 'ASSIGNED'
  | 'IN_MAINTENANCE'
  | 'RETIRED';

export interface FixedAssetRecord extends VersionedTenantEntity {
  assetTag: string; // Ej: ACT-NB-001
  name: string;
  category: FixedAssetCategory;
  serialNumber?: string;
  itemId?: ItemId;
  branchId?: BranchId;
  costCenterId?: CostCenterId;
  custodianEmployeeId?: string;
  custodianName?: string;
  acquisitionDateIso: string;
  acquisitionCostMinor: MinorUnitAmount;
  currency: CurrencyCode;
  usefulLifeMonths: number;
  accumulatedDepreciationMinor: MinorUnitAmount;
  bookValueMinor: MinorUnitAmount;
  status: FixedAssetStatus;
  notes?: string;
}

export interface InventorySummarySnapshot {
  balancesCount: number;
  totalUnitsOnHand: number;
  totalUnitsReserved: number;
  totalValuationPyg: MinorUnitAmount;
  reorderAlertsCount: number;
  movementsCount: number;
  fixedAssetsCount: number;
  fixedAssetsBookValuePyg: MinorUnitAmount;
}
