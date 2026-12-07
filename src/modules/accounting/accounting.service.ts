// ============================================================================
// SITTO ERP — SERVICIO CONTABLE INTERNO (UNIVERSAL JOURNAL ACDOCA)
// ============================================================================

import {
  AuditLedgerService,
  DocumentSequenceService,
  OutboxService,
  TenantModuleService,
  evaluateErpAuthorization,
  generateSecureId,
  validateDoubleEntryJournalLines,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
  type UniversalJournalLineInput,
} from '@/erp/kernel';
import type { GoodsReceiptRecord, PurchaseOrderRecord } from '@/modules/purchasing';
import type { DeliveryNoteRecord, SalesOrderRecord } from '@/modules/sales';
import type { WalletMovementRecord } from '@/modules/wallet';
import type {
  AccountType,
  AgingBucketSummary,
  AgingItemRow,
  CashflowProjectionReport,
  ChartOfAccountRecord,
  FiscalPeriodRecord,
  JournalEntryRecord,
  JournalSourceDocType,
  ProfitAndLossReport,
  TrialBalanceReport,
  TrialBalanceRow,
} from './types';

export const PARAGUAY_BASE_CHART_TEMPLATE: {
  code: string;
  name: string;
  accountType: AccountType;
}[] = [
  { code: '1.1.01', name: 'Caja y Bancos (Referencia Interna)', accountType: 'ASSET' },
  { code: '1.1.02', name: 'Cuentas por Cobrar Comerciales', accountType: 'ASSET' },
  { code: '1.1.03', name: 'Inventario de Mercaderías', accountType: 'ASSET' },
  { code: '1.2.01', name: 'Activos Fijos Netos', accountType: 'ASSET' },
  { code: '2.1.01', name: 'Cuentas por Pagar Proveedores (Pro-Forma)', accountType: 'LIABILITY' },
  { code: '2.1.02', name: 'Comisiones Espacios Aliados por Conciliar', accountType: 'LIABILITY' },
  { code: '3.1.01', name: 'Capital y Resultados Acumulados', accountType: 'EQUITY' },
  { code: '4.1.01', name: 'Ingresos Operativos por Ventas', accountType: 'REVENUE' },
  { code: '4.1.02', name: 'Ingresos por Servicios', accountType: 'REVENUE' },
  { code: '5.1.01', name: 'Costo de Mercadería Vendida (COGS)', accountType: 'EXPENSE' },
  { code: '5.2.01', name: 'Gastos de Espacios Aliados y Operación', accountType: 'EXPENSE' },
  { code: '5.2.02', name: 'Depreciación Operativa de Activos', accountType: 'EXPENSE' },
];

function parseIsoDateParts(dateIso: string): { year: number; month: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    throw new Error('La fecha contable debe usar formato ISO YYYY-MM-DD.');
  }
  const year = Number(dateIso.slice(0, 4));
  const month = Number(dateIso.slice(5, 7));
  if (month < 1 || month > 12) {
    throw new Error('Mes contable inválido en la fecha indicada.');
  }
  return { year, month };
}

