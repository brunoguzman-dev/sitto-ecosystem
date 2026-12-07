// ============================================================================
// SITTO ERP — MÓDULO 05: COMPRAS A/P FINANCIERO Y LANDED COSTS (SAP OBJ 18/19/21/69/204)
// ============================================================================

import type {
  CostCenterId,
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';
import type { ParaguayTaxPreset } from '@/modules/sales';

export type ApDocumentType =
  | 'AP_QUOTATION'
  | 'AP_DOWN_PAYMENT'
  | 'AP_INVOICE'
  | 'AP_CREDIT_MEMO'
  | 'GOODS_RETURN';

export interface ApDocumentLineInput {
  itemId: string;
  warehouseId?: string;
  quantity: number;
  orderedQuantity?: number;
  unitCostMinor: MinorUnitAmount;
  grpoUnitCostMinor?: MinorUnitAmount;
  taxPreset?: ParaguayTaxPreset;
}

export interface ApDocumentLine {
  lineNo: number;
  itemId: string;
  sku: string;
  itemName: string;
  warehouseId?: string;
  quantity: number;
  unitCostMinor: MinorUnitAmount;
  taxPreset: ParaguayTaxPreset;
  netTotalMinor: MinorUnitAmount;
  taxTotalMinor: MinorUnitAmount;
  grossTotalMinor: MinorUnitAmount;
  varianceMinor: MinorUnitAmount;
}

export interface ApDocumentRecord extends VersionedTenantEntity {
  documentNumber: string;
  sapObjType: 18 | 19 | 21 | 204 | 540000006;
  docType: ApDocumentType;
  partnerId: string;
  partnerName: string;
  vendorInvoiceRef?: string;
  postingDateIso: string;
  dueDateIso: string;
  currency: CurrencyCode;
  fromGrpoId?: string;
  leadTimeDays?: number;
  lines: ApDocumentLine[];
  netTotalMinor: MinorUnitAmount;
  taxTotalMinor: MinorUnitAmount;
  grossTotalMinor: MinorUnitAmount;
  downPaymentDrawnMinor: MinorUnitAmount;
  openMinor: MinorUnitAmount;
  journalEntryId?: string;
  status: 'OPEN' | 'CLOSED' | 'VOIDED';
  costCenterId?: CostCenterId;
}

export type LandedCostAllocationBy = 'VALUE' | 'QUANTITY' | 'WEIGHT' | 'EQUAL';

export interface LandedCostItemInput {
  itemId: string;
  warehouseId: string;
  quantity: number;
  baseFobTotalMinor: MinorUnitAmount;
  weightKg?: number;
}

export interface LandedCostAllocationRow {
  itemId: string;
  sku: string;
  warehouseId: string;
  allocatedExtraCostMinor: MinorUnitAmount;
  capitalizedToInventoryMinor: MinorUnitAmount;
  expensedToVarianceMinor: MinorUnitAmount;
  newAvgUnitCostMinor: MinorUnitAmount;
}

export interface LandedCostRecord extends VersionedTenantEntity {
  documentNumber: string;
  sapObjType: 69;
  postingDateIso: string;
  currency: CurrencyCode;
  allocationMethod: LandedCostAllocationBy;
  totalExtraCostMinor: MinorUnitAmount;
  components: { name: string; amountMinor: MinorUnitAmount }[];
  allocations: LandedCostAllocationRow[];
  journalEntryId: string;
}
