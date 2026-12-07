// ============================================================================
// SITTO ERP — SERVICIO DE COMPRAS (PROCURE-TO-PAY / P2P + 3-WAY MATCH)
// ============================================================================

import {
  ApprovalWorkflowService,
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
  GoodsReceiptLine,
  GoodsReceiptRecord,
  PurchaseLine,
  PurchaseLineInput,
  PurchaseOrderRecord,
  PurchaseRequisitionRecord,
  ThreeWayMatchResult,
} from './types';

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export class PurchasingService {
  private readonly audit: AuditLedgerService;
  private readonly sequences: DocumentSequenceService;
  private readonly approvals: ApprovalWorkflowService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly inventory: InventoryService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
    this.approvals = new ApprovalWorkflowService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.inventory = new InventoryService(driver);
  }

  private async assertP2pAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'approve' | 'post',
    branchId?: string
  ) {
    await this.modules.assertModuleEnabled(actor.tenantId, 'PURCHASING_P2P');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'PURCHASING_P2P',
      resource,
      action,
      targetBranchId: branchId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización en Compras P2P (${resource}:${action}).`);
    }
  }

  private async resolveLines(
    tenantId: TenantId,
    currency: CurrencyCode,
    inputs: PurchaseLineInput[]
  ): Promise<{ lines: PurchaseLine[]; totalMinor: MinorUnitAmount }> {
    if (inputs.length === 0) {
      throw new Error('El documento de compra requiere al menos una línea.');
    }
    const itemsCol = this.driver.collection<ItemMasterRecord>('items');
    const whCol = this.driver.collection<WarehouseRecord>('warehouses');

    const lines: PurchaseLine[] = [];
    let totalMinor = 0;

    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      if (!Number.isInteger(inp.quantity) || inp.quantity <= 0) {
        throw new Error(`Línea #${i + 1}: la cantidad debe ser un entero positivo.`);
      }
      assertSafeMinorAmount(inp.unitCostMinor, `Costo unitario línea #${i + 1}`);
      if (inp.unitCostMinor < 0) {
        throw new Error(`Línea #${i + 1}: el costo unitario no puede ser negativo.`);
      }

      const [item, wh] = await Promise.all([
        itemsCol.findById(tenantId, inp.itemId),
        whCol.findById(tenantId, inp.warehouseId),
      ]);
      if (!item || !item.active) {
        throw new Error(`Línea #${i + 1}: ítem no encontrado o inactivo en MDM.`);
      }
      if (item.currency !== currency) {
        throw new Error(
          `Línea #${i + 1}: la moneda del ítem ${item.sku} (${item.currency}) no coincide con el documento (${currency}).`
        );
      }
      if (!wh || !wh.active) {
        throw new Error(`Línea #${i + 1}: almacén destino no encontrado o inactivo.`);
      }

      const lineTotalMinor = inp.quantity * inp.unitCostMinor;
      totalMinor += lineTotalMinor;
      lines.push({
        lineNo: i + 1,
        itemId: item.id,
        sku: item.sku,
        itemName: item.name,
        itemType: item.itemType,
        warehouseId: wh.id,
        quantity: inp.quantity,
        receivedQty: 0,
        unitCostMinor: inp.unitCostMinor,
        lineTotalMinor,
      });
    }

    return { lines, totalMinor };
  }

  // --------------------------------------------------------------------------
  // 1. SOLICITUD DE COMPRA (PR / SC-YYYY-XXXXXX) + APROBACIÓN SoD
  // --------------------------------------------------------------------------

  async createRequisition(params: {
    actor: ErpActorContext;
    lines: PurchaseLineInput[];
    currency?: CurrencyCode;
    costCenterId?: string;
    branchId?: string;
    justification: string;
  }): Promise<PurchaseRequisitionRecord> {
    await this.assertP2pAuthorized(
      params.actor,
      'purchase_requisition',
      'create',
      params.branchId
    );
    if (params.justification.trim().length < 4) {
      throw new Error('Ingresá una justificación operativa para la solicitud de compra.');
    }

    const currency = params.currency ?? 'PYG';
    const { lines, totalMinor } = await this.resolveLines(
      params.actor.tenantId,
      currency,
      params.lines
    );
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'PR'
      );
      const prId = generateSecureId('pr');

      const approval = await this.approvals.submitForApproval({
        actor: params.actor,
        moduleKey: 'PURCHASING_P2P',
        docType: 'PR',
        resourceName: 'purchase_requisition',
        documentId: prId,
        documentNumber,
        amountPyg: totalMinor,
        branchId: params.branchId,
        defaultRequiredRoleCode: 'TEAM_LEADER',
        defaultSodThresholdPyg: 1_000_000,
      });

      const pr = await this.driver
        .collection<PurchaseRequisitionRecord>('purchase_requisitions')
        .insert({
          id: prId,
          tenantId: params.actor.tenantId,
          documentNumber,
          requesterUserId: params.actor.userId,
          costCenterId: params.costCenterId,
          branchId: params.branchId,
          currency,
          lines,
          totalMinor,
          justification: params.justification.trim(),
          status: 'PENDING_APPROVAL',
          approvalRequestId: approval.id,
          decidedByUserId: null,
          convertedPoId: null,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      return pr;
    });
  }

  async decideRequisition(params: {
    actor: ErpActorContext;
    requisitionId: string;
    decision: 'APPROVED' | 'REJECTED';
    note?: string;
  }): Promise<PurchaseRequisitionRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'PURCHASING_P2P');
    const col = this.driver.collection<PurchaseRequisitionRecord>('purchase_requisitions');
    const existing = await col.findById(params.actor.tenantId, params.requisitionId);
    if (!existing || existing.status !== 'PENDING_APPROVAL') {
      throw new Error('Solicitud de compra no encontrada o ya procesada.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      await this.approvals.decide({
        actor: params.actor,
        requestId: existing.approvalRequestId,
        decision: params.decision,
        note: params.note,
      });

      return col.updateWithVersion(
        {
          ...existing,
          status: params.decision,
          decidedByUserId: params.actor.userId,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );
    });
  }

  // --------------------------------------------------------------------------
  // 2. ORDEN DE COMPRA (PO / OC-YYYY-XXXXXX) + APROBACIÓN SoD
  // --------------------------------------------------------------------------

  async createPurchaseOrder(params: {
    actor: ErpActorContext;
    supplierPartnerId: string;
    requisitionId?: string;
    lines?: PurchaseLineInput[];
    currency?: CurrencyCode;
    costCenterId?: string;
    branchId?: string;
    expectedDeliveryDateIso?: string;
    notes?: string;
  }): Promise<PurchaseOrderRecord> {
    await this.assertP2pAuthorized(params.actor, 'purchase_order', 'create', params.branchId);

    const supplier = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, params.supplierPartnerId);
    if (!supplier || !supplier.active || !supplier.roles.includes('SUPPLIER')) {
      throw new Error(
        'El Socio de Negocio seleccionado no existe o no tiene rol de Proveedor (SUPPLIER) en MDM.'
      );
    }

    let sourcePr: PurchaseRequisitionRecord | null = null;
    let currency: CurrencyCode = params.currency ?? 'PYG';
    let resolvedLines: PurchaseLine[];
    let totalMinor: MinorUnitAmount;

    if (params.requisitionId) {
      sourcePr = await this.driver
        .collection<PurchaseRequisitionRecord>('purchase_requisitions')
        .findById(params.actor.tenantId, params.requisitionId);
      if (!sourcePr || sourcePr.status !== 'APPROVED') {
        throw new Error('Solo podés emitir una Orden de Compra desde una Solicitud aprobada.');
      }
      currency = sourcePr.currency;
      resolvedLines = sourcePr.lines.map((l) => ({ ...l, receivedQty: 0 }));
      totalMinor = sourcePr.totalMinor;
    } else {
      const res = await this.resolveLines(
        params.actor.tenantId,
        currency,
        params.lines ?? []
      );
      resolvedLines = res.lines;
      totalMinor = res.totalMinor;
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'PO'
      );
      const poId = generateSecureId('po');

      const approval = await this.approvals.submitForApproval({
        actor: params.actor,
        moduleKey: 'PURCHASING_P2P',
        docType: 'PO',
        resourceName: 'purchase_order',
        documentId: poId,
        documentNumber,
        amountPyg: totalMinor,
        branchId: params.branchId ?? sourcePr?.branchId,
        defaultRequiredRoleCode: 'FINANCE_CONTROLLER',
        defaultSodThresholdPyg: 1_000_000,
      });

      const po = await this.driver.collection<PurchaseOrderRecord>('purchase_orders').insert({
        id: poId,
        tenantId: params.actor.tenantId,
        documentNumber,
        requisitionId: sourcePr?.id,
        supplierPartnerId: supplier.id,
        supplierName: supplier.name,
        costCenterId: params.costCenterId ?? sourcePr?.costCenterId,
        branchId: params.branchId ?? sourcePr?.branchId,
        currency,
        lines: resolvedLines,
        totalMinor,
        status: 'PENDING_APPROVAL',
        approvalRequestId: approval.id,
        createdByUserId: params.actor.userId,
        approvedByUserId: null,
        expectedDeliveryDateIso: params.expectedDeliveryDateIso,
        threeWayMatchStatus: 'PENDING',
        notes: params.notes?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      if (sourcePr) {
        await this.driver
          .collection<PurchaseRequisitionRecord>('purchase_requisitions')
          .updateWithVersion(
            {
              ...sourcePr,
              status: 'CONVERTED_TO_PO',
              convertedPoId: po.id,
              updatedAtUtc: nowUtc,
            },
            sourcePr.version
          );
      }

      return po;
    });
  }

  async decidePurchaseOrder(params: {
    actor: ErpActorContext;
    purchaseOrderId: string;
    decision: 'APPROVED' | 'REJECTED';
    note?: string;
    allowSingleOwnerException?: boolean;
  }): Promise<PurchaseOrderRecord> {
    await this.modules.assertModuleEnabled(params.actor.tenantId, 'PURCHASING_P2P');
    const col = this.driver.collection<PurchaseOrderRecord>('purchase_orders');
    const existing = await col.findById(params.actor.tenantId, params.purchaseOrderId);
    if (!existing || existing.status !== 'PENDING_APPROVAL' || !existing.approvalRequestId) {
      throw new Error('Orden de Compra no encontrada o no está pendiente de aprobación.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      await this.approvals.decide({
        actor: params.actor,
        requestId: existing.approvalRequestId!,
        decision: params.decision,
        note: params.note,
        allowSingleOwnerException: params.allowSingleOwnerException,
      });

      return col.updateWithVersion(
        {
          ...existing,
          status: params.decision === 'APPROVED' ? 'APPROVED' : 'VOIDED',
          approvedByUserId: params.decision === 'APPROVED' ? params.actor.userId : null,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );
    });
  }

  // --------------------------------------------------------------------------
  // 3. RECEPCIÓN EN ALMACÉN (GRN / REC-YYYY-XXXXXX -> ACTUALIZA KARDEX CPP)
  // --------------------------------------------------------------------------

  async postGoodsReceipt(params: {
    actor: ErpActorContext;
    purchaseOrderId: string;
    receivedLines: { lineNo: number; quantityReceived: number }[];
    notes?: string;
  }): Promise<{ receipt: GoodsReceiptRecord; purchaseOrder: PurchaseOrderRecord }> {
    const poCol = this.driver.collection<PurchaseOrderRecord>('purchase_orders');
    const po = await poCol.findById(params.actor.tenantId, params.purchaseOrderId);
    if (!po) {
      throw new Error('Orden de Compra no encontrada.');
    }
    await this.assertP2pAuthorized(params.actor, 'goods_receipt', 'post', po.branchId);

    if (po.status !== 'APPROVED' && po.status !== 'PARTIALLY_RECEIVED') {
      throw new Error(
        `La OC ${po.documentNumber} no admite recepciones en estado ${po.status}.`
      );
    }
    if (params.receivedLines.length === 0) {
      throw new Error('Indicá al menos una línea con cantidad recibida.');
    }

    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'GRN'
      );
      const grnId = generateSecureId('grn');
      const updatedPoLines = po.lines.map((l) => ({ ...l }));
      const grnLines: GoodsReceiptLine[] = [];
      let totalReceivedMinor = 0;

      for (const rec of params.receivedLines) {
        if (!Number.isInteger(rec.quantityReceived) || rec.quantityReceived <= 0) {
          throw new Error(`Línea #${rec.lineNo}: la cantidad recibida debe ser un entero positivo.`);
        }
        const poLine = updatedPoLines.find((l) => l.lineNo === rec.lineNo);
        if (!poLine) {
          throw new Error(`Línea #${rec.lineNo} inexistente en OC ${po.documentNumber}.`);
        }
        const pending = poLine.quantity - poLine.receivedQty;
        if (rec.quantityReceived > pending) {
          throw new Error(
            `Sobre-recepción bloqueada en línea #${rec.lineNo} (${poLine.sku}): pendiente ${pending}, intentado ${rec.quantityReceived}.`
          );
        }

        let kardexMovementId: string | undefined;
        if (poLine.itemType === 'STOCK_GOOD') {
          const kdx = await this.inventory.postReceipt({
            actor: params.actor,
            itemId: poLine.itemId,
            warehouseId: poLine.warehouseId,
            quantity: rec.quantityReceived,
            unitCostMinor: poLine.unitCostMinor,
            referenceDocType: 'GRN',
            referenceDocId: grnId,
            memo: `Recepción ${documentNumber} s/ ${po.documentNumber} (${po.supplierName})`,
          });
          kardexMovementId = kdx.movement.id;
        }

        poLine.receivedQty += rec.quantityReceived;
        const lineTotalMinor = rec.quantityReceived * poLine.unitCostMinor;
        totalReceivedMinor += lineTotalMinor;
        grnLines.push({
          lineNo: poLine.lineNo,
          itemId: poLine.itemId,
          sku: poLine.sku,
          warehouseId: poLine.warehouseId,
          quantityReceived: rec.quantityReceived,
          unitCostMinor: poLine.unitCostMinor,
          lineTotalMinor,
          kardexMovementId,
        });
      }

      const fullyReceived = updatedPoLines.every((l) => l.receivedQty === l.quantity);
      const updatedPo = await poCol.updateWithVersion(
        {
          ...po,
          lines: updatedPoLines,
          status: fullyReceived ? 'FULLY_RECEIVED' : 'PARTIALLY_RECEIVED',
          updatedAtUtc: nowUtc,
        },
        po.version
      );

      const receipt = await this.driver
        .collection<GoodsReceiptRecord>('goods_receipts')
        .insert({
          id: grnId,
          tenantId: params.actor.tenantId,
          documentNumber,
          purchaseOrderId: po.id,
          purchaseOrderNumber: po.documentNumber,
          supplierPartnerId: po.supplierPartnerId,
          warehouseId: grnLines[0].warehouseId,
          receivedByUserId: params.actor.userId,
          lines: grnLines,
          totalReceivedMinor,
          currency: po.currency,
          notes: params.notes?.trim() || undefined,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PURCHASING_P2P',
        entityType: 'GOODS_RECEIPT',
        entityId: receipt.id,
        action: 'POST_GOODS_RECEIPT',
        after: {
          documentNumber: receipt.documentNumber,
          purchaseOrderNumber: po.documentNumber,
          totalReceivedMinor,
          poStatusAfter: updatedPo.status,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'GOODS_RECEIPT',
        aggregateId: receipt.id,
        eventType: 'erp.p2p.goods_received',
        payload: {
          receiptNumber: receipt.documentNumber,
          purchaseOrderId: po.id,
          totalReceivedMinor,
          currency: po.currency,
        },
      });

      return { receipt, purchaseOrder: updatedPo };
    });
  }

  // --------------------------------------------------------------------------
  // 4. CONCILIACIÓN 3-WAY MATCH (OC vs. GRN vs. PRO-FORMA PROVEEDOR — SIN RUC)
  // --------------------------------------------------------------------------

  async performThreeWayMatch(params: {
    actor: ErpActorContext;
    purchaseOrderId: string;
    proformaReferenceCode: string;
    proformaAmountMinor: MinorUnitAmount;
    toleranceMinor?: MinorUnitAmount;
    matchDateIso?: string;
  }): Promise<{ match: ThreeWayMatchResult; purchaseOrder: PurchaseOrderRecord }> {
    const poCol = this.driver.collection<PurchaseOrderRecord>('purchase_orders');
    const po = await poCol.findById(params.actor.tenantId, params.purchaseOrderId);
    if (!po) {
      throw new Error('Orden de Compra no encontrada para 3-Way Match.');
    }
    await this.assertP2pAuthorized(params.actor, 'purchase_order', 'approve', po.branchId);
    assertSafeMinorAmount(params.proformaAmountMinor, 'Monto pro-forma proveedor');
    if (params.proformaReferenceCode.trim().length < 2) {
      throw new Error('Ingresá una referencia de documento comercial o pro-forma del proveedor.');
    }

    const grns = (
      await this.driver
        .collection<GoodsReceiptRecord>('goods_receipts')
        .listByTenant(params.actor.tenantId)
    ).filter((g) => g.purchaseOrderId === po.id);

    const receivedTotalMinor = grns.reduce((sum, g) => sum + g.totalReceivedMinor, 0);
    const qtyComplete = po.lines.every((l) => l.receivedQty === l.quantity);
    const tolerance = Math.max(0, params.toleranceMinor ?? 0);
    const priceVarianceMinor = params.proformaAmountMinor - receivedTotalMinor;

    const issues: string[] = [];
    if (!qtyComplete) {
      issues.push('Existen líneas de la Orden de Compra pendientes de recepción física (GRN).');
    }
    if (receivedTotalMinor !== po.totalMinor) {
      issues.push(
        `El total recibido (${receivedTotalMinor}) difiere del total autorizado en OC (${po.totalMinor}).`
      );
    }
    if (Math.abs(priceVarianceMinor) > tolerance) {
      issues.push(
        `Desvío de monto en 3-Way Match: pro-forma ${params.proformaAmountMinor} vs. recibido ${receivedTotalMinor} (variación ${priceVarianceMinor}).`
      );
    }

    const matched = issues.length === 0;
    const status: 'MATCHED' | 'DISCREPANCY' = matched ? 'MATCHED' : 'DISCREPANCY';

    const supplier = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, po.supplierPartnerId);
    const baseIso = params.matchDateIso ?? new Date().toISOString().slice(0, 10);
    const payableDueDateIso = matched
      ? addDaysIso(baseIso, supplier?.paymentTermsDays ?? 30)
      : undefined;

    const nowUtc = new Date().toISOString();
    const updatedPo = await this.driver.runInTransaction(async () => {
      const saved = await poCol.updateWithVersion(
        {
          ...po,
          status: matched ? 'MATCHED_AP_PROFORMA' : po.status,
          threeWayMatchStatus: status,
          proformaReferenceCode: params.proformaReferenceCode.trim(),
          proformaAmountMinor: params.proformaAmountMinor,
          payableDueDateIso,
          updatedAtUtc: nowUtc,
        },
        po.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PURCHASING_P2P',
        entityType: 'PURCHASE_ORDER',
        entityId: saved.id,
        action: matched ? 'THREE_WAY_MATCH_OK' : 'THREE_WAY_MATCH_DISCREPANCY',
        after: {
          documentNumber: saved.documentNumber,
          poTotalMinor: po.totalMinor,
          receivedTotalMinor,
          proformaAmountMinor: params.proformaAmountMinor,
          issues,
          payableDueDateIso,
        },
      });

      if (matched) {
        await this.outbox.enqueue({
          tenantId: params.actor.tenantId,
          aggregateType: 'PURCHASE_ORDER',
          aggregateId: saved.id,
          eventType: 'erp.p2p.three_way_matched',
          payload: {
            purchaseOrderId: saved.id,
            documentNumber: saved.documentNumber,
            supplierPartnerId: saved.supplierPartnerId,
            amountMinor: params.proformaAmountMinor,
            currency: saved.currency,
            payableDueDateIso,
          },
        });
      }

      return saved;
    });

    return {
      match: {
        matched,
        purchaseOrderId: po.id,
        poTotalMinor: po.totalMinor,
        receivedTotalMinor,
        proformaAmountMinor: params.proformaAmountMinor,
        priceVarianceMinor,
        qtyComplete,
        issues,
        status,
      },
      purchaseOrder: updatedPo,
    };
  }

  async listRequisitions(tenantId: TenantId): Promise<PurchaseRequisitionRecord[]> {
    const all = await this.driver
      .collection<PurchaseRequisitionRecord>('purchase_requisitions')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listPurchaseOrders(tenantId: TenantId): Promise<PurchaseOrderRecord[]> {
    const all = await this.driver
      .collection<PurchaseOrderRecord>('purchase_orders')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }

  async listGoodsReceipts(tenantId: TenantId): Promise<GoodsReceiptRecord[]> {
    const all = await this.driver
      .collection<GoodsReceiptRecord>('goods_receipts')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc));
  }
}
