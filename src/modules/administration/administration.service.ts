// ============================================================================
// SITTO ERP — MÓDULO 01: SERVICIO DE ADMINISTRACIÓN DEL SISTEMA (GATE 01)
// Parametrización inmutable post-transacción, períodos granulares, conversión
// directa/indirecta con ErpDecimal, series correlativas, saldos iniciales y
// auditoría de integridad ACDOCA / Stock / Períodos.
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
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type ExtendedCurrencyCode,
  type MinorUnitAmount,
  type TenantId,
  type UniversalJournalLineInput,
} from '@/erp/kernel';
import { AccountingService } from '@/modules/accounting';
import { InventoryService, type StockBalanceRecord } from '@/modules/inventory';
import type { BusinessPartnerRecord, ItemMasterRecord } from '@/modules/mdm';
import type {
  AlertFrequency,
  AlertRuleRecord,
  AllowedAlertTable,
  ApprovalSubstituteRecord,
  BpOpeningBalanceLine,
  CompanySettingsRecord,
  DocumentSeriesConfigRecord,
  GlOpeningBalanceLine,
  IntegrityAnomaly,
  IntegrityAuditReport,
  InventoryOpeningBalanceLine,
  OpeningBalanceType,
  PostingPeriodRecord,
  PostingPeriodStatus,
  RateCalculationMethod,
} from './types';

type CompanySettingsPatch = Partial<
  Omit<
    CompanySettingsRecord,
    'id' | 'tenantId' | 'version' | 'createdAtUtc' | 'updatedAtUtc' | 'deletedAtUtc'
  >
>;

const LOCKED_AFTER_POSTING_FIELDS: (keyof CompanySettingsPatch)[] = [
  'localCurrency',
  'systemCurrency',
  'valuationMethod',
  'perpetualInventory',
  'useSegmentedCoa',
];

const UNSAFE_SQL_REGEX =
  /(;|--|\/\*|\*\/|\b(?:DROP|DELETE|UPDATE|INSERT|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|UNION|MERGE|GRANT|REVOKE|INTO|XP_)\b)/i;

