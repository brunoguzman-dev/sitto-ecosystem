// ============================================================================
// SITTO ERP — SERVICIO DE VENTAS Y CRM OPERATIVO (ORDER-TO-CASH / O2C + ATP)
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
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
import type {
  BusinessPartnerRecord,
  ItemMasterRecord,
  WarehouseRecord,
} from '@/modules/mdm';
import { InventoryService } from '@/modules/inventory';
import type {
  CommercialSettlementExport,
  DeliveryNoteLine,
  DeliveryNoteRecord,
  SalesLine,
  SalesLineInput,
  SalesOrderRecord,
  SalesQuoteRecord,
} from './types';

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class SalesService {
  private readonly audit: AuditLedgerService;
  private readonly sequences: DocumentSequenceService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly inventory: InventoryService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.inventory = new InventoryService(driver);
  }

  private async assertO2cAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post' | 'export',
    branchId?: string
  ) {
    await this.modules.assertModuleEnabled(actor.tenantId, 'SALES_CRM_O2C');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'SALES_CRM_O2C',
      resource,
      action,
      targetBranchId: branchId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización en Ventas O2C (${resource}:${action}).`);
    }
  }

  private async resolveSalesLines(
    tenantId: TenantId,
    currency: CurrencyCode,
    inputs: SalesLineInput[]
  ): Promise<{ lines: SalesLine[]; totalMinor: MinorUnitAmount }> {
    if (inputs.length === 0) {
      throw new Error('El documento comercial requiere al menos una línea.');
    }
    const itemsCol = this.driver.collection<ItemMasterRecord>('items');
    const whCol = this.driver.collection<WarehouseRecord>('warehouses');

    const lines: SalesLine[] = [];
    let totalMinor = 0;

    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      if (!Number.isInteger(inp.quantity) || inp.quantity <= 0) {
        throw new Error(`Línea #${i + 1}: la cantidad debe ser un entero positivo.`);
      }

      const item = await itemsCol.findById(tenantId, inp.itemId);
      if (!item || !item.active) {
        throw new Error(`Línea #${i + 1}: ítem no encontrado o inactivo en MDM.`);
      }
      if (item.currency !== currency) {
        throw new Error(
          `Línea #${i + 1}: la moneda del ítem ${item.sku} (${item.currency}) no coincide con la venta (${currency}).`
        );
      }

      const unitPrice = inp.unitPriceMinor ?? item.listPriceMinor;
      assertSafeMinorAmount(unitPrice, `Precio unitario línea #${i + 1}`);
      if (unitPrice < 0) {
        throw new Error(`Línea #${i + 1}: el precio unitario no puede ser negativo.`);
      }

      const warehouseId = inp.warehouseId ?? item.defaultWarehouseId;
      if (item.itemType === 'STOCK_GOOD') {
        if (!warehouseId) {
          throw new Error(
            `Línea #${i + 1} (${item.sku}): un bien inventariable requiere indicar almacén de despacho.`
          );
        }
        const wh = await whCol.findById(tenantId, warehouseId);
        if (!wh || !wh.active) {
          throw new Error(`Línea #${i + 1}: el almacén indicado no existe o está inactivo.`);
        }
      }

      const lineTotalMinor = inp.quantity * unitPrice;
      totalMinor += lineTotalMinor;
      lines.push({
        lineNo: i + 1,
        itemId: item.id,
        sku: item.sku,
        itemName: item.name,
        itemType: item.itemType,
        warehouseId,
        quantity: inp.quantity,
        deliveredQty: 0,
        unitPriceMinor: unitPrice,
        lineTotalMinor,
      });
    }

    return { lines, totalMinor };
  }

  // --------------------------------------------------------------------------
  // 1. COTIZACIÓN COMERCIAL (QUOTE / COT-YYYY-XXXXXX)
  // --------------------------------------------------------------------------

  async createQuote(params: {
    actor: ErpActorContext;
    customerPartnerId: string;
    lines: SalesLineInput[];
    currency?: CurrencyCode;
    branchId?: string;
    costCenterId?: string;
    validDays?: number;
    notes?: string;
  }): Promise<SalesQuoteRecord> {
    await this.assertO2cAuthorized(params.actor, 'sales_quote', 'create', params.branchId);

    const customer = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, params.customerPartnerId);
    if (
      !customer ||
      !customer.active ||
      (!customer.roles.includes('CUSTOMER') && !customer.roles.includes('LEAD'))
    ) {
      throw new Error(
        'El Socio de Negocio debe existir en MDM con rol de Cliente (CUSTOMER) o Prospecto (LEAD).'
      );
    }

    const currency = params.currency ?? 'PYG';
    const { lines, totalMinor } = await this.resolveSalesLines(
      params.actor.tenantId,
      currency,
      params.lines
    );

    const nowUtc = new Date().toISOString();
    const validUntilIso = addDaysIso(nowUtc.slice(0, 10), Math.max(1, params.validDays ?? 15));

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'QT'
      );

      const quote = await this.driver.collection<SalesQuoteRecord>('sales_quotes').insert({
        id: generateSecureId('qt'),
        tenantId: params.actor.tenantId,
        documentNumber,
        customerPartnerId: customer.id,
        customerName: customer.name,
        branchId: params.branchId,
        costCenterId: params.costCenterId,
        currency,
        lines,
        totalMinor,
        validUntilIso,
        status: 'OPEN',
        salesRepUserId: params.actor.userId,
        convertedOrderId: null,
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SALES_CRM_O2C',
        entityType: 'SALES_QUOTE',
        entityId: quote.id,
        action: 'CREATE_SALES_QUOTE',
        after: {
          documentNumber: quote.documentNumber,
          customerName: quote.customerName,
          totalMinor: quote.totalMinor,
        },
      });

      return quote;
    });
  }

  // --------------------------------------------------------------------------
  // 2. PEDIDO DE VENTA (SO / PV-YYYY-XXXXXX) CON RESERVA ATP Y CONTROL CRÉDITO
  // --------------------------------------------------------------------------

  async confirmSalesOrder(params: {
    actor: ErpActorContext;
    quoteId?: string;
    customerPartnerId?: string;
    lines?: SalesLineInput[];
    currency?: CurrencyCode;
    branchId?: string;
    costCenterId?: string;
    orderDateIso?: string;
    notes?: string;
  }): Promise<SalesOrderRecord> {
    await this.assertO2cAuthorized(params.actor, 'sales_order', 'create', params.branchId);

    let sourceQuote: SalesQuoteRecord | null = null;
    let customerPartnerId = params.customerPartnerId;
    let currency: CurrencyCode = params.currency ?? 'PYG';
    let lines: SalesLine[];
    let totalMinor: MinorUnitAmount;

    if (params.quoteId) {
      sourceQuote = await this.driver
        .collection<SalesQuoteRecord>('sales_quotes')
        .findById(params.actor.tenantId, params.quoteId);
      if (!sourceQuote || (sourceQuote.status !== 'OPEN' && sourceQuote.status !== 'ACCEPTED')) {
        throw new Error('La cotización no existe o ya fue convertida/rechazada.');
      }
      customerPartnerId = sourceQuote.customerPartnerId;
      currency = sourceQuote.currency;
      lines = sourceQuote.lines.map((l) => ({ ...l, deliveredQty: 0 }));
      totalMinor = sourceQuote.totalMinor;
    } else {
      if (!customerPartnerId) {
        throw new Error('Debés indicar el cliente del Pedido de Venta.');
      }
      const res = await this.resolveSalesLines(
        params.actor.tenantId,
        currency,
        params.lines ?? []
      );
      lines = res.lines;
      totalMinor = res.totalMinor;
    }

    const customer = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, customerPartnerId!);
    if (!customer || !customer.active) {
      throw new Error('Cliente no encontrado o inactivo en MDM.');
    }

    // Control de Límite de Crédito interno (para PYG si el cliente tiene tope > 0)
    if (currency === 'PYG' && customer.creditLimitPyg > 0) {
      const openOrders = (
        await this.driver
          .collection<SalesOrderRecord>('sales_orders')
          .listByTenant(params.actor.tenantId)
      ).filter(
        (o) =>
          o.customerPartnerId === customer.id &&
          o.currency === 'PYG' &&
          o.status !== 'VOIDED' &&
          o.status !== 'SETTLED_COMMERCIAL'
      );
      const currentExposure = openOrders.reduce((sum, o) => sum + o.totalMinor, 0);
      if (currentExposure + totalMinor > customer.creditLimitPyg) {
        throw new Error(
          `Límite de crédito excedido para ${customer.name}: exposición actual Gs. ${currentExposure} + pedido Gs. ${totalMinor} supera el tope Gs. ${customer.creditLimitPyg}.`
        );
      }
    }

    const nowUtc = new Date().toISOString();
    const orderDateIso = params.orderDateIso ?? nowUtc.slice(0, 10);
    const receivableDueDateIso = addDaysIso(orderDateIso, customer.paymentTermsDays);

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'SO'
      );
      const orderId = generateSecureId('so');

      // Reserva atómica ATP de TODOS los bienes inventariables (si alguno falla, rollback completo)
      for (const line of lines) {
        if (line.itemType === 'STOCK_GOOD' && line.warehouseId) {
          await this.inventory.reserveStockAtp({
            actor: params.actor,
            itemId: line.itemId,
            warehouseId: line.warehouseId,
            quantity: line.quantity,
            referenceDocId: orderId,
          });
        }
      }

      const order = await this.driver.collection<SalesOrderRecord>('sales_orders').insert({
        id: orderId,
        tenantId: params.actor.tenantId,
        documentNumber,
        quoteId: sourceQuote?.id,
        customerPartnerId: customer.id,
        customerName: customer.name,
        branchId: params.branchId ?? sourceQuote?.branchId,
        costCenterId: params.costCenterId ?? sourceQuote?.costCenterId,
        currency,
        lines,
        totalMinor,
        status: 'CONFIRMED_ATP',
        salesRepUserId: params.actor.userId,
        creditLimitChecked: true,
        receivableDueDateIso,
        externalInvoicingExportedAtUtc: null,
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      if (sourceQuote) {
        await this.driver
          .collection<SalesQuoteRecord>('sales_quotes')
          .updateWithVersion(
            {
              ...sourceQuote,
              status: 'CONVERTED_TO_SO',
              convertedOrderId: order.id,
              updatedAtUtc: nowUtc,
            },
            sourceQuote.version
          );
      }

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SALES_CRM_O2C',
        entityType: 'SALES_ORDER',
        entityId: order.id,
        action: 'CONFIRM_SALES_ORDER_ATP',
        after: {
          documentNumber: order.documentNumber,
          customerName: order.customerName,
          totalMinor: order.totalMinor,
          receivableDueDateIso,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'SALES_ORDER',
        aggregateId: order.id,
        eventType: 'erp.o2c.sales_order_confirmed',
        payload: {
          salesOrderId: order.id,
          documentNumber: order.documentNumber,
          totalMinor: order.totalMinor,
          currency: order.currency,
        },
      });

      return order;
    });
  }

  // --------------------------------------------------------------------------
  // 3. ORDEN DE DESPACHO / ENTREGA (DN / ENT-YYYY-XXXXXX -> KARDEX + COGS)
  // --------------------------------------------------------------------------

  async postDeliveryNote(params: {
    actor: ErpActorContext;
    salesOrderId: string;
    deliverLines: { lineNo: number; quantityDelivered: number }[];
    notes?: string;
  }): Promise<{ delivery: DeliveryNoteRecord; salesOrder: SalesOrderRecord }> {
    const soCol = this.driver.collection<SalesOrderRecord>('sales_orders');
    const so = await soCol.findById(params.actor.tenantId, params.salesOrderId);
    if (!so) {
      throw new Error('Pedido de Venta no encontrado.');
    }
    await this.assertO2cAuthorized(params.actor, 'delivery_note', 'post', so.branchId);

    if (so.status !== 'CONFIRMED_ATP' && so.status !== 'PARTIALLY_DELIVERED') {
      throw new Error(`El pedido ${so.documentNumber} no admite despachos en estado ${so.status}.`);
    }
    if (params.deliverLines.length === 0) {
      throw new Error('Indicá al menos una línea para despachar.');
    }

    const itemsCol = this.driver.collection<ItemMasterRecord>('items');
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'DN'
      );
      const dnId = generateSecureId('dn');
      const updatedSoLines = so.lines.map((l) => ({ ...l }));
      const dnLines: DeliveryNoteLine[] = [];
      let totalRevenueMinor = 0;
      let totalCogsMinor = 0;

      for (const del of params.deliverLines) {
        if (!Number.isInteger(del.quantityDelivered) || del.quantityDelivered <= 0) {
          throw new Error(`Línea #${del.lineNo}: la cantidad despachada debe ser positiva.`);
        }
        const soLine = updatedSoLines.find((l) => l.lineNo === del.lineNo);
        if (!soLine) {
          throw new Error(`Línea #${del.lineNo} no existe en pedido ${so.documentNumber}.`);
        }
        const pending = soLine.quantity - soLine.deliveredQty;
        if (del.quantityDelivered > pending) {
          throw new Error(
            `Sobre-despacho bloqueado en línea #${del.lineNo} (${soLine.sku}): pendiente ${pending}, intentado ${del.quantityDelivered}.`
          );
        }

        let unitCostMinor = 0;
        let kardexMovementId: string | undefined;

        if (soLine.itemType === 'STOCK_GOOD' && soLine.warehouseId) {
          const kdx = await this.inventory.postIssue({
            actor: params.actor,
            itemId: soLine.itemId,
            warehouseId: soLine.warehouseId,
            quantity: del.quantityDelivered,
            consumeReservedQty: del.quantityDelivered,
            referenceDocType: 'DN',
            referenceDocId: dnId,
            memo: `Despacho ${documentNumber} s/ ${so.documentNumber} (${so.customerName})`,
          });
          unitCostMinor = kdx.movement.unitCostMinor;
          kardexMovementId = kdx.movement.id;
        } else {
          const item = await itemsCol.findById(params.actor.tenantId, soLine.itemId);
          unitCostMinor = item?.standardCostMinor ?? 0;
        }

        soLine.deliveredQty += del.quantityDelivered;
        const lineTotalMinor = del.quantityDelivered * soLine.unitPriceMinor;
        const cogsTotalMinor = del.quantityDelivered * unitCostMinor;
        totalRevenueMinor += lineTotalMinor;
        totalCogsMinor += cogsTotalMinor;

        dnLines.push({
          lineNo: soLine.lineNo,
          itemId: soLine.itemId,
          sku: soLine.sku,
          warehouseId: soLine.warehouseId,
          quantityDelivered: del.quantityDelivered,
          unitPriceMinor: soLine.unitPriceMinor,
          unitCostMinor,
          lineTotalMinor,
          cogsTotalMinor,
          kardexMovementId,
        });
      }

      const fullyDelivered = updatedSoLines.every((l) => l.deliveredQty === l.quantity);
      const updatedSo = await soCol.updateWithVersion(
        {
          ...so,
          lines: updatedSoLines,
          status: fullyDelivered ? 'DELIVERED' : 'PARTIALLY_DELIVERED',
          updatedAtUtc: nowUtc,
        },
        so.version
      );

      const delivery = await this.driver
        .collection<DeliveryNoteRecord>('delivery_notes')
        .insert({
          id: dnId,
          tenantId: params.actor.tenantId,
          documentNumber,
          salesOrderId: so.id,
          salesOrderNumber: so.documentNumber,
          customerPartnerId: so.customerPartnerId,
          customerName: so.customerName,
          dispatchedByUserId: params.actor.userId,
          lines: dnLines,
          totalRevenueMinor,
          totalCogsMinor,
          currency: so.currency,
          notes: params.notes?.trim() || undefined,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SALES_CRM_O2C',
        entityType: 'DELIVERY_NOTE',
        entityId: delivery.id,
        action: 'POST_DELIVERY_NOTE',
        after: {
          documentNumber: delivery.documentNumber,
          salesOrderNumber: so.documentNumber,
          totalRevenueMinor,
          totalCogsMinor,
          grossMarginMinor: totalRevenueMinor - totalCogsMinor,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'DELIVERY_NOTE',
        aggregateId: delivery.id,
        eventType: 'erp.o2c.delivery_posted',
        payload: {
          deliveryNumber: delivery.documentNumber,
          salesOrderId: so.id,
          totalRevenueMinor,
          totalCogsMinor,
          currency: so.currency,
        },
      });

      return { delivery, salesOrder: updatedSo };
    });
  }

  // --------------------------------------------------------------------------
  // 4. LIQUIDACIÓN COMERCIAL EXPORTABLE (AL FACTURADOR EXTERNO — SIN SIFEN)
  // --------------------------------------------------------------------------

  async exportCommercialSettlement(params: {
    actor: ErpActorContext;
    salesOrderId: string;
  }): Promise<{ payload: CommercialSettlementExport; salesOrder: SalesOrderRecord }> {
    const soCol = this.driver.collection<SalesOrderRecord>('sales_orders');
    const so = await soCol.findById(params.actor.tenantId, params.salesOrderId);
    if (!so) {
      throw new Error('Pedido de Venta no encontrado para liquidación comercial.');
    }
    await this.assertO2cAuthorized(params.actor, 'sales_order', 'update', so.branchId);
    if (so.status !== 'DELIVERED' && so.status !== 'SETTLED_COMMERCIAL') {
      throw new Error(
        `Solo se puede exportar la liquidación comercial de pedidos entregados (estado actual: ${so.status}).`
      );
    }

    const customer = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, so.customerPartnerId);

    const nowUtc = new Date().toISOString();
    const lines = so.lines.map((l) => ({
      lineNo: l.lineNo,
      sku: l.sku,
      description: l.itemName,
      quantity: l.deliveredQty,
      unitPriceMinor: l.unitPriceMinor,
      lineTotalMinor: l.deliveredQty * l.unitPriceMinor,
    }));

    const csvHeader = 'pedido,cliente_codigo,cliente_nombre,linea,sku,descripcion,cantidad,precio_unit,total,moneda';
    const csvRows = lines.map((l) =>
      [
        so.documentNumber,
        customer?.code ?? so.customerPartnerId,
        so.customerName,
        l.lineNo,
        l.sku,
        l.description,
        l.quantity,
        l.unitPriceMinor,
        l.lineTotalMinor,
        so.currency,
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const updatedSo = await this.driver.runInTransaction(async () => {
      const saved = await soCol.updateWithVersion(
        {
          ...so,
          status: 'SETTLED_COMMERCIAL',
          externalInvoicingExportedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        so.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'SALES_CRM_O2C',
        entityType: 'SALES_ORDER',
        entityId: saved.id,
        action: 'EXPORT_COMMERCIAL_SETTLEMENT',
        after: {
          documentNumber: saved.documentNumber,
          exportedAtUtc: nowUtc,
          totalMinor: saved.totalMinor,
        },
      });

      return saved;
    });

    return {
      payload: {
        disclaimer:
          'Liquidación comercial operativa generada por Sitto ERP. No constituye factura fiscal electrónica (SIFEN/DNIT); importar en el facturador tributario externo de la empresa.',
        exportedAtUtc: nowUtc,
        salesOrderNumber: so.documentNumber,
        customerCode: customer?.code ?? so.customerPartnerId,
        customerName: so.customerName,
        customerTaxIdOpt: customer?.taxIdOpt,
        currency: so.currency,
        totalMinor: so.totalMinor,
        receivableDueDateIso: so.receivableDueDateIso,
        lines,
        csv: [csvHeader, ...csvRows].join('\n'),
      },
      salesOrder: updatedSo,
    };
  }

  async listQuotes(tenantId: TenantId): Promise<SalesQuoteRecord[]> {
    const all = await this.driver
      .collection<SalesQuoteRecord>('sales_quotes')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listSalesOrders(tenantId: TenantId): Promise<SalesOrderRecord[]> {
    const all = await this.driver
      .collection<SalesOrderRecord>('sales_orders')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listDeliveryNotes(tenantId: TenantId): Promise<DeliveryNoteRecord[]> {
    const all = await this.driver
      .collection<DeliveryNoteRecord>('delivery_notes')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }
}
