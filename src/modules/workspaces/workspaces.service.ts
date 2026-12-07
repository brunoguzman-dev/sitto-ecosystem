// ============================================================================
// SITTO ERP — SERVICIO DE ESPACIOS ALIADOS, RESERVAS Y REDENCIÓN QR/PIN
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  generateSecureRandomHex,
  resolveCorrelativeCode,
  sha256Hex,
  timingSafeEqualHex,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
  type TenantRecord,
} from '@/erp/kernel';
import type { BusinessPartnerRecord } from '@/modules/mdm';
import type {
  WalletAllocationRecord,
  WalletMovementRecord,
} from '@/modules/wallet/types';
import type {
  AlliedSpaceCategory,
  CafeBenefitVisitRecord,
  PartnerSpaceRecord,
  RedemptionVoucherRecord,
  SpaceQualityPulseRecord,
  SpaceReservationRecord,
  TeamWorkspaceSeatPlanRecord,
  WorkspaceAnalyticsSnapshot,
} from './types';

export const DEMO_COMMISSION_BPS = 500;       // 5.00%
export const MIN_COMMERCIAL_COMMISSION_BPS = 500;  // 5.00%
export const MAX_COMMERCIAL_COMMISSION_BPS = 1800; // 18.00%

function assertScore1to5(val: number, label: string): number {
  if (!Number.isInteger(val) || val < 1 || val > 5) {
    throw new Error(`${label} debe ser un entero entre 1 y 5.`);
  }
  return val;
}

export function computePartnerCommissionPyg(
  consumedAmountPyg: MinorUnitAmount,
  commissionRateBps: number
): MinorUnitAmount {
  assertSafeMinorAmount(consumedAmountPyg, 'Consumo en espacio aliado');
  if (consumedAmountPyg < 0) {
    throw new Error('El monto consumido no puede ser negativo.');
  }
  return Math.round((consumedAmountPyg * commissionRateBps) / 10_000);
}

