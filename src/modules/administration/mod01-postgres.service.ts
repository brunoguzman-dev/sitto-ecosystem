import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  type DataOwnershipMode,
  type DataOwnershipPermission,
  type ExchangeRateDisplayMode,
  type GlDeterminationMode,
  type LicenseType,
  type Mod01BranchDto,
  type Mod01CompanyDto,
  type Mod01CompanySettingsDto,
  type Mod01CurrencyDto,
  type Mod01DocumentSeriesDto,
  type Mod01ExchangeRateDto,
  type Mod01IntegrityAuditReport,
  type Mod01PostingPeriodDto,
  type Mod01PyTimbradoDto,
  type Mod01UserDto,
  type OpeningBalanceCategory,
  type PeriodStatus,
  type PermissionLevel,
  type ValuationMethod,
  Mod01ApiError,
  convertCurrencyDirectIndirect,
  triangulateCurrencyViaSystem,
  validateInstallmentPercentagesSum100,
  validateReadOnlyAlertSql,
} from './mod01-shared';
import {
  evaluateTimbradoHealth,
  validateEntityTypeAndRegime,
  validateEstablishmentOrPoint,
  validateParaguayRuc,
  validateTimbradoNumber,
  type PyDocTypeCode,
  type PyLegalEntityType,
  type PyTaxRegime,
  type PyTimbradoType,
} from '@/lib/paraguay-catalog-2026';
import { getSharedPgPool } from '@/lib/pg-pool-registry';
import { getMod02Pool, withMod02CompanyTx } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { hashErpCompanyPassword } from './erp-credentials';

const DEFAULT_MOD01_DATABASE_URL =
  process.env.MOD01_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_db';

export function getMod01Pool(): Pool {
  return getSharedPgPool(DEFAULT_MOD01_DATABASE_URL, {
    label: 'mod01',
  });
}

export interface Mod01Context {
  companyId: number;
  userId: number;
  branchId?: number | null;
  roleCode?: string;
  dataScope?: 'OWN' | 'BRANCH' | 'COMPANY';
  allowedBranchIds?: number[];
  allowedPosRegisters?: string[];
  effectivePermissions?: string[];
}

const POST_TRANSACTION_LOCKED_SETTING_KEYS: Array<keyof Mod01CompanySettingsDto> = [
  'localCurrency',
  'systemCurrency',
  'defaultAccountCurrency',
  'exchangeRateDisplayMode',
  'usePerpetualInventory',
  'manageCostPerWarehouse',
  'defaultValuationMethod',
  'glDeterminationMode',
  'useSegmentationAccounts',
  'enableFixedAssets',
  'enableExtendedTaxReporting',
  'enableSeparateNetGrossPrice',
];

function mapCompanyRow(row: Record<string, unknown>): Mod01CompanyDto {
  return {
    companyId: Number(row.company_id),
    companyCode: String(row.company_code),
    legalName: String(row.legal_name),
    tradeName: row.trade_name ? String(row.trade_name) : null,
    taxId: row.tax_id ? String(row.tax_id) : null,
    isTaxReady: Boolean(row.is_tax_ready ?? row.tax_id),
    additionalTaxId: row.additional_tax_id ? String(row.additional_tax_id) : null,
    countryCode: String(row.country_code),
    localizationCode: String(row.localization_code),
    languageCode: String(row.language_code),
    addressStreet: row.address_street ? String(row.address_street) : null,
    addressCity: row.address_city ? String(row.address_city) : null,
    addressState: row.address_state ? String(row.address_state) : null,
    addressZip: row.address_zip ? String(row.address_zip) : null,
    phone: row.phone ? String(row.phone) : null,
    email: row.email ? String(row.email) : null,
    website: row.website ? String(row.website) : null,
    logoUrl: row.logo_url ? String(row.logo_url) : null,
    headerImageUrl: row.header_image_url ? String(row.header_image_url) : null,
    documentFooterNote: row.document_footer_note ? String(row.document_footer_note) : null,
    defaultPaperFormat:
      String(row.default_paper_format ?? 'A4').toUpperCase() === 'OFICIO' ? 'OFICIO' : 'A4',
    legalEntityType: String(row.legal_entity_type ?? 'SA') as PyLegalEntityType,
    taxRegime: String(row.tax_regime ?? 'IRE_GENERAL') as PyTaxRegime,
    economicActivityCode: row.economic_activity_code ? String(row.economic_activity_code) : null,
    economicActivityDesc: row.economic_activity_desc ? String(row.economic_activity_desc) : null,
    secondaryActivityCode: row.secondary_activity_code ? String(row.secondary_activity_code) : null,
    secondaryActivityDesc: row.secondary_activity_desc ? String(row.secondary_activity_desc) : null,
    pyDepartmentCode:
      row.py_department_code !== null && row.py_department_code !== undefined
        ? Number(row.py_department_code)
        : null,
    pyDistrictName: row.py_district_name ? String(row.py_district_name) : null,
    pyCityName: row.py_city_name ? String(row.py_city_name) : null,
    legalRepresentativeName: row.legal_representative_name
      ? String(row.legal_representative_name)
      : null,
    legalRepresentativeDoc: row.legal_representative_doc
      ? String(row.legal_representative_doc)
      : null,
    accountantName: row.accountant_name ? String(row.accountant_name) : null,
    accountantRuc: row.accountant_ruc ? String(row.accountant_ruc) : null,
    accountantLicense: row.accountant_license ? String(row.accountant_license) : null,
    isWithholdingAgentIva: Boolean(row.is_withholding_agent_iva),
    isWithholdingAgentIre: Boolean(row.is_withholding_agent_ire),
    isSifenObligated: Boolean(row.is_sifen_obligated),
    isRg90Obligated:
      row.is_rg90_obligated !== undefined && row.is_rg90_obligated !== null
        ? Boolean(row.is_rg90_obligated)
        : true,
    status: String(row.status),
    hasPostedTransactions: Boolean(row.has_posted_transactions),
    version: Number(row.version),
  };
}

function isoDateOnly(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

function mapPyTimbradoRow(
  row: Record<string, unknown>,
  asOfDateIso?: string
): Mod01PyTimbradoDto {
  const validFrom = isoDateOnly(row.valid_from);
  const validTo = isoDateOnly(row.valid_to);
  const numberFrom = Number(row.number_from);
  const numberTo = Number(row.number_to);
  const nextNumber = Number(row.next_number);
  const isActive = Boolean(row.is_active);
  const health = evaluateTimbradoHealth(
    { validFrom, validTo, numberTo, nextNumber, isActive },
    asOfDateIso
  );
  return {
    timbradoId: Number(row.timbrado_id),
    companyId: Number(row.company_id),
    branchId:
      row.branch_id !== null && row.branch_id !== undefined ? Number(row.branch_id) : null,
    timbradoNumber: String(row.timbrado_number).trim(),
    timbradoType: String(row.timbrado_type) as PyTimbradoType,
    docTypeCode: String(row.doc_type_code) as PyDocTypeCode,
    establishmentCode: String(row.establishment_code).trim(),
    emissionPointCode: String(row.emission_point_code).trim(),
    validFrom,
    validTo,
    numberFrom,
    numberTo,
    nextNumber,
    cscId: row.csc_id ? String(row.csc_id) : null,
    isContingency: Boolean(row.is_contingency),
    isActive,
    healthStatus: health.status,
    daysRemaining: health.daysRemaining,
    remainingNumbers: health.remainingNumbers,
    canIssue: health.canIssue,
    warningMessage: health.warningMessage,
  };
}

function mapCompanySettingsRow(row: Record<string, unknown>): Mod01CompanySettingsDto {
  return {
    companyId: Number(row.company_id),
    localCurrency: String(row.local_currency).trim(),
    systemCurrency: String(row.system_currency).trim(),
    defaultAccountCurrency: String(row.default_account_currency) as 'LOCAL' | 'ALL_CURRENCIES',
    exchangeRateDisplayMode: String(row.exchange_rate_display_mode) as ExchangeRateDisplayMode,
    usePerpetualInventory: Boolean(row.use_perpetual_inventory),
    manageCostPerWarehouse: Boolean(row.manage_cost_per_warehouse),
    defaultValuationMethod: String(row.default_valuation_method) as ValuationMethod,
    glDeterminationMode: String(row.gl_determination_mode) as GlDeterminationMode,
    useSegmentationAccounts: Boolean(row.use_segmentation_accounts),
    isMultiBranchEnabled: Boolean(row.is_multi_branch_enabled),
    enableFixedAssets: Boolean(row.enable_fixed_assets),
    enableExtendedTaxReporting: Boolean(row.enable_extended_tax_reporting),
    enableSeparateNetGrossPrice: Boolean(row.enable_separate_net_gross_price),
    decimalsAmounts: Number(row.decimals_amounts),
    decimalsPrices: Number(row.decimals_prices),
    decimalsRates: Number(row.decimals_rates),
    decimalsQuantities: Number(row.decimals_quantities),
    decimalsPercentages: Number(row.decimals_percentages),
    roundingMethod: String(row.rounding_method) as 'BY_CURRENCY' | 'BY_DOCUMENT',
    roundingTieBreaker: String(row.rounding_tie_breaker) as 'HALF_UP' | 'HALF_EVEN',
    dateFormat: String(row.date_format),
    thousandSeparator: String(row.thousand_separator),
    decimalSeparator: String(row.decimal_separator),
    checkCreditLimit: Boolean(row.check_credit_limit),
    checkCommitmentLimit: Boolean(row.check_commitment_limit),
    creditLimitTriggerDocs: Array.isArray(row.credit_limit_trigger_docs)
      ? row.credit_limit_trigger_docs.map(String)
      : [],
    enableDunning: Boolean(row.enable_dunning),
    allowNegativeStock: String(row.allow_negative_stock) as 'BLOCK' | 'WARN' | 'ALLOW',
    blockNegStockByWarehouse: Boolean(row.block_neg_stock_by_warehouse),
    manageBatchSerialMode: String(row.manage_batch_serial_mode) as
      | 'ON_EVERY_TRANS'
      | 'ON_RELEASE_ONLY',
    effectivePriceMode: String(row.effective_price_mode) as
      | 'HIERARCHY_FIRST'
      | 'LOWEST_PRICE'
      | 'HIGHEST_PRICE',
    autoAddWarehousesToItems: Boolean(row.auto_add_warehouses_to_items),
    enableCostAccounting: Boolean(row.enable_cost_accounting),
    activeCostDimensions: Number(row.active_cost_dimensions),
    enableBudget: Boolean(row.enable_budget),
    budgetDeviationAction: String(row.budget_deviation_action) as 'BLOCK' | 'WARN' | 'IGNORE',
    cashFlowAssignmentMode: String(row.cash_flow_assignment_mode) as
      | 'MANDATORY'
      | 'WARNING'
      | 'OPTIONAL'
      | 'IGNORE',
    maxDaysForCancellingDocs: Number(row.max_days_for_cancelling_docs),
    enableApprovalProcess: Boolean(row.enable_approval_process),
    enableApprovalInDiApi: Boolean(row.enable_approval_in_di_api),
    enableDataOwnership: Boolean(row.enable_data_ownership),
    dataOwnershipMode: String(row.data_ownership_mode) as DataOwnershipMode,
    enablePersonalDataProtection: Boolean(row.enable_personal_data_protection),
    blockPostingIfRateMissing: Boolean(row.block_posting_if_rate_missing),
    attachmentsStorageBucket: row.attachments_storage_bucket
      ? String(row.attachments_storage_bucket)
      : null,
    maxAttachmentSizeMb: Number(row.max_attachment_size_mb),
    version: Number(row.version),
  };
}

function mapPeriodRow(row: Record<string, unknown>): Mod01PostingPeriodDto {
  const iso = (val: unknown) =>
    val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);
  return {
    periodId: Number(row.period_id),
    companyId: Number(row.company_id),
    periodCode: String(row.period_code),
    periodName: String(row.period_name),
    fiscalYear: Number(row.fiscal_year),
    periodCategory: String(row.period_category),
    subperiodType: String(row.subperiod_type) as Mod01PostingPeriodDto['subperiodType'],
    subperiodNum: Number(row.subperiod_num),
    periodIndId: Number(row.period_ind_id),
    postingDateFrom: iso(row.posting_date_from),
    postingDateTo: iso(row.posting_date_to),
    dueDateFrom: iso(row.due_date_from),
    dueDateTo: iso(row.due_date_to),
    taxDateFrom: iso(row.tax_date_from),
    taxDateTo: iso(row.tax_date_to),
    periodStatus: String(row.period_status) as PeriodStatus,
    autoLockDaysAfter: row.auto_lock_days_after !== null ? Number(row.auto_lock_days_after) : null,
    version: Number(row.version),
  };
}

function mapUserRow(row: Record<string, unknown>): Mod01UserDto {
  return {
    userId: Number(row.user_id),
    companyId: Number(row.company_id),
    userCode: String(row.user_code),
    fullName: String(row.full_name),
    email: String(row.email),
    mobilePhone: row.mobile_phone ? String(row.mobile_phone) : null,
    isSuperuser: Boolean(row.is_superuser),
    isLocked: Boolean(row.is_locked),
    isActive: Boolean(row.is_active),
    licenseType: String(row.license_type) as LicenseType,
    departmentId: row.department_id !== null ? Number(row.department_id) : null,
    managerUserId: row.manager_user_id !== null ? Number(row.manager_user_id) : null,
    defaultBranchId: row.default_branch_id !== null ? Number(row.default_branch_id) : null,
    maxDiscountSalesPct:
      row.max_discount_sales_pct !== null ? String(row.max_discount_sales_pct) : null,
    maxDiscountPurchPct:
      row.max_discount_purch_pct !== null ? String(row.max_discount_purch_pct) : null,
    maxCashAmtLc: row.max_cash_amt_lc !== null ? String(row.max_cash_amt_lc) : null,
    roleCode: row.role_code ? (String(row.role_code) as import('./erp-rbac-domain').ErpRoleCode) : undefined,
    isPrimaryOwner: Boolean(row.is_primary_owner),
    dataScope: row.data_scope ? (String(row.data_scope) as import('./erp-rbac-domain').ErpDataScope) : undefined,
    allowedBranchIds: Array.isArray(row.allowed_branch_ids)
      ? row.allowed_branch_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [],
    allowedPosRegisters: Array.isArray(row.allowed_pos_registers)
      ? row.allowed_pos_registers.map(String)
      : [],
    sessionEpoch: row.session_epoch !== undefined && row.session_epoch !== null ? Number(row.session_epoch) : 1,
    membershipStatus: row.membership_status
      ? (String(row.membership_status) as import('./erp-rbac-domain').ErpMembershipStatus)
      : 'ACTIVE',
    sittoAccountId: row.sitto_account_id ? String(row.sitto_account_id) : null,
    sittoHandleCached: row.sitto_handle_cached ? String(row.sitto_handle_cached) : null,
    version: Number(row.version),
  };
}

