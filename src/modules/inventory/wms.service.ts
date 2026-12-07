// ============================================================================
// SITTO ERP — MÓDULO 08: SERVICIO WMS AVANZADO (GATE 08)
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
import { InventoryService } from './inventory.service';
import type { InventoryMovementRecord, StockBalanceRecord } from './types';
import type {
  BatchSerialStatus,
  InventoryRevaluationResult,
  TrackingType,
  WmsBatchSerialRecord,
  WmsBinBalanceRecord,
  WmsBinLocationRecord,
  WmsPickListRecord,
  WmsStockCountLine,
  WmsStockCountRecord,
  WmsTransferRequestRecord,
} from './wms.types';

export class WmsService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly inventory: InventoryService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.inventory = new InventoryService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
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
      throw new Error(auth.reason ?? `Sin autorización WMS (${resource}:${action}).`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. UBICACIONES (BIN LOCATIONS 4 NIVELES)
  // --------------------------------------------------------------------------

  async listBinLocations(tenantId: TenantId): Promise<WmsBinLocationRecord[]> {
    return this.driver.collection<WmsBinLocationRecord>('wms_bin_locations').listByTenant(tenantId);
  }

  async createBinLocation(params: {
    actor: ErpActorContext;
    warehouseId: string;
    aisle: string;
    rack: string;
    level: string;
    binCode: string;
    maxCapacityQty?: number;
  }): Promise<WmsBinLocationRecord> {
    await this.assertAuthorized(params.actor, 'wms_bin', 'create');
    const nowUtc = new Date().toISOString();
    return this.driver.collection<WmsBinLocationRecord>('wms_bin_locations').insert({
      id: generateSecureId('bin'),
      tenantId: params.actor.tenantId,
      warehouseId: params.warehouseId,
      aisle: params.aisle.trim().toUpperCase(),
      rack: params.rack.trim().toUpperCase(),
      level: params.level.trim().toUpperCase(),
      binCode: params.binCode.trim().toUpperCase(),
      maxCapacityQty: params.maxCapacityQty ?? 1000,
      allowReceipts: true,
      allowIssues: true,
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async moveBinStock(params: {
    actor: ErpActorContext;
    warehouseId: string;
    binId: string;
    itemId: string;
    deltaQty: number;
  }): Promise<WmsBinBalanceRecord> {
    await this.assertAuthorized(params.actor, 'wms_bin_stock', 'update');
    const bin = await this.driver
      .collection<WmsBinLocationRecord>('wms_bin_locations')
      .findById(params.actor.tenantId, params.binId);
    if (!bin || !bin.active) throw new Error('Ubicación (Bin) inexistente o inactiva.');

    const balCol = this.driver.collection<WmsBinBalanceRecord>('wms_bin_balances');
    const all = await balCol.listByTenant(params.actor.tenantId);
    const existing = all.find((b) => b.binId === bin.id && b.itemId === params.itemId);
    const nextQty = (existing?.onHandQty ?? 0) + params.deltaQty;
    if (nextQty < 0) {
      throw new Error(
        `INV_INSUFFICIENT_BIN_STOCK: Stock insuficiente en ubicación ${bin.binCode} (disponible=${existing?.onHandQty ?? 0}).`
      );
    }

    const nowUtc = new Date().toISOString();
    if (existing) {
      return balCol.updateWithVersion(
        { ...existing, onHandQty: nextQty, updatedAtUtc: nowUtc },
        existing.version
      );
    }
    return balCol.insert({
      id: generateSecureId('bbal'),
      tenantId: params.actor.tenantId,
      warehouseId: params.warehouseId,
      binId: bin.id,
      binCode: bin.binCode,
      itemId: params.itemId,
      onHandQty: nextQty,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  // --------------------------------------------------------------------------
  // 2. GESTIÓN DE LOTES, SERIALES (FEFO) Y TRAZABILIDAD BIDIRECCIONAL
  // --------------------------------------------------------------------------

  async listBatchesAndSerials(tenantId: TenantId): Promise<WmsBatchSerialRecord[]> {
    return this.driver.collection<WmsBatchSerialRecord>('wms_batch_serials').listByTenant(tenantId);
  }

  async registerBatchOrSerial(params: {
    actor: ErpActorContext;
    trackingType: TrackingType;
    code: string;
    itemId: string;
    warehouseId: string;
    binId?: string;
    quantity: number;
    expiryDateIso?: string;
    status?: BatchSerialStatus;
    docRef: string;
    dateIso: string;
  }): Promise<WmsBatchSerialRecord> {
    await this.assertAuthorized(params.actor, 'wms_batch_serial', 'create');
    const col = this.driver.collection<WmsBatchSerialRecord>('wms_batch_serials');
    const codeNorm = params.code.trim().toUpperCase();
    const qty = params.trackingType === 'SERIAL' ? 1 : params.quantity;
    if (qty <= 0) throw new Error('La cantidad de lote/serial debe ser mayor a cero.');

    if (params.trackingType === 'SERIAL') {
      const existing = await col.listByTenant(params.actor.tenantId);
      if (existing.some((b) => b.trackingType === 'SERIAL' && b.code === codeNorm)) {
        throw new Error(`INV_DUPLICATE_SERIAL: El número de serie '${codeNorm}' ya existe.`);
      }
    }

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('bat'),
      tenantId: params.actor.tenantId,
      trackingType: params.trackingType,
      code: codeNorm,
      itemId: params.itemId,
      warehouseId: params.warehouseId,
      binId: params.binId,
      expiryDateIso: params.expiryDateIso,
      initialQty: qty,
      remainingQty: qty,
      status: params.status ?? 'RELEASED',
      movementLog: [
        {
          dateIso: params.dateIso,
          action: 'INBOUND',
          docRef: params.docRef,
          quantity: qty,
        },
      ],
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async selectFefoBatches(params: {
    tenantId: TenantId;
    itemId: string;
    warehouseId: string;
    neededQty: number;
  }): Promise<{ batch: WmsBatchSerialRecord; takeQty: number }[]> {
    const all = await this.listBatchesAndSerials(params.tenantId);
    const eligible = all
      .filter(
        (b) =>
          b.itemId === params.itemId &&
          b.warehouseId === params.warehouseId &&
          b.status === 'RELEASED' &&
          b.remainingQty > 0
      )
      .sort((a, b) =>
        (a.expiryDateIso ?? '9999-12-31').localeCompare(b.expiryDateIso ?? '9999-12-31')
      );

    let rem = params.neededQty;
    const plan: { batch: WmsBatchSerialRecord; takeQty: number }[] = [];
    for (const batch of eligible) {
      if (rem <= 0) break;
      const take = Math.min(rem, batch.remainingQty);
      plan.push({ batch, takeQty: take });
      rem -= take;
    }
    if (rem > 0) {
      throw new Error(`INV_BATCH_INSUFFICIENT_FEFO: Faltan ${rem} unidad(es) en lotes liberados.`);
    }
    return plan;
  }

  async consumeBatchOrSerial(params: {
    actor: ErpActorContext;
    batchId: string;
    quantity: number;
    docRef: string;
    dateIso: string;
    partnerId?: string;
  }): Promise<WmsBatchSerialRecord> {
    await this.assertAuthorized(params.actor, 'wms_batch_serial', 'update');
    const col = this.driver.collection<WmsBatchSerialRecord>('wms_batch_serials');
    const rec = await col.findById(params.actor.tenantId, params.batchId);
    if (!rec) throw new Error('Lote o Serial no encontrado.');
    if (rec.status === 'NOT_ACCESSIBLE' || rec.status === 'LOCKED') {
      throw new Error(
        `INV_BATCH_NOT_RELEASED: Lote/Serial ${rec.code} bloqueado o no liberado (${rec.status}).`
      );
    }
    if (rec.remainingQty < params.quantity || rec.status === 'DEPLETED') {
      throw new Error(
        `INV_BATCH_SERIAL_ALREADY_CONSUMED: Lote/Serial ${rec.code} ya consumido o saldo insuficiente (${rec.remainingQty}).`
      );
    }

    const nextRem = rec.remainingQty - params.quantity;
    return col.updateWithVersion(
      {
        ...rec,
        remainingQty: nextRem,
        status: nextRem === 0 ? 'DEPLETED' : rec.status,
        movementLog: [
          ...rec.movementLog,
          {
            dateIso: params.dateIso,
            action: 'OUTBOUND',
            docRef: params.docRef,
            quantity: params.quantity,
            partnerId: params.partnerId,
          },
        ],
        updatedAtUtc: new Date().toISOString(),
      },
      rec.version
    );
  }

  async traceBatchOrSerial(tenantId: TenantId, code: string) {
    const all = await this.listBatchesAndSerials(tenantId);
    const norm = code.trim().toUpperCase();
    return all.filter((b) => b.code === norm);
  }

  // --------------------------------------------------------------------------
  // 3. BLOQUEOS DE MÉTODO DE SEGUIMIENTO / VALORACIÓN
  // --------------------------------------------------------------------------

  async validateItemMethodChange(params: {
    tenantId: TenantId;
    itemId: string;
    changeType: 'TRACKING' | 'VALUATION';
  }): Promise<void> {
    if (params.changeType === 'TRACKING') {
      const movs = await this.driver
        .collection<InventoryMovementRecord>('inventory_movements')
        .listByTenant(params.tenantId);
      if (movs.some((m) => m.itemId === params.itemId)) {
        throw new Error(
          'INV_TRACKING_METHOD_LOCKED: No se puede alterar el método Lote/Serie en un artículo con historial Kardex.'
        );
      }
    } else {
      const bals = await this.driver
        .collection<StockBalanceRecord>('stock_balances')
        .listByTenant(params.tenantId);
      if (bals.some((b) => b.itemId === params.itemId && b.onHandQty > 0)) {
        throw new Error(
          'INV_VALUATION_METHOD_LOCKED_STOCK_NOT_ZERO: Debe llevar el stock a 0 antes de cambiar el método de valoración.'
        );
      }
    }
  }

  // --------------------------------------------------------------------------
  // 4. SOLICITUD TRANSFERENCIA (1250000001), CONTEO (1470000065->10000071), REVAL (162) Y PICK & PACK (156)
  // --------------------------------------------------------------------------

  async createTransferRequestAndExecute(params: {
    actor: ErpActorContext;
    itemId: string;
    fromWarehouseId: string;
    toWarehouseId: string;
    quantity: number;
    memo: string;
  }) {
    await this.assertAuthorized(params.actor, 'stock_transfer', 'post');
    const col = this.driver.collection<WmsTransferRequestRecord>('wms_transfer_requests');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const req = await col.insert({
        id: generateSecureId('trq'),
        tenantId: params.actor.tenantId,
        documentNumber: `SOLT-${nowUtc.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
        sapObjType: SAP_OBJ_TYPE.STOCK_TRANSFER_REQUEST,
        fromWarehouseId: params.fromWarehouseId,
        toWarehouseId: params.toWarehouseId,
        itemId: params.itemId,
        requestedQty: params.quantity,
        transferredQty: params.quantity,
        status: 'CLOSED',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
      const transfer = await this.inventory.transferBetweenWarehouses({
        actor: params.actor,
        itemId: params.itemId,
        fromWarehouseId: params.fromWarehouseId,
        toWarehouseId: params.toWarehouseId,
        quantity: params.quantity,
        memo: `${req.documentNumber} · ${params.memo}`,
      });
      return { request: req, transfer };
    });
  }

  async postStockCount(params: {
    actor: ErpActorContext;
    countDateIso: string;
    lines: { itemId: string; warehouseId: string; countedQty: number; currency?: CurrencyCode }[];
    memo?: string;
  }): Promise<WmsStockCountRecord> {
    await this.assertAuthorized(params.actor, 'stock_count', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<WmsStockCountRecord>('wms_stock_counts');
      const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
      const existing = await col.listByTenant(params.actor.tenantId);
      const docNum = `CNT-${params.countDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`;

      const countLines: WmsStockCountLine[] = [];
      let totalVarianceMinor = 0;

      for (const l of params.lines) {
        const bal = await balCol.findById(
          params.actor.tenantId,
          `stk_${params.actor.tenantId}_${l.itemId}_${l.warehouseId}`
        );
        const sysQty = bal?.onHandQty ?? 0;
        const avgCost = bal?.avgUnitCostMinor ?? 0;
        const varianceQty = l.countedQty - sysQty;
        const { movement } = await this.inventory.postPhysicalAdjustment({
          actor: params.actor,
          itemId: l.itemId,
          warehouseId: l.warehouseId,
          countedPhysicalQty: l.countedQty,
          memo: params.memo ?? `Conteo físico ${docNum}`,
        });
        const varianceVal =
          movement !== null
            ? (varianceQty >= 0 ? movement.totalValueMinor : -movement.totalValueMinor)
            : varianceQty * avgCost;

        totalVarianceMinor += varianceVal;
        countLines.push({
          itemId: l.itemId,
          warehouseId: l.warehouseId,
          systemQty: sysQty,
          countedQty: l.countedQty,
          varianceQty,
          varianceValueMinor: varianceVal,
        });
      }

      let journalEntryId: string | undefined;
      if (totalVarianceMinor !== 0) {
        const abs = Math.abs(totalVarianceMinor);
        const isSurplus = totalVarianceMinor > 0;
        const je = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.countDateIso,
          sourceDocType: 'INV_COUNT',
          sourceDocId: generateSecureId('cntje'),
          memo: `Ajuste Conteo Inventario ${docNum}`,
          lines: isSurplus
            ? [
                { accountCode: '1.1.03', debitMinor: abs, creditMinor: 0, currency: 'PYG' },
                { accountCode: '5.1.02', debitMinor: 0, creditMinor: abs, currency: 'PYG' },
              ]
            : [
                { accountCode: '5.1.02', debitMinor: abs, creditMinor: 0, currency: 'PYG' },
                { accountCode: '1.1.03', debitMinor: 0, creditMinor: abs, currency: 'PYG' },
              ],
        });
        journalEntryId = je.id;
      }

      const nowUtc = new Date().toISOString();
      return col.insert({
        id: generateSecureId('cnt'),
        tenantId: params.actor.tenantId,
        documentNumber: docNum,
        sapObjType: 10000071,
        countDateIso: params.countDateIso,
        status: 'POSTED',
        lines: countLines,
        journalEntryId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });
  }

  async revalueInventory(params: {
    actor: ErpActorContext;
    itemId: string;
    warehouseId: string;
    postingDateIso: string;
    newAvgUnitCostMinor: MinorUnitAmount;
    memo?: string;
  }): Promise<InventoryRevaluationResult> {
    await this.assertAuthorized(params.actor, 'inventory_revaluation', 'post');
    assertSafeMinorAmount(params.newAvgUnitCostMinor, 'Nuevo costo promedio');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    // Bloquea revalorizaciones retroactivas sobre períodos cerrados
    interface PeriodLite {
      id: string;
      tenantId: string;
      periodCode: string;
      startDateIso: string;
      endDateIso: string;
      status: string;
      version: number;
      createdAtUtc: string;
      updatedAtUtc: string;
      deletedAtUtc: string | null;
    }
    const periods = await this.driver
      .collection<PeriodLite>('posting_periods')
      .listByTenant(params.actor.tenantId);
    const closedMatch = periods.find(
      (p) =>
        p.startDateIso <= params.postingDateIso &&
        params.postingDateIso <= p.endDateIso &&
        (p.status === 'LOCKED' || p.status === 'ARCHIVED')
    );
    if (closedMatch) {
      throw new Error(
        `INV_BACKDATED_REVALUATION_BLOCKED: Período ${closedMatch.periodCode} bloqueado para revalorización retroactiva.`
      );
    }

    return this.driver.runInTransaction(async () => {
      const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
      const bal = await balCol.findById(
        params.actor.tenantId,
        `stk_${params.actor.tenantId}_${params.itemId}_${params.warehouseId}`
      );
      if (!bal || bal.onHandQty <= 0) {
        throw new Error('No hay existencias activas en ese almacén para revalorizar.');
      }

      const oldAvg = bal.avgUnitCostMinor;
      const oldVal = bal.totalValuationMinor;
      const newVal = bal.onHandQty * params.newAvgUnitCostMinor;
      const delta = newVal - oldVal;

      await balCol.updateWithVersion(
        {
          ...bal,
          avgUnitCostMinor: params.newAvgUnitCostMinor,
          totalValuationMinor: newVal,
          updatedAtUtc: new Date().toISOString(),
        },
        bal.version
      );

      let journalEntryId: string | undefined;
      if (delta !== 0) {
        const abs = Math.abs(delta);
        const je = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.postingDateIso,
          sourceDocType: 'INV_REVAL',
          sourceDocId: bal.id,
          memo: params.memo ?? `Revalorización inventario CPP (${oldAvg} -> ${params.newAvgUnitCostMinor})`,
          lines:
            delta > 0
              ? [
                  { accountCode: '1.1.03', debitMinor: abs, creditMinor: 0, currency: bal.currency },
                  { accountCode: '5.1.02', debitMinor: 0, creditMinor: abs, currency: bal.currency },
                ]
              : [
                  { accountCode: '5.1.02', debitMinor: abs, creditMinor: 0, currency: bal.currency },
                  { accountCode: '1.1.03', debitMinor: 0, creditMinor: abs, currency: bal.currency },
                ],
        });
        journalEntryId = je.id;
      }

      return {
        itemId: params.itemId,
        warehouseId: params.warehouseId,
        oldAvgUnitCostMinor: oldAvg,
        newAvgUnitCostMinor: params.newAvgUnitCostMinor,
        deltaTotalMinor: delta,
        currency: bal.currency,
        journalEntryId,
      };
    });
  }

  async createAndPackPickList(params: {
    actor: ErpActorContext;
    salesOrderId: string;
    warehouseId: string;
    lines: { itemId: string; binCode?: string; qtyToPick: number }[];
  }): Promise<WmsPickListRecord> {
    await this.assertAuthorized(params.actor, 'pick_pack', 'create');
    const col = this.driver.collection<WmsPickListRecord>('wms_pick_lists');
    const existing = await col.listByTenant(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('pck'),
      tenantId: params.actor.tenantId,
      pickNumber: `PCK-${nowUtc.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: 156,
      salesOrderId: params.salesOrderId,
      warehouseId: params.warehouseId,
      status: 'PACKED',
      lines: params.lines.map((l) => ({ ...l, qtyPicked: l.qtyToPick })),
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }
}
