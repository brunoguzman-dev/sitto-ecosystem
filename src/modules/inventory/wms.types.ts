// ============================================================================
// SITTO ERP — MÓDULO 08: WMS AVANZADO, BIN LOCATIONS, LOTES/SERIES, CONTEO
// ============================================================================

import type {
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export interface WmsBinLocationRecord extends VersionedTenantEntity {
  warehouseId: string;
  aisle: string;
  rack: string;
  level: string;
  binCode: string; // Ej: A1-R02-N3
  maxCapacityQty: number;
  allowReceipts: boolean;
  allowIssues: boolean;
  active: boolean;
}

export interface WmsBinBalanceRecord extends VersionedTenantEntity {
  warehouseId: string;
  binId: string;
  binCode: string;
  itemId: string;
  onHandQty: number;
}

export type TrackingType = 'BATCH' | 'SERIAL';
export type BatchSerialStatus = 'RELEASED' | 'NOT_ACCESSIBLE' | 'LOCKED' | 'DEPLETED';

export interface WmsBatchSerialLogEntry {
  dateIso: string;
  action: 'INBOUND' | 'OUTBOUND' | 'RECALLED';
  docRef: string;
  quantity: number;
  partnerId?: string;
}

export interface WmsBatchSerialRecord extends VersionedTenantEntity {
  trackingType: TrackingType;
  code: string; // Número de Lote o Serial
  itemId: string;
  warehouseId: string;
  binId?: string;
  expiryDateIso?: string;
  initialQty: number;
  remainingQty: number;
  status: BatchSerialStatus;
  movementLog: WmsBatchSerialLogEntry[];
}

export interface WmsTransferRequestRecord extends VersionedTenantEntity {
  documentNumber: string;
  sapObjType: 1250000001;
  fromWarehouseId: string;
  toWarehouseId: string;
  itemId: string;
  requestedQty: number;
  transferredQty: number;
  status: 'OPEN' | 'CLOSED';
}

export interface WmsStockCountLine {
  itemId: string;
  warehouseId: string;
  systemQty: number;
  countedQty: number;
  varianceQty: number;
  varianceValueMinor: MinorUnitAmount;
}

export interface WmsStockCountRecord extends VersionedTenantEntity {
  documentNumber: string;
  sapObjType: 1470000065 | 10000071;
  countDateIso: string;
  status: 'COUNTING' | 'POSTED';
  lines: WmsStockCountLine[];
  journalEntryId?: string;
}

export interface WmsPickListRecord extends VersionedTenantEntity {
  pickNumber: string;
  sapObjType: 156;
  salesOrderId: string;
  warehouseId: string;
  status: 'RELEASED' | 'PICKED' | 'PACKED';
  lines: { itemId: string; binCode?: string; qtyToPick: number; qtyPicked: number }[];
}

export interface InventoryRevaluationResult {
  itemId: string;
  warehouseId: string;
  oldAvgUnitCostMinor: MinorUnitAmount;
  newAvgUnitCostMinor: MinorUnitAmount;
  deltaTotalMinor: number;
  currency: CurrencyCode;
  journalEntryId?: string;
}
