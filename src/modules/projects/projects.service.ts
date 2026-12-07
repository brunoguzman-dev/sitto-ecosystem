// ============================================================================
// SITTO ERP — MÓDULO 14: SERVICIO PROYECTOS WBS, EVM Y NIIF 15 (GATE 14)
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
import { AccountingService, FinanceAdvancedService, type JournalEntryRecord } from '@/modules/accounting';
import type {
  ProjectBillableItem,
  ProjectEvmReport,
  WbsProjectRecord,
  WbsStage,
} from './types';

export class ProjectsService {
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
      throw new Error(auth.reason ?? `Sin autorización Proyectos WBS (${resource}:${action}).`);
    }
  }

  private assertStageDagAcyclic(stages: WbsStage[]): void {
    const map = new Map(stages.map((s) => [s.stageId, s]));
    const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done

    const visit = (id: string) => {
      const cur = state.get(id) ?? 0;
      if (cur === 1) {
        throw new Error(
          `PRJ_CIRCULAR_STAGE_DEPENDENCY: Dependencia circular detectada involucrando etapa '${id}'.`
        );
      }
      if (cur === 2) return;
      state.set(id, 1);
      const st = map.get(id);
      if (st) {
        for (const dep of st.dependsOnStageIds) {
          visit(dep);
        }
      }
      state.set(id, 2);
    };

    for (const s of stages) {
      visit(s.stageId);
    }
  }

  async listWbsProjects(tenantId: TenantId): Promise<WbsProjectRecord[]> {
    return this.driver.collection<WbsProjectRecord>('wbs_projects').listByTenant(tenantId);
  }

  async createWbsProject(params: {
    actor: ErpActorContext;
    projectCode: string;
    name: string;
    parentProjectId?: string;
    partnerId?: string;
    currency?: CurrencyCode;
    contractValueMinor: MinorUnitAmount;
    budgetedTotalCostMinor: MinorUnitAmount;
    stages?: WbsStage[];
    billableItems?: Omit<ProjectBillableItem, 'billed'>[];
  }): Promise<WbsProjectRecord> {
    await this.assertAuthorized(params.actor, 'wbs_project', 'create');
    assertSafeMinorAmount(params.contractValueMinor, 'Valor contrato proyecto');
    assertSafeMinorAmount(params.budgetedTotalCostMinor, 'Costo presupuestado proyecto');

    const col = this.driver.collection<WbsProjectRecord>('wbs_projects');
    const all = await col.listByTenant(params.actor.tenantId);
    const codeNorm = params.projectCode.trim().toUpperCase();
    if (all.some((p) => p.projectCode === codeNorm)) {
      throw new Error(`El código de proyecto '${codeNorm}' ya existe.`);
    }

    let depthLevel = 1;
    if (params.parentProjectId) {
      const byId = new Map(all.map((p) => [p.id, p]));
      let curId: string | undefined = params.parentProjectId;
      const visited = new Set<string>();
      while (curId) {
        if (visited.has(curId)) {
          throw new Error('PRJ_HIERARCHY_CYCLE_OR_DEPTH_EXCEEDED: Ciclo detectado en jerarquía WBS.');
        }
        visited.add(curId);
        const parent = byId.get(curId);
        if (!parent) {
          throw new Error('Proyecto padre WBS no encontrado.');
        }
        depthLevel += 1;
        curId = parent.parentProjectId;
      }
      if (depthLevel > 5) {
        throw new Error(
          `PRJ_HIERARCHY_CYCLE_OR_DEPTH_EXCEEDED: Profundidad WBS (${depthLevel}) supera el máximo permitido de 5 niveles.`
        );
      }
    }

    const stages = params.stages ?? [];
    this.assertStageDagAcyclic(stages);

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('wbs'),
      tenantId: params.actor.tenantId,
      projectCode: codeNorm,
      sapObjType: SAP_OBJ_TYPE.PROJECT,
      name: params.name.trim(),
      parentProjectId: params.parentProjectId,
      depthLevel,
      partnerId: params.partnerId,
      currency: params.currency ?? 'PYG',
      contractValueMinor: params.contractValueMinor,
      budgetedTotalCostMinor: params.budgetedTotalCostMinor,
      actualCostMinor: 0,
      recognizedRevenueMinor: 0,
      percentComplete: 0,
      stages,
      billableItems: (params.billableItems ?? []).map((b) => ({ ...b, billed: false })),
      status: 'ACTIVE',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async addProjectStages(params: {
    actor: ErpActorContext;
    projectId: string;
    stages: WbsStage[];
  }): Promise<WbsProjectRecord> {
    await this.assertAuthorized(params.actor, 'wbs_project', 'update');
    const col = this.driver.collection<WbsProjectRecord>('wbs_projects');
    const prj = await col.findById(params.actor.tenantId, params.projectId);
    if (!prj) throw new Error('Proyecto WBS no encontrado.');

    const merged = [...prj.stages, ...params.stages];
    this.assertStageDagAcyclic(merged);

    return col.updateWithVersion(
      { ...prj, stages: merged, updatedAtUtc: new Date().toISOString() },
      prj.version
    );
  }

  async recordProjectCostAndProgress(params: {
    actor: ErpActorContext;
    projectId: string;
    additionalCostMinor: MinorUnitAmount;
    percentComplete?: number;
  }): Promise<WbsProjectRecord> {
    await this.assertAuthorized(params.actor, 'wbs_project', 'update');
    assertSafeMinorAmount(params.additionalCostMinor, 'Costo imputado a proyecto');

    const col = this.driver.collection<WbsProjectRecord>('wbs_projects');
    const prj = await col.findById(params.actor.tenantId, params.projectId);
    if (!prj) throw new Error('Proyecto WBS no encontrado.');

    const nextCost = prj.actualCostMinor + params.additionalCostMinor;
    const computedPct =
      params.percentComplete ??
      (prj.budgetedTotalCostMinor > 0
        ? Math.min(100, Number(((nextCost / prj.budgetedTotalCostMinor) * 100).toFixed(2)))
        : 0);

    return col.updateWithVersion(
      {
        ...prj,
        actualCostMinor: nextCost,
        percentComplete: computedPct,
        updatedAtUtc: new Date().toISOString(),
      },
      prj.version
    );
  }

  async recognizeRevenueNiif15(params: {
    actor: ErpActorContext;
    projectId: string;
    postingDateIso: string;
  }): Promise<{
    project: WbsProjectRecord;
    incrementalRevenueMinor: number;
    journalEntry: JournalEntryRecord | null;
  }> {
    await this.assertAuthorized(params.actor, 'niif15_revenue', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<WbsProjectRecord>('wbs_projects');
    return this.driver.runInTransaction(async () => {
      const prj = await col.findById(params.actor.tenantId, params.projectId);
      if (!prj) throw new Error('Proyecto WBS no encontrado.');

      const pocRatio =
        prj.budgetedTotalCostMinor > 0
          ? Math.min(1, prj.actualCostMinor / prj.budgetedTotalCostMinor)
          : prj.percentComplete / 100;

      const cumulativeTarget = ErpDecimal.fromMinorUnits(prj.contractValueMinor, prj.currency, 8)
        .mul(pocRatio.toFixed(6), 8)
        .toSafeMinorNumber(prj.currency, 'HALF_UP');

      const delta = Math.max(0, cumulativeTarget - prj.recognizedRevenueMinor);
      if (delta === 0) {
        return { project: prj, incrementalRevenueMinor: 0, journalEntry: null };
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'NIIF15_POC',
        sourceDocId: prj.id,
        memo: `Reconocimiento de Ingresos NIIF 15 (${(pocRatio * 100).toFixed(1)}%) — ${prj.projectCode}`,
        lines: [
          {
            accountCode: '1.1.07',
            debitMinor: delta,
            creditMinor: 0,
            currency: prj.currency,
            memo: `Activo contractual NIIF 15 ${prj.projectCode}`,
          },
          {
            accountCode: '4.1.01',
            debitMinor: 0,
            creditMinor: delta,
            currency: prj.currency,
            memo: `Ingreso devengado por avance PoC ${prj.projectCode}`,
          },
        ],
      });

      const updated = await col.updateWithVersion(
        {
          ...prj,
          recognizedRevenueMinor: prj.recognizedRevenueMinor + delta,
          updatedAtUtc: new Date().toISOString(),
        },
        prj.version
      );

      return { project: updated, incrementalRevenueMinor: delta, journalEntry: je };
    });
  }

  async billProjectItems(params: {
    actor: ErpActorContext;
    projectId: string;
    itemIds: string[];
    postingDateIso: string;
  }): Promise<{ project: WbsProjectRecord; billedTotalMinor: number; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'project_billing', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<WbsProjectRecord>('wbs_projects');
    return this.driver.runInTransaction(async () => {
      const prj = await col.findById(params.actor.tenantId, params.projectId);
      if (!prj) throw new Error('Proyecto WBS no encontrado.');

      const targetSet = new Set(params.itemIds);
      let totalToBill = 0;
      const updatedItems = prj.billableItems.map((it) => {
        if (!targetSet.has(it.itemId)) return it;
        if (it.billed) {
          throw new Error(
            `PRJ_ITEM_ALREADY_BILLED: El ítem facturable '${it.itemId}' (${it.description}) ya fue facturado.`
          );
        }
        totalToBill += it.amountMinor;
        return { ...it, billed: true };
      });

      if (totalToBill <= 0) {
        throw new Error('Seleccione al menos un hito/ítem pendiente de facturar.');
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'AR_INV',
        sourceDocId: prj.id,
        memo: `Facturación Proyecto ${prj.projectCode} (${params.itemIds.length} ítem/s)`,
        lines: [
          { accountCode: '1.1.02', partnerId: prj.partnerId, debitMinor: totalToBill, creditMinor: 0, currency: prj.currency },
          { accountCode: '4.1.01', partnerId: prj.partnerId, debitMinor: 0, creditMinor: totalToBill, currency: prj.currency },
        ],
        isSalesDocument: true,
      });

      const updated = await col.updateWithVersion(
        {
          ...prj,
          billableItems: updatedItems,
          updatedAtUtc: new Date().toISOString(),
        },
        prj.version
      );

      return { project: updated, billedTotalMinor: totalToBill, journalEntry: je };
    });
  }

  async closeWbsProject(params: {
    actor: ErpActorContext;
    projectId: string;
  }): Promise<WbsProjectRecord> {
    await this.assertAuthorized(params.actor, 'wbs_project', 'update');
    const col = this.driver.collection<WbsProjectRecord>('wbs_projects');
    const all = await col.listByTenant(params.actor.tenantId);
    const prj = all.find((p) => p.id === params.projectId);
    if (!prj) throw new Error('Proyecto WBS no encontrado.');

    if (all.some((sub) => sub.parentProjectId === prj.id && sub.status !== 'CLOSED')) {
      throw new Error(
        'PRJ_OPEN_SUBITEMS_EXIST: Existen subproyectos abiertos que deben cerrarse primero.'
      );
    }
    if (prj.billableItems.some((b) => !b.billed)) {
      throw new Error(
        'PRJ_OPEN_SUBITEMS_EXIST: Existen hitos facturables pendientes antes de cerrar el proyecto.'
      );
    }

    return col.updateWithVersion(
      { ...prj, status: 'CLOSED', updatedAtUtc: new Date().toISOString() },
      prj.version
    );
  }

  computeProjectEvm(prj: WbsProjectRecord, plannedPercentAtDate = 50): ProjectEvmReport {
    const pv = Math.round((prj.budgetedTotalCostMinor * plannedPercentAtDate) / 100);
    const ev = Math.round((prj.budgetedTotalCostMinor * prj.percentComplete) / 100);
    const ac = prj.actualCostMinor;
    const cpi = ac > 0 ? Number((ev / ac).toFixed(3)) : 1;
    const spi = pv > 0 ? Number((ev / pv).toFixed(3)) : 1;
    const eac = cpi > 0 ? Math.round(prj.budgetedTotalCostMinor / cpi) : prj.budgetedTotalCostMinor;
    return {
      projectId: prj.id,
      projectCode: prj.projectCode,
      plannedValueMinor: pv,
      earnedValueMinor: ev,
      actualCostMinor: ac,
      cpi,
      spi,
      estimateAtCompletionMinor: eac,
      projectedMarginMinor: prj.contractValueMinor - eac,
    };
  }
}