function fiscalPeriodId(tenantId: string, year: number, month: number): string {
  return `fp_${tenantId}_${year}_${String(month).padStart(2, '0')}`;
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const diffMs = Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`);
  return Math.floor(diffMs / (24 * 60 * 60 * 1000));
}

function classifyAgingBucket(daysOverdue: number): AgingItemRow['bucket'] {
  if (daysOverdue <= 30) return '0_30';
  if (daysOverdue <= 60) return '31_60';
  if (daysOverdue <= 90) return '61_90';
  return 'OVER_90';
}

function buildAgingSummary(items: AgingItemRow[]): AgingBucketSummary {
  const summary: AgingBucketSummary = {
    current0To30Minor: 0,
    days31To60Minor: 0,
    days61To90Minor: 0,
    over90DaysMinor: 0,
    totalMinor: 0,
    items,
  };
  for (const it of items) {
    summary.totalMinor += it.amountMinor;
    if (it.bucket === '0_30') summary.current0To30Minor += it.amountMinor;
    else if (it.bucket === '31_60') summary.days31To60Minor += it.amountMinor;
    else if (it.bucket === '61_90') summary.days61To90Minor += it.amountMinor;
    else summary.over90DaysMinor += it.amountMinor;
  }
  return summary;
}

export class AccountingService {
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

  private async assertAccountingAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post' | 'void' | 'export'
  ) {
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
        auth.reason ?? `Sin autorización en Contabilidad Interna (${resource}:${action}).`
      );
    }
  }

  // --------------------------------------------------------------------------
  // 1. PLAN DE CUENTAS BASE PARAGUAY (INICIALIZACIÓN EXPLÍCITA + EDITABLE)
  // --------------------------------------------------------------------------

  async initializeParaguayChartOfAccounts(
    actor: ErpActorContext
  ): Promise<ChartOfAccountRecord[]> {
    await this.assertAccountingAuthorized(actor, 'chart_of_accounts', 'create');
    const col = this.driver.collection<ChartOfAccountRecord>('chart_of_accounts');
    const existing = await col.listByTenant(actor.tenantId);
    const existingCodes = new Set(existing.map((a) => a.code));
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const created: ChartOfAccountRecord[] = [];
      for (const tpl of PARAGUAY_BASE_CHART_TEMPLATE) {
        if (existingCodes.has(tpl.code)) continue;
        const acc = await col.insert({
          id: generateSecureId('coa'),
          tenantId: actor.tenantId,
          code: tpl.code,
          name: tpl.name,
          accountType: tpl.accountType,
          isPostable: true,
          active: true,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });
        created.push(acc);
      }

      if (created.length > 0) {
        await this.audit.record({
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          module: 'ACCOUNTING_INTERNAL',
          entityType: 'CHART_OF_ACCOUNTS',
          entityId: actor.tenantId,
          action: 'INIT_PARAGUAY_BASE_COA',
          after: { accountsCreated: created.length },
        });
      }

      return [...existing, ...created].sort((a, b) => a.code.localeCompare(b.code));
    });
  }

  async createAccount(params: {
    actor: ErpActorContext;
    code: string;
    name: string;
    accountType: AccountType;
    isPostable?: boolean;
    isControlAccount?: boolean;
    controlRole?: 'AR' | 'AP';
    isConfidential?: boolean;
    isFrozen?: boolean;
    isBudgetRelevant?: boolean;
    currencyCode?: CurrencyCode | 'MULTI';
  }): Promise<ChartOfAccountRecord> {
    await this.assertAccountingAuthorized(params.actor, 'chart_of_accounts', 'create');
    const code = params.code.trim();
    const name = params.name.trim();
    if (!/^[0-9]+(\.[0-9]+)*$/.test(code)) {
      throw new Error('El código contable debe ser jerárquico numérico (ej. 5.2.05).');
    }
    if (name.length < 2) {
      throw new Error('El nombre de la cuenta contable es obligatorio.');
    }

    const col = this.driver.collection<ChartOfAccountRecord>('chart_of_accounts');
    const existing = await col.listByTenant(params.actor.tenantId);
    if (existing.some((a) => a.code === code)) {
      throw new Error(`La cuenta contable ${code} ya existe en tu plan de cuentas.`);
    }

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const acc = await col.insert({
        id: generateSecureId('coa'),
        tenantId: params.actor.tenantId,
        code,
        name,
        accountType: params.accountType,
        isPostable: params.isPostable ?? true,
        active: true,
        isControlAccount: params.isControlAccount,
        controlRole: params.controlRole,
        isConfidential: params.isConfidential,
        isFrozen: params.isFrozen,
        isBudgetRelevant: params.isBudgetRelevant,
        currencyCode: params.currencyCode,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'ACCOUNTING_INTERNAL',
        entityType: 'CHART_OF_ACCOUNTS',
        entityId: acc.id,
        action: 'CREATE_ACCOUNT',
        after: acc,
      });

      return acc;
    });
  }

  async listAccounts(tenantId: TenantId): Promise<ChartOfAccountRecord[]> {
    const all = await this.driver
      .collection<ChartOfAccountRecord>('chart_of_accounts')
      .listByTenant(tenantId);
    return all.sort((a, b) => a.code.localeCompare(b.code));
  }

  // --------------------------------------------------------------------------
  // 2. CIERRE DE PERÍODOS CONTABLES (BLOQUEO RETROACTIVO ESTILO SAP OB52)
  // --------------------------------------------------------------------------

  async closeFiscalPeriod(params: {
    actor: ErpActorContext;
    year: number;
    month: number;
  }): Promise<FiscalPeriodRecord> {
    await this.assertAccountingAuthorized(params.actor, 'fiscal_period', 'post');
    if (!Number.isInteger(params.year) || !Number.isInteger(params.month) || params.month < 1 || params.month > 12) {
      throw new Error('Año o mes de período contable inválido.');
    }

    const col = this.driver.collection<FiscalPeriodRecord>('fiscal_periods');
    const id = fiscalPeriodId(params.actor.tenantId, params.year, params.month);
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const existing = await col.findById(params.actor.tenantId, id);
      if (existing && existing.status === 'CLOSED') {
        return existing;
      }

      const period = existing
        ? await col.updateWithVersion(
            {
              ...existing,
              status: 'CLOSED',
              closedAtUtc: nowUtc,
              closedByUserId: params.actor.userId,
              updatedAtUtc: nowUtc,
            },
            existing.version
          )
        : await col.insert({
            id,
            tenantId: params.actor.tenantId,
            year: params.year,
            month: params.month,
            status: 'CLOSED',
            closedAtUtc: nowUtc,
            closedByUserId: params.actor.userId,
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'ACCOUNTING_INTERNAL',
        entityType: 'FISCAL_PERIOD',
        entityId: period.id,
        action: 'CLOSE_FISCAL_PERIOD',
        after: { year: period.year, month: period.month, status: 'CLOSED' },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'FISCAL_PERIOD',
        aggregateId: period.id,
        eventType: 'erp.accounting.period_closed',
        payload: { year: period.year, month: period.month },
      });

      return period;
    });
  }

  async listFiscalPeriods(tenantId: TenantId): Promise<FiscalPeriodRecord[]> {
    const all = await this.driver
      .collection<FiscalPeriodRecord>('fiscal_periods')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.year - a.year || b.month - a.month);
  }

  private async assertPeriodOpen(
    tenantId: TenantId,
    year: number,
    month: number
  ): Promise<void> {
    const fp = await this.driver
      .collection<FiscalPeriodRecord>('fiscal_periods')
      .findById(tenantId, fiscalPeriodId(tenantId, year, month));
    if (fp && fp.status === 'CLOSED') {
      throw new Error(
        `Período contable cerrado (${year}-${String(month).padStart(2, '0')}): no se permiten asientos ni reversiones retroactivas.`
      );
    }
  }

  // --------------------------------------------------------------------------
  // 3. DIARIO UNIVERSAL DE PARTIDA DOBLE (ACDOCA · DEBE === HABER ACID)
  // --------------------------------------------------------------------------

  private async assertPostingPeriodRecordAllows(
    tenantId: TenantId,
    postingDateIso: string,
    sourceDocType: JournalSourceDocType,
    isSalesDocument?: boolean
  ): Promise<void> {
    interface PostingPeriodRow {
      id: string;
      tenantId: string;
      periodCode: string;
      startDateIso: string;
      endDateIso: string;
      status: 'UNLOCKED' | 'UNLOCKED_EXCEPT_SALES' | 'CLOSING_PERIOD' | 'LOCKED' | 'ARCHIVED';
      version: number;
      createdAtUtc: string;
      updatedAtUtc: string;
      deletedAtUtc: string | null;
    }

    const periods = await this.driver
      .collection<PostingPeriodRow>('posting_periods')
      .listByTenant(tenantId);

    // Retrocompatibilidad: si el tenant aún no definió sub-períodos granulares en M1,
    // opera únicamente con fiscal_periods vía assertPeriodOpen.
    if (periods.length === 0) return;

    const match = periods.find(
      (p) => p.startDateIso <= postingDateIso && postingDateIso <= p.endDateIso
    );
    if (!match) {
      throw new Error(
        `ADM_PERIOD_LOCKED: No existe período de contabilización definido para la fecha ${postingDateIso}.`
      );
    }
    if (match.status === 'LOCKED' || match.status === 'ARCHIVED') {
      throw new Error(
        `ADM_PERIOD_LOCKED: El período ${match.periodCode} está bloqueado (${match.status}).`
      );
    }
    if (match.status === 'CLOSING_PERIOD' && sourceDocType !== 'PERIOD_CLOSING') {
      throw new Error(
        `ADM_PERIOD_LOCKED: El período ${match.periodCode} está en CLOSING_PERIOD y solo admite asientos de cierre.`
      );
    }
    const allowedSalesDocs =
      isSalesDocument || sourceDocType === 'DN' || sourceDocType === 'PMT_IN';
    if (match.status === 'UNLOCKED_EXCEPT_SALES' && !allowedSalesDocs) {
      throw new Error(
        `ADM_PERIOD_LOCKED: El período ${match.periodCode} (UNLOCKED_EXCEPT_SALES) solo admite documentos de Ventas.`
      );
    }
  }

  async postJournalEntry(params: {
    actor: ErpActorContext;
    postingDateIso: string;
    sourceDocType: JournalSourceDocType;
    sourceDocId: string;
    memo: string;
    lines: UniversalJournalLineInput[];
    isSalesDocument?: boolean;
  }): Promise<JournalEntryRecord> {
    await this.assertAccountingAuthorized(params.actor, 'journal_entry', 'post');
    const { year, month } = parseIsoDateParts(params.postingDateIso);
    await this.assertPeriodOpen(params.actor.tenantId, year, month);
    await this.assertPostingPeriodRecordAllows(
      params.actor.tenantId,
      params.postingDateIso,
      params.sourceDocType,
      params.isSalesDocument
    );

    if (params.memo.trim().length < 3) {
      throw new Error('Todo asiento contable requiere una glosa descriptiva.');
    }

    // 1. Invariante ACID Debe === Haber
    const validation = validateDoubleEntryJournalLines(params.lines);
    if (!validation.balanced) {
      throw new Error(validation.error ?? 'El asiento contable no está balanceado.');
    }

    // 2. Validar existencia, imputabilidad, congelamiento, confidencialidad y cuentas control
    const accounts = await this.listAccounts(params.actor.tenantId);
    const accMap = new Map(accounts.map((a) => [a.code, a]));
    const canPostConfidential = params.actor.roleCodes.some(
      (role) =>
        role === 'SUPER_ADMIN' ||
        role === 'ERP_ADMIN' ||
        role === 'FINANCE_CONTROLLER'
    );

    for (const line of params.lines) {
      const acc = accMap.get(line.accountCode);
      if (!acc || !acc.active) {
        throw new Error(
          `Cuenta contable '${line.accountCode}' inexistente o inactiva.`
        );
      }
      if (!acc.isPostable) {
        throw new Error(
          `FIN_ACCOUNT_NOT_POSTABLE: La cuenta título '${line.accountCode}' no es imputable.`
        );
      }
      if (acc.isFrozen) {
        throw new Error(
          `FIN_ACCOUNT_FROZEN: La cuenta '${line.accountCode}' está congelada y rechaza contabilizaciones.`
        );
      }
      if (acc.isConfidential && !canPostConfidential) {
        throw new Error(
          `FIN_CONFIDENTIAL_ACCOUNT_FORBIDDEN: Acceso denegado para imputar a cuenta confidencial '${line.accountCode}'.`
        );
      }
      if (acc.isControlAccount && !line.partnerId) {
        throw new Error(
          `FIN_INVALID_CONTROL_ACCOUNT_BP: La cuenta asociativa '${line.accountCode}' requiere Socio de Negocio (partnerId).`
        );
      }
      if (acc.currencyCode && acc.currencyCode !== 'MULTI' && acc.currencyCode !== line.currency) {
        throw new Error(
          `FIN_INVALID_ACCOUNT_CURRENCY: La cuenta '${line.accountCode}' solo opera en ${acc.currencyCode}.`
        );
      }
    }

    const currency = params.lines[0].currency;
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const { documentNumber } = await this.sequences.nextDocumentNumber(
        params.actor.tenantId,
        'JE',
        year
      );

      const entry = await this.driver
        .collection<JournalEntryRecord>('journal_entries')
        .insert({
          id: generateSecureId('je'),
          tenantId: params.actor.tenantId,
          entryNumber: documentNumber,
          postingDateIso: params.postingDateIso,
          fiscalYear: year,
          fiscalMonth: month,
          sourceDocType: params.sourceDocType,
          sourceDocId: params.sourceDocId,
          currency,
          totalDebitMinor: validation.totalDebitMinor,
          totalCreditMinor: validation.totalCreditMinor,
          status: 'POSTED',
          reversedByEntryId: null,
          memo: params.memo.trim(),
          lines: params.lines,
          postedByUserId: params.actor.userId,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'ACCOUNTING_INTERNAL',
        entityType: 'JOURNAL_ENTRY',
        entityId: entry.id,
        action: 'POST_JOURNAL_ENTRY',
        after: {
          entryNumber: entry.entryNumber,
          postingDateIso: entry.postingDateIso,
          sourceDocType: entry.sourceDocType,
          totalDebitMinor: entry.totalDebitMinor,
          totalCreditMinor: entry.totalCreditMinor,
          currency,
        },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'JOURNAL_ENTRY',
        aggregateId: entry.id,
        eventType: 'erp.accounting.journal_posted',
        payload: {
          entryNumber: entry.entryNumber,
          totalDebitMinor: entry.totalDebitMinor,
          currency,
        },
      });

      return entry;
    });
  }

  /**
   * Estándar SAP/ISO: los asientos contabilizados jamás se borran; se anulan
   * emitiendo un contra-asiento espejo exacto dentro de un período contable abierto.
   */
  async voidJournalEntry(params: {
    actor: ErpActorContext;
    entryId: string;
    reversalDateIso: string;
    reason: string;
  }): Promise<{ voidedOriginal: JournalEntryRecord; reversalEntry: JournalEntryRecord }> {
    await this.assertAccountingAuthorized(params.actor, 'journal_entry', 'void');
    const col = this.driver.collection<JournalEntryRecord>('journal_entries');
    const existing = await col.findById(params.actor.tenantId, params.entryId);
    if (!existing) {
      throw new Error('Asiento contable no encontrado.');
    }
    if (existing.status === 'VOIDED') {
      throw new Error(`El asiento ${existing.entryNumber} ya fue revertido.`);
    }

    const { year, month } = parseIsoDateParts(params.reversalDateIso);
    await this.assertPeriodOpen(params.actor.tenantId, year, month);

    const mirrorLines: UniversalJournalLineInput[] = existing.lines.map((l) => ({
      ...l,
      debitMinor: l.creditMinor,
      creditMinor: l.debitMinor,
      memo: `Reversión de ${existing.entryNumber}: ${params.reason.trim()}`,
    }));

    const nowUtc = new Date().toISOString();
    return this.driver.runInTransaction(async () => {
      const reversalEntry = await this.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.reversalDateIso,
        sourceDocType: 'REVERSAL',
        sourceDocId: existing.id,
        memo: `Contra-asiento de ${existing.entryNumber} — ${params.reason.trim()}`,
        lines: mirrorLines,
      });

      const voidedOriginal = await col.updateWithVersion(
        {
          ...existing,
          status: 'VOIDED',
          reversedByEntryId: reversalEntry.id,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'ACCOUNTING_INTERNAL',
        entityType: 'JOURNAL_ENTRY',
        entityId: existing.id,
        action: 'VOID_JOURNAL_ENTRY',
        after: {
          voidedEntryNumber: existing.entryNumber,
          reversalEntryNumber: reversalEntry.entryNumber,
        },
      });

      return { voidedOriginal, reversalEntry };
    });
  }

  // --------------------------------------------------------------------------
  // 4. CONTABILIZACIÓN AUTOMÁTICA DESDE P2P, O2C Y BILLETERA INTERNA
  // --------------------------------------------------------------------------

  async postEntryForGoodsReceipt(params: {
    actor: ErpActorContext;
    receiptId: string;
    postingDateIso: string;
    costCenterId?: string;
  }): Promise<JournalEntryRecord> {
    const grn = await this.driver
      .collection<GoodsReceiptRecord>('goods_receipts')
      .findById(params.actor.tenantId, params.receiptId);
    if (!grn) {
      throw new Error('Recepción GRN no encontrada para contabilización automática.');
    }

    return this.postJournalEntry({
      actor: params.actor,
      postingDateIso: params.postingDateIso,
      sourceDocType: 'GRN',
      sourceDocId: grn.id,
      memo: `Ingreso de mercadería ${grn.documentNumber} (OC ${grn.purchaseOrderNumber})`,
      lines: [
        {
          accountCode: '1.1.03',
          partnerId: grn.supplierPartnerId,
          costCenterId: params.costCenterId,
          debitMinor: grn.totalReceivedMinor,
          creditMinor: 0,
          currency: grn.currency,
        },
        {
          accountCode: '2.1.01',
          partnerId: grn.supplierPartnerId,
          costCenterId: params.costCenterId,
          debitMinor: 0,
          creditMinor: grn.totalReceivedMinor,
          currency: grn.currency,
        },
      ],
    });
  }

  async postEntryForDeliveryNote(params: {
    actor: ErpActorContext;
    deliveryId: string;
    postingDateIso: string;
    costCenterId?: string;
  }): Promise<JournalEntryRecord> {
    const dn = await this.driver
      .collection<DeliveryNoteRecord>('delivery_notes')
      .findById(params.actor.tenantId, params.deliveryId);
    if (!dn) {
      throw new Error('Orden de Despacho ENT no encontrada para contabilización automática.');
    }

    const lines: UniversalJournalLineInput[] = [
      {
        accountCode: '1.1.02',
        partnerId: dn.customerPartnerId,
        costCenterId: params.costCenterId,
        debitMinor: dn.totalRevenueMinor,
        creditMinor: 0,
        currency: dn.currency,
        memo: `CxC operativa ${dn.salesOrderNumber}`,
      },
      {
        accountCode: '4.1.01',
        partnerId: dn.customerPartnerId,
        costCenterId: params.costCenterId,
        debitMinor: 0,
        creditMinor: dn.totalRevenueMinor,
        currency: dn.currency,
        memo: `Ingreso por despacho ${dn.documentNumber}`,
      },
    ];

    if (dn.totalCogsMinor > 0) {
      lines.push(
        {
          accountCode: '5.1.01',
          partnerId: dn.customerPartnerId,
          costCenterId: params.costCenterId,
          debitMinor: dn.totalCogsMinor,
          creditMinor: 0,
          currency: dn.currency,
          memo: `COGS CPP ${dn.documentNumber}`,
        },
        {
          accountCode: '1.1.03',
          partnerId: dn.customerPartnerId,
          costCenterId: params.costCenterId,
          debitMinor: 0,
          creditMinor: dn.totalCogsMinor,
          currency: dn.currency,
          memo: `Baja inventario ${dn.documentNumber}`,
        }
      );
    }

    return this.postJournalEntry({
      actor: params.actor,
      postingDateIso: params.postingDateIso,
      sourceDocType: 'DN',
      sourceDocId: dn.id,
      memo: `Despacho comercial y COGS ${dn.documentNumber} (${dn.customerName})`,
      lines,
    });
  }

  async postEntryForWalletMovement(params: {
    actor: ErpActorContext;
    movementId: string;
    postingDateIso: string;
    costCenterId?: string;
  }): Promise<JournalEntryRecord> {
    const mov = await this.driver
      .collection<WalletMovementRecord>('wallet_movements')
      .findById(params.actor.tenantId, params.movementId);
    if (!mov || mov.movementType !== 'CONSUMPTION_SETTLE') {
      throw new Error('Movimiento de consumo de Billetera Sitto no encontrado.');
    }

    return this.postJournalEntry({
      actor: params.actor,
      postingDateIso: params.postingDateIso,
      sourceDocType: 'WAL',
      sourceDocId: mov.id,
      memo: `Gasto operativo Billetera Sitto ${mov.documentNumber} — ${mov.memo}`,
      lines: [
        {
          accountCode: '5.2.01',
          costCenterId: params.costCenterId,
          debitMinor: mov.amountPyg,
          creditMinor: 0,
          currency: 'PYG',
        },
        {
          accountCode: '1.1.01',
          costCenterId: params.costCenterId,
          debitMinor: 0,
          creditMinor: mov.amountPyg,
          currency: 'PYG',
        },
      ],
    });
  }

  // --------------------------------------------------------------------------
  // 5. REPORTES FINANCIEROS: TRIAL BALANCE, P&L, AGING CxC/CxP Y EXPORT CSV
  // --------------------------------------------------------------------------

  async listJournalEntries(tenantId: TenantId): Promise<JournalEntryRecord[]> {
    const all = await this.driver
      .collection<JournalEntryRecord>('journal_entries')
      .listByTenant(tenantId);
    return all.sort(
      (a, b) =>
        b.postingDateIso.localeCompare(a.postingDateIso) ||
        b.entryNumber.localeCompare(a.entryNumber)
    );
  }

  async getTrialBalance(
    tenantId: TenantId,
    currency: CurrencyCode = 'PYG'
  ): Promise<TrialBalanceReport> {
    const [accounts, entries] = await Promise.all([
      this.listAccounts(tenantId),
      this.listJournalEntries(tenantId),
    ]);
    const accMap = new Map(accounts.map((a) => [a.code, a]));
    const totals = new Map<string, { debit: number; credit: number }>();

    for (const je of entries) {
      if (je.currency !== currency) continue;
      for (const line of je.lines) {
        const cur = totals.get(line.accountCode) ?? { debit: 0, credit: 0 };
        cur.debit += line.debitMinor;
        cur.credit += line.creditMinor;
        totals.set(line.accountCode, cur);
      }
    }

    const rows: TrialBalanceRow[] = Array.from(totals.entries())
      .map(([code, t]) => {
        const acc = accMap.get(code);
        const type = acc?.accountType ?? 'ASSET';
        const naturalBalanceMinor =
          type === 'ASSET' || type === 'EXPENSE'
            ? t.debit - t.credit
            : t.credit - t.debit;
        return {
          accountCode: code,
          accountName: acc?.name ?? code,
          accountType: type,
          totalDebitMinor: t.debit,
          totalCreditMinor: t.credit,
          naturalBalanceMinor,
        };
      })
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

    const totalDebitMinor = rows.reduce((s, r) => s + r.totalDebitMinor, 0);
    const totalCreditMinor = rows.reduce((s, r) => s + r.totalCreditMinor, 0);

    return {
      currency,
      totalDebitMinor,
      totalCreditMinor,
      balanced: totalDebitMinor === totalCreditMinor,
      rows,
    };
  }

  async getProfitAndLoss(params: {
    tenantId: TenantId;
    fromDateIso: string;
    toDateIso: string;
    currency?: CurrencyCode;
    costCenterId?: string;
  }): Promise<ProfitAndLossReport> {
    const currency = params.currency ?? 'PYG';
    const [accounts, entries] = await Promise.all([
      this.listAccounts(params.tenantId),
      this.listJournalEntries(params.tenantId),
    ]);
    const accMap = new Map(accounts.map((a) => [a.code, a]));
    const revMap = new Map<string, number>();
    const expMap = new Map<string, number>();

    for (const je of entries) {
      if (je.currency !== currency) continue;
      if (je.postingDateIso < params.fromDateIso || je.postingDateIso > params.toDateIso) {
        continue;
      }
      for (const line of je.lines) {
        if (params.costCenterId && line.costCenterId !== params.costCenterId) continue;
        const acc = accMap.get(line.accountCode);
        if (!acc) continue;
        if (acc.accountType === 'REVENUE') {
          revMap.set(
            acc.code,
            (revMap.get(acc.code) ?? 0) + (line.creditMinor - line.debitMinor)
          );
        } else if (acc.accountType === 'EXPENSE') {
          expMap.set(
            acc.code,
            (expMap.get(acc.code) ?? 0) + (line.debitMinor - line.creditMinor)
          );
        }
      }
    }

    const revenueLines = Array.from(revMap.entries())
      .map(([code, amountMinor]) => ({
        accountCode: code,
        accountName: accMap.get(code)?.name ?? code,
        amountMinor,
      }))
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

    const expenseLines = Array.from(expMap.entries())
      .map(([code, amountMinor]) => ({
        accountCode: code,
        accountName: accMap.get(code)?.name ?? code,
        amountMinor,
      }))
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

    const totalRevenueMinor = revenueLines.reduce((s, r) => s + r.amountMinor, 0);
    const totalExpenseMinor = expenseLines.reduce((s, r) => s + r.amountMinor, 0);
    const netIncomeMinor = totalRevenueMinor - totalExpenseMinor;
    const netMarginPct =
      totalRevenueMinor > 0
        ? Math.round((netIncomeMinor / totalRevenueMinor) * 1000) / 10
        : 0;

    return {
      fromDateIso: params.fromDateIso,
      toDateIso: params.toDateIso,
      currency,
      costCenterId: params.costCenterId,
      totalRevenueMinor,
      totalExpenseMinor,
      netIncomeMinor,
      netMarginPct,
      revenueLines,
      expenseLines,
    };
  }

  async getAgingAndCashflow(params: {
    tenantId: TenantId;
    asOfDateIso: string;
    currency?: CurrencyCode;
  }): Promise<CashflowProjectionReport> {
    const currency = params.currency ?? 'PYG';
    const [salesOrders, purchaseOrders] = await Promise.all([
      this.driver.collection<SalesOrderRecord>('sales_orders').listByTenant(params.tenantId),
      this.driver.collection<PurchaseOrderRecord>('purchase_orders').listByTenant(params.tenantId),
    ]);

    const receivableItems: AgingItemRow[] = salesOrders
      .filter(
        (so) =>
          so.currency === currency &&
          so.status !== 'VOIDED' &&
          Boolean(so.receivableDueDateIso)
      )
      .map((so) => {
        const daysOverdue = Math.max(
          0,
          daysBetweenIso(so.receivableDueDateIso!, params.asOfDateIso)
        );
        return {
          documentNumber: so.documentNumber,
          partnerName: so.customerName,
          dueDateIso: so.receivableDueDateIso!,
          daysOverdue,
          bucket: classifyAgingBucket(daysOverdue),
          amountMinor: so.totalMinor,
        };
      });

    const payableItems: AgingItemRow[] = purchaseOrders
      .filter(
        (po) =>
          po.currency === currency &&
          po.status === 'MATCHED_AP_PROFORMA' &&
          Boolean(po.payableDueDateIso)
      )
      .map((po) => {
        const daysOverdue = Math.max(
          0,
          daysBetweenIso(po.payableDueDateIso!, params.asOfDateIso)
        );
        return {
          documentNumber: po.documentNumber,
          partnerName: po.supplierName,
          dueDateIso: po.payableDueDateIso!,
          daysOverdue,
          bucket: classifyAgingBucket(daysOverdue),
          amountMinor: po.proformaAmountMinor ?? po.totalMinor,
        };
      });

    const receivablesAging = buildAgingSummary(receivableItems);
    const payablesAging = buildAgingSummary(payableItems);

    return {
      asOfDateIso: params.asOfDateIso,
      currency,
      expectedInflowsMinor: receivablesAging.totalMinor,
      expectedOutflowsMinor: payablesAging.totalMinor,
      netProjectedCashflowMinor: receivablesAging.totalMinor - payablesAging.totalMinor,
      receivablesAging,
      payablesAging,
    };
  }

  async exportJournalCsv(tenantId: TenantId): Promise<string> {
    const entries = await this.listJournalEntries(tenantId);
    const header = 'asiento,fecha,origen,estado,cuenta,centro_costo,debe,haber,moneda,glosa';
    const rows: string[] = [];
    for (const je of entries) {
      for (const l of je.lines) {
        rows.push(
          [
            je.entryNumber,
            je.postingDateIso,
            je.sourceDocType,
            je.status,
            l.accountCode,
            l.costCenterId ?? '',
            l.debitMinor,
            l.creditMinor,
            l.currency,
            `"${je.memo.replace(/"/g, '""')}"`,
          ].join(',')
        );
      }
    }
    return [header, ...rows].join('\n');
  }
}
