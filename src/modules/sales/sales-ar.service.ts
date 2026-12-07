// ============================================================================
// SITTO ERP — MÓDULO 04: SERVICIO VENTAS A/R Y PRECIOS (GATE 04)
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
import { BankingService, type PaymentMeans } from '@/modules/banking';
import { InventoryService, type StockBalanceRecord } from '@/modules/inventory';
import { BpAdvancedService, type ItemMasterRecord } from '@/modules/mdm';
import type {
  ArDocumentLine,
  ArDocumentLineInput,
  ArDocumentRecord,
  InstallmentPlanItem,
  ParaguayTaxPreset,
  PriceListCatalogRecord,
} from './sales-ar.types';

function addDays(dateIso: string, days: number): string {
  const dt = new Date(`${dateIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function buildInstallments(
  grossMinor: MinorUnitAmount,
  startDateIso: string,
  count: number
): InstallmentPlanItem[] {
  const n = Math.max(1, Math.min(24, Math.trunc(count)));
  const each = Math.floor(grossMinor / n);
  const items: InstallmentPlanItem[] = [];
  let allocated = 0;
  for (let i = 1; i <= n; i += 1) {
    const amt = i === n ? grossMinor - allocated : each;
    allocated += amt;
    items.push({
      installmentNo: i,
      dueDateIso: addDays(startDateIso, 30 * (i - 1)),
      percent: Number(((100 / n)).toFixed(2)),
      amountMinor: amt,
      paidMinor: 0,
    });
  }
  return items;
}

export class SalesArService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;
  private readonly inventory: InventoryService;
  private readonly banking: BankingService;
  private readonly bpAdv: BpAdvancedService;
  private readonly taxEngine = new TaxAndWhtEngine();

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
    this.inventory = new InventoryService(driver);
    this.banking = new BankingService(driver);
    this.bpAdv = new BpAdvancedService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'post'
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
      throw new Error(auth.reason ?? `Sin autorización Ventas A/R (${resource}:${action}).`);
    }
  }

  async listArDocuments(tenantId: TenantId): Promise<ArDocumentRecord[]> {
    return this.driver.collection<ArDocumentRecord>('ar_documents').listByTenant(tenantId);
  }

  async upsertPriceList(params: {
    actor: ErpActorContext;
    priceListCode: string;
    name: string;
    currency?: CurrencyCode;
    factor?: number;
    itemOverrides?: Record<string, MinorUnitAmount>;
  }): Promise<PriceListCatalogRecord> {
    await this.assertAuthorized(params.actor, 'price_list', 'create');
    const col = this.driver.collection<PriceListCatalogRecord>('price_lists_catalog');
    const all = await col.listByTenant(params.actor.tenantId);
    const code = params.priceListCode.trim().toUpperCase();
    const existing = all.find((p) => p.priceListCode === code);
    const nowUtc = new Date().toISOString();

    if (existing) {
      return col.updateWithVersion(
        {
          ...existing,
          name: params.name.trim(),
          factor: params.factor ?? existing.factor,
          itemOverrides: { ...existing.itemOverrides, ...(params.itemOverrides ?? {}) },
          updatedAtUtc: nowUtc,
        },
        existing.version
      );
    }

    return col.insert({
      id: generateSecureId('plc'),
      tenantId: params.actor.tenantId,
      priceListCode: code,
      name: params.name.trim(),
      currency: params.currency ?? 'PYG',
      factor: params.factor ?? 1,
      itemOverrides: params.itemOverrides ?? {},
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async resolveItemPrice(params: {
    tenantId: TenantId;
    itemId: string;
    priceListCode?: string;
  }): Promise<MinorUnitAmount> {
    const item = await this.driver
      .collection<ItemMasterRecord>('items')
      .findById(params.tenantId, params.itemId);
    if (!item) throw new Error('Ítem no encontrado en catálogo MDM.');

    if (params.priceListCode) {
      const lists = await this.driver
        .collection<PriceListCatalogRecord>('price_lists_catalog')
        .listByTenant(params.tenantId);
      const pl = lists.find(
        (l) => l.active && l.priceListCode === params.priceListCode!.trim().toUpperCase()
      );
      if (pl) {
        if (pl.itemOverrides[item.id] !== undefined) {
          return pl.itemOverrides[item.id];
        }
        return ErpDecimal.fromMinorUnits(item.listPriceMinor, item.currency, 6)
          .mul(pl.factor, 6)
          .toSafeMinorNumber(item.currency, 'HALF_UP');
      }
    }
    return item.listPriceMinor;
  }

  private async computeLines(params: {
    actor: ErpActorContext;
    lines: ArDocumentLineInput[];
    postingDateIso: string;
    currency: CurrencyCode;
    maxDiscountPercent: number;
    issueStock: boolean;
    docId: string;
    docNumber: string;
  }): Promise<{
    computedLines: ArDocumentLine[];
    netTotalMinor: number;
    taxTotalMinor: number;
    grossTotalMinor: number;
    cogsTotalMinor: number;
  }> {
    const computedLines: ArDocumentLine[] = [];
    let netTotalMinor = 0;
    let taxTotalMinor = 0;
    let grossTotalMinor = 0;
    let cogsTotalMinor = 0;

    for (let i = 0; i < params.lines.length; i += 1) {
      const input = params.lines[i];
      const disc = input.discountPercent ?? 0;
      if (disc < 0 || disc > params.maxDiscountPercent) {
        throw new Error(
          `SLS_MAX_DISCOUNT_EXCEEDED: Descuento ${disc}% supera el tope máximo permitido (${params.maxDiscountPercent}%).`
        );
      }

      const item = await this.driver
        .collection<ItemMasterRecord>('items')
        .findById(params.actor.tenantId, input.itemId);
      if (!item || !item.active) {
        throw new Error(`Ítem '${input.itemId}' no existe o está inactivo.`);
      }

      const unitPrice = input.unitPriceMinor ?? item.listPriceMinor;
      assertSafeMinorAmount(unitPrice, 'Precio unitario venta');
      const grossBeforeDiscDec = ErpDecimal.fromMinorUnits(unitPrice, params.currency, 6).mul(
        input.quantity,
        6
      );
      const afterDiscDec = grossBeforeDiscDec.mul(
        ErpDecimal.from(100, 6).sub(disc),
        6
      ).div(100, 6);

      const taxPreset: ParaguayTaxPreset = input.taxPreset ?? 'IVA10';
      const taxCalc = this.taxEngine.calculateLineTaxes({
        amount: afterDiscDec,
        taxMode: input.taxMode ?? 'NET',
        components: PARAGUAY_TAX_PRESETS[taxPreset],
        taxDateIso: params.postingDateIso,
        currency: params.currency,
      });

      const lineNet = ErpDecimal.from(taxCalc.netAmount, 6).toSafeMinorNumber(
        params.currency,
        'HALF_UP'
      );
      const lineTax = ErpDecimal.from(taxCalc.totalTax, 6).toSafeMinorNumber(
        params.currency,
        'HALF_UP'
      );
      const lineGross = lineNet + lineTax;

      let unitCostMinor = item.standardCostMinor;
      let lineCogsMinor = unitCostMinor * input.quantity;
      const whId = input.warehouseId ?? item.defaultWarehouseId;

      if (params.issueStock && item.itemType === 'STOCK_GOOD' && whId) {
        const { movement } = await this.inventory.postIssue({
          actor: params.actor,
          itemId: item.id,
          warehouseId: whId,
          quantity: input.quantity,
          referenceDocType: 'DN',
          referenceDocId: params.docId,
          memo: `Salida por documento venta ${params.docNumber}`,
        });
        unitCostMinor = movement.unitCostMinor;
        lineCogsMinor = movement.totalValueMinor;
      }

      netTotalMinor += lineNet;
      taxTotalMinor += lineTax;
      grossTotalMinor += lineGross;
      cogsTotalMinor += lineCogsMinor;

      computedLines.push({
        lineNo: i + 1,
        itemId: item.id,
        sku: item.sku,
        itemName: item.name,
        warehouseId: whId,
        quantity: input.quantity,
        unitPriceMinor: unitPrice,
        discountPercent: disc,
        taxPreset,
        netTotalMinor: lineNet,
        taxTotalMinor: lineTax,
        grossTotalMinor: lineGross,
        unitCostMinor,
        cogsTotalMinor: lineCogsMinor,
      });
    }

    return { computedLines, netTotalMinor, taxTotalMinor, grossTotalMinor, cogsTotalMinor };
  }

  async createArDownPayment(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    dueDateIso?: string;
    currency?: CurrencyCode;
    netAmountMinor: MinorUnitAmount;
    taxPreset?: ParaguayTaxPreset;
  }): Promise<ArDocumentRecord> {
    await this.assertAuthorized(params.actor, 'ar_down_payment', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);
    const bp = await this.bpAdv.assertBpNotFrozen(
      params.actor.tenantId,
      params.partnerId,
      params.postingDateIso
    );
    const currency = params.currency ?? 'PYG';
    const taxPreset = params.taxPreset ?? 'IVA10';
    const taxCalc = this.taxEngine.calculateLineTaxes({
      amount: ErpDecimal.fromMinorUnits(params.netAmountMinor, currency, 6),
      taxMode: 'NET',
      components: PARAGUAY_TAX_PRESETS[taxPreset],
      taxDateIso: params.postingDateIso,
      currency,
    });
    const netMinor = ErpDecimal.from(taxCalc.netAmount, 6).toSafeMinorNumber(currency, 'HALF_UP');
    const taxMinor = ErpDecimal.from(taxCalc.totalTax, 6).toSafeMinorNumber(currency, 'HALF_UP');
    const grossMinor = netMinor + taxMinor;

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<ArDocumentRecord>('ar_documents');
      const existing = await col.listByTenant(params.actor.tenantId);
      const seq = existing.filter((d) => d.docType === 'AR_DOWN_PAYMENT').length + 1;
      const documentNumber = `ANTV-${params.postingDateIso.slice(0, 4)}-${String(seq).padStart(6, '0')}`;
      const id = generateSecureId('ardp');

      const jeLines: UniversalJournalLineInput[] = [
        { accountCode: '1.1.02', partnerId: bp.id, debitMinor: grossMinor, creditMinor: 0, currency },
        { accountCode: '2.1.04', partnerId: bp.id, debitMinor: 0, creditMinor: netMinor, currency },
      ];
      if (taxMinor > 0) {
        jeLines.push({ accountCode: '2.1.05', debitMinor: 0, creditMinor: taxMinor, currency });
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'AR_DP',
        sourceDocId: id,
        memo: `Anticipo de Cliente ${documentNumber} — ${bp.name}`,
        lines: jeLines,
        isSalesDocument: true,
      });

      const nowUtc = new Date().toISOString();
      return col.insert({
        id,
        tenantId: params.actor.tenantId,
        documentNumber,
        sapObjType: SAP_OBJ_TYPE.AR_DOWN_PAYMENT,
        docType: 'AR_DOWN_PAYMENT',
        partnerId: bp.id,
        partnerName: bp.name,
        postingDateIso: params.postingDateIso,
        dueDateIso: params.dueDateIso ?? params.postingDateIso,
        currency,
        isReserveInvoice: false,
        lines: [],
        netTotalMinor: netMinor,
        taxTotalMinor: taxMinor,
        grossTotalMinor: grossMinor,
        cogsTotalMinor: 0,
        grossProfitMinor: netMinor,
        grossMarginPercent: 100,
        downPaymentDrawnMinor: 0,
        downPaymentIds: [],
        openMinor: netMinor,
        installments: [],
        journalEntryId: je.id,
        status: 'OPEN',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });
  }

  async createArInvoice(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    dueDateIso?: string;
    currency?: CurrencyCode;
    lines: ArDocumentLineInput[];
    isReserveInvoice?: boolean;
    skipStockIssue?: boolean;
    fromDeliveryId?: string;
    fromOrderId?: string;
    opportunityId?: string;
    downPaymentIds?: string[];
    installmentsCount?: number;
    maxDiscountPercent?: number;
    costCenterId?: CostCenterId;
  }): Promise<ArDocumentRecord> {
    await this.assertAuthorized(params.actor, 'ar_invoice', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);
    const bp = await this.bpAdv.assertBpNotFrozen(
      params.actor.tenantId,
      params.partnerId,
      params.postingDateIso
    );
    const currency = params.currency ?? 'PYG';
    const isReserve = Boolean(params.isReserveInvoice);
    const shouldIssueStock = !isReserve && !params.skipStockIssue && !params.fromDeliveryId;

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<ArDocumentRecord>('ar_documents');
      const existing = await col.listByTenant(params.actor.tenantId);
      const seq = existing.filter((d) => d.docType === 'AR_INVOICE' || d.docType === 'AR_RESERVE_INVOICE').length + 1;
      const documentNumber = `FV-${params.postingDateIso.slice(0, 4)}-${String(seq).padStart(6, '0')}`;
      const id = generateSecureId('arinv');

      const { computedLines, netTotalMinor, taxTotalMinor, grossTotalMinor, cogsTotalMinor } =
        await this.computeLines({
          actor: params.actor,
          lines: params.lines,
          postingDateIso: params.postingDateIso,
          currency,
          maxDiscountPercent: params.maxDiscountPercent ?? 40,
          issueStock: shouldIssueStock,
          docId: id,
          docNumber: documentNumber,
        });

      // Consumo de anticipos previos validando igualdad de moneda
      let dpDrawnMinor = 0;
      const dpIds = params.downPaymentIds ?? [];
      for (const dpId of dpIds) {
        const dp = await col.findById(params.actor.tenantId, dpId);
        if (!dp || dp.docType !== 'AR_DOWN_PAYMENT') {
          throw new Error(`Anticipo cliente '${dpId}' no encontrado.`);
        }
        if (dp.currency !== currency) {
          throw new Error(
            `SLS_DP_CURRENCY_MISMATCH: La moneda del anticipo (${dp.currency}) difiere de la factura (${currency}).`
          );
        }
        const avail = Math.min(dp.openMinor, Math.max(0, netTotalMinor - dpDrawnMinor));
        if (avail > 0) {
          dpDrawnMinor += avail;
          await col.updateWithVersion(
            {
              ...dp,
              openMinor: dp.openMinor - avail,
              status: dp.openMinor - avail === 0 ? 'CLOSED' : 'OPEN',
              updatedAtUtc: new Date().toISOString(),
            },
            dp.version
          );
        }
      }

      const netArMinor = Math.max(0, grossTotalMinor - dpDrawnMinor);
      const jeLines: UniversalJournalLineInput[] = [];
      if (netArMinor > 0) {
        jeLines.push({
          accountCode: '1.1.02',
          partnerId: bp.id,
          costCenterId: params.costCenterId,
          debitMinor: netArMinor,
          creditMinor: 0,
          currency,
          memo: `CxC ${documentNumber}`,
        });
      }
      if (dpDrawnMinor > 0) {
        jeLines.push({
          accountCode: '2.1.04',
          partnerId: bp.id,
          debitMinor: dpDrawnMinor,
          creditMinor: 0,
          currency,
          memo: `Aplicación anticipo en ${documentNumber}`,
        });
      }
      jeLines.push({
        accountCode: '4.1.01',
        partnerId: bp.id,
        costCenterId: params.costCenterId,
        debitMinor: 0,
        creditMinor: netTotalMinor,
        currency,
        memo: `Ingreso venta ${documentNumber}`,
      });
      if (taxTotalMinor > 0) {
        jeLines.push({
          accountCode: '2.1.05',
          debitMinor: 0,
          creditMinor: taxTotalMinor,
          currency,
          memo: `IVA Débito ${documentNumber}`,
        });
      }
      if (shouldIssueStock && cogsTotalMinor > 0) {
        jeLines.push(
          {
            accountCode: '5.1.01',
            costCenterId: params.costCenterId,
            debitMinor: cogsTotalMinor,
            creditMinor: 0,
            currency,
            memo: `COGS ${documentNumber}`,
          },
          {
            accountCode: '1.1.03',
            debitMinor: 0,
            creditMinor: cogsTotalMinor,
            currency,
            memo: `Baja inventario ${documentNumber}`,
          }
        );
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'AR_INV',
        sourceDocId: id,
        memo: `${isReserve ? 'Factura de Reserva' : 'Factura A/R'} ${documentNumber} — ${bp.name}`,
        lines: jeLines,
        isSalesDocument: true,
      });

      const grossProfitMinor = netTotalMinor - cogsTotalMinor;
      const grossMarginPercent =
        netTotalMinor > 0 ? Number(((grossProfitMinor / netTotalMinor) * 100).toFixed(2)) : 0;

      const dueDateIso = params.dueDateIso ?? addDays(params.postingDateIso, bp.paymentTermsDays);
      const nowUtc = new Date().toISOString();

      return col.insert({
        id,
        tenantId: params.actor.tenantId,
        documentNumber,
        sapObjType: SAP_OBJ_TYPE.AR_INVOICE,
        docType: isReserve ? 'AR_RESERVE_INVOICE' : 'AR_INVOICE',
        partnerId: bp.id,
        partnerName: bp.name,
        postingDateIso: params.postingDateIso,
        dueDateIso,
        currency,
        fromDeliveryId: params.fromDeliveryId,
        fromOrderId: params.fromOrderId,
        opportunityId: params.opportunityId,
        isReserveInvoice: isReserve,
        lines: computedLines,
        netTotalMinor,
        taxTotalMinor,
        grossTotalMinor,
        cogsTotalMinor,
        grossProfitMinor,
        grossMarginPercent,
        downPaymentDrawnMinor: dpDrawnMinor,
        downPaymentIds: dpIds,
        openMinor: netArMinor,
        installments: buildInstallments(netArMinor, dueDateIso, params.installmentsCount ?? 1),
        journalEntryId: je.id,
        status: netArMinor === 0 ? 'CLOSED' : 'OPEN',
        costCenterId: params.costCenterId,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });
  }

  async createArInvoiceWithPayment(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    currency?: CurrencyCode;
    lines: ArDocumentLineInput[];
    paymentMeans: Exclude<PaymentMeans, 'ENDORSED_CHECK'>;
    houseBankAccountId?: string;
    skipStockIssue?: boolean;
  }): Promise<{ invoice: ArDocumentRecord; paymentId: string }> {
    return this.driver.runInTransaction(async () => {
      const inv = await this.createArInvoice({
        actor: params.actor,
        partnerId: params.partnerId,
        postingDateIso: params.postingDateIso,
        currency: params.currency,
        lines: params.lines,
        skipStockIssue: params.skipStockIssue,
      });
      const { payment } = await this.banking.createIncomingPayment({
        actor: params.actor,
        partnerId: params.partnerId,
        postingDateIso: params.postingDateIso,
        currency: inv.currency,
        means: params.paymentMeans,
        houseBankAccountId: params.houseBankAccountId,
        allocations: [
          {
            docType: 'AR_INV',
            docId: inv.id,
            docNumber: inv.documentNumber,
            appliedGrossMinor: inv.openMinor,
            cashDiscountMinor: 0,
            netAppliedMinor: inv.openMinor,
          },
        ],
      });

      const col = this.driver.collection<ArDocumentRecord>('ar_documents');
      const closed = await col.updateWithVersion(
        {
          ...inv,
          openMinor: 0,
          paymentId: payment.id,
          status: 'CLOSED',
          updatedAtUtc: new Date().toISOString(),
        },
        inv.version
      );
      return { invoice: closed, paymentId: payment.id };
    });
  }

  async assertDeliveryCanCancel(tenantId: TenantId, deliveryId: string): Promise<void> {
    const docs = await this.listArDocuments(tenantId);
    if (docs.some((d) => d.fromDeliveryId === deliveryId && d.status !== 'VOIDED')) {
      throw new Error(
        `SLS_CANNOT_CANCEL_INVOICED_DELIVERY: La entrega '${deliveryId}' ya posee una Factura A/R vinculada.`
      );
    }
  }

  async createArCreditMemo(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    currency?: CurrencyCode;
    lines: ArDocumentLineInput[];
    restockToWarehouseId?: string;
  }): Promise<ArDocumentRecord> {
    await this.assertAuthorized(params.actor, 'ar_credit_memo', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);
    const bp = await this.bpAdv.assertBpNotFrozen(
      params.actor.tenantId,
      params.partnerId,
      params.postingDateIso
    );
    const currency = params.currency ?? 'PYG';

    return this.driver.runInTransaction(async () => {
      const col = this.driver.collection<ArDocumentRecord>('ar_documents');
      const existing = await col.listByTenant(params.actor.tenantId);
      const seq = existing.filter((d) => d.docType === 'AR_CREDIT_MEMO').length + 1;
      const documentNumber = `NCV-${params.postingDateIso.slice(0, 4)}-${String(seq).padStart(6, '0')}`;
      const id = generateSecureId('arcn');

      const { computedLines, netTotalMinor, taxTotalMinor, grossTotalMinor } =
        await this.computeLines({
          actor: params.actor,
          lines: params.lines,
          postingDateIso: params.postingDateIso,
          currency,
          maxDiscountPercent: 100,
          issueStock: false,
          docId: id,
          docNumber: documentNumber,
        });

      let restockedCogs = 0;
      if (params.restockToWarehouseId) {
        for (const l of computedLines) {
          const item = await this.driver
            .collection<ItemMasterRecord>('items')
            .findById(params.actor.tenantId, l.itemId);
          if (item?.itemType === 'STOCK_GOOD') {
            const bal = await this.driver
              .collection<StockBalanceRecord>('stock_balances')
              .findById(
                params.actor.tenantId,
                `stk_${params.actor.tenantId}_${item.id}_${params.restockToWarehouseId}`
              );
            const returnCost = bal?.avgUnitCostMinor || item.standardCostMinor;
            const { movement } = await this.inventory.postReceipt({
              actor: params.actor,
              itemId: item.id,
              warehouseId: params.restockToWarehouseId,
              quantity: l.quantity,
              unitCostMinor: returnCost,
              referenceDocType: 'MANUAL',
              referenceDocId: id,
              memo: `Devolución cliente ${documentNumber}`,
            });
            restockedCogs += movement.totalValueMinor;
          }
        }
      }

      const jeLines: UniversalJournalLineInput[] = [
        { accountCode: '4.1.01', partnerId: bp.id, debitMinor: netTotalMinor, creditMinor: 0, currency },
        { accountCode: '1.1.02', partnerId: bp.id, debitMinor: 0, creditMinor: grossTotalMinor, currency },
      ];
      if (taxTotalMinor > 0) {
        jeLines.push({ accountCode: '2.1.05', debitMinor: taxTotalMinor, creditMinor: 0, currency });
      }
      if (restockedCogs > 0) {
        jeLines.push(
          { accountCode: '1.1.03', debitMinor: restockedCogs, creditMinor: 0, currency },
          { accountCode: '5.1.01', debitMinor: 0, creditMinor: restockedCogs, currency }
        );
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'AR_CN',
        sourceDocId: id,
        memo: `Nota de Crédito Clientes ${documentNumber} — ${bp.name}`,
        lines: jeLines,
        isSalesDocument: true,
      });

      const nowUtc = new Date().toISOString();
      return col.insert({
        id,
        tenantId: params.actor.tenantId,
        documentNumber,
        sapObjType: SAP_OBJ_TYPE.AR_CREDIT_MEMO,
        docType: 'AR_CREDIT_MEMO',
        partnerId: bp.id,
        partnerName: bp.name,
        postingDateIso: params.postingDateIso,
        dueDateIso: params.postingDateIso,
        currency,
        isReserveInvoice: false,
        lines: computedLines,
        netTotalMinor,
        taxTotalMinor,
        grossTotalMinor,
        cogsTotalMinor: restockedCogs,
        grossProfitMinor: -netTotalMinor + restockedCogs,
        grossMarginPercent: 0,
        downPaymentDrawnMinor: 0,
        downPaymentIds: [],
        openMinor: grossTotalMinor,
        installments: [],
        journalEntryId: je.id,
        status: 'OPEN',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });
  }
}
