// ============================================================================
// SITTO ERP — MÓDULO +SITTO BILLETERA PRESUPUESTARIA INTERNA
// Control de presupuestos por Centro de Costo, reservas, consumos en espacios
// aliados y cálculo de comisiones (5% DEMO | 8%–15% Comercial) para liquidación
// administrativa manual. Cero pasarela de pagos bancaria ni emisión fiscal.
// ============================================================================

import type {
  CostCenterId,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type WalletAllocationStatus = 'ACTIVE' | 'FROZEN' | 'CLOSED';

export interface WalletAllocationRecord extends VersionedTenantEntity {
  code: string; // Ej: WAL-CC-OPS-2026-11
  costCenterId?: CostCenterId;
  teamId?: string;
  assignedMemberUserId?: UserId;
  label?: string;
  periodYearMonth: string; // YYYY-MM
  allocatedLimitPyg: MinorUnitAmount;
  reservedPyg: MinorUnitAmount;
  consumedPyg: MinorUnitAmount;
  /** Invariante ACID: availablePyg === allocatedLimitPyg - reservedPyg - consumedPyg */
  availablePyg: MinorUnitAmount;
  status: WalletAllocationStatus;
}

export type WalletMovementType =
  | 'ALLOCATION_TOPUP'
  | 'RESERVE_HOLD'
  | 'CONSUMPTION_SETTLE'
  | 'RELEASE_HOLD'
  | 'MANUAL_ADJUSTMENT';

export interface WalletMovementRecord extends VersionedTenantEntity {
  documentNumber: string; // BIL-2026-000001
  allocationId: string;
  movementType: WalletMovementType;
  amountPyg: MinorUnitAmount;
  commissionPyg: MinorUnitAmount;
  partnerSpaceId?: string;
  reservationId?: string;
  voucherId?: string;
  memo: string;
  recordedByUserId: UserId;
  reconciliationStatus: 'INTERNAL_PENDING' | 'CONCILIATED_MANUAL';
}

export interface PartnerCommissionSettlementRow {
  spaceId: string;
  spaceName: string;
  planTier: 'DEMO' | 'COMERCIAL';
  commissionRatePct: number;
  redemptionsCount: number;
  totalConsumedPyg: MinorUnitAmount;
  totalCommissionPyg: MinorUnitAmount;
  /** Monto neto pro-forma de referencia para liquidación manual fuera de pasarela. */
  netManualReferencePyg: MinorUnitAmount;
}
