import { Pool, type PoolClient } from 'pg';
import { buildPgPoolConfig } from '@/lib/pg-ssl';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  type BudgetDeviationAction,
  type CoaAccountType,
  type ControlBpType,
  type DrawerCode,
  type IvaAffectationDefault,
  type Mod02AccountDto,
  Mod02ApiError,
} from './mod02-shared';

const DEFAULT_MOD02_DATABASE_URL =
  process.env.MOD02_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let singletonMod02Pool: Pool | null = null;

export function getMod02Pool(): Pool {
  if (!singletonMod02Pool) {
    singletonMod02Pool = new Pool({
      ...buildPgPoolConfig(DEFAULT_MOD02_DATABASE_URL),
      max: Number(process.env.PG_POOL_MAX ?? 14),
      connectionTimeoutMillis: 10_000,
    });
    singletonMod02Pool.on('error', () => undefined);
  }
  return singletonMod02Pool;
}

export interface Mod02Context {
  companyId: number;
  userId: number;
  branchId?: number | null;
  roleCode?: string;
  dataScope?: 'OWN' | 'BRANCH' | 'COMPANY';
  allowedBranchIds?: number[];
  allowedPosRegisters?: string[];
  effectivePermissions?: string[];
}

export interface CompanyFinanceSettingsRow {
  localCurrency: string;
  systemCurrency: string;
  exchangeRateDisplayMode: 'DIRECT' | 'INDIRECT';
  decimalsAmounts: number;
  isMultiBranchEnabled: boolean;
  interbranchClearingAcctCode: string;
  enableBudget: boolean;
  budgetDeviationAction: BudgetDeviationAction;
  budgetIncludeOpenPo: boolean;
  budgetIncludeOpenGrpo: boolean;
  exchangeGainAcctCode: string;
  exchangeLossAcctCode: string;
  convDiffGainAcctCode: string;
  convDiffLossAcctCode: string;
  retainedEarningsAcctCode: string;
  periodClosingAcctCode: string;
}

