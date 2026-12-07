// ============================================================================
// SITTO ERP — MÓDULO DE COMPRAS Y ABASTECIMIENTO (PROCURE-TO-PAY / P2P)
// Flujo empresarial SAP MM-PUR: PR -> Aprobación SoD -> PO -> GRN (Kardex CPP)
// -> Conciliación 3-Way Match pro-forma (sin RUC obligatorio ni pasarela bancaria).
// ============================================================================

import type {
  BranchId,
  BusinessPartnerId,
  CostCenterId,
  CurrencyCode,
  ItemId,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
  WarehouseId,
} from '@/erp/kernel';
import type { ItemType } from '@/modules/mdm';

export interface PurchaseLineInput {
  itemId: ItemId;
  warehouseId: WarehouseId;
  quantity: number;
  unitCostMinor: MinorUnitAmount;
}

export interface PurchaseLine {
  lineNo: number;
  itemId: ItemId;
  sku: string;
  itemName: string;
  itemType: ItemType;
  warehouseId: WarehouseId;
  quantity: number;
  receivedQty: number;
  unitCostMinor: MinorUnitAmount;
  lineTotalMinor: MinorUnitAmount;
}

export type PurchaseRequisitionStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CONVERTED_TO_PO';

export interface PurchaseRequisitionRecord extends VersionedTenantEntity {
  documentNumber: string; // SC-2026-000001
  requesterUserId: UserId;
  costCenterId?: CostCenterId;
  branchId?: BranchId;
  currency: CurrencyCode;
  lines: PurchaseLine[];
  totalMinor: MinorUnitAmount;
  justification: string;
  status: PurchaseRequisitionStatus;
  approvalRequestId: string;
  decidedByUserId: UserId | null;
  convertedPoId: string | null;
}

export type PurchaseOrderStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PARTIALLY_RECEIVED'
  | 'FULLY_RECEIVED'
  | 'MATCHED_AP_PROFORMA'
  | 'VOIDED';

export type ThreeWayMatchStatus = 'PENDING' | 'MATCHED' | 'DISCREPANCY';

export interface PurchaseOrderRecord extends VersionedTenantEntity {
  documentNumber: string; // OC-2026-000001
  requisitionId?: string;
  supplierPartnerId: BusinessPartnerId;
  supplierName: string;
  costCenterId?: CostCenterId;
  branchId?: BranchId;
  currency: CurrencyCode;
  lines: PurchaseLine[];
  totalMinor: MinorUnitAmount;
  status: PurchaseOrderStatus;
  approvalRequestId: string | null;
  createdByUserId: UserId;
  approvedByUserId: UserId | null;
  expectedDeliveryDateIso?: string;
  threeWayMatchStatus: ThreeWayMatchStatus;
  proformaReferenceCode?: string;
  proformaAmountMinor?: MinorUnitAmount;
  payableDueDateIso?: string;
  notes?: string;
}

export interface GoodsReceiptLine {
  lineNo: number;
  itemId: ItemId;
  sku: string;
  warehouseId: WarehouseId;
  quantityReceived: number;
  unitCostMinor: MinorUnitAmount;
  lineTotalMinor: MinorUnitAmount;
  kardexMovementId?: string;
}

export interface GoodsReceiptRecord extends VersionedTenantEntity {
  documentNumber: string; // REC-2026-000001
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  supplierPartnerId: BusinessPartnerId;
  warehouseId: WarehouseId;
  receivedByUserId: UserId;
  lines: GoodsReceiptLine[];
  totalReceivedMinor: MinorUnitAmount;
  currency: CurrencyCode;
  notes?: string;
}

export interface ThreeWayMatchResult {
  matched: boolean;
  purchaseOrderId: string;
  poTotalMinor: MinorUnitAmount;
  receivedTotalMinor: MinorUnitAmount;
  proformaAmountMinor: MinorUnitAmount;
  priceVarianceMinor: MinorUnitAmount;
  qtyComplete: boolean;
  issues: string[];
  status: 'MATCHED' | 'DISCREPANCY';
}