export class WorkspacesService {
  private readonly audit: AuditLedgerService;
  private readonly sequences: DocumentSequenceService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
  }

  private async resolveCommissionBps(
    tenantId: TenantId,
    space: PartnerSpaceRecord
  ): Promise<number> {
    const tenant = await this.driver
      .collection<TenantRecord>('tenants')
      .findById(tenantId, tenantId);
    if (!tenant || tenant.planTier === 'DEMO') {
      return DEMO_COMMISSION_BPS;
    }
    return space.commercialCommissionBps;
  }

  // --------------------------------------------------------------------------
  // 1. CATÁLOGO DE ESPACIOS ADMINISTRADOS POR SITTO
  // --------------------------------------------------------------------------

  async ensureManagedSpaceSynced(params: {
    tenantId: TenantId;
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
    commercialCommissionBps: number;
  }): Promise<PartnerSpaceRecord> {
    await this.modules.assertModuleEnabled(params.tenantId, 'SITTO_WORKSPACES');
    const col = this.driver.collection<PartnerSpaceRecord>('partner_spaces');
    const existing = await col.listByTenant(params.tenantId);
    const codeNorm = params.code.trim().toUpperCase();
    const match = existing.find((s) => s.code.toUpperCase() === codeNorm);
    if (match) return match;

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('spc'),
      tenantId: params.tenantId,
      code: codeNorm,
      name: params.name.trim(),
      category: params.category,
      zone: params.zone.trim(),
      address: params.address.trim(),
      capacitySeats: Math.max(1, params.capacitySeats),
      hasHighSpeedWifi: params.hasHighSpeedWifi,
      hasPowerOutlets: params.hasPowerOutlets,
      hasMeetingRooms: params.hasMeetingRooms,
      referenceRatePerPersonPyg: params.referenceRatePerPersonPyg,
      benefitDescription: params.benefitDescription.trim(),
      commercialCommissionBps: params.commercialCommissionBps,
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async registerPartnerSpace(params: {
    actor: ErpActorContext;
    partnerId?: string;
    code?: string;
    name: string;
    category: AlliedSpaceCategory;
    zone: string;
    address: string;
    capacitySeats: number;
    hasHighSpeedWifi?: boolean;
    hasPowerOutlets?: boolean;
    hasMeetingRooms?: boolean;
    referenceRatePerPersonPyg: MinorUnitAmount;
    benefitDescription: string;
    commercialCommissionBps?: number;
  }): Promise<PartnerSpaceRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'partner_space',
      action: 'create',
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para registrar espacios aliados.');
    }

    const name = params.name.trim();
    if (name.length < 2) {
      throw new Error('El nombre del espacio aliado es obligatorio.');
    }
    if (!Number.isInteger(params.capacitySeats) || params.capacitySeats <= 0) {
      throw new Error('La capacidad de puestos debe ser un entero mayor a 0.');
    }
    assertSafeMinorAmount(
      params.referenceRatePerPersonPyg,
      'Tarifa de referencia por persona (PYG)'
    );
    if (params.referenceRatePerPersonPyg < 0) {
      throw new Error('La tarifa de referencia no puede ser negativa.');
    }

    const commBps = params.commercialCommissionBps ?? 1000;
    if (
      !Number.isInteger(commBps) ||
      commBps < MIN_COMMERCIAL_COMMISSION_BPS ||
      commBps > MAX_COMMERCIAL_COMMISSION_BPS
    ) {
      throw new Error(
        'La comisión comercial por aliado debe ubicarse entre 5% (500 bps) y 18% (1800 bps).'
      );
    }

    if (params.partnerId) {
      const bp = await this.driver
        .collection<BusinessPartnerRecord>('business_partners')
        .findById(params.actor.tenantId, params.partnerId);
      if (!bp) {
        throw new Error('El Socio de Negocio aliado referenciado no existe en MDM.');
      }
    }

    const col = this.driver.collection<PartnerSpaceRecord>('partner_spaces');
    const existing = await col.listByTenant(params.actor.tenantId);
    const code = resolveCorrelativeCode(
      existing.map((s) => s.code),
      params.code,
      'ESP',
      2,
      'El código del espacio aliado'
    );
    if (existing.some((s) => s.code === code)) {
      throw new Error(`Ya existe un espacio aliado con código ${code}.`);
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const space = await col.insert({
        id: generateSecureId('spc'),
        tenantId: params.actor.tenantId,
        partnerId: params.partnerId,
        code,
        name,
        category: params.category,
        zone: params.zone.trim() || 'Asunción',
        address: params.address.trim() || 'Asunción, Paraguay',
        capacitySeats: params.capacitySeats,
        hasHighSpeedWifi: params.hasHighSpeedWifi ?? true,
        hasPowerOutlets: params.hasPowerOutlets ?? true,
        hasMeetingRooms: params.hasMeetingRooms ?? false,
        referenceRatePerPersonPyg: params.referenceRatePerPersonPyg,
        benefitDescription:
          params.benefitDescription.trim() || 'Acceso preferencial Sitto para equipos',
        commercialCommissionBps: commBps,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'PARTNER_SPACE',
        entityId: space.id,
        action: 'REGISTER_PARTNER_SPACE',
        after: space,
      });

      return space;
    });
  }

  async listPartnerSpaces(
    tenantId: TenantId,
    filter?: { category?: AlliedSpaceCategory; zone?: string; onlyActive?: boolean }
  ): Promise<PartnerSpaceRecord[]> {
    const all = await this.driver
      .collection<PartnerSpaceRecord>('partner_spaces')
      .listByTenant(tenantId);
    const z = filter?.zone?.trim().toLowerCase();
    return all
      .filter((s) => {
        if (filter?.onlyActive && !s.active) return false;
        if (filter?.category && s.category !== filter.category) return false;
        if (z && !s.zone.toLowerCase().includes(z)) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // --------------------------------------------------------------------------
  // 2. RESERVAS + EMISIÓN DE VOUCHER CRIPTOGRÁFICO (QR / PIN DE REDENCIÓN)
  // --------------------------------------------------------------------------

  async createReservationWithVoucher(params: {
    actor: ErpActorContext;
    spaceId: string;
    sessionId?: string;
    costCenterId?: string;
    scheduledDateIso: string;
    startTimeLabel?: string;
    endTimeLabel?: string;
    attendeesCount: number;
    notes?: string;
    voucherTtlHours?: number;
  }): Promise<{
    reservation: SpaceReservationRecord;
    voucher: RedemptionVoucherRecord;
    /** PIN plano de 6 caracteres entregado una sola vez al emitir el voucher QR. */
    plainRedemptionPin: string;
  }> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'reservation',
      action: 'create',
      targetOwnerUserId: params.actor.userId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para reservar espacios aliados.');
    }

    const space = await this.driver
      .collection<PartnerSpaceRecord>('partner_spaces')
      .findById(params.actor.tenantId, params.spaceId);
    if (!space || !space.active) {
      throw new Error('El espacio aliado seleccionado no existe o está inactivo.');
    }
    if (!Number.isInteger(params.attendeesCount) || params.attendeesCount <= 0) {
      throw new Error('La cantidad de asistentes debe ser mayor a 0.');
    }
    if (params.attendeesCount > space.capacitySeats) {
      throw new Error(
        `Aforo excedido: ${space.name} admite hasta ${space.capacitySeats} puestos (solicitados: ${params.attendeesCount}).`
      );
    }

    const estimatedAmountPyg = space.referenceRatePerPersonPyg * params.attendeesCount;
    const commissionRateBps = await this.resolveCommissionBps(params.actor.tenantId, space);

    // PIN criptográfico de 6 caracteres hexadecimales en mayúsculas; solo su SHA-256 se guarda en DB
    const plainRedemptionPin = generateSecureRandomHex(3).toUpperCase();
    const pinHashSha256 = await sha256Hex(plainRedemptionPin);
    const nowMs = Date.now();
    const nowUtc = new Date(nowMs).toISOString();
    const expiresAtUtc = new Date(
      nowMs + (params.voucherTtlHours ?? 72) * 60 * 60 * 1000
    ).toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'RSV'
      );
      const reservationId = generateSecureId('rsv');
      const voucherId = generateSecureId('vch');
      const voucherCode = `SITTO-${documentNumber}`;

      const rsvCol = this.driver.collection<SpaceReservationRecord>('space_reservations');
      const vchCol = this.driver.collection<RedemptionVoucherRecord>('redemption_vouchers');

      const reservation = await rsvCol.insert({
        id: reservationId,
        tenantId: params.actor.tenantId,
        reservationNumber: documentNumber,
        spaceId: space.id,
        sessionId: params.sessionId,
        costCenterId: params.costCenterId,
        requestedByUserId: params.actor.userId,
        scheduledDateIso: params.scheduledDateIso,
        startTimeLabel: params.startTimeLabel ?? '09:00',
        endTimeLabel: params.endTimeLabel ?? '17:00',
        attendeesCount: params.attendeesCount,
        estimatedAmountPyg,
        status: 'CONFIRMED',
        voucherId,
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      const voucher = await vchCol.insert({
        id: voucherId,
        tenantId: params.actor.tenantId,
        reservationId,
        spaceId: space.id,
        voucherCode,
        pinHashSha256,
        maxBenefitPyg: estimatedAmountPyg,
        redeemedAmountPyg: 0,
        commissionRateBps,
        commissionAmountPyg: 0,
        status: 'ISSUED',
        expiresAtUtc,
        redeemedAtUtc: null,
        redeemedByHostUserId: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'SPACE_RESERVATION',
        entityId: reservation.id,
        action: 'CREATE_RESERVATION_VOUCHER',
        after: {
          reservationNumber: reservation.reservationNumber,
          voucherCode: voucher.voucherCode,
          spaceId: space.id,
          attendeesCount: reservation.attendeesCount,
          commissionRateBps,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'SPACE_RESERVATION',
        aggregateId: reservation.id,
        eventType: 'erp.workspaces.reservation_created',
        payload: {
          reservationId: reservation.id,
          voucherCode: voucher.voucherCode,
          spaceName: space.name,
        },
      });

      return { reservation, voucher, plainRedemptionPin };
    });
  }

  /**
   * Valida y redime un Voucher QR/PIN en el espacio aliado, actualizando la
   * métrica North Star "Tasa de Redención" y devengando la comisión de conciliación.
   */
  async redeemVoucher(params: {
    actor: ErpActorContext;
    voucherCode: string;
    redemptionPin: string;
    consumedAmountPyg: MinorUnitAmount;
    hostNote?: string;
    nowMs?: number;
  }): Promise<{ voucher: RedemptionVoucherRecord; reservation: SpaceReservationRecord }> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'redemption_voucher',
      action: 'update',
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos de anfitrión para redimir vouchers.');
    }

    assertSafeMinorAmount(params.consumedAmountPyg, 'Monto consumido (PYG)');
    if (params.consumedAmountPyg < 0) {
      throw new Error('El monto consumido no puede ser negativo.');
    }

    const vchCol = this.driver.collection<RedemptionVoucherRecord>('redemption_vouchers');
    const normCode = params.voucherCode.trim().toUpperCase();
    const voucher = (await vchCol.listByTenant(params.actor.tenantId)).find(
      (v) => v.voucherCode === normCode
    );
    if (!voucher) {
      throw new Error(`Voucher ${normCode} no encontrado en esta empresa.`);
    }
    if (voucher.status !== 'ISSUED') {
      throw new Error(
        `El voucher ${voucher.voucherCode} no puede redimirse porque está en estado ${voucher.status}.`
      );
    }

    const nowMs = params.nowMs ?? Date.now();
    if (Date.parse(voucher.expiresAtUtc) < nowMs) {
      throw new Error(`El voucher ${voucher.voucherCode} ha expirado.`);
    }

    const providedHash = await sha256Hex(params.redemptionPin.trim().toUpperCase());
    if (!timingSafeEqualHex(providedHash, voucher.pinHashSha256)) {
      throw new Error('PIN de redención inválido. Verificá el código del equipo.');
    }

    const commissionAmountPyg = computePartnerCommissionPyg(
      params.consumedAmountPyg,
      voucher.commissionRateBps
    );
    const nowUtc = new Date(nowMs).toISOString();

    return this.driver.runInTransaction(async () => {
      const updatedVoucher = await vchCol.updateWithVersion(
        {
          ...voucher,
          status: 'REDEEMED',
          redeemedAmountPyg: params.consumedAmountPyg,
          commissionAmountPyg,
          redeemedAtUtc: nowUtc,
          redeemedByHostUserId: params.actor.userId,
          hostNote: params.hostNote?.trim() || undefined,
          updatedAtUtc: nowUtc,
        },
        voucher.version
      );

      const rsvCol = this.driver.collection<SpaceReservationRecord>('space_reservations');
      const rsv = await rsvCol.findById(params.actor.tenantId, voucher.reservationId);
      if (!rsv) {
        throw new Error('Reserva vinculada al voucher no encontrada.');
      }

      const updatedRsv = await rsvCol.updateWithVersion(
        {
          ...rsv,
          status: 'CHECKED_IN',
          updatedAtUtc: nowUtc,
        },
        rsv.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'REDEMPTION_VOUCHER',
        entityId: updatedVoucher.id,
        action: 'REDEEM_VOUCHER',
        before: { status: 'ISSUED' },
        after: {
          voucherCode: updatedVoucher.voucherCode,
          redeemedAmountPyg: updatedVoucher.redeemedAmountPyg,
          commissionRateBps: updatedVoucher.commissionRateBps,
          commissionAmountPyg: updatedVoucher.commissionAmountPyg,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'REDEMPTION_VOUCHER',
        aggregateId: updatedVoucher.id,
        eventType: 'erp.workspaces.voucher_redeemed',
        payload: {
          voucherCode: updatedVoucher.voucherCode,
          spaceId: updatedVoucher.spaceId,
          redeemedAmountPyg: updatedVoucher.redeemedAmountPyg,
          commissionAmountPyg: updatedVoucher.commissionAmountPyg,
        },
      });

      return { voucher: updatedVoucher, reservation: updatedRsv };
    });
  }

  // --------------------------------------------------------------------------
  // 2B. CHECK-IN / CHECK-OUT EN CAFETERÍAS ALIADAS (SIN SITTO WALLET)
  // --------------------------------------------------------------------------

  async checkInCafeBenefit(params: {
    actor: ErpActorContext;
    spaceId: string;
    benefitApplied?: string;
  }): Promise<CafeBenefitVisitRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'cafe_visit',
      action: 'create',
      targetOwnerUserId: params.actor.userId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para registrar check-in en cafetería.');
    }

    const space = await this.driver
      .collection<PartnerSpaceRecord>('partner_spaces')
      .findById(params.actor.tenantId, params.spaceId);
    if (!space || !space.active) {
      throw new Error('La cafetería aliada seleccionada no existe o está inactiva.');
    }
    if (space.category !== 'CAFETERIA_WORKFRIENDLY') {
      throw new Error(
        'El check-in sin Sitto Wallet solo aplica a Cafeterías Aliadas; los Coworkings y Oficinas requieren reserva con Sitto Wallet.'
      );
    }

    const col = this.driver.collection<CafeBenefitVisitRecord>('cafe_benefit_visits');
    const existing = await col.listByTenant(params.actor.tenantId);
    const activeVisit = existing.find(
      (v) =>
        v.userId === params.actor.userId &&
        v.spaceId === space.id &&
        v.status === 'CHECKED_IN'
    );
    if (activeVisit) {
      throw new Error(
        `Ya tenés un check-in abierto en ${space.name} (${activeVisit.checkInCode}). Registrá check-out antes de abrir otro.`
      );
    }

    const commissionRateBps = await this.resolveCommissionBps(params.actor.tenantId, space);
    const nowUtc = new Date().toISOString();
    const checkInCode = `CHK-CAFE-${String(existing.length + 1).padStart(5, '0')}`;

    return this.driver.runInTransaction(async () => {
      const visit = await col.insert({
        id: generateSecureId('cfv'),
        tenantId: params.actor.tenantId,
        spaceId: space.id,
        userId: params.actor.userId,
        checkInCode,
        checkInAtUtc: nowUtc,
        checkOutAtUtc: null,
        status: 'CHECKED_IN',
        walletRequired: false,
        benefitApplied: params.benefitApplied?.trim() || space.benefitDescription,
        consumedReferencePyg: 0,
        commissionRateBps,
        commissionAmountPyg: 0,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'CAFE_BENEFIT_VISIT',
        entityId: visit.id,
        action: 'CAFE_CHECK_IN',
        after: {
          checkInCode: visit.checkInCode,
          spaceId: space.id,
          walletRequired: false,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'CAFE_BENEFIT_VISIT',
        aggregateId: visit.id,
        eventType: 'erp.workspaces.cafe_checked_in',
        payload: {
          visitId: visit.id,
          checkInCode: visit.checkInCode,
          spaceName: space.name,
        },
      });

      return visit;
    });
  }

  async checkOutCafeBenefit(params: {
    actor: ErpActorContext;
    visitId: string;
    consumedReferencePyg?: MinorUnitAmount;
  }): Promise<CafeBenefitVisitRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const col = this.driver.collection<CafeBenefitVisitRecord>('cafe_benefit_visits');
    const visit = await col.findById(params.actor.tenantId, params.visitId);
    if (!visit) {
      throw new Error('Visita de cafetería no encontrada.');
    }

    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'cafe_visit',
      action: 'update',
      targetOwnerUserId: visit.userId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para cerrar check-out de cafetería.');
    }
    if (visit.status !== 'CHECKED_IN') {
      throw new Error(`La visita ${visit.checkInCode} ya fue cerrada.`);
    }

    const consumed = params.consumedReferencePyg ?? 0;
    assertSafeMinorAmount(consumed, 'Consumo de referencia en cafetería (PYG)');
    if (consumed < 0) {
      throw new Error('El consumo de referencia no puede ser negativo.');
    }
    const commissionAmountPyg = computePartnerCommissionPyg(
      consumed,
      visit.commissionRateBps
    );
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...visit,
          status: 'CHECKED_OUT',
          checkOutAtUtc: nowUtc,
          consumedReferencePyg: consumed,
          commissionAmountPyg,
          updatedAtUtc: nowUtc,
        },
        visit.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'CAFE_BENEFIT_VISIT',
        entityId: updated.id,
        action: 'CAFE_CHECK_OUT',
        before: { status: 'CHECKED_IN' },
        after: {
          checkInCode: updated.checkInCode,
          consumedReferencePyg: updated.consumedReferencePyg,
          commissionAmountPyg: updated.commissionAmountPyg,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'CAFE_BENEFIT_VISIT',
        aggregateId: updated.id,
        eventType: 'erp.workspaces.cafe_checked_out',
        payload: {
          visitId: updated.id,
          checkInCode: updated.checkInCode,
          commissionAmountPyg: updated.commissionAmountPyg,
        },
      });

      return updated;
    });
  }

  // --------------------------------------------------------------------------
  // 2C. RESERVA OBLIGATORIAMENTE ENLAZADA A SITTO WALLET (TODAS LAS CATEGORÍAS)
  // --------------------------------------------------------------------------

  async reserveSpaceWithWalletPolicy(params: {
    actor: ErpActorContext;
    spaceId: string;
    walletAllocationId: string;
    sessionId?: string;
    costCenterId?: string;
    scheduledDateIso: string;
    startTimeLabel?: string;
    endTimeLabel?: string;
    attendeesCount: number;
    notes?: string;
    voucherTtlHours?: number;
  }): Promise<{
    reservation: SpaceReservationRecord;
    voucher: RedemptionVoucherRecord;
    plainRedemptionPin: string;
    walletAllocation: WalletAllocationRecord;
    walletMovement?: WalletMovementRecord;
  }> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const walletEnabled = await this.modules.isModuleEnabled(
      params.actor.tenantId,
      'SITTO_WALLET_INTERNAL'
    );
    if (!walletEnabled) {
      throw new Error(
        'Reservar un espacio requiere tener Sitto Wallet activa. Para beneficios walk-in en Cafeterías usá Check-in sin Wallet.'
      );
    }

    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'reservation',
      action: 'create',
      targetOwnerUserId: params.actor.userId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para reservar espacios aliados.');
    }

    if (!params.walletAllocationId?.trim()) {
      throw new Error(
        'Toda reserva (Cafetería, Coworking u Oficina) requiere obligatoriamente seleccionar una Sitto Wallet activa.'
      );
    }

    const space = await this.driver
      .collection<PartnerSpaceRecord>('partner_spaces')
      .findById(params.actor.tenantId, params.spaceId);
    if (!space || !space.active) {
      throw new Error('El espacio aliado seleccionado no existe o está inactivo.');
    }
    if (!Number.isInteger(params.attendeesCount) || params.attendeesCount <= 0) {
      throw new Error('La cantidad de asistentes debe ser mayor a 0.');
    }
    if (params.attendeesCount > space.capacitySeats) {
      throw new Error(
        `Aforo excedido: ${space.name} admite hasta ${space.capacitySeats} puestos (solicitados: ${params.attendeesCount}).`
      );
    }

    const allocCol = this.driver.collection<WalletAllocationRecord>('wallet_allocations');
    const alloc = await allocCol.findById(params.actor.tenantId, params.walletAllocationId);
    if (!alloc || alloc.status !== 'ACTIVE') {
      throw new Error(
        'La Sitto Wallet vinculada no existe o no está activa. Vinculá una billetera con créditos disponibles para reservar.'
      );
    }

    const estimatedAmountPyg = space.referenceRatePerPersonPyg * params.attendeesCount;
    if (estimatedAmountPyg > alloc.availablePyg) {
      throw new Error(
        `Saldo insuficiente en Sitto Wallet ${alloc.code}: disponible Gs. ${alloc.availablePyg}, reserva estimada Gs. ${estimatedAmountPyg}.`
      );
    }

    const commissionRateBps = await this.resolveCommissionBps(params.actor.tenantId, space);
    const plainRedemptionPin = generateSecureRandomHex(3).toUpperCase();
    const pinHashSha256 = await sha256Hex(plainRedemptionPin);
    const nowMs = Date.now();
    const nowUtc = new Date(nowMs).toISOString();
    const expiresAtUtc = new Date(
      nowMs + (params.voucherTtlHours ?? 72) * 60 * 60 * 1000
    ).toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'RSV'
      );
      const reservationId = generateSecureId('rsv');
      const voucherId = generateSecureId('vch');
      const voucherCode = `SITTO-${documentNumber}`;

      let updatedAlloc = alloc;
      let walletMovement: WalletMovementRecord | undefined;

      if (estimatedAmountPyg > 0) {
        const nextReserved = alloc.reservedPyg + estimatedAmountPyg;
        const nextAvailable = alloc.allocatedLimitPyg - nextReserved - alloc.consumedPyg;
        updatedAlloc = await allocCol.updateWithVersion(
          {
            ...alloc,
            reservedPyg: nextReserved,
            availablePyg: nextAvailable,
            updatedAtUtc: nowUtc,
          },
          alloc.version
        );

        const { documentNumber: walDocNum } = await this.sequences.nextDocumentNumber(
          params.actor.tenantId,
          'WAL'
        );
        walletMovement = await this.driver
          .collection<WalletMovementRecord>('wallet_movements')
          .insert({
            id: generateSecureId('wmv'),
            tenantId: params.actor.tenantId,
            documentNumber: walDocNum,
            allocationId: updatedAlloc.id,
            movementType: 'RESERVE_HOLD',
            amountPyg: estimatedAmountPyg,
            commissionPyg: 0,
            partnerSpaceId: space.id,
            reservationId,
            voucherId,
            memo: `Reserva Workspaces ${documentNumber} en ${space.name}`,
            recordedByUserId: params.actor.userId,
            reconciliationStatus: 'INTERNAL_PENDING',
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          });
      }

      const reservation = await this.driver
        .collection<SpaceReservationRecord>('space_reservations')
        .insert({
          id: reservationId,
          tenantId: params.actor.tenantId,
          reservationNumber: documentNumber,
          spaceId: space.id,
          sessionId: params.sessionId,
          costCenterId: params.costCenterId ?? alloc.costCenterId,
          requestedByUserId: params.actor.userId,
          scheduledDateIso: params.scheduledDateIso,
          startTimeLabel: params.startTimeLabel ?? '09:00',
          endTimeLabel: params.endTimeLabel ?? '17:00',
          attendeesCount: params.attendeesCount,
          estimatedAmountPyg,
          status: 'CONFIRMED',
          voucherId,
          walletAllocationId: updatedAlloc.id,
          walletMovementId: walletMovement?.id,
          notes: params.notes?.trim() || undefined,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      const voucher = await this.driver
        .collection<RedemptionVoucherRecord>('redemption_vouchers')
        .insert({
          id: voucherId,
          tenantId: params.actor.tenantId,
          reservationId,
          spaceId: space.id,
          voucherCode,
          pinHashSha256,
          maxBenefitPyg: estimatedAmountPyg,
          redeemedAmountPyg: 0,
          commissionRateBps,
          commissionAmountPyg: 0,
          status: 'ISSUED',
          expiresAtUtc,
          redeemedAtUtc: null,
          redeemedByHostUserId: null,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'SPACE_RESERVATION',
        entityId: reservation.id,
        action: 'CREATE_WALLET_BACKED_RESERVATION',
        after: {
          reservationNumber: reservation.reservationNumber,
          voucherCode: voucher.voucherCode,
          walletAllocationId: updatedAlloc.id,
          heldPyg: estimatedAmountPyg,
        },
      });

      return {
        reservation,
        voucher,
        plainRedemptionPin,
        walletAllocation: updatedAlloc,
        walletMovement,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 2D. ESCALA DE ASIENTOS POR PLANTILLA (PARA HR Y WORKPLACE ADMINS)
  // --------------------------------------------------------------------------

  async upsertTeamSeatPlan(params: {
    actor: ErpActorContext;
    teamId: string;
    teamName: string;
    seatLimit: number;
    monthlyCreditPerSeatPyg?: MinorUnitAmount;
  }): Promise<TeamWorkspaceSeatPlanRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'seat_plan',
      action: 'update',
      targetTeamId: params.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para administrar asientos de equipo.');
    }
    if (!Number.isInteger(params.seatLimit) || params.seatLimit < 1) {
      throw new Error('El límite de asientos debe ser al menos 1.');
    }
    const credit = params.monthlyCreditPerSeatPyg ?? 0;
    assertSafeMinorAmount(credit, 'Crédito mensual por asiento');
    if (credit < 0) {
      throw new Error('El crédito por asiento no puede ser negativo.');
    }

    const col = this.driver.collection<TeamWorkspaceSeatPlanRecord>('workspace_seat_plans');
    const existing = (await col.listByTenant(params.actor.tenantId)).find(
      (p) => p.teamId === params.teamId
    );
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      if (existing) {
        if (params.seatLimit < existing.assignedMemberIds.length) {
          throw new Error(
            `No podés reducir a ${params.seatLimit} asientos mientras haya ${existing.assignedMemberIds.length} personas asignadas.`
          );
        }
        const updated = await col.updateWithVersion(
          {
            ...existing,
            teamName: params.teamName.trim() || existing.teamName,
            seatLimit: params.seatLimit,
            monthlyCreditPerSeatPyg: credit,
            updatedAtUtc: nowUtc,
          },
          existing.version
        );
        await this.audit.record({
          tenantId: params.actor.tenantId,
          actorUserId: params.actor.userId,
          module: 'SITTO_WORKSPACES',
          entityType: 'TEAM_SEAT_PLAN',
          entityId: updated.id,
          action: 'UPDATE_SEAT_PLAN',
          before: { seatLimit: existing.seatLimit },
          after: { seatLimit: updated.seatLimit },
        });
        return updated;
      }

      const created = await col.insert({
        id: generateSecureId('wsp'),
        tenantId: params.actor.tenantId,
        teamId: params.teamId.trim(),
        teamName: params.teamName.trim() || 'Equipo Principal',
        seatLimit: params.seatLimit,
        assignedMemberIds: [],
        monthlyCreditPerSeatPyg: credit,
        billingConsolidationMode: 'SINGLE_COMPANY_LINE',
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'TEAM_SEAT_PLAN',
        entityId: created.id,
        action: 'CREATE_SEAT_PLAN',
        after: { teamId: created.teamId, seatLimit: created.seatLimit },
      });

      return created;
    });
  }

  async assignWorkspaceSeat(params: {
    actor: ErpActorContext;
    planId: string;
    memberId: string;
  }): Promise<TeamWorkspaceSeatPlanRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const col = this.driver.collection<TeamWorkspaceSeatPlanRecord>('workspace_seat_plans');
    const plan = await col.findById(params.actor.tenantId, params.planId);
    if (!plan) {
      throw new Error('Plan de asientos no encontrado.');
    }
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'seat_plan',
      action: 'update',
      targetTeamId: plan.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para asignar asientos.');
    }

    const memberId = params.memberId.trim();
    if (!memberId) {
      throw new Error('Indicá el identificador de la persona para asignar asiento.');
    }
    if (plan.assignedMemberIds.includes(memberId)) {
      return plan;
    }
    if (plan.assignedMemberIds.length >= plan.seatLimit) {
      throw new Error(
        `Límite de asientos alcanzado (${plan.assignedMemberIds.length}/${plan.seatLimit}). Ampliá la plantilla primero.`
      );
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...plan,
          assignedMemberIds: [...plan.assignedMemberIds, memberId],
          updatedAtUtc: nowUtc,
        },
        plan.version
      );
      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'TEAM_SEAT_PLAN',
        entityId: updated.id,
        action: 'ASSIGN_SEAT',
        after: { memberId, assignedCount: updated.assignedMemberIds.length },
      });
      return updated;
    });
  }

  async removeWorkspaceSeat(params: {
    actor: ErpActorContext;
    planId: string;
    memberId: string;
  }): Promise<TeamWorkspaceSeatPlanRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const col = this.driver.collection<TeamWorkspaceSeatPlanRecord>('workspace_seat_plans');
    const plan = await col.findById(params.actor.tenantId, params.planId);
    if (!plan) {
      throw new Error('Plan de asientos no encontrado.');
    }
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'SITTO_WORKSPACES',
      resource: 'seat_plan',
      action: 'update',
      targetTeamId: plan.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para liberar asientos.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...plan,
          assignedMemberIds: plan.assignedMemberIds.filter((id) => id !== params.memberId),
          updatedAtUtc: nowUtc,
        },
        plan.version
      );
      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'TEAM_SEAT_PLAN',
        entityId: updated.id,
        action: 'REMOVE_SEAT',
        after: { memberId: params.memberId, assignedCount: updated.assignedMemberIds.length },
      });
      return updated;
    });
  }

  // --------------------------------------------------------------------------
  // 3. MICRO-PULSO DE CALIDAD DEL ESPACIO ALIADO
  // --------------------------------------------------------------------------

  async submitQualityPulse(params: {
    actor: ErpActorContext;
    spaceId: string;
    reservationId?: string;
    wifiScore: number;
    comfortScore: number;
    serviceScore: number;
    comment?: string;
  }): Promise<SpaceQualityPulseRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'SITTO_WORKSPACES');
    const wifi = assertScore1to5(params.wifiScore, 'Puntaje Wi-Fi');
    const comfort = assertScore1to5(params.comfortScore, 'Puntaje confort');
    const service = assertScore1to5(params.serviceScore, 'Puntaje atención');

    const space = await this.driver
      .collection<PartnerSpaceRecord>('partner_spaces')
      .findById(params.actor.tenantId, params.spaceId);
    if (!space) {
      throw new Error('Espacio aliado no encontrado para evaluar.');
    }

    const overallScore = Math.round(((wifi + comfort + service) / 3) * 10) / 10;
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<SpaceQualityPulseRecord>('space_quality_pulses');
      const pulse = await col.insert({
        id: generateSecureId('pls'),
        tenantId: params.actor.tenantId,
        spaceId: space.id,
        reservationId: params.reservationId,
        submittedByUserId: params.actor.userId,
        wifiScore: wifi,
        comfortScore: comfort,
        serviceScore: service,
        overallScore,
        comment: params.comment?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WORKSPACES',
        entityType: 'SPACE_QUALITY_PULSE',
        entityId: pulse.id,
        action: 'SUBMIT_QUALITY_PULSE',
        after: { spaceId: space.id, overallScore },
      });

      return pulse;
    });
  }

  // --------------------------------------------------------------------------
  // 4. LISTADOS Y ANALÍTICA NORTH STAR (TASA DE REDENCIÓN REAL)
  // --------------------------------------------------------------------------

  async listReservations(tenantId: TenantId): Promise<SpaceReservationRecord[]> {
    const all = await this.driver
      .collection<SpaceReservationRecord>('space_reservations')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listVouchers(tenantId: TenantId): Promise<RedemptionVoucherRecord[]> {
    const all = await this.driver
      .collection<RedemptionVoucherRecord>('redemption_vouchers')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listQualityPulses(tenantId: TenantId): Promise<SpaceQualityPulseRecord[]> {
    const all = await this.driver
      .collection<SpaceQualityPulseRecord>('space_quality_pulses')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listCafeBenefitVisits(tenantId: TenantId): Promise<CafeBenefitVisitRecord[]> {
    const all = await this.driver
      .collection<CafeBenefitVisitRecord>('cafe_benefit_visits')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listTeamSeatPlans(tenantId: TenantId): Promise<TeamWorkspaceSeatPlanRecord[]> {
    const all = await this.driver
      .collection<TeamWorkspaceSeatPlanRecord>('workspace_seat_plans')
      .listByTenant(tenantId);
    return all.sort((a, b) => a.teamName.localeCompare(b.teamName));
  }

  async getAnalytics(tenantId: TenantId): Promise<WorkspaceAnalyticsSnapshot> {
    const [spaces, reservations, vouchers, pulses, cafeVisits, seatPlans] =
      await Promise.all([
        this.listPartnerSpaces(tenantId),
        this.listReservations(tenantId),
        this.listVouchers(tenantId),
        this.listQualityPulses(tenantId),
        this.listCafeBenefitVisits(tenantId),
        this.listTeamSeatPlans(tenantId),
      ]);

    const spacesByCategory: Record<AlliedSpaceCategory, number> = {
      CAFETERIA_WORKFRIENDLY: 0,
      COWORKING: 0,
      ALQUILER_OFICINA: 0,
      PRIMERA_OFICINA: 0,
      OTROS: 0,
    };
    for (const s of spaces) {
      spacesByCategory[s.category] += 1;
    }

    const issuedVouchers = vouchers.filter((v) => v.status !== 'REVOKED').length;
    const redeemedList = vouchers.filter((v) => v.status === 'REDEEMED');
    const redeemedVouchers = redeemedList.length;
    const redemptionRatePct =
      issuedVouchers > 0
        ? Math.round((redeemedVouchers / issuedVouchers) * 1000) / 10
        : 0;

    const closedCafeVisits = cafeVisits.filter((c) => c.status === 'CHECKED_OUT');
    const totalRedeemedVolumePyg =
      redeemedList.reduce((sum, v) => sum + v.redeemedAmountPyg, 0) +
      closedCafeVisits.reduce((sum, c) => sum + c.consumedReferencePyg, 0);
    const totalPartnerCommissionPyg =
      redeemedList.reduce((sum, v) => sum + v.commissionAmountPyg, 0) +
      closedCafeVisits.reduce((sum, c) => sum + c.commissionAmountPyg, 0);
    const avgQualityScore =
      pulses.length > 0
        ? Math.round(
            (pulses.reduce((sum, p) => sum + p.overallScore, 0) / pulses.length) * 10
          ) / 10
        : null;

    const activeCafeCheckInsCount = cafeVisits.filter(
      (c) => c.status === 'CHECKED_IN'
    ).length;
    const totalAssignedSeats = seatPlans.reduce(
      (sum, p) => sum + p.assignedMemberIds.length,
      0
    );
    const totalSeatCapacity = seatPlans.reduce((sum, p) => sum + p.seatLimit, 0);

    return {
      spacesCount: spaces.length,
      spacesByCategory,
      totalReservations: reservations.length,
      issuedVouchers,
      redeemedVouchers,
      redemptionRatePct,
      totalRedeemedVolumePyg,
      totalPartnerCommissionPyg,
      avgQualityScore,
      cafeWalkInVisitsCount: cafeVisits.length,
      activeCafeCheckInsCount,
      totalAssignedSeats,
      totalSeatCapacity,
    };
  }
}
