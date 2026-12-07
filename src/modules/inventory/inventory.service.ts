// ============================================================================
// SITTO ERP — SERVICIO DE INVENTARIO MULTI-ALMACÉN, KARDEX CPP Y ACTIVOS FIJOS
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  computeWeightedAverageUnitCost,
  evaluateErpAuthorization,
  generateSecureId,
  resolveCorrelativeCode,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
} from '@/erp/kernel';
import type { ItemMasterRecord, WarehouseRecord } from '@/modules/mdm';
import type { EmployeeProfileRecord } from '@/modules/hr';
import type {
  FixedAssetCategory,
  FixedAssetRecord,
  InventoryMovementRecord,
  InventorySummarySnapshot,
  ReorderAlertItem,
  StockBalanceRecord,
} from './types';

function stockBalanceId(tenantId: string, itemId: string, warehouseId: string): string {
  return `stk_${tenantId}_${itemId}_${warehouseId}`;
}

function assertPositiveInt(qty: number, label: string): number {
  if (!Number.isInteger(qty) || qty <= 0) {
    throw new Error(`${label} debe ser un entero positivo mayor a 0.`);
  }
  return qty;
}

export class InventoryService {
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

  private async assertInventoryAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post',
    branchId?: string
  ) {
    await this.modules.assertModuleEnabled(actor.tenantId, 'INVENTORY_LOGISTICS');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'INVENTORY_LOGISTICS',
      resource,
      action,
      targetBranchId: branchId,
    });
    if (!auth.allowed) {
      throw new Error(
        auth.reason ?? `Sin autorización en Inventario y Logística (${resource}:${action}).`
      );
    }
  }

  private async resolveStockItemAndWarehouse(
    tenantId: TenantId,
    itemId: string,
    warehouseId: string
  ): Promise<{ item: ItemMasterRecord; warehouse: WarehouseRecord }> {
    const [item, warehouse] = await Promise.all([
      this.driver.collection<ItemMasterRecord>('items').findById(tenantId, itemId),
      this.driver.collection<WarehouseRecord>('warehouses').findById(tenantId, warehouseId),
    ]);
    if (!item || !item.active) {
      throw new Error('El ítem seleccionado no existe o está inactivo en el catálogo MDM.');
    }
    if (item.itemType !== 'STOCK_GOOD') {
      throw new Error(
        `El ítem ${item.sku} es de tipo '${item.itemType}'. Solo los bienes inventariables (STOCK_GOOD) admiten movimientos de stock en almacén.`
      );
    }
    if (!warehouse || !warehouse.active) {
      throw new Error('El almacén seleccionado no existe o está inactivo.');
    }
    return { item, warehouse };
  }

  // --------------------------------------------------------------------------
  // 1. ENTRADA DE MERCADERÍA (RECEIPT_IN + CÁLCULO CPP / MOVING AVERAGE PRICE)
  // --------------------------------------------------------------------------

  async postReceipt(params: {
    actor: ErpActorContext;
    itemId: string;
    warehouseId: string;
    quantity: number;
    unitCostMinor: MinorUnitAmount;
    referenceDocType?: InventoryMovementRecord['referenceDocType'];
    referenceDocId?: string;
    memo: string;
  }): Promise<{ balance: StockBalanceRecord; movement: InventoryMovementRecord }> {
    const qty = assertPositiveInt(params.quantity, 'La cantidad de entrada');
    assertSafeMinorAmount(params.unitCostMinor, 'Costo unitario de entrada');
    if (params.unitCostMinor < 0) {
      throw new Error('El costo unitario de entrada no puede ser negativo.');
    }

    const { item, warehouse } = await this.resolveStockItemAndWarehouse(
      params.actor.tenantId,
      params.itemId,
      params.warehouseId
    );
    await this.assertInventoryAuthorized(params.actor, 'kardex', 'post', warehouse.branchId);

    const nowUtc = new Date().toISOString();
    const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
    const movCol = this.driver.collection<InventoryMovementRecord>('inventory_movements');
    const balId = stockBalanceId(params.actor.tenantId, item.id, warehouse.id);

    return this.driver.runInTransaction(async () => {
      const existing = await balCol.findById(params.actor.tenantId, balId);
      const currentQty = existing?.onHandQty ?? 0;
      const currentAvg = existing?.avgUnitCostMinor ?? 0;

      const nextAvg = computeWeightedAverageUnitCost({
        currentQty,
        currentUnitCostMinor: currentAvg,
        incomingQty: qty,
        incomingUnitCostMinor: params.unitCostMinor,
      });
      const nextOnHand = currentQty + qty;
      const reservedQty = existing?.reservedQty ?? 0;
      const nextAtp = nextOnHand - reservedQty;
      const nextValuation = nextOnHand * nextAvg;

      const balance = existing
        ? await balCol.updateWithVersion(
            {
              ...existing,
              onHandQty: nextOnHand,
              availableToPromiseQty: nextAtp,
              avgUnitCostMinor: nextAvg,
              totalValuationMinor: nextValuation,
              updatedAtUtc: nowUtc,
            },
            existing.version
          )
        : await balCol.insert({
            id: balId,
            tenantId: params.actor.tenantId,
            itemId: item.id,
            warehouseId: warehouse.id,
            currency: item.currency,
            onHandQty: nextOnHand,
            reservedQty: 0,
            availableToPromiseQty: nextOnHand,
            avgUnitCostMinor: nextAvg,
            totalValuationMinor: nextValuation,
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          });

      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'INV_MOV'
      );
      const movement = await movCol.insert({
        id: generateSecureId('kdx'),
        tenantId: params.actor.tenantId,
        movementNumber: documentNumber,
        movementType: 'RECEIPT_IN',
        itemId: item.id,
        warehouseId: warehouse.id,
        quantity: qty,
        unitCostMinor: params.unitCostMinor,
        totalValueMinor: qty * params.unitCostMinor,
        currency: item.currency,
        balanceAfterQty: nextOnHand,
        avgCostAfterMinor: nextAvg,
        referenceDocType: params.referenceDocType ?? 'MANUAL',
        referenceDocId: params.referenceDocId,
        memo: params.memo.trim() || `Entrada a ${warehouse.code}`,
        postedByUserId: params.actor.userId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'INVENTORY_MOVEMENT',
        entityId: movement.id,
        action: 'POST_STOCK_RECEIPT',
        after: {
          movementNumber: movement.movementNumber,
          sku: item.sku,
          warehouseCode: warehouse.code,
          qty,
          unitCostMinor: params.unitCostMinor,
          avgCostAfterMinor: nextAvg,
          balanceAfterQty: nextOnHand,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'INVENTORY_MOVEMENT',
        aggregateId: movement.id,
        eventType: 'erp.inventory.movement_posted',
        payload: {
          movementNumber: movement.movementNumber,
          movementType: movement.movementType,
          itemId: item.id,
          warehouseId: warehouse.id,
          quantity: qty,
          totalValueMinor: movement.totalValueMinor,
          currency: item.currency,
        },
      });

      return { balance, movement };
    });
  }

  // --------------------------------------------------------------------------
  // 2. SALIDA DE MERCADERÍA (ISSUE_OUT — VALORIZADO A CPP, CERO STOCK NEGATIVO)
  // --------------------------------------------------------------------------

  async postIssue(params: {
    actor: ErpActorContext;
    itemId: string;
    warehouseId: string;
    quantity: number;
    /** Cuando proviene de un Despacho de Pedido de Venta con reserva ATP previa. */
    consumeReservedQty?: number;
    referenceDocType?: InventoryMovementRecord['referenceDocType'];
    referenceDocId?: string;
    memo: string;
  }): Promise<{ balance: StockBalanceRecord; movement: InventoryMovementRecord }> {
    const qty = assertPositiveInt(params.quantity, 'La cantidad de salida');
    const consumeReserved = params.consumeReservedQty ?? 0;
    if (!Number.isInteger(consumeReserved) || consumeReserved < 0 || consumeReserved > qty) {
      throw new Error('La cantidad de reserva ATP a consumir es inválida.');
    }

    const { item, warehouse } = await this.resolveStockItemAndWarehouse(
      params.actor.tenantId,
      params.itemId,
      params.warehouseId
    );
    await this.assertInventoryAuthorized(params.actor, 'kardex', 'post', warehouse.branchId);

    const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
    const movCol = this.driver.collection<InventoryMovementRecord>('inventory_movements');
    const balId = stockBalanceId(params.actor.tenantId, item.id, warehouse.id);
    const existing = await balCol.findById(params.actor.tenantId, balId);

    if (!existing || existing.onHandQty < qty) {
      throw new Error(
        `Stock insuficiente en ${warehouse.code} para ${item.sku}: disponible físico ${existing?.onHandQty ?? 0}, solicitado ${qty}.`
      );
    }
    if (consumeReserved > existing.reservedQty) {
      throw new Error(
        `Reserva ATP insuficiente en ${warehouse.code} para ${item.sku}: reservado ${existing.reservedQty}, requerido ${consumeReserved}.`
      );
    }
    const unreservedPortion = qty - consumeReserved;
    if (unreservedPortion > existing.availableToPromiseQty) {
      throw new Error(
        `Stock ATP insuficiente en ${warehouse.code} para ${item.sku}: ATP libre ${existing.availableToPromiseQty}, salida libre solicitada ${unreservedPortion}.`
      );
    }

    const nowUtc = new Date().toISOString();
    const nextOnHand = existing.onHandQty - qty;
    const nextReserved = existing.reservedQty - consumeReserved;
    const nextAtp = nextOnHand - nextReserved;
    const unitCostMinor = existing.avgUnitCostMinor;
    const nextValuation = nextOnHand * unitCostMinor;

    return this.driver.runInTransaction(async () => {
      const balance = await balCol.updateWithVersion(
        {
          ...existing,
          onHandQty: nextOnHand,
          reservedQty: nextReserved,
          availableToPromiseQty: nextAtp,
          totalValuationMinor: nextValuation,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'INV_MOV'
      );
      const movement = await movCol.insert({
        id: generateSecureId('kdx'),
        tenantId: params.actor.tenantId,
        movementNumber: documentNumber,
        movementType: 'ISSUE_OUT',
        itemId: item.id,
        warehouseId: warehouse.id,
        quantity: qty,
        unitCostMinor,
        totalValueMinor: qty * unitCostMinor,
        currency: item.currency,
        balanceAfterQty: nextOnHand,
        avgCostAfterMinor: unitCostMinor,
        referenceDocType: params.referenceDocType ?? 'MANUAL',
        referenceDocId: params.referenceDocId,
        memo: params.memo.trim() || `Salida desde ${warehouse.code}`,
        postedByUserId: params.actor.userId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'INVENTORY_MOVEMENT',
        entityId: movement.id,
        action: 'POST_STOCK_ISSUE',
        after: {
          movementNumber: movement.movementNumber,
          sku: item.sku,
          warehouseCode: warehouse.code,
          qty,
          unitCostMinor,
          balanceAfterQty: nextOnHand,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'INVENTORY_MOVEMENT',
        aggregateId: movement.id,
        eventType: 'erp.inventory.movement_posted',
        payload: {
          movementNumber: movement.movementNumber,
          movementType: movement.movementType,
          itemId: item.id,
          warehouseId: warehouse.id,
          quantity: qty,
          totalValueMinor: movement.totalValueMinor,
          currency: item.currency,
        },
      });

      if (item.reorderPoint > 0 && nextAtp <= item.reorderPoint) {
        await this.outbox.enqueue({
          tenantId: params.actor.tenantId,
          aggregateType: 'ITEM_MASTER',
          aggregateId: item.id,
          eventType: 'erp.inventory.reorder_alert',
          payload: {
            sku: item.sku,
            warehouseCode: warehouse.code,
            availableQty: nextAtp,
            reorderPoint: item.reorderPoint,
          },
        });
      }

      return { balance, movement };
    });
  }

  // --------------------------------------------------------------------------
  // 3. TRANSFERENCIA ATÓMICA ENTRE ALMACENES (MULTI-DEPÓSITO ACID)
  // --------------------------------------------------------------------------

  async transferBetweenWarehouses(params: {
    actor: ErpActorContext;
    itemId: string;
    fromWarehouseId: string;
    toWarehouseId: string;
    quantity: number;
    memo: string;
  }): Promise<{
    fromBalance: StockBalanceRecord;
    toBalance: StockBalanceRecord;
    outMovement: InventoryMovementRecord;
    inMovement: InventoryMovementRecord;
  }> {
    if (params.fromWarehouseId === params.toWarehouseId) {
      throw new Error('El almacén origen y destino de la transferencia deben ser distintos.');
    }
    const qty = assertPositiveInt(params.quantity, 'La cantidad a transferir');

    const [origin, dest] = await Promise.all([
      this.resolveStockItemAndWarehouse(
        params.actor.tenantId,
        params.itemId,
        params.fromWarehouseId
      ),
      this.resolveStockItemAndWarehouse(
        params.actor.tenantId,
        params.itemId,
        params.toWarehouseId
      ),
    ]);
    await this.assertInventoryAuthorized(
      params.actor,
      'transfer',
      'post',
      origin.warehouse.branchId
    );

    const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
    const movCol = this.driver.collection<InventoryMovementRecord>('inventory_movements');
    const fromId = stockBalanceId(params.actor.tenantId, origin.item.id, origin.warehouse.id);
    const toId = stockBalanceId(params.actor.tenantId, dest.item.id, dest.warehouse.id);

    const fromExisting = await balCol.findById(params.actor.tenantId, fromId);
    if (!fromExisting || fromExisting.availableToPromiseQty < qty) {
      throw new Error(
        `Stock ATP insuficiente en ${origin.warehouse.code} para transferir ${qty} unidades (disponible ATP: ${fromExisting?.availableToPromiseQty ?? 0}).`
      );
    }

    const transferUnitCost = fromExisting.avgUnitCostMinor;
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      // 1. Egreso en origen
      const nextFromOnHand = fromExisting.onHandQty - qty;
      const fromBalance = await balCol.updateWithVersion(
        {
          ...fromExisting,
          onHandQty: nextFromOnHand,
          availableToPromiseQty: nextFromOnHand - fromExisting.reservedQty,
          totalValuationMinor: nextFromOnHand * transferUnitCost,
          updatedAtUtc: nowUtc,
        },
        fromExisting.version
      );

      // 2. Ingreso en destino con recálculo de CPP destino
      const toExisting = await balCol.findById(params.actor.tenantId, toId);
      const nextToAvg = computeWeightedAverageUnitCost({
        currentQty: toExisting?.onHandQty ?? 0,
        currentUnitCostMinor: toExisting?.avgUnitCostMinor ?? 0,
        incomingQty: qty,
        incomingUnitCostMinor: transferUnitCost,
      });
      const nextToOnHand = (toExisting?.onHandQty ?? 0) + qty;
      const nextToReserved = toExisting?.reservedQty ?? 0;

      const toBalance = toExisting
        ? await balCol.updateWithVersion(
            {
              ...toExisting,
              onHandQty: nextToOnHand,
              availableToPromiseQty: nextToOnHand - nextToReserved,
              avgUnitCostMinor: nextToAvg,
              totalValuationMinor: nextToOnHand * nextToAvg,
              updatedAtUtc: nowUtc,
            },
            toExisting.version
          )
        : await balCol.insert({
            id: toId,
            tenantId: params.actor.tenantId,
            itemId: origin.item.id,
            warehouseId: dest.warehouse.id,
            currency: origin.item.currency,
            onHandQty: nextToOnHand,
            reservedQty: 0,
            availableToPromiseQty: nextToOnHand,
            avgUnitCostMinor: nextToAvg,
            totalValuationMinor: nextToOnHand * nextToAvg,
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          });

      const seqOut = await this.sequences.nextDocumentNumber(params.actor.tenantId, 'INV_MOV');
      const seqIn = await this.sequences.nextDocumentNumber(params.actor.tenantId, 'INV_MOV');

      const outMovement = await movCol.insert({
        id: generateSecureId('kdx'),
        tenantId: params.actor.tenantId,
        movementNumber: seqOut.documentNumber,
        movementType: 'TRANSFER_OUT',
        itemId: origin.item.id,
        warehouseId: origin.warehouse.id,
        counterpartWarehouseId: dest.warehouse.id,
        quantity: qty,
        unitCostMinor: transferUnitCost,
        totalValueMinor: qty * transferUnitCost,
        currency: origin.item.currency,
        balanceAfterQty: nextFromOnHand,
        avgCostAfterMinor: transferUnitCost,
        referenceDocType: 'MANUAL',
        memo: params.memo.trim() || `Transferencia hacia ${dest.warehouse.code}`,
        postedByUserId: params.actor.userId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      const inMovement = await movCol.insert({
        id: generateSecureId('kdx'),
        tenantId: params.actor.tenantId,
        movementNumber: seqIn.documentNumber,
        movementType: 'TRANSFER_IN',
        itemId: origin.item.id,
        warehouseId: dest.warehouse.id,
        counterpartWarehouseId: origin.warehouse.id,
        quantity: qty,
        unitCostMinor: transferUnitCost,
        totalValueMinor: qty * transferUnitCost,
        currency: origin.item.currency,
        balanceAfterQty: nextToOnHand,
        avgCostAfterMinor: nextToAvg,
        referenceDocType: 'MANUAL',
        referenceDocId: outMovement.id,
        memo: params.memo.trim() || `Transferencia desde ${origin.warehouse.code}`,
        postedByUserId: params.actor.userId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'STOCK_TRANSFER',
        entityId: outMovement.id,
        action: 'TRANSFER_BETWEEN_WAREHOUSES',
        after: {
          sku: origin.item.sku,
          from: origin.warehouse.code,
          to: dest.warehouse.code,
          qty,
          transferUnitCost,
          outDoc: outMovement.movementNumber,
          inDoc: inMovement.movementNumber,
        },
      });

      return { fromBalance, toBalance, outMovement, inMovement };
    });
  }

  // --------------------------------------------------------------------------
  // 4. RESERVA Y LIBERACIÓN ATP (MOTOR PARA PEDIDOS DE VENTA O2C)
  // --------------------------------------------------------------------------

  async reserveStockAtp(params: {
    actor: ErpActorContext;
    itemId: string;
    warehouseId: string;
    quantity: number;
    referenceDocId: string;
  }): Promise<StockBalanceRecord> {
    const qty = assertPositiveInt(params.quantity, 'La cantidad ATP a reservar');
    const { item, warehouse } = await this.resolveStockItemAndWarehouse(
      params.actor.tenantId,
      params.itemId,
      params.warehouseId
    );
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'INVENTORY_LOGISTICS');

    const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
    const balId = stockBalanceId(params.actor.tenantId, item.id, warehouse.id);
    const existing = await balCol.findById(params.actor.tenantId, balId);
    if (!existing || existing.availableToPromiseQty < qty) {
      throw new Error(
        `Sin disponibilidad ATP en ${warehouse.code} para ${item.sku}: libre ${existing?.availableToPromiseQty ?? 0}, requerido ${qty}.`
      );
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const nextReserved = existing.reservedQty + qty;
      const updated = await balCol.updateWithVersion(
        {
          ...existing,
          reservedQty: nextReserved,
          availableToPromiseQty: existing.onHandQty - nextReserved,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );
      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'STOCK_BALANCE',
        entityId: updated.id,
        action: 'RESERVE_STOCK_ATP',
        after: { sku: item.sku, qty, referenceDocId: params.referenceDocId, atpAfter: updated.availableToPromiseQty },
      });
      return updated;
    });
  }

  async postPhysicalAdjustment(params: {
    actor: ErpActorContext;
    itemId: string;
    warehouseId: string;
    countedPhysicalQty: number;
    memo: string;
  }): Promise<{ balance: StockBalanceRecord; movement: InventoryMovementRecord | null }> {
    if (!Number.isInteger(params.countedPhysicalQty) || params.countedPhysicalQty < 0) {
      throw new Error('El conteo físico debe ser un entero mayor o igual a 0.');
    }
    if (params.memo.trim().length < 4) {
      throw new Error('Todo ajuste por inventario físico requiere un motivo documentado.');
    }

    const { item, warehouse } = await this.resolveStockItemAndWarehouse(
      params.actor.tenantId,
      params.itemId,
      params.warehouseId
    );
    await this.assertInventoryAuthorized(params.actor, 'adjustment', 'post', warehouse.branchId);

    const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
    const balId = stockBalanceId(params.actor.tenantId, item.id, warehouse.id);
    const existing = await balCol.findById(params.actor.tenantId, balId);
    const currentOnHand = existing?.onHandQty ?? 0;
    const currentReserved = existing?.reservedQty ?? 0;

    if (params.countedPhysicalQty < currentReserved) {
      throw new Error(
        `El conteo físico (${params.countedPhysicalQty}) no puede ser menor al stock ya reservado (${currentReserved}).`
      );
    }

    const delta = params.countedPhysicalQty - currentOnHand;
    if (delta === 0 && existing) {
      return { balance: existing, movement: null };
    }

    const unitCost = existing?.avgUnitCostMinor || item.standardCostMinor;
    const nowUtc = new Date().toISOString();
    const movCol = this.driver.collection<InventoryMovementRecord>('inventory_movements');

    return this.driver.runInTransaction(async () => {
      const nextOnHand = params.countedPhysicalQty;
      const balance = existing
        ? await balCol.updateWithVersion(
            {
              ...existing,
              onHandQty: nextOnHand,
              availableToPromiseQty: nextOnHand - currentReserved,
              avgUnitCostMinor: unitCost,
              totalValuationMinor: nextOnHand * unitCost,
              updatedAtUtc: nowUtc,
            },
            existing.version
          )
        : await balCol.insert({
            id: balId,
            tenantId: params.actor.tenantId,
            itemId: item.id,
            warehouseId: warehouse.id,
            currency: item.currency,
            onHandQty: nextOnHand,
            reservedQty: 0,
            availableToPromiseQty: nextOnHand,
            avgUnitCostMinor: unitCost,
            totalValuationMinor: nextOnHand * unitCost,
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          });

      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'INV_MOV'
      );
      const absQty = Math.abs(delta);
      const movement = await movCol.insert({
        id: generateSecureId('kdx'),
        tenantId: params.actor.tenantId,
        movementNumber: documentNumber,
        movementType: delta > 0 ? 'PHYSICAL_ADJUSTMENT_IN' : 'PHYSICAL_ADJUSTMENT_OUT',
        itemId: item.id,
        warehouseId: warehouse.id,
        quantity: absQty,
        unitCostMinor: unitCost,
        totalValueMinor: absQty * unitCost,
        currency: item.currency,
        balanceAfterQty: nextOnHand,
        avgCostAfterMinor: unitCost,
        referenceDocType: 'MANUAL',
        memo: params.memo.trim(),
        postedByUserId: params.actor.userId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'INVENTORY_MOVEMENT',
        entityId: movement.id,
        action: 'PHYSICAL_INVENTORY_ADJUSTMENT',
        before: { onHandQty: currentOnHand },
        after: { onHandQty: nextOnHand, delta, memo: params.memo.trim() },
      });

      return { balance, movement };
    });
  }

  // --------------------------------------------------------------------------
  // 5. ACTIVOS FIJOS EN CUSTODIA Y DEPRECIACIÓN OPERATIVA LINEAL
  // --------------------------------------------------------------------------

  async registerFixedAsset(params: {
    actor: ErpActorContext;
    assetTag?: string;
    name: string;
    category: FixedAssetCategory;
    serialNumber?: string;
    branchId?: string;
    costCenterId?: string;
    acquisitionDateIso: string;
    acquisitionCostMinor: MinorUnitAmount;
    currency?: CurrencyCode;
    usefulLifeMonths?: number;
    notes?: string;
  }): Promise<FixedAssetRecord> {
    await this.assertInventoryAuthorized(params.actor, 'fixed_asset', 'create', params.branchId);
    if (params.name.trim().length < 2) {
      throw new Error('El nombre del activo fijo es obligatorio.');
    }
    assertSafeMinorAmount(params.acquisitionCostMinor, 'Costo de adquisición');
    if (params.acquisitionCostMinor < 0) {
      throw new Error('El costo de adquisición no puede ser negativo.');
    }
    const usefulLifeMonths = Math.max(1, Math.round(params.usefulLifeMonths ?? 36));

    const col = this.driver.collection<FixedAssetRecord>('fixed_assets');
    const existing = await col.listByTenant(params.actor.tenantId);
    const assetTag = resolveCorrelativeCode(
      existing.map((a) => a.assetTag),
      params.assetTag,
      'ACT',
      3,
      'La etiqueta del activo fijo'
    );
    if (existing.some((a) => a.assetTag === assetTag)) {
      throw new Error(`Ya existe un activo fijo con etiqueta ${assetTag}.`);
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const asset = await col.insert({
        id: generateSecureId('ast'),
        tenantId: params.actor.tenantId,
        assetTag,
        name: params.name.trim(),
        category: params.category,
        serialNumber: params.serialNumber?.trim() || undefined,
        branchId: params.branchId,
        costCenterId: params.costCenterId,
        acquisitionDateIso: params.acquisitionDateIso,
        acquisitionCostMinor: params.acquisitionCostMinor,
        currency: params.currency ?? 'PYG',
        usefulLifeMonths,
        accumulatedDepreciationMinor: 0,
        bookValueMinor: params.acquisitionCostMinor,
        status: 'IN_STOCK',
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'FIXED_ASSET',
        entityId: asset.id,
        action: 'REGISTER_FIXED_ASSET',
        after: asset,
      });

      return asset;
    });
  }

  async assignAssetCustodian(params: {
    actor: ErpActorContext;
    assetId: string;
    employeeId: string;
    note?: string;
  }): Promise<FixedAssetRecord> {
    await this.assertInventoryAuthorized(params.actor, 'fixed_asset', 'update');
    const col = this.driver.collection<FixedAssetRecord>('fixed_assets');
    const existing = await col.findById(params.actor.tenantId, params.assetId);
    if (!existing || existing.status === 'RETIRED') {
      throw new Error('Activo fijo no encontrado o dado de baja.');
    }

    const emp = await this.driver
      .collection<EmployeeProfileRecord>('employee_profiles')
      .findById(params.actor.tenantId, params.employeeId);
    if (!emp) {
      throw new Error('Legajo de custodio no encontrado en RR. HH.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          custodianEmployeeId: emp.id,
          custodianName: emp.fullName,
          status: 'ASSIGNED',
          notes: params.note?.trim() || existing.notes,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'FIXED_ASSET',
        entityId: updated.id,
        action: 'ASSIGN_ASSET_CUSTODIAN',
        before: { custodianEmployeeId: existing.custodianEmployeeId, status: existing.status },
        after: { custodianEmployeeId: emp.id, custodianName: emp.fullName, status: 'ASSIGNED' },
      });

      return updated;
    });
  }

  async postMonthlyDepreciation(params: {
    actor: ErpActorContext;
    assetId: string;
  }): Promise<{ asset: FixedAssetRecord; depreciationPostedMinor: MinorUnitAmount }> {
    await this.assertInventoryAuthorized(params.actor, 'fixed_asset', 'post');
    const col = this.driver.collection<FixedAssetRecord>('fixed_assets');
    const existing = await col.findById(params.actor.tenantId, params.assetId);
    if (!existing || existing.status === 'RETIRED') {
      throw new Error('Activo fijo no encontrado o retirado.');
    }
    if (existing.bookValueMinor <= 0) {
      return { asset: existing, depreciationPostedMinor: 0 };
    }

    const monthlyQuota = Math.max(
      1,
      Math.round(existing.acquisitionCostMinor / existing.usefulLifeMonths)
    );
    const delta = Math.min(monthlyQuota, existing.bookValueMinor);
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const updated = await col.updateWithVersion(
        {
          ...existing,
          accumulatedDepreciationMinor: existing.accumulatedDepreciationMinor + delta,
          bookValueMinor: existing.bookValueMinor - delta,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'INVENTORY_LOGISTICS',
        entityType: 'FIXED_ASSET',
        entityId: updated.id,
        action: 'POST_ASSET_DEPRECIATION',
        before: { bookValueMinor: existing.bookValueMinor },
        after: {
          depreciationPostedMinor: delta,
          bookValueMinor: updated.bookValueMinor,
        },
      });

      return { asset: updated, depreciationPostedMinor: delta };
    });
  }

  // --------------------------------------------------------------------------
  // 6. CONSULTAS, ALERTAS DE REORDEN Y RESUMEN
  // --------------------------------------------------------------------------

  async listStockBalances(
    tenantId: TenantId,
    warehouseId?: string
  ): Promise<StockBalanceRecord[]> {
    const all = await this.driver
      .collection<StockBalanceRecord>('stock_balances')
      .listByTenant(tenantId);
    return all
      .filter((b) => !warehouseId || b.warehouseId === warehouseId)
      .sort((a, b) => b.totalValuationMinor - a.totalValuationMinor);
  }

  async listKardexMovements(
    tenantId: TenantId,
    filter?: { itemId?: string; warehouseId?: string }
  ): Promise<InventoryMovementRecord[]> {
    const all = await this.driver
      .collection<InventoryMovementRecord>('inventory_movements')
      .listByTenant(tenantId);
    return all
      .filter((m) => {
        if (filter?.itemId && m.itemId !== filter.itemId) return false;
        if (filter?.warehouseId && m.warehouseId !== filter.warehouseId) return false;
        return true;
      })
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listFixedAssets(tenantId: TenantId): Promise<FixedAssetRecord[]> {
    const all = await this.driver
      .collection<FixedAssetRecord>('fixed_assets')
      .listByTenant(tenantId);
    return all.sort((a, b) => a.assetTag.localeCompare(b.assetTag));
  }

  async getReorderAlerts(tenantId: TenantId): Promise<ReorderAlertItem[]> {
    const [items, balances] = await Promise.all([
      this.driver.collection<ItemMasterRecord>('items').listByTenant(tenantId),
      this.listStockBalances(tenantId),
    ]);

    const alerts: ReorderAlertItem[] = [];
    for (const item of items) {
      if (!item.active || item.itemType !== 'STOCK_GOOD' || item.reorderPoint <= 0) {
        continue;
      }
      const itemBals = balances.filter((b) => b.itemId === item.id);
      const totalOnHandQty = itemBals.reduce((s, b) => s + b.onHandQty, 0);
      const totalAvailableQty = itemBals.reduce((s, b) => s + b.availableToPromiseQty, 0);
      if (totalAvailableQty <= item.reorderPoint) {
        alerts.push({
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          totalOnHandQty,
          totalAvailableQty,
          reorderPoint: item.reorderPoint,
          deficitQty: Math.max(0, item.reorderPoint - totalAvailableQty),
        });
      }
    }
    return alerts.sort((a, b) => b.deficitQty - a.deficitQty);
  }

  async getSummary(tenantId: TenantId): Promise<InventorySummarySnapshot> {
    const [balances, alerts, movements, assets] = await Promise.all([
      this.listStockBalances(tenantId),
      this.getReorderAlerts(tenantId),
      this.listKardexMovements(tenantId),
      this.listFixedAssets(tenantId),
    ]);

    return {
      balancesCount: balances.length,
      totalUnitsOnHand: balances.reduce((s, b) => s + b.onHandQty, 0),
      totalUnitsReserved: balances.reduce((s, b) => s + b.reservedQty, 0),
      totalValuationPyg: balances
        .filter((b) => b.currency === 'PYG')
        .reduce((s, b) => s + b.totalValuationMinor, 0),
      reorderAlertsCount: alerts.length,
      movementsCount: movements.length,
      fixedAssetsCount: assets.length,
      fixedAssetsBookValuePyg: assets
        .filter((a) => a.currency === 'PYG' && a.status !== 'RETIRED')
        .reduce((s, a) => s + a.bookValueMinor, 0),
    };
  }
}
