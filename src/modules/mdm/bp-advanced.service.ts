// ============================================================================
// SITTO ERP — MÓDULO 06: SERVICIO SOCIOS 360° AVANZADO (GATE 06)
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
import { AccountingService, FinanceAdvancedService } from '@/modules/accounting';
import type { BusinessPartnerRecord } from './types';
import type {
  BlanketAgreementLine,
  BlanketAgreementMethod,
  BlanketAgreementRecord,
  BlanketAgreementStatus,
  BpAgingRow,
  BpReconciliationLine,
  BpReconciliationRecord,
  DunningNoticeItem,
  DunningRunRecord,
} from './bp-advanced.types';

function daysBetween(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
  const toMs = Date.parse(`${toIso}T00:00:00Z`);
  return Math.floor((toMs - fromMs) / 86_400_000);
}

export class BpAdvancedService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'CORE_ORG');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'CORE_ORG',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización en Socios 360° (${resource}:${action}).`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. CONGELAMIENTO POR RANGO Y JERARQUÍA DE CONSOLIDACIÓN
  // --------------------------------------------------------------------------

  async freezeBusinessPartner(params: {
    actor: ErpActorContext;
    partnerId: string;
    frozenFromIso: string;
    frozenToIso: string;
  }): Promise<BusinessPartnerRecord> {
    await this.assertAuthorized(params.actor, 'business_partner', 'update');
    if (params.frozenFromIso > params.frozenToIso) {
      throw new Error('Rango de congelamiento de Socio inválido.');
    }
    const col = this.driver.collection<BusinessPartnerRecord>('business_partners');
    const bp = await col.findById(params.actor.tenantId, params.partnerId);
    if (!bp) throw new Error('Socio de Negocio no encontrado.');

    return col.updateWithVersion(
      {
        ...bp,
        frozenFromIso: params.frozenFromIso,
        frozenToIso: params.frozenToIso,
        updatedAtUtc: new Date().toISOString(),
      },
      bp.version
    );
  }

  async assertBpNotFrozen(
    tenantId: TenantId,
    partnerId: string,
    postingDateIso: string
  ): Promise<BusinessPartnerRecord> {
    const bp = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(tenantId, partnerId);
    if (!bp || !bp.active) {
      throw new Error(`Socio de Negocio '${partnerId}' inexistente o inactivo.`);
    }
    if (
      bp.frozenFromIso &&
      bp.frozenToIso &&
      bp.frozenFromIso <= postingDateIso &&
      postingDateIso <= bp.frozenToIso
    ) {
      throw new Error(
        `BP_FROZEN_ON_POSTING_DATE: Socio ${bp.code} (${bp.name}) congelado del ${bp.frozenFromIso} al ${bp.frozenToIso}.`
      );
    }
    return bp;
  }

  async setConsolidationParent(params: {
    actor: ErpActorContext;
    partnerId: string;
    consolidationParentId: string | null;
  }): Promise<BusinessPartnerRecord> {
    await this.assertAuthorized(params.actor, 'business_partner', 'update');
    const col = this.driver.collection<BusinessPartnerRecord>('business_partners');
    const all = await col.listByTenant(params.actor.tenantId);
    const byId = new Map(all.map((b) => [b.id, b]));
    const bp = byId.get(params.partnerId);
    if (!bp) throw new Error('Socio de Negocio no encontrado.');

    if (params.consolidationParentId) {
      if (params.consolidationParentId === params.partnerId) {
        throw new Error('BP_INVALID_CONSOLIDATION_HIERARCHY: Un socio no puede consolidar sobre sí mismo.');
      }
      // Recorrer ancestros para detectar ciclos y verificar máximo 1 nivel padre->hijo limpio
      let cursor: string | undefined = params.consolidationParentId;
      const visited = new Set<string>([params.partnerId]);
      while (cursor) {
        if (visited.has(cursor)) {
          throw new Error(
            'BP_INVALID_CONSOLIDATION_HIERARCHY: Ciclo o jerarquía inválida detectada en consolidación.'
          );
        }
        visited.add(cursor);
        const parent = byId.get(cursor);
        if (!parent) {
          throw new Error('BP_INVALID_CONSOLIDATION_HIERARCHY: Padre de consolidación inexistente.');
        }
        cursor = parent.consolidationParentId;
      }
    }

    return col.updateWithVersion(
      {
        ...bp,
        consolidationParentId: params.consolidationParentId ?? undefined,
        updatedAtUtc: new Date().toISOString(),
      },
      bp.version
    );
  }

  // --------------------------------------------------------------------------
  // 2. ACUERDOS GLOBALES (BLANKET AGREEMENTS - OBJTYPE 1250000025)
  // --------------------------------------------------------------------------

  async listBlanketAgreements(tenantId: TenantId): Promise<BlanketAgreementRecord[]> {
    return this.driver
      .collection<BlanketAgreementRecord>('bp_blanket_agreements')
      .listByTenant(tenantId);
  }

  async createBlanketAgreement(params: {
    actor: ErpActorContext;
    partnerId: string;
    agreementType: 'SALES' | 'PURCHASE';
    method: BlanketAgreementMethod;
    startDateIso: string;
    endDateIso: string;
    currency?: CurrencyCode;
    lines: {
      itemId?: string;
      description: string;
      plannedQty: number;
      unitPriceMinor: MinorUnitAmount;
      plannedAmountMinor?: MinorUnitAmount;
    }[];
    status?: BlanketAgreementStatus;
  }): Promise<BlanketAgreementRecord> {
    await this.assertAuthorized(params.actor, 'blanket_agreement', 'create');
    if (params.startDateIso > params.endDateIso) {
      throw new Error('Vigencia inválida en Acuerdo Global.');
    }
    const bp = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, params.partnerId);
    if (!bp) throw new Error('Socio de Negocio no encontrado.');

    const col = this.driver.collection<BlanketAgreementRecord>('bp_blanket_agreements');
    const existing = await col.listByTenant(params.actor.tenantId);
    const seq = existing.length + 1;

    const normalizedLines: BlanketAgreementLine[] = params.lines.map((l) => {
      assertSafeMinorAmount(l.unitPriceMinor, 'Precio unitario acuerdo');
      const plannedAmt = l.plannedAmountMinor ?? l.plannedQty * l.unitPriceMinor;
      return {
        itemId: l.itemId,
        description: l.description.trim(),
        plannedQty: l.plannedQty,
        consumedQty: 0,
        unitPriceMinor: l.unitPriceMinor,
        plannedAmountMinor: plannedAmt,
        consumedAmountMinor: 0,
      };
    });
    const plannedTotalMinor = normalizedLines.reduce((s, l) => s + l.plannedAmountMinor, 0);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('bpa'),
      tenantId: params.actor.tenantId,
      agreementNumber: `ACG-${params.startDateIso.slice(0, 4)}-${String(seq).padStart(5, '0')}`,
      sapObjType: SAP_OBJ_TYPE.BLANKET_AGREEMENT,
      partnerId: bp.id,
      partnerName: bp.name,
      agreementType: params.agreementType,
      method: params.method,
      startDateIso: params.startDateIso,
      endDateIso: params.endDateIso,
      currency: params.currency ?? 'PYG',
      plannedTotalMinor,
      consumedTotalMinor: 0,
      status: params.status ?? 'APPROVED',
      lines: normalizedLines,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async consumeBlanketAgreement(params: {
    actor: ErpActorContext;
    agreementId: string;
    postingDateIso: string;
    amountMinor: MinorUnitAmount;
    itemId?: string;
    quantity?: number;
  }): Promise<BlanketAgreementRecord> {
    await this.assertAuthorized(params.actor, 'blanket_agreement', 'update');
    assertSafeMinorAmount(params.amountMinor, 'Consumo acuerdo global');

    const col = this.driver.collection<BlanketAgreementRecord>('bp_blanket_agreements');
    const ag = await col.findById(params.actor.tenantId, params.agreementId);
    if (!ag) throw new Error('Acuerdo Global no encontrado.');
    if (ag.status !== 'APPROVED') {
      throw new Error(`El acuerdo ${ag.agreementNumber} está en estado ${ag.status}.`);
    }
    if (params.postingDateIso < ag.startDateIso || params.postingDateIso > ag.endDateIso) {
      throw new Error(
        `BP_BLANKET_AGREEMENT_EXCEEDED: Fecha ${params.postingDateIso} fuera de la vigencia ${ag.startDateIso}..${ag.endDateIso}.`
      );
    }
    if (ag.consumedTotalMinor + params.amountMinor > ag.plannedTotalMinor) {
      throw new Error(
        `BP_BLANKET_AGREEMENT_EXCEEDED: El consumo (${ag.consumedTotalMinor + params.amountMinor}) supera el monto comprometido (${ag.plannedTotalMinor}).`
      );
    }

    const qty = params.quantity ?? 0;
    const updatedLines = ag.lines.map((l, idx) => {
      if ((params.itemId && l.itemId === params.itemId) || (!params.itemId && idx === 0)) {
        if (ag.method === 'ITEMS' && qty > 0 && l.consumedQty + qty > l.plannedQty) {
          throw new Error(
            `BP_BLANKET_AGREEMENT_EXCEEDED: La cantidad acumulada supera la pactada (${l.plannedQty}).`
          );
        }
        return {
          ...l,
          consumedQty: l.consumedQty + qty,
          consumedAmountMinor: l.consumedAmountMinor + params.amountMinor,
        };
      }
      return l;
    });

    return col.updateWithVersion(
      {
        ...ag,
        consumedTotalMinor: ag.consumedTotalMinor + params.amountMinor,
        lines: updatedLines,
        updatedAtUtc: new Date().toISOString(),
      },
      ag.version
    );
  }

  // --------------------------------------------------------------------------
  // 3. RECONCILIACIÓN INTERNA, RECLAMACIONES (DUNNING) Y ANTIGÜEDAD (AGING)
  // --------------------------------------------------------------------------

  async listReconciliations(tenantId: TenantId): Promise<BpReconciliationRecord[]> {
    return this.driver
      .collection<BpReconciliationRecord>('bp_reconciliations')
      .listByTenant(tenantId);
  }

  async reconcileBusinessPartners(params: {
    actor: ErpActorContext;
    reconcileDateIso: string;
    partnerId: string;
    currency?: CurrencyCode;
    lines: BpReconciliationLine[];
    memo?: string;
  }): Promise<BpReconciliationRecord> {
    await this.assertAuthorized(params.actor, 'bp_reconciliation', 'post');
    if (params.lines.length < 2) {
      throw new Error('La reconciliación interna requiere al menos 2 documentos (Débito y Crédito).');
    }
    const sumDebit = params.lines.reduce((s, l) => s + l.debitAppliedMinor, 0);
    const sumCredit = params.lines.reduce((s, l) => s + l.creditAppliedMinor, 0);
    if (sumDebit <= 0 || sumDebit !== sumCredit) {
      throw new Error(
        `BP_RECONCILIATION_UNBALANCED: Total débitos (${sumDebit}) debe igualar total créditos (${sumCredit}).`
      );
    }

    const col = this.driver.collection<BpReconciliationRecord>('bp_reconciliations');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    const record = await col.insert({
      id: generateSecureId('recbp'),
      tenantId: params.actor.tenantId,
      reconciliationNumber: `RCN-${params.reconcileDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      reconcileDateIso: params.reconcileDateIso,
      partnerId: params.partnerId,
      currency: params.currency ?? 'PYG',
      totalReconciledMinor: sumDebit,
      lines: params.lines,
      memo: params.memo?.trim() || 'Reconciliación interna automática',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });

    await this.outbox.enqueue({
      tenantId: params.actor.tenantId,
      aggregateType: 'BP_RECONCILIATION',
      aggregateId: record.id,
      eventType: 'erp.bp.reconciled',
      payload: {
        reconciliationNumber: record.reconciliationNumber,
        partnerId: params.partnerId,
        totalReconciledMinor: sumDebit,
      },
    });
    return record;
  }

  async runDunningWizard(params: {
    actor: ErpActorContext;
    runDateIso: string;
    annualInterestRatePct: number;
    feePerLevelMinor?: MinorUnitAmount;
    currency?: CurrencyCode;
    postInterestEntry?: boolean;
    overdueItems?: {
      docId: string;
      docNumber: string;
      partnerId: string;
      partnerName: string;
      dueDateIso: string;
      openMinor: MinorUnitAmount;
    }[];
  }): Promise<DunningRunRecord> {
    await this.assertAuthorized(params.actor, 'dunning_wizard', 'post');
    const currency = params.currency ?? 'PYG';
    const fee = params.feePerLevelMinor ?? 0;

    interface ArDocLight {
      id: string;
      tenantId: string;
      docType: string;
      documentNumber: string;
      partnerId: string;
      partnerName: string;
      dueDateIso: string;
      openMinor: number;
      currency: string;
      status: string;
      version: number;
      createdAtUtc: string;
      updatedAtUtc: string;
      deletedAtUtc: string | null;
    }

    let source = params.overdueItems;
    if (!source) {
      const arDocs = await this.driver.collection<ArDocLight>('ar_documents').listByTenant(params.actor.tenantId);
      source = arDocs
        .filter(
          (d) =>
            (d.docType === 'AR_INVOICE' || d.docType === 'AR_RESERVE_INVOICE') &&
            d.status === 'OPEN' &&
            d.openMinor > 0 &&
            d.dueDateIso < params.runDateIso
        )
        .map((d) => ({
          docId: d.id,
          docNumber: d.documentNumber,
          partnerId: d.partnerId,
          partnerName: d.partnerName,
          dueDateIso: d.dueDateIso,
          openMinor: d.openMinor,
        }));
    }

    const notices: DunningNoticeItem[] = [];
    for (const item of source) {
      const daysOverdue = Math.max(0, daysBetween(item.dueDateIso, params.runDateIso));
      if (daysOverdue <= 0 || item.openMinor <= 0) continue;
      const dunningLevel: 1 | 2 | 3 | 4 =
        daysOverdue <= 30 ? 1 : daysOverdue <= 60 ? 2 : daysOverdue <= 90 ? 3 : 4;

      const interestMinor = ErpDecimal.fromMinorUnits(item.openMinor, currency, 8)
        .mul(params.annualInterestRatePct, 8)
        .div(100, 8)
        .mul(daysOverdue, 8)
        .div(365, 8)
        .toSafeMinorNumber(currency, 'HALF_UP');

      notices.push({
        docId: item.docId,
        docNumber: item.docNumber,
        partnerId: item.partnerId,
        partnerName: item.partnerName,
        dueDateIso: item.dueDateIso,
        daysOverdue,
        dunningLevel,
        principalOpenMinor: item.openMinor,
        interestMinor,
        feeMinor: fee,
        totalDueMinor: item.openMinor + interestMinor + fee,
      });
    }

    const totalInterestPostedMinor = notices.reduce((s, n) => s + n.interestMinor + n.feeMinor, 0);
    let interestJournalEntryId: string | undefined;

    if (params.postInterestEntry && totalInterestPostedMinor > 0) {
      await this.finance.ensureExtendedChartAccounts(params.actor);
      const firstPartnerId = notices[0].partnerId;
      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.runDateIso,
        sourceDocType: 'MANUAL',
        sourceDocId: generateSecureId('dun'),
        memo: `Intereses moratorios y cargos Dunning (${notices.length} avisos)`,
        lines: [
          {
            accountCode: '1.1.02',
            partnerId: firstPartnerId,
            debitMinor: totalInterestPostedMinor,
            creditMinor: 0,
            currency,
          },
          {
            accountCode: '4.2.02',
            debitMinor: 0,
            creditMinor: totalInterestPostedMinor,
            currency,
          },
        ],
      });
      interestJournalEntryId = je.id;
    }

    const col = this.driver.collection<DunningRunRecord>('bp_dunning_runs');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    const record = await col.insert({
      id: generateSecureId('dun'),
      tenantId: params.actor.tenantId,
      runNumber: `DUN-${params.runDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(4, '0')}`,
      runDateIso: params.runDateIso,
      currency,
      annualInterestRatePct: params.annualInterestRatePct,
      feePerLevelMinor: fee,
      totalInterestPostedMinor,
      notices,
      interestJournalEntryId,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'DUNNING_RUN',
      entityId: record.id,
      action: 'RUN_DUNNING_WIZARD',
      after: { noticesCount: notices.length, totalInterestPostedMinor },
    });

    return record;
  }

  async getBpAgingReport(params: {
    tenantId: TenantId;
    asOfDateIso: string;
    role: 'CUSTOMER' | 'SUPPLIER';
    currency?: CurrencyCode;
  }): Promise<BpAgingRow[]> {
    const currency = params.currency ?? 'PYG';
    interface DocLight {
      id: string;
      tenantId: string;
      docType: string;
      partnerId: string;
      partnerName: string;
      dueDateIso: string;
      openMinor: number;
      currency: string;
      status: string;
      version: number;
      createdAtUtc: string;
      updatedAtUtc: string;
      deletedAtUtc: string | null;
    }
    const table = params.role === 'CUSTOMER' ? 'ar_documents' : 'ap_documents';
    const docs = await this.driver.collection<DocLight>(table).listByTenant(params.tenantId);

    const byPartner = new Map<string, BpAgingRow>();
    for (const d of docs) {
      if (d.currency !== currency || d.openMinor <= 0 || d.status === 'VOIDED') continue;
      if (d.docType.includes('CREDIT_MEMO')) continue;

      const cur = byPartner.get(d.partnerId) ?? {
        partnerId: d.partnerId,
        partnerName: d.partnerName,
        currency,
        currentMinor: 0,
        days1To30Minor: 0,
        days31To60Minor: 0,
        days61To90Minor: 0,
        over90Minor: 0,
        totalOpenMinor: 0,
      };
      const overdue = daysBetween(d.dueDateIso, params.asOfDateIso);
      if (overdue <= 0) cur.currentMinor += d.openMinor;
      else if (overdue <= 30) cur.days1To30Minor += d.openMinor;
      else if (overdue <= 60) cur.days31To60Minor += d.openMinor;
      else if (overdue <= 90) cur.days61To90Minor += d.openMinor;
      else cur.over90Minor += d.openMinor;

      cur.totalOpenMinor += d.openMinor;
      byPartner.set(d.partnerId, cur);
    }

    return Array.from(byPartner.values()).sort((a, b) => b.totalOpenMinor - a.totalOpenMinor);
  }
}
