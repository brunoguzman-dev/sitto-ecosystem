// ============================================================================
// SITTO ERP — MÓDULO 05: SERVICIO COMPRAS A/P Y LANDED COSTS (GATE 05)
// ============================================================================

import {
  AuditLedgerService,
  ErpDecimal,
  OutboxService,
  PARAGUAY_TAX_PRESETS,
  SAP_OBJ_TYPE,
  TaxAndWhtEngine,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  type CostCenterId,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
  type UniversalJournalLineInput,
} from '@/erp/kernel';
import { AccountingService, FinanceAdvancedService } from '@/modules/accounting';
import { InventoryService, type StockBalanceRecord } from '@/modules/inventory';
import { BpAdvancedService, type ItemMasterRecord } from '@/modules/mdm';
import type {
  ApDocumentLine,
  ApDocumentLineInput,
  ApDocumentRecord,
  LandedCostAllocationBy,
  LandedCostAllocationRow,
  LandedCostItemInput,
  LandedCostRecord,
} from './purchasing-ap.types';

export class PurchasingApService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;
  private readonly inventory: InventoryService;
  private readonly bpAdv: BpAdvancedService;
  private readonly taxEngine = new TaxAndWhtEngine();

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
    this.inventory = new InventoryService(driver);
    this.bpAdv = new BpAdvancedService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'post'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'PURCHASING_P2P');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'PURCHASING_P2P',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización Compras A/P (${resource}:${action}).`);
    }
  }

  async listApDocuments(tenantId: TenantId): Promise<ApDocumentRecord[]> {
    return this.driver.collection<ApDocumentRecord>('ap_documents').listByTenant(tenantId);
  }

  async createPurchaseQuotation(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    leadTimeDays: number;
    currency?: CurrencyCode;
    lines: ApDocumentLineInput[];
  }): Promise<ApDocumentRecord> {
    await this.assertAuthorized(params.actor, 'purchase_quotation', 'create');
    const bp = await this.bpAdv.assertBpNotFrozen(
      params.actor.tenantId,
      params.partnerId,
      params.postingDateIso
    );
    const currency = params.currency ?? 'PYG';
    const col = this.driver.collection<ApDocumentRecord>('ap_documents');
    const existing = await col.listByTenant(params.actor.tenantId);

    const lines: ApDocumentLine[] = [];
    let netTotalMinor = 0;
    for (let i = 0; i < params.lines.length; i += 1) {
      const l = params.lines[i];
      const item = await this.driver
        .collection<ItemMasterRecord>('items')
        .findById(params.actor.tenantId, l.itemId);
      if (!item) throw new Error('Ítem de oferta de compra no encontrado.');
      const net = l.quantity * l.unitCostMinor;
      netTotalMinor += net;
      lines.push({
        lineNo: i + 1,
        itemId: item.id,
        sku: item.sku,
        itemName: item.name,
        warehouseId: l.warehouseId,
        quantity: l.quantity,
        unitCostMinor: l.unitCostMinor,
        taxPreset: l.taxPreset ?? 'IVA10',
        netTotalMinor: net,
        taxTotalMinor: 0,
        grossTotalMinor: net,
        varianceMinor: 0,
      });
    }

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('rfq'),
      tenantId: params.actor.tenantId,
      documentNumber: `RFQ-${params.postingDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`,
      sapObjType: SAP_OBJ_TYPE.PURCHASE_QUOTATION,
      docType: 'AP_QUOTATION',
      partnerId: bp.id,
      partnerName: bp.name,
      postingDateIso: params.postingDateIso,
      dueDateIso: params.postingDateIso,
      currency,
      leadTimeDays: params.leadTimeDays,
      lines,
      netTotalMinor,
      taxTotalMinor: 0,
      grossTotalMinor: netTotalMinor,
      downPaymentDrawnMinor: 0,
      openMinor: 0,
      status: 'OPEN',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async comparePurchaseQuotations(quotationIds: string[], tenantId: TenantId) {
    const col = this.driver.collection<ApDocumentRecord>('ap_documents');
    const quotes: ApDocumentRecord[] = [];
    for (const id of quotationIds) {
      const q = await col.findById(tenantId, id);
      if (q && q.docType === 'AP_QUOTATION') quotes.push(q);
    }
    return quotes
      .map((q) => ({
        quotationId: q.id,
        documentNumber: q.documentNumber,
        partnerId: q.partnerId,
        partnerName: q.partnerName,
        netTotalMinor: q.netTotalMinor,
        leadTimeDays: q.leadTimeDays ?? 0,
        // Score compuesto menor es mejor (prioriza precio y penaliza días de entrega)
        compositeScore: q.netTotalMinor + (q.leadTimeDays ?? 0) * 1000,
      }))
      .sort((a, b) => a.compositeScore - b.compositeScore);
  }

  async createApDownPayment(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    currency?: CurrencyCode;
    netAmountMinor: MinorUnitAmount;
  }): Promise<ApDocumentRecord> {
    await this.assertAuthorized(params.actor, 'ap_down_payment', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);
    const bp = await this.bpAdv.assertBpNotFrozen(
      params.actor.tenantId,
      params.partnerId,
      params.postingDateIso
    );
    const currency = params.currency ?? 'PYG';
    const taxCalc = this.taxEngine.calculateLineTaxes({
      amount: ErpDecimal.fromMinorUnits(params.netAmountMinor, currency, 6),
      taxMode: 'NET',
      components: PARAGUAY_TAX_PRESETS.IVA10,
      taxDateIso: params.postingDateIso,
      currency,
    });
    const netMinor = ErpDecimal.from(taxCalc.netAmount, 6).toSafeMinorNumber(currency, 'HALF_UP');
    const taxMinor = ErpDecimal.from(taxCalc.totalTax, 6).toSafeMinorNumber(currency, 'HALF_UP');
    const grossMinor = netMinor + taxMinor;

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<ApDocumentRecord>('ap_documents');
      const existing = await col.listByTenant(params.actor.tenantId);
      const id = generateSecureId('apdp');
      const documentNumber = `ANTC-${params.postingDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(6, '0')}`;

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'AP_DP',
        sourceDocId: id,
        memo: `Anticipo a Proveedor ${documentNumber} — ${bp.name}`,
        lines: [
          { accountCode: '1.1.08', partnerId: bp.id, debitMinor: netMinor, creditMinor: 0, currency },
          { accountCode: '1.1.05', debitMinor: taxMinor, creditMinor: 0, currency },
          { accountCode: '2.1.01', partnerId: bp.id, debitMinor: 0, creditMinor: grossMinor, currency },
        ],
      });

      const nowUtc = new Date().toISOString();
      return col.insert({
        id,
        tenantId: params.actor.tenantId,
        documentNumber,
        sapObjType: SAP_OBJ_TYPE.AP_DOWN_PAYMENT,
        docType: 'AP_DOWN_PAYMENT',
        partnerId: bp.id,
        partnerName: bp.name,
        postingDateIso: params.postingDateIso,
        dueDateIso: params.postingDateIso,
        currency,
        lines: [],
        netTotalMinor: netMinor,
        taxTotalMinor: taxMinor,
        grossTotalMinor: grossMinor,
        downPaymentDrawnMinor: 0,
        openMinor: netMinor,
        journalEntryId: je.id,
        status: 'OPEN',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });
  }

  async createApInvoice(params: {
    actor: ErpActorContext;
    partnerId: string;
    vendorInvoiceRef: string;
    postingDateIso: string;
    dueDateIso?: string;
    currency?: CurrencyCode;
    lines: ApDocumentLineInput[];
    fromGrpoId?: string;
    directStockReceive?: boolean;
    downPaymentId?: string;
    costCenterId?: CostCenterId;
  }): Promise<ApDocumentRecord> {
    await this.assertAuthorized(params.actor, 'ap_invoice', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);
    const bp = await this.bpAdv.assertBpNotFrozen(
      params.actor.tenantId,
      params.partnerId,
      params.postingDateIso
    );

    const col = this.driver.collection<ApDocumentRecord>('ap_documents');
    const existing = await col.listByTenant(params.actor.tenantId);
    const refNorm = params.vendorInvoiceRef.trim().toUpperCase();
    if (
      existing.some(
        (d) =>
          d.status !== 'VOIDED' &&
          d.docType === 'AP_INVOICE' &&
          d.partnerId === bp.id &&
          d.vendorInvoiceRef === refNorm
      )
    ) {
      throw new Error(
        `PUR_DUPLICATE_VENDOR_INVOICE_REF: Referencia de factura proveedor '${refNorm}' ya registrada para ${bp.name}.`
      );
    }

    const currency = params.currency ?? 'PYG';
    return this.driver.runInTransaction(async () => {
      const id = generateSecureId('apinv');
      const documentNumber = `FC-${params.postingDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(6, '0')}`;

      const computedLines: ApDocumentLine[] = [];
      let netStockOrExp = 0;
      let taxTotal = 0;
      let varianceInventoryMinor = 0;
      let varianceCogsMinor = 0;
      let stockPortionMinor = 0;
      let servicePortionMinor = 0;

      for (let i = 0; i < params.lines.length; i += 1) {
        const l = params.lines[i];
        if (l.orderedQuantity !== undefined && l.quantity > l.orderedQuantity) {
          throw new Error(
            `PUR_OVER_RECEIPT_NOT_ALLOWED: Cantidad facturada (${l.quantity}) excede la ordenada (${l.orderedQuantity}).`
          );
        }
        const item = await this.driver
          .collection<ItemMasterRecord>('items')
          .findById(params.actor.tenantId, l.itemId);
        if (!item) throw new Error('Ítem de factura de proveedor no encontrado.');

        const lineNet = l.quantity * l.unitCostMinor;
        const taxPreset = l.taxPreset ?? 'IVA10';
        const taxCalc = this.taxEngine.calculateLineTaxes({
          amount: ErpDecimal.fromMinorUnits(lineNet, currency, 6),
          taxMode: 'NET',
          components: PARAGUAY_TAX_PRESETS[taxPreset],
          taxDateIso: params.postingDateIso,
          currency,
        });
        const lineTax = ErpDecimal.from(taxCalc.totalTax, 6).toSafeMinorNumber(currency, 'HALF_UP');

        if (params.directStockReceive && item.itemType === 'STOCK_GOOD' && l.warehouseId) {
          await this.inventory.postReceipt({
            actor: params.actor,
            itemId: item.id,
            warehouseId: l.warehouseId,
            quantity: l.quantity,
            unitCostMinor: l.unitCostMinor,
            referenceDocType: 'PO',
            referenceDocId: id,
            memo: `Compra directa ${documentNumber}`,
          });
        }

        // Diferencia entre GRPO y Factura cuando fromGrpoId está presente
        const grpoBase = l.grpoUnitCostMinor !== undefined ? l.quantity * l.grpoUnitCostMinor : lineNet;
        const diff = lineNet - grpoBase;

        if (params.fromGrpoId && item.itemType === 'STOCK_GOOD') {
          stockPortionMinor += grpoBase;
          if (diff !== 0) {
            const bal = l.warehouseId
              ? await this.driver
                  .collection<StockBalanceRecord>('stock_balances')
                  .findById(params.actor.tenantId, `stk_${params.actor.tenantId}_${item.id}_${l.warehouseId}`)
              : null;
            const onHand = Math.min(l.quantity, Math.max(0, bal?.onHandQty ?? l.quantity));
            const invShare = Math.round((diff * onHand) / l.quantity);
            varianceInventoryMinor += invShare;
            varianceCogsMinor += diff - invShare;
          }
        } else if (item.itemType === 'STOCK_GOOD') {
          stockPortionMinor += lineNet;
        } else {
          servicePortionMinor += lineNet;
        }

        netStockOrExp += lineNet;
        taxTotal += lineTax;

        computedLines.push({
          lineNo: i + 1,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          warehouseId: l.warehouseId,
          quantity: l.quantity,
          unitCostMinor: l.unitCostMinor,
          taxPreset,
          netTotalMinor: lineNet,
          taxTotalMinor: lineTax,
          grossTotalMinor: lineNet + lineTax,
          varianceMinor: diff,
        });
      }

      const grossTotal = netStockOrExp + taxTotal;
      let dpDrawn = 0;
      if (params.downPaymentId) {
        const dp = await col.findById(params.actor.tenantId, params.downPaymentId);
        if (dp && dp.docType === 'AP_DOWN_PAYMENT' && dp.openMinor > 0) {
          dpDrawn = Math.min(dp.openMinor, netStockOrExp);
          await col.updateWithVersion(
            { ...dp, openMinor: dp.openMinor - dpDrawn, updatedAtUtc: new Date().toISOString() },
            dp.version
          );
        }
      }

      const netApMinor = grossTotal - dpDrawn;
      const jeLines: UniversalJournalLineInput[] = [];
      const invTotal = stockPortionMinor + varianceInventoryMinor;
      if (invTotal > 0) {
        jeLines.push({ accountCode: '1.1.03', debitMinor: invTotal, creditMinor: 0, currency });
      }
      if (servicePortionMinor > 0) {
        jeLines.push({
          accountCode: '5.2.01',
          costCenterId: params.costCenterId,
          debitMinor: servicePortionMinor,
          creditMinor: 0,
          currency,
        });
      }
      if (varianceCogsMinor > 0) {
        jeLines.push({ accountCode: '5.1.02', debitMinor: varianceCogsMinor, creditMinor: 0, currency });
      } else if (varianceCogsMinor < 0) {
        jeLines.push({
          accountCode: '5.1.02',
          debitMinor: 0,
          creditMinor: Math.abs(varianceCogsMinor),
          currency,
        });
      }
      if (taxTotal > 0) {
        jeLines.push({ accountCode: '1.1.05', debitMinor: taxTotal, creditMinor: 0, currency });
      }
      if (dpDrawn > 0) {
        jeLines.push({ accountCode: '1.1.08', partnerId: bp.id, debitMinor: 0, creditMinor: dpDrawn, currency });
      }
      jeLines.push({ accountCode: '2.1.01', partnerId: bp.id, debitMinor: 0, creditMinor: netApMinor, currency });

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'AP_INV',
        sourceDocId: id,
        memo: `Factura Proveedor ${refNorm} (${documentNumber}) — ${bp.name}`,
        lines: jeLines,
      });

      const dueDateIso = params.dueDateIso ?? params.postingDateIso;
      const nowUtc = new Date().toISOString();

      return col.insert({
        id,
        tenantId: params.actor.tenantId,
        documentNumber,
        sapObjType: SAP_OBJ_TYPE.AP_INVOICE,
        docType: 'AP_INVOICE',
        partnerId: bp.id,
        partnerName: bp.name,
        vendorInvoiceRef: refNorm,
        postingDateIso: params.postingDateIso,
        dueDateIso,
        currency,
        fromGrpoId: params.fromGrpoId,
        lines: computedLines,
        netTotalMinor: netStockOrExp,
        taxTotalMinor: taxTotal,
        grossTotalMinor: grossTotal,
        downPaymentDrawnMinor: dpDrawn,
        openMinor: netApMinor,
        journalEntryId: je.id,
        status: netApMinor === 0 ? 'CLOSED' : 'OPEN',
        costCenterId: params.costCenterId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });
  }

  async assertGrpoCanCancel(tenantId: TenantId, grpoId: string): Promise<void> {
    const docs = await this.listApDocuments(tenantId);
    if (docs.some((d) => d.fromGrpoId === grpoId && d.status !== 'VOIDED')) {
      throw new Error(
        `PUR_GRPO_HAS_TARGET_DOCS: La entrada de mercancía '${grpoId}' ya tiene una Factura de Proveedor vinculada.`
      );
    }
  }

  // --------------------------------------------------------------------------
  // MOTOR DE PRECIOS DE ENTREGA / LANDED COSTS (SAP OBJTYPE 69)
  // --------------------------------------------------------------------------

  async postLandedCosts(params: {
    actor: ErpActorContext;
    postingDateIso: string;
    currency?: CurrencyCode;
    allocationMethod: LandedCostAllocationBy;
    components: { name: string; amountMinor: MinorUnitAmount }[];
    items: LandedCostItemInput[];
  }): Promise<LandedCostRecord> {
    await this.assertAuthorized(params.actor, 'landed_costs', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const currency = params.currency ?? 'PYG';
    const totalExtra = params.components.reduce((s, c) => s + c.amountMinor, 0);
    assertSafeMinorAmount(totalExtra, 'Total costos de importación');
    if (totalExtra <= 0 || params.items.length === 0) {
      throw new Error('Landed Costs requiere componentes > 0 y al menos una línea de mercadería.');
    }

    const totalWeight = params.items.reduce((s, it) => {
      if (params.allocationMethod === 'VALUE') return s + it.baseFobTotalMinor;
      if (params.allocationMethod === 'QUANTITY') return s + it.quantity;
      if (params.allocationMethod === 'WEIGHT') return s + (it.weightKg ?? it.quantity);
      return s + 1;
    }, 0);

    return this.driver.runInTransaction(async () => {
      const balCol = this.driver.collection<StockBalanceRecord>('stock_balances');
      const lcCol = this.driver.collection<LandedCostRecord>('landed_costs');
      const existing = await lcCol.listByTenant(params.actor.tenantId);
      const id = generateSecureId('lc');
      const documentNumber = `LC-${params.postingDateIso.slice(0, 4)}-${String(existing.length + 1).padStart(5, '0')}`;

      const allocations: LandedCostAllocationRow[] = [];
      let distributedSoFar = 0;
      let totalToInventory = 0;
      let totalToVariance = 0;

      for (let i = 0; i < params.items.length; i += 1) {
        const line = params.items[i];
        const item = await this.driver
          .collection<ItemMasterRecord>('items')
          .findById(params.actor.tenantId, line.itemId);
        if (!item) throw new Error('Ítem en Landed Costs no encontrado.');

        const weight =
          params.allocationMethod === 'VALUE'
            ? line.baseFobTotalMinor
            : params.allocationMethod === 'QUANTITY'
              ? line.quantity
              : params.allocationMethod === 'WEIGHT'
                ? (line.weightKg ?? line.quantity)
                : 1;

        const share =
          i === params.items.length - 1
            ? totalExtra - distributedSoFar
            : ErpDecimal.fromMinorUnits(totalExtra, currency, 8)
                .mul(weight, 8)
                .div(totalWeight, 8)
                .toSafeMinorNumber(currency, 'HALF_UP');
        distributedSoFar += share;

        const balId = `stk_${params.actor.tenantId}_${line.itemId}_${line.warehouseId}`;
        const bal = await balCol.findById(params.actor.tenantId, balId);
        const onHand = bal?.onHandQty ?? 0;
        const stillInStockQty = Math.min(line.quantity, Math.max(0, onHand));
        const capInv =
          onHand > 0 ? Math.round((share * stillInStockQty) / line.quantity) : 0;
        const expVar = share - capInv;

        totalToInventory += capInv;
        totalToVariance += expVar;

        let nextAvg = bal?.avgUnitCostMinor ?? 0;
        if (bal && capInv > 0 && bal.onHandQty > 0) {
          const nextValuation = bal.totalValuationMinor + capInv;
          nextAvg = Math.round(nextValuation / bal.onHandQty);
          await balCol.updateWithVersion(
            {
              ...bal,
              totalValuationMinor: nextValuation,
              avgUnitCostMinor: nextAvg,
              updatedAtUtc: new Date().toISOString(),
            },
            bal.version
          );
        }

        allocations.push({
          itemId: item.id,
          sku: item.sku,
          warehouseId: line.warehouseId,
          allocatedExtraCostMinor: share,
          capitalizedToInventoryMinor: capInv,
          expensedToVarianceMinor: expVar,
          newAvgUnitCostMinor: nextAvg,
        });
      }

      const jeLines: UniversalJournalLineInput[] = [];
      if (totalToInventory > 0) {
        jeLines.push({ accountCode: '1.1.03', debitMinor: totalToInventory, creditMinor: 0, currency });
      }
      if (totalToVariance > 0) {
        jeLines.push({ accountCode: '5.1.02', debitMinor: totalToVariance, creditMinor: 0, currency });
      }
      jeLines.push({ accountCode: '2.1.08', debitMinor: 0, creditMinor: totalExtra, currency });

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'LANDED_COST',
        sourceDocId: id,
        memo: `Prorrateo Precios de Entrega ${documentNumber} (${params.allocationMethod})`,
        lines: jeLines,
      });

      const nowUtc = new Date().toISOString();
      const record = await lcCol.insert({
        id,
        tenantId: params.actor.tenantId,
        documentNumber,
        sapObjType: SAP_OBJ_TYPE.LANDED_COSTS,
        postingDateIso: params.postingDateIso,
        currency,
        allocationMethod: params.allocationMethod,
        totalExtraCostMinor: totalExtra,
        components: params.components,
        allocations,
        journalEntryId: je.id,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'PURCHASING_P2P',
        entityType: 'LANDED_COST',
        entityId: record.id,
        action: 'POST_LANDED_COSTS',
        after: { documentNumber, totalExtra, totalToInventory, totalToVariance },
      });

      return record;
    });
  }
}
