// ============================================================================
// SITTO ERP — MÓDULO MDM (MASTER DATA MANAGEMENT & ESTRUCTURA CORPORATIVA)
// Nivel SAP B1 → S/4HANA: Sucursales, Centros de Costo, Almacenes, Socio de
// Negocio Unificado (Business Partner 360°) y Catálogo Maestro de Ítems/SKU.
// Restricción V1: Sin RUC obligatorio, sin emisión fiscal ni pasarelas de pago.
// ============================================================================

import type {
  BranchId,
  CurrencyCode,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
  WarehouseId,
} from '@/erp/kernel';

export interface BranchRecord extends VersionedTenantEntity {
  code: string;
  name: string;
  city: string;
  address?: string;
  isPrimary: boolean;
  active: boolean;
}

export interface CostCenterRecord extends VersionedTenantEntity {
  branchId?: BranchId;
  code: string;
  name: string;
  monthlyBudgetPyg: MinorUnitAmount;
  responsibleUserId?: UserId;
  active: boolean;
}

export interface WarehouseRecord extends VersionedTenantEntity {
  branchId: BranchId;
  code: string;
  name: string;
  address?: string;
  isDefault: boolean;
  active: boolean;
}

/**
 * Modelo Business Partner Unificado (estilo SAP S/4HANA):
 * Una misma organización puede operar simultáneamente como Cliente, Proveedor,
 * Espacio Aliado Sitto o Prospecto (Lead) sin duplicar fichas.
 */
export type BusinessPartnerRole =
  | 'CUSTOMER'
  | 'SUPPLIER'
  | 'WORKSPACE_PARTNER'
  | 'LEAD';

export interface BusinessPartnerRecord extends VersionedTenantEntity {
  code: string;
  name: string;
  legalName?: string;
  /** Identificador fiscal estrictamente opcional en V1 (no se exige RUC). */
  taxIdOpt?: string;
  roles: BusinessPartnerRole[];
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  city?: string;
  creditLimitPyg: MinorUnitAmount;
  paymentTermsDays: number;
  notes?: string;
  frozenFromIso?: string;
  frozenToIso?: string;
  consolidationParentId?: string;
  active: boolean;
}

export type ItemType = 'STOCK_GOOD' | 'SERVICE' | 'FIXED_ASSET';

export type UnitOfMeasure =
  | 'UN'
  | 'HORA'
  | 'DIA'
  | 'MES'
  | 'KG'
  | 'LT'
  | 'M2'
  | 'CAJA'
  | 'PAQUETE';

export interface ItemMasterRecord extends VersionedTenantEntity {
  sku: string;
  name: string;
  description?: string;
  category?: string;
  itemType: ItemType;
  unitOfMeasure: UnitOfMeasure;
  listPriceMinor: MinorUnitAmount;
  standardCostMinor: MinorUnitAmount;
  currency: CurrencyCode;
  reorderPoint: number;
  defaultWarehouseId?: WarehouseId;
  active: boolean;
}

export interface MdmSummarySnapshot {
  branchesCount: number;
  costCentersCount: number;
  totalMonthlyBudgetPyg: MinorUnitAmount;
  warehousesCount: number;
  partnersCount: number;
  partnersByRole: Record<BusinessPartnerRole, number>;
  itemsCount: number;
  itemsByType: Record<ItemType, number>;
}