export function isoDate(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

export function mapCoaRow(
  row: Record<string, unknown>,
  maskConfidential = false
): Mod02AccountDto {
  const isConfidential = Boolean(row.is_confidential);
  const masked = isConfidential && maskConfidential;
  return {
    accountId: Number(row.account_id),
    companyId: Number(row.company_id),
    accountCode: String(row.account_code),
    formatCode: String(row.format_code),
    externalCode: row.external_code ? String(row.external_code) : null,
    name: String(row.name),
    drawerCode: String(row.drawer_code) as DrawerCode,
    accountType: String(row.account_type) as CoaAccountType,
    parentAccountId: row.parent_account_id !== null ? Number(row.parent_account_id) : null,
    levelNum: Number(row.level_num),
    sortOrder: Number(row.sort_order),
    isPostable: Boolean(row.is_postable),
    currencyCode: String(row.currency_code).trim(),
    isControlAccount: Boolean(row.is_control_account),
    controlBpType: row.control_bp_type ? (String(row.control_bp_type) as ControlBpType) : null,
    isCashAccount: Boolean(row.is_cash_account),
    isCashFlowRelevant: Boolean(row.is_cash_flow_relevant),
    isRevalCurrency: Boolean(row.is_reval_currency),
    isBudgetRelevant: Boolean(row.is_budget_relevant),
    isConfidential,
    allowManualPosting: Boolean(row.allow_manual_posting),
    isFixedAssetAccount: Boolean(row.is_fixed_asset_account),
    rg49RubroCode: row.rg49_rubro_code ? String(row.rg49_rubro_code) : null,
    dnit948Code: row.dnit_948_code ? String(row.dnit_948_code) : null,
    isIreDeductible:
      row.is_ire_deductible === undefined || row.is_ire_deductible === null
        ? true
        : Boolean(row.is_ire_deductible),
    ivaAffectationDefault: (row.iva_affectation_default
      ? String(row.iva_affectation_default)
      : 'NA') as IvaAffectationDefault,
    isCurrentSection:
      row.is_current_section === undefined || row.is_current_section === null
        ? true
        : Boolean(row.is_current_section),
    defaultDim1Code: row.default_dim1_code ? String(row.default_dim1_code) : null,
    defaultDim2Code: row.default_dim2_code ? String(row.default_dim2_code) : null,
    defaultDim3Code: row.default_dim3_code ? String(row.default_dim3_code) : null,
    defaultDim4Code: row.default_dim4_code ? String(row.default_dim4_code) : null,
    defaultDim5Code: row.default_dim5_code ? String(row.default_dim5_code) : null,
    mandatoryDims: Array.isArray(row.mandatory_dims)
      ? row.mandatory_dims.map(Number)
      : [],
    isActive: Boolean(row.is_active),
    activeFrom: row.active_from ? isoDate(row.active_from) : null,
    activeTo: row.active_to ? isoDate(row.active_to) : null,
    isFrozen: Boolean(row.is_frozen),
    frozenFrom: row.frozen_from ? isoDate(row.frozen_from) : null,
    frozenTo: row.frozen_to ? isoDate(row.frozen_to) : null,
    branchId: row.branch_id !== null ? Number(row.branch_id) : null,
    balanceLc: masked ? '***' : String(row.balance_lc),
    balanceSc: masked ? '***' : String(row.balance_sc),
    balanceFc: masked ? '***' : String(row.balance_fc),
    ...(masked ? { confidentialMasked: true } : {}),
  };
}

export async function withMod02CompanyTx<T>(
  pool: Pool,
  ctx: Mod02Context,
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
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

export async function getCompanyFinanceSettingsInTx(
  client: PoolClient,
  companyId: number
): Promise<CompanyFinanceSettingsRow> {
  const res = await client.query(
    `SELECT * FROM adm_company_settings WHERE company_id = $1`,
    [companyId]
  );
  if (!res.rows.length) {
    throw new Mod02ApiError(
      404,
      'FIN_NOT_FOUND',
      `Configuración de empresa #${companyId} no encontrada.`
    );
  }
  const r = res.rows[0];
  return {
    localCurrency: String(r.local_currency).trim(),
    systemCurrency: String(r.system_currency).trim(),
    exchangeRateDisplayMode: String(r.exchange_rate_display_mode) as 'DIRECT' | 'INDIRECT',
    decimalsAmounts: Number(r.decimals_amounts),
    isMultiBranchEnabled: Boolean(r.is_multi_branch_enabled),
    interbranchClearingAcctCode: String(r.interbranch_clearing_acct_code),
    enableBudget: Boolean(r.enable_budget),
    budgetDeviationAction: String(r.budget_deviation_action) as BudgetDeviationAction,
    budgetIncludeOpenPo: Boolean(r.budget_include_open_po),
    budgetIncludeOpenGrpo: Boolean(r.budget_include_open_grpo),
    exchangeGainAcctCode: String(r.exchange_gain_acct_code),
    exchangeLossAcctCode: String(r.exchange_loss_acct_code),
    convDiffGainAcctCode: String(r.conv_diff_gain_acct_code),
    convDiffLossAcctCode: String(r.conv_diff_loss_acct_code),
    retainedEarningsAcctCode: String(r.retained_earnings_acct_code),
    periodClosingAcctCode: String(r.period_closing_acct_code),
  };
}

export async function checkUserPermissionInTx(
  client: PoolClient,
  companyId: number,
  userId: number,
  permObjId: string
): Promise<'FULL' | 'READ_ONLY' | 'NONE'> {
  const uRes = await client.query(
    `SELECT is_superuser FROM adm_users WHERE company_id = $1 AND user_id = $2`,
    [companyId, userId]
  );
  if (uRes.rows.length && Boolean(uRes.rows[0].is_superuser)) {
    return 'FULL';
  }
  const pRes = await client.query(
    `SELECT access_level FROM sec_user_permissions
     WHERE company_id = $1 AND subject_type = 'USER' AND subject_id = $2 AND perm_obj_id = $3`,
    [companyId, userId, permObjId]
  );
  if (pRes.rows.length) {
    return String(pRes.rows[0].access_level) as 'FULL' | 'READ_ONLY' | 'NONE';
  }
  return 'NONE';
}

export async function assertPeriodOpenInTx(
  client: PoolClient,
  companyId: number,
  postingDate: string,
  userId: number
): Promise<{ periodId: number; periodCode: string; periodStatus: string }> {
  const res = await client.query(
    `SELECT period_id, period_code, period_status
     FROM adm_posting_periods
     WHERE company_id = $1 AND $2::DATE BETWEEN posting_date_from AND posting_date_to
     LIMIT 1`,
    [companyId, postingDate]
  );
  if (!res.rows.length) {
    throw new Mod02ApiError(
      422,
      'FIN_PERIOD_BLOCKED',
      `No existe período contable definido para la fecha ${postingDate}.`
    );
  }
  const periodStatus = String(res.rows[0].period_status);
  const periodCode = String(res.rows[0].period_code);
  if (periodStatus === 'LOCKED') {
    throw new Mod02ApiError(
      422,
      'FIN_PERIOD_BLOCKED',
      `El período contable '${periodCode}' (${postingDate}) está LOCKED.`
    );
  }
  if (periodStatus === 'CLOSING_PERIOD') {
    const perm = await checkUserPermissionInTx(
      client,
      companyId,
      userId,
      'ADM.PERIOD.POST_CLOSING_PERIOD'
    );
    if (perm !== 'FULL') {
      throw new Mod02ApiError(
        422,
        'FIN_PERIOD_BLOCKED',
        `El período '${periodCode}' está en CLOSING_PERIOD y requiere permiso especial.`
      );
    }
  }
  return {
    periodId: Number(res.rows[0].period_id),
    periodCode,
    periodStatus,
  };
}

export async function lookupExchangeRateInTx(
  client: PoolClient,
  companyId: number,
  currencyCode: string,
  rateDate: string,
  localCurrency: string
): Promise<ErpDecimal> {
  const cur = currencyCode.trim().toUpperCase();
  if (cur === localCurrency.trim().toUpperCase()) {
    return ErpDecimal.from(1, 8);
  }
  const exactRes = await client.query(
    `SELECT rate FROM adm_exchange_rates
     WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date = $3::DATE`,
    [companyId, cur, rateDate]
  );
  if (exactRes.rows.length) {
    return ErpDecimal.from(String(exactRes.rows[0].rate), 8);
  }
  const fallbackRes = await client.query(
    `SELECT rate FROM adm_exchange_rates
     WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date <= $3::DATE
     ORDER BY rate_date DESC LIMIT 1`,
    [companyId, cur, rateDate]
  );
  if (fallbackRes.rows.length) {
    return ErpDecimal.from(String(fallbackRes.rows[0].rate), 8);
  }
  throw new Mod02ApiError(
    422,
    'FIN_MISSING_EXCHANGE_RATE',
    `Falta tasa de cambio para ${cur} a fecha ${rateDate}.`
  );
}

export function convertWithCompanyMode(
  amount: ErpDecimal,
  rate: ErpDecimal,
  mode: 'DIRECT' | 'INDIRECT',
  decimals: number
): ErpDecimal {
  return mode === 'DIRECT'
    ? amount.mul(rate, decimals, 'HALF_UP')
    : amount.div(rate, decimals, 'HALF_UP');
}
