// ============================================================================
// SITTO ERP — MÓDULO 15: SERVICIO BI AVANZADO, QUERY SANDBOX Y COPILOTO IA
// ============================================================================

import {
  ERP_TABLE_NAMES,
  TenantModuleService,
  evaluateErpAuthorization,
  generateSecureId,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type ErpTableName,
  type TenantId,
} from '@/erp/kernel';
import { AccountingService } from '@/modules/accounting';
import type {
  BiSavedQueryRecord,
  CopilotQueryResponse,
  FinancialStatementsReport,
  SandboxedQueryResult,
} from './bi-advanced.types';

const SQL_MUTATION_REGEX =
  /(;|--|\/\*|\*\/|\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|MERGE|GRANT|REVOKE|COPY)\b)/i;

const CONFIDENTIAL_TABLES = new Set<ErpTableName>([
  'hr_payroll_batches',
  'approval_substitutes',
  'integration_webhooks',
]);

export class BiAdvancedService {
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'export'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'ANALYTICS_BI');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'ANALYTICS_BI',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización BI (${resource}:${action}).`);
    }
  }

  // --------------------------------------------------------------------------
  // 1. QUERY MANAGER CON VALIDACIÓN AST SANDBOXED (SOLO LECTURA)
  // --------------------------------------------------------------------------

  async executeSandboxedQuery(params: {
    actor: ErpActorContext;
    table: ErpTableName;
    sqlStatement: string;
    selectFields?: string[];
    filterField?: string;
    filterEquals?: string | number | boolean;
    limit?: number;
  }): Promise<SandboxedQueryResult> {
    await this.assertAuthorized(params.actor, 'query_manager', 'read');
    const sqlTrimmed = params.sqlStatement.trim();
    if (!/^SELECT\b/i.test(sqlTrimmed) || SQL_MUTATION_REGEX.test(sqlTrimmed)) {
      throw new Error(
        'RPT_SQL_MUTATION_FORBIDDEN: El Query Manager solo acepta consultas SELECT de lectura sin DDL/DML.'
      );
    }

    if (!ERP_TABLE_NAMES.includes(params.table)) {
      throw new Error(`Tabla '${params.table}' inexistente en el catálogo ERP.`);
    }

    if (CONFIDENTIAL_TABLES.has(params.table)) {
      const privileged = params.actor.roleCodes.some(
        (r) => r === 'SUPER_ADMIN' || r === 'ERP_ADMIN' || r === 'FINANCE_CONTROLLER'
      );
      if (!privileged) {
        throw new Error(
          `RPT_CONFIDENTIAL_DATA_DENIED: Acceso denegado a tabla confidencial '${params.table}'.`
        );
      }
    }

    const raw = await this.driver.collection(params.table).listByTenant(params.actor.tenantId);
    const filtered = raw.filter((row) => {
      if (!params.filterField) return true;
      const val = (row as unknown as Record<string, unknown>)[params.filterField];
      return val === params.filterEquals;
    });

    const capped = filtered.slice(0, Math.min(500, params.limit ?? 100));
    const rows = capped.map((row) => {
      const rec = row as unknown as Record<string, unknown>;
      if (!params.selectFields || params.selectFields.length === 0) return rec;
      const picked: Record<string, unknown> = {};
      for (const f of params.selectFields) {
        picked[f] = rec[f];
      }
      return picked;
    });

    const columns =
      params.selectFields && params.selectFields.length > 0
        ? params.selectFields
        : rows[0]
          ? Object.keys(rows[0])
          : [];

    return {
      table: params.table,
      rowCount: rows.length,
      columns,
      rows,
    };
  }

  async saveQueryDefinition(params: {
    actor: ErpActorContext;
    queryCode: string;
    name: string;
    targetTable: ErpTableName;
    sqlPreview: string;
    selectedFields: string[];
    limit?: number;
  }): Promise<BiSavedQueryRecord> {
    await this.assertAuthorized(params.actor, 'query_manager', 'create');
    if (!/^SELECT\b/i.test(params.sqlPreview.trim()) || SQL_MUTATION_REGEX.test(params.sqlPreview)) {
      throw new Error('RPT_SQL_MUTATION_FORBIDDEN: Solo se permiten definiciones SELECT.');
    }

    const nowUtc = new Date().toISOString();
    return this.driver.collection<BiSavedQueryRecord>('bi_saved_queries').insert({
      id: generateSecureId('qdf'),
      tenantId: params.actor.tenantId,
      queryCode: params.queryCode.trim().toUpperCase(),
      name: params.name.trim(),
      targetTable: params.targetTable,
      sqlPreview: params.sqlPreview.trim(),
      selectedFields: params.selectedFields,
      limit: params.limit ?? 100,
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  // --------------------------------------------------------------------------
  // 2. ESTADOS FINANCIEROS MULTINIVEL (BALANCE GENERAL ACTIVO === PASIVO + PN)
  // --------------------------------------------------------------------------

  async getFinancialStatements(params: {
    tenantId: TenantId;
    asOfDateIso: string;
    currency?: CurrencyCode;
  }): Promise<FinancialStatementsReport> {
    const currency = params.currency ?? 'PYG';
    const [accounts, entries] = await Promise.all([
      this.accounting.listAccounts(params.tenantId),
      this.accounting.listJournalEntries(params.tenantId),
    ]);

    const sums = new Map<string, { debit: number; credit: number }>();
    for (const je of entries) {
      if (je.currency !== currency || je.status === 'VOIDED') continue;
      if (je.postingDateIso > params.asOfDateIso) continue;
      for (const l of je.lines) {
        const cur = sums.get(l.accountCode) ?? { debit: 0, credit: 0 };
        cur.debit += l.debitMinor;
        cur.credit += l.creditMinor;
        sums.set(l.accountCode, cur);
      }
    }

    let totalAssetsMinor = 0;
    let totalLiabilitiesMinor = 0;
    let totalEquityMinor = 0;
    let totalRevenueMinor = 0;
    let totalExpenseMinor = 0;

    const bsAccounts: FinancialStatementsReport['balanceSheet']['accounts'] = [];
    for (const acc of accounts) {
      const s = sums.get(acc.code);
      if (!s) continue;
      const isDebitNatural = acc.accountType === 'ASSET' || acc.accountType === 'EXPENSE';
      const bal = isDebitNatural ? s.debit - s.credit : s.credit - s.debit;

      if (acc.accountType === 'ASSET') totalAssetsMinor += bal;
      else if (acc.accountType === 'LIABILITY') totalLiabilitiesMinor += bal;
      else if (acc.accountType === 'EQUITY') totalEquityMinor += bal;
      else if (acc.accountType === 'REVENUE') totalRevenueMinor += bal;
      else if (acc.accountType === 'EXPENSE') totalExpenseMinor += bal;

      if (acc.accountType === 'ASSET' || acc.accountType === 'LIABILITY' || acc.accountType === 'EQUITY') {
        bsAccounts.push({
          code: acc.code,
          name: acc.name,
          accountType: acc.accountType,
          balanceMinor: bal,
        });
      }
    }

    const netIncomeMinor = totalRevenueMinor - totalExpenseMinor;
    const rhs = totalLiabilitiesMinor + totalEquityMinor + netIncomeMinor;

    return {
      currency,
      asOfDateIso: params.asOfDateIso,
      balanceSheet: {
        totalAssetsMinor,
        totalLiabilitiesMinor,
        totalEquityMinor,
        currentNetIncomeMinor: netIncomeMinor,
        balanceEquationHolds: totalAssetsMinor === rhs,
        accounts: bsAccounts.sort((a, b) => a.code.localeCompare(b.code)),
      },
      profitAndLoss: {
        totalRevenueMinor,
        totalExpenseMinor,
        netIncomeMinor,
      },
    };
  }

  // --------------------------------------------------------------------------
  // 3. COPILOTO ANALÍTICO DETERMINISTA Y BÚSQUEDA EMPRESARIAL
  // --------------------------------------------------------------------------

  async searchEnterprise(tenantId: TenantId, term: string) {
    const q = term.trim().toLowerCase();
    const [bps, items, orders] = await Promise.all([
      this.driver.collection('business_partners').listByTenant(tenantId),
      this.driver.collection('items').listByTenant(tenantId),
      this.driver.collection('sales_orders').listByTenant(tenantId),
    ]);
    return {
      businessPartners: bps.filter((r) => JSON.stringify(r).toLowerCase().includes(q)).slice(0, 10),
      items: items.filter((r) => JSON.stringify(r).toLowerCase().includes(q)).slice(0, 10),
      salesOrders: orders.filter((r) => JSON.stringify(r).toLowerCase().includes(q)).slice(0, 10),
    };
  }

  async askAnalyticalCopilot(params: {
    actor: ErpActorContext;
    question: string;
    asOfDateIso?: string;
  }): Promise<CopilotQueryResponse> {
    await this.assertAuthorized(params.actor, 'ai_copilot', 'read');
    const asOf = params.asOfDateIso ?? new Date().toISOString().slice(0, 10);
    const [fs, jes, bankPmts] = await Promise.all([
      this.getFinancialStatements({ tenantId: params.actor.tenantId, asOfDateIso: asOf }),
      this.accounting.listJournalEntries(params.actor.tenantId),
      this.driver.collection('bank_payments').listByTenant(params.actor.tenantId),
    ]);

    const fmt = (n: number) => `Gs. ${n.toLocaleString('es-PY')}`;
    const qLower = params.question.toLowerCase();

    const answer = qLower.includes('balance') || qLower.includes('activo') || qLower.includes('rentab')
      ? `Al ${asOf}, los Activos totales suman ${fmt(fs.balanceSheet.totalAssetsMinor)}, Pasivos ${fmt(fs.balanceSheet.totalLiabilitiesMinor)} y Resultado Neto ${fmt(fs.profitAndLoss.netIncomeMinor)} (ecuación contable ${fs.balanceSheet.balanceEquationHolds ? 'cuadrada' : 'con desvío'}).`
      : `Resumen ejecutivo al ${asOf}: ${jes.length} asientos contabilizados en diario universal, ${bankPmts.length} movimientos bancarios y utilidad neta de ${fmt(fs.profitAndLoss.netIncomeMinor)}.`;

    return {
      question: params.question,
      answer,
      metrics: [
        { label: 'Total Activo', value: fmt(fs.balanceSheet.totalAssetsMinor) },
        { label: 'Total Pasivo', value: fmt(fs.balanceSheet.totalLiabilitiesMinor) },
        { label: 'Ingresos', value: fmt(fs.profitAndLoss.totalRevenueMinor) },
        { label: 'Resultado Neto', value: fmt(fs.profitAndLoss.netIncomeMinor) },
      ],
      sources: ['journal_entries', 'chart_of_accounts', 'bank_payments'],
    };
  }
}