const ALLOWED_ALERT_TABLES = new Set<AllowedAlertTable>([
  'stock_balances',
  'journal_entries',
  'bank_payments',
  'purchase_orders',
  'sales_orders',
  'fixed_assets_nic16',
  'business_partners',
]);

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function endOfMonthIso(year: number, month1To12: number): string {
  const d = new Date(Date.UTC(year, month1To12, 0));
  return d.toISOString().slice(0, 10);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export class AdministrationService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly inventory: InventoryService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.inventory = new InventoryService(driver);
  }

  private async assertAdminAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'admin'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'CORE_ORG');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'CORE_ORG',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(
        auth.reason ?? `Sin autorización en Administración (${resource}:${action}).`
      );
    }
  }

  // --------------------------------------------------------------------------
  // 1. PARÁMETROS DE EMPRESA Y BLOQUEO POST-TRANSACCIÓN
  // --------------------------------------------------------------------------

  async getCompanySettings(tenantId: TenantId): Promise<CompanySettingsRecord | null> {
    const rows = await this.driver
      .collection<CompanySettingsRecord>('company_settings')
      .listByTenant(tenantId);
    return rows[0] ?? null;
  }

  async hasPostedTransactions(tenantId: TenantId): Promise<boolean> {
    const [journals, movements] = await Promise.all([
      this.driver.collection('journal_entries').listByTenant(tenantId),
      this.driver.collection('inventory_movements').listByTenant(tenantId),
    ]);
    return journals.length > 0 || movements.length > 0;
  }

  async upsertCompanySettings(params: {
    actor: ErpActorContext;
    patch: CompanySettingsPatch;
  }): Promise<CompanySettingsRecord> {
    await this.assertAdminAuthorized(params.actor, 'company_settings', 'admin');
    const col = this.driver.collection<CompanySettingsRecord>('company_settings');
    const existing = await this.getCompanySettings(params.actor.tenantId);
    const nowUtc = new Date().toISOString();

    if (!existing) {
      const created = await col.insert({
        id: generateSecureId('adm_cfg'),
        tenantId: params.actor.tenantId,
        companyName: params.patch.companyName?.trim() || 'Empresa Sitto ERP',
        taxIdOpt: params.patch.taxIdOpt?.trim() || undefined,
        localCurrency: params.patch.localCurrency ?? 'PYG',
        systemCurrency: params.patch.systemCurrency ?? 'USD',
        defaultRateMethod: params.patch.defaultRateMethod ?? 'DIRECT',
        valuationMethod: params.patch.valuationMethod ?? 'MOVING_AVERAGE',
        perpetualInventory: params.patch.perpetualInventory ?? true,
        allowNegativeStock: params.patch.allowNegativeStock ?? false,
        negativeStockMode: params.patch.negativeStockMode ?? 'BLOCK',
        creditLimitCheckScope: params.patch.creditLimitCheckScope ?? 'ORDER',
        creditLimitMode: params.patch.creditLimitMode ?? 'WARNING',
        useSegmentedCoa: params.patch.useSegmentedCoa ?? false,
        decimalTotals: params.patch.decimalTotals ?? 0,
        decimalPrices: params.patch.decimalPrices ?? 2,
        decimalRates: params.patch.decimalRates ?? 4,
        decimalQuantities: params.patch.decimalQuantities ?? 2,
        decimalPercents: params.patch.decimalPercents ?? 2,
        multiBranchEnabled: params.patch.multiBranchEnabled ?? true,
        fiscalYearStartMonth: params.patch.fiscalYearStartMonth ?? 1,
        countryCode: params.patch.countryCode ?? 'PY',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'COMPANY_SETTINGS',
        entityId: created.id,
        action: 'INITIALIZE_COMPANY_SETTINGS',
        after: {
          localCurrency: created.localCurrency,
          systemCurrency: created.systemCurrency,
          valuationMethod: created.valuationMethod,
          defaultRateMethod: created.defaultRateMethod,
        },
      });
      return created;
    }

    const posted = await this.hasPostedTransactions(params.actor.tenantId);
    if (posted) {
      for (const field of LOCKED_AFTER_POSTING_FIELDS) {
        const nextVal = params.patch[field];
        if (nextVal !== undefined && nextVal !== existing[field]) {
          throw new Error(
            `ADM_SETTING_LOCKED_AFTER_POSTING: No es posible modificar '${field}' luego de registrar asientos contables o movimientos de inventario.`
          );
        }
      }
    }

    const updated = await col.updateWithVersion(
      {
        ...existing,
        ...params.patch,
        companyName: params.patch.companyName?.trim() || existing.companyName,
        updatedAtUtc: nowUtc,
      },
      existing.version
    );

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'COMPANY_SETTINGS',
      entityId: updated.id,
      action: 'UPDATE_COMPANY_SETTINGS',
      before: {
        defaultRateMethod: existing.defaultRateMethod,
        allowNegativeStock: existing.allowNegativeStock,
        creditLimitMode: existing.creditLimitMode,
      },
      after: {
        defaultRateMethod: updated.defaultRateMethod,
        allowNegativeStock: updated.allowNegativeStock,
        creditLimitMode: updated.creditLimitMode,
      },
    });

    return updated;
  }

  // --------------------------------------------------------------------------
  // 2. PERÍODOS DE CONTABILIZACIÓN (12 MENSUALES, SIN SOLAPAMIENTO)
  // --------------------------------------------------------------------------

  async listPostingPeriods(tenantId: TenantId): Promise<PostingPeriodRecord[]> {
    const rows = await this.driver
      .collection<PostingPeriodRecord>('posting_periods')
      .listByTenant(tenantId);
    return rows.sort((a, b) => a.startDateIso.localeCompare(b.startDateIso));
  }

  async createPostingPeriod(params: {
    actor: ErpActorContext;
    periodCode: string;
    periodName: string;
    fiscalYear: number;
    monthIndex: number;
    startDateIso: string;
    endDateIso: string;
    dueDateFromIso?: string;
    dueDateToIso?: string;
    status?: PostingPeriodStatus;
  }): Promise<PostingPeriodRecord> {
    await this.assertAdminAuthorized(params.actor, 'posting_period', 'admin');
    if (params.startDateIso > params.endDateIso) {
      throw new Error('ADM_INVALID_DATE_RANGE: La fecha de inicio no puede superar a la fecha de fin.');
    }

    const col = this.driver.collection<PostingPeriodRecord>('posting_periods');
    const existing = await col.listByTenant(params.actor.tenantId);

    for (const p of existing) {
      const overlaps =
        !(params.endDateIso < p.startDateIso || params.startDateIso > p.endDateIso);
      if (overlaps) {
        throw new Error(
          `ADM_PERIOD_OVERLAP: El rango ${params.startDateIso}..${params.endDateIso} se solapa con el período '${p.periodCode}' (${p.startDateIso}..${p.endDateIso}).`
        );
      }
      if (p.periodCode === params.periodCode.trim()) {
        throw new Error(`ADM_PERIOD_OVERLAP: Ya existe el período '${params.periodCode}'.`);
      }
    }

    const nowUtc = new Date().toISOString();
    const record = await col.insert({
      id: generateSecureId('per'),
      tenantId: params.actor.tenantId,
      periodCode: params.periodCode.trim(),
      periodName: params.periodName.trim(),
      fiscalYear: params.fiscalYear,
      monthIndex: params.monthIndex,
      startDateIso: params.startDateIso,
      endDateIso: params.endDateIso,
      dueDateFromIso: params.dueDateFromIso ?? params.startDateIso,
      dueDateToIso: params.dueDateToIso ?? params.endDateIso,
      status: params.status ?? 'UNLOCKED',
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'POSTING_PERIOD',
      entityId: record.id,
      action: 'CREATE_POSTING_PERIOD',
      after: {
        periodCode: record.periodCode,
        startDateIso: record.startDateIso,
        endDateIso: record.endDateIso,
        status: record.status,
      },
    });

    return record;
  }

  async generateFiscalYearPeriods(params: {
    actor: ErpActorContext;
    fiscalYear: number;
    defaultStatus?: PostingPeriodStatus;
  }): Promise<PostingPeriodRecord[]> {
    await this.assertAdminAuthorized(params.actor, 'posting_period', 'admin');
    if (!Number.isInteger(params.fiscalYear) || params.fiscalYear < 2000 || params.fiscalYear > 2100) {
      throw new Error('Año fiscal inválido para generación de períodos.');
    }

    const existing = await this.listPostingPeriods(params.actor.tenantId);
    const yearStart = `${params.fiscalYear}-01-01`;
    const yearEnd = `${params.fiscalYear}-12-31`;
    for (const p of existing) {
      const overlaps = !(yearEnd < p.startDateIso || yearStart > p.endDateIso);
      if (overlaps) {
        throw new Error(
          `ADM_PERIOD_OVERLAP: El ejercicio ${params.fiscalYear} se solapa con el período existente '${p.periodCode}'.`
        );
      }
    }

    const created: PostingPeriodRecord[] = [];
    await this.driver.runInTransaction(async () => {
      for (let m = 1; m <= 12; m += 1) {
        const startDateIso = `${params.fiscalYear}-${pad2(m)}-01`;
        const endDateIso = endOfMonthIso(params.fiscalYear, m);
        const rec = await this.createPostingPeriod({
          actor: params.actor,
          periodCode: `${params.fiscalYear}-${pad2(m)}`,
          periodName: `${SPANISH_MONTHS[m - 1]} ${params.fiscalYear}`,
          fiscalYear: params.fiscalYear,
          monthIndex: m,
          startDateIso,
          endDateIso,
          status: params.defaultStatus ?? 'UNLOCKED',
        });
        created.push(rec);
      }
    });

    return created;
  }

  async updatePostingPeriodStatus(params: {
    actor: ErpActorContext;
    periodId: string;
    status: PostingPeriodStatus;
  }): Promise<PostingPeriodRecord> {
    await this.assertAdminAuthorized(params.actor, 'posting_period', 'admin');
    const col = this.driver.collection<PostingPeriodRecord>('posting_periods');
    const existing = await col.findById(params.actor.tenantId, params.periodId);
    if (!existing) {
      throw new Error('Período de contabilización no encontrado.');
    }
    if (existing.status === 'ARCHIVED' && params.status !== 'ARCHIVED') {
      throw new Error(
        `ADM_PERIOD_ARCHIVED_IMMUTABLE: El período ${existing.periodCode} fue archivado y no puede reabrirse.`
      );
    }

    const updated = await col.updateWithVersion(
      {
        ...existing,
        status: params.status,
        updatedAtUtc: new Date().toISOString(),
      },
      existing.version
    );

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'POSTING_PERIOD',
      entityId: updated.id,
      action: 'UPDATE_POSTING_PERIOD_STATUS',
      before: { status: existing.status },
      after: { status: updated.status, periodCode: updated.periodCode },
    });

    return updated;
  }

  async validatePostingPeriod(params: {
    tenantId: TenantId;
    postingDateIso: string;
    isSalesDocument?: boolean;
    isClosingDocument?: boolean;
  }): Promise<PostingPeriodRecord | null> {
    const periods = await this.listPostingPeriods(params.tenantId);
    if (periods.length === 0) return null;

    const match = periods.find(
      (p) => p.startDateIso <= params.postingDateIso && params.postingDateIso <= p.endDateIso
    );
    if (!match) {
      throw new Error(
        `ADM_PERIOD_LOCKED: No existe período de contabilización para la fecha ${params.postingDateIso}.`
      );
    }
    if (match.status === 'LOCKED' || match.status === 'ARCHIVED') {
      throw new Error(
        `ADM_PERIOD_LOCKED: Período ${match.periodCode} bloqueado (${match.status}).`
      );
    }
    if (match.status === 'CLOSING_PERIOD' && !params.isClosingDocument) {
      throw new Error(
        `ADM_PERIOD_LOCKED: Período ${match.periodCode} restringido a asientos de cierre.`
      );
    }
    if (match.status === 'UNLOCKED_EXCEPT_SALES' && !params.isSalesDocument) {
      throw new Error(
        `ADM_PERIOD_LOCKED: Período ${match.periodCode} habilitado solo para documentos de Ventas.`
      );
    }
    return match;
  }

  // --------------------------------------------------------------------------
  // 3. CONVERSIÓN CAMBIARIA DETERMINISTA (DIRECT / INDIRECT + TRIANGULACIÓN)
  // --------------------------------------------------------------------------

  convertCurrencyWithMode(params: {
    amountMinor: MinorUnitAmount;
    fromCurrency: ExtendedCurrencyCode;
    toCurrency: ExtendedCurrencyCode;
    localCurrency?: ExtendedCurrencyCode;
    rate: string | number;
    method?: RateCalculationMethod;
  }): {
    convertedMinor: number;
    effectiveRate: string;
    decimalString: string;
  } {
    assertSafeMinorAmount(params.amountMinor, 'Monto origen');
    const rateDec = ErpDecimal.from(params.rate, 8);
    if (rateDec.lte(0)) {
      throw new Error('La tasa de cambio debe ser estrictamente positiva.');
    }
    const sourceDec = ErpDecimal.fromMinorUnits(
      params.amountMinor,
      params.fromCurrency,
      8
    );

    if (params.fromCurrency === params.toCurrency) {
      return {
        convertedMinor: params.amountMinor,
        effectiveRate: '1.000000',
        decimalString: sourceDec.round(ISO_CURRENCY_DECIMALS[params.toCurrency]).toString(),
      };
    }

    const local = params.localCurrency ?? 'PYG';
    const method = params.method ?? 'DIRECT';
    if (params.fromCurrency !== local && params.toCurrency !== local) {
      throw new Error(
        'Conversión directa requiere que una moneda sea la moneda local; use triangulateCurrencyConversion para cruces FX-FX.'
      );
    }

    const multiply =
      (method === 'DIRECT' && params.toCurrency === local) ||
      (method === 'INDIRECT' && params.fromCurrency === local);

    const targetDec = multiply ? sourceDec.mul(rateDec, 8) : sourceDec.div(rateDec, 8);
    const convertedMinor = targetDec.toSafeMinorNumber(params.toCurrency, 'HALF_UP');

    return {
      convertedMinor,
      effectiveRate: rateDec.toFixed(6),
      decimalString: targetDec.round(ISO_CURRENCY_DECIMALS[params.toCurrency]).toString(),
    };
  }

  triangulateCurrencyConversion(params: {
    amountMinor: MinorUnitAmount;
    fromCurrency: ExtendedCurrencyCode;
    toCurrency: ExtendedCurrencyCode;
    localCurrency?: ExtendedCurrencyCode;
    directRateFromToLocal: string | number;
    directRateToToLocal: string | number;
  }): {
    localEquivalentMinor: number;
    convertedMinor: number;
    crossRate: string;
  } {
    const local = params.localCurrency ?? 'PYG';
    const rFrom = ErpDecimal.from(params.directRateFromToLocal, 8);
    const rTo = ErpDecimal.from(params.directRateToToLocal, 8);
    if (rFrom.lte(0) || rTo.lte(0)) {
      throw new Error('Las tasas de triangulación deben ser positivas.');
    }

    const sourceDec = ErpDecimal.fromMinorUnits(params.amountMinor, params.fromCurrency, 8);
    const inLocalDec = params.fromCurrency === local ? sourceDec : sourceDec.mul(rFrom, 8);
    const inTargetDec = params.toCurrency === local ? inLocalDec : inLocalDec.div(rTo, 8);
    const crossRate = rFrom.div(rTo, 8);

    return {
      localEquivalentMinor: inLocalDec.toSafeMinorNumber(local, 'HALF_UP'),
      convertedMinor: inTargetDec.toSafeMinorNumber(params.toCurrency, 'HALF_UP'),
      crossRate: crossRate.toFixed(6),
    };
  }

  // --------------------------------------------------------------------------
  // 4. SERIES DOCUMENTALES POR OBJTYPE Y SUCURSAL (ESTILO SAP NNM1)
  // --------------------------------------------------------------------------

  async listDocumentSeries(tenantId: TenantId): Promise<DocumentSeriesConfigRecord[]> {
    const rows = await this.driver
      .collection<DocumentSeriesConfigRecord>('document_series_config')
      .listByTenant(tenantId);
    return rows.sort((a, b) => a.sapObjType - b.sapObjType || a.seriesName.localeCompare(b.seriesName));
  }

  async createDocumentSeries(params: {
    actor: ErpActorContext;
    seriesName: string;
    sapObjType: number;
    docSubType?: string;
    prefix: string;
    suffix?: string;
    initialNumber: number;
    lastNumber?: number;
    branchId?: string;
    periodIndicator: string;
    isDefault?: boolean;
    numDigits?: number;
  }): Promise<DocumentSeriesConfigRecord> {
    await this.assertAdminAuthorized(params.actor, 'document_series', 'admin');
    if (params.initialNumber < 1) {
      throw new Error('El número inicial de la serie debe ser >= 1.');
    }
    if (params.lastNumber !== undefined && params.lastNumber > 0 && params.lastNumber < params.initialNumber) {
      throw new Error('El número final de la serie no puede ser menor al inicial.');
    }

    const nowUtc = new Date().toISOString();
    const record = await this.driver
      .collection<DocumentSeriesConfigRecord>('document_series_config')
      .insert({
        id: generateSecureId('ser'),
        tenantId: params.actor.tenantId,
        seriesName: params.seriesName.trim(),
        sapObjType: params.sapObjType,
        docSubType: params.docSubType?.trim() || undefined,
        prefix: params.prefix.trim(),
        suffix: params.suffix?.trim() || undefined,
        initialNumber: params.initialNumber,
        nextNumber: params.initialNumber,
        lastNumber: params.lastNumber ?? 0,
        branchId: params.branchId,
        periodIndicator: params.periodIndicator.trim(),
        isDefault: params.isDefault ?? true,
        locked: false,
        numDigits: params.numDigits ?? 6,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'DOCUMENT_SERIES',
      entityId: record.id,
      action: 'CREATE_DOCUMENT_SERIES',
      after: {
        seriesName: record.seriesName,
        sapObjType: record.sapObjType,
        prefix: record.prefix,
        periodIndicator: record.periodIndicator,
      },
    });

    return record;
  }

  async allocateSeriesDocNum(params: {
    actor: ErpActorContext;
    sapObjType: number;
    branchId?: string;
    periodIndicator?: string;
    seriesId?: string;
  }): Promise<{ documentNumber: string; allocatedSeq: number; series: DocumentSeriesConfigRecord }> {
    await this.assertAdminAuthorized(params.actor, 'document_series', 'update');
    const col = this.driver.collection<DocumentSeriesConfigRecord>('document_series_config');

    return this.driver.runInTransaction(async () => {
      const all = await col.listByTenant(params.actor.tenantId);
      let target: DocumentSeriesConfigRecord | undefined;

      if (params.seriesId) {
        target = all.find((s) => s.id === params.seriesId);
      } else {
        target =
          all.find(
            (s) =>
              s.sapObjType === params.sapObjType &&
              (!params.periodIndicator || s.periodIndicator === params.periodIndicator) &&
              (!params.branchId || s.branchId === params.branchId)
          ) ??
          all.find(
            (s) =>
              s.sapObjType === params.sapObjType &&
              (!params.periodIndicator || s.periodIndicator === params.periodIndicator) &&
              s.isDefault
          );
      }

      if (!target) {
        throw new Error(
          `ADM_SERIES_NOT_FOUND: No existe serie configurada para ObjType ${params.sapObjType}.`
        );
      }
      if (target.locked) {
        throw new Error(`ADM_SERIES_LOCKED: La serie '${target.seriesName}' está bloqueada.`);
      }
      if (target.lastNumber > 0 && target.nextNumber > target.lastNumber) {
        throw new Error(
          `ADM_SERIES_EXHAUSTED: La serie '${target.seriesName}' agotó su rango máximo (${target.lastNumber}).`
        );
      }

      const allocatedSeq = target.nextNumber;
      const updated = await col.updateWithVersion(
        {
          ...target,
          nextNumber: allocatedSeq + 1,
          updatedAtUtc: new Date().toISOString(),
        },
        target.version
      );

      const padded = String(allocatedSeq).padStart(target.numDigits, '0');
      const documentNumber = `${target.prefix}${padded}${target.suffix ?? ''}`;
      return { documentNumber, allocatedSeq, series: updated };
    });
  }

  // --------------------------------------------------------------------------
  // 5. SALDOS INICIALES (G/L, SOCIOS DE NEGOCIO E INVENTARIO)
  // --------------------------------------------------------------------------

  private async ensureBridgeOpeningAccount(
    actor: ErpActorContext,
    preferredCode?: string
  ): Promise<string> {
    const code = preferredCode?.trim() || '3.9.01';
    const existingAccounts = await this.accounting.listAccounts(actor.tenantId);
    if (!existingAccounts.some((a) => a.code === code)) {
      await this.accounting.createAccount({
        actor,
        code,
        name: 'Cuenta Puente Saldos Iniciales',
        accountType: 'EQUITY',
        isPostable: true,
      });
    }
    return code;
  }

  async postOpeningBalances(params: {
    actor: ErpActorContext;
    type: OpeningBalanceType;
    postingDateIso: string;
    bridgeAccountCode?: string;
    currency?: CurrencyCode;
    memo?: string;
    glLines?: GlOpeningBalanceLine[];
    bpLines?: BpOpeningBalanceLine[];
    inventoryLines?: InventoryOpeningBalanceLine[];
  }): Promise<{ journalEntryId: string; entryNumber: string; movementsCreated: number }> {
    await this.assertAdminAuthorized(params.actor, 'opening_balance', 'admin');
    const currency = params.currency ?? 'PYG';
    const bridgeCode = await this.ensureBridgeOpeningAccount(
      params.actor,
      params.bridgeAccountCode
    );
    const journalLines: UniversalJournalLineInput[] = [];
    let movementsCreated = 0;

    if (params.type === 'GL_ACCOUNT') {
      const lines = params.glLines ?? [];
      if (lines.length === 0) {
        throw new Error('Se requiere al menos una línea para saldos iniciales G/L.');
      }
      let netBridge = 0;
      for (const l of lines) {
        const d = l.debitMinor ?? 0;
        const c = l.creditMinor ?? 0;
        if (d <= 0 && c <= 0) continue;
        journalLines.push({
          accountCode: l.accountCode,
          costCenterId: l.costCenterId,
          debitMinor: d,
          creditMinor: c,
          currency: l.currency ?? currency,
          memo: l.memo ?? 'Saldo inicial G/L',
        });
        netBridge += d - c;
      }
      if (netBridge !== 0) {
        journalLines.push({
          accountCode: bridgeCode,
          debitMinor: netBridge < 0 ? Math.abs(netBridge) : 0,
          creditMinor: netBridge > 0 ? netBridge : 0,
          currency,
          memo: 'Contrapartida puente saldo inicial G/L',
        });
      }
    } else if (params.type === 'BUSINESS_PARTNER') {
      const lines = params.bpLines ?? [];
      if (lines.length === 0) {
        throw new Error('Se requiere al menos una línea para saldos iniciales de Socios.');
      }
      let netBridge = 0;
      for (const l of lines) {
        assertSafeMinorAmount(l.balanceMinor, 'Saldo inicial Socio');
        if (l.balanceMinor <= 0) {
          throw new Error('El saldo inicial del Socio debe ser mayor a 0.');
        }
        const bp = await this.driver
          .collection<BusinessPartnerRecord>('business_partners')
          .findById(params.actor.tenantId, l.partnerId);
        if (!bp) {
          throw new Error(`Socio de Negocio '${l.partnerId}' no encontrado.`);
        }
        const controlCode = l.accountCode ?? (l.role === 'CUSTOMER' ? '1.1.02' : '2.1.01');
        const isCustomer = l.role === 'CUSTOMER';
        journalLines.push({
          accountCode: controlCode,
          partnerId: l.partnerId,
          debitMinor: isCustomer ? l.balanceMinor : 0,
          creditMinor: isCustomer ? 0 : l.balanceMinor,
          currency: l.currency ?? currency,
          memo: l.memo ?? `Saldo inicial ${bp.name}`,
        });
        netBridge += isCustomer ? l.balanceMinor : -l.balanceMinor;
      }
      if (netBridge !== 0) {
        journalLines.push({
          accountCode: bridgeCode,
          debitMinor: netBridge < 0 ? Math.abs(netBridge) : 0,
          creditMinor: netBridge > 0 ? netBridge : 0,
          currency,
          memo: 'Contrapartida puente saldo inicial Socios de Negocio',
        });
      }
    } else if (params.type === 'INVENTORY') {
      const lines = params.inventoryLines ?? [];
      if (lines.length === 0) {
        throw new Error('Se requiere al menos un ítem para saldo inicial de Inventario.');
      }
      return this.driver.runInTransaction(async () => {
        let totalInventoryMinor = 0;
        for (const l of lines) {
          assertSafeMinorAmount(l.unitCostMinor, 'Costo unitario inicial');
          const item = await this.driver
            .collection<ItemMasterRecord>('items')
            .findById(params.actor.tenantId, l.itemId);
          if (!item) {
            throw new Error(`Ítem '${l.itemId}' no encontrado.`);
          }
          const existingBal = await this.driver
            .collection<StockBalanceRecord>('stock_balances')
            .findById(params.actor.tenantId, `stk_${params.actor.tenantId}_${l.itemId}_${l.warehouseId}`);
          if (existingBal && existingBal.onHandQty > 0) {
            throw new Error(
              `ADM_OPENING_STOCK_EXISTS: El ítem ${item.sku} ya posee stock previo en el almacén indicado.`
            );
          }

          const { movement } = await this.inventory.postReceipt({
            actor: params.actor,
            itemId: l.itemId,
            warehouseId: l.warehouseId,
            quantity: l.quantity,
            unitCostMinor: l.unitCostMinor,
            referenceDocType: 'MANUAL',
            memo: l.memo ?? `Saldo inicial inventario ${item.sku}`,
          });
          totalInventoryMinor += movement.totalValueMinor;
          movementsCreated += 1;
        }

        const entry = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.postingDateIso,
          sourceDocType: 'OPENING_BALANCE',
          sourceDocId: generateSecureId('ob_inv'),
          memo: params.memo?.trim() || 'Saldo inicial de inventario valorizado',
          lines: [
            {
              accountCode: '1.1.03',
              debitMinor: totalInventoryMinor,
              creditMinor: 0,
              currency,
              memo: 'Carga inicial existencias',
            },
            {
              accountCode: bridgeCode,
              debitMinor: 0,
              creditMinor: totalInventoryMinor,
              currency,
              memo: 'Contrapartida puente carga inicial inventario',
            },
          ],
        });

        return {
          journalEntryId: entry.id,
          entryNumber: entry.entryNumber,
          movementsCreated,
        };
      });
    }

    const entry = await this.accounting.postJournalEntry({
      actor: params.actor,
      postingDateIso: params.postingDateIso,
      sourceDocType: 'OPENING_BALANCE',
      sourceDocId: generateSecureId('ob'),
      memo: params.memo?.trim() || `Saldo inicial (${params.type})`,
      lines: journalLines,
    });

    await this.outbox.enqueue({
      tenantId: params.actor.tenantId,
      aggregateType: 'OPENING_BALANCE',
      aggregateId: entry.id,
      eventType: 'erp.admin.opening_balance_posted',
      payload: { type: params.type, entryNumber: entry.entryNumber },
    });

    return {
      journalEntryId: entry.id,
      entryNumber: entry.entryNumber,
      movementsCreated,
    };
  }

  // --------------------------------------------------------------------------
  // 6. SUPLENTES DE APROBACIÓN Y ALERTAS SEGURAS (ANTI-SQLI)
  // --------------------------------------------------------------------------

  async registerApprovalSubstitute(params: {
    actor: ErpActorContext;
    authorizerUserId: string;
    substituteUserId: string;
    validFromIso: string;
    validToIso: string;
    reason?: string;
  }): Promise<ApprovalSubstituteRecord> {
    await this.assertAdminAuthorized(params.actor, 'approval_substitute', 'admin');
    if (params.authorizerUserId === params.substituteUserId) {
      throw new Error('ADM_SELF_SUBSTITUTE: Un usuario no puede designarse suplente de sí mismo.');
    }
    if (params.validFromIso > params.validToIso) {
      throw new Error('ADM_INVALID_DATE_RANGE: Rango de vigencia de suplente inválido.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver
      .collection<ApprovalSubstituteRecord>('approval_substitutes')
      .insert({
        id: generateSecureId('sub'),
        tenantId: params.actor.tenantId,
        authorizerUserId: params.authorizerUserId,
        substituteUserId: params.substituteUserId,
        validFromIso: params.validFromIso,
        validToIso: params.validToIso,
        active: true,
        reason: params.reason?.trim() || undefined,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
  }

  async resolveEffectiveApprovers(params: {
    tenantId: TenantId;
    authorizerUserId: string;
    asOfDateIso: string;
  }): Promise<string[]> {
    const subs = await this.driver
      .collection<ApprovalSubstituteRecord>('approval_substitutes')
      .listByTenant(params.tenantId);

    const activeSubs = subs
      .filter(
        (s) =>
          s.active &&
          s.authorizerUserId === params.authorizerUserId &&
          s.validFromIso <= params.asOfDateIso &&
          params.asOfDateIso <= s.validToIso
      )
      .map((s) => s.substituteUserId);

    return Array.from(new Set([params.authorizerUserId, ...activeSubs]));
  }

  async createAlertRule(params: {
    actor: ErpActorContext;
    name: string;
    description?: string;
    triggerType: 'SYSTEM_EVENT' | 'QUERY_THRESHOLD';
    eventType?: string;
    allowedTable?: AllowedAlertTable;
    queryCondition?: string;
    frequency: AlertFrequency;
    recipientUserIds: string[];
  }): Promise<AlertRuleRecord> {
    await this.assertAdminAuthorized(params.actor, 'alert_rule', 'admin');
    if (params.triggerType === 'QUERY_THRESHOLD') {
      if (!params.allowedTable || !ALLOWED_ALERT_TABLES.has(params.allowedTable)) {
        throw new Error(
          `ADM_ALERT_QUERY_UNSAFE: Tabla '${params.allowedTable ?? 'N/A'}' no permitida en alertas sandboxed.`
        );
      }
      if (!params.queryCondition || params.queryCondition.trim().length < 3) {
        throw new Error('ADM_ALERT_QUERY_UNSAFE: Condición de alerta requerida.');
      }
      if (UNSAFE_SQL_REGEX.test(params.queryCondition)) {
        throw new Error(
          'ADM_ALERT_QUERY_UNSAFE: La condición de alerta contiene operadores o sentencias SQL prohibidas.'
        );
      }
    }

    const nowUtc = new Date().toISOString();
    const record = await this.driver.collection<AlertRuleRecord>('alert_rules').insert({
      id: generateSecureId('alr'),
      tenantId: params.actor.tenantId,
      name: params.name.trim(),
      description: params.description?.trim() || undefined,
      active: true,
      triggerType: params.triggerType,
      eventType: params.eventType?.trim() || undefined,
      allowedTable: params.allowedTable,
      queryCondition: params.queryCondition?.trim() || undefined,
      frequency: params.frequency,
      recipientUserIds: params.recipientUserIds,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'ALERT_RULE',
      entityId: record.id,
      action: 'CREATE_ALERT_RULE',
      after: { name: record.name, triggerType: record.triggerType, allowedTable: record.allowedTable },
    });

    return record;
  }

  async listAlertRules(tenantId: TenantId): Promise<AlertRuleRecord[]> {
    return this.driver.collection<AlertRuleRecord>('alert_rules').listByTenant(tenantId);
  }

  // --------------------------------------------------------------------------
  // 7. AUDITORÍA DE INTEGRIDAD MULTI-TABLA (ACDOCA + STOCK + PERÍODOS)
  // --------------------------------------------------------------------------

  async runIntegrityAudit(actor: ErpActorContext): Promise<IntegrityAuditReport> {
    await this.assertAdminAuthorized(actor, 'integrity_audit', 'read');
    const [entries, balances, periods, accounts] = await Promise.all([
      this.accounting.listJournalEntries(actor.tenantId),
      this.driver.collection<StockBalanceRecord>('stock_balances').listByTenant(actor.tenantId),
      this.listPostingPeriods(actor.tenantId),
      this.accounting.listAccounts(actor.tenantId),
    ]);

    const anomalies: IntegrityAnomaly[] = [];
    const accMap = new Map(accounts.map((a) => [a.code, a]));

    for (const je of entries) {
      if (je.totalDebitMinor !== je.totalCreditMinor) {
        anomalies.push({
          code: 'AUD_UNBALANCED_JE',
          severity: 'CRITICAL',
          entityType: 'JOURNAL_ENTRY',
          entityId: je.id,
          message: `Asiento ${je.entryNumber} descuadrado (${je.totalDebitMinor} != ${je.totalCreditMinor}).`,
        });
      }
      for (const line of je.lines) {
        if (!accMap.has(line.accountCode)) {
          anomalies.push({
            code: 'AUD_ORPHAN_COA_LINE',
            severity: 'CRITICAL',
            entityType: 'JOURNAL_ENTRY',
            entityId: je.id,
            message: `Asiento ${je.entryNumber} apunta a cuenta inexistente '${line.accountCode}'.`,
          });
        }
      }
    }

    for (const bal of balances) {
      if (bal.onHandQty < 0 || bal.reservedQty < 0) {
        anomalies.push({
          code: 'AUD_NEGATIVE_STOCK',
          severity: 'CRITICAL',
          entityType: 'STOCK_BALANCE',
          entityId: bal.id,
          message: `Stock negativo detectado en balance ${bal.id} (onHand=${bal.onHandQty}).`,
        });
      }
      if (bal.availableToPromiseQty !== bal.onHandQty - bal.reservedQty) {
        anomalies.push({
          code: 'AUD_ATP_MISMATCH',
          severity: 'CRITICAL',
          entityType: 'STOCK_BALANCE',
          entityId: bal.id,
          message: `Invariante ATP roto en ${bal.id}: available=${bal.availableToPromiseQty} != ${bal.onHandQty - bal.reservedQty}.`,
        });
      }
    }

    const sorted = [...periods].sort((a, b) => a.startDateIso.localeCompare(b.startDateIso));
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].startDateIso <= sorted[i - 1].endDateIso) {
        anomalies.push({
          code: 'AUD_PERIOD_OVERLAP',
          severity: 'WARNING',
          entityType: 'POSTING_PERIOD',
          entityId: sorted[i].id,
          message: `Período ${sorted[i].periodCode} se solapa con ${sorted[i - 1].periodCode}.`,
        });
      }
    }

    return {
      tenantId: actor.tenantId,
      healthy: anomalies.length === 0,
      checkedAtUtc: new Date().toISOString(),
      metrics: {
        journalEntriesChecked: entries.length,
        stockBalancesChecked: balances.length,
        postingPeriodsChecked: periods.length,
        chartAccountsChecked: accounts.length,
      },
      anomalies,
    };
  }
}
