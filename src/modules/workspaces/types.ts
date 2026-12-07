// ============================================================================
// SITTO ERP — MÓDULO +SITTO WORKSPACES (ESPACIOS ALIADOS, CHECK-IN/OUT Y QR)
// Cubre las 4 categorías oficiales en Central: Cafeterías WorkFriendly,
// Coworkings, Alquiler de oficinas y Primera oficina; mide Tasa de Redención,
// controla asientos por plantilla y calcula comisiones del 5% al 18%.
// Regla oficial: Cafeterías walk-in operan vía check-in/out SIN Wallet;
// reservas (incl. Cafetería con reserva, Coworking y Oficina) exigen Wallet.
// ============================================================================

import type {
  BusinessPartnerId,
  CostCenterId,
  MinorUnitAmount,
  UserId,
  VersionedTenantEntity,
} from '@/erp/kernel';

export type AlliedSpaceCategory =
  | 'CAFETERIA_WORKFRIENDLY'
  | 'COWORKING'
  | 'ALQUILER_OFICINA'
  | 'PRIMERA_OFICINA'
  | 'OTROS';

export interface PartnerSpaceRecord extends VersionedTenantEntity {
  partnerId?: BusinessPartnerId;
  code: string;
  name: string;
  category: AlliedSpaceCategory;
  zone: string;
  address: string;
  capacitySeats: number;
  hasHighSpeedWifi: boolean;
  hasPowerOutlets: boolean;
  hasMeetingRooms: boolean;
  referenceRatePerPersonPyg: MinorUnitAmount;
  benefitDescription: string;
  /** Comisión comercial en basis points: 500 (5%) a 1800 (18%). */
  commercialCommissionBps: number;
  active: boolean;
}

export interface CafeBenefitVisitRecord extends VersionedTenantEntity {
  spaceId: string;
  userId: UserId;
  checkInCode: string; // CHK-CAFE-2026-000001
  checkInAtUtc: string;
  checkOutAtUtc: string | null;
  status: 'CHECKED_IN' | 'CHECKED_OUT';
  /** Beneficio walk-in en cafeterías se verifica sin Sitto Wallet. */
  walletRequired: false;
  benefitApplied: string;
  consumedReferencePyg: MinorUnitAmount;
  commissionRateBps: number;
  commissionAmountPyg: MinorUnitAmount;
}

export interface TeamWorkspaceSeatPlanRecord extends VersionedTenantEntity {
  teamId: string;
  teamName: string;
  seatLimit: number;
  assignedMemberIds: string[];
  monthlyCreditPerSeatPyg: MinorUnitAmount;
  billingConsolidationMode: 'SINGLE_COMPANY_LINE';
  active: boolean;
}

export type SpaceReservationStatus =
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export interface SpaceReservationRecord extends VersionedTenantEntity {
  reservationNumber: string; // RSV-2026-000001
  spaceId: string;
  sessionId?: string;
  costCenterId?: CostCenterId;
  requestedByUserId: UserId;
  scheduledDateIso: string; // YYYY-MM-DD
  startTimeLabel: string;
  endTimeLabel: string;
  attendeesCount: number;
  estimatedAmountPyg: MinorUnitAmount;
  status: SpaceReservationStatus;
  voucherId: string;
  walletAllocationId?: string;
  walletMovementId?: string;
  notes?: string;
}

export type VoucherStatus = 'ISSUED' | 'REDEEMED' | 'EXPIRED' | 'REVOKED';

export interface RedemptionVoucherRecord extends VersionedTenantEntity {
  reservationId: string;
  spaceId: string;
  voucherCode: string; // Ej: SITTO-RSV-2026-000001
  /** Hash SHA-256 del PIN de redención (el PIN plano solo se entrega al emitir el voucher). */
  pinHashSha256: string;
  maxBenefitPyg: MinorUnitAmount;
  redeemedAmountPyg: MinorUnitAmount;
  commissionRateBps: number; // 500 bps (5% DEMO) o 800..1500 bps (COMERCIAL)
  commissionAmountPyg: MinorUnitAmount;
  status: VoucherStatus;
  expiresAtUtc: string;
  redeemedAtUtc: string | null;
  redeemedByHostUserId: UserId | null;
  hostNote?: string;
}

export interface SpaceQualityPulseRecord extends VersionedTenantEntity {
  spaceId: string;
  reservationId?: string;
  submittedByUserId: UserId;
  wifiScore: number;    // 1..5
  comfortScore: number; // 1..5
  serviceScore: number; // 1..5
  overallScore: number; // Promedio 1 decimal
  comment?: string;
}

export interface WorkspaceAnalyticsSnapshot {
  spacesCount: number;
  spacesByCategory: Record<AlliedSpaceCategory, number>;
  totalReservations: number;
  issuedVouchers: number;
  redeemedVouchers: number;
  /** Métrica clave Lean Canvas: Tasa de Redención (% de vouchers emitidos efectivamente redimidos). */
  redemptionRatePct: number;
  totalRedeemedVolumePyg: MinorUnitAmount;
  totalPartnerCommissionPyg: MinorUnitAmount;
  avgQualityScore: number | null;
  cafeWalkInVisitsCount: number;
  activeCafeCheckInsCount: number;
  totalAssignedSeats: number;
  totalSeatCapacity: number;
}
