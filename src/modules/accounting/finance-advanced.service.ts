// ============================================================================
// SITTO ERP — MÓDULO 02: FINANZAS AVANZADAS, NIC 21, CIERRE Y ACTIVOS NIC 16
// Servicio financiero de nivel SAP B1: Lotes atómicos (Journal Vouchers),
// contabilizaciones periódicas, diferencias de cambio + Auto-Storno, cierre
// anual de resultados, distribución 5D, presupuestos y Activos Fijos NIC 16.
// ============================================================================

import {
  AuditLedgerService,
  ErpDecimal,
  ISO_CURRENCY_DECIMALS,
  OutboxService,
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
import { AccountingService } from './accounting.service';
import type {
  AccountType,
  ChartOfAccountRecord,
  JournalEntryRecord,
  JournalSourceDocType,
} from './types';
import type {
  AccountBudgetRecord,
  BudgetExceedAction,
  CostAllocationSummaryRow,
  CostDistributionAllocationLine,
  CostDistributionRuleRecord,
  DepreciationSimulationLine,
  FixedAssetDepreciationMethod,
  FixedAssetNic16Class,
  FixedAssetNic16Record,
  JournalVoucherBatchRecord,
  JournalVoucherEntryDraft,
  RecurringFrequency,
  RecurringPostingTemplateRecord,
} from './finance-advanced.types';

const EXTENDED_COA_ACCOUNTS: {
  code: string;
  name: string;
  accountType: AccountType;
  isPostable: boolean;
}[] = [
  { code: '1.1.04', name: 'Valores a Depositar / Cheques en Cartera', accountType: 'ASSET', isPostable: true },
  { code: '1.1.05', name: 'IVA Crédito Fiscal', accountType: 'ASSET', isPostable: true },
  { code: '1.1.06', name: 'Producción en Proceso (WIP)', accountType: 'ASSET', isPostable: true },
  { code: '1.1.07', name: 'Ingresos No Facturados / Activo Contractual NIIF 15', accountType: 'ASSET', isPostable: true },
  { code: '1.1.08', name: 'Anticipos a Proveedores', accountType: 'ASSET', isPostable: true },
  { code: '1.2.01', name: 'Bienes de Uso / Activos Fijos (NIC 16)', accountType: 'ASSET', isPostable: true },
  { code: '1.2.02', name: 'Depreciación Acumulada Activos Fijos', accountType: 'ASSET', isPostable: true },
  { code: '2.1.02', name: 'Retenciones e Impuestos por Pagar', accountType: 'LIABILITY', isPostable: true },
  { code: '2.1.03', name: 'Transitoria Desembolsos y Capitalización', accountType: 'LIABILITY', isPostable: true },
  { code: '2.1.04', name: 'Anticipos de Clientes', accountType: 'LIABILITY', isPostable: true },
  { code: '2.1.05', name: 'IVA Débito Fiscal', accountType: 'LIABILITY', isPostable: true },
  { code: '2.1.06', name: 'IPS y Cargas Sociales por Pagar', accountType: 'LIABILITY', isPostable: true },
  { code: '2.1.07', name: 'Remuneraciones y Aguinaldo por Pagar', accountType: 'LIABILITY', isPostable: true },
  { code: '2.1.08', name: 'Puente Costos de Importación (Landed Costs)', accountType: 'LIABILITY', isPostable: true },
  { code: '3.1.02', name: 'Resultados Acumulados', accountType: 'EQUITY', isPostable: true },
  { code: '3.1.03', name: 'Resultado del Ejercicio (Puente Cierre)', accountType: 'EQUITY', isPostable: true },
  { code: '4.2.01', name: 'Diferencia de Cambio Positiva (NIC 21)', accountType: 'REVENUE', isPostable: true },
  { code: '4.2.02', name: 'Descuentos Obtenidos y Utilidad Baja Activos', accountType: 'REVENUE', isPostable: true },
  { code: '5.1.02', name: 'Variación de Producción y Desvío de Inventario', accountType: 'EXPENSE', isPostable: true },
  { code: '5.2.02', name: 'Gasto por Depreciación Activos Fijos (NIC 16)', accountType: 'EXPENSE', isPostable: true },
  { code: '5.2.03', name: 'Diferencia de Cambio Negativa (NIC 21)', accountType: 'EXPENSE', isPostable: true },
  { code: '5.2.04', name: 'Comisiones Bancarias y Pérdida Baja Activos', accountType: 'EXPENSE', isPostable: true },
  { code: '5.2.05', name: 'Descuentos Concedidos sobre Cobranzas', accountType: 'EXPENSE', isPostable: true },
  { code: '5.2.06', name: 'Sueldos, Jornales y Aporte Patronal IPS', accountType: 'EXPENSE', isPostable: true },
  { code: '5.2.07', name: 'Costos de Servicio Técnico y Garantías', accountType: 'EXPENSE', isPostable: true },
];

function advanceIsoDate(dateIso: string, freq: RecurringFrequency): string {
  const [yStr, mStr, dStr] = dateIso.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (freq === 'WEEKLY') {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (freq === 'MONTHLY') {
    dt.setUTCMonth(dt.getUTCMonth() + 1);
  } else if (freq === 'QUARTERLY') {
    dt.setUTCMonth(dt.getUTCMonth() + 3);
  } else {
    dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  }
  return dt.toISOString().slice(0, 10);
}

export class FinanceAdvancedService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'approve' | 'post' | 'void' | 'export'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'ACCOUNTING_INTERNAL');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'ACCOUNTING_INTERNAL',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(
        auth.reason ?? `Sin autorización en Finanzas Avanzadas (${resource}:${action}).`
      );
    }
  }

  // --------------------------------------------------------------------------
  // 1. PLAN DE CUENTAS EXTENDIDO Y BANDERAS SAP DE CONTROL / BLOQUEO
  // --------------------------------------------------------------------------

  async ensureExtendedChartAccounts(actor: ErpActorContext): Promise<ChartOfAccountRecord[]> {
    await this.assertAuthorized(actor, 'chart_of_accounts', 'create');
    await this.accounting.initializeParaguayChartOfAccounts(actor);
    const existing = await this.accounting.listAccounts(actor.tenantId);
    const existingCodes = new Set(existing.map((a) => a.code));

    for (const def of EXTENDED_COA_ACCOUNTS) {
      if (!existingCodes.has(def.code)) {
        await this.accounting.createAccount({
          actor,
          code: def.code,
          name: def.name,
          accountType: def.accountType,
          isPostable: def.isPostable,
        });
      }
    }
    return this.accounting.listAccounts(actor.tenantId);
  }

  async updateAccountControlFlags(params: {
    actor: ErpActorContext;
    accountCode: string;
    isFrozen?: boolean;
    isConfidential?: boolean;
    isControlAccount?: boolean;
    controlRole?: 'AR' | 'AP';
    isBudgetRelevant?: boolean;
  }): Promise<ChartOfAccountRecord> {
    await this.assertAuthorized(params.actor, 'chart_of_accounts', 'update');
    const col = this.driver.collection<ChartOfAccountRecord>('chart_of_accounts');
    const accounts = await col.listByTenant(params.actor.tenantId);
    const target = accounts.find((a) => a.code === params.accountCode.trim());
    if (!target) {
      throw new Error(`Cuenta '${params.accountCode}' no encontrada en Plan de Cuentas.`);
    }

    return col.updateWithVersion(
      {
        ...target,
        isFrozen: params.isFrozen ?? target.isFrozen,
        isConfidential: params.isConfidential ?? target.isConfidential,
        isControlAccount: params.isControlAccount ?? target.isControlAccount,
        controlRole: params.controlRole ?? target.controlRole,
        isBudgetRelevant: params.isBudgetRelevant ?? target.isBudgetRelevant,
        updatedAtUtc: new Date().toISOString(),
      },
      target.version
    );
  }

  // --------------------------------------------------------------------------
  // 2. LOTES DE ASIENTOS PRELIMINARES (JOURNAL VOUCHERS ATÓMICOS)
  // --------------------------------------------------------------------------

  async listJournalVoucherBatches(tenantId: TenantId): Promise<JournalVoucherBatchRecord[]> {
    return this.driver
      .collection<JournalVoucherBatchRecord>('journal_voucher_batches')
      .listByTenant(tenantId);
  }

  async createJournalVoucherBatch(params: {
    actor: ErpActorContext;
    memo: string;
    draftEntries: JournalVoucherEntryDraft[];
  }): Promise<JournalVoucherBatchRecord> {
    await this.assertAuthorized(params.actor, 'journal_voucher', 'create');
    if (params.draftEntries.length === 0) {
      throw new Error('El lote de comprobantes requiere al menos un asiento borrador.');
    }

    const col = this.driver.collection<JournalVoucherBatchRecord>('journal_voucher_batches');
    const existing = await col.listByTenant(params.actor.tenantId);
    const seq = existing.length + 1;
    const nowUtc = new Date().toISOString();

    return col.insert({
      id: generateSecureId('jv'),
      tenantId: params.actor.tenantId,
      batchNumber: `LOTE-${nowUtc.slice(0, 4)}-${String(seq).padStart(4, '0')}`,
      memo: params.memo.trim(),
      status: 'OPEN',
      draftEntries: params.draftEntries,
      postedEntryIds: [],
      createdByUserId: params.actor.userId,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async postJournalVoucherBatch(params: {
    actor: ErpActorContext;
    batchId: string;
  }): Promise<{ batch: JournalVoucherBatchRecord; entries: JournalEntryRecord[] }> {
    await this.assertAuthorized(params.actor, 'journal_voucher', 'post');
    const col = this.driver.collection<JournalVoucherBatchRecord>('journal_voucher_batches');

    return this.driver.runInTransaction(async () => {
      const batch = await col.findById(params.actor.tenantId, params.batchId);
      if (!batch) {
        throw new Error('Lote de comprobantes preliminares no encontrado.');
      }
      if (batch.status !== 'OPEN') {
        throw new Error(`El lote ${batch.batchNumber} ya está en estado '${batch.status}'.`);
      }

      const postedEntries: JournalEntryRecord[] = [];
      for (const draft of batch.draftEntries) {
        const je = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: draft.postingDateIso,
          sourceDocType: 'VOUCHER',
          sourceDocId: draft.sourceDocId ?? batch.id,
          memo: draft.memo,
          lines: draft.lines,
          isSalesDocument: draft.isSalesDocument,
        });
        postedEntries.push(je);
      }

      const nowUtc = new Date().toISOString();
      const updated = await col.updateWithVersion(
        {
          ...batch,
          status: 'POSTED',
          postedEntryIds: postedEntries.map((e) => e.id),
          postedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        batch.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'ACCOUNTING_INTERNAL',
        entityType: 'JOURNAL_VOUCHER_BATCH',
        entityId: updated.id,
        action: 'POST_VOUCHER_BATCH',
        after: {
          batchNumber: updated.batchNumber,
          entriesCount: postedEntries.length,
        },
      });

      return { batch: updated, entries: postedEntries };
    });
  }

  // --------------------------------------------------------------------------
  // 3. CONTABILIZACIONES PERIÓDICAS / RECURRENTES
  // --------------------------------------------------------------------------

  async listRecurringPostings(tenantId: TenantId): Promise<RecurringPostingTemplateRecord[]> {
    return this.driver
      .collection<RecurringPostingTemplateRecord>('recurring_postings')
      .listByTenant(tenantId);
  }

  async createRecurringPosting(params: {
    actor: ErpActorContext;
    code: string;
    description: string;
    frequency: RecurringFrequency;
    startDateIso: string;
    endDateIso?: string;
    lines: UniversalJournalLineInput[];
  }): Promise<RecurringPostingTemplateRecord> {
    await this.assertAuthorized(params.actor, 'recurring_posting', 'create');
    if (params.lines.length < 2) {
      throw new Error('La plantilla recurrente requiere al menos 2 líneas balanceadas.');
    }
    const debitSum = params.lines.reduce((s, l) => s + l.debitMinor, 0);
    const creditSum = params.lines.reduce((s, l) => s + l.creditMinor, 0);
    if (debitSum <= 0 || debitSum !== creditSum) {
      throw new Error('La plantilla recurrente debe cumplir Debe === Haber > 0.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver
      .collection<RecurringPostingTemplateRecord>('recurring_postings')
      .insert({
        id: generateSecureId('rec'),
        tenantId: params.actor.tenantId,
        code: params.code.trim().toUpperCase(),
        description: params.description.trim(),
        frequency: params.frequency,
        startDateIso: params.startDateIso,
        nextExecutionDateIso: params.startDateIso,
        endDateIso: params.endDateIso,
        active: true,
        executionCount: 0,
        lines: params.lines,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
  }

  async executeDueRecurringPostings(params: {
    actor: ErpActorContext;
    asOfDateIso: string;
  }): Promise<JournalEntryRecord[]> {
    await this.assertAuthorized(params.actor, 'recurring_posting', 'post');
    const col = this.driver.collection<RecurringPostingTemplateRecord>('recurring_postings');
    const templates = await col.listByTenant(params.actor.tenantId);

    const createdEntries: JournalEntryRecord[] = [];
    await this.driver.runInTransaction(async () => {
      for (const tpl of templates) {
        if (!tpl.active) continue;
        if (tpl.nextExecutionDateIso > params.asOfDateIso) continue;
        if (tpl.endDateIso && tpl.nextExecutionDateIso > tpl.endDateIso) continue;

        const je = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: tpl.nextExecutionDateIso,
          sourceDocType: 'RECURRING',
          sourceDocId: tpl.id,
          memo: `Recurrente ${tpl.code}: ${tpl.description}`,
          lines: tpl.lines,
        });
        createdEntries.push(je);

        const nextDate = advanceIsoDate(tpl.nextExecutionDateIso, tpl.frequency);
        await col.updateWithVersion(
          {
            ...tpl,
            nextExecutionDateIso: nextDate,
            executionCount: tpl.executionCount + 1,
            lastExecutedEntryId: je.id,
            updatedAtUtc: new Date().toISOString(),
          },
          tpl.version
        );
      }
    });

    return createdEntries;
  }

  // --------------------------------------------------------------------------
  // 4. DIFERENCIA DE CAMBIO NIC 21 + AUTO-STORNO Y CIERRE DE EJERCICIO
  // --------------------------------------------------------------------------

  async executeExchangeRateDifferences(params: {
    actor: ErpActorContext;
    valuationDateIso: string;
    autoStornoDateIso?: string;
    foreignAccountCode: string;
    accountNature?: 'ASSET' | 'LIABILITY';
    gainAccountCode?: string;
    lossAccountCode?: string;
    foreignCurrency: CurrencyCode;
    foreignAmountMinor: MinorUnitAmount;
    previousRate: string | number;
    closingRate: string | number;
    localCurrency?: CurrencyCode;
    costCenterId?: CostCenterId;
    partnerId?: string;
  }): Promise<{
    differenceLocalMinor: number;
    valuationEntry: JournalEntryRecord | null;
    stornoEntry: JournalEntryRecord | null;
  }> {
    await this.assertAuthorized(params.actor, 'fx_differences', 'post');
    assertSafeMinorAmount(params.foreignAmountMinor, 'Saldo en moneda extranjera');

    const localCurrency = params.localCurrency ?? 'PYG';
    const fxDec = ErpDecimal.fromMinorUnits(params.foreignAmountMinor, params.foreignCurrency, 8);
    const prevRateDec = ErpDecimal.from(params.previousRate, 8);
    const closeRateDec = ErpDecimal.from(params.closingRate, 8);
    if (prevRateDec.isZero() || closeRateDec.isZero()) {
      throw new Error('Las tasas NIC 21 deben ser mayores a cero.');
    }

    const oldLocalMinor = fxDec.mul(prevRateDec, 8).toSafeMinorNumber(localCurrency, 'HALF_UP');
    const newLocalMinor = fxDec.mul(closeRateDec, 8).toSafeMinorNumber(localCurrency, 'HALF_UP');
    const rawDelta = newLocalMinor - oldLocalMinor;

    if (rawDelta === 0) {
      return { differenceLocalMinor: 0, valuationEntry: null, stornoEntry: null };
    }

    const nature = params.accountNature ?? 'ASSET';
    const isGain = nature === 'ASSET' ? rawDelta > 0 : rawDelta < 0;
    const absDiff = Math.abs(rawDelta);
    const gainAccount = params.gainAccountCode ?? '4.2.01';
    const lossAccount = params.lossAccountCode ?? '5.2.03';

    const debitForeign =
      (nature === 'ASSET' && rawDelta > 0) || (nature === 'LIABILITY' && rawDelta < 0);

    const lines: UniversalJournalLineInput[] = debitForeign
      ? [
          {
            accountCode: params.foreignAccountCode,
            partnerId: params.partnerId,
            costCenterId: params.costCenterId,
            debitMinor: absDiff,
            creditMinor: 0,
            currency: localCurrency,
            memo: `Ajuste NIC 21 (${params.previousRate} -> ${params.closingRate})`,
          },
          {
            accountCode: isGain ? gainAccount : lossAccount,
            costCenterId: params.costCenterId,
            debitMinor: 0,
            creditMinor: absDiff,
            currency: localCurrency,
            memo: isGain ? 'Ganancia cambiaria NIC 21' : 'Contrapartida pasivo NIC 21',
          },
        ]
      : [
          {
            accountCode: isGain ? gainAccount : lossAccount,
            costCenterId: params.costCenterId,
            debitMinor: absDiff,
            creditMinor: 0,
            currency: localCurrency,
            memo: 'Pérdida cambiaria NIC 21',
          },
          {
            accountCode: params.foreignAccountCode,
            partnerId: params.partnerId,
            costCenterId: params.costCenterId,
            debitMinor: 0,
            creditMinor: absDiff,
            currency: localCurrency,
            memo: `Ajuste NIC 21 (${params.previousRate} -> ${params.closingRate})`,
          },
        ];

    return this.driver.runInTransaction(async () => {
      const valuationEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.valuationDateIso,
        sourceDocType: 'FX_DIFF',
        sourceDocId: generateSecureId('fx'),
        memo: `Diferencia de Cambio NIC 21 (${params.foreignAccountCode})`,
        lines,
      });

      let stornoEntry: JournalEntryRecord | null = null;
      if (params.autoStornoDateIso) {
        const stornoLines: UniversalJournalLineInput[] = lines.map((l) => ({
          ...l,
          debitMinor: l.creditMinor,
          creditMinor: l.debitMinor,
          memo: `Auto-Storno de ${valuationEntry.entryNumber}`,
        }));
        stornoEntry = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.autoStornoDateIso,
          sourceDocType: 'REVERSAL',
          sourceDocId: valuationEntry.id,
          memo: `Auto-Storno NIC 21 (${valuationEntry.entryNumber})`,
          lines: stornoLines,
        });
      }

      return {
        differenceLocalMinor: isGain ? absDiff : -absDiff,
        valuationEntry,
        stornoEntry,
      };
    });
  }

  async executePeriodEndClosing(params: {
    actor: ErpActorContext;
    fiscalYear: number;
    closingDateIso: string;
    fromDateIso: string;
    toDateIso: string;
    bridgeAccountCode?: string;
    retainedEarningsAccountCode?: string;
    currency?: CurrencyCode;
  }): Promise<{
    netProfitMinor: number;
    revenueClearedCount: number;
    expenseClearedCount: number;
    closingEntries: JournalEntryRecord[];
  }> {
    await this.assertAuthorized(params.actor, 'period_closing', 'post');
    await this.ensureExtendedChartAccounts(params.actor);

    const currency = params.currency ?? 'PYG';
    const bridgeCode = params.bridgeAccountCode ?? '3.1.03';
    const retainedCode = params.retainedEarningsAccountCode ?? '3.1.02';

    const [accounts, entries] = await Promise.all([
      this.accounting.listAccounts(params.actor.tenantId),
      this.accounting.listJournalEntries(params.actor.tenantId),
    ]);
    const accMap = new Map(accounts.map((a) => [a.code, a]));
    const netByAccount = new Map<string, number>();

    for (const je of entries) {
      if (je.currency !== currency || je.status === 'VOIDED') continue;
      if (je.postingDateIso < params.fromDateIso || je.postingDateIso > params.toDateIso) {
        continue;
      }
      for (const l of je.lines) {
        const acc = accMap.get(l.accountCode);
        if (!acc || (acc.accountType !== 'REVENUE' && acc.accountType !== 'EXPENSE')) {
          continue;
        }
        const prev = netByAccount.get(l.accountCode) ?? 0;
        // Sign convention: credit - debit (positive = net revenue, negative = net expense)
        netByAccount.set(l.accountCode, prev + (l.creditMinor - l.debitMinor));
      }
    }

    const closingLines: UniversalJournalLineInput[] = [];
    let netProfitMinor = 0;
    let revenueClearedCount = 0;
    let expenseClearedCount = 0;

    for (const [code, creditMinusDebit] of Array.from(netByAccount.entries())) {
      if (creditMinusDebit === 0) continue;
      const acc = accMap.get(code)!;
      if (acc.accountType === 'REVENUE') revenueClearedCount += 1;
      if (acc.accountType === 'EXPENSE') expenseClearedCount += 1;

      netProfitMinor += creditMinusDebit;
      if (creditMinusDebit > 0) {
        // Debe para dejar saldo en 0
        closingLines.push({
          accountCode: code,
          debitMinor: creditMinusDebit,
          creditMinor: 0,
          currency,
          memo: `Cierre anual ${params.fiscalYear}`,
        });
      } else {
        // Haber para dejar gasto en 0
        closingLines.push({
          accountCode: code,
          debitMinor: 0,
          creditMinor: Math.abs(creditMinusDebit),
          currency,
          memo: `Cierre anual ${params.fiscalYear}`,
        });
      }
    }

    if (closingLines.length === 0) {
      return {
        netProfitMinor: 0,
        revenueClearedCount: 0,
        expenseClearedCount: 0,
        closingEntries: [],
      };
    }

    if (netProfitMinor !== 0) {
      closingLines.push({
        accountCode: bridgeCode,
        debitMinor: netProfitMinor < 0 ? Math.abs(netProfitMinor) : 0,
        creditMinor: netProfitMinor > 0 ? netProfitMinor : 0,
        currency,
        memo: `Resultado del ejercicio ${params.fiscalYear}`,
      });
    }

    const closingEntries: JournalEntryRecord[] = [];
    await this.driver.runInTransaction(async () => {
      const zeroingJe = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.closingDateIso,
        sourceDocType: 'PERIOD_CLOSING',
        sourceDocId: `close_pl_${params.fiscalYear}`,
        memo: `Cierre de cuentas de resultados ejercicio ${params.fiscalYear}`,
        lines: closingLines,
      });
      closingEntries.push(zeroingJe);

      if (netProfitMinor !== 0) {
        const transferJe = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.closingDateIso,
          sourceDocType: 'PERIOD_CLOSING',
          sourceDocId: `close_re_${params.fiscalYear}`,
          memo: `Traslado a Resultados Acumulados ejercicio ${params.fiscalYear}`,
          lines: [
            {
              accountCode: bridgeCode,
              debitMinor: netProfitMinor > 0 ? netProfitMinor : 0,
              creditMinor: netProfitMinor < 0 ? Math.abs(netProfitMinor) : 0,
              currency,
              memo: 'Cierre puente resultado ejercicio',
            },
            {
              accountCode: retainedCode,
              debitMinor: netProfitMinor < 0 ? Math.abs(netProfitMinor) : 0,
              creditMinor: netProfitMinor > 0 ? netProfitMinor : 0,
              currency,
              memo: 'Capitalización resultados acumulados',
            },
          ],
        });
        closingEntries.push(transferJe);
      }
    });

    return {
      netProfitMinor,
      revenueClearedCount,
      expenseClearedCount,
      closingEntries,
    };
  }

  // --------------------------------------------------------------------------
  // 5. CONTABILIDAD DE COSTOS 5D, REGLAS HISTÓRICAS Y PRESUPUESTOS
  // --------------------------------------------------------------------------

  async listDistributionRules(tenantId: TenantId): Promise<CostDistributionRuleRecord[]> {
    return this.driver
      .collection<CostDistributionRuleRecord>('cost_distribution_rules')
      .listByTenant(tenantId);
  }

  async upsertDistributionRule(params: {
    actor: ErpActorContext;
    ruleCode: string;
    description: string;
    dimension: 1 | 2 | 3 | 4 | 5;
    validFromIso: string;
    validToIso: string;
    allocations: CostDistributionAllocationLine[];
  }): Promise<CostDistributionRuleRecord> {
    await this.assertAuthorized(params.actor, 'cost_distribution', 'create');
    if (params.validFromIso > params.validToIso) {
      throw new Error('Rango de vigencia inválido en regla de reparto.');
    }
    const pctSum = params.allocations.reduce(
      (sum, a) => sum.add(ErpDecimal.from(a.factorPercent, 4)),
      ErpDecimal.zero(4)
    );
    if (!pctSum.eq(ErpDecimal.from(100, 4))) {
      throw new Error(
        `FIN_DISTRIBUTION_SUM_INVALID: La suma de porcentajes de reparto (${pctSum.toString()}%) debe ser exactamente 100%.`
      );
    }

    const nowUtc = new Date().toISOString();
    return this.driver
      .collection<CostDistributionRuleRecord>('cost_distribution_rules')
      .insert({
        id: generateSecureId('cdr'),
        tenantId: params.actor.tenantId,
        ruleCode: params.ruleCode.trim().toUpperCase(),
        description: params.description.trim(),
        dimension: params.dimension,
        validFromIso: params.validFromIso,
        validToIso: params.validToIso,
        active: true,
        allocations: params.allocations,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
  }

  async computeCostAllocationReport(params: {
    tenantId: TenantId;
    fromDateIso: string;
    toDateIso: string;
    currency?: CurrencyCode;
  }): Promise<CostAllocationSummaryRow[]> {
    const currency = params.currency ?? 'PYG';
    const [entries, rules] = await Promise.all([
      this.accounting.listJournalEntries(params.tenantId),
      this.listDistributionRules(params.tenantId),
    ]);

    const agg = new Map<string, CostAllocationSummaryRow>();
    for (const je of entries) {
      if (je.currency !== currency || je.status === 'VOIDED') continue;
      if (je.postingDateIso < params.fromDateIso || je.postingDateIso > params.toDateIso) {
        continue;
      }
      const activeRules = rules.filter(
        (r) => r.active && r.validFromIso <= je.postingDateIso && je.postingDateIso <= r.validToIso
      );

      for (const l of je.lines) {
        if (!l.costCenterId) continue;
        // Buscar si alguna regla aplica al costCenterId o asignar directo en Dimensión 1
        const matchingRule = activeRules.find((r) =>
          r.allocations.some((a) => a.costCenterId === l.costCenterId)
        );
        if (matchingRule) {
          for (const alloc of matchingRule.allocations) {
            const key = `${matchingRule.dimension}:${alloc.costCenterId}`;
            const cur = agg.get(key) ?? {
              dimension: matchingRule.dimension,
              costCenterId: alloc.costCenterId,
              costCenterCode: alloc.costCenterCode,
              allocatedDebitMinor: 0,
              allocatedCreditMinor: 0,
              netCostMinor: 0,
            };
            const dPart = ErpDecimal.fromMinorUnits(l.debitMinor, currency, 6)
              .mul(alloc.factorPercent, 6)
              .div(100, 6)
              .toSafeMinorNumber(currency, 'HALF_UP');
            const cPart = ErpDecimal.fromMinorUnits(l.creditMinor, currency, 6)
              .mul(alloc.factorPercent, 6)
              .div(100, 6)
              .toSafeMinorNumber(currency, 'HALF_UP');
            cur.allocatedDebitMinor += dPart;
            cur.allocatedCreditMinor += cPart;
            cur.netCostMinor = cur.allocatedDebitMinor - cur.allocatedCreditMinor;
            agg.set(key, cur);
          }
        } else {
          const key = `1:${l.costCenterId}`;
          const cur = agg.get(key) ?? {
            dimension: 1,
            costCenterId: l.costCenterId,
            costCenterCode: l.costCenterId,
            allocatedDebitMinor: 0,
            allocatedCreditMinor: 0,
            netCostMinor: 0,
          };
          cur.allocatedDebitMinor += l.debitMinor;
          cur.allocatedCreditMinor += l.creditMinor;
          cur.netCostMinor = cur.allocatedDebitMinor - cur.allocatedCreditMinor;
          agg.set(key, cur);
        }
      }
    }

    return Array.from(agg.values()).sort(
      (a, b) => a.dimension - b.dimension || b.netCostMinor - a.netCostMinor
    );
  }

  async upsertAccountBudget(params: {
    actor: ErpActorContext;
    accountCode: string;
    fiscalYear: number;
    annualLimitMinor: MinorUnitAmount;
    monthlyLimitMinor?: MinorUnitAmount;
    costCenterId?: CostCenterId;
    currency?: CurrencyCode;
    actionOnExceed?: BudgetExceedAction;
  }): Promise<AccountBudgetRecord> {
    await this.assertAuthorized(params.actor, 'account_budget', 'create');
    assertSafeMinorAmount(params.annualLimitMinor, 'Límite presupuestario anual');

    const col = this.driver.collection<AccountBudgetRecord>('account_budgets');
    const existingList = await col.listByTenant(params.actor.tenantId);
    const existing = existingList.find(
      (b) =>
        b.accountCode === params.accountCode &&
        b.fiscalYear === params.fiscalYear &&
        (b.costCenterId ?? '') === (params.costCenterId ?? '')
    );
    const nowUtc = new Date().toISOString();

    if (existing) {
      return col.updateWithVersion(
        {
          ...existing,
          annualLimitMinor: params.annualLimitMinor,
          monthlyLimitMinor:
            params.monthlyLimitMinor ?? Math.round(params.annualLimitMinor / 12),
          actionOnExceed: params.actionOnExceed ?? existing.actionOnExceed,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );
    }

    return col.insert({
      id: generateSecureId('bdg'),
      tenantId: params.actor.tenantId,
      accountCode: params.accountCode.trim(),
      fiscalYear: params.fiscalYear,
      costCenterId: params.costCenterId,
      currency: params.currency ?? 'PYG',
      annualLimitMinor: params.annualLimitMinor,
      monthlyLimitMinor:
        params.monthlyLimitMinor ?? Math.round(params.annualLimitMinor / 12),
      actionOnExceed: params.actionOnExceed ?? 'BLOCK',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async listAccountBudgets(tenantId: TenantId): Promise<AccountBudgetRecord[]> {
    return this.driver
      .collection<AccountBudgetRecord>('account_budgets')
      .listByTenant(tenantId);
  }

  async postJournalEntryWithBudgetCheck(params: {
    actor: ErpActorContext;
    postingDateIso: string;
    sourceDocType: JournalSourceDocType;
    sourceDocId: string;
    memo: string;
    lines: UniversalJournalLineInput[];
  }): Promise<{ entry: JournalEntryRecord; warnings: string[] }> {
    await this.assertAuthorized(params.actor, 'journal_entry', 'post');
    const fiscalYear = Number(params.postingDateIso.slice(0, 4));
    const [budgets, existingEntries] = await Promise.all([
      this.listAccountBudgets(params.actor.tenantId),
      this.accounting.listJournalEntries(params.actor.tenantId),
    ]);

    const warnings: string[] = [];
    const proposedPerAccount = new Map<string, number>();
    for (const l of params.lines) {
      if (l.debitMinor > 0) {
        proposedPerAccount.set(
          l.accountCode,
          (proposedPerAccount.get(l.accountCode) ?? 0) + l.debitMinor
        );
      }
    }

    for (const [accountCode, proposedDebit] of Array.from(proposedPerAccount.entries())) {
      const budget = budgets.find(
        (b) => b.accountCode === accountCode && b.fiscalYear === fiscalYear
      );
      if (!budget || budget.actionOnExceed === 'IGNORE') continue;

      let ytdUsed = 0;
      for (const je of existingEntries) {
        if (je.fiscalYear !== fiscalYear || je.status === 'VOIDED') continue;
        for (const l of je.lines) {
          if (l.accountCode === accountCode) {
            ytdUsed += l.debitMinor - l.creditMinor;
          }
        }
      }

      const projectedTotal = ytdUsed + proposedDebit;
      if (projectedTotal > budget.annualLimitMinor) {
        const msg = `FIN_BUDGET_EXCEEDED: Cuenta '${accountCode}' proyecta ${projectedTotal} vs límite anual ${budget.annualLimitMinor} en ${fiscalYear}.`;
        if (budget.actionOnExceed === 'BLOCK') {
          throw new Error(msg);
        }
        warnings.push(msg);
      }
    }

    const entry = await this.accounting.postJournalEntry({
      actor: params.actor,
      postingDateIso: params.postingDateIso,
      sourceDocType: params.sourceDocType,
      sourceDocId: params.sourceDocId,
      memo: params.memo,
      lines: params.lines,
    });

    return { entry, warnings };
  }

  // --------------------------------------------------------------------------
  // 6. ACTIVOS FIJOS NIC 16 (CAPITALIZACIÓN, DEPRECIACIÓN Y BAJA/VENTA)
  // --------------------------------------------------------------------------

  async listFixedAssetsNic16(tenantId: TenantId): Promise<FixedAssetNic16Record[]> {
    return this.driver
      .collection<FixedAssetNic16Record>('fixed_assets_nic16')
      .listByTenant(tenantId);
  }

  async createFixedAssetNic16(params: {
    actor: ErpActorContext;
    assetCode: string;
    description: string;
    assetClass: FixedAssetNic16Class;
    currency?: CurrencyCode;
    acquisitionDateIso: string;
    usefulLifeMonths: number;
    method: FixedAssetDepreciationMethod;
    decliningFactorPercent?: number;
    switchToStraightLine?: boolean;
    salvageValueMinor?: MinorUnitAmount;
    costCenterId?: CostCenterId;
    assetAccountCode?: string;
    accumDepAccountCode?: string;
    depExpenseAccountCode?: string;
    clearingAccountCode?: string;
  }): Promise<FixedAssetNic16Record> {
    await this.assertAuthorized(params.actor, 'fixed_asset', 'create');
    if (!Number.isInteger(params.usefulLifeMonths) || params.usefulLifeMonths <= 0) {
      throw new Error('La vida útil del activo debe ser un entero positivo en meses.');
    }
    const salvage = params.salvageValueMinor ?? 0;
    assertSafeMinorAmount(salvage, 'Valor residual NIC 16');

    const nowUtc = new Date().toISOString();
    return this.driver
      .collection<FixedAssetNic16Record>('fixed_assets_nic16')
      .insert({
        id: generateSecureId('fa16'),
        tenantId: params.actor.tenantId,
        assetCode: params.assetCode.trim().toUpperCase(),
        description: params.description.trim(),
        assetClass: params.assetClass,
        currency: params.currency ?? 'PYG',
        acquisitionDateIso: params.acquisitionDateIso,
        usefulLifeMonths: params.usefulLifeMonths,
        method: params.method,
        decliningFactorPercent: params.decliningFactorPercent ?? 200,
        switchToStraightLine: params.switchToStraightLine ?? true,
        salvageValueMinor: salvage,
        acquisitionCostMinor: 0,
        accumulatedDepreciationMinor: 0,
        netBookValueMinor: 0,
        depreciatedMonths: 0,
        assetAccountCode: params.assetAccountCode ?? '1.2.01',
        accumDepAccountCode: params.accumDepAccountCode ?? '1.2.02',
        depExpenseAccountCode: params.depExpenseAccountCode ?? '5.2.02',
        clearingAccountCode: params.clearingAccountCode ?? '2.1.03',
        costCenterId: params.costCenterId,
        status: 'NEW',
        transactions: [],
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
  }

  async capitalizeFixedAsset(params: {
    actor: ErpActorContext;
    assetId: string;
    capitalizationDateIso: string;
    acquisitionCostMinor: MinorUnitAmount;
    clearingAccountCode?: string;
    memo?: string;
  }): Promise<{ asset: FixedAssetNic16Record; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'fixed_asset', 'post');
    assertSafeMinorAmount(params.acquisitionCostMinor, 'Costo de adquisición');
    if (params.acquisitionCostMinor <= 0) {
      throw new Error('El costo de capitalización debe ser mayor a cero.');
    }
    await this.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<FixedAssetNic16Record>('fixed_assets_nic16');
    return this.driver.runInTransaction(async () => {
      const asset = await col.findById(params.actor.tenantId, params.assetId);
      if (!asset) {
        throw new Error('Activo Fijo NIC 16 no encontrado.');
      }
      if (asset.status !== 'NEW') {
        throw new Error(
          `El activo ${asset.assetCode} ya está en estado '${asset.status}' y no admite nueva capitalización inicial.`
        );
      }
      if (params.acquisitionCostMinor <= asset.salvageValueMinor) {
        throw new Error(
          'El costo de adquisición debe superar al valor residual para amortizar según NIC 16.'
        );
      }

      const clearing = params.clearingAccountCode ?? asset.clearingAccountCode;
      const journalEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.capitalizationDateIso,
        sourceDocType: 'ASSET_CAP',
        sourceDocId: asset.id,
        memo: params.memo?.trim() || `Capitalización Activo ${asset.assetCode}: ${asset.description}`,
        lines: [
          {
            accountCode: asset.assetAccountCode,
            costCenterId: asset.costCenterId,
            debitMinor: params.acquisitionCostMinor,
            creditMinor: 0,
            currency: asset.currency,
            memo: `Alta NIC 16 ${asset.assetCode}`,
          },
          {
            accountCode: clearing,
            costCenterId: asset.costCenterId,
            debitMinor: 0,
            creditMinor: params.acquisitionCostMinor,
            currency: asset.currency,
            memo: `Contrapartida alta ${asset.assetCode}`,
          },
        ],
      });

      const updated = await col.updateWithVersion(
        {
          ...asset,
          status: 'CAPITALIZED',
          capitalizationDateIso: params.capitalizationDateIso,
          acquisitionCostMinor: params.acquisitionCostMinor,
          accumulatedDepreciationMinor: 0,
          netBookValueMinor: params.acquisitionCostMinor,
          clearingAccountCode: clearing,
          transactions: [
            ...asset.transactions,
            {
              id: generateSecureId('fatx'),
              txType: 'CAPITALIZATION',
              postingDateIso: params.capitalizationDateIso,
              amountMinor: params.acquisitionCostMinor,
              journalEntryId: journalEntry.id,
              memo: journalEntry.memo,
            },
          ],
          updatedAtUtc: new Date().toISOString(),
        },
        asset.version
      );

      return { asset: updated, journalEntry };
    });
  }

  simulateDepreciationSchedule(params: {
    acquisitionCostMinor: MinorUnitAmount;
    salvageValueMinor: MinorUnitAmount;
    usefulLifeMonths: number;
    method: FixedAssetDepreciationMethod;
    currency?: CurrencyCode;
    decliningFactorPercent?: number;
    switchToStraightLine?: boolean;
    startFromMonth?: number;
    alreadyAccumulatedMinor?: MinorUnitAmount;
    monthsToProject?: number;
  }): DepreciationSimulationLine[] {
    const currency = params.currency ?? 'PYG';
    if (params.method === 'NO_DEPRECIATION') return [];

    const totalMonths = params.usefulLifeMonths;
    const startMonth = params.startFromMonth ?? 1;
    const endMonth = Math.min(
      totalMonths,
      startMonth + (params.monthsToProject ?? totalMonths) - 1
    );
    const salvage = params.salvageValueMinor;
    const cost = params.acquisitionCostMinor;
    const maxDepreciable = Math.max(0, cost - salvage);
    const decimals = ISO_CURRENCY_DECIMALS[currency];
    const factorRatio = ErpDecimal.from(params.decliningFactorPercent ?? 200, 6).div(100, 6);

    let accumulated = params.alreadyAccumulatedMinor ?? 0;
    const rows: DepreciationSimulationLine[] = [];

    for (let m = startMonth; m <= endMonth; m += 1) {
      if (accumulated >= maxDepreciable) break;
      const nbvBefore = cost - accumulated;
      const remainingMonths = totalMonths - m + 1;
      const remainingDepreciable = Math.max(0, nbvBefore - salvage);
      let monthlyDep = 0;
      let switched = false;

      if (m === totalMonths) {
        monthlyDep = remainingDepreciable;
      } else if (params.method === 'STRAIGHT_LINE') {
        const slDec = ErpDecimal.fromMinorUnits(maxDepreciable, currency, 8).div(totalMonths, 8);
        monthlyDep = slDec.toSafeMinorNumber(currency, 'HALF_UP');
      } else {
        // Declining Balance: monthly rate = factorRatio / totalMonths
        const dbMonthlyDec = ErpDecimal.fromMinorUnits(nbvBefore, currency, 8)
          .mul(factorRatio, 8)
          .div(totalMonths, 8);
        const dbMonthly = dbMonthlyDec.toSafeMinorNumber(currency, 'HALF_UP');

        const slRemainingDec = ErpDecimal.fromMinorUnits(remainingDepreciable, currency, 8).div(
          remainingMonths,
          8
        );
        const slRemaining = slRemainingDec.toSafeMinorNumber(currency, 'HALF_UP');

        if ((params.switchToStraightLine ?? true) && slRemaining > dbMonthly) {
          monthlyDep = slRemaining;
          switched = true;
        } else {
          monthlyDep = dbMonthly;
        }
      }

      monthlyDep = Math.max(0, Math.min(monthlyDep, remainingDepreciable));
      accumulated += monthlyDep;
      const nbvAfter = cost - accumulated;
      // Sanity check scale
      void decimals;

      rows.push({
        periodIndex: m,
        depreciationMinor: monthlyDep,
        accumulatedMinor: accumulated,
        netBookValueMinor: nbvAfter,
        switchedToStraightLine: switched,
      });
    }

    return rows;
  }

  async runDepreciation(params: {
    actor: ErpActorContext;
    postingDateIso: string;
    assetId?: string;
    monthsToDepreciate?: number;
  }): Promise<{
    processedAssets: FixedAssetNic16Record[];
    totalDepreciationMinor: number;
    journalEntry: JournalEntryRecord | null;
  }> {
    await this.assertAuthorized(params.actor, 'fixed_asset', 'post');
    await this.ensureExtendedChartAccounts(params.actor);

    const monthsCount = params.monthsToDepreciate ?? 1;
    if (!Number.isInteger(monthsCount) || monthsCount <= 0) {
      throw new Error('La cantidad de meses a depreciar debe ser >= 1.');
    }

    const col = this.driver.collection<FixedAssetNic16Record>('fixed_assets_nic16');
    return this.driver.runInTransaction(async () => {
      const allAssets = await col.listByTenant(params.actor.tenantId);
      const targets = allAssets.filter(
        (a) =>
          (!params.assetId || a.id === params.assetId) &&
          a.status === 'CAPITALIZED' &&
          a.method !== 'NO_DEPRECIATION' &&
          a.depreciatedMonths < a.usefulLifeMonths &&
          a.netBookValueMinor > a.salvageValueMinor
      );

      if (targets.length === 0) {
        return { processedAssets: [], totalDepreciationMinor: 0, journalEntry: null };
      }

      const journalLines: UniversalJournalLineInput[] = [];
      const stagedUpdates: { asset: FixedAssetNic16Record; depAmount: number; nextMonths: number }[] = [];
      let totalDep = 0;

      for (const asset of targets) {
        const schedule = this.simulateDepreciationSchedule({
          acquisitionCostMinor: asset.acquisitionCostMinor,
          salvageValueMinor: asset.salvageValueMinor,
          usefulLifeMonths: asset.usefulLifeMonths,
          method: asset.method,
          currency: asset.currency,
          decliningFactorPercent: asset.decliningFactorPercent,
          switchToStraightLine: asset.switchToStraightLine,
          startFromMonth: asset.depreciatedMonths + 1,
          alreadyAccumulatedMinor: asset.accumulatedDepreciationMinor,
          monthsToProject: monthsCount,
        });

        const depAmount = schedule.reduce((s, r) => s + r.depreciationMinor, 0);
        if (depAmount <= 0) continue;

        totalDep += depAmount;
        journalLines.push(
          {
            accountCode: asset.depExpenseAccountCode,
            costCenterId: asset.costCenterId,
            debitMinor: depAmount,
            creditMinor: 0,
            currency: asset.currency,
            memo: `Depreciación ${asset.assetCode} (${schedule.length} mes/es)`,
          },
          {
            accountCode: asset.accumDepAccountCode,
            costCenterId: asset.costCenterId,
            debitMinor: 0,
            creditMinor: depAmount,
            currency: asset.currency,
            memo: `Dep. acum. ${asset.assetCode}`,
          }
        );

        stagedUpdates.push({
          asset,
          depAmount,
          nextMonths: asset.depreciatedMonths + schedule.length,
        });
      }

      if (journalLines.length === 0) {
        return { processedAssets: [], totalDepreciationMinor: 0, journalEntry: null };
      }

      const journalEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'ASSET_DEP',
        sourceDocId: generateSecureId('deprun'),
        memo: `Ejecución de depreciación NIC 16 (${stagedUpdates.length} activo/s)`,
        lines: journalLines,
      });

      const processedAssets: FixedAssetNic16Record[] = [];
      for (const item of stagedUpdates) {
        const nextAccum = item.asset.accumulatedDepreciationMinor + item.depAmount;
        const nextNbv = item.asset.acquisitionCostMinor - nextAccum;
        const updated = await col.updateWithVersion(
          {
            ...item.asset,
            accumulatedDepreciationMinor: nextAccum,
            netBookValueMinor: nextNbv,
            depreciatedMonths: item.nextMonths,
            transactions: [
              ...item.asset.transactions,
              {
                id: generateSecureId('fatx'),
                txType: 'DEPRECIATION',
                postingDateIso: params.postingDateIso,
                amountMinor: item.depAmount,
                journalEntryId: journalEntry.id,
                memo: journalEntry.memo,
              },
            ],
            updatedAtUtc: new Date().toISOString(),
          },
          item.asset.version
        );
        processedAssets.push(updated);
      }

      return {
        processedAssets,
        totalDepreciationMinor: totalDep,
        journalEntry,
      };
    });
  }

  async retireFixedAsset(params: {
    actor: ErpActorContext;
    assetId: string;
    retirementDateIso: string;
    mode: 'SALE' | 'SCRAPPING';
    saleProceedsMinor?: MinorUnitAmount;
    receivableAccountCode?: string;
    gainAccountCode?: string;
    lossAccountCode?: string;
    memo?: string;
  }): Promise<{
    asset: FixedAssetNic16Record;
    gainOrLossMinor: number;
    journalEntry: JournalEntryRecord;
  }> {
    await this.assertAuthorized(params.actor, 'fixed_asset', 'post');
    await this.ensureExtendedChartAccounts(params.actor);

    const proceeds = params.mode === 'SALE' ? (params.saleProceedsMinor ?? 0) : 0;
    assertSafeMinorAmount(proceeds, 'Valor de venta de activo');

    const col = this.driver.collection<FixedAssetNic16Record>('fixed_assets_nic16');
    return this.driver.runInTransaction(async () => {
      const asset = await col.findById(params.actor.tenantId, params.assetId);
      if (!asset) {
        throw new Error('Activo Fijo NIC 16 no encontrado.');
      }
      if (asset.status !== 'CAPITALIZED') {
        throw new Error(
          `Solo un activo CAPITALIZED puede darse de baja (estado actual: ${asset.status}).`
        );
      }

      const nbv = asset.acquisitionCostMinor - asset.accumulatedDepreciationMinor;
      const gainOrLoss = proceeds - nbv;
      const lines: UniversalJournalLineInput[] = [];

      // 1. Ingreso por venta (si aplica)
      if (proceeds > 0) {
        lines.push({
          accountCode: params.receivableAccountCode ?? '1.1.01',
          costCenterId: asset.costCenterId,
          debitMinor: proceeds,
          creditMinor: 0,
          currency: asset.currency,
          memo: `Realización venta activo ${asset.assetCode}`,
        });
      }

      // 2. Reversión depreciación acumulada
      if (asset.accumulatedDepreciationMinor > 0) {
        lines.push({
          accountCode: asset.accumDepAccountCode,
          costCenterId: asset.costCenterId,
          debitMinor: asset.accumulatedDepreciationMinor,
          creditMinor: 0,
          currency: asset.currency,
          memo: `Baja dep. acum. ${asset.assetCode}`,
        });
      }

      // 3. Baja del valor bruto del activo
      lines.push({
        accountCode: asset.assetAccountCode,
        costCenterId: asset.costCenterId,
        debitMinor: 0,
        creditMinor: asset.acquisitionCostMinor,
        currency: asset.currency,
        memo: `Baja costo bruto ${asset.assetCode}`,
      });

      // 4. Ganancia o pérdida por baja NIC 16
      if (gainOrLoss > 0) {
        lines.push({
          accountCode: params.gainAccountCode ?? '4.2.02',
          costCenterId: asset.costCenterId,
          debitMinor: 0,
          creditMinor: gainOrLoss,
          currency: asset.currency,
          memo: `Utilidad por venta de activo ${asset.assetCode}`,
        });
      } else if (gainOrLoss < 0) {
        lines.push({
          accountCode: params.lossAccountCode ?? '5.2.04',
          costCenterId: asset.costCenterId,
          debitMinor: Math.abs(gainOrLoss),
          creditMinor: 0,
          currency: asset.currency,
          memo:
            params.mode === 'SCRAPPING'
              ? `Pérdida por desguace de activo ${asset.assetCode}`
              : `Pérdida por venta de activo ${asset.assetCode}`,
        });
      }

      const journalEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.retirementDateIso,
        sourceDocType: 'ASSET_RET',
        sourceDocId: asset.id,
        memo: params.memo?.trim() || `Baja NIC 16 (${params.mode}) ${asset.assetCode}`,
        lines,
      });

      const updated = await col.updateWithVersion(
        {
          ...asset,
          status: 'RETIRED',
          retirementDateIso: params.retirementDateIso,
          netBookValueMinor: 0,
          transactions: [
            ...asset.transactions,
            {
              id: generateSecureId('fatx'),
              txType:
                params.mode === 'SALE' ? 'RETIREMENT_SALE' : 'RETIREMENT_SCRAPPING',
              postingDateIso: params.retirementDateIso,
              amountMinor: proceeds,
              journalEntryId: journalEntry.id,
              memo: journalEntry.memo,
            },
          ],
          updatedAtUtc: new Date().toISOString(),
        },
        asset.version
      );

      return { asset: updated, gainOrLossMinor: gainOrLoss, journalEntry };
    });
  }
}
