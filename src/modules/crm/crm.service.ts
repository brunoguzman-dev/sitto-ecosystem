// ============================================================================
// SITTO ERP — MÓDULO 03: SERVICIO CRM Y OPORTUNIDADES (GATE 03)
// ============================================================================

import {
  AuditLedgerService,
  ErpDecimal,
  OutboxService,
  SAP_OBJ_TYPE,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
} from '@/erp/kernel';
import type { BusinessPartnerRecord } from '@/modules/mdm';
import type {
  CrmActivityRecord,
  CrmActivityType,
  CrmCampaignRecord,
  CrmRecurrence,
  OpportunityRecord,
  OpportunityStageCode,
} from './types';

const STAGE_DEFAULT_PROB: Record<OpportunityStageCode, number> = {
  LEAD: 20,
  PROPOSAL: 50,
  NEGOTIATION: 75,
  WON: 100,
  LOST: 0,
};

function computeWeighted(
  potentialMinor: MinorUnitAmount,
  pct: number,
  currency: CurrencyCode
): MinorUnitAmount {
  return ErpDecimal.fromMinorUnits(potentialMinor, currency, 6)
    .mul(pct, 6)
    .div(100, 6)
    .toSafeMinorNumber(currency, 'HALF_UP');
}

function addDaysIso(dateIso: string, days: number): string {
  const dt = new Date(`${dateIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export class CrmService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'approve'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'SALES_CRM_O2C');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'SALES_CRM_O2C',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización CRM (${resource}:${action}).`);
    }
  }

  async listOpportunities(tenantId: TenantId): Promise<OpportunityRecord[]> {
    return this.driver.collection<OpportunityRecord>('crm_opportunities').listByTenant(tenantId);
  }

  async createOpportunity(params: {
    actor: ErpActorContext;
    name: string;
    partnerId: string;
    currency?: CurrencyCode;
    potentialAmountMinor: MinorUnitAmount;
    expectedCloseDateIso: string;
    stage?: OpportunityStageCode;
    closingPercent?: number;
    campaignId?: string;
  }): Promise<OpportunityRecord> {
    await this.assertAuthorized(params.actor, 'opportunity', 'create');
    assertSafeMinorAmount(params.potentialAmountMinor, 'Monto potencial oportunidad');
    if (params.potentialAmountMinor <= 0) {
      throw new Error('El monto potencial de la oportunidad debe ser > 0.');
    }

    const bp = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, params.partnerId);
    if (!bp) throw new Error('Socio / Prospecto no encontrado en MDM.');

    const col = this.driver.collection<OpportunityRecord>('crm_opportunities');
    const existing = await col.listByTenant(params.actor.tenantId);
    const stage = params.stage ?? 'LEAD';
    const pct = params.closingPercent ?? STAGE_DEFAULT_PROB[stage];
    const currency = params.currency ?? 'PYG';
    const weightedAmountMinor = computeWeighted(params.potentialAmountMinor, pct, currency);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('opp'),
      tenantId: params.actor.tenantId,
      opportunityNumber: `OPP-${nowUtc.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: SAP_OBJ_TYPE.OPPORTUNITY,
      name: params.name.trim(),
      partnerId: bp.id,
      partnerName: bp.name,
      ownerUserId: params.actor.userId,
      stage,
      closingPercent: pct,
      currency,
      potentialAmountMinor: params.potentialAmountMinor,
      weightedAmountMinor,
      expectedCloseDateIso: params.expectedCloseDateIso,
      status: stage === 'WON' ? 'WON' : stage === 'LOST' ? 'LOST' : 'OPEN',
      campaignId: params.campaignId,
      linkedDocIds: [],
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async linkMarketingDocToOpportunity(params: {
    actor: ErpActorContext;
    opportunityId: string;
    docId: string;
  }): Promise<OpportunityRecord> {
    await this.assertAuthorized(params.actor, 'opportunity', 'update');
    const col = this.driver.collection<OpportunityRecord>('crm_opportunities');
    const opp = await col.findById(params.actor.tenantId, params.opportunityId);
    if (!opp) throw new Error('Oportunidad CRM no encontrada.');

    const linkedDocIds = Array.from(new Set([...opp.linkedDocIds, params.docId]));
    return col.updateWithVersion(
      { ...opp, linkedDocIds, updatedAtUtc: new Date().toISOString() },
      opp.version
    );
  }

  async advanceOpportunityStage(params: {
    actor: ErpActorContext;
    opportunityId: string;
    nextStage: OpportunityStageCode;
    closingPercent?: number;
    lostReason?: string;
    newPartnerId?: string;
  }): Promise<{ opportunity: OpportunityRecord; leadConvertedToCustomer: boolean }> {
    await this.assertAuthorized(params.actor, 'opportunity', 'update');
    const col = this.driver.collection<OpportunityRecord>('crm_opportunities');
    const bpCol = this.driver.collection<BusinessPartnerRecord>('business_partners');

    return this.driver.runInTransaction(async () => {
      const opp = await col.findById(params.actor.tenantId, params.opportunityId);
      if (!opp) throw new Error('Oportunidad CRM no encontrada.');

      if (params.newPartnerId && params.newPartnerId !== opp.partnerId && opp.linkedDocIds.length > 0) {
        throw new Error(
          'CRM_BP_LOCKED_WITH_LINKED_DOCS: No se puede cambiar el Socio de una oportunidad que ya tiene documentos de marketing vinculados.'
        );
      }

      if (params.nextStage === 'LOST' && (!params.lostReason || params.lostReason.trim().length < 3)) {
        throw new Error(
          'CRM_LOST_REASON_REQUIRED: Debe indicar el motivo de pérdida al cerrar como LOST.'
        );
      }

      const pct = params.closingPercent ?? STAGE_DEFAULT_PROB[params.nextStage];
      const weighted = computeWeighted(opp.potentialAmountMinor, pct, opp.currency);
      const status: OpportunityRecord['status'] =
        params.nextStage === 'WON' ? 'WON' : params.nextStage === 'LOST' ? 'LOST' : 'OPEN';

      let leadConvertedToCustomer = false;
      if (params.nextStage === 'WON') {
        const bp = await bpCol.findById(params.actor.tenantId, opp.partnerId);
        if (bp && bp.roles.includes('LEAD') && !bp.roles.includes('CUSTOMER')) {
          const nextRoles = bp.roles.filter((r) => r !== 'LEAD');
          nextRoles.push('CUSTOMER');
          await bpCol.updateWithVersion(
            { ...bp, roles: nextRoles, updatedAtUtc: new Date().toISOString() },
            bp.version
          );
          leadConvertedToCustomer = true;
        }

        if (opp.campaignId) {
          const campCol = this.driver.collection<CrmCampaignRecord>('crm_campaigns');
          const camp = await campCol.findById(params.actor.tenantId, opp.campaignId);
          if (camp) {
            const nextRev = camp.attributedRevenueMinor + opp.potentialAmountMinor;
            const roi =
              camp.budgetCostMinor > 0
                ? Number(
                    ErpDecimal.fromMinorUnits(nextRev - camp.budgetCostMinor, camp.currency, 6)
                      .mul(100, 6)
                      .div(ErpDecimal.fromMinorUnits(camp.budgetCostMinor, camp.currency, 6), 4)
                      .round(2)
                      .toString()
                  )
                : 0;
            await campCol.updateWithVersion(
              {
                ...camp,
                attributedRevenueMinor: nextRev,
                roiPercent: roi,
                updatedAtUtc: new Date().toISOString(),
              },
              camp.version
            );
          }
        }
      }

      const updated = await col.updateWithVersion(
        {
          ...opp,
          stage: params.nextStage,
          closingPercent: pct,
          weightedAmountMinor: weighted,
          status,
          lostReason: params.lostReason?.trim() || opp.lostReason,
          updatedAtUtc: new Date().toISOString(),
        },
        opp.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SALES_CRM_O2C',
        entityType: 'CRM_OPPORTUNITY',
        entityId: updated.id,
        action: 'ADVANCE_OPPORTUNITY_STAGE',
        after: { stage: updated.stage, weightedAmountMinor: updated.weightedAmountMinor, leadConvertedToCustomer },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'CRM_OPPORTUNITY',
        aggregateId: updated.id,
        eventType: 'erp.crm.opportunity_updated',
        payload: { stage: updated.stage, status: updated.status },
      });

      return { opportunity: updated, leadConvertedToCustomer };
    });
  }

  async createActivity(params: {
    actor: ErpActorContext;
    partnerId: string;
    opportunityId?: string;
    activityType: CrmActivityType;
    subject: string;
    scheduledDateIso: string;
    recurrence?: CrmRecurrence;
    occurrencesCount?: number;
    notes?: string;
  }): Promise<CrmActivityRecord[]> {
    await this.assertAuthorized(params.actor, 'crm_activity', 'create');
    const col = this.driver.collection<CrmActivityRecord>('crm_activities');
    const recurrence = params.recurrence ?? 'NONE';
    const count = recurrence === 'NONE' ? 1 : Math.min(12, Math.max(1, params.occurrencesCount ?? 3));
    const stepDays = recurrence === 'WEEKLY' ? 7 : 30;
    const nowUtc = new Date().toISOString();
    const created: CrmActivityRecord[] = [];

    for (let i = 0; i < count; i += 1) {
      const rec = await col.insert({
        id: generateSecureId('act'),
        tenantId: params.actor.tenantId,
        partnerId: params.partnerId,
        opportunityId: params.opportunityId,
        assignedUserId: params.actor.userId,
        activityType: params.activityType,
        subject: params.subject.trim(),
        scheduledDateIso: i === 0 ? params.scheduledDateIso : addDaysIso(params.scheduledDateIso, stepDays * i),
        recurrence,
        completed: false,
        notes: params.notes?.trim(),
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
      created.push(rec);
    }
    return created;
  }

  async listActivities(tenantId: TenantId): Promise<CrmActivityRecord[]> {
    return this.driver.collection<CrmActivityRecord>('crm_activities').listByTenant(tenantId);
  }

  async createCampaign(params: {
    actor: ErpActorContext;
    name: string;
    channel: CrmCampaignRecord['channel'];
    startDateIso: string;
    endDateIso: string;
    currency?: CurrencyCode;
    budgetCostMinor: MinorUnitAmount;
    targetPartnerIds?: string[];
  }): Promise<CrmCampaignRecord> {
    await this.assertAuthorized(params.actor, 'crm_campaign', 'create');
    assertSafeMinorAmount(params.budgetCostMinor, 'Presupuesto campaña');

    const col = this.driver.collection<CrmCampaignRecord>('crm_campaigns');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('cmp'),
      tenantId: params.actor.tenantId,
      campaignNumber: `CMP-${nowUtc.slice(0, 4)}-${String(existing.length + 1).padStart(4, '0')}`,
      name: params.name.trim(),
      channel: params.channel,
      startDateIso: params.startDateIso,
      endDateIso: params.endDateIso,
      currency: params.currency ?? 'PYG',
      budgetCostMinor: params.budgetCostMinor,
      attributedRevenueMinor: 0,
      roiPercent: 0,
      targetPartnerIds: params.targetPartnerIds ?? [],
      status: 'ACTIVE',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async listCampaigns(tenantId: TenantId): Promise<CrmCampaignRecord[]> {
    return this.driver.collection<CrmCampaignRecord>('crm_campaigns').listByTenant(tenantId);
  }
}
