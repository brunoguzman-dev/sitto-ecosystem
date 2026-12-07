// ============================================================================
// SITTO ERP — SERVICIO DE BILLETERA PRESUPUESTARIA INTERNA (SIN PASARELA)
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  resolveCorrelativeCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
  type TenantRecord,
} from '@/erp/kernel';
import type { CostCenterRecord } from '@/modules/mdm';
import {
  computePartnerCommissionPyg,
  type CafeBenefitVisitRecord,
  type PartnerSpaceRecord,
  type RedemptionVoucherRecord,
} from '@/modules/workspaces';
import type {
  PartnerCommissionSettlementRow,
  WalletAllocationRecord,
  WalletMovementRecord,
} from './types';

function assertYearMonth(value: string): string {
  if (!/^\d{4}-\d{2}$/.test(value)) {
    throw new Error('El período presupuestario debe usar formato YYYY-MM.');
  }
  return value;
}

export class InternalWalletService {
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

  private async assertWalletAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post',
    teamId?: string
  ) {
    await this.modules.assertModuleEnabled(actor.tenantId, 'SITTO_WALLET_INTERNAL');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'SITTO_WALLET_INTERNAL',
      resource,
      action,
      targetTeamId: teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin permisos en Billetera Interna (${resource}:${action}).`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. ASIGNACIÓN DE TOPE PRESUPUESTARIO POR CENTRO DE COSTO / PERÍODO
  // --------------------------------------------------------------------------

  async createAllocation(params: {
    actor: ErpActorContext;
    code?: string;
    costCenterId?: string;
    teamId?: string;
    assignedMemberUserId?: string;
    label?: string;
    periodYearMonth: string;
    allocatedLimitPyg: MinorUnitAmount;
  }): Promise<WalletAllocationRecord> {
    await this.assertWalletAuthorized(params.actor, 'allocation', 'create', params.teamId);
    const period = assertYearMonth(params.periodYearMonth);
    assertSafeMinorAmount(params.allocatedLimitPyg, 'Tope presupuestario (PYG)');
    if (params.allocatedLimitPyg <= 0) {
      throw new Error('El tope presupuestario inicial debe ser mayor a Gs. 0.');
    }

    if (params.costCenterId) {
      const cc = await this.driver
        .collection<CostCenterRecord>('cost_centers')
        .findById(params.actor.tenantId, params.costCenterId);
      if (!cc) {
        throw new Error('Centro de costo no encontrado en MDM.');
      }
    }

    const allocCol = this.driver.collection<WalletAllocationRecord>('wallet_allocations');
    const existing = await allocCol.listByTenant(params.actor.tenantId);
    const code = resolveCorrelativeCode(
      existing.map((a) => a.code),
      params.code,
      `WAL-${period}`,
      2,
      'El código de asignación presupuestaria'
    );
    if (existing.some((a) => a.code === code)) {
      throw new Error(`Ya existe una asignación presupuestaria con código ${code}.`);
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const alloc = await allocCol.insert({
        id: generateSecureId('wal'),
        tenantId: params.actor.tenantId,
        code,
        costCenterId: params.costCenterId,
        teamId: params.teamId,
        assignedMemberUserId: params.assignedMemberUserId?.trim() || undefined,
        label: params.label?.trim() || undefined,
        periodYearMonth: period,
        allocatedLimitPyg: params.allocatedLimitPyg,
        reservedPyg: 0,
        consumedPyg: 0,
        availablePyg: params.allocatedLimitPyg,
        status: 'ACTIVE',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'WAL'
      );
      await this.driver.collection<WalletMovementRecord>('wallet_movements').insert({
        id: generateSecureId('wmv'),
        tenantId: params.actor.tenantId,
        documentNumber,
        allocationId: alloc.id,
        movementType: 'ALLOCATION_TOPUP',
        amountPyg: params.allocatedLimitPyg,
        commissionPyg: 0,
        memo: `Asignación presupuestaria inicial ${code} (${period})`,
        recordedByUserId: params.actor.userId,
        reconciliationStatus: 'CONCILIATED_MANUAL',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WALLET_INTERNAL',
        entityType: 'WALLET_ALLOCATION',
        entityId: alloc.id,
        action: 'CREATE_WALLET_ALLOCATION',
        after: alloc,
      });

      return alloc;
    });
  }

  // --------------------------------------------------------------------------
  // 2. RESERVA DE PRESUPUESTO (HOLD) CON PROTECCIÓN ANTI-SOBREGIRO
  // --------------------------------------------------------------------------

  async holdBudget(params: {
    actor: ErpActorContext;
    allocationId: string;
    amountPyg: MinorUnitAmount;
    partnerSpaceId?: string;
    reservationId?: string;
    memo: string;
  }): Promise<{ allocation: WalletAllocationRecord; movement: WalletMovementRecord }> {
    const allocCol = this.driver.collection<WalletAllocationRecord>('wallet_allocations');
    const existing = await allocCol.findById(params.actor.tenantId, params.allocationId);
    if (!existing) {
      throw new Error('Asignación presupuestaria no encontrada.');
    }
    await this.assertWalletAuthorized(params.actor, 'allocation', 'update', existing.teamId);

    if (existing.status !== 'ACTIVE') {
      throw new Error(`La billetera ${existing.code} no está activa (${existing.status}).`);
    }
    assertSafeMinorAmount(params.amountPyg, 'Monto a reservar (PYG)');
    if (params.amountPyg <= 0) {
      throw new Error('El monto a reservar debe ser mayor a Gs. 0.');
    }
    if (params.amountPyg > existing.availablePyg) {
      throw new Error(
        `Sobregiro presupuestario bloqueado en ${existing.code}: disponible Gs. ${existing.availablePyg}, solicitado Gs. ${params.amountPyg}.`
      );
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const nextReserved = existing.reservedPyg + params.amountPyg;
      const nextAvailable = existing.allocatedLimitPyg - nextReserved - existing.consumedPyg;

      const updated = await allocCol.updateWithVersion(
        {
          ...existing,
          reservedPyg: nextReserved,
          availablePyg: nextAvailable,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'WAL'
      );
      const movement = await this.driver
        .collection<WalletMovementRecord>('wallet_movements')
        .insert({
          id: generateSecureId('wmv'),
          tenantId: params.actor.tenantId,
          documentNumber,
          allocationId: updated.id,
          movementType: 'RESERVE_HOLD',
          amountPyg: params.amountPyg,
          commissionPyg: 0,
          partnerSpaceId: params.partnerSpaceId,
          reservationId: params.reservationId,
          memo: params.memo.trim() || 'Reserva de presupuesto para espacio aliado',
          recordedByUserId: params.actor.userId,
          reconciliationStatus: 'INTERNAL_PENDING',
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WALLET_INTERNAL',
        entityType: 'WALLET_MOVEMENT',
        entityId: movement.id,
        action: 'WALLET_RESERVE_HOLD',
        before: { availablePyg: existing.availablePyg, reservedPyg: existing.reservedPyg },
        after: { availablePyg: updated.availablePyg, reservedPyg: updated.reservedPyg },
      });

      return { allocation: updated, movement };
    });
  }

  // --------------------------------------------------------------------------
  // 3. IMPUTACIÓN DE CONSUMO Y COMISIÓN ALIADO (5% DEMO / 8%–15% COMERCIAL)
  // --------------------------------------------------------------------------

  async settleConsumption(params: {
    actor: ErpActorContext;
    allocationId: string;
    consumedAmountPyg: MinorUnitAmount;
    releaseReservedPyg?: MinorUnitAmount;
    commissionRateBps?: number;
    partnerSpaceId?: string;
    reservationId?: string;
    voucherId?: string;
    memo: string;
  }): Promise<{ allocation: WalletAllocationRecord; movement: WalletMovementRecord }> {
    const allocCol = this.driver.collection<WalletAllocationRecord>('wallet_allocations');
    const existing = await allocCol.findById(params.actor.tenantId, params.allocationId);
    if (!existing) {
      throw new Error('Asignación presupuestaria no encontrada.');
    }
    await this.assertWalletAuthorized(params.actor, 'allocation', 'post', existing.teamId);

    if (existing.status !== 'ACTIVE') {
      throw new Error(`La billetera ${existing.code} no está activa (${existing.status}).`);
    }
    assertSafeMinorAmount(params.consumedAmountPyg, 'Monto consumido (PYG)');
    if (params.consumedAmountPyg <= 0) {
      throw new Error('El consumo a imputar debe ser mayor a Gs. 0.');
    }

    const releaseReserved = params.releaseReservedPyg ?? 0;
    assertSafeMinorAmount(releaseReserved, 'Monto reservado a liberar (PYG)');
    if (releaseReserved < 0 || releaseReserved > existing.reservedPyg) {
      throw new Error(
        `Monto a liberar de reserva inválido (${releaseReserved} > reservado ${existing.reservedPyg}).`
      );
    }

    const nextReserved = existing.reservedPyg - releaseReserved;
    const nextConsumed = existing.consumedPyg + params.consumedAmountPyg;
    const nextAvailable = existing.allocatedLimitPyg - nextReserved - nextConsumed;
    if (nextAvailable < 0) {
      throw new Error(
        `Sobregiro presupuestario bloqueado al liquidar consumo en ${existing.code}.`
      );
    }

    const commissionPyg = params.commissionRateBps
      ? computePartnerCommissionPyg(params.consumedAmountPyg, params.commissionRateBps)
      : 0;
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const updated = await allocCol.updateWithVersion(
        {
          ...existing,
          reservedPyg: nextReserved,
          consumedPyg: nextConsumed,
          availablePyg: nextAvailable,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'WAL'
      );
      const movement = await this.driver
        .collection<WalletMovementRecord>('wallet_movements')
        .insert({
          id: generateSecureId('wmv'),
          tenantId: params.actor.tenantId,
          documentNumber,
          allocationId: updated.id,
          movementType: 'CONSUMPTION_SETTLE',
          amountPyg: params.consumedAmountPyg,
          commissionPyg,
          partnerSpaceId: params.partnerSpaceId,
          reservationId: params.reservationId,
          voucherId: params.voucherId,
          memo: params.memo.trim() || 'Consumo imputado desde espacio aliado',
          recordedByUserId: params.actor.userId,
          reconciliationStatus: 'INTERNAL_PENDING',
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WALLET_INTERNAL',
        entityType: 'WALLET_MOVEMENT',
        entityId: movement.id,
        action: 'WALLET_CONSUMPTION_SETTLE',
        before: {
          availablePyg: existing.availablePyg,
          reservedPyg: existing.reservedPyg,
          consumedPyg: existing.consumedPyg,
        },
        after: {
          availablePyg: updated.availablePyg,
          reservedPyg: updated.reservedPyg,
          consumedPyg: updated.consumedPyg,
          commissionPyg,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'WALLET_MOVEMENT',
        aggregateId: movement.id,
        eventType: 'erp.wallet.consumption_settled',
        payload: {
          documentNumber: movement.documentNumber,
          amountPyg: movement.amountPyg,
          commissionPyg: movement.commissionPyg,
          partnerSpaceId: movement.partnerSpaceId,
        },
      });

      return { allocation: updated, movement };
    });
  }

  async markMovementConciliated(params: {
    actor: ErpActorContext;
    movementId: string;
    note?: string;
  }): Promise<WalletMovementRecord> {
    await this.assertWalletAuthorized(params.actor, 'reconciliation', 'post');
    const col = this.driver.collection<WalletMovementRecord>('wallet_movements');
    const existing = await col.findById(params.actor.tenantId, params.movementId);
    if (!existing) {
      throw new Error('Movimiento de billetera no encontrado.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          reconciliationStatus: 'CONCILIATED_MANUAL',
          memo: params.note?.trim()
            ? `${existing.memo} | Conciliación manual: ${params.note.trim()}`
            : existing.memo,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SITTO_WALLET_INTERNAL',
        entityType: 'WALLET_MOVEMENT',
        entityId: updated.id,
        action: 'CONCILIATE_WALLET_MANUAL',
        before: { reconciliationStatus: existing.reconciliationStatus },
        after: { reconciliationStatus: 'CONCILIATED_MANUAL' },
      });

      return updated;
    });
  }

  // --------------------------------------------------------------------------
  // 4. LISTADOS Y LIQUIDACIÓN PRO-FORMA DE COMISIONES POR ESPACIO ALIADO
  // --------------------------------------------------------------------------

  async listAllocations(tenantId: TenantId): Promise<WalletAllocationRecord[]> {
    const all = await this.driver
      .collection<WalletAllocationRecord>('wallet_allocations')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.periodYearMonth.localeCompare(a.periodYearMonth) || a.code.localeCompare(b.code));
  }

  async listMovements(
    tenantId: TenantId,
    allocationId?: string
  ): Promise<WalletMovementRecord[]> {
    const all = await this.driver
      .collection<WalletMovementRecord>('wallet_movements')
      .listByTenant(tenantId);
    return all
      .filter((m) => !allocationId || m.allocationId === allocationId)
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async getPartnerCommissionSettlement(
    tenantId: TenantId
  ): Promise<PartnerCommissionSettlementRow[]> {
    const [tenant, spaces, vouchers, cafeVisits] = await Promise.all([
      this.driver.collection<TenantRecord>('tenants').findById(tenantId, tenantId),
      this.driver.collection<PartnerSpaceRecord>('partner_spaces').listByTenant(tenantId),
      this.driver.collection<RedemptionVoucherRecord>('redemption_vouchers').listByTenant(tenantId),
      this.driver.collection<CafeBenefitVisitRecord>('cafe_benefit_visits').listByTenant(tenantId),
    ]);

    const planTier = tenant?.planTier ?? 'DEMO';
    const spaceMap = new Map(spaces.map((s) => [s.id, s]));
    const bySpace = new Map<
      string,
      { count: number; consumed: number; commission: number; bps: number }
    >();

    for (const v of vouchers) {
      if (v.status !== 'REDEEMED') continue;
      const cur = bySpace.get(v.spaceId) ?? {
        count: 0,
        consumed: 0,
        commission: 0,
        bps: v.commissionRateBps,
      };
      cur.count += 1;
      cur.consumed += v.redeemedAmountPyg;
      cur.commission += v.commissionAmountPyg;
      cur.bps = v.commissionRateBps;
      bySpace.set(v.spaceId, cur);
    }

    for (const visit of cafeVisits) {
      if (visit.status !== 'CHECKED_OUT' || visit.consumedReferencePyg <= 0) continue;
      const cur = bySpace.get(visit.spaceId) ?? {
        count: 0,
        consumed: 0,
        commission: 0,
        bps: visit.commissionRateBps,
      };
      cur.count += 1;
      cur.consumed += visit.consumedReferencePyg;
      cur.commission += visit.commissionAmountPyg;
      cur.bps = visit.commissionRateBps;
      bySpace.set(visit.spaceId, cur);
    }

    return Array.from(bySpace.entries()).map(([spaceId, stats]) => ({
      spaceId,
      spaceName: spaceMap.get(spaceId)?.name ?? spaceId,
      planTier,
      commissionRatePct: Math.round((stats.bps / 100) * 10) / 10,
      redemptionsCount: stats.count,
      totalConsumedPyg: stats.consumed,
      totalCommissionPyg: stats.commission,
      netManualReferencePyg: stats.consumed - stats.commission,
    }));
  }

  async getCompanyWalletOverview(tenantId: TenantId): Promise<{
    totalLimitPyg: MinorUnitAmount;
    totalReservedPyg: MinorUnitAmount;
    totalConsumedPyg: MinorUnitAmount;
    totalAvailablePyg: MinorUnitAmount;
    allocations: WalletAllocationRecord[];
    settlements: PartnerCommissionSettlementRow[];
  }> {
    const [allocations, settlements] = await Promise.all([
      this.listAllocations(tenantId),
      this.getPartnerCommissionSettlement(tenantId),
    ]);
    return {
      totalLimitPyg: allocations.reduce((s, a) => s + a.allocatedLimitPyg, 0),
      totalReservedPyg: allocations.reduce((s, a) => s + a.reservedPyg, 0),
      totalConsumedPyg: allocations.reduce((s, a) => s + a.consumedPyg, 0),
      totalAvailablePyg: allocations.reduce((s, a) => s + a.availablePyg, 0),
      allocations,
      settlements,
    };
  }
}
