// ============================================================================
// SITTO ERP — SERVICIO UNIFICADO M09 RECURSOS, M10 PRODUCCIÓN Y M11 MRP
// ============================================================================

import {
  AuditLedgerService,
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
import { InventoryService, type StockBalanceRecord } from '@/modules/inventory';
import type { ItemMasterRecord } from '@/modules/mdm';
import type {
  BomComponentLine,
  MrpItemParamInput,
  MrpRecommendationRecord,
  MrpScenarioRecord,
  ProductionBomRecord,
  ProductionOrderRecord,
  ProductionResourceRecord,
  ResourceDailyCapacityRecord,
  ResourceType,
} from './types';

function addDaysIso(dateIso: string, deltaDays: number): string {
  const dt = new Date(`${dateIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export class ManufacturingService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;
  private readonly inventory: InventoryService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
    this.inventory = new InventoryService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'INVENTORY_LOGISTICS');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'INVENTORY_LOGISTICS',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización Manufactura (${resource}:${action}).`);
    }
  }

  // --------------------------------------------------------------------------
  // M09: MAESTRO DE RECURSOS Y CAPACIDAD DIARIA (OBJTYPE 290)
  // --------------------------------------------------------------------------

  async listResources(tenantId: TenantId): Promise<ProductionResourceRecord[]> {
    return this.driver
      .collection<ProductionResourceRecord>('production_resources')
      .listByTenant(tenantId);
  }

  async createResource(params: {
    actor: ErpActorContext;
    resourceCode: string;
    name: string;
    resourceType: ResourceType;
    linkedEmployeeId?: string;
    linkedFixedAssetId?: string;
    unitOfMeasure?: string;
    standardCostPerUnitMinor: MinorUnitAmount;
    costComponents?: { name: string; amountMinor: MinorUnitAmount }[];
    currency?: CurrencyCode;
  }): Promise<ProductionResourceRecord> {
    await this.assertAuthorized(params.actor, 'production_resource', 'create');
    assertSafeMinorAmount(params.standardCostPerUnitMinor, 'Costo estándar recurso');

    if (params.resourceType === 'MACHINE' && params.linkedEmployeeId) {
      throw new Error(
        'RSC_INVALID_LINK_FOR_TYPE: Un recurso MACHINE no puede vincularse a un empleado (solo a Activo Fijo).'
      );
    }
    if (params.resourceType === 'LABOR' && params.linkedFixedAssetId) {
      throw new Error(
        'RSC_INVALID_LINK_FOR_TYPE: Un recurso LABOR no puede vincularse a un Activo Fijo.'
      );
    }

    const nowUtc = new Date().toISOString();
    return this.driver.collection<ProductionResourceRecord>('production_resources').insert({
      id: generateSecureId('rsc'),
      tenantId: params.actor.tenantId,
      resourceCode: params.resourceCode.trim().toUpperCase(),
      sapObjType: SAP_OBJ_TYPE.RESOURCE,
      name: params.name.trim(),
      resourceType: params.resourceType,
      linkedEmployeeId: params.linkedEmployeeId,
      linkedFixedAssetId: params.linkedFixedAssetId,
      unitOfMeasure: params.unitOfMeasure ?? 'HORA',
      standardCostPerUnitMinor: params.standardCostPerUnitMinor,
      costComponents: params.costComponents ?? [
        { name: 'Tarifa Base Operativa', amountMinor: params.standardCostPerUnitMinor },
      ],
      currency: params.currency ?? 'PYG',
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async setDailyInternalCapacity(params: {
    actor: ErpActorContext;
    resourceId: string;
    dateIso: string;
    capacityUnits: number;
  }): Promise<ResourceDailyCapacityRecord> {
    await this.assertAuthorized(params.actor, 'resource_capacity', 'create');
    if (params.capacityUnits < 0) throw new Error('La capacidad diaria debe ser >= 0.');
    const col = this.driver.collection<ResourceDailyCapacityRecord>('resource_capacities');
    const all = await col.listByTenant(params.actor.tenantId);
    const existing = all.find(
      (c) => c.resourceId === params.resourceId && c.dateIso === params.dateIso
    );
    const nowUtc = new Date().toISOString();
    if (existing) {
      return col.updateWithVersion(
        { ...existing, capacityUnits: params.capacityUnits, updatedAtUtc: nowUtc },
        existing.version
      );
    }
    return col.insert({
      id: generateSecureId('rcap'),
      tenantId: params.actor.tenantId,
      resourceId: params.resourceId,
      dateIso: params.dateIso,
      capacityUnits: params.capacityUnits,
      committedUnits: 0,
      consumedUnits: 0,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async commitResourceCapacity(params: {
    actor: ErpActorContext;
    resourceId: string;
    dateIso: string;
    unitsToCommit: number;
  }): Promise<ResourceDailyCapacityRecord> {
    await this.assertAuthorized(params.actor, 'resource_capacity', 'update');
    const col = this.driver.collection<ResourceDailyCapacityRecord>('resource_capacities');
    const all = await col.listByTenant(params.actor.tenantId);
    const cap = all.find(
      (c) => c.resourceId === params.resourceId && c.dateIso === params.dateIso
    );
    if (!cap) {
      throw new Error(
        `RSC_CAPACITY_OVERLOAD: Sin capacidad definida para el recurso '${params.resourceId}' el ${params.dateIso}.`
      );
    }
    if (cap.committedUnits + params.unitsToCommit > cap.capacityUnits) {
      throw new Error(
        `RSC_CAPACITY_OVERLOAD: Comprometido (${cap.committedUnits + params.unitsToCommit}) supera capacidad (${cap.capacityUnits}).`
      );
    }
    return col.updateWithVersion(
      {
        ...cap,
        committedUnits: cap.committedUnits + params.unitsToCommit,
        updatedAtUtc: new Date().toISOString(),
      },
      cap.version
    );
  }

  // --------------------------------------------------------------------------
  // M10: LISTAS DE MATERIALES (BOM 66) Y ÓRDENES DE FABRICACIÓN (202)
  // --------------------------------------------------------------------------

  async listBoms(tenantId: TenantId): Promise<ProductionBomRecord[]> {
    return this.driver.collection<ProductionBomRecord>('production_boms').listByTenant(tenantId);
  }

  async listProductionOrders(tenantId: TenantId): Promise<ProductionOrderRecord[]> {
    return this.driver
      .collection<ProductionOrderRecord>('production_orders')
      .listByTenant(tenantId);
  }

  private assertNoBomCycle(
    parentItemId: string,
    lines: { lineType: 'ITEM' | 'RESOURCE'; refId: string }[],
    existingBoms: ProductionBomRecord[]
  ): void {
    const adj = new Map<string, string[]>();
    for (const b of existingBoms) {
      adj.set(
        b.parentItemId,
        b.lines.filter((l) => l.lineType === 'ITEM').map((l) => l.refId)
      );
    }
    adj.set(
      parentItemId,
      lines.filter((l) => l.lineType === 'ITEM').map((l) => l.refId)
    );

    const visiting = new Set<string>();
    const visited = new Set<string>();

    const dfs = (node: string) => {
      if (visiting.has(node)) {
        throw new Error(
          `PROD_CIRCULAR_BOM_DETECTED: Referencia circular en Lista de Materiales involucrando ítem '${node}'.`
        );
      }
      if (visited.has(node)) return;
      visiting.add(node);
      for (const child of adj.get(node) ?? []) {
        dfs(child);
      }
      visiting.delete(node);
      visited.add(node);
    };

    dfs(parentItemId);
  }

  async createBom(params: {
    actor: ErpActorContext;
    bomCode: string;
    parentItemId: string;
    warehouseId: string;
    bomType?: ProductionBomRecord['bomType'];
    currency?: CurrencyCode;
    lines: Omit<BomComponentLine, 'lineNo' | 'code' | 'name' | 'standardUnitCostMinor'>[];
  }): Promise<ProductionBomRecord> {
    await this.assertAuthorized(params.actor, 'bom', 'create');
    const col = this.driver.collection<ProductionBomRecord>('production_boms');
    const existingBoms = await col.listByTenant(params.actor.tenantId);

    const parentItem = await this.driver
      .collection<ItemMasterRecord>('items')
      .findById(params.actor.tenantId, params.parentItemId);
    if (!parentItem) throw new Error('Artículo padre de BOM no encontrado.');

    this.assertNoBomCycle(params.parentItemId, params.lines, existingBoms);

    const resolvedLines: BomComponentLine[] = [];
    let rolledUp = 0;

    for (let i = 0; i < params.lines.length; i += 1) {
      const l = params.lines[i];
      if (l.lineType === 'ITEM') {
        const comp = await this.driver
          .collection<ItemMasterRecord>('items')
          .findById(params.actor.tenantId, l.refId);
        if (!comp) throw new Error(`Componente BOM '${l.refId}' no encontrado.`);
        const cost = comp.standardCostMinor;
        rolledUp += Math.round(cost * l.quantityPerParent);
        resolvedLines.push({
          lineNo: i + 1,
          lineType: 'ITEM',
          refId: comp.id,
          code: comp.sku,
          name: comp.name,
          warehouseId: l.warehouseId ?? params.warehouseId,
          quantityPerParent: l.quantityPerParent,
          issueMethod: l.issueMethod,
          standardUnitCostMinor: cost,
        });
      } else {
        const rsc = await this.driver
          .collection<ProductionResourceRecord>('production_resources')
          .findById(params.actor.tenantId, l.refId);
        if (!rsc) throw new Error(`Recurso BOM '${l.refId}' no encontrado.`);
        rolledUp += Math.round(rsc.standardCostPerUnitMinor * l.quantityPerParent);
        resolvedLines.push({
          lineNo: i + 1,
          lineType: 'RESOURCE',
          refId: rsc.id,
          code: rsc.resourceCode,
          name: rsc.name,
          quantityPerParent: l.quantityPerParent,
          issueMethod: l.issueMethod,
          standardUnitCostMinor: rsc.standardCostPerUnitMinor,
        });
      }
    }

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('bom'),
      tenantId: params.actor.tenantId,
      bomCode: params.bomCode.trim().toUpperCase(),
      sapObjType: SAP_OBJ_TYPE.BILL_OF_MATERIALS,
      parentItemId: parentItem.id,
      parentSku: parentItem.sku,
      bomType: params.bomType ?? 'PRODUCTION',
      warehouseId: params.warehouseId,
      currency: params.currency ?? 'PYG',
      rolledUpUnitCostMinor: rolledUp,
      lines: resolvedLines,
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async createProductionOrder(params: {
    actor: ErpActorContext;
    bomId: string;
    plannedQty: number;
    startDateIso: string;
    dueDateIso: string;
    releaseImmediately?: boolean;
  }): Promise<ProductionOrderRecord> {
    await this.assertAuthorized(params.actor, 'production_order', 'create');
    const bom = await this.driver
      .collection<ProductionBomRecord>('production_boms')
      .findById(params.actor.tenantId, params.bomId);
    if (!bom) throw new Error('Lista de Materiales (BOM) no encontrada.');

    const col = this.driver.collection<ProductionOrderRecord>('production_orders');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('prd'),
      tenantId: params.actor.tenantId,
      orderNumber: `OF-${params.startDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: SAP_OBJ_TYPE.PRODUCTION_ORDER,
      bomId: bom.id,
      parentItemId: bom.parentItemId,
      parentSku: bom.parentSku,
      warehouseId: bom.warehouseId,
      currency: bom.currency,
      plannedQty: params.plannedQty,
      completedQty: 0,
      startDateIso: params.startDateIso,
      dueDateIso: params.dueDateIso,
      totalIssuedMinor: 0,
      totalReceivedMinor: 0,
      wipVarianceMinor: 0,
      status: params.releaseImmediately ? 'RELEASED' : 'PLANNED',
      journalEntryIds: [],
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async cancelProductionOrder(params: {
    actor: ErpActorContext;
    orderId: string;
  }): Promise<ProductionOrderRecord> {
    await this.assertAuthorized(params.actor, 'production_order', 'update');
    const col = this.driver.collection<ProductionOrderRecord>('production_orders');
    const po = await col.findById(params.actor.tenantId, params.orderId);
    if (!po) throw new Error('Orden de Fabricación no encontrada.');
    if (po.totalIssuedMinor > 0 || po.completedQty > 0) {
      throw new Error(
        `PROD_CANNOT_CANCEL_WITH_TRANSACTIONS: La OF ${po.orderNumber} ya tiene emisiones/recibos de producción registrados.`
      );
    }
    return col.updateWithVersion(
      { ...po, status: 'CANCELED', updatedAtUtc: new Date().toISOString() },
      po.version
    );
  }

  async issueForProduction(params: {
    actor: ErpActorContext;
    orderId: string;
    postingDateIso: string;
    unitsToIssue?: number;
  }): Promise<ProductionOrderRecord> {
    await this.assertAuthorized(params.actor, 'production_issue', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<ProductionOrderRecord>('production_orders');
    return this.driver.runInTransaction(async () => {
      const order = await col.findById(params.actor.tenantId, params.orderId);
      if (!order) throw new Error('Orden de Fabricación no encontrada.');
      if (order.status !== 'RELEASED') {
        throw new Error(`La OF ${order.orderNumber} debe estar en estado RELEASED para emitir componentes.`);
      }
      const bom = await this.driver
        .collection<ProductionBomRecord>('production_boms')
        .findById(params.actor.tenantId, order.bomId);
      if (!bom) throw new Error('BOM asociada no encontrada.');

      const units = params.unitsToIssue ?? order.plannedQty;
      let matCostTotal = 0;
      let rscCostTotal = 0;

      for (const l of bom.lines) {
        const reqQty = Math.round(l.quantityPerParent * units);
        if (reqQty <= 0) continue;
        if (l.lineType === 'ITEM') {
          const wh = l.warehouseId ?? order.warehouseId;
          const { movement } = await this.inventory.postIssue({
            actor: params.actor,
            itemId: l.refId,
            warehouseId: wh,
            quantity: reqQty,
            referenceDocType: 'MANUAL',
            referenceDocId: order.id,
            memo: `Emisión producción ${order.orderNumber}`,
          });
          matCostTotal += movement.totalValueMinor;
        } else {
          rscCostTotal += reqQty * l.standardUnitCostMinor;
        }
      }

      const totalWipAdd = matCostTotal + rscCostTotal;
      if (totalWipAdd <= 0) return order;

      const jeLines = [
        {
          accountCode: '1.1.06',
          debitMinor: totalWipAdd,
          creditMinor: 0,
          currency: order.currency,
          memo: `Carga WIP ${order.orderNumber}`,
        },
      ];
      if (matCostTotal > 0) {
        jeLines.push({
          accountCode: '1.1.03',
          debitMinor: 0,
          creditMinor: matCostTotal,
          currency: order.currency,
          memo: `Salida materiales a WIP ${order.orderNumber}`,
        });
      }
      if (rscCostTotal > 0) {
        jeLines.push({
          accountCode: '5.2.01',
          debitMinor: 0,
          creditMinor: rscCostTotal,
          currency: order.currency,
          memo: `Absorción costo recursos ${order.orderNumber}`,
        });
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'PROD_ISSUE',
        sourceDocId: order.id,
        memo: `Emisión para Producción ${order.orderNumber}`,
        lines: jeLines,
      });

      return col.updateWithVersion(
        {
          ...order,
          totalIssuedMinor: order.totalIssuedMinor + totalWipAdd,
          journalEntryIds: [...order.journalEntryIds, je.id],
          updatedAtUtc: new Date().toISOString(),
        },
        order.version
      );
    });
  }

  async receiptFromProduction(params: {
    actor: ErpActorContext;
    orderId: string;
    postingDateIso: string;
    completedQty: number;
    unitCostOverrideMinor?: MinorUnitAmount;
  }): Promise<ProductionOrderRecord> {
    await this.assertAuthorized(params.actor, 'production_receipt', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<ProductionOrderRecord>('production_orders');
    return this.driver.runInTransaction(async () => {
      const order = await col.findById(params.actor.tenantId, params.orderId);
      if (!order) throw new Error('Orden de Fabricación no encontrada.');
      if (order.status !== 'RELEASED') {
        throw new Error(`La OF ${order.orderNumber} debe estar RELEASED.`);
      }

      const bom = await this.driver
        .collection<ProductionBomRecord>('production_boms')
        .findById(params.actor.tenantId, order.bomId);
      const unitCost =
        params.unitCostOverrideMinor ??
        bom?.rolledUpUnitCostMinor ??
        Math.round(order.totalIssuedMinor / Math.max(1, params.completedQty));

      const { movement } = await this.inventory.postReceipt({
        actor: params.actor,
        itemId: order.parentItemId,
        warehouseId: order.warehouseId,
        quantity: params.completedQty,
        unitCostMinor: unitCost,
        referenceDocType: 'MANUAL',
        referenceDocId: order.id,
        memo: `Recibo producto terminado ${order.orderNumber}`,
      });

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'PROD_RECEIPT',
        sourceDocId: order.id,
        memo: `Recibo de Producción ${order.orderNumber} (${params.completedQty} u.)`,
        lines: [
          {
            accountCode: '1.1.03',
            debitMinor: movement.totalValueMinor,
            creditMinor: 0,
            currency: order.currency,
          },
          {
            accountCode: '1.1.06',
            debitMinor: 0,
            creditMinor: movement.totalValueMinor,
            currency: order.currency,
          },
        ],
      });

      return col.updateWithVersion(
        {
          ...order,
          completedQty: order.completedQty + params.completedQty,
          totalReceivedMinor: order.totalReceivedMinor + movement.totalValueMinor,
          journalEntryIds: [...order.journalEntryIds, je.id],
          updatedAtUtc: new Date().toISOString(),
        },
        order.version
      );
    });
  }

  async closeProductionOrder(params: {
    actor: ErpActorContext;
    orderId: string;
    closingDateIso: string;
  }): Promise<ProductionOrderRecord> {
    await this.assertAuthorized(params.actor, 'production_order', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<ProductionOrderRecord>('production_orders');
    return this.driver.runInTransaction(async () => {
      const order = await col.findById(params.actor.tenantId, params.orderId);
      if (!order) throw new Error('Orden de Fabricación no encontrada.');
      if (order.status === 'CLOSED') return order;

      const variance = order.totalIssuedMinor - order.totalReceivedMinor;
      const nextIds = [...order.journalEntryIds];

      if (variance !== 0) {
        const abs = Math.abs(variance);
        const je = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.closingDateIso,
          sourceDocType: 'PROD_VAR',
          sourceDocId: order.id,
          memo: `Liquidación varianza WIP al cierre ${order.orderNumber}`,
          lines:
            variance > 0
              ? [
                  { accountCode: '5.1.02', debitMinor: abs, creditMinor: 0, currency: order.currency },
                  { accountCode: '1.1.06', debitMinor: 0, creditMinor: abs, currency: order.currency },
                ]
              : [
                  { accountCode: '1.1.06', debitMinor: abs, creditMinor: 0, currency: order.currency },
                  { accountCode: '5.1.02', debitMinor: 0, creditMinor: abs, currency: order.currency },
                ],
        });
        nextIds.push(je.id);
      }

      return col.updateWithVersion(
        {
          ...order,
          wipVarianceMinor: variance,
          status: 'CLOSED',
          journalEntryIds: nextIds,
          updatedAtUtc: new Date().toISOString(),
        },
        order.version
      );
    });
  }

  // --------------------------------------------------------------------------
  // M11: MRP (CÓDIGOS BAJO NIVEL LLC, PRONÓSTICO Y CONVERSIÓN MASIVA)
  // --------------------------------------------------------------------------

  async computeLowLevelCodes(tenantId: TenantId): Promise<Map<string, number>> {
    const boms = await this.listBoms(tenantId);
    const llc = new Map<string, number>();

    for (const b of boms) {
      if (!llc.has(b.parentItemId)) llc.set(b.parentItemId, 0);
    }

    const dfs = (itemId: string, level: number, path: Set<string>) => {
      if (path.has(itemId)) {
        throw new Error(
          `MRP_CIRCULAR_BOM_DETECTED: Ciclo detectado en estructura BOM al calcular LLC de '${itemId}'.`
        );
      }
      llc.set(itemId, Math.max(llc.get(itemId) ?? 0, level));
      const bom = boms.find((b) => b.parentItemId === itemId && b.active);
      if (!bom) return;
      const nextPath = new Set(Array.from(path));
      nextPath.add(itemId);
      for (const l of bom.lines) {
        if (l.lineType === 'ITEM') {
          dfs(l.refId, level + 1, nextPath);
        }
      }
    };

    for (const b of boms) {
      dfs(b.parentItemId, 0, new Set<string>());
    }
    return llc;
  }

  computeIntelligentForecast(params: {
    historicalDemand: number[];
    method: 'MOVING_AVERAGE' | 'EXPONENTIAL_SMOOTHING';
    alpha?: number;
  }): number {
    const hist = params.historicalDemand;
    if (hist.length === 0) return 0;
    if (params.method === 'MOVING_AVERAGE') {
      const window = hist.slice(-3);
      return Math.round(window.reduce((s, v) => s + v, 0) / window.length);
    }
    const alpha = params.alpha ?? 0.4;
    let forecast = hist[0];
    for (let i = 1; i < hist.length; i += 1) {
      forecast = alpha * hist[i] + (1 - alpha) * forecast;
    }
    return Math.round(forecast);
  }

  async runMrpWizard(params: {
    actor: ErpActorContext;
    scenarioName: string;
    runDateIso: string;
    horizonEndDateIso: string;
    items: MrpItemParamInput[];
  }): Promise<{ scenario: MrpScenarioRecord; recommendations: MrpRecommendationRecord[] }> {
    await this.assertAuthorized(params.actor, 'mrp_run', 'post');
    const [llcMap, boms, bals] = await Promise.all([
      this.computeLowLevelCodes(params.actor.tenantId),
      this.listBoms(params.actor.tenantId),
      this.driver.collection<StockBalanceRecord>('stock_balances').listByTenant(params.actor.tenantId),
    ]);

    const sortedItems = [...params.items].sort(
      (a, b) => (llcMap.get(a.itemId) ?? 0) - (llcMap.get(b.itemId) ?? 0)
    );
    const dependentDemand = new Map<string, number>();
    const recommendations: MrpRecommendationRecord[] = [];
    const scenarioId = generateSecureId('mrp');
    const nowUtc = new Date().toISOString();

    for (const item of sortedItems) {
      const unconsumedForecast = Math.max(
        0,
        (item.forecastQty ?? 0) - (item.consumedForecastQty ?? item.grossDemandQty)
      );
      const totalReq =
        item.grossDemandQty +
        unconsumedForecast +
        (dependentDemand.get(item.itemId) ?? 0) +
        item.safetyStockQty;

      const bal = bals.find(
        (b) => b.itemId === item.itemId && b.warehouseId === item.warehouseId
      );
      const onHand = bal?.availableToPromiseQty ?? 0;
      const netShortage = totalReq - onHand;

      if (netShortage <= 0) continue;

      let orderQty = Math.max(item.minOrderQty, netShortage);
      if (item.orderMultipleQty > 1) {
        orderQty = Math.ceil(orderQty / item.orderMultipleQty) * item.orderMultipleQty;
      }

      const bom = boms.find((b) => b.parentItemId === item.itemId && b.active);
      if (bom) {
        for (const comp of bom.lines) {
          if (comp.lineType === 'ITEM') {
            const depQty = Math.round(comp.quantityPerParent * orderQty);
            dependentDemand.set(comp.refId, (dependentDemand.get(comp.refId) ?? 0) + depQty);
          }
        }
      }

      const rec = await this.driver
        .collection<MrpRecommendationRecord>('mrp_recommendations')
        .insert({
          id: generateSecureId('mrec'),
          tenantId: params.actor.tenantId,
          scenarioId,
          itemId: item.itemId,
          sku: item.sku,
          lowLevelCode: llcMap.get(item.itemId) ?? 0,
          recommendationType: bom ? 'PRODUCTION_ORDER' : 'PURCHASE_ORDER',
          recommendedQty: orderQty,
          orderReleaseDateIso: addDaysIso(item.dueDateIso, -item.leadTimeDays),
          dueDateIso: item.dueDateIso,
          peggingSource: bom ? `OF Plan (${bom.bomCode})` : 'Reposición Stock/Demanda',
          converted: false,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });
      recommendations.push(rec);
    }

    const scenario = await this.driver
      .collection<MrpScenarioRecord>('mrp_scenarios')
      .insert({
        id: scenarioId,
        tenantId: params.actor.tenantId,
        scenarioName: params.scenarioName.trim(),
        runDateIso: params.runDateIso,
        horizonEndDateIso: params.horizonEndDateIso,
        recommendationsCount: recommendations.length,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

    return { scenario, recommendations };
  }

  async convertMrpRecommendations(params: {
    actor: ErpActorContext;
    recommendationIds: string[];
  }): Promise<MrpRecommendationRecord[]> {
    await this.assertAuthorized(params.actor, 'mrp_convert', 'post');
    const col = this.driver.collection<MrpRecommendationRecord>('mrp_recommendations');
    const boms = await this.listBoms(params.actor.tenantId);

    return this.driver.runInTransaction(async () => {
      const convertedList: MrpRecommendationRecord[] = [];
      for (const id of params.recommendationIds) {
        const rec = await col.findById(params.actor.tenantId, id);
        if (!rec) throw new Error(`Recomendación MRP '${id}' no encontrada.`);
        if (rec.converted) {
          throw new Error(
            `MRP_RECOMMENDATION_ALREADY_CONVERTED: La recomendación '${id}' ya fue convertida en documento '${rec.convertedDocId}'.`
          );
        }

        let convertedDocId = generateSecureId('doc');
        if (rec.recommendationType === 'PRODUCTION_ORDER') {
          const bom = boms.find((b) => b.parentItemId === rec.itemId && b.active);
          if (bom) {
            const po = await this.createProductionOrder({
              actor: params.actor,
              bomId: bom.id,
              plannedQty: rec.recommendedQty,
              startDateIso: rec.orderReleaseDateIso,
              dueDateIso: rec.dueDateIso,
            });
            convertedDocId = po.id;
          }
        }

        const updated = await col.updateWithVersion(
          {
            ...rec,
            converted: true,
            convertedDocId,
            updatedAtUtc: new Date().toISOString(),
          },
          rec.version
        );
        convertedList.push(updated);
      }
      return convertedList;
    });
  }
}