export class Mod01AdministrationPgService {
  private readonly pool: Pool;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod01Pool();
  }

  /**
   * Ejecuta trabajo dentro de una transacción con RLS forzado (`erp_app_user` NOBYPASSRLS).
   */
  async withCompanyTx<T>(
    ctx: Mod01Context,
    work: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE erp_app_user');
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(ctx.companyId),
      ]);
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [
        String(ctx.userId),
      ]);
      if (ctx.branchId !== undefined && ctx.branchId !== null) {
        await client.query("SELECT set_config('app.current_branch_id', $1, true)", [
          String(ctx.branchId),
        ]);
      }
      const res = await work(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Sandbox estricto para ejecución SQL de alertas y vistas de solo lectura.
   */
  async withReadOnlySandbox<T>(
    ctx: Mod01Context,
    work: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET TRANSACTION READ ONLY');
      await client.query('SET LOCAL ROLE erp_readonly_role');
      await client.query("SET LOCAL statement_timeout = '5000ms'");
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(ctx.companyId),
      ]);
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [
        String(ctx.userId),
      ]);
      const res = await work(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  // --------------------------------------------------------------------------
  // 1. Sociedades e Inicialización (§2.1, §3.1)
  // --------------------------------------------------------------------------

  private async syncCompanyToMod02BestEffort(payload: {
    companyCode: string;
    legalName: string;
    taxId: string | null;
    isTaxReady?: boolean;
    mainBranchCode?: string;
    mainBranchName?: string;
    founder?: {
      userCode: string;
      fullName: string;
      sittoAccountId?: string | null;
      sittoHandle?: string | null;
    };
    syncToMod02?: boolean;
  }): Promise<void> {
    if (process.env.VITEST === 'true' && !payload.syncToMod02) {
      return;
    }
    try {
      const mod02Pool = getMod02Pool();
      const cRes = await mod02Pool.query<{ company_id: number }>(
        `INSERT INTO adm_companies (company_code, legal_name, tax_id, is_tax_ready, has_posted_transactions, created_by)
         VALUES ($1, $2, $3, $4, FALSE, 0)
         ON CONFLICT (company_code) DO UPDATE
           SET legal_name = EXCLUDED.legal_name,
               tax_id = EXCLUDED.tax_id,
               is_tax_ready = EXCLUDED.is_tax_ready
         RETURNING company_id`,
        [
          payload.companyCode,
          payload.legalName,
          payload.taxId,
          Boolean(payload.isTaxReady ?? payload.taxId),
        ]
      );
      const mod02CompanyId = Number(cRes.rows[0].company_id);

      const branchRes = await mod02Pool.query<{ branch_id: number }>(
        `INSERT INTO adm_branches (company_id, branch_code, name, is_main_branch)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (company_id, branch_code) DO UPDATE SET name = EXCLUDED.name
         RETURNING branch_id`,
        [
          mod02CompanyId,
          payload.mainBranchCode ?? '001',
          payload.mainBranchName ?? 'Casa Matriz - 001',
        ]
      );
      const mod02BranchId = Number(branchRes.rows[0].branch_id);

      // Asegurar cliente real Consumidor Final / Innominado en bp_master de Mod 02
      await mod02Pool.query(
        `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, balance_lc, balance_sc)
         VALUES ($1, 'CF-0001', 'Consumidor Final / Innominado', 'CUSTOMER', 'PYG', 0, 0)
         ON CONFLICT (company_id, bp_code) DO NOTHING`,
        [mod02CompanyId]
      );

      if (payload.founder) {
        await mod02Pool.query(
          `INSERT INTO adm_users (
             company_id, user_code, full_name, is_superuser, is_active,
             sitto_account_id, sitto_handle_cached, default_branch_id,
             role_code, is_primary_owner, data_scope, allowed_branch_ids,
             session_epoch, membership_status, linked_at
           ) VALUES (
             $1, $2, $3, TRUE, TRUE,
             $4, $5, $6,
             'OWNER_ADMIN', TRUE, 'COMPANY', ARRAY[$6]::BIGINT[],
             1, 'ACTIVE', NOW()
           )
           ON CONFLICT (company_id, user_code) DO UPDATE
             SET full_name = EXCLUDED.full_name,
                 sitto_account_id = COALESCE(EXCLUDED.sitto_account_id, adm_users.sitto_account_id),
                 sitto_handle_cached = COALESCE(EXCLUDED.sitto_handle_cached, adm_users.sitto_handle_cached)`,
          [
            mod02CompanyId,
            payload.founder.userCode,
            payload.founder.fullName,
            payload.founder.sittoAccountId ?? null,
            payload.founder.sittoHandle ?? null,
            mod02BranchId,
          ]
        );
      }
      // Sincronización operativa inicial (Mod 02/09): períodos contables, almacén DEP-01, UOM UNI y Plan de Cuentas PY
      const mod02Ctx = {
        companyId: mod02CompanyId,
        userId: 1,
        branchId: mod02BranchId,
      };
      const currentYear = new Date().getUTCFullYear();

      const logSyncWarn = (step: string, err: unknown) => {
        if (process.env.VITEST !== 'true') {
          console.warn(
            JSON.stringify({
              level: 'warn',
              scope: 'mod01-sync-provision',
              step,
              companyId: mod02CompanyId,
              error: err instanceof Error ? err.message : String(err),
            })
          );
        }
      };

      try {
        await withMod02CompanyTx(mod02Pool, mod02Ctx, async (tx) => {
          const perTbl = await tx.query<{ exists: boolean }>(
            `SELECT to_regclass('public.adm_posting_periods') IS NOT NULL AS exists`
          );
          if (perTbl.rows[0]?.exists) {
            const fullColRes = await tx.query<{ exists: boolean }>(
              `SELECT EXISTS (
                 SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'adm_posting_periods' AND column_name = 'period_ind_id'
               ) AS exists`
            );
            const hasFullPeriodCols = Boolean(fullColRes.rows[0]?.exists);
            let indId: number | null = null;
            if (hasFullPeriodCols) {
              const indRes = await tx.query<{ period_ind_id: number }>(
                `INSERT INTO adm_period_indicators (company_id, code, description)
                 VALUES ($1, 'DEFAULT', 'Indicador Principal')
                 ON CONFLICT (company_id, code) DO UPDATE SET description = EXCLUDED.description
                 RETURNING period_ind_id`,
                [mod02CompanyId]
              );
              indId = Number(indRes.rows[0].period_ind_id);
            }
            for (let month = 1; month <= 12; month += 1) {
              const mm = String(month).padStart(2, '0');
              const periodCode = `${currentYear}-${mm}`;
              const fromDate = `${currentYear}-${mm}-01`;
              const toDate = new Date(Date.UTC(currentYear, month, 0))
                .toISOString()
                .slice(0, 10);
              if (hasFullPeriodCols && indId !== null) {
                await tx.query(
                  `INSERT INTO adm_posting_periods (
                     company_id, period_code, period_name, fiscal_year, period_category,
                     subperiod_type, subperiod_num, period_ind_id,
                     posting_date_from, posting_date_to,
                     due_date_from, due_date_to,
                     tax_date_from, tax_date_to,
                     period_status, created_by, updated_by
                   ) VALUES (
                     $1, $2, $3, $4, 'FISCAL_PY',
                     'MONTH', $5, $6,
                     $7::DATE, $8::DATE,
                     $7::DATE, $8::DATE,
                     $7::DATE, $8::DATE,
                     'UNLOCKED', 0, 0
                   )
                   ON CONFLICT (company_id, period_code) DO NOTHING`,
                  [mod02CompanyId, periodCode, periodCode, currentYear, month, indId, fromDate, toDate]
                );
              } else {
                await tx.query(
                  `INSERT INTO adm_posting_periods (
                     company_id, period_code, fiscal_year, posting_date_from, posting_date_to, period_status
                   ) VALUES ($1, $2, $3, $4::DATE, $5::DATE, 'UNLOCKED')
                   ON CONFLICT (company_id, period_code) DO NOTHING`,
                  [mod02CompanyId, periodCode, currentYear, fromDate, toDate]
                );
              }
            }
          }
        });
      } catch (err) {
        logSyncWarn('periods', err);
      }

      try {
        await withMod02CompanyTx(mod02Pool, mod02Ctx, async (tx) => {
          const coaTbl = await tx.query<{ exists: boolean }>(
            `SELECT to_regclass('public.fin_chart_of_accounts') IS NOT NULL AS exists`
          );
          if (coaTbl.rows[0]?.exists) {
            const cntRes = await tx.query<{ cnt: number }>(
              `SELECT COUNT(*)::INT AS cnt FROM fin_chart_of_accounts WHERE company_id = $1`,
              [mod02CompanyId]
            );
            if (Number(cntRes.rows[0]?.cnt ?? 0) < 10) {
              const finSvc = new Mod02FinancePgService(mod02Pool);
              await finSvc.seedStandard8DrawerAccountsInTx(tx, mod02Ctx);
            }
          }
        });
      } catch (err) {
        logSyncWarn('coa', err);
      }

      try {
        await withMod02CompanyTx(mod02Pool, mod02Ctx, async (tx) => {
          const whTbl = await tx.query<{ exists: boolean }>(
            `SELECT to_regclass('public.inv_warehouses') IS NOT NULL AS exists`
          );
          if (whTbl.rows[0]?.exists) {
            const whColsRes = await tx.query<{ column_name: string }>(
              `SELECT column_name
               FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'inv_warehouses'
                 AND column_name IN ('inventory_account_id', 'is_nettable', 'is_active', 'created_by', 'updated_by')`
            );
            const whCols = new Set(whColsRes.rows.map((r) => r.column_name));
            let invAccountId: number | null = null;
            if (whCols.has('inventory_account_id')) {
              const coaAcctRes = await tx.query<{ account_id: number }>(
                `SELECT account_id
                 FROM fin_chart_of_accounts
                 WHERE company_id = $1
                   AND (account_code IN ('1.1.04.001', '110400001') OR is_inventory_account = TRUE)
                 ORDER BY (account_code = '1.1.04.001') DESC, account_id ASC
                 LIMIT 1`,
                [mod02CompanyId]
              );
              invAccountId = coaAcctRes.rows[0]?.account_id
                ? Number(coaAcctRes.rows[0].account_id)
                : null;
            }

            const cols = ['company_id', 'warehouse_code', 'name', 'branch_id'];
            const vals: unknown[] = [mod02CompanyId, 'DEP-01', 'Depósito Principal', mod02BranchId];
            if (whCols.has('inventory_account_id') && invAccountId !== null) {
              cols.push('inventory_account_id');
              vals.push(invAccountId);
            }
            if (whCols.has('is_nettable')) {
              cols.push('is_nettable');
              vals.push(true);
            }
            if (whCols.has('is_active')) {
              cols.push('is_active');
              vals.push(true);
            }
            if (whCols.has('created_by')) {
              cols.push('created_by');
              vals.push(0);
            }
            if (whCols.has('updated_by')) {
              cols.push('updated_by');
              vals.push(0);
            }
            const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
            await tx.query(
              `INSERT INTO inv_warehouses (${cols.join(', ')})
               VALUES (${placeholders})
               ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
              vals
            );
          }
          const uomTbl = await tx.query<{ exists: boolean }>(
            `SELECT to_regclass('public.inv_uoms') IS NOT NULL AS exists`
          );
          if (uomTbl.rows[0]?.exists) {
            await tx.query(
              `INSERT INTO inv_uoms (company_id, uom_code, uom_name, is_active)
               VALUES ($1, 'UNI', 'Unidad', TRUE)
               ON CONFLICT (company_id, uom_code) DO NOTHING`,
              [mod02CompanyId]
            );
          }
        });
      } catch (err) {
        logSyncWarn('warehouse_uom', err);
      }
    } catch {
      // Sincronización best-effort para mantener coherencia entre Mod 01 y Mod 02-16 en operación.
    }
  }

  async createCompany(input: {
    companyCode: string;
    legalName: string;
    tradeName?: string;
    taxId?: string | null;
    countryCode?: string;
    localizationCode?: string;
    languageCode?: string;
    addressStreet?: string;
    addressCity?: string;
    addressState?: string;
    phone?: string;
    email?: string;
    website?: string;
    legalEntityType?: PyLegalEntityType;
    taxRegime?: PyTaxRegime;
    pyLegalEntityType?: PyLegalEntityType;
    pyTaxRegime?: PyTaxRegime | string;
    economicActivityCode?: string;
    economicActivityDesc?: string;
    secondaryActivityCode?: string;
    secondaryActivityDesc?: string;
    pyDepartmentCode?: number | null;
    pyDistrictName?: string;
    pyCityName?: string;
    legalRepresentativeName?: string;
    legalRepresentativeDoc?: string;
    accountantName?: string;
    accountantRuc?: string;
    accountantLicense?: string;
    isWithholdingAgentIva?: boolean;
    isWithholdingAgentIre?: boolean;
    isSifenObligated?: boolean;
    isRg90Obligated?: boolean;
    localCurrency?: string;
    systemCurrency?: string;
    exchangeRateDisplayMode?: ExchangeRateDisplayMode;
    usePerpetualInventory?: boolean;
    defaultValuationMethod?: ValuationMethod;
    glDeterminationMode?: GlDeterminationMode;
    isMultiBranchEnabled?: boolean;
    adminUserCode?: string;
    adminFullName?: string;
    adminEmail?: string;
    adminErpPassword?: string | null;
    founderSittoAccountId?: string | null;
    founderHandle?: string | null;
    idempotencyKey?: string | null;
    decimalsAmounts?: number;
    syncToMod02?: boolean;
    autoSeedCurrentYearPeriods?: boolean;
  }): Promise<{
    company: Mod01CompanyDto;
    settings: Mod01CompanySettingsDto;
    mainBranch: Mod01BranchDto;
    adminUser: Mod01UserDto;
    defaultPeriodIndId: number;
  }> {
    const countryCode = (input.countryCode ?? 'PY').toUpperCase();
    const rawTaxId = (input.taxId ?? '').trim();
    let normalizedTaxId: string | null = null;
    let isTaxReady = false;
    if (rawTaxId.length > 0) {
      if (countryCode === 'PY') {
        const rucCheck = validateParaguayRuc(rawTaxId);
        if (!rucCheck.valid) {
          throw new Mod01ApiError(
            422,
            'ADM_INVALID_PARAGUAY_RUC',
            rucCheck.error ?? 'RUC paraguayo inválido según algoritmo Módulo 11.'
          );
        }
        normalizedTaxId = rucCheck.formatted;
      } else {
        normalizedTaxId = rawTaxId;
      }
      isTaxReady = true;
    }

    const rawTaxRegime = String(
      input.taxRegime ?? input.pyTaxRegime ?? 'IRE_GENERAL'
    )
      .trim()
      .toUpperCase();
    const taxRegime: PyTaxRegime = (
      rawTaxRegime === 'RESIMPLE' ? 'IRE_RESIMPLE' : rawTaxRegime
    ) as PyTaxRegime;
    const defaultEntityForRegime: PyLegalEntityType =
      taxRegime === 'IRE_SIMPLE' || taxRegime === 'IRE_RESIMPLE'
        ? 'UNIPERSONAL'
        : 'SA';
    const legalEntityType: PyLegalEntityType =
      input.legalEntityType ?? input.pyLegalEntityType ?? defaultEntityForRegime;
    const adminCredDigest = input.adminErpPassword?.trim()
      ? await hashErpCompanyPassword(input.adminErpPassword)
      : null;
    const regimeCheck = validateEntityTypeAndRegime(legalEntityType, taxRegime);
    if (!regimeCheck.valid) {
      throw new Mod01ApiError(
        422,
        'ADM_INVALID_PY_TAX_REGIME',
        regimeCheck.error ?? 'Combinación inválida entre tipo societario y régimen tributario.'
      );
    }

    let normalizedAccountantRuc: string | null = null;
    if (input.accountantRuc?.trim()) {
      const accCheck = validateParaguayRuc(input.accountantRuc.trim());
      if (!accCheck.valid) {
        throw new Mod01ApiError(
          422,
          'ADM_INVALID_PARAGUAY_RUC',
          `RUC del contador inválido: ${accCheck.error ?? 'verifique Módulo 11.'}`
        );
      }
      normalizedAccountantRuc = accCheck.formatted;
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // La creación de raíz de tenant inserta primero adm_companies y luego activa RLS como erp_app_user
      const compRes = await client.query(
        `INSERT INTO adm_companies (
           company_code, legal_name, trade_name, tax_id, country_code,
           localization_code, language_code,
           address_street, address_city, address_state, phone, email, website,
           legal_entity_type, tax_regime,
           economic_activity_code, economic_activity_desc,
           secondary_activity_code, secondary_activity_desc,
           py_department_code, py_district_name, py_city_name,
           legal_representative_name, legal_representative_doc,
           accountant_name, accountant_ruc, accountant_license,
           is_withholding_agent_iva, is_withholding_agent_ire,
           is_sifen_obligated, is_rg90_obligated,
           is_tax_ready, created_by_sitto_account_id,
           status, has_posted_transactions, created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12, $13,
           $14, $15,
           $16, $17, $18, $19,
           $20, $21, $22,
           $23, $24,
           $25, $26, $27,
           $28, $29, $30, $31,
           $32, $33,
           'ACTIVE', FALSE, 0, 0
         )
         RETURNING *`,
        [
          input.companyCode.trim(),
          input.legalName.trim(),
          input.tradeName?.trim() || null,
          normalizedTaxId,
          countryCode,
          input.localizationCode ?? 'PY-SIFEN',
          input.languageCode ?? 'es-ES',
          input.addressStreet?.trim() || null,
          input.addressCity?.trim() || input.pyCityName?.trim() || null,
          input.addressState?.trim() || null,
          input.phone?.trim() || null,
          input.email?.trim() || null,
          input.website?.trim() || null,
          legalEntityType,
          taxRegime,
          input.economicActivityCode?.trim() || null,
          input.economicActivityDesc?.trim() || null,
          input.secondaryActivityCode?.trim() || null,
          input.secondaryActivityDesc?.trim() || null,
          input.pyDepartmentCode ?? null,
          input.pyDistrictName?.trim() || null,
          input.pyCityName?.trim() || input.addressCity?.trim() || null,
          input.legalRepresentativeName?.trim() || null,
          input.legalRepresentativeDoc?.trim() || null,
          input.accountantName?.trim() || null,
          normalizedAccountantRuc,
          input.accountantLicense?.trim() || null,
          Boolean(input.isWithholdingAgentIva),
          Boolean(input.isWithholdingAgentIre),
          Boolean(input.isSifenObligated),
          input.isRg90Obligated !== undefined ? Boolean(input.isRg90Obligated) : true,
          isTaxReady,
          input.founderSittoAccountId ?? null,
        ]
      );
      const company = mapCompanyRow(compRes.rows[0]);
      const companyId = company.companyId;

      await client.query('SET LOCAL ROLE erp_app_user');
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(companyId),
      ]);

      const localCur = (input.localCurrency ?? 'PYG').toUpperCase();
      const sysCur = (input.systemCurrency ?? 'USD').toUpperCase();
      const decAmt = input.decimalsAmounts ?? (localCur === 'PYG' ? 0 : 2);

      const setRes = await client.query(
        `INSERT INTO adm_company_settings (
           company_id, local_currency, system_currency,
           exchange_rate_display_mode, use_perpetual_inventory,
           default_valuation_method, gl_determination_mode,
           is_multi_branch_enabled, decimals_amounts, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0)
         RETURNING *`,
        [
          companyId,
          localCur,
          sysCur,
          input.exchangeRateDisplayMode ?? 'DIRECT',
          input.usePerpetualInventory ?? true,
          input.defaultValuationMethod ?? 'MOVING_AVERAGE',
          input.glDeterminationMode ?? 'ADVANCED',
          input.isMultiBranchEnabled ?? false,
          decAmt,
        ]
      );
      const settings = mapCompanySettingsRow(setRes.rows[0]);

      await client.query(
        `INSERT INTO adm_password_policies (company_id) VALUES ($1)`,
        [companyId]
      );

      await client.query(
        `INSERT INTO adm_company_auth_policies (
           company_id, allowed_auth_methods, require_mfa_in_erp, erp_session_max_hours, updated_by
         ) VALUES ($1, ARRAY['PASSWORD'], FALSE, 12, 0)
         ON CONFLICT (company_id) DO NOTHING`,
        [companyId]
      );

      const branchRes = await client.query(
        `INSERT INTO adm_branches (
           company_id, branch_code, name, is_main_branch, is_active, created_by, updated_by
         ) VALUES ($1, '001', 'Casa Matriz - 001', TRUE, TRUE, 0, 0)
         RETURNING *`,
        [companyId]
      );
      const mainBranch: Mod01BranchDto = {
        branchId: Number(branchRes.rows[0].branch_id),
        companyId,
        branchCode: String(branchRes.rows[0].branch_code),
        name: String(branchRes.rows[0].name),
        isMainBranch: Boolean(branchRes.rows[0].is_main_branch),
        isActive: Boolean(branchRes.rows[0].is_active),
        taxIdOverride: null,
        addressCity: null,
        addressCountry: null,
        version: Number(branchRes.rows[0].version),
      };

      const indRes = await client.query(
        `INSERT INTO adm_period_indicators (company_id, code, description)
         VALUES ($1, 'DEFAULT', 'Indicador Principal')
         RETURNING period_ind_id`,
        [companyId]
      );
      const defaultPeriodIndId = Number(indRes.rows[0].period_ind_id);

      const currentYear = new Date().getUTCFullYear();
      const shouldSeedCurrentYearPeriods =
        input.autoSeedCurrentYearPeriods ?? process.env.VITEST !== 'true';
      if (shouldSeedCurrentYearPeriods) {
        for (let month = 1; month <= 12; month += 1) {
          const mm = String(month).padStart(2, '0');
          const periodCode = `${currentYear}-${mm}`;
          const fromDate = `${currentYear}-${mm}-01`;
          const toDate = new Date(Date.UTC(currentYear, month, 0))
            .toISOString()
            .slice(0, 10);
          await client.query(
            `INSERT INTO adm_posting_periods (
               company_id, period_code, period_name, fiscal_year, period_category,
               subperiod_type, subperiod_num, period_ind_id,
               posting_date_from, posting_date_to,
               due_date_from, due_date_to,
               tax_date_from, tax_date_to,
               period_status, created_by, updated_by
             ) VALUES (
               $1, $2, $3, $4, 'FISCAL_PY',
               'MONTH', $5, $6,
               $7::DATE, $8::DATE,
               $7::DATE, $8::DATE,
               $7::DATE, $8::DATE,
               'UNLOCKED', 0, 0
             )
             ON CONFLICT (company_id, period_code) DO NOTHING`,
            [
              companyId,
              periodCode,
              periodCode,
              currentYear,
              month,
              defaultPeriodIndId,
              fromDate,
              toDate,
            ]
          );
        }
      }

      const defaultCurrencies: Array<[string, string, string, number]> = [
        [localCur, localCur === 'PYG' ? 'Guaraní Paraguayo' : localCur, localCur === 'PYG' ? '₲' : localCur, localCur === 'PYG' ? 0 : 2],
        [sysCur, sysCur === 'USD' ? 'Dólar Estadounidense' : sysCur, sysCur === 'USD' ? '$' : sysCur, sysCur === 'PYG' ? 0 : 2],
        ['USD', 'Dólar Estadounidense', '$', 2],
        ['EUR', 'Euro', '€', 2],
      ];
      for (const [code, name, sym, dec] of defaultCurrencies) {
        await client.query(
          `INSERT INTO adm_currencies (company_id, currency_code, name, symbol, decimals)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, currency_code) DO NOTHING`,
          [companyId, code, name, sym, dec]
        );
      }

      const userRes = await client.query(
        `INSERT INTO adm_users (
           company_id, user_code, full_name, email, is_superuser,
           license_type, default_branch_id,
           sitto_account_id, sitto_handle_cached,
           role_code, is_primary_owner, data_scope,
           allowed_branch_ids, session_epoch, membership_status, linked_at,
           erp_credential_hash, erp_credential_salt, erp_credential_updated_at,
           must_rotate_erp_credential,
           created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, TRUE,
           'PROFESSIONAL', $5,
           $6, $7,
           'OWNER_ADMIN', TRUE, 'COMPANY',
           ARRAY[$5]::BIGINT[], 1, 'ACTIVE', CASE WHEN $6::UUID IS NOT NULL THEN NOW() ELSE NULL END,
           $8, $9, CASE WHEN $8::TEXT IS NOT NULL THEN NOW() ELSE NULL END,
           ($8::TEXT IS NULL),
           0, 0
         )
         RETURNING *`,
        [
          companyId,
          input.adminUserCode ?? (input.founderHandle ? input.founderHandle.slice(0, 40) : 'manager'),
          input.adminFullName ?? 'Administrador General',
          input.adminEmail ?? `admin@${input.companyCode.toLowerCase()}.sitto.local`,
          mainBranch.branchId,
          input.founderSittoAccountId ?? null,
          input.founderHandle ? input.founderHandle.slice(0, 60) : null,
          adminCredDigest?.hashHex ?? null,
          adminCredDigest?.saltHex ?? null,
        ]
      );
      const adminUser = mapUserRow(userRes.rows[0]);

      await client.query(
        `INSERT INTO adm_user_branches (company_id, user_id, branch_id, is_default)
         VALUES ($1, $2, $3, TRUE)`,
        [companyId, adminUser.userId, mainBranch.branchId]
      );

      // Cuenta puente de clientes y cliente real Consumidor Final / Innominado (CF-0001)
      const acctRes = await client.query<{ account_id: number }>(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, account_name, is_control_account, is_inventory_account, balance_lc
         ) VALUES ($1, '110300001', 'Clientes / Deudores por Ventas', TRUE, FALSE, 0)
         ON CONFLICT (company_id, account_code) DO UPDATE SET account_name = EXCLUDED.account_name
         RETURNING account_id`,
        [companyId]
      );
      const arControlAccountId = Number(acctRes.rows[0].account_id);

      await client.query(
        `INSERT INTO bp_master (
           company_id, bp_code, bp_name, bp_type, tax_id,
           control_account_id, is_active
         ) VALUES ($1, 'CF-0001', 'Consumidor Final / Innominado', 'CUSTOMER', '44444401-7', $2, TRUE)
         ON CONFLICT (company_id, bp_code) DO NOTHING`,
        [companyId, arControlAccountId]
      );

      if (input.founderSittoAccountId) {
        await client.query(
          `INSERT INTO adm_iam_sync_outbox (company_id, sitto_account_id, event_type, payload)
           VALUES ($1, $2, 'MEMBERSHIP_UPSERT', $3::JSONB)`,
          [
            companyId,
            input.founderSittoAccountId,
            JSON.stringify({
              companyCode: company.companyCode,
              companyName: company.legalName,
              roleCode: 'OWNER_ADMIN',
              membershipStatus: 'ACTIVE',
              isPrimaryOwner: true,
              sessionEpoch: 1,
              landingRoute: '/erp',
            }),
          ]
        );
      }

      // Seed de catálogo mínimo de objetos de permiso
      await client.query(
        `INSERT INTO sec_permission_objects (perm_obj_id, module_code, allowed_levels)
         VALUES
           ('ADM.PERIOD.POST_CLOSING_PERIOD', 'ADMINISTRATION', ARRAY['FULL','NONE']),
           ('ADM.COMPANY_SETTINGS', 'ADMINISTRATION', ARRAY['FULL','READ_ONLY','NONE']),
           ('SALES.AR_INVOICE', 'SALES', ARRAY['FULL','READ_ONLY','NONE'])
         ON CONFLICT (perm_obj_id) DO NOTHING`
      );

      if (input.idempotencyKey?.trim()) {
        await client.query(
          `INSERT INTO adm_idempotency_keys (company_id, idempotency_key, endpoint, response_status, response_body)
           VALUES ($1, $2, 'POST /api/v1/admin/companies', 201, $3::JSONB)
           ON CONFLICT (company_id, idempotency_key, endpoint) DO NOTHING`,
          [
            companyId,
            input.idempotencyKey.trim().slice(0, 120),
            JSON.stringify({ companyId, companyCode: company.companyCode }),
          ]
        );
      }

      await client.query('COMMIT');
      await this.syncCompanyToMod02BestEffort({
        companyCode: company.companyCode,
        legalName: company.legalName,
        taxId: company.taxId,
        isTaxReady: company.isTaxReady,
        mainBranchCode: mainBranch.branchCode,
        mainBranchName: mainBranch.name,
        founder: {
          userCode: adminUser.userCode,
          fullName: adminUser.fullName,
          sittoAccountId: input.founderSittoAccountId ?? null,
          sittoHandle: input.founderHandle ?? null,
        },
        syncToMod02: input.syncToMod02,
      });
      return { company, settings, mainBranch, adminUser, defaultPeriodIndId };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async getCompanyWithSettings(ctx: Mod01Context): Promise<{
    company: Mod01CompanyDto;
    settings: Mod01CompanySettingsDto;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const compRes = await client.query(
        `SELECT * FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (!compRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Sociedad no encontrada en el contexto.');
      }
      const setRes = await client.query(
        `SELECT * FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (!setRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Parametrizaciones generales no encontradas.');
      }
      return {
        company: mapCompanyRow(compRes.rows[0]),
        settings: mapCompanySettingsRow(setRes.rows[0]),
      };
    });
  }

  async updateCompanyDetails(
    ctx: Mod01Context,
    patch: Partial<{
      legalName: string;
      tradeName: string | null;
      taxId: string;
      additionalTaxId: string | null;
      addressStreet: string | null;
      addressCity: string | null;
      addressState: string | null;
      addressZip: string | null;
      phone: string | null;
      email: string | null;
      website: string | null;
      logoUrl: string | null;
      headerImageUrl: string | null;
      documentFooterNote: string | null;
      defaultPaperFormat: 'A4' | 'OFICIO';
      legalEntityType: PyLegalEntityType;
      taxRegime: PyTaxRegime;
      economicActivityCode: string | null;
      economicActivityDesc: string | null;
      secondaryActivityCode: string | null;
      secondaryActivityDesc: string | null;
      pyDepartmentCode: number | null;
      pyDistrictName: string | null;
      pyCityName: string | null;
      legalRepresentativeName: string | null;
      legalRepresentativeDoc: string | null;
      accountantName: string | null;
      accountantRuc: string | null;
      accountantLicense: string | null;
      isWithholdingAgentIva: boolean;
      isWithholdingAgentIre: boolean;
      isSifenObligated: boolean;
      isRg90Obligated: boolean;
      syncToMod02: boolean;
    }>
  ): Promise<Mod01CompanyDto> {
    const updated = await this.withCompanyTx(ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM adm_companies WHERE company_id = $1 FOR UPDATE`,
        [ctx.companyId]
      );
      if (!curRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Sociedad no encontrada.');
      }
      const cur = mapCompanyRow(curRes.rows[0]);

      let nextTaxId: string | null =
        patch.taxId !== undefined ? (patch.taxId.trim() || null) : cur.taxId;
      let nextIsTaxReady = Boolean(cur.isTaxReady);
      if (cur.countryCode === 'PY' && patch.taxId !== undefined) {
        if (nextTaxId) {
          const rucCheck = validateParaguayRuc(nextTaxId);
          if (!rucCheck.valid) {
            throw new Mod01ApiError(
              422,
              'ADM_INVALID_PARAGUAY_RUC',
              rucCheck.error ?? 'RUC paraguayo inválido según algoritmo Módulo 11.'
            );
          }
          nextTaxId = rucCheck.formatted;
          nextIsTaxReady = true;
        } else {
          nextIsTaxReady = false;
        }
      }

      const nextEntityType = patch.legalEntityType ?? cur.legalEntityType;
      const nextTaxRegime = patch.taxRegime ?? cur.taxRegime;
      const regimeCheck = validateEntityTypeAndRegime(nextEntityType, nextTaxRegime);
      if (!regimeCheck.valid) {
        throw new Mod01ApiError(
          422,
          'ADM_INVALID_PY_TAX_REGIME',
          regimeCheck.error ?? 'Combinación inválida entre tipo societario y régimen tributario.'
        );
      }

      let nextAccountantRuc =
        patch.accountantRuc !== undefined ? patch.accountantRuc : cur.accountantRuc;
      if (nextAccountantRuc?.trim()) {
        const accCheck = validateParaguayRuc(nextAccountantRuc.trim());
        if (!accCheck.valid) {
          throw new Mod01ApiError(
            422,
            'ADM_INVALID_PARAGUAY_RUC',
            `RUC del contador inválido: ${accCheck.error ?? 'verifique Módulo 11.'}`
          );
        }
        nextAccountantRuc = accCheck.formatted;
      } else {
        nextAccountantRuc = null;
      }

      const nextPaperFormat =
        patch.defaultPaperFormat !== undefined
          ? String(patch.defaultPaperFormat).toUpperCase() === 'OFICIO'
            ? 'OFICIO'
            : 'A4'
          : cur.defaultPaperFormat;

      const upd = await client.query(
        `UPDATE adm_companies
         SET legal_name = $2,
             trade_name = $3,
             tax_id = $4,
             additional_tax_id = $5,
             address_street = $6,
             address_city = $7,
             address_state = $8,
             address_zip = $9,
             phone = $10,
             email = $11,
             website = $12,
             legal_entity_type = $13,
             tax_regime = $14,
             economic_activity_code = $15,
             economic_activity_desc = $16,
             secondary_activity_code = $17,
             secondary_activity_desc = $18,
             py_department_code = $19,
             py_district_name = $20,
             py_city_name = $21,
             legal_representative_name = $22,
             legal_representative_doc = $23,
             accountant_name = $24,
             accountant_ruc = $25,
             accountant_license = $26,
             is_withholding_agent_iva = $27,
             is_withholding_agent_ire = $28,
             is_sifen_obligated = $29,
             is_rg90_obligated = $30,
             is_tax_ready = $32,
             document_footer_note = $33,
             default_paper_format = $34,
             updated_at = NOW(),
             updated_by = $31,
             version = version + 1
         WHERE company_id = $1
         RETURNING *`,
        [
          ctx.companyId,
          patch.legalName?.trim() || cur.legalName,
          patch.tradeName !== undefined ? patch.tradeName : cur.tradeName,
          nextTaxId,
          patch.additionalTaxId !== undefined ? patch.additionalTaxId : cur.additionalTaxId,
          patch.addressStreet !== undefined ? patch.addressStreet : cur.addressStreet,
          patch.addressCity !== undefined ? patch.addressCity : cur.addressCity,
          patch.addressState !== undefined ? patch.addressState : cur.addressState,
          patch.addressZip !== undefined ? patch.addressZip : cur.addressZip,
          patch.phone !== undefined ? patch.phone : cur.phone,
          patch.email !== undefined ? patch.email : cur.email,
          patch.website !== undefined ? patch.website : cur.website,
          nextEntityType,
          nextTaxRegime,
          patch.economicActivityCode !== undefined
            ? patch.economicActivityCode
            : cur.economicActivityCode,
          patch.economicActivityDesc !== undefined
            ? patch.economicActivityDesc
            : cur.economicActivityDesc,
          patch.secondaryActivityCode !== undefined
            ? patch.secondaryActivityCode
            : cur.secondaryActivityCode,
          patch.secondaryActivityDesc !== undefined
            ? patch.secondaryActivityDesc
            : cur.secondaryActivityDesc,
          patch.pyDepartmentCode !== undefined ? patch.pyDepartmentCode : cur.pyDepartmentCode,
          patch.pyDistrictName !== undefined ? patch.pyDistrictName : cur.pyDistrictName,
          patch.pyCityName !== undefined ? patch.pyCityName : cur.pyCityName,
          patch.legalRepresentativeName !== undefined
            ? patch.legalRepresentativeName
            : cur.legalRepresentativeName,
          patch.legalRepresentativeDoc !== undefined
            ? patch.legalRepresentativeDoc
            : cur.legalRepresentativeDoc,
          patch.accountantName !== undefined ? patch.accountantName : cur.accountantName,
          nextAccountantRuc,
          patch.accountantLicense !== undefined ? patch.accountantLicense : cur.accountantLicense,
          patch.isWithholdingAgentIva !== undefined
            ? patch.isWithholdingAgentIva
            : cur.isWithholdingAgentIva,
          patch.isWithholdingAgentIre !== undefined
            ? patch.isWithholdingAgentIre
            : cur.isWithholdingAgentIre,
          patch.isSifenObligated !== undefined ? patch.isSifenObligated : cur.isSifenObligated,
          patch.isRg90Obligated !== undefined ? patch.isRg90Obligated : cur.isRg90Obligated,
          ctx.userId,
          nextIsTaxReady,
          patch.documentFooterNote !== undefined
            ? patch.documentFooterNote?.trim() || null
            : cur.documentFooterNote,
          nextPaperFormat,
        ]
      );
      return mapCompanyRow(upd.rows[0]);
    });

    await this.syncCompanyToMod02BestEffort({
      companyCode: updated.companyCode,
      legalName: updated.legalName,
      taxId: updated.taxId,
      isTaxReady: updated.isTaxReady,
      syncToMod02: patch.syncToMod02,
    });
    return updated;
  }

  async updateCompanyBrandingImage(
    ctx: Mod01Context,
    input: { slot: 'logo' | 'header'; imageDataUrl: string | null }
  ): Promise<Mod01CompanyDto> {
    if (input.imageDataUrl !== null) {
      const clean = input.imageDataUrl.trim();
      const allowed =
        /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(clean) ||
        /^https:\/\/.+/i.test(clean);
      if (!allowed) {
        throw new Mod01ApiError(
          422,
          'ADM_INVALID_BRANDING_IMAGE',
          'La imagen corporativa debe ser PNG, JPG o WebP válido.'
        );
      }
    }

    return this.withCompanyTx(ctx, async (client) => {
      const col = input.slot === 'header' ? 'header_image_url' : 'logo_url';
      const upd = await client.query(
        `UPDATE adm_companies
            SET ${col} = $2,
                updated_at = NOW(),
                updated_by = $3,
                version = version + 1
          WHERE company_id = $1
          RETURNING *`,
        [ctx.companyId, input.imageDataUrl, ctx.userId]
      );
      if (!upd.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Sociedad no encontrada.');
      }
      return mapCompanyRow(upd.rows[0]);
    });
  }

  // --------------------------------------------------------------------------
  // 1.1 Timbrados DNIT Paraguay (adm_py_timbrados)
  // --------------------------------------------------------------------------

  async listPyTimbrados(
    ctx: Mod01Context,
    filters?: { docTypeCode?: PyDocTypeCode; activeOnly?: boolean; asOfDateIso?: string }
  ): Promise<Mod01PyTimbradoDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const clauses = ['company_id = $1'];
      const params: unknown[] = [ctx.companyId];
      if (filters?.docTypeCode) {
        params.push(filters.docTypeCode);
        clauses.push(`doc_type_code = $${params.length}`);
      }
      if (filters?.activeOnly) {
        clauses.push('is_active = TRUE');
      }
      const res = await client.query(
        `SELECT * FROM adm_py_timbrados
         WHERE ${clauses.join(' AND ')}
         ORDER BY is_active DESC, valid_to DESC, timbrado_id DESC`,
        params
      );
      return res.rows.map((r) => mapPyTimbradoRow(r, filters?.asOfDateIso));
    });
  }

  async createPyTimbrado(
    ctx: Mod01Context,
    input: {
      branchId?: number | null;
      timbradoNumber: string;
      timbradoType?: PyTimbradoType;
      docTypeCode: PyDocTypeCode;
      establishmentCode: string;
      emissionPointCode: string;
      validFrom: string;
      validTo: string;
      numberFrom?: number;
      numberTo?: number;
      nextNumber?: number;
      cscId?: string | null;
      isContingency?: boolean;
      isActive?: boolean;
    }
  ): Promise<Mod01PyTimbradoDto> {
    const timbradoNumber = input.timbradoNumber.trim();
    const establishmentCode = input.establishmentCode.trim().padStart(3, '0');
    const emissionPointCode = input.emissionPointCode.trim().padStart(3, '0');
    if (!validateTimbradoNumber(timbradoNumber)) {
      throw new Mod01ApiError(
        422,
        'ADM_INVALID_TIMBRADO_NUMBER',
        'El número de timbrado DNIT debe tener exactamente 8 dígitos numéricos.'
      );
    }
    if (
      !validateEstablishmentOrPoint(establishmentCode) ||
      !validateEstablishmentOrPoint(emissionPointCode)
    ) {
      throw new Mod01ApiError(
        422,
        'ADM_INVALID_TIMBRADO_POINT',
        'Establecimiento y Punto de Expedición deben tener 3 dígitos (ej. 001 y 001).'
      );
    }
    const validFrom = input.validFrom.slice(0, 10);
    const validTo = input.validTo.slice(0, 10);
    if (!validFrom || !validTo || validTo < validFrom) {
      throw new Mod01ApiError(
        422,
        'ADM_INVALID_TIMBRADO_DATES',
        'La fecha de vencimiento del timbrado debe ser igual o posterior al inicio de vigencia.'
      );
    }
    const numberFrom = input.numberFrom ?? 1;
    const numberTo = input.numberTo ?? 9_999_999;
    const nextNumber = input.nextNumber ?? numberFrom;
    if (numberFrom < 1 || numberTo < numberFrom || nextNumber < numberFrom) {
      throw new Mod01ApiError(
        422,
        'ADM_INVALID_TIMBRADO_RANGE',
        'El rango autorizado y el próximo número deben ser correlativos válidos (>= 1).'
      );
    }

    return this.withCompanyTx(ctx, async (client) => {
      // RUC paraguayo válido obligatorio antes de registrar cualquier timbrado DNIT
      const compRes = await client.query<{ tax_id: string | null; country_code: string }>(
        `SELECT tax_id, country_code FROM adm_companies WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const compTaxId = compRes.rows[0]?.tax_id ? String(compRes.rows[0].tax_id).trim() : '';
      const compCountry = String(compRes.rows[0]?.country_code ?? 'PY').toUpperCase();
      if (!compTaxId || (compCountry === 'PY' && !validateParaguayRuc(compTaxId).valid)) {
        throw new Mod01ApiError(
          422,
          'ADM_RUC_REQUIRED_FOR_TIMBRADO',
          'Para registrar un timbrado DNIT debés completar primero un RUC paraguayo válido (Módulo 11) en los datos de la empresa.'
        );
      }

      try {
        const res = await client.query(
          `INSERT INTO adm_py_timbrados (
             company_id, branch_id, timbrado_number, timbrado_type, doc_type_code,
             establishment_code, emission_point_code, valid_from, valid_to,
             number_from, number_to, next_number, csc_id, is_contingency, is_active,
             created_by, updated_by
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8::DATE, $9::DATE,
             $10, $11, $12, $13, $14, $15,
             $16, $16
           ) RETURNING *`,
          [
            ctx.companyId,
            input.branchId ?? null,
            timbradoNumber,
            input.timbradoType ?? 'ELECTRONICO_SIFEN',
            input.docTypeCode,
            establishmentCode,
            emissionPointCode,
            validFrom,
            validTo,
            numberFrom,
            numberTo,
            nextNumber,
            input.cscId?.trim() || null,
            Boolean(input.isContingency),
            input.isActive !== undefined ? Boolean(input.isActive) : true,
            ctx.userId,
          ]
        );
        return mapPyTimbradoRow(res.rows[0]);
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr?.code === '23505') {
          throw new Mod01ApiError(
            409,
            'ADM_DUPLICATE_TIMBRADO',
            `Ya existe el timbrado ${timbradoNumber} para ${input.docTypeCode} en ${establishmentCode}-${emissionPointCode}.`
          );
        }
        throw err;
      }
    });
  }

  async updatePyTimbrado(
    ctx: Mod01Context,
    timbradoId: number,
    patch: Partial<{
      isActive: boolean;
      validTo: string;
      numberTo: number;
      cscId: string | null;
      isContingency: boolean;
    }>
  ): Promise<Mod01PyTimbradoDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM adm_py_timbrados WHERE company_id = $1 AND timbrado_id = $2 FOR UPDATE`,
        [ctx.companyId, timbradoId]
      );
      if (!curRes.rows.length) {
        throw new Mod01ApiError(404, 'TIMBRADO_NOT_FOUND', `Timbrado #${timbradoId} no encontrado.`);
      }
      const cur = curRes.rows[0];
      const nextValidTo = patch.validTo ? patch.validTo.slice(0, 10) : isoDateOnly(cur.valid_to);
      const curValidFrom = isoDateOnly(cur.valid_from);
      if (nextValidTo < curValidFrom) {
        throw new Mod01ApiError(
          422,
          'ADM_INVALID_TIMBRADO_DATES',
          'La fecha de vencimiento no puede ser anterior al inicio de vigencia.'
        );
      }
      const nextNumberTo = patch.numberTo ?? Number(cur.number_to);
      if (nextNumberTo < Number(cur.number_from)) {
        throw new Mod01ApiError(
          422,
          'ADM_INVALID_TIMBRADO_RANGE',
          'El límite superior del rango no puede ser inferior al número inicial.'
        );
      }
      const upd = await client.query(
        `UPDATE adm_py_timbrados
         SET is_active = $3,
             valid_to = $4::DATE,
             number_to = $5,
             csc_id = $6,
             is_contingency = $7,
             updated_at = NOW(),
             updated_by = $8
         WHERE company_id = $1 AND timbrado_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          timbradoId,
          patch.isActive !== undefined ? patch.isActive : Boolean(cur.is_active),
          nextValidTo,
          nextNumberTo,
          patch.cscId !== undefined ? patch.cscId : (cur.csc_id ? String(cur.csc_id) : null),
          patch.isContingency !== undefined ? patch.isContingency : Boolean(cur.is_contingency),
          ctx.userId,
        ]
      );
      return mapPyTimbradoRow(upd.rows[0]);
    });
  }

  async allocateNextTimbradoNumber(
    ctx: Mod01Context,
    input: {
      docTypeCode: PyDocTypeCode;
      establishmentCode: string;
      emissionPointCode: string;
      asOfDateIso?: string;
      timbradoId?: number;
    }
  ): Promise<{
    timbradoId: number;
    timbradoNumber: string;
    formattedNumber: string;
    sequenceNumber: number;
    remainingNumbers: number;
    warningMessage: string | null;
  }> {
    const est = input.establishmentCode.trim().padStart(3, '0');
    const pun = input.emissionPointCode.trim().padStart(3, '0');
    const asOf = (input.asOfDateIso ?? new Date().toISOString().slice(0, 10)).slice(0, 10);

    return this.withCompanyTx(ctx, async (client) => {
      const sel = input.timbradoId
        ? await client.query(
            `SELECT * FROM adm_py_timbrados
             WHERE company_id = $1 AND timbrado_id = $2
             FOR UPDATE`,
            [ctx.companyId, input.timbradoId]
          )
        : await client.query(
            `SELECT * FROM adm_py_timbrados
             WHERE company_id = $1
               AND doc_type_code = $2
               AND establishment_code = $3
               AND emission_point_code = $4
               AND is_active = TRUE
             ORDER BY valid_to DESC, timbrado_id DESC
             LIMIT 1
             FOR UPDATE`,
            [ctx.companyId, input.docTypeCode, est, pun]
          );

      if (!sel.rows.length) {
        throw new Mod01ApiError(
          404,
          'TIMBRADO_NOT_FOUND',
          `No existe un timbrado activo para ${input.docTypeCode} en ${est}-${pun}.`
        );
      }

      const row = sel.rows[0];
      const validFrom = isoDateOnly(row.valid_from);
      const validTo = isoDateOnly(row.valid_to);
      const nextNum = Number(row.next_number);
      const numberTo = Number(row.number_to);

      if (!Boolean(row.is_active)) {
        throw new Mod01ApiError(
          422,
          'TIMBRADO_INACTIVE',
          `El timbrado ${String(row.timbrado_number).trim()} se encuentra inactivo.`
        );
      }
      if (asOf > validTo || asOf < validFrom) {
        throw new Mod01ApiError(
          422,
          'TIMBRADO_EXPIRED',
          `Timbrado ${String(row.timbrado_number).trim()} fuera de vigencia (${validFrom} al ${validTo}) para fecha ${asOf}.`
        );
      }
      if (nextNum > numberTo) {
        throw new Mod01ApiError(
          422,
          'TIMBRADO_EXHAUSTED',
          `Timbrado ${String(row.timbrado_number).trim()} agotó su rango autorizado hasta ${numberTo}.`
        );
      }

      await client.query(
        `UPDATE adm_py_timbrados
         SET next_number = next_number + 1,
             updated_at = NOW(),
             updated_by = $3
         WHERE company_id = $1 AND timbrado_id = $2`,
        [ctx.companyId, Number(row.timbrado_id), ctx.userId]
      );

      const postHealth = evaluateTimbradoHealth(
        {
          validFrom,
          validTo,
          numberTo,
          nextNumber: nextNum + 1,
          isActive: true,
        },
        asOf
      );

      return {
        timbradoId: Number(row.timbrado_id),
        timbradoNumber: String(row.timbrado_number).trim(),
        formattedNumber: `${String(row.establishment_code).trim()}-${String(row.emission_point_code).trim()}-${String(nextNum).padStart(7, '0')}`,
        sequenceNumber: nextNum,
        remainingNumbers: postHealth.remainingNumbers,
        warningMessage: postHealth.warningMessage,
      };
    });
  }

  /**
   * Actualiza parametrizaciones generales validando matriz estricta de bloqueo post-primera transacción (§3.1).
   */
  async updateCompanySettings(
    ctx: Mod01Context,
    patch: Partial<Mod01CompanySettingsDto>
  ): Promise<Mod01CompanySettingsDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const compRes = await client.query(
        `SELECT has_posted_transactions FROM adm_companies WHERE company_id = $1 FOR UPDATE`,
        [ctx.companyId]
      );
      if (!compRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Sociedad no encontrada.');
      }
      const hasPosted = Boolean(compRes.rows[0].has_posted_transactions);
      const setRes = await client.query(
        `SELECT * FROM adm_company_settings WHERE company_id = $1 FOR UPDATE`,
        [ctx.companyId]
      );
      const current = mapCompanySettingsRow(setRes.rows[0]);

      if (hasPosted) {
        for (const key of POST_TRANSACTION_LOCKED_SETTING_KEYS) {
          if (patch[key] !== undefined && patch[key] !== current[key]) {
            throw new Mod01ApiError(
              409,
              'ADM_SETTING_LOCKED_AFTER_POSTING',
              `El parámetro estructural '${String(key)}' es inmutable tras la primera transacción contabilizada.`
            );
          }
        }
        if (
          patch.isMultiBranchEnabled !== undefined &&
          current.isMultiBranchEnabled === true &&
          patch.isMultiBranchEnabled === false
        ) {
          throw new Mod01ApiError(
            409,
            'ADM_SETTING_LOCKED_AFTER_POSTING',
            'No es posible desactivar Multi-Sucursal una vez contabilizadas transacciones.'
          );
        }
      }

      const merged = { ...current, ...patch };
      const updRes = await client.query(
        `UPDATE adm_company_settings
         SET local_currency = $2,
             system_currency = $3,
             default_account_currency = $4,
             exchange_rate_display_mode = $5,
             use_perpetual_inventory = $6,
             manage_cost_per_warehouse = $7,
             default_valuation_method = $8,
             gl_determination_mode = $9,
             use_segmentation_accounts = $10,
             is_multi_branch_enabled = $11,
             enable_fixed_assets = $12,
             enable_extended_tax_reporting = $13,
             enable_separate_net_gross_price = $14,
             decimals_amounts = $15,
             decimals_prices = $16,
             decimals_rates = $17,
             decimals_quantities = $18,
             decimals_percentages = $19,
             rounding_method = $20,
             rounding_tie_breaker = $21,
             check_credit_limit = $22,
             check_commitment_limit = $23,
             credit_limit_trigger_docs = $24,
             allow_negative_stock = $25,
             block_neg_stock_by_warehouse = $26,
             effective_price_mode = $27,
             enable_approval_process = $28,
             enable_approval_in_di_api = $29,
             enable_data_ownership = $30,
             data_ownership_mode = $31,
             enable_personal_data_protection = $32,
             block_posting_if_rate_missing = $33,
             max_days_for_cancelling_docs = $34,
             updated_at = NOW(),
             updated_by = $35,
             version = version + 1
         WHERE company_id = $1
         RETURNING *`,
        [
          ctx.companyId,
          merged.localCurrency,
          merged.systemCurrency,
          merged.defaultAccountCurrency,
          merged.exchangeRateDisplayMode,
          merged.usePerpetualInventory,
          merged.manageCostPerWarehouse,
          merged.defaultValuationMethod,
          merged.glDeterminationMode,
          merged.useSegmentationAccounts,
          merged.isMultiBranchEnabled,
          merged.enableFixedAssets,
          merged.enableExtendedTaxReporting,
          merged.enableSeparateNetGrossPrice,
          merged.decimalsAmounts,
          merged.decimalsPrices,
          merged.decimalsRates,
          merged.decimalsQuantities,
          merged.decimalsPercentages,
          merged.roundingMethod,
          merged.roundingTieBreaker,
          merged.checkCreditLimit,
          merged.checkCommitmentLimit,
          merged.creditLimitTriggerDocs,
          merged.allowNegativeStock,
          merged.blockNegStockByWarehouse,
          merged.effectivePriceMode,
          merged.enableApprovalProcess,
          merged.enableApprovalInDiApi,
          merged.enableDataOwnership,
          merged.dataOwnershipMode,
          merged.enablePersonalDataProtection,
          merged.blockPostingIfRateMissing,
          merged.maxDaysForCancellingDocs,
          ctx.userId,
        ]
      );
      return mapCompanySettingsRow(updRes.rows[0]);
    });
  }

  // --------------------------------------------------------------------------
  // 2. Sucursales y Activación Tardía Multi-Branch (§3.6)
  // --------------------------------------------------------------------------

  async listBranches(ctx: Mod01Context): Promise<Mod01BranchDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_branches WHERE company_id = $1 ORDER BY is_main_branch DESC, branch_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        branchId: Number(r.branch_id),
        companyId: Number(r.company_id),
        branchCode: String(r.branch_code),
        name: String(r.name),
        isMainBranch: Boolean(r.is_main_branch),
        isActive: Boolean(r.is_active),
        taxIdOverride: r.tax_id_override ? String(r.tax_id_override) : null,
        addressCity: r.address_city ? String(r.address_city) : null,
        addressCountry: r.address_country ? String(r.address_country) : null,
        version: Number(r.version),
      }));
    });
  }

  async createBranch(
    ctx: Mod01Context,
    input: {
      branchCode: string;
      name: string;
      isMainBranch?: boolean;
      taxIdOverride?: string;
      addressCity?: string;
      addressCountry?: string;
    }
  ): Promise<Mod01BranchDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_branches (
           company_id, branch_code, name, is_main_branch, tax_id_override,
           address_city, address_country, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         RETURNING *`,
        [
          ctx.companyId,
          input.branchCode.trim().toUpperCase(),
          input.name.trim(),
          input.isMainBranch ?? false,
          input.taxIdOverride ?? null,
          input.addressCity ?? null,
          input.addressCountry ?? null,
          ctx.userId,
        ]
      );
      const r = res.rows[0];
      return {
        branchId: Number(r.branch_id),
        companyId: Number(r.company_id),
        branchCode: String(r.branch_code),
        name: String(r.name),
        isMainBranch: Boolean(r.is_main_branch),
        isActive: Boolean(r.is_active),
        taxIdOverride: r.tax_id_override ? String(r.tax_id_override) : null,
        addressCity: r.address_city ? String(r.address_city) : null,
        addressCountry: r.address_country ? String(r.address_country) : null,
        version: Number(r.version),
      };
    });
  }

  /**
   * Asistente transaccional de activación tardía de Multi-Sucursal (§3.6).
   */
  async activateMultiBranchLate(
    ctx: Mod01Context,
    mainBranchName = 'Casa Matriz Principal'
  ): Promise<{
    mainBranchId: number;
    updatedWarehouses: number;
    updatedSeries: number;
    updatedDocuments: number;
    grantedUsers: number;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      let mainRes = await client.query(
        `SELECT branch_id FROM adm_branches WHERE company_id = $1 AND is_main_branch = TRUE LIMIT 1`,
        [ctx.companyId]
      );
      let mainBranchId: number;
      if (mainRes.rows.length) {
        mainBranchId = Number(mainRes.rows[0].branch_id);
      } else {
        mainRes = await client.query(
          `INSERT INTO adm_branches (
             company_id, branch_code, name, is_main_branch, is_active, created_by, updated_by
           ) VALUES ($1, 'MAIN', $2, TRUE, TRUE, $3, $3)
           RETURNING branch_id`,
          [ctx.companyId, mainBranchName, ctx.userId]
        );
        mainBranchId = Number(mainRes.rows[0].branch_id);
      }

      await client.query(
        `UPDATE adm_company_settings
         SET is_multi_branch_enabled = TRUE, updated_at = NOW(), updated_by = $2, version = version + 1
         WHERE company_id = $1`,
        [ctx.companyId, ctx.userId]
      );

      const whRes = await client.query(
        `UPDATE inv_warehouses SET branch_id = $2 WHERE company_id = $1 AND branch_id IS NULL`,
        [ctx.companyId, mainBranchId]
      );
      const serRes = await client.query(
        `UPDATE adm_document_series SET branch_id = $2 WHERE company_id = $1 AND branch_id IS NULL`,
        [ctx.companyId, mainBranchId]
      );
      const docRes = await client.query(
        `UPDATE mkt_doc_snapshots SET branch_id = $2 WHERE company_id = $1 AND branch_id IS NULL`,
        [ctx.companyId, mainBranchId]
      );
      const usrRes = await client.query(
        `INSERT INTO adm_user_branches (company_id, user_id, branch_id, is_default)
         SELECT $1, user_id, $2, TRUE FROM adm_users WHERE company_id = $1
         ON CONFLICT (company_id, user_id, branch_id) DO NOTHING`,
        [ctx.companyId, mainBranchId]
      );

      return {
        mainBranchId,
        updatedWarehouses: whRes.rowCount ?? 0,
        updatedSeries: serRes.rowCount ?? 0,
        updatedDocuments: docRes.rowCount ?? 0,
        grantedUsers: usrRes.rowCount ?? 0,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 3. Períodos Contables, Generación Fiscal y Control (§3.2, Gate 01 Test 1)
  // --------------------------------------------------------------------------

  async listPostingPeriods(ctx: Mod01Context): Promise<Mod01PostingPeriodDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_posting_periods WHERE company_id = $1 ORDER BY posting_date_from ASC`,
        [ctx.companyId]
      );
      return res.rows.map(mapPeriodRow);
    });
  }

  async createPostingPeriod(
    ctx: Mod01Context,
    input: {
      periodCode: string;
      periodName: string;
      fiscalYear: number;
      periodCategory?: string;
      subperiodType: 'YEAR' | 'QUARTER' | 'MONTH' | 'DAYS';
      subperiodNum: number;
      periodIndId?: number;
      postingDateFrom: string;
      postingDateTo: string;
      dueDateFrom?: string;
      dueDateTo?: string;
      taxDateFrom?: string;
      taxDateTo?: string;
      periodStatus?: PeriodStatus;
    }
  ): Promise<Mod01PostingPeriodDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const overlap = await client.query(
        `SELECT period_code FROM adm_posting_periods
         WHERE company_id = $1
           AND posting_date_from <= $3::DATE
           AND posting_date_to >= $2::DATE
         LIMIT 1`,
        [ctx.companyId, input.postingDateFrom, input.postingDateTo]
      );
      if (overlap.rows.length) {
        throw new Mod01ApiError(
          409,
          'ADM_PERIOD_OVERLAP',
          `El rango de fechas se solapa con el período existente '${overlap.rows[0].period_code}'.`
        );
      }

      const indId =
        input.periodIndId ?? (await this.resolveDefaultPeriodIndicator(client, ctx.companyId));

      const ins = await client.query(
        `INSERT INTO adm_posting_periods (
           company_id, period_code, period_name, fiscal_year, period_category,
           subperiod_type, subperiod_num, period_ind_id,
           posting_date_from, posting_date_to, due_date_from, due_date_to,
           tax_date_from, tax_date_to, period_status, created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8,
           $9::DATE, $10::DATE, $11::DATE, $12::DATE,
           $13::DATE, $14::DATE, $15, $16, $16
         ) RETURNING *`,
        [
          ctx.companyId,
          input.periodCode.trim(),
          input.periodName.trim(),
          input.fiscalYear,
          input.periodCategory ?? `FY-${input.fiscalYear}`,
          input.subperiodType,
          input.subperiodNum,
          indId,
          input.postingDateFrom,
          input.postingDateTo,
          input.dueDateFrom ?? input.postingDateFrom,
          input.dueDateTo ?? input.postingDateTo,
          input.taxDateFrom ?? input.postingDateFrom,
          input.taxDateTo ?? input.postingDateTo,
          input.periodStatus ?? 'UNLOCKED',
          ctx.userId,
        ]
      );
      return mapPeriodRow(ins.rows[0]);
    });
  }

  async generateFiscalYear(
    ctx: Mod01Context,
    input: {
      fiscalYear: number;
      subperiodType: 'YEAR' | 'QUARTER' | 'MONTH';
      periodIndId?: number;
    }
  ): Promise<Mod01PostingPeriodDto[]> {
    const periods: Array<{
      code: string;
      name: string;
      num: number;
      from: string;
      to: string;
    }> = [];

    const y = input.fiscalYear;
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const lastDay = (yr: number, monthIdx1To12: number) =>
      new Date(Date.UTC(yr, monthIdx1To12, 0)).getUTCDate();

    if (input.subperiodType === 'YEAR') {
      periods.push({
        code: `${y}-01`,
        name: `Ejercicio ${y}`,
        num: 1,
        from: `${y}-01-01`,
        to: `${y}-12-31`,
      });
    } else if (input.subperiodType === 'QUARTER') {
      for (let q = 1; q <= 4; q++) {
        const startM = (q - 1) * 3 + 1;
        const endM = q * 3;
        periods.push({
          code: `${y}-Q${q}`,
          name: `${y} Trimestre ${q}`,
          num: q,
          from: `${y}-${pad2(startM)}-01`,
          to: `${y}-${pad2(endM)}-${pad2(lastDay(y, endM))}`,
        });
      }
    } else {
      for (let m = 1; m <= 12; m++) {
        periods.push({
          code: `${y}-${pad2(m)}`,
          name: `${y} Mes ${pad2(m)}`,
          num: m,
          from: `${y}-${pad2(m)}-01`,
          to: `${y}-${pad2(m)}-${pad2(lastDay(y, m))}`,
        });
      }
    }

    return this.withCompanyTx(ctx, async (client) => {
      const indId =
        input.periodIndId ?? (await this.resolveDefaultPeriodIndicator(client, ctx.companyId));
      const created: Mod01PostingPeriodDto[] = [];
      for (const p of periods) {
        const overlap = await client.query(
          `SELECT period_code FROM adm_posting_periods
           WHERE company_id = $1 AND posting_date_from <= $3::DATE AND posting_date_to >= $2::DATE
           LIMIT 1`,
          [ctx.companyId, p.from, p.to]
        );
        if (overlap.rows.length) {
          throw new Mod01ApiError(
            409,
            'ADM_PERIOD_OVERLAP',
            `No se puede generar ${p.code}: se solapa con '${overlap.rows[0].period_code}'.`
          );
        }
        const ins = await client.query(
          `INSERT INTO adm_posting_periods (
             company_id, period_code, period_name, fiscal_year, period_category,
             subperiod_type, subperiod_num, period_ind_id,
             posting_date_from, posting_date_to, due_date_from, due_date_to,
             tax_date_from, tax_date_to, period_status, created_by, updated_by
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8,
             $9::DATE, $10::DATE, $9::DATE, $10::DATE,
             $9::DATE, $10::DATE, 'UNLOCKED', $11, $11
           ) RETURNING *`,
          [
            ctx.companyId,
            p.code,
            p.name,
            y,
            `FY-${y}`,
            input.subperiodType,
            p.num,
            indId,
            p.from,
            p.to,
            ctx.userId,
          ]
        );
        created.push(mapPeriodRow(ins.rows[0]));
      }
      return created;
    });
  }

  async updatePeriodStatus(
    ctx: Mod01Context,
    periodId: number,
    periodStatus: PeriodStatus
  ): Promise<Mod01PostingPeriodDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const upd = await client.query(
        `UPDATE adm_posting_periods
         SET period_status = $3, updated_at = NOW(), updated_by = $4, version = version + 1
         WHERE company_id = $1 AND period_id = $2
         RETURNING *`,
        [ctx.companyId, periodId, periodStatus, ctx.userId]
      );
      if (!upd.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Período contable no encontrado.');
      }
      return mapPeriodRow(upd.rows[0]);
    });
  }

  /**
   * Valida estado de período contable antes de contabilizar cualquier documento (§3.2).
   */
  async validatePostingPeriod(
    ctx: Mod01Context,
    input: { postingDate: string; objType: number; actorUserId?: number }
  ): Promise<Mod01PostingPeriodDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_posting_periods
         WHERE company_id = $1 AND $2::DATE BETWEEN posting_date_from AND posting_date_to
         LIMIT 1`,
        [ctx.companyId, input.postingDate]
      );
      if (!res.rows.length) {
        throw new Mod01ApiError(
          400,
          'ADM_PERIOD_NOT_FOUND',
          `No existe período contable abierto para la fecha ${input.postingDate}.`
        );
      }
      const period = mapPeriodRow(res.rows[0]);
      if (period.periodStatus === 'LOCKED') {
        throw new Mod01ApiError(
          403,
          'ADM_PERIOD_STATUS_LOCKED',
          `El período '${period.periodCode}' está BLOQUEADO; ningún usuario puede contabilizar en este rango.`
        );
      }
      const salesDocTypes = new Set([13, 14, 15, 16, 203]);
      if (
        period.periodStatus === 'UNLOCKED_EXCEPT_SALES' &&
        salesDocTypes.has(input.objType)
      ) {
        throw new Mod01ApiError(
          403,
          'ADM_PERIOD_SALES_BLOCKED',
          `El período '${period.periodCode}' está en estado UNLOCKED_EXCEPT_SALES: las ventas (ObjType ${input.objType}) están bloqueadas.`
        );
      }
      if (period.periodStatus === 'CLOSING_PERIOD') {
        const checkUserId = input.actorUserId ?? ctx.userId;
        const perm = await this.checkUserEffectivePermissionInTx(
          client,
          ctx.companyId,
          checkUserId,
          'ADM.PERIOD.POST_CLOSING_PERIOD'
        );
        if (perm !== 'FULL') {
          throw new Mod01ApiError(
            403,
            'ADM_PERIOD_CLOSING_NO_PERM',
            `El período '${period.periodCode}' está en CLOSING_PERIOD y requiere permiso explícito ADM.PERIOD.POST_CLOSING_PERIOD.`
          );
        }
      }
      return period;
    });
  }

  private async resolveDefaultPeriodIndicator(
    client: PoolClient,
    companyId: number
  ): Promise<number> {
    const existing = await client.query(
      `SELECT period_ind_id FROM adm_period_indicators WHERE company_id = $1 ORDER BY period_ind_id ASC LIMIT 1`,
      [companyId]
    );
    if (existing.rows.length) return Number(existing.rows[0].period_ind_id);
    const created = await client.query(
      `INSERT INTO adm_period_indicators (company_id, code, description)
       VALUES ($1, 'DEFAULT', 'Indicador Principal') RETURNING period_ind_id`,
      [companyId]
    );
    return Number(created.rows[0].period_ind_id);
  }

  // --------------------------------------------------------------------------
  // 4. Series de Numeración y Parametrizaciones de Documento
  // --------------------------------------------------------------------------

  async listDocumentSeries(ctx: Mod01Context): Promise<Mod01DocumentSeriesDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_document_series WHERE company_id = $1 ORDER BY obj_type ASC, series_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        seriesId: Number(r.series_id),
        companyId: Number(r.company_id),
        objType: Number(r.obj_type),
        docSubtype: String(r.doc_subtype),
        seriesName: String(r.series_name),
        prefix: String(r.prefix ?? ''),
        suffix: String(r.suffix ?? ''),
        initialNum: Number(r.initial_num),
        nextNum: Number(r.next_num),
        lastNum: r.last_num !== null ? Number(r.last_num) : null,
        branchId: r.branch_id !== null ? Number(r.branch_id) : null,
        periodIndId: Number(r.period_ind_id),
        isManual: Boolean(r.is_manual),
        isLocked: Boolean(r.is_locked),
        isDigital: Boolean(r.is_digital),
        version: Number(r.version),
      }));
    });
  }

  async createDocumentSeries(
    ctx: Mod01Context,
    input: {
      objType: number;
      docSubtype?: string;
      seriesName: string;
      prefix?: string;
      suffix?: string;
      initialNum: number;
      lastNum?: number;
      branchId?: number | null;
      periodIndId?: number;
      isManual?: boolean;
      isDigital?: boolean;
    }
  ): Promise<Mod01DocumentSeriesDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const indId =
        input.periodIndId ?? (await this.resolveDefaultPeriodIndicator(client, ctx.companyId));
      const res = await client.query(
        `INSERT INTO adm_document_series (
           company_id, obj_type, doc_subtype, series_name, prefix, suffix,
           initial_num, next_num, last_num, branch_id, period_ind_id, is_manual, is_digital
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          ctx.companyId,
          input.objType,
          input.docSubtype ?? 'DEFAULT',
          input.seriesName.trim(),
          input.prefix ?? '',
          input.suffix ?? '',
          input.initialNum,
          input.lastNum ?? null,
          input.branchId ?? null,
          indId,
          input.isManual ?? false,
          input.isDigital ?? false,
        ]
      );
      const r = res.rows[0];
      return {
        seriesId: Number(r.series_id),
        companyId: Number(r.company_id),
        objType: Number(r.obj_type),
        docSubtype: String(r.doc_subtype),
        seriesName: String(r.series_name),
        prefix: String(r.prefix ?? ''),
        suffix: String(r.suffix ?? ''),
        initialNum: Number(r.initial_num),
        nextNum: Number(r.next_num),
        lastNum: r.last_num !== null ? Number(r.last_num) : null,
        branchId: r.branch_id !== null ? Number(r.branch_id) : null,
        periodIndId: Number(r.period_ind_id),
        isManual: Boolean(r.is_manual),
        isLocked: Boolean(r.is_locked),
        isDigital: Boolean(r.is_digital),
        version: Number(r.version),
      };
    });
  }

  async upsertDocumentSettings(
    ctx: Mod01Context,
    objType: number,
    patch: {
      calcGrossProfit?: boolean;
      grossProfitBasePriceSource?:
        | 'ITEM_COST'
        | 'LAST_PURCHASE_PRICE'
        | 'LAST_EVALUATED_PRICE'
        | 'PRICE_LIST';
      grossProfitFormula?: 'SALES_PRICE' | 'BASE_PRICE';
      minInventoryResponse?: 'BLOCK' | 'WARN' | 'IGNORE';
      allowChangeAfterPrint?: boolean;
      autoCreatePickList?: boolean;
      splitPoByWarehouse?: boolean;
      allowPartialDelivery?: boolean;
      autoReopenOrderOnReturn?: boolean;
      defaultJournalRemarkTpl?: string | null;
      edocumentEnabled?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_document_settings (
           company_id, obj_type, calc_gross_profit, gross_profit_base_price_source,
           gross_profit_formula, min_inventory_response, allow_change_after_print,
           auto_create_pick_list, split_po_by_warehouse, allow_partial_delivery,
           auto_reopen_order_on_return, default_journal_remark_tpl, edocument_enabled, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         ON CONFLICT (company_id, obj_type) DO UPDATE SET
           calc_gross_profit = EXCLUDED.calc_gross_profit,
           gross_profit_base_price_source = EXCLUDED.gross_profit_base_price_source,
           gross_profit_formula = EXCLUDED.gross_profit_formula,
           min_inventory_response = EXCLUDED.min_inventory_response,
           allow_change_after_print = EXCLUDED.allow_change_after_print,
           auto_create_pick_list = EXCLUDED.auto_create_pick_list,
           split_po_by_warehouse = EXCLUDED.split_po_by_warehouse,
           allow_partial_delivery = EXCLUDED.allow_partial_delivery,
           auto_reopen_order_on_return = EXCLUDED.auto_reopen_order_on_return,
           default_journal_remark_tpl = EXCLUDED.default_journal_remark_tpl,
           edocument_enabled = EXCLUDED.edocument_enabled,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by
         RETURNING *`,
        [
          ctx.companyId,
          objType,
          patch.calcGrossProfit ?? true,
          patch.grossProfitBasePriceSource ?? 'ITEM_COST',
          patch.grossProfitFormula ?? 'SALES_PRICE',
          patch.minInventoryResponse ?? 'WARN',
          patch.allowChangeAfterPrint ?? false,
          patch.autoCreatePickList ?? false,
          patch.splitPoByWarehouse ?? false,
          patch.allowPartialDelivery ?? true,
          patch.autoReopenOrderOnReturn ?? true,
          patch.defaultJournalRemarkTpl ?? null,
          patch.edocumentEnabled ?? false,
          ctx.userId,
        ]
      );
      return res.rows[0];
    });
  }

  async listDocumentSettings(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_document_settings WHERE company_id = $1 ORDER BY obj_type ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  // --------------------------------------------------------------------------
  // 5. Usuarios, Grupos, Autorizaciones RBAC y Propiedad de Datos (§3.5, §7 Test 7)
  // --------------------------------------------------------------------------

  async listUsers(ctx: Mod01Context): Promise<Mod01UserDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_users WHERE company_id = $1 ORDER BY user_id ASC`,
        [ctx.companyId]
      );
      return res.rows.map(mapUserRow);
    });
  }

  async createUser(
    ctx: Mod01Context,
    input: {
      userCode: string;
      fullName: string;
      email: string;
      isSuperuser?: boolean;
      licenseType?: LicenseType;
      roleCode?: import('./erp-rbac-domain').ErpRoleCode;
      dataScope?: import('./erp-rbac-domain').ErpDataScope;
      allowedBranchIds?: number[];
      allowedPosRegisters?: string[];
      departmentId?: number | null;
      managerUserId?: number | null;
      defaultBranchId?: number | null;
      branchIds?: number[];
      maxDiscountSalesPct?: string;
      maxDiscountPurchPct?: string;
      maxCashAmtLc?: string;
    }
  ): Promise<Mod01UserDto> {
    const resolvedRole =
      input.roleCode ?? (input.isSuperuser ? 'OWNER_ADMIN' : 'SALES_REP');
    const resolvedScope =
      input.dataScope ?? (resolvedRole === 'OWNER_ADMIN' || resolvedRole === 'GENERAL_MANAGER' || resolvedRole === 'EXTERNAL_ACCOUNTANT' ? 'COMPANY' : resolvedRole === 'SALES_REP' ? 'OWN' : 'BRANCH');
    const resolvedIsSuper = input.isSuperuser ?? resolvedRole === 'OWNER_ADMIN';
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_users (
           company_id, user_code, full_name, email, is_superuser, license_type,
           role_code, is_primary_owner, data_scope, allowed_branch_ids, allowed_pos_registers,
           session_epoch, membership_status,
           department_id, manager_user_id, default_branch_id,
           max_discount_sales_pct, max_discount_purch_pct, max_cash_amt_lc,
           created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8, $9, $10, 1, 'ACTIVE', $11, $12, $13, $14, $15, $16, $17, $17)
         RETURNING *`,
        [
          ctx.companyId,
          input.userCode.trim(),
          input.fullName.trim(),
          input.email.trim().toLowerCase(),
          resolvedIsSuper,
          input.licenseType ?? 'PROFESSIONAL',
          resolvedRole,
          resolvedScope,
          input.allowedBranchIds ?? [],
          (input.allowedPosRegisters ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean),
          input.departmentId ?? null,
          input.managerUserId ?? null,
          input.defaultBranchId ?? null,
          input.maxDiscountSalesPct ?? null,
          input.maxDiscountPurchPct ?? null,
          input.maxCashAmtLc ?? null,
          ctx.userId,
        ]
      );
      const user = mapUserRow(res.rows[0]);
      const branches = input.branchIds?.length
        ? input.branchIds
        : input.defaultBranchId
        ? [input.defaultBranchId]
        : [];
      for (const bid of branches) {
        await client.query(
          `INSERT INTO adm_user_branches (company_id, user_id, branch_id, is_default)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (company_id, user_id, branch_id) DO NOTHING`,
          [ctx.companyId, user.userId, bid, bid === input.defaultBranchId]
        );
      }
      return user;
    });
  }

  /**
   * Impide desactivar, bloquear o quitar privilegios al último Superusuario activo de la sociedad.
   */
  async updateUserPrivileges(
    ctx: Mod01Context,
    targetUserId: number,
    patch: { isSuperuser?: boolean; isActive?: boolean; isLocked?: boolean }
  ): Promise<Mod01UserDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM adm_users WHERE company_id = $1 AND user_id = $2 FOR UPDATE`,
        [ctx.companyId, targetUserId]
      );
      if (!curRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Usuario no encontrado.');
      }
      const cur = mapUserRow(curRes.rows[0]);
      const nextSuper = patch.isSuperuser ?? cur.isSuperuser;
      const nextActive = patch.isActive ?? cur.isActive;
      const nextLocked = patch.isLocked ?? cur.isLocked;

      const wasEligibleSuper = cur.isSuperuser && cur.isActive && !cur.isLocked;
      const remainsEligibleSuper = nextSuper && nextActive && !nextLocked;

      if (wasEligibleSuper && !remainsEligibleSuper) {
        const cntRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM adm_users
           WHERE company_id = $1 AND user_id <> $2
             AND is_superuser = TRUE AND is_active = TRUE AND is_locked = FALSE`,
          [ctx.companyId, targetUserId]
        );
        if (Number(cntRes.rows[0].cnt) === 0) {
          throw new Mod01ApiError(
            409,
            'ADM_LAST_SUPERUSER_PROTECTED',
            'Operación bloqueada: no se puede desactivar ni revocar al último Superusuario activo.'
          );
        }
      }

      try {
        const upd = await client.query(
          `UPDATE adm_users
           SET is_superuser = $3, is_active = $4, is_locked = $5,
               updated_at = NOW(), updated_by = $6, version = version + 1
           WHERE company_id = $1 AND user_id = $2
           RETURNING *`,
          [ctx.companyId, targetUserId, nextSuper, nextActive, nextLocked, ctx.userId]
        );
        return mapUserRow(upd.rows[0]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('LAST_OWNER_GUARD')) {
          throw new Mod01ApiError(409, 'LAST_OWNER_GUARD', msg);
        }
        throw err;
      }
    });
  }

  async assignUserPermission(
    ctx: Mod01Context,
    input: {
      subjectType: 'USER' | 'GROUP';
      subjectId: number;
      permObjId: string;
      moduleCode?: string;
      accessLevel: PermissionLevel;
    }
  ): Promise<void> {
    await this.withCompanyTx(ctx, async (client) => {
      await client.query(
        `INSERT INTO sec_permission_objects (perm_obj_id, module_code, allowed_levels)
         VALUES ($1, $2, ARRAY['FULL', 'READ_ONLY', 'NONE'])
         ON CONFLICT (perm_obj_id) DO NOTHING`,
        [input.permObjId, input.moduleCode ?? 'ADMINISTRATION']
      );
      await client.query(
        `INSERT INTO sec_user_permissions (company_id, subject_type, subject_id, perm_obj_id, access_level)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, subject_type, subject_id, perm_obj_id)
         DO UPDATE SET access_level = EXCLUDED.access_level`,
        [
          ctx.companyId,
          input.subjectType,
          input.subjectId,
          input.permObjId,
          input.accessLevel,
        ]
      );
    });
  }

  private async checkUserEffectivePermissionInTx(
    client: PoolClient,
    companyId: number,
    userId: number,
    permObjId: string
  ): Promise<PermissionLevel> {
    const userRes = await client.query(
      `SELECT is_superuser FROM adm_users WHERE company_id = $1 AND user_id = $2`,
      [companyId, userId]
    );
    if (userRes.rows.length && Boolean(userRes.rows[0].is_superuser)) {
      return 'FULL';
    }

    const directRes = await client.query(
      `SELECT access_level FROM sec_user_permissions
       WHERE company_id = $1 AND subject_type = 'USER' AND subject_id = $2 AND perm_obj_id = $3`,
      [companyId, userId, permObjId]
    );
    if (directRes.rows.length) {
      return String(directRes.rows[0].access_level) as PermissionLevel;
    }

    const grpRes = await client.query(
      `SELECT sup.access_level
       FROM adm_user_group_members ugm
       JOIN sec_user_permissions sup
         ON sup.company_id = ugm.company_id
        AND sup.subject_type = 'GROUP'
        AND sup.subject_id = ugm.group_id
       WHERE ugm.company_id = $1
         AND ugm.user_id = $2
         AND sup.perm_obj_id = $3
         AND (ugm.start_date IS NULL OR ugm.start_date <= CURRENT_DATE)
         AND (ugm.due_date IS NULL OR ugm.due_date >= CURRENT_DATE)`,
      [companyId, userId, permObjId]
    );
    const rank: Record<PermissionLevel, number> = { FULL: 3, READ_ONLY: 2, NONE: 1 };
    let best: PermissionLevel = 'NONE';
    for (const row of grpRes.rows) {
      const lvl = String(row.access_level) as PermissionLevel;
      if (rank[lvl] > rank[best]) best = lvl;
    }
    return best;
  }

  async setDataOwnershipMatrix(
    ctx: Mod01Context,
    rules: Array<{
      objType: number;
      relationship:
        | 'SELF'
        | 'PEER'
        | 'SUBORDINATE'
        | 'MANAGER'
        | 'SAME_DEPARTMENT'
        | 'SAME_BRANCH'
        | 'SAME_TEAM'
        | 'OTHER';
      accessLevel: DataOwnershipPermission;
    }>
  ): Promise<void> {
    await this.withCompanyTx(ctx, async (client) => {
      for (const rule of rules) {
        await client.query(
          `INSERT INTO sec_data_ownership_matrix (company_id, obj_type, relationship, access_level)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (company_id, obj_type, relationship)
           DO UPDATE SET access_level = EXCLUDED.access_level`,
          [ctx.companyId, rule.objType, rule.relationship, rule.accessLevel]
        );
      }
    });
  }

  /**
   * Evalúa Propiedad de Datos (jerarquía organizacional) + aislamiento estricto por sucursal (§7 Test 7).
   */
  async getAccessibleDocuments(
    ctx: Mod01Context,
    input: { actorUserId: number; objType: number; requestedBranchId?: number }
  ): Promise<
    Array<{
      docEntry: number;
      objType: number;
      bpCode: string;
      bpNameSnapshot: string;
      ownerUserId: number;
      branchId: number | null;
      docTotalLc: string;
      relationship: string;
      accessLevel: DataOwnershipPermission;
    }>
  > {
    return this.withCompanyTx(ctx, async (client) => {
      const setRes = await client.query(
        `SELECT is_multi_branch_enabled, enable_data_ownership FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const isMultiBranch = Boolean(setRes.rows[0]?.is_multi_branch_enabled);
      const enableOwnership = Boolean(setRes.rows[0]?.enable_data_ownership);

      let allowedBranchIds: number[] | null = null;
      if (isMultiBranch) {
        const brRes = await client.query(
          `SELECT branch_id FROM adm_user_branches WHERE company_id = $1 AND user_id = $2`,
          [ctx.companyId, input.actorUserId]
        );
        allowedBranchIds = brRes.rows.map((r) => Number(r.branch_id));
        if (
          input.requestedBranchId !== undefined &&
          !allowedBranchIds.includes(input.requestedBranchId)
        ) {
          throw new Mod01ApiError(
            403,
            'ADM_BRANCH_UNAUTHORIZED',
            `El usuario ${input.actorUserId} no tiene autorización para la sucursal ${input.requestedBranchId}.`
          );
        }
      }

      const docsRes = await client.query(
        `SELECT * FROM mkt_doc_snapshots
         WHERE company_id = $1 AND obj_type = $2
         ORDER BY doc_entry ASC`,
        [ctx.companyId, input.objType]
      );

      const usersRes = await client.query(
        `SELECT user_id, manager_user_id, department_id, default_branch_id, is_superuser
         FROM adm_users WHERE company_id = $1`,
        [ctx.companyId]
      );
      const usersMap = new Map<
        number,
        {
          managerUserId: number | null;
          departmentId: number | null;
          defaultBranchId: number | null;
          isSuperuser: boolean;
        }
      >();
      for (const u of usersRes.rows) {
        usersMap.set(Number(u.user_id), {
          managerUserId: u.manager_user_id !== null ? Number(u.manager_user_id) : null,
          departmentId: u.department_id !== null ? Number(u.department_id) : null,
          defaultBranchId: u.default_branch_id !== null ? Number(u.default_branch_id) : null,
          isSuperuser: Boolean(u.is_superuser),
        });
      }

      const matrixRes = await client.query(
        `SELECT relationship, access_level FROM sec_data_ownership_matrix
         WHERE company_id = $1 AND obj_type = $2`,
        [ctx.companyId, input.objType]
      );
      const matrix = new Map<string, DataOwnershipPermission>();
      for (const m of matrixRes.rows) {
        matrix.set(String(m.relationship), String(m.access_level) as DataOwnershipPermission);
      }

      const actor = usersMap.get(input.actorUserId);
      const isSubordinateOf = (candidateId: number, managerId: number): boolean => {
        let cursor = usersMap.get(candidateId)?.managerUserId ?? null;
        let depth = 0;
        while (cursor !== null && depth < 20) {
          if (cursor === managerId) return true;
          cursor = usersMap.get(cursor)?.managerUserId ?? null;
          depth++;
        }
        return false;
      };

      const visible: Array<{
        docEntry: number;
        objType: number;
        bpCode: string;
        bpNameSnapshot: string;
        ownerUserId: number;
        branchId: number | null;
        docTotalLc: string;
        relationship: string;
        accessLevel: DataOwnershipPermission;
      }> = [];

      for (const doc of docsRes.rows) {
        const branchId = doc.branch_id !== null ? Number(doc.branch_id) : null;
        if (isMultiBranch && allowedBranchIds) {
          if (input.requestedBranchId !== undefined && branchId !== input.requestedBranchId) {
            continue;
          }
          if (branchId !== null && !allowedBranchIds.includes(branchId)) {
            continue;
          }
        }

        const ownerId = Number(doc.owner_user_id);
        let relationship = 'OTHER';
        let accessLevel: DataOwnershipPermission = 'FULL';

        if (enableOwnership && actor && !actor.isSuperuser) {
          const owner = usersMap.get(ownerId);
          if (ownerId === input.actorUserId) {
            relationship = 'SELF';
          } else if (isSubordinateOf(ownerId, input.actorUserId)) {
            relationship = 'SUBORDINATE';
          } else if (isSubordinateOf(input.actorUserId, ownerId)) {
            relationship = 'MANAGER';
          } else if (
            actor.managerUserId !== null &&
            owner?.managerUserId === actor.managerUserId
          ) {
            relationship = 'PEER';
          } else if (
            actor.departmentId !== null &&
            owner?.departmentId === actor.departmentId
          ) {
            relationship = 'SAME_DEPARTMENT';
          } else if (
            actor.defaultBranchId !== null &&
            owner?.defaultBranchId === actor.defaultBranchId
          ) {
            relationship = 'SAME_BRANCH';
          }

          accessLevel = matrix.get(relationship) ?? (relationship === 'SELF' ? 'FULL' : 'NONE');
          if (accessLevel === 'NONE') continue;
        }

        visible.push({
          docEntry: Number(doc.doc_entry),
          objType: Number(doc.obj_type),
          bpCode: String(doc.bp_code),
          bpNameSnapshot: String(doc.bp_name_snapshot),
          ownerUserId: ownerId,
          branchId,
          docTotalLc: String(doc.doc_total_lc),
          relationship,
          accessLevel,
        });
      }

      return visible;
    });
  }

  // --------------------------------------------------------------------------
  // 6. Monedas, Tipos de Cambio, Condiciones de Pago y Determinación G/L (§3.3)
  // --------------------------------------------------------------------------

  async listCurrencies(ctx: Mod01Context): Promise<Mod01CurrencyDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_currencies WHERE company_id = $1 ORDER BY currency_code ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        companyId: Number(r.company_id),
        currencyCode: String(r.currency_code).trim(),
        currencyName: String(r.name),
        isoCodeNumeric: r.iso_numeric_code ? String(r.iso_numeric_code).trim() : null,
        decimals: Number(r.decimals),
        maxIncomingAmtDiff: String(r.incoming_amt_diff_allow),
        maxOutgoingAmtDiff: String(r.outgoing_amt_diff_allow),
        maxIncomingPctDiff: String(r.incoming_pct_diff_allow),
        isActive: !Boolean(r.is_locked),
      }));
    });
  }

  async upsertCurrency(
    ctx: Mod01Context,
    input: {
      currencyCode: string;
      name: string;
      symbol?: string;
      decimals?: number;
      incomingAmtDiffAllow?: string;
      outgoingAmtDiffAllow?: string;
    }
  ): Promise<Mod01CurrencyDto> {
    return this.withCompanyTx(ctx, async (client) => {
      const code = input.currencyCode.trim().toUpperCase();
      const res = await client.query(
        `INSERT INTO adm_currencies (
           company_id, currency_code, name, symbol, decimals,
           incoming_amt_diff_allow, outgoing_amt_diff_allow
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, currency_code) DO UPDATE SET
           name = EXCLUDED.name,
           symbol = EXCLUDED.symbol,
           decimals = EXCLUDED.decimals,
           incoming_amt_diff_allow = EXCLUDED.incoming_amt_diff_allow,
           outgoing_amt_diff_allow = EXCLUDED.outgoing_amt_diff_allow
         RETURNING *`,
        [
          ctx.companyId,
          code,
          input.name.trim(),
          input.symbol ?? code,
          input.decimals ?? (code === 'PYG' ? 0 : 2),
          input.incomingAmtDiffAllow ?? '0',
          input.outgoingAmtDiffAllow ?? '0',
        ]
      );
      const r = res.rows[0];
      return {
        companyId: Number(r.company_id),
        currencyCode: String(r.currency_code).trim(),
        currencyName: String(r.name),
        isoCodeNumeric: null,
        decimals: Number(r.decimals),
        maxIncomingAmtDiff: String(r.incoming_amt_diff_allow),
        maxOutgoingAmtDiff: String(r.outgoing_amt_diff_allow),
        maxIncomingPctDiff: String(r.incoming_pct_diff_allow),
        isActive: !Boolean(r.is_locked),
      };
    });
  }

  async listExchangeRates(ctx: Mod01Context): Promise<Mod01ExchangeRateDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_exchange_rates WHERE company_id = $1 ORDER BY rate_date DESC, currency_code ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        companyId: Number(r.company_id),
        currencyCode: String(r.currency_code).trim(),
        rateDate:
          r.rate_date instanceof Date
            ? r.rate_date.toISOString().slice(0, 10)
            : String(r.rate_date).slice(0, 10),
        rate: String(r.rate),
        source: String(r.source) as Mod01ExchangeRateDto['source'],
      }));
    });
  }

  async upsertExchangeRatesBulk(
    ctx: Mod01Context,
    rates: Array<{
      currencyCode: string;
      rateDate: string;
      rate: string;
      source?: 'MANUAL' | 'CENTRAL_BANK_API' | 'IMPORT';
    }>
  ): Promise<Mod01ExchangeRateDto[]> {
    return this.withCompanyTx(ctx, async (client) => {
      const out: Mod01ExchangeRateDto[] = [];
      for (const item of rates) {
        if (ErpDecimal.from(item.rate, 8).lte(0)) {
          throw new Mod01ApiError(
            400,
            'ADM_INVALID_EXCHANGE_RATE',
            `La tasa para ${item.currencyCode} el ${item.rateDate} debe ser mayor a cero.`
          );
        }
        const cur = item.currencyCode.trim().toUpperCase();
        await client.query(
          `INSERT INTO adm_currencies (company_id, currency_code, name, symbol, decimals)
           VALUES ($1, $2::erp_currency, $3, $4, 2) ON CONFLICT (company_id, currency_code) DO NOTHING`,
          [ctx.companyId, cur, cur, cur]
        );
        const res = await client.query(
          `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate, source, updated_by)
           VALUES ($1, $2::DATE, $3, $4, $5, $6)
           ON CONFLICT (company_id, rate_date, currency_code)
           DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source, updated_at = NOW(), updated_by = EXCLUDED.updated_by
           RETURNING *`,
          [
            ctx.companyId,
            item.rateDate,
            cur,
            ErpDecimal.from(item.rate, 8).toFixed(8),
            item.source ?? 'MANUAL',
            ctx.userId,
          ]
        );
        const r = res.rows[0];
        out.push({
          companyId: Number(r.company_id),
          currencyCode: String(r.currency_code).trim(),
          rateDate:
            r.rate_date instanceof Date
              ? r.rate_date.toISOString().slice(0, 10)
              : String(r.rate_date).slice(0, 10),
          rate: String(r.rate),
          source: String(r.source) as Mod01ExchangeRateDto['source'],
        });
      }
      return out;
    });
  }

  /**
   * Convierte monto a moneda local respetando DIRECT vs INDIRECT, bloqueo si falta tasa y triangulación (§3.3).
   */
  async convertToLocalCurrency(
    ctx: Mod01Context,
    input: { currencyCode: string; rateDate: string; amount: string }
  ): Promise<{
    localCurrency: string;
    localAmount: string;
    exactAmount: string;
    mode: ExchangeRateDisplayMode;
    triangulated: boolean;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const setRes = await client.query(
        `SELECT local_currency, system_currency, exchange_rate_display_mode,
                decimals_amounts, block_posting_if_rate_missing
         FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const settings = setRes.rows[0];
      const localCur = String(settings.local_currency).trim();
      const sysCur = String(settings.system_currency).trim();
      const mode = String(settings.exchange_rate_display_mode) as ExchangeRateDisplayMode;
      const decimals = Number(settings.decimals_amounts);
      const fromCur = input.currencyCode.trim().toUpperCase();

      if (fromCur === localCur) {
        const amt = ErpDecimal.from(input.amount, decimals);
        return {
          localCurrency: localCur,
          localAmount: amt.toFixed(decimals),
          exactAmount: ErpDecimal.from(input.amount, 8).toFixed(8),
          mode,
          triangulated: false,
        };
      }

      const rateRes = await client.query(
        `SELECT rate FROM adm_exchange_rates
         WHERE company_id = $1 AND currency_code = $2 AND rate_date = $3::DATE`,
        [ctx.companyId, fromCur, input.rateDate]
      );
      if (rateRes.rows.length) {
        const conv = convertCurrencyDirectIndirect({
          amount: input.amount,
          rate: String(rateRes.rows[0].rate),
          displayMode: mode,
          decimals,
        });
        return {
          localCurrency: localCur,
          localAmount: conv.localAmount,
          exactAmount: conv.exactAmount,
          mode,
          triangulated: false,
        };
      }

      // Intentar triangulación vía system_currency si hay par directo hacia sysCur
      const sysRateRes = await client.query(
        `SELECT rate FROM adm_exchange_rates
         WHERE company_id = $1 AND currency_code = $2 AND rate_date = $3::DATE`,
        [ctx.companyId, sysCur, input.rateDate]
      );
      if (sysRateRes.rows.length && fromCur === sysCur) {
        const conv = convertCurrencyDirectIndirect({
          amount: input.amount,
          rate: String(sysRateRes.rows[0].rate),
          displayMode: mode,
          decimals,
        });
        return {
          localCurrency: localCur,
          localAmount: conv.localAmount,
          exactAmount: conv.exactAmount,
          mode,
          triangulated: true,
        };
      }

      throw new Mod01ApiError(
        409,
        'ADM_MISSING_EXCHANGE_RATE',
        `Falta el tipo de cambio para ${fromCur} -> ${localCur} en la fecha ${input.rateDate}.`
      );
    });
  }

  convertWithTriangulation(input: {
    amount: string;
    foreignToSystemRate: string;
    systemToLocalRate: string;
    foreignToSystemMode: ExchangeRateDisplayMode;
    systemToLocalMode: ExchangeRateDisplayMode;
    decimals?: number;
  }) {
    return triangulateCurrencyViaSystem(input);
  }

  async listPaymentTerms(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT pt.*,
                COALESCE(json_agg(i ORDER BY i.installment_num) FILTER (WHERE i.installment_num IS NOT NULL), '[]') AS installments
         FROM adm_payment_terms pt
         LEFT JOIN adm_payment_term_installments i
           ON i.payment_terms_id = pt.payment_terms_id AND i.company_id = pt.company_id
         WHERE pt.company_id = $1
         GROUP BY pt.payment_terms_id
         ORDER BY pt.payment_terms_id ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async listFreightTypes(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_freight_types WHERE company_id = $1 ORDER BY freight_id ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async createFreightType(
    ctx: Mod01Context,
    input: {
      name: string;
      revenueAcctId: number;
      expenseAcctId: number;
      distributionMethod?:
        | 'NONE'
        | 'BY_QUANTITY'
        | 'BY_VOLUME'
        | 'BY_WEIGHT'
        | 'EQUALLY'
        | 'BY_LINE_TOTAL';
      affectsStockCost?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_freight_types (
           company_id, name, revenue_acct_id, expense_acct_id, distribution_method, affects_stock_cost
         ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          ctx.companyId,
          input.name.trim(),
          input.revenueAcctId,
          input.expenseAcctId,
          input.distributionMethod ?? 'BY_LINE_TOTAL',
          input.affectsStockCost ?? false,
        ]
      );
      return res.rows[0];
    });
  }

  async createUserGroup(
    ctx: Mod01Context,
    input: {
      groupCode: string;
      name: string;
      groupType?: 'AUTHORIZATION' | 'FORM_SETTINGS' | 'CROSS_ALL';
      description?: string;
    }
  ): Promise<Record<string, unknown>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_user_groups (company_id, group_code, name, group_type, description)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [
          ctx.companyId,
          input.groupCode.trim(),
          input.name.trim(),
          input.groupType ?? 'CROSS_ALL',
          input.description ?? null,
        ]
      );
      return res.rows[0];
    });
  }

  async addUserToGroup(
    ctx: Mod01Context,
    input: { groupId: number; userId: number; startDate?: string; dueDate?: string }
  ): Promise<void> {
    await this.withCompanyTx(ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_user_group_members (company_id, group_id, user_id, start_date, due_date)
         VALUES ($1, $2, $3, $4::DATE, $5::DATE)
         ON CONFLICT (company_id, group_id, user_id) DO UPDATE SET
           start_date = EXCLUDED.start_date, due_date = EXCLUDED.due_date`,
        [ctx.companyId, input.groupId, input.userId, input.startDate ?? null, input.dueDate ?? null]
      );
    });
  }

  async validateCreditAndCommitmentLimits(
    ctx: Mod01Context,
    input: {
      bpId: number;
      triggerDocType: string;
      newAmountLc: string;
      openChecksLc?: string;
    }
  ): Promise<{ allowed: boolean; exposureLc: string }> {
    return this.withCompanyTx(ctx, async (client) => {
      const [setRes, bpRes] = await Promise.all([
        client.query(
          `SELECT check_credit_limit, check_commitment_limit, credit_limit_trigger_docs
           FROM adm_company_settings WHERE company_id = $1`,
          [ctx.companyId]
        ),
        client.query(
          `SELECT bp_code, balance_lc, credit_limit_lc, commitment_limit_lc
           FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, input.bpId]
        ),
      ]);
      if (!bpRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Socio de negocio no encontrado.');
      }
      const settings = setRes.rows[0];
      const triggers: string[] = Array.isArray(settings.credit_limit_trigger_docs)
        ? settings.credit_limit_trigger_docs.map(String)
        : [];
      const bp = bpRes.rows[0];
      const currentBal = ErpDecimal.from(String(bp.balance_lc), 4);
      const newAmt = ErpDecimal.from(input.newAmountLc, 4);
      const openChecks = ErpDecimal.from(input.openChecksLc ?? '0', 4);
      const exposure = currentBal.add(newAmt);
      const fullExposure = exposure.add(openChecks);

      if (triggers.includes(input.triggerDocType)) {
        const creditLimit = ErpDecimal.from(String(bp.credit_limit_lc), 4);
        if (Boolean(settings.check_credit_limit) && creditLimit.gt(0) && exposure.gt(creditLimit)) {
          throw new Mod01ApiError(
            409,
            'ADM_CREDIT_LIMIT_EXCEEDED',
            `Socio '${bp.bp_code}' supera el límite de crédito (${exposure.toFixed(2)} > ${creditLimit.toFixed(2)}).`
          );
        }
        const commitLimit = ErpDecimal.from(String(bp.commitment_limit_lc), 4);
        if (
          Boolean(settings.check_commitment_limit) &&
          commitLimit.gt(0) &&
          fullExposure.gt(commitLimit)
        ) {
          throw new Mod01ApiError(
            409,
            'ADM_COMMITMENT_LIMIT_EXCEEDED',
            `Socio '${bp.bp_code}' supera el límite de compromiso (${fullExposure.toFixed(2)} > ${commitLimit.toFixed(2)}).`
          );
        }
      }
      return { allowed: true, exposureLc: fullExposure.toFixed(4) };
    });
  }

  async listChartOfAccounts(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM fin_chart_of_accounts WHERE company_id = $1 ORDER BY account_code ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async listBusinessPartners(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM bp_master WHERE company_id = $1 ORDER BY bp_code ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async listWarehouses(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM inv_warehouses WHERE company_id = $1 ORDER BY warehouse_code ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async listApprovalOverview(ctx: Mod01Context): Promise<{
    templates: Array<Record<string, unknown>>;
    substitutes: Array<Record<string, unknown>>;
    requests: Array<Record<string, unknown>>;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const [t, s, r] = await Promise.all([
        client.query(`SELECT t.*, st.name AS stage_name, st.required_approvals FROM apr_templates t JOIN apr_stages st ON st.stage_id = t.stage_id WHERE t.company_id = $1 ORDER BY t.template_id ASC`, [ctx.companyId]),
        client.query(`SELECT * FROM apr_authorizer_substitutes WHERE company_id = $1 ORDER BY substitute_id DESC`, [ctx.companyId]),
        client.query(`SELECT * FROM apr_requests WHERE company_id = $1 ORDER BY request_id DESC`, [ctx.companyId]),
      ]);
      return { templates: t.rows, substitutes: s.rows, requests: r.rows };
    });
  }

  async listAuthorizationsOverview(ctx: Mod01Context): Promise<{
    objects: Array<Record<string, unknown>>;
    permissions: Array<Record<string, unknown>>;
    groups: Array<Record<string, unknown>>;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const [objs, perms, groups] = await Promise.all([
        client.query(`SELECT * FROM sec_permission_objects ORDER BY module_code ASC, perm_obj_id ASC`),
        client.query(`SELECT * FROM sec_user_permissions WHERE company_id = $1 ORDER BY subject_type ASC, subject_id ASC`, [ctx.companyId]),
        client.query(`SELECT * FROM adm_user_groups WHERE company_id = $1 ORDER BY group_id ASC`, [ctx.companyId]),
      ]);
      return { objects: objs.rows, permissions: perms.rows, groups: groups.rows };
    });
  }

  async listDataOwnershipMatrix(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sec_data_ownership_matrix WHERE company_id = $1 ORDER BY obj_type ASC, relationship ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async listOpeningBalancesHistory(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT ob.*, je.total_debit_lc, je.total_credit_lc
         FROM adm_opening_balances ob
         LEFT JOIN fin_journal_entries je ON je.trans_id = ob.journal_entry_id AND je.company_id = ob.company_id
         WHERE ob.company_id = $1
         ORDER BY ob.ob_id DESC LIMIT 50`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async listPiiRegistry(ctx: Mod01Context): Promise<{
    policies: Array<Record<string, unknown>>;
    accessLog: Array<Record<string, unknown>>;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const [pol, log] = await Promise.all([
        client.query(`SELECT * FROM adm_pii_field_registry WHERE company_id = $1 ORDER BY pii_id ASC`, [ctx.companyId]),
        client.query(`SELECT * FROM adm_pii_access_log WHERE company_id = $1 ORDER BY access_id DESC LIMIT 30`, [ctx.companyId]),
      ]);
      return { policies: pol.rows, accessLog: log.rows };
    });
  }

  async exportQuickCopyBundle(ctx: Mod01Context): Promise<Record<string, unknown>> {
    return this.withCompanyTx(ctx, async (client) => {
      const [settings, branches, currencies, glRules, paymentTerms] = await Promise.all([
        client.query(`SELECT * FROM adm_company_settings WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT branch_code, name, is_main_branch FROM adm_branches WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT currency_code, name, symbol, decimals FROM adm_currencies WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT scope_type, scope_code, warehouse_code, gl_role, account_code, priority FROM adm_gl_determination_rules WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT name, extra_days, num_installments FROM adm_payment_terms WHERE company_id = $1`, [ctx.companyId]),
      ]);
      return {
        exportedAt: new Date().toISOString(),
        schemaVersion: 'sitto-mod01-quickcopy-v1',
        companyId: ctx.companyId,
        settings: settings.rows[0] ?? null,
        branches: branches.rows,
        currencies: currencies.rows,
        glRules: glRules.rows,
        paymentTerms: paymentTerms.rows,
      };
    });
  }

  async createPaymentTerms(
    ctx: Mod01Context,
    input: {
      name: string;
      extraDays?: number;
      maxCreditDefault?: string;
      installments: Array<{ monthsOffset?: number; daysOffset?: number; percentage: string | number }>;
    }
  ): Promise<{ paymentTermsId: number; name: string }> {
    validateInstallmentPercentagesSum100(input.installments);
    return this.withCompanyTx(ctx, async (client) => {
      const pt = await client.query(
        `INSERT INTO adm_payment_terms (
           company_id, name, extra_days, num_installments, max_credit_default
         ) VALUES ($1, $2, $3, $4, $5) RETURNING payment_terms_id, name`,
        [
          ctx.companyId,
          input.name.trim(),
          input.extraDays ?? 0,
          input.installments.length,
          input.maxCreditDefault ?? '0',
        ]
      );
      const ptId = Number(pt.rows[0].payment_terms_id);
      for (let i = 0; i < input.installments.length; i++) {
        const inst = input.installments[i];
        await client.query(
          `INSERT INTO adm_payment_term_installments (
             payment_terms_id, installment_num, company_id, months_offset, days_offset, percentage
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            ptId,
            i + 1,
            ctx.companyId,
            inst.monthsOffset ?? 0,
            inst.daysOffset ?? 0,
            ErpDecimal.from(inst.percentage, 6).toFixed(6),
          ]
        );
      }
      return { paymentTermsId: ptId, name: String(pt.rows[0].name) };
    });
  }

  async upsertGlDeterminationRule(
    ctx: Mod01Context,
    input: {
      scopeType: 'ITEM' | 'WAREHOUSE' | 'ITEM_GROUP' | 'COMPANY_DEFAULT';
      scopeCode: string;
      warehouseCode?: string;
      glRole: string;
      accountCode: string;
      priority?: number;
    }
  ): Promise<Record<string, unknown>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_gl_determination_rules (
           company_id, scope_type, scope_code, warehouse_code, gl_role, account_code, priority
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, scope_type, scope_code, warehouse_code, gl_role)
         DO UPDATE SET account_code = EXCLUDED.account_code, priority = EXCLUDED.priority, is_active = TRUE
         RETURNING *`,
        [
          ctx.companyId,
          input.scopeType,
          input.scopeCode,
          input.warehouseCode ?? '*',
          input.glRole,
          input.accountCode,
          input.priority ?? 100,
        ]
      );
      return res.rows[0];
    });
  }

  async listGlDeterminationRules(ctx: Mod01Context): Promise<Array<Record<string, unknown>>> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM adm_gl_determination_rules WHERE company_id = $1 ORDER BY priority ASC, rule_id ASC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  // --------------------------------------------------------------------------
  // 7. Cuentas, Almacenes, Socios de Negocio y Límites de Crédito (§3.5)
  // --------------------------------------------------------------------------

  async upsertChartAccount(
    ctx: Mod01Context,
    input: {
      accountCode: string;
      accountName: string;
      isControlAccount?: boolean;
      isInventoryAccount?: boolean;
    }
  ): Promise<{ accountId: number; accountCode: string }> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, account_name, is_control_account, is_inventory_account
         ) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, account_code) DO UPDATE SET
           account_name = EXCLUDED.account_name,
           is_control_account = EXCLUDED.is_control_account,
           is_inventory_account = EXCLUDED.is_inventory_account
         RETURNING account_id, account_code`,
        [
          ctx.companyId,
          input.accountCode.trim(),
          input.accountName.trim(),
          input.isControlAccount ?? false,
          input.isInventoryAccount ?? false,
        ]
      );
      return {
        accountId: Number(res.rows[0].account_id),
        accountCode: String(res.rows[0].account_code),
      };
    });
  }

  async createWarehouse(
    ctx: Mod01Context,
    input: {
      warehouseCode: string;
      name: string;
      branchId?: number | null;
      inventoryAccountId: number;
    }
  ): Promise<{ warehouseId: number; warehouseCode: string; branchId: number | null }> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO inv_warehouses (
           company_id, warehouse_code, name, branch_id, inventory_account_id
         ) VALUES ($1, $2, $3, $4, $5)
         RETURNING warehouse_id, warehouse_code, branch_id`,
        [
          ctx.companyId,
          input.warehouseCode.trim(),
          input.name.trim(),
          input.branchId ?? null,
          input.inventoryAccountId,
        ]
      );
      return {
        warehouseId: Number(res.rows[0].warehouse_id),
        warehouseCode: String(res.rows[0].warehouse_code),
        branchId: res.rows[0].branch_id !== null ? Number(res.rows[0].branch_id) : null,
      };
    });
  }

  async createBusinessPartner(
    ctx: Mod01Context,
    input: {
      bpCode: string;
      bpName: string;
      bpType: 'CUSTOMER' | 'VENDOR' | 'LEAD';
      taxId?: string;
      email?: string;
      phone?: string;
      addressStreet?: string;
      controlAccountId: number;
      creditLimitLc?: string;
      commitmentLimitLc?: string;
      lastTxDate?: string | null;
    }
  ): Promise<{ bpId: number; bpCode: string }> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bp_master (
           company_id, bp_code, bp_name, bp_type, tax_id, email, phone,
           address_street, control_account_id, credit_limit_lc, commitment_limit_lc, last_tx_date
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING bp_id, bp_code`,
        [
          ctx.companyId,
          input.bpCode.trim(),
          input.bpName.trim(),
          input.bpType,
          input.taxId ?? '',
          input.email ?? '',
          input.phone ?? '',
          input.addressStreet ?? '',
          input.controlAccountId,
          input.creditLimitLc ?? '0',
          input.commitmentLimitLc ?? '0',
          input.lastTxDate ?? null,
        ]
      );
      return {
        bpId: Number(res.rows[0].bp_id),
        bpCode: String(res.rows[0].bp_code),
      };
    });
  }

  async createDocSnapshot(
    ctx: Mod01Context,
    input: {
      objType: number;
      bpId: number;
      bpCode: string;
      bpNameSnapshot: string;
      bpTaxIdSnapshot?: string;
      bpAddressSnapshot?: string;
      docStatus?: 'OPEN' | 'CLOSED' | 'CANCELLED';
      ownerUserId: number;
      branchId?: number | null;
      warehouseId?: number | null;
      docTotalLc: string;
      taxTotalLc?: string;
      postingDate: string;
    }
  ): Promise<{ docEntry: number }> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO mkt_doc_snapshots (
           company_id, obj_type, bp_id, bp_code, bp_name_snapshot,
           bp_tax_id_snapshot, bp_address_snapshot, doc_status, owner_user_id,
           branch_id, warehouse_id, doc_total_lc, tax_total_lc, posting_date
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::DATE)
         RETURNING doc_entry`,
        [
          ctx.companyId,
          input.objType,
          input.bpId,
          input.bpCode,
          input.bpNameSnapshot,
          input.bpTaxIdSnapshot ?? '',
          input.bpAddressSnapshot ?? '',
          input.docStatus ?? 'OPEN',
          input.ownerUserId,
          input.branchId ?? null,
          input.warehouseId ?? null,
          input.docTotalLc,
          input.taxTotalLc ?? '0',
          input.postingDate,
        ]
      );
      return { docEntry: Number(res.rows[0].doc_entry) };
    });
  }

  // --------------------------------------------------------------------------
  // 8. Saldos Iniciales Atómicos + Bloqueo Post-Contabilización (§3.4, Test 2/4)
  // --------------------------------------------------------------------------

  async postOpeningBalances(
    ctx: Mod01Context,
    input: {
      obType: OpeningBalanceCategory;
      postingDate: string;
      offsetAccountId: number;
      ref1?: string;
      remarks?: string;
      lines: Array<{
        accountId?: number;
        bpId?: number;
        itemId?: number;
        itemCode?: string;
        warehouseId?: number;
        valuationMethod?: 'MOVING_AVERAGE' | 'FIFO' | 'STANDARD';
        quantity?: string;
        unitCostLc?: string;
        debitLc?: string;
        creditLc?: string;
      }>;
    }
  ): Promise<{ obId: number; journalEntryId: number | null; postedTotalLc: string }> {
    return this.withCompanyTx(ctx, async (client) => {
      if (!input.lines.length) {
        throw new Mod01ApiError(400, 'ADM_VALIDATION_ERROR', 'Debe incluir al menos una línea de saldo inicial.');
      }

      const setRes = await client.query(
        `SELECT local_currency, use_perpetual_inventory, default_valuation_method
         FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const localCurrency = String(setRes.rows[0].local_currency).trim();
      const usePerpetual = Boolean(setRes.rows[0].use_perpetual_inventory);
      const defaultValMethod = String(setRes.rows[0].default_valuation_method);

      const jeLines: Array<{
        accountId: number;
        shortName: string;
        bpId: number | null;
        debit: ErpDecimal;
        credit: ErpDecimal;
      }> = [];
      let netOffsetBalance = ErpDecimal.zero(4); // positivo => offset recibe crédito

      if (input.obType === 'GL_ACCOUNT') {
        for (const line of input.lines) {
          if (!line.accountId) {
            throw new Mod01ApiError(400, 'ADM_VALIDATION_ERROR', 'Falta accountId en línea GL_ACCOUNT.');
          }
          const acctRes = await client.query(
            `SELECT account_id, account_code, is_control_account
             FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2`,
            [ctx.companyId, line.accountId]
          );
          if (!acctRes.rows.length) {
            throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Cuenta contable no encontrada.');
          }
          if (Boolean(acctRes.rows[0].is_control_account)) {
            throw new Mod01ApiError(
              409,
              'ADM_OB_CONTROL_ACCOUNT_FORBIDDEN',
              `La cuenta de control '${acctRes.rows[0].account_code}' no puede cargarse directamente; utilice Saldos Iniciales de Socios de Negocio.`
            );
          }
          const debit = ErpDecimal.from(line.debitLc ?? '0', 4);
          const credit = ErpDecimal.from(line.creditLc ?? '0', 4);
          jeLines.push({
            accountId: line.accountId,
            shortName: String(acctRes.rows[0].account_code),
            bpId: null,
            debit,
            credit,
          });
          netOffsetBalance = netOffsetBalance.add(debit).sub(credit);
        }
      } else if (input.obType === 'BUSINESS_PARTNER') {
        for (const line of input.lines) {
          if (!line.bpId) {
            throw new Mod01ApiError(400, 'ADM_VALIDATION_ERROR', 'Falta bpId en línea BUSINESS_PARTNER.');
          }
          const bpRes = await client.query(
            `SELECT bp_id, bp_code, control_account_id FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, line.bpId]
          );
          if (!bpRes.rows.length) {
            throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Socio de negocio no encontrado.');
          }
          const controlAcctId = Number(bpRes.rows[0].control_account_id);
          const debit = ErpDecimal.from(line.debitLc ?? '0', 4);
          const credit = ErpDecimal.from(line.creditLc ?? '0', 4);
          const netBpDelta = debit.sub(credit);
          jeLines.push({
            accountId: controlAcctId,
            shortName: String(bpRes.rows[0].bp_code),
            bpId: line.bpId,
            debit,
            credit,
          });
          await client.query(
            `UPDATE bp_master SET balance_lc = balance_lc + $3::NUMERIC WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, line.bpId, netBpDelta.toFixed(4)]
          );
          netOffsetBalance = netOffsetBalance.add(debit).sub(credit);
        }
      } else {
        // INVENTORY
        for (const line of input.lines) {
          if (!line.itemId || !line.warehouseId) {
            throw new Mod01ApiError(400, 'ADM_VALIDATION_ERROR', 'Falta itemId o warehouseId en línea INVENTORY.');
          }
          const whRes = await client.query(
            `SELECT warehouse_id, warehouse_code, inventory_account_id
             FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`,
            [ctx.companyId, line.warehouseId]
          );
          if (!whRes.rows.length) {
            throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Almacén no encontrado.');
          }
          const invAcctId = Number(whRes.rows[0].inventory_account_id);
          const qty = ErpDecimal.from(line.quantity ?? '0', 6);
          const unitCost = ErpDecimal.from(line.unitCostLc ?? '0', 6);
          const lineValue = qty.mul(unitCost, 4, 'HALF_UP');
          const valMethod =
            line.valuationMethod ??
            (defaultValMethod === 'FIFO' ? 'FIFO' : 'MOVING_AVERAGE');

          const curStockRes = await client.query(
            `SELECT in_stock_qty, stock_value_lc
             FROM inv_item_warehouse_stock
             WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
            [ctx.companyId, line.itemId, line.warehouseId]
          );
          const prevQty = curStockRes.rows.length
            ? ErpDecimal.from(String(curStockRes.rows[0].in_stock_qty), 6)
            : ErpDecimal.zero(6);
          const prevVal = curStockRes.rows.length
            ? ErpDecimal.from(String(curStockRes.rows[0].stock_value_lc), 4)
            : ErpDecimal.zero(4);

          const newQty = prevQty.add(qty);
          const newVal = prevVal.add(lineValue);
          const newAvgCost = newQty.isZero()
            ? ErpDecimal.zero(6)
            : ErpDecimal.from(newVal.toFixed(4), 6).div(newQty, 6, 'HALF_UP');

          await client.query(
            `INSERT INTO inv_item_warehouse_stock (
               company_id, item_id, item_code, warehouse_id, valuation_method,
               in_stock_qty, avg_unit_cost_lc, stock_value_lc
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (company_id, item_id, warehouse_id) DO UPDATE SET
               in_stock_qty = EXCLUDED.in_stock_qty,
               avg_unit_cost_lc = EXCLUDED.avg_unit_cost_lc,
               stock_value_lc = EXCLUDED.stock_value_lc`,
            [
              ctx.companyId,
              line.itemId,
              line.itemCode ?? `ITEM-${line.itemId}`,
              line.warehouseId,
              valMethod,
              newQty.toFixed(6),
              newAvgCost.toFixed(6),
              newVal.toFixed(4),
            ]
          );

          if (valMethod === 'FIFO') {
            await client.query(
              `INSERT INTO inv_fifo_layers (
                 company_id, item_id, warehouse_id, posting_date,
                 initial_qty, open_qty, unit_cost_lc, open_value_lc
               ) VALUES ($1, $2, $3, $4::DATE, $5, $5, $6, $7)`,
              [
                ctx.companyId,
                line.itemId,
                line.warehouseId,
                input.postingDate,
                qty.toFixed(6),
                unitCost.toFixed(6),
                lineValue.toFixed(4),
              ]
            );
          }

          await client.query(
            `INSERT INTO inv_audit_log (
               company_id, posting_date, obj_type, item_id, warehouse_id, inv_account_id,
               valuation_method, in_qty, out_qty, calc_unit_cost_lc, trans_value_lc,
               cumulative_qty, cumulative_value_lc
             ) VALUES ($1, $2::DATE, -2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11)`,
            [
              ctx.companyId,
              input.postingDate,
              line.itemId,
              line.warehouseId,
              invAcctId,
              valMethod,
              qty.toFixed(6),
              unitCost.toFixed(6),
              lineValue.toFixed(4),
              newQty.toFixed(6),
              newVal.toFixed(4),
            ]
          );

          if (usePerpetual) {
            jeLines.push({
              accountId: invAcctId,
              shortName: String(whRes.rows[0].warehouse_code),
              bpId: null,
              debit: lineValue,
              credit: ErpDecimal.zero(4),
            });
            netOffsetBalance = netOffsetBalance.add(lineValue);
          }
        }
      }

      let journalEntryId: number | null = null;
      let totalSide = ErpDecimal.zero(4);

      if (jeLines.length > 0) {
        if (!netOffsetBalance.isZero()) {
          const offRes = await client.query(
            `SELECT account_code FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2`,
            [ctx.companyId, input.offsetAccountId]
          );
          if (!offRes.rows.length) {
            throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Cuenta puente de apertura no encontrada.');
          }
          jeLines.push({
            accountId: input.offsetAccountId,
            shortName: String(offRes.rows[0].account_code),
            bpId: null,
            debit: netOffsetBalance.lt(0) ? netOffsetBalance.abs() : ErpDecimal.zero(4),
            credit: netOffsetBalance.gt(0) ? netOffsetBalance : ErpDecimal.zero(4),
          });
        }

        let totalDebit = ErpDecimal.zero(4);
        let totalCredit = ErpDecimal.zero(4);
        for (const l of jeLines) {
          totalDebit = totalDebit.add(l.debit);
          totalCredit = totalCredit.add(l.credit);
        }
        totalSide = totalDebit;

        const jeRes = await client.query(
          `INSERT INTO fin_journal_entries (
             company_id, trans_type, posting_date, due_date, tax_date,
             memo, ref1, total_debit_lc, total_credit_lc, created_by
           ) VALUES ($1, -2, $2::DATE, $2::DATE, $2::DATE, $3, $4, $5, $6, $7)
           RETURNING trans_id`,
          [
            ctx.companyId,
            input.postingDate,
            input.remarks ?? `Saldo Inicial (${input.obType})`,
            input.ref1 ?? null,
            totalDebit.toFixed(4),
            totalCredit.toFixed(4),
            ctx.userId,
          ]
        );
        journalEntryId = Number(jeRes.rows[0].trans_id);

        for (let i = 0; i < jeLines.length; i++) {
          const l = jeLines[i];
          await client.query(
            `INSERT INTO fin_journal_entry_lines (
               trans_id, line_num, company_id, account_id, short_name, bp_id,
               debit_lc, credit_lc, currency_code
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              journalEntryId,
              i + 1,
              ctx.companyId,
              l.accountId,
              l.shortName,
              l.bpId,
              l.debit.toFixed(4),
              l.credit.toFixed(4),
              localCurrency,
            ]
          );
          const netAcctDelta = l.debit.sub(l.credit);
          await client.query(
            `UPDATE fin_chart_of_accounts SET balance_lc = balance_lc + $3::NUMERIC
             WHERE company_id = $1 AND account_id = $2`,
            [ctx.companyId, l.accountId, netAcctDelta.toFixed(4)]
          );
        }
      }

      const obRes = await client.query(
        `INSERT INTO adm_opening_balances (
           company_id, ob_type, posting_date, offset_account_id, ref1, remarks, journal_entry_id, created_by
         ) VALUES ($1, $2, $3::DATE, $4, $5, $6, $7, $8)
         RETURNING ob_id`,
        [
          ctx.companyId,
          input.obType,
          input.postingDate,
          input.offsetAccountId,
          input.ref1 ?? null,
          input.remarks ?? null,
          journalEntryId,
          ctx.userId,
        ]
      );
      const obId = Number(obRes.rows[0].ob_id);

      for (let i = 0; i < input.lines.length; i++) {
        const line = input.lines[i];
        await client.query(
          `INSERT INTO adm_opening_balance_lines (
             ob_id, line_num, company_id, account_id, bp_id, item_id, warehouse_id,
             quantity, unit_cost_lc, debit_lc, credit_lc, currency_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            obId,
            i + 1,
            ctx.companyId,
            line.accountId ?? null,
            line.bpId ?? null,
            line.itemId ?? null,
            line.warehouseId ?? null,
            line.quantity ?? '0',
            line.unitCostLc ?? '0',
            line.debitLc ?? '0',
            line.creditLc ?? '0',
            localCurrency,
          ]
        );
      }

      // Bloqueo irreversible post-primera transacción (§3.1)
      await client.query(
        `UPDATE adm_companies
         SET has_posted_transactions = TRUE, updated_at = NOW(), updated_by = $2, version = version + 1
         WHERE company_id = $1`,
        [ctx.companyId, ctx.userId]
      );

      return { obId, journalEntryId, postedTotalLc: totalSide.toFixed(4) };
    });
  }

  // --------------------------------------------------------------------------
  // 9. Procesos de Aprobación + Sustitutos (§7 Test 6)
  // --------------------------------------------------------------------------

  async createApprovalWorkflowSetup(
    ctx: Mod01Context,
    input: {
      stageName: string;
      requiredApprovals?: number;
      authorizerUserIds: number[];
      templateName: string;
      objType?: number;
    }
  ): Promise<{ stageId: number; templateId: number }> {
    return this.withCompanyTx(ctx, async (client) => {
      const st = await client.query(
        `INSERT INTO apr_stages (company_id, name, required_approvals)
         VALUES ($1, $2, $3) RETURNING stage_id`,
        [ctx.companyId, input.stageName.trim(), input.requiredApprovals ?? 1]
      );
      const stageId = Number(st.rows[0].stage_id);
      for (const uid of input.authorizerUserIds) {
        await client.query(
          `INSERT INTO apr_stage_authorizers (stage_id, company_id, user_id) VALUES ($1, $2, $3)`,
          [stageId, ctx.companyId, uid]
        );
      }
      const tpl = await client.query(
        `INSERT INTO apr_templates (company_id, name, stage_id, obj_type, always_trigger)
         VALUES ($1, $2, $3, $4, TRUE) RETURNING template_id`,
        [ctx.companyId, input.templateName.trim(), stageId, input.objType ?? 17]
      );
      return { stageId, templateId: Number(tpl.rows[0].template_id) };
    });
  }

  async registerApprovalSubstitute(
    ctx: Mod01Context,
    input: {
      originalUserId: number;
      substituteUserId: number;
      templateId?: number | null;
      validFrom: string;
      validTo: string;
    }
  ): Promise<{ substituteId: number }> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO apr_authorizer_substitutes (
           company_id, original_user_id, substitute_user_id, template_id, valid_from, valid_to, is_active
         ) VALUES ($1, $2, $3, $4, $5::DATE, $6::DATE, TRUE)
         RETURNING substitute_id`,
        [
          ctx.companyId,
          input.originalUserId,
          input.substituteUserId,
          input.templateId ?? null,
          input.validFrom,
          input.validTo,
        ]
      );
      return { substituteId: Number(res.rows[0].substitute_id) };
    });
  }

  async createApprovalRequest(
    ctx: Mod01Context,
    input: { templateId: number; draftEntry: number; objType: number; originatorUserId: number }
  ): Promise<{ requestId: number; status: string }> {
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO apr_requests (company_id, template_id, draft_entry, obj_type, originator_user_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING request_id, status`,
        [ctx.companyId, input.templateId, input.draftEntry, input.objType, input.originatorUserId]
      );
      return {
        requestId: Number(res.rows[0].request_id),
        status: String(res.rows[0].status),
      };
    });
  }

  async decideApprovalRequest(
    ctx: Mod01Context,
    input: {
      requestId: number;
      decidedByUserId: number;
      decision: 'APPROVE' | 'REJECT';
      comment?: string;
      decisionDate?: string;
    }
  ): Promise<{
    requestId: number;
    status: string;
    decidedByUserId: number;
    onBehalfOfUserId: number | null;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const reqRes = await client.query(
        `SELECT r.*, t.stage_id, s.required_approvals, s.required_rejections
         FROM apr_requests r
         JOIN apr_templates t ON t.template_id = r.template_id
         JOIN apr_stages s ON s.stage_id = t.stage_id
         WHERE r.company_id = $1 AND r.request_id = $2 FOR UPDATE`,
        [ctx.companyId, input.requestId]
      );
      if (!reqRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Solicitud de aprobación no encontrada.');
      }
      const reqRow = reqRes.rows[0];
      const stageId = Number(reqRow.stage_id);
      const templateId = Number(reqRow.template_id);
      const evalDate = input.decisionDate ?? new Date().toISOString().slice(0, 10);

      // Verificar si es aprobador directo o sustituto temporal vigente
      const directRes = await client.query(
        `SELECT user_id FROM apr_stage_authorizers
         WHERE company_id = $1 AND stage_id = $2 AND user_id = $3`,
        [ctx.companyId, stageId, input.decidedByUserId]
      );
      let onBehalfOfUserId: number | null = null;
      if (!directRes.rows.length) {
        const subRes = await client.query(
          `SELECT a.original_user_id
           FROM apr_authorizer_substitutes a
           JOIN apr_stage_authorizers sa
             ON sa.company_id = a.company_id AND sa.user_id = a.original_user_id AND sa.stage_id = $2
           WHERE a.company_id = $1
             AND a.substitute_user_id = $3
             AND a.is_active = TRUE
             AND (a.template_id IS NULL OR a.template_id = $4)
             AND $5::DATE BETWEEN a.valid_from AND a.valid_to
           LIMIT 1`,
          [ctx.companyId, stageId, input.decidedByUserId, templateId, evalDate]
        );
        if (!subRes.rows.length) {
          throw new Mod01ApiError(
            403,
            'ADM_APPROVAL_UNAUTHORIZED',
            'El usuario no es autorizador ni sustituto vigente para esta etapa.'
          );
        }
        onBehalfOfUserId = Number(subRes.rows[0].original_user_id);
      }

      await client.query(
        `INSERT INTO apr_decisions (
           company_id, request_id, stage_id, decided_by_user_id,
           on_behalf_of_user_id, decision, comment
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          ctx.companyId,
          input.requestId,
          stageId,
          input.decidedByUserId,
          onBehalfOfUserId,
          input.decision,
          input.comment ?? null,
        ]
      );

      const cntRes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE decision = 'APPROVE')::INT AS approvals,
           COUNT(*) FILTER (WHERE decision = 'REJECT')::INT AS rejections
         FROM apr_decisions WHERE company_id = $1 AND request_id = $2`,
        [ctx.companyId, input.requestId]
      );
      const approvals = Number(cntRes.rows[0].approvals);
      const rejections = Number(cntRes.rows[0].rejections);

      let nextStatus = String(reqRow.status);
      if (rejections >= Number(reqRow.required_rejections)) {
        nextStatus = 'REJECTED';
      } else if (approvals >= Number(reqRow.required_approvals)) {
        nextStatus = 'APPROVED';
      }

      if (nextStatus !== String(reqRow.status)) {
        await client.query(
          `UPDATE apr_requests SET status = $3, resolved_at = NOW()
           WHERE company_id = $1 AND request_id = $2`,
          [ctx.companyId, input.requestId, nextStatus]
        );
      }

      return {
        requestId: input.requestId,
        status: nextStatus,
        decidedByUserId: input.decidedByUserId,
        onBehalfOfUserId,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 10. Alertas con Sandbox SQL de Solo Lectura (§3.7, §7 Test 5)
  // --------------------------------------------------------------------------

  async executeAlertQueryReadOnly(
    ctx: Mod01Context,
    rawSql: string
  ): Promise<{ rowCount: number; rows: Array<Record<string, unknown>> }> {
    const safeSql = validateReadOnlyAlertSql(rawSql);
    try {
      return await this.withReadOnlySandbox(ctx, async (client) => {
        const res = await client.query(safeSql);
        return {
          rowCount: res.rows.length,
          rows: res.rows.slice(0, 100),
        };
      });
    } catch (err) {
      if (err instanceof Mod01ApiError) throw err;
      const msg = err instanceof Error ? err.message : 'Error ejecutando consulta en sandbox.';
      throw new Mod01ApiError(400, 'ADM_ALERT_SQL_UNSAFE', msg);
    }
  }

  async createAndEvaluateAlert(
    ctx: Mod01Context,
    input: {
      name: string;
      alertType: 'SYSTEM' | 'USER_QUERY';
      systemCode?: string;
      priority?: 'LOW' | 'NORMAL' | 'HIGH';
      querySql?: string;
      recipientUserIds?: number[];
    }
  ): Promise<{
    alertId: number;
    matchedRows: number;
    messageId: number | null;
  }> {
    let preview: { rowCount: number; rows: Array<Record<string, unknown>> } | null = null;
    let safeSql: string | null = null;
    if (input.alertType === 'USER_QUERY') {
      safeSql = validateReadOnlyAlertSql(input.querySql ?? '');
      preview = await this.executeAlertQueryReadOnly(ctx, safeSql);
    }

    return this.withCompanyTx(ctx, async (client) => {
      const def = await client.query(
        `INSERT INTO adm_alert_definitions (
           company_id, name, alert_type, system_code, priority, query_sql, last_executed_at, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7)
         RETURNING alert_id`,
        [
          ctx.companyId,
          input.name.trim(),
          input.alertType,
          input.systemCode ?? null,
          input.priority ?? 'NORMAL',
          safeSql,
          ctx.userId,
        ]
      );
      const alertId = Number(def.rows[0].alert_id);
      const recipients = input.recipientUserIds?.length ? input.recipientUserIds : [ctx.userId];
      for (const uid of recipients) {
        await client.query(
          `INSERT INTO adm_alert_recipients (alert_id, company_id, user_id) VALUES ($1, $2, $3)`,
          [alertId, ctx.companyId, uid]
        );
      }

      let messageId: number | null = null;
      if (preview && preview.rowCount > 0) {
        const msgRes = await client.query(
          `INSERT INTO adm_internal_messages (
             company_id, sender_user_id, subject, body, priority, result_table_json
           ) VALUES ($1, NULL, $2, $3, $4, $5::JSONB) RETURNING message_id`,
          [
            ctx.companyId,
            `[Alerta] ${input.name}`,
            `Se detectaron ${preview.rowCount} coincidencia(s).`,
            input.priority ?? 'NORMAL',
            JSON.stringify(preview.rows),
          ]
        );
        messageId = Number(msgRes.rows[0].message_id);
        for (const uid of recipients) {
          await client.query(
            `INSERT INTO adm_internal_message_inbox (message_id, company_id, recipient_user_id)
             VALUES ($1, $2, $3)`,
            [messageId, ctx.companyId, uid]
          );
        }
      }

      return { alertId, matchedRows: preview?.rowCount ?? 0, messageId };
    });
  }

  async listAlertsAndMessages(ctx: Mod01Context): Promise<{
    alerts: Array<Record<string, unknown>>;
    messages: Array<Record<string, unknown>>;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const alerts = await client.query(
        `SELECT * FROM adm_alert_definitions WHERE company_id = $1 ORDER BY alert_id DESC`,
        [ctx.companyId]
      );
      const msgs = await client.query(
        `SELECT m.*, i.is_read, i.recipient_user_id
         FROM adm_internal_messages m
         JOIN adm_internal_message_inbox i ON i.message_id = m.message_id AND i.company_id = m.company_id
         WHERE m.company_id = $1
         ORDER BY m.message_id DESC LIMIT 50`,
        [ctx.companyId]
      );
      return { alerts: alerts.rows, messages: msgs.rows };
    });
  }

  // --------------------------------------------------------------------------
  // 11. Auditoría de Integridad Contable + Anonimización GDPR/LGPD (§3.8, Test 4/8)
  // --------------------------------------------------------------------------

  async runIntegrityAudit(ctx: Mod01Context): Promise<Mod01IntegrityAuditReport> {
    return this.withCompanyTx(ctx, async (client) => {
      // 1) Balance de Asientos
      const jeRes = await client.query(
        `SELECT je.trans_id,
                je.total_debit_lc,
                je.total_credit_lc,
                COALESCE(SUM(l.debit_lc), 0)::NUMERIC(19,4) AS sum_debit,
                COALESCE(SUM(l.credit_lc), 0)::NUMERIC(19,4) AS sum_credit
         FROM fin_journal_entries je
         LEFT JOIN fin_journal_entry_lines l ON l.trans_id = je.trans_id AND l.company_id = je.company_id
         WHERE je.company_id = $1
         GROUP BY je.trans_id, je.total_debit_lc, je.total_credit_lc
         HAVING COALESCE(SUM(l.debit_lc), 0) <> COALESCE(SUM(l.credit_lc), 0)
             OR je.total_debit_lc <> COALESCE(SUM(l.debit_lc), 0)`,
        [ctx.companyId]
      );

      // 2) Reconciliación Plan de Cuentas vs Líneas de Asiento
      const coaRes = await client.query(
        `SELECT c.account_code,
                c.balance_lc AS stored_balance,
                COALESCE(SUM(l.debit_lc - l.credit_lc), 0)::NUMERIC(19,4) AS journal_balance
         FROM fin_chart_of_accounts c
         LEFT JOIN fin_journal_entry_lines l ON l.account_id = c.account_id AND l.company_id = c.company_id
         WHERE c.company_id = $1
         GROUP BY c.account_id, c.account_code, c.balance_lc
         HAVING c.balance_lc <> COALESCE(SUM(l.debit_lc - l.credit_lc), 0)`,
        [ctx.companyId]
      );

      // 3) Reconciliación Socios de Negocio vs Asientos Control
      const bpRes = await client.query(
        `SELECT b.bp_code,
                b.balance_lc AS stored_balance,
                COALESCE(SUM(l.debit_lc - l.credit_lc), 0)::NUMERIC(19,4) AS journal_balance
         FROM bp_master b
         LEFT JOIN fin_journal_entry_lines l ON l.bp_id = b.bp_id AND l.company_id = b.company_id
         WHERE b.company_id = $1
         GROUP BY b.bp_id, b.bp_code, b.balance_lc
         HAVING b.balance_lc <> COALESCE(SUM(l.debit_lc - l.credit_lc), 0)`,
        [ctx.companyId]
      );

      // 4) Reconciliación Inventario Perpetual vs Mayor de Inventario
      const setRes = await client.query(
        `SELECT use_perpetual_inventory FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const perpetual = Boolean(setRes.rows[0]?.use_perpetual_inventory);
      let invDiscrepancies: Array<Record<string, unknown>> = [];
      if (perpetual) {
        const invRes = await client.query(
          `WITH acct_stock AS (
             SELECT w.inventory_account_id,
                    COALESCE(SUM(s.stock_value_lc), 0)::NUMERIC(19,4) AS total_stock_value
             FROM inv_warehouses w
             LEFT JOIN inv_item_warehouse_stock s
               ON s.warehouse_id = w.warehouse_id AND s.company_id = w.company_id
             WHERE w.company_id = $1
             GROUP BY w.inventory_account_id
           )
           SELECT c.account_code,
                  c.balance_lc AS gl_balance,
                  a.total_stock_value AS stock_balance
           FROM acct_stock a
           JOIN fin_chart_of_accounts c ON c.account_id = a.inventory_account_id AND c.company_id = $1
           WHERE c.balance_lc <> a.total_stock_value`,
          [ctx.companyId]
        );
        invDiscrepancies = invRes.rows;
      }

      const checks: Mod01IntegrityAuditReport['checks'] = [
        {
          code: 'JE_BALANCE',
          label: 'Asientos Contables Balanceados (Debe = Haber)',
          passed: jeRes.rows.length === 0,
          discrepancyCount: jeRes.rows.length,
          details: jeRes.rows,
        },
        {
          code: 'COA_RECONCILIATION',
          label: 'Plan de Cuentas vs Líneas Contables',
          passed: coaRes.rows.length === 0,
          discrepancyCount: coaRes.rows.length,
          details: coaRes.rows,
        },
        {
          code: 'BP_RECONCILIATION',
          label: 'Submayor Socios de Negocio vs Cuenta Control',
          passed: bpRes.rows.length === 0,
          discrepancyCount: bpRes.rows.length,
          details: bpRes.rows,
        },
        {
          code: 'INVENTORY_RECONCILIATION',
          label: 'Submayor Valorado de Inventario vs Mayor G/L',
          passed: invDiscrepancies.length === 0,
          discrepancyCount: invDiscrepancies.length,
          details: invDiscrepancies,
        },
      ];

      return {
        companyId: ctx.companyId,
        checkedAt: new Date().toISOString(),
        healthy: checks.every((c) => c.passed),
        checks,
      };
    });
  }

  /**
   * Anonimiza PII de un Socio de Negocio (GDPR/LGPD) preservando integridad contable y documentos (§3.8, Test 8).
   */
  async anonymizeBusinessPartnerPii(
    ctx: Mod01Context,
    input: { bpId: number; clientIp?: string }
  ): Promise<{
    bpId: number;
    pseudonymName: string;
    anonymizedSnapshotsCount: number;
    financialTotalsPreserved: boolean;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, input.bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod01ApiError(404, 'ADM_NOT_FOUND', 'Socio de negocio no encontrado.');
      }
      const bp = bpRes.rows[0];

      if (!ErpDecimal.from(String(bp.balance_lc), 4).isZero()) {
        throw new Mod01ApiError(
          409,
          'ADM_GDPR_OPEN_BALANCE',
          `No se puede anonimizar al socio '${bp.bp_code}': posee saldo pendiente (${bp.balance_lc}).`
        );
      }

      const openDocs = await client.query(
        `SELECT doc_entry FROM mkt_doc_snapshots
         WHERE company_id = $1 AND bp_id = $2 AND doc_status = 'OPEN' LIMIT 1`,
        [ctx.companyId, input.bpId]
      );
      if (openDocs.rows.length) {
        throw new Mod01ApiError(
          409,
          'ADM_GDPR_OPEN_DOCS',
          `No se puede anonimizar al socio '${bp.bp_code}': mantiene documentos abiertos en curso.`
        );
      }

      const retRes = await client.query(
        `SELECT COALESCE(MAX(retention_days), 1825)::INT AS retention_days
         FROM adm_pii_field_registry
         WHERE company_id = $1 AND entity_table = 'bp_master'`,
        [ctx.companyId]
      );
      const retentionDays = Number(retRes.rows[0]?.retention_days ?? 1825);
      if (bp.last_tx_date) {
        const ageRes = await client.query(
          `SELECT (CURRENT_DATE - $1::DATE)::INT AS days_since`,
          [bp.last_tx_date]
        );
        const daysSince = Number(ageRes.rows[0].days_since);
        if (daysSince < retentionDays) {
          throw new Mod01ApiError(
            409,
            'ADM_GDPR_RETENTION_ACTIVE',
            `Período legal de retención tributaria vigente (${daysSince} días transcurridos de ${retentionDays} requeridos).`
          );
        }
      }

      const hash = createHash('sha256')
        .update(`${ctx.companyId}:${input.bpId}:${bp.bp_code}`)
        .digest('hex')
        .slice(0, 12)
        .toUpperCase();
      const pseudonymName = `ANON-${hash}`;
      const maskedTaxId = `ANON-${hash.slice(0, 8)}`;

      await client.query(
        `UPDATE bp_master
         SET bp_name = $3,
             tax_id = $4,
             email = $5,
             phone = '***-REDACTED',
             address_street = 'DATO ELIMINADO (GDPR/LGPD)',
             is_active = FALSE
         WHERE company_id = $1 AND bp_id = $2`,
        [
          ctx.companyId,
          input.bpId,
          pseudonymName,
          maskedTaxId,
          `${hash.toLowerCase()}@anonymized.local`,
        ]
      );

      // Anonimizar snapshots PII preservando importes, impuestos, fechas y cuentas
      const snapUpd = await client.query(
        `UPDATE mkt_doc_snapshots
         SET bp_name_snapshot = $3,
             bp_tax_id_snapshot = $4,
             bp_address_snapshot = 'DATO ELIMINADO (GDPR/LGPD)'
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, input.bpId, pseudonymName, maskedTaxId]
      );

      await client.query(
        `INSERT INTO adm_pii_access_log (
           company_id, user_id, entity_table, entity_key, action, client_ip
         ) VALUES ($1, $2, 'bp_master', $3, 'ANONYMIZE', $4::INET)`,
        [ctx.companyId, ctx.userId, String(bp.bp_code), input.clientIp ?? '127.0.0.1']
      );

      return {
        bpId: input.bpId,
        pseudonymName,
        anonymizedSnapshotsCount: snapUpd.rowCount ?? 0,
        financialTotalsPreserved: true,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 12. Extensibilidad (UDF/UDT/UDO/FMS) y Registro PII
  // --------------------------------------------------------------------------

  async registerPiiPolicy(
    ctx: Mod01Context,
    input: {
      entityTable: string;
      columnName: string;
      classification: 'PERSONAL' | 'SENSITIVE_PERSONAL';
      anonymizationRule: 'MASK_STARS' | 'HASH_SHA256' | 'NULLIFY' | 'PSEUDONYM';
      retentionDays: number;
    }
  ): Promise<void> {
    await this.withCompanyTx(ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_pii_field_registry (
           company_id, entity_table, column_name, classification, anonymization_rule, retention_days
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (company_id, entity_table, column_name)
         DO UPDATE SET retention_days = EXCLUDED.retention_days,
                       anonymization_rule = EXCLUDED.anonymization_rule`,
        [
          ctx.companyId,
          input.entityTable,
          input.columnName,
          input.classification,
          input.anonymizationRule,
          input.retentionDays,
        ]
      );
    });
  }

  async listExtensibilityRegistry(ctx: Mod01Context): Promise<{
    udfs: Array<Record<string, unknown>>;
    udts: Array<Record<string, unknown>>;
    udos: Array<Record<string, unknown>>;
    formattedSearches: Array<Record<string, unknown>>;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const [udfs, udts, udos, fms] = await Promise.all([
        client.query(`SELECT * FROM ext_udf_definitions WHERE company_id = $1 ORDER BY udf_id DESC`, [ctx.companyId]),
        client.query(`SELECT * FROM ext_udt_definitions WHERE company_id = $1 ORDER BY table_name ASC`, [ctx.companyId]),
        client.query(`SELECT * FROM ext_udo_definitions WHERE company_id = $1 ORDER BY udo_code ASC`, [ctx.companyId]),
        client.query(`SELECT * FROM ext_formatted_searches WHERE company_id = $1 ORDER BY fms_id DESC`, [ctx.companyId]),
      ]);
      return {
        udfs: udfs.rows,
        udts: udts.rows,
        udos: udos.rows,
        formattedSearches: fms.rows,
      };
    });
  }

  async createUdfDefinition(
    ctx: Mod01Context,
    input: {
      targetTable: string;
      fieldName: string;
      description: string;
      dataType: string;
      isMandatory?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    return this.withCompanyTx(ctx, async (client) => {
      const normalizedField = input.fieldName.startsWith('U_')
        ? input.fieldName
        : `U_${input.fieldName}`;
      const res = await client.query(
        `INSERT INTO ext_udf_definitions (
           company_id, target_table, field_name, description, data_type, is_mandatory
         ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          ctx.companyId,
          input.targetTable,
          normalizedField,
          input.description,
          input.dataType,
          input.isMandatory ?? false,
        ]
      );
      return res.rows[0];
    });
  }

  async createFormattedSearch(
    ctx: Mod01Context,
    input: { targetObjType: number; targetField: string; querySql: string }
  ): Promise<Record<string, unknown>> {
    const safeSql = validateReadOnlyAlertSql(input.querySql);
    return this.withCompanyTx(ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO ext_formatted_searches (company_id, target_obj_type, target_field, query_sql)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, target_obj_type, target_field)
         DO UPDATE SET query_sql = EXCLUDED.query_sql
         RETURNING *`,
        [ctx.companyId, input.targetObjType, input.targetField, safeSql]
      );
      return res.rows[0];
    });
  }

  async getOverviewSnapshot(ctx: Mod01Context): Promise<{
    company: Mod01CompanyDto | null;
    settings: Mod01CompanySettingsDto | null;
    branchesCount: number;
    periodsCount: number;
    seriesCount: number;
    usersCount: number;
    alertsCount: number;
  }> {
    return this.withCompanyTx(ctx, async (client) => {
      const [c, s, b, p, sr, u, a] = await Promise.all([
        client.query(`SELECT * FROM adm_companies WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT * FROM adm_company_settings WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT COUNT(*)::INT AS cnt FROM adm_branches WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT COUNT(*)::INT AS cnt FROM adm_posting_periods WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT COUNT(*)::INT AS cnt FROM adm_document_series WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT COUNT(*)::INT AS cnt FROM adm_users WHERE company_id = $1`, [ctx.companyId]),
        client.query(`SELECT COUNT(*)::INT AS cnt FROM adm_alert_definitions WHERE company_id = $1`, [ctx.companyId]),
      ]);
      return {
        company: c.rows.length ? mapCompanyRow(c.rows[0]) : null,
        settings: s.rows.length ? mapCompanySettingsRow(s.rows[0]) : null,
        branchesCount: Number(b.rows[0]?.cnt ?? 0),
        periodsCount: Number(p.rows[0]?.cnt ?? 0),
        seriesCount: Number(sr.rows[0]?.cnt ?? 0),
        usersCount: Number(u.rows[0]?.cnt ?? 0),
        alertsCount: Number(a.rows[0]?.cnt ?? 0),
      };
    });
  }

  async listCompaniesUnscoped(): Promise<Mod01CompanyDto[]> {
    const res = await this.pool.query(
      `SELECT * FROM adm_companies ORDER BY company_id ASC LIMIT 100`
    );
    return res.rows.map(mapCompanyRow);
  }
}
