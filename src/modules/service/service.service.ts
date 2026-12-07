// ============================================================================
// SITTO ERP — MÓDULO 12: SERVICIO TÉCNICO, CONTRATOS Y SLA PAUSABLE (GATE 12)
// ============================================================================

import {
  AuditLedgerService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type TenantId,
} from '@/erp/kernel';
import { AccountingService, FinanceAdvancedService, type JournalEntryRecord } from '@/modules/accounting';
import type {
  ServiceCallRecord,
  ServiceCallStatus,
  ServiceContractCoverage,
  ServiceContractRecord,
  ServiceEquipmentCardRecord,
  ServiceExpenseInput,
} from './types';

export class ServiceDeskService {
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
    await this.modules.assertModuleEnabled(actor.tenantId, 'PROJECTS_TASKS');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'PROJECTS_TASKS',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización Servicio (${resource}:${action}).`);
    }
  }

  async createEquipmentCard(params: {
    actor: ErpActorContext;
    serialNumber: string;
    itemId: string;
    itemGroup?: string;
    partnerId: string;
    partnerName: string;
    warrantyStartDateIso: string;
    warrantyEndDateIso: string;
  }): Promise<ServiceEquipmentCardRecord> {
    await this.assertAuthorized(params.actor, 'service_equipment', 'create');
    const col = this.driver.collection<ServiceEquipmentCardRecord>('service_equipment_cards');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('eqp'),
      tenantId: params.actor.tenantId,
      equipmentCode: `EQ-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: 176,
      serialNumber: params.serialNumber.trim().toUpperCase(),
      itemId: params.itemId,
      itemGroup: params.itemGroup,
      partnerId: params.partnerId,
      partnerName: params.partnerName,
      warrantyStartDateIso: params.warrantyStartDateIso,
      warrantyEndDateIso: params.warrantyEndDateIso,
      status: 'ACTIVE',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async createServiceContract(params: {
    actor: ErpActorContext;
    coverageScope: ServiceContractCoverage;
    partnerId: string;
    serialNumber?: string;
    itemGroup?: string;
    startDateIso: string;
    endDateIso: string;
    responseSlaBusinessHours: number;
    resolutionSlaBusinessHours: number;
    partsCovered?: boolean;
    laborCovered?: boolean;
  }): Promise<ServiceContractRecord> {
    await this.assertAuthorized(params.actor, 'service_contract', 'create');
    const col = this.driver.collection<ServiceContractRecord>('service_contracts');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('svc'),
      tenantId: params.actor.tenantId,
      contractNumber: `CSV-${params.startDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(4, '0')}`,
      sapObjType: 190,
      coverageScope: params.coverageScope,
      partnerId: params.partnerId,
      serialNumber: params.serialNumber?.trim().toUpperCase(),
      itemGroup: params.itemGroup,
      startDateIso: params.startDateIso,
      endDateIso: params.endDateIso,
      responseSlaBusinessHours: params.responseSlaBusinessHours,
      resolutionSlaBusinessHours: params.resolutionSlaBusinessHours,
      partsCovered: params.partsCovered ?? true,
      laborCovered: params.laborCovered ?? true,
      status: 'APPROVED',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async resolveServiceContract(params: {
    tenantId: TenantId;
    partnerId: string;
    asOfDateIso: string;
    serialNumber?: string;
    itemGroup?: string;
  }): Promise<ServiceContractRecord | null> {
    const contracts = await this.driver
      .collection<ServiceContractRecord>('service_contracts')
      .listByTenant(params.tenantId);

    const active = contracts.filter(
      (c) =>
        c.status === 'APPROVED' &&
        c.partnerId === params.partnerId &&
        c.startDateIso <= params.asOfDateIso &&
        params.asOfDateIso <= c.endDateIso
    );
    const serial = params.serialNumber?.trim().toUpperCase();
    return (
      active.find((c) => c.coverageScope === 'SERIAL_NUMBER' && serial && c.serialNumber === serial) ??
      active.find((c) => c.coverageScope === 'ITEM_GROUP' && params.itemGroup && c.itemGroup === params.itemGroup) ??
      active.find((c) => c.coverageScope === 'CUSTOMER') ??
      null
    );
  }

  async listServiceCalls(tenantId: TenantId): Promise<ServiceCallRecord[]> {
    return this.driver.collection<ServiceCallRecord>('service_calls').listByTenant(tenantId);
  }

  async createServiceCall(params: {
    actor: ErpActorContext;
    partnerId: string;
    partnerName: string;
    serialNumber?: string;
    itemGroup?: string;
    queueCode: string;
    subject: string;
    priority?: ServiceCallRecord['priority'];
    openedAtIso?: string;
  }): Promise<ServiceCallRecord> {
    await this.assertAuthorized(params.actor, 'service_call', 'create');
    const openedAtIso = params.openedAtIso ?? new Date().toISOString();
    const asOfDate = openedAtIso.slice(0, 10);

    const contract = await this.resolveServiceContract({
      tenantId: params.actor.tenantId,
      partnerId: params.partnerId,
      asOfDateIso: asOfDate,
      serialNumber: params.serialNumber,
      itemGroup: params.itemGroup,
    });

    const col = this.driver.collection<ServiceCallRecord>('service_calls');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('cal'),
      tenantId: params.actor.tenantId,
      callNumber: `TKT-${asOfDate.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: 191,
      partnerId: params.partnerId,
      partnerName: params.partnerName,
      serialNumber: params.serialNumber?.trim().toUpperCase(),
      resolvedContractId: contract?.id,
      queueCode: params.queueCode.trim().toUpperCase(),
      subject: params.subject.trim(),
      priority: params.priority ?? 'MEDIUM',
      status: 'OPEN',
      openedAtIso,
      lastActiveTimestampMs: Date.parse(openedAtIso),
      elapsedActiveMinutes: 0,
      slaResolutionTargetHours: contract?.resolutionSlaBusinessHours ?? 24,
      slaBreached: false,
      totalExpenseMinor: 0,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async updateServiceCallStatus(params: {
    actor: ErpActorContext;
    callId: string;
    nextStatus: ServiceCallStatus;
    eventTimestampIso: string;
    resolutionSummary?: string;
  }): Promise<ServiceCallRecord> {
    await this.assertAuthorized(params.actor, 'service_call', 'update');
    const col = this.driver.collection<ServiceCallRecord>('service_calls');
    const call = await col.findById(params.actor.tenantId, params.callId);
    if (!call) throw new Error('Llamada de Servicio no encontrada.');

    if (
      params.nextStatus === 'CLOSED' &&
      (!params.resolutionSummary || params.resolutionSummary.trim().length < 4)
    ) {
      throw new Error(
        'SVC_RESOLUTION_REQUIRED: Debe detallar la resolución técnica antes de cerrar la llamada de servicio.'
      );
    }

    const eventMs = Date.parse(params.eventTimestampIso);
    let elapsed = call.elapsedActiveMinutes;
    // El reloj SLA solo corre cuando NO estuvo pausado en ON_HOLD
    if (call.status !== 'ON_HOLD' && call.status !== 'CLOSED' && eventMs > call.lastActiveTimestampMs) {
      elapsed += Math.round((eventMs - call.lastActiveTimestampMs) / 60_000);
    }
    const slaBreached = elapsed > call.slaResolutionTargetHours * 60;

    return col.updateWithVersion(
      {
        ...call,
        status: params.nextStatus,
        lastActiveTimestampMs: eventMs,
        elapsedActiveMinutes: elapsed,
        slaBreached,
        resolutionSummary: params.resolutionSummary?.trim() || call.resolutionSummary,
        updatedAtUtc: new Date().toISOString(),
      },
      call.version
    );
  }

  async assertQueueCanBeDeleted(tenantId: TenantId, queueCode: string): Promise<void> {
    const calls = await this.listServiceCalls(tenantId);
    const codeNorm = queueCode.trim().toUpperCase();
    if (calls.some((c) => c.queueCode === codeNorm && c.status !== 'CLOSED')) {
      throw new Error(
        `SVC_QUEUE_HAS_OPEN_CALLS: La cola '${codeNorm}' aún posee tickets de servicio abiertos.`
      );
    }
  }

  async postServiceCallExpense(params: {
    actor: ErpActorContext;
    input: ServiceExpenseInput;
  }): Promise<{ call: ServiceCallRecord; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'service_call', 'post');
    assertSafeMinorAmount(params.input.amountMinor, 'Costo servicio técnico');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<ServiceCallRecord>('service_calls');
    return this.driver.runInTransaction(async () => {
      const call = await col.findById(params.actor.tenantId, params.input.callId);
      if (!call) throw new Error('Llamada de Servicio no encontrada.');

      const currency = params.input.currency ?? 'PYG';
      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.input.postingDateIso,
        sourceDocType: 'SVC_EXPENSE',
        sourceDocId: call.id,
        memo: `Gasto Servicio ${call.callNumber}: ${params.input.memo}`,
        lines: [
          { accountCode: '5.2.07', debitMinor: params.input.amountMinor, creditMinor: 0, currency },
          { accountCode: '1.1.01', debitMinor: 0, creditMinor: params.input.amountMinor, currency },
        ],
      });

      const updated = await col.updateWithVersion(
        {
          ...call,
          totalExpenseMinor: call.totalExpenseMinor + params.input.amountMinor,
          updatedAtUtc: new Date().toISOString(),
        },
        call.version
      );

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'SERVICE_CALL',
        aggregateId: updated.id,
        eventType: 'erp.service.expense_posted',
        payload: { callNumber: updated.callNumber, amountMinor: params.input.amountMinor },
      });

      return { call: updated, journalEntry: je };
    });
  }
}
