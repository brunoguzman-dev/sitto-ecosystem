// ============================================================================
// SITTO ERP — MÓDULO 04: VENTAS FINANCIERAS A/R (O2C COMPLETO)
// Factura de Clientes (13), Anticipo (203), Factura de Reserva, Devolución (16),
// Nota de Crédito (14), Pago Atómico, Ganancia Bruta, Cuotas y Listas de Precios.
// ============================================================================

import type {
  CostCenterId,
  CurrencyCode,
  MinorUnitAmount,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type ArDocumentType =
  | 'AR_INVOICE'
  | 'AR_RESERVE_INVOICE'
  | 'AR_DOWN_PAYMENT'
  | 'AR_CREDIT_MEMO'
  | 'SALES_RETURN';

export type ParaguayTaxPreset = 'IVA10' | 'IVA5' | 'EXO';

export interface ArDocumentLineInput {
  itemId: string;
  warehouseId?: string;
  quantity: number;
  unitPriceMinor?: MinorUnitAmount;
  discountPercent?: number;
  taxPreset?: ParaguayTaxPreset;
  taxMode?: 'NET' | 'GROSS';
}

export interface ArDocumentLine {
  lineNo: number;
  itemId: string;
  sku: string;
  itemName: string;
  warehouseId?: string;
  quantity: number;
  unitPriceMinor: MinorUnitAmount;
  discountPercent: number;
  taxPreset: ParaguayTaxPreset;
  netTotalMinor: MinorUnitAmount;
  taxTotalMinor: MinorUnitAmount;
  grossTotalMinor: MinorUnitAmount;
  unitCostMinor: MinorUnitAmount;
  cogsTotalMinor: MinorUnitAmount;
}

export interface InstallmentPlanItem {
  installmentNo: number;
  dueDateIso: string;
  percent: number;
  amountMinor: MinorUnitAmount;
  paidMinor: MinorUnitAmount;
}

export interface ArDocumentRecord extends VersionedTenantEntity {
  documentNumber: string;
  sapObjType: 13 | 14 | 16 | 203;
  docType: ArDocumentType;
  partnerId: string;
  partnerName: string;
  postingDateIso: string;
  dueDateIso: string;
  currency: CurrencyCode;
  fromDeliveryId?: string;
  fromOrderId?: string;
  opportunityId?: string;
  isReserveInvoice: boolean;
  lines: ArDocumentLine[];
  netTotalMinor: MinorUnitAmount;
  taxTotalMinor: MinorUnitAmount;
  grossTotalMinor: MinorUnitAmount;
  cogsTotalMinor: MinorUnitAmount;
  grossProfitMinor: MinorUnitAmount;
  grossMarginPercent: number;
  downPaymentDrawnMinor: MinorUnitAmount;
  downPaymentIds: string[];
  openMinor: MinorUnitAmount;
  installments: InstallmentPlanItem[];
  journalEntryId?: string;
  paymentId?: string;
  status: 'OPEN' | 'CLOSED' | 'VOIDED';
  costCenterId?: CostCenterId;
}

export interface PriceListCatalogRecord extends VersionedTenantEntity {
  priceListCode: string;
  name: string;
  currency: CurrencyCode;
  factor: number;
  itemOverrides: Record<string, MinorUnitAmount>;
  active: boolean;
}
