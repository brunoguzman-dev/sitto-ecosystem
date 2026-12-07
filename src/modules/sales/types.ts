// ============================================================================
// SITTO ERP — MÓDULO DE VENTAS OPERATIVAS Y CRM (ORDER-TO-CASH / O2C)
// Flujo SAP SD sin emisión fiscal SIFEN ni pasarela bancaria:
// Cotización (COT) -> Pedido de Venta (PV) con Reserva ATP + Límite de Crédito
// -> Orden de Despacho (ENT) descontando Kardex CPP y calculando Margen/COGS
// -> Liquidación Comercial exportable (JSON/CSV) al facturador fiscal externo.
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

export interface SalesLineInput {
  itemId: ItemId;
  warehouseId?: WarehouseId;
  quantity: number;
  unitPriceMinor?: MinorUnitAmount; // Si se omite, toma listPriceMinor del catálogo MDM
}

export interface SalesLine {
  lineNo: number;
  itemId: ItemId;
  sku: string;
  itemName: string;
  itemType: ItemType;
  warehouseId?: WarehouseId;
  quantity: number;
  deliveredQty: number;
  unitPriceMinor: MinorUnitAmount;
  lineTotalMinor: MinorUnitAmount;
}

export type SalesQuoteStatus =
  | 'OPEN'
  | 'ACCEPTED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'CONVERTED_TO_SO';

export interface SalesQuoteRecord extends VersionedTenantEntity {
  documentNumber: string; // COT-2026-000001
  customerPartnerId: BusinessPartnerId;
  customerName: string;
  branchId?: BranchId;
  costCenterId?: CostCenterId;
  currency: CurrencyCode;
  lines: SalesLine[];
  totalMinor: MinorUnitAmount;
  validUntilIso: string;
  status: SalesQuoteStatus;
  salesRepUserId: UserId;
  convertedOrderId: string | null;
  notes?: string;
}

export type SalesOrderStatus =
  | 'CONFIRMED_ATP'
  | 'PARTIALLY_DELIVERED'
  | 'DELIVERED'
  | 'SETTLED_COMMERCIAL'
  | 'VOIDED';

export interface SalesOrderRecord extends VersionedTenantEntity {
  documentNumber: string; // PV-2026-000001
  quoteId?: string;
  customerPartnerId: BusinessPartnerId;
  customerName: string;
  branchId?: BranchId;
  costCenterId?: CostCenterId;
  currency: CurrencyCode;
  lines: SalesLine[];
  totalMinor: MinorUnitAmount;
  status: SalesOrderStatus;
  salesRepUserId: UserId;
  creditLimitChecked: boolean;
  receivableDueDateIso?: string;
  externalInvoicingExportedAtUtc: string | null;
  notes?: string;
}

export interface DeliveryNoteLine {
  lineNo: number;
  itemId: ItemId;
  sku: string;
  warehouseId?: WarehouseId;
  quantityDelivered: number;
  unitPriceMinor: MinorUnitAmount;
  unitCostMinor: MinorUnitAmount;
  lineTotalMinor: MinorUnitAmount;
  cogsTotalMinor: MinorUnitAmount;
  kardexMovementId?: string;
}

export interface DeliveryNoteRecord extends VersionedTenantEntity {
  documentNumber: string; // ENT-2026-000001
  salesOrderId: string;
  salesOrderNumber: string;
  customerPartnerId: BusinessPartnerId;
  customerName: string;
  dispatchedByUserId: UserId;
  lines: DeliveryNoteLine[];
  totalRevenueMinor: MinorUnitAmount;
  totalCogsMinor: MinorUnitAmount;
  currency: CurrencyCode;
  notes?: string;
}

export interface CommercialSettlementExport {
  disclaimer: string;
  exportedAtUtc: string;
  salesOrderNumber: string;
  customerCode: string;
  customerName: string;
  customerTaxIdOpt?: string;
  currency: CurrencyCode;
  totalMinor: MinorUnitAmount;
  receivableDueDateIso?: string;
  lines: {
    lineNo: number;
    sku: string;
    description: string;
    quantity: number;
    unitPriceMinor: MinorUnitAmount;
    lineTotalMinor: MinorUnitAmount;
  }[];
  csv: string;
}
