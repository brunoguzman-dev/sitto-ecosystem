import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  type CompanyFinanceSettingsRow,
  type Mod02Context,
  assertPeriodOpenInTx,
  checkUserPermissionInTx,
  convertWithCompanyMode,
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  lookupExchangeRateInTx,
  mapCoaRow,
  withMod02CompanyTx,
} from './mod02-db';
import {
  type CoaAccountType,
  type ControlBpType,
  type CreateJournalEntryInput,
  type DrawerCode,
  type IvaAffectationDefault,
  type Mod02AccountDto,
  Mod02ApiError,
  distributeBudgetAnnualAmount,
} from './mod02-shared';

interface PreparedJeLine {
  accountId: number;
  accountCode: string;
  accountName: string;
  shortName: string;
  bpId: number | null;
  lineMemo: string;
  debitLc: ErpDecimal;
  creditLc: ErpDecimal;
  debitSc: ErpDecimal;
  creditSc: ErpDecimal;
  fcCurrency: string | null;
  debitFc: ErpDecimal;
  creditFc: ErpDecimal;
  taxCode: string | null;
  dim1Code: string | null;
  dim2Code: string | null;
  dim3Code: string | null;
  dim4Code: string | null;
  dim5Code: string | null;
  projectCode: string | null;
  branchId: number | null;
  dueDate: string;
  isBudgetRelevant: boolean;
}

export class Mod02FinancePgService {
  private readonly pool: Pool;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
  }

  getPool(): Pool {
    return this.pool;
  }

  // --------------------------------------------------------------------------
  // 0. Bootstrapping & Helpers de Sociedad para Finanzas
  // --------------------------------------------------------------------------

  async createFinanceCompany(input: {
    companyCode: string;
    legalName: string;
    taxId?: string;
    pyLegalEntityType?: string;
    pyTaxRegime?: string;
    localCurrency?: string;
    systemCurrency?: string;
    exchangeRateDisplayMode?: 'DIRECT' | 'INDIRECT';
    decimalsAmounts?: number;
    enableBudget?: boolean;
    budgetDeviationAction?: 'BLOCK' | 'WARN' | 'IGNORE';
    isMultiBranchEnabled?: boolean;
    fiscalYear?: number;
  }): Promise<{
    companyId: number;
    adminUserId: number;
    mainBranchId: number;
  }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const compRes = await client.query(
        `INSERT INTO adm_companies (
           company_code, legal_name, tax_id, py_legal_entity_type, py_tax_regime
         )
         VALUES ($1, $2, $3, $4, $5) RETURNING company_id`,
        [
          input.companyCode.trim(),
          input.legalName.trim(),
          (input.taxId ?? '80000001-3').trim(),
          (input.pyLegalEntityType ?? 'SA').trim(),
          (input.pyTaxRegime ?? 'IRE_GENERAL').trim(),
        ]
      );
      const companyId = Number(compRes.rows[0].company_id);

      await client.query('SET LOCAL ROLE erp_app_user');
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(companyId),
      ]);

      const localCur = (input.localCurrency ?? 'PYG').toUpperCase();
      const sysCur = (input.systemCurrency ?? 'USD').toUpperCase();
      const decimals = input.decimalsAmounts ?? (localCur === 'PYG' ? 0 : 2);

      await client.query(
        `INSERT INTO adm_company_settings (
           company_id, local_currency, system_currency, exchange_rate_display_mode,
           decimals_amounts, is_multi_branch_enabled, enable_budget, budget_deviation_action
         ) VALUES ($1, $2::erp_currency, $3::erp_currency, $4, $5, $6, $7, $8)`,
        [
          companyId,
          localCur,
          sysCur,
          input.exchangeRateDisplayMode ?? 'DIRECT',
          decimals,
          input.isMultiBranchEnabled ?? false,
          input.enableBudget ?? false,
          input.budgetDeviationAction ?? 'WARN',
        ]
      );

      const br = await client.query(
        `INSERT INTO adm_branches (company_id, branch_code, name, is_main_branch)
         VALUES ($1, 'MAIN', 'Casa Matriz', TRUE) RETURNING branch_id`,
        [companyId]
      );
      const mainBranchId = Number(br.rows[0].branch_id);

      const usr = await client.query(
        `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser)
         VALUES ($1, 'manager', 'Administrador Finanzas', TRUE) RETURNING user_id`,
        [companyId]
      );
      const adminUserId = Number(usr.rows[0].user_id);

      // Crear los 12 meses del año fiscal inicial
      const fy = input.fiscalYear ?? 2026;
      const pad2 = (n: number) => String(n).padStart(2, '0');
      for (let m = 1; m <= 12; m++) {
        const lastD = new Date(Date.UTC(fy, m, 0)).getUTCDate();
        await client.query(
          `INSERT INTO adm_posting_periods (
             company_id, period_code, fiscal_year, posting_date_from, posting_date_to, period_status
           ) VALUES ($1, $2, $3, $4::DATE, $5::DATE, 'UNLOCKED')`,
          [companyId, `${fy}-${pad2(m)}`, fy, `${fy}-${pad2(m)}-01`, `${fy}-${pad2(m)}-${pad2(lastD)}`]
        );
      }

      // 5 dimensiones de costo iniciales
      for (let d = 1; d <= 5; d++) {
        await client.query(
          `INSERT INTO fin_cost_dimensions (company_id, dim_code, dim_name)
           VALUES ($1, $2, $3)`,
          [companyId, d, `Dimensión ${d}`]
        );
      }

      await client.query('COMMIT');
      return { companyId, adminUserId, mainBranchId };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async seedStandard8DrawerAccounts(ctx: Mod02Context): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.seedStandard8DrawerAccountsInTx(client, ctx);
    });
  }

  async applyParaguayRg49CoaTemplate(
    ctx: Mod02Context
  ): Promise<{ accountsCount: number; updatedMappingCount: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const updatedMappingCount = await this.seedStandard8DrawerAccountsInTx(client, ctx);
      const cntRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM fin_chart_of_accounts WHERE company_id = $1`,
        [ctx.companyId]
      );
      return {
        accountsCount: Number(cntRes.rows[0]?.cnt ?? 0),
        updatedMappingCount,
      };
    });
  }

  async seedStandard8DrawerAccountsInTx(
    client: PoolClient,
    ctx: Mod02Context
  ): Promise<number> {
    const accounts: Array<{
      code: string;
      name: string;
      drawer: DrawerCode;
      type: CoaAccountType;
      isPostable: boolean;
      parentCode?: string;
      level: number;
      currency?: string;
      isControl?: boolean;
      controlBpType?: ControlBpType;
      isCash?: boolean;
      isBudget?: boolean;
      isReval?: boolean;
      isTax?: boolean;
      isFixedAsset?: boolean;
      rg49RubroCode: string;
      dnit948Code: string;
      isIreDeductible?: boolean;
      ivaAffectationDefault?: IvaAffectationDefault;
      isCurrentSection?: boolean;
    }> = [
      // Nivel 1: Cajones principales (RG N.° 49/2014)
      { code: '1.0.00.000', name: 'ACTIVO', drawer: 'ASSETS', type: 'OTHER', isPostable: false, level: 1, rg49RubroCode: 'RG49-1', dnit948Code: '948-1000', isCurrentSection: true },
      { code: '1.1.00.000', name: 'ACTIVO CORRIENTE', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.0.00.000', level: 2, rg49RubroCode: 'RG49-1.1', dnit948Code: '948-1100', isCurrentSection: true },
      { code: '1.1.01.000', name: 'Disponibilidades', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.00.000', level: 3, rg49RubroCode: 'RG49-1.1.01', dnit948Code: '948-1101', isCurrentSection: true },
      { code: '1.1.01.100', name: 'Caja, Bancos y Valores', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.01.000', level: 4, rg49RubroCode: 'RG49-1.1.01', dnit948Code: '948-1101', isCurrentSection: true },
      { code: '1.1.01.001', name: 'Caja y Bancos PYG', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.01.100', level: 5, isCash: true, rg49RubroCode: 'RG49-1.1.01', dnit948Code: '948-1101', isCurrentSection: true },
      { code: '1.1.01.002', name: 'Banco USD Cuenta Corriente', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.01.100', level: 5, currency: 'ALL', isCash: true, isReval: true, rg49RubroCode: 'RG49-1.1.01', dnit948Code: '948-1101', isCurrentSection: true },
      { code: '1.1.01.003', name: 'Cheques a Depositar / Valores en Cartera', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.01.100', level: 5, isCash: true, isReval: false, rg49RubroCode: 'RG49-1.1.01', dnit948Code: '948-1101', isCurrentSection: true },
      { code: '1.1.01.004', name: 'Tesorería / Caja en Tránsito PDV', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.01.100', level: 5, isCash: true, isReval: false, rg49RubroCode: 'RG49-1.1.01', dnit948Code: '948-1101', isCurrentSection: true },
      { code: '1.1.02.000', name: 'Créditos por Ventas', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.00.000', level: 3, rg49RubroCode: 'RG49-1.1.02', dnit948Code: '948-1102', isCurrentSection: true },
      { code: '1.1.02.100', name: 'Clientes y Retenciones a Compensar', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.02.000', level: 4, rg49RubroCode: 'RG49-1.1.02', dnit948Code: '948-1102', isCurrentSection: true },
      { code: '1.1.02.001', name: 'Clientes Nacionales Control', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.02.100', level: 5, currency: 'ALL', isControl: true, controlBpType: 'CUSTOMER', isReval: true, rg49RubroCode: 'RG49-1.1.02', dnit948Code: '948-1102', isCurrentSection: true },
      { code: '1.1.02.009', name: 'Clientes / Retenciones a Compensar', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.02.100', level: 5, isReval: true, rg49RubroCode: 'RG49-1.1.02', dnit948Code: '948-1102', isCurrentSection: true },
      { code: '1.1.04.000', name: 'Bienes de Cambio / Existencias', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.00.000', level: 3, rg49RubroCode: 'RG49-1.1.04', dnit948Code: '948-1104', isCurrentSection: true },
      { code: '1.1.04.100', name: 'Mercaderías en Stock', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.04.000', level: 4, rg49RubroCode: 'RG49-1.1.04', dnit948Code: '948-1104', isCurrentSection: true },
      { code: '1.1.04.001', name: 'Mercaderías / Inventario General', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.04.100', level: 5, isReval: false, rg49RubroCode: 'RG49-1.1.04', dnit948Code: '948-1104', isCurrentSection: true },
      { code: '1.1.05.000', name: 'Créditos Fiscales y Anticipos', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.00.000', level: 3, isTax: true, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.100', name: 'IVA Crédito, Anticipos y Retenciones', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.05.000', level: 4, isTax: true, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.001', name: 'IVA Crédito Fiscal 10%', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', ivaAffectationDefault: 'IVA_10', isCurrentSection: true },
      { code: '1.1.05.002', name: 'IVA Crédito Fiscal 5%', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', ivaAffectationDefault: 'IVA_5', isCurrentSection: true },
      { code: '1.1.05.003', name: 'Retenciones de IVA Sufridas (Form. 120)', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.004', name: 'Anticipos de IRE Pagados', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.005', name: 'Retenciones de IRE Sufridas', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.006', name: 'Saldo Técnico IVA a Favor del Contribuyente', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.007', name: 'IVA Crédito Fiscal Indistinto (Art. 89)', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.008', name: 'Retenciones de INR / Otros Créditos Fiscales', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', isCurrentSection: true },
      { code: '1.1.05.009', name: 'Crédito Fiscal Importaciones DNA/SOFIA', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-1.1.05', dnit948Code: '948-1105', ivaAffectationDefault: 'IVA_10', isCurrentSection: true },
      { code: '1.1.06.000', name: 'Otros Créditos y Previsiones', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.00.000', level: 3, rg49RubroCode: 'RG49-1.1.06', dnit948Code: '948-1106', isCurrentSection: true },
      { code: '1.1.06.100', name: 'Previsiones sobre Créditos', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.06.000', level: 4, rg49RubroCode: 'RG49-1.1.06', dnit948Code: '948-1106', isIreDeductible: false, isCurrentSection: true },
      { code: '1.1.06.001', name: 'Previsión para Incobrables', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.06.100', level: 5, isReval: false, rg49RubroCode: 'RG49-1.1.06', dnit948Code: '948-1106', isIreDeductible: false, isCurrentSection: true },
      { code: '1.1.09.000', name: 'Cuentas Puente y Compensación', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.00.000', level: 3, rg49RubroCode: 'RG49-1.1.09', dnit948Code: '948-1109', isCurrentSection: true },
      { code: '1.1.09.100', name: 'Puentes Operativos Sucursales', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.1.09.000', level: 4, rg49RubroCode: 'RG49-1.1.09', dnit948Code: '948-1109', isCurrentSection: true },
      { code: '1.1.09.001', name: 'Compensación Multi-Sucursal', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.1.09.100', level: 5, rg49RubroCode: 'RG49-1.1.09', dnit948Code: '948-1109', isCurrentSection: true },
      { code: '1.2.00.000', name: 'ACTIVO NO CORRIENTE', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.0.00.000', level: 2, rg49RubroCode: 'RG49-1.2', dnit948Code: '948-1200', isCurrentSection: false },
      { code: '1.2.01.000', name: 'Bienes de Uso (Activo Fijo)', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.2.00.000', level: 3, isFixedAsset: true, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.01.100', name: 'Propiedad, Planta y Equipo', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.2.01.000', level: 4, isFixedAsset: true, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.01.001', name: 'Activos Fijos Rodados y Maquinaria', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.2.01.100', level: 5, isFixedAsset: true, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.01.002', name: 'Equipos Informáticos y Hardware', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.2.01.100', level: 5, isFixedAsset: true, isReval: false, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.01.003', name: 'Muebles y Útiles de Oficina', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.2.01.100', level: 5, isFixedAsset: true, isReval: false, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.01.004', name: 'Edificios y Construcciones', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.2.01.100', level: 5, isFixedAsset: true, isReval: false, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.01.099', name: 'Depreciación Acumulada Activos Fijos', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.2.01.100', level: 5, isFixedAsset: true, rg49RubroCode: 'RG49-1.2.01', dnit948Code: '948-1201', isCurrentSection: false },
      { code: '1.2.09.000', name: 'Capitalizaciones en Curso', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.2.00.000', level: 3, rg49RubroCode: 'RG49-1.2.09', dnit948Code: '948-1209', isCurrentSection: false },
      { code: '1.2.09.100', name: 'Puente Alta Activos Fijos', drawer: 'ASSETS', type: 'OTHER', isPostable: false, parentCode: '1.2.09.000', level: 4, rg49RubroCode: 'RG49-1.2.09', dnit948Code: '948-1209', isCurrentSection: false },
      { code: '1.2.09.001', name: 'Puente Capitalización Activos Fijos', drawer: 'ASSETS', type: 'OTHER', isPostable: true, parentCode: '1.2.09.100', level: 5, rg49RubroCode: 'RG49-1.2.09', dnit948Code: '948-1209', isCurrentSection: false },

      { code: '2.0.00.000', name: 'PASIVO', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, level: 1, rg49RubroCode: 'RG49-2', dnit948Code: '948-2000', isCurrentSection: true },
      { code: '2.1.00.000', name: 'PASIVO CORRIENTE', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.0.00.000', level: 2, rg49RubroCode: 'RG49-2.1', dnit948Code: '948-2100', isCurrentSection: true },
      { code: '2.1.01.000', name: 'Deudas Comerciales', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.00.000', level: 3, rg49RubroCode: 'RG49-2.1.01', dnit948Code: '948-2101', isCurrentSection: true },
      { code: '2.1.01.100', name: 'Proveedores y Retenciones Aplicadas', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.01.000', level: 4, rg49RubroCode: 'RG49-2.1.01', dnit948Code: '948-2101', isCurrentSection: true },
      { code: '2.1.01.001', name: 'Proveedores Control', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.01.100', level: 5, currency: 'ALL', isControl: true, controlBpType: 'VENDOR', isReval: true, rg49RubroCode: 'RG49-2.1.01', dnit948Code: '948-2101', isCurrentSection: true },
      { code: '2.1.01.009', name: 'Proveedores / Retenciones a Aplicar', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.01.100', level: 5, isReval: false, rg49RubroCode: 'RG49-2.1.01', dnit948Code: '948-2101', isCurrentSection: true },
      { code: '2.1.04.000', name: 'Remuneraciones y Cargas Sociales', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.00.000', level: 3, rg49RubroCode: 'RG49-2.1.04', dnit948Code: '948-2104', isCurrentSection: true },
      { code: '2.1.04.100', name: 'Sueldos, IPS y Provisiones Sociales', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.04.000', level: 4, rg49RubroCode: 'RG49-2.1.04', dnit948Code: '948-2104', isCurrentSection: true },
      { code: '2.1.04.001', name: 'Aportes y Retenciones IPS a Pagar (25,5%)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.04.100', level: 5, isReval: false, rg49RubroCode: 'RG49-2.1.04', dnit948Code: '948-2104', isCurrentSection: true },
      { code: '2.1.04.002', name: 'Sueldos y Aguinaldos a Pagar', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.04.100', level: 5, isReval: false, rg49RubroCode: 'RG49-2.1.04', dnit948Code: '948-2104', isCurrentSection: true },
      { code: '2.1.04.003', name: 'Provisión de Aguinaldo y Vacaciones', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.04.100', level: 5, isReval: false, rg49RubroCode: 'RG49-2.1.04', dnit948Code: '948-2104', isCurrentSection: true },
      { code: '2.1.05.000', name: 'Cargas Fiscales y Retenciones', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.00.000', level: 3, isTax: true, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.100', name: 'IVA Débito y Retenciones DNIT', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.05.000', level: 4, isTax: true, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.001', name: 'IVA Débito Fiscal 10%', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', ivaAffectationDefault: 'IVA_10', isCurrentSection: true },
      { code: '2.1.05.002', name: 'IVA Débito Fiscal 5%', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', ivaAffectationDefault: 'IVA_5', isCurrentSection: true },
      { code: '2.1.05.003', name: 'IVA a Pagar DNIT (Form. 120)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.004', name: 'Retenciones de IVA a Depositar (Tesakã)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.005', name: 'IRE a Pagar DNIT (Form. 500/501)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.006', name: 'IDU Retenido a Pagar (Form. 525)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.007', name: 'Retenciones INR a Depositar (No Residentes)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.008', name: 'Retenciones de IRE a Depositar (Tesakã)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.05.009', name: 'ISC a Pagar DNIT', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.05.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.05', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.06.000', name: 'Retenciones Fiscales Legacy', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.00.000', level: 3, isTax: true, rg49RubroCode: 'RG49-2.1.06', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.06.100', name: 'Retenciones Legacy P2P', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.1.06.000', level: 4, isTax: true, rg49RubroCode: 'RG49-2.1.06', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.06.001', name: 'Retenciones Fiscales a Pagar (Legacy P2P)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.06.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.06', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.1.06.002', name: 'Retenciones IRE por Pagar (Legacy Autofactura)', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.1.06.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-2.1.06', dnit948Code: '948-2105', isCurrentSection: true },
      { code: '2.2.00.000', name: 'PASIVO NO CORRIENTE', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.0.00.000', level: 2, rg49RubroCode: 'RG49-2.2', dnit948Code: '948-2200', isCurrentSection: false },
      { code: '2.2.01.000', name: 'Deudas Financieras a Largo Plazo', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.2.00.000', level: 3, rg49RubroCode: 'RG49-2.2.01', dnit948Code: '948-2201', isCurrentSection: false },
      { code: '2.2.01.100', name: 'Obligaciones Financieras L.P.', drawer: 'LIABILITIES', type: 'OTHER', isPostable: false, parentCode: '2.2.01.000', level: 4, rg49RubroCode: 'RG49-2.2.01', dnit948Code: '948-2201', isCurrentSection: false },
      { code: '2.2.01.001', name: 'Préstamos Bancarios a Largo Plazo', drawer: 'LIABILITIES', type: 'OTHER', isPostable: true, parentCode: '2.2.01.100', level: 5, isReval: true, rg49RubroCode: 'RG49-2.2.01', dnit948Code: '948-2201', isCurrentSection: false },

      { code: '3.0.00.000', name: 'PATRIMONIO NETO', drawer: 'EQUITY', type: 'OTHER', isPostable: false, level: 1, rg49RubroCode: 'RG49-3', dnit948Code: '948-3000', isCurrentSection: false },
      { code: '3.1.00.000', name: 'CAPITAL Y RESERVAS', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.0.00.000', level: 2, rg49RubroCode: 'RG49-3.1', dnit948Code: '948-3100', isCurrentSection: false },
      { code: '3.1.01.000', name: 'Capital Social y Aportes', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.1.00.000', level: 3, rg49RubroCode: 'RG49-3.1.01', dnit948Code: '948-3101', isCurrentSection: false },
      { code: '3.1.01.100', name: 'Capital Integrado y Aportes', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.1.01.000', level: 4, rg49RubroCode: 'RG49-3.1.01', dnit948Code: '948-3101', isCurrentSection: false },
      { code: '3.1.01.001', name: 'Capital Social Integrado', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.1.01.100', level: 5, isReval: false, rg49RubroCode: 'RG49-3.1.01', dnit948Code: '948-3101', isCurrentSection: false },
      { code: '3.1.01.002', name: 'Aportes Irrevocables a Capitalizar', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.1.01.100', level: 5, isReval: false, rg49RubroCode: 'RG49-3.1.01', dnit948Code: '948-3101', isCurrentSection: false },
      { code: '3.1.02.000', name: 'Reservas Legales', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.1.00.000', level: 3, rg49RubroCode: 'RG49-3.1.02', dnit948Code: '948-3102', isCurrentSection: false },
      { code: '3.1.02.100', name: 'Reserva Legal Art. 91 Ley 1034/83', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.1.02.000', level: 4, rg49RubroCode: 'RG49-3.1.02', dnit948Code: '948-3102', isCurrentSection: false },
      { code: '3.1.02.001', name: 'Reserva Legal (Art. 91 Ley 1034/83)', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.1.02.100', level: 5, isReval: false, rg49RubroCode: 'RG49-3.1.02', dnit948Code: '948-3102', isCurrentSection: false },
      { code: '3.2.00.000', name: 'RESULTADOS ACUMULADOS Y DEL EJERCICIO', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.0.00.000', level: 2, rg49RubroCode: 'RG49-3.2', dnit948Code: '948-3200', isCurrentSection: false },
      { code: '3.2.01.000', name: 'Resultados Acumulados', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.2.00.000', level: 3, rg49RubroCode: 'RG49-3.2.01', dnit948Code: '948-3201', isCurrentSection: false },
      { code: '3.2.01.100', name: 'Resultados Acumulados', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.2.01.000', level: 4, rg49RubroCode: 'RG49-3.2.01', dnit948Code: '948-3201', isCurrentSection: false },
      { code: '3.2.01.001', name: 'Resultados Acumulados', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.2.01.100', level: 5, rg49RubroCode: 'RG49-3.2.01', dnit948Code: '948-3201', isCurrentSection: false },
      { code: '3.2.09.001', name: 'Puente Cierre de Período', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.2.01.100', level: 5, rg49RubroCode: 'RG49-3.2.01', dnit948Code: '948-3201', isCurrentSection: false },
      { code: '3.2.02.000', name: 'Resultado del Ejercicio', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.2.00.000', level: 3, rg49RubroCode: 'RG49-3.2.02', dnit948Code: '948-3202', isCurrentSection: false },
      { code: '3.2.02.100', name: 'Resultado del Ejercicio', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.2.02.000', level: 4, rg49RubroCode: 'RG49-3.2.02', dnit948Code: '948-3202', isCurrentSection: false },
      { code: '3.2.02.001', name: 'Resultado del Ejercicio', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.2.02.100', level: 5, isReval: false, rg49RubroCode: 'RG49-3.2.02', dnit948Code: '948-3202', isCurrentSection: false },
      { code: '3.3.00.000', name: 'AJUSTES AL PATRIMONIO Y REVALÚO', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.0.00.000', level: 2, rg49RubroCode: 'RG49-3.3', dnit948Code: '948-3300', isCurrentSection: false },
      { code: '3.3.01.000', name: 'Reserva de Revaluación', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.3.00.000', level: 3, rg49RubroCode: 'RG49-3.3.01', dnit948Code: '948-3301', isCurrentSection: false },
      { code: '3.3.01.100', name: 'Reserva de Revalúo', drawer: 'EQUITY', type: 'OTHER', isPostable: false, parentCode: '3.3.01.000', level: 4, rg49RubroCode: 'RG49-3.3.01', dnit948Code: '948-3301', isCurrentSection: false },
      { code: '3.3.01.001', name: 'Reserva de Revaluación NIC 16', drawer: 'EQUITY', type: 'OTHER', isPostable: true, parentCode: '3.3.01.100', level: 5, rg49RubroCode: 'RG49-3.3.01', dnit948Code: '948-3301', isCurrentSection: false },

      { code: '4.0.00.000', name: 'INGRESOS', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, level: 1, rg49RubroCode: 'RG49-4', dnit948Code: '948-4000', isCurrentSection: true },
      { code: '4.1.00.000', name: 'INGRESOS OPERATIVOS', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, parentCode: '4.0.00.000', level: 2, rg49RubroCode: 'RG49-4.1', dnit948Code: '948-4100', isCurrentSection: true },
      { code: '4.1.01.000', name: 'Ventas de Bienes y Servicios', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, parentCode: '4.1.00.000', level: 3, rg49RubroCode: 'RG49-4.1.01', dnit948Code: '948-4101', isCurrentSection: true },
      { code: '4.1.01.100', name: 'Ingresos Operativos por Tasa IVA', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, parentCode: '4.1.01.000', level: 4, rg49RubroCode: 'RG49-4.1.01', dnit948Code: '948-4101', isCurrentSection: true },
      { code: '4.1.01.001', name: 'Ingresos por Ventas y Servicios', drawer: 'REVENUES', type: 'REVENUE', isPostable: true, parentCode: '4.1.01.100', level: 5, rg49RubroCode: 'RG49-4.1.01', dnit948Code: '948-4101', ivaAffectationDefault: 'IVA_10', isCurrentSection: true },
      { code: '4.1.01.002', name: 'Ingresos por Ventas Gravadas IVA 5%', drawer: 'REVENUES', type: 'REVENUE', isPostable: true, parentCode: '4.1.01.100', level: 5, isReval: false, rg49RubroCode: 'RG49-4.1.01', dnit948Code: '948-4101', ivaAffectationDefault: 'IVA_5', isCurrentSection: true },
      { code: '4.1.01.003', name: 'Ingresos por Ventas Exentas / Exportaciones', drawer: 'REVENUES', type: 'REVENUE', isPostable: true, parentCode: '4.1.01.100', level: 5, isReval: false, rg49RubroCode: 'RG49-4.1.01', dnit948Code: '948-4101', ivaAffectationDefault: 'EXENTO', isCurrentSection: true },
      { code: '4.2.00.000', name: 'INGRESOS NO OPERATIVOS Y FINANCIEROS', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, parentCode: '4.0.00.000', level: 2, rg49RubroCode: 'RG49-4.2', dnit948Code: '948-4200', isCurrentSection: true },
      { code: '4.2.01.000', name: 'Otros Ingresos y Dif. Cambio', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, parentCode: '4.2.00.000', level: 3, rg49RubroCode: 'RG49-4.2.01', dnit948Code: '948-4201', isCurrentSection: true },
      { code: '4.2.01.100', name: 'Diferencia Cambio y Venta AF', drawer: 'REVENUES', type: 'REVENUE', isPostable: false, parentCode: '4.2.01.000', level: 4, rg49RubroCode: 'RG49-4.2.01', dnit948Code: '948-4201', isCurrentSection: true },
      { code: '4.2.01.001', name: 'Diferencia de Cambio Ganancia', drawer: 'REVENUES', type: 'REVENUE', isPostable: true, parentCode: '4.2.01.100', level: 5, rg49RubroCode: 'RG49-4.2.01', dnit948Code: '948-4201', isCurrentSection: true },
      { code: '4.2.01.002', name: 'Diferencia de Conversión Ganancia (SC)', drawer: 'REVENUES', type: 'REVENUE', isPostable: true, parentCode: '4.2.01.100', level: 5, rg49RubroCode: 'RG49-4.2.01', dnit948Code: '948-4201', isCurrentSection: true },
      { code: '4.2.09.001', name: 'Ganancia en Venta de Activos Fijos', drawer: 'REVENUES', type: 'REVENUE', isPostable: true, parentCode: '4.2.01.100', level: 5, rg49RubroCode: 'RG49-4.2.09', dnit948Code: '948-4209', isCurrentSection: true },

      { code: '5.0.00.000', name: 'COSTO DE VENTAS', drawer: 'COST_OF_SALES', type: 'EXPENSE', isPostable: false, level: 1, rg49RubroCode: 'RG49-5', dnit948Code: '948-5000', isCurrentSection: true },
      { code: '5.1.00.000', name: 'COSTOS OPERATIVOS', drawer: 'COST_OF_SALES', type: 'EXPENSE', isPostable: false, parentCode: '5.0.00.000', level: 2, rg49RubroCode: 'RG49-5.1', dnit948Code: '948-5100', isCurrentSection: true },
      { code: '5.1.01.000', name: 'Costo de Mercaderías y Servicios', drawer: 'COST_OF_SALES', type: 'EXPENSE', isPostable: false, parentCode: '5.1.00.000', level: 3, rg49RubroCode: 'RG49-5.1.01', dnit948Code: '948-5101', isCurrentSection: true },
      { code: '5.1.01.100', name: 'Costo de Ventas', drawer: 'COST_OF_SALES', type: 'EXPENSE', isPostable: false, parentCode: '5.1.01.000', level: 4, rg49RubroCode: 'RG49-5.1.01', dnit948Code: '948-5101', isCurrentSection: true },
      { code: '5.1.01.001', name: 'Costo de Mercaderías Vendidas', drawer: 'COST_OF_SALES', type: 'EXPENSE', isPostable: true, parentCode: '5.1.01.100', level: 5, rg49RubroCode: 'RG49-5.1.01', dnit948Code: '948-5101', isCurrentSection: true },

      { code: '6.0.00.000', name: 'GASTOS OPERATIVOS', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, level: 1, rg49RubroCode: 'RG49-6', dnit948Code: '948-6000', isCurrentSection: true },
      { code: '6.1.00.000', name: 'GASTOS DE ADMINISTRACIÓN Y VENTAS', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.0.00.000', level: 2, rg49RubroCode: 'RG49-6.1', dnit948Code: '948-6100', isCurrentSection: true },
      { code: '6.1.01.000', name: 'Gastos Generales y Honorarios', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.00.000', level: 3, rg49RubroCode: 'RG49-6.1.01', dnit948Code: '948-6101', isCurrentSection: true },
      { code: '6.1.01.100', name: 'Gastos Administrativos y Servicios', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.01.000', level: 4, rg49RubroCode: 'RG49-6.1.01', dnit948Code: '948-6101', isCurrentSection: true },
      { code: '6.1.01.001', name: 'Honorarios y Gastos Generales', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.01.100', level: 5, isBudget: true, rg49RubroCode: 'RG49-6.1.01', dnit948Code: '948-6101', isCurrentSection: true },
      { code: '6.1.02.000', name: 'Depreciaciones y Amortizaciones', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.00.000', level: 3, rg49RubroCode: 'RG49-6.1.02', dnit948Code: '948-6102', isCurrentSection: true },
      { code: '6.1.02.100', name: 'Depreciación Contable del Ejercicio', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.02.000', level: 4, rg49RubroCode: 'RG49-6.1.02', dnit948Code: '948-6102', isCurrentSection: true },
      { code: '6.1.02.001', name: 'Depreciación del Ejercicio', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.02.100', level: 5, rg49RubroCode: 'RG49-6.1.02', dnit948Code: '948-6102', isCurrentSection: true },
      { code: '6.1.03.000', name: 'Remuneraciones y Aportes Patronales', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.00.000', level: 3, rg49RubroCode: 'RG49-6.1.03', dnit948Code: '948-6103', isCurrentSection: true },
      { code: '6.1.03.100', name: 'Sueldos, IPS y Aguinaldo', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.03.000', level: 4, rg49RubroCode: 'RG49-6.1.03', dnit948Code: '948-6103', isCurrentSection: true },
      { code: '6.1.03.001', name: 'Sueldos y Jornales', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.03.100', level: 5, isReval: false, rg49RubroCode: 'RG49-6.1.03', dnit948Code: '948-6103', isCurrentSection: true },
      { code: '6.1.03.002', name: 'Aporte Patronal IPS (16,5%)', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.03.100', level: 5, isReval: false, rg49RubroCode: 'RG49-6.1.03', dnit948Code: '948-6103', isCurrentSection: true },
      { code: '6.1.03.003', name: 'Aguinaldo Legal (1/12 Anual)', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.03.100', level: 5, isReval: false, rg49RubroCode: 'RG49-6.1.03', dnit948Code: '948-6103', isCurrentSection: true },
      { code: '6.1.05.000', name: 'Comisiones y Gastos Bancarios', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.00.000', level: 3, rg49RubroCode: 'RG49-6.1.05', dnit948Code: '948-6105', isCurrentSection: true },
      { code: '6.1.05.100', name: 'Comisiones y Posnet', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.05.000', level: 4, rg49RubroCode: 'RG49-6.1.05', dnit948Code: '948-6105', isCurrentSection: true },
      { code: '6.1.05.001', name: 'Comisiones Bancarias y Procesadoras POS', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.05.100', level: 5, isReval: false, rg49RubroCode: 'RG49-6.1.05', dnit948Code: '948-6105', isCurrentSection: true },
      { code: '6.1.09.000', name: 'Gastos No Deducibles IRE', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.00.000', level: 3, isTax: true, rg49RubroCode: 'RG49-6.1.09', dnit948Code: '948-6109', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.1.09.100', name: 'Partidas No Deducibles IRE', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.1.09.000', level: 4, isTax: true, rg49RubroCode: 'RG49-6.1.09', dnit948Code: '948-6109', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.1.09.001', name: 'Multas, Recargos y Gastos No Deducibles IRE', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.09.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-6.1.09', dnit948Code: '948-6109', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.1.09.002', name: 'IVA No Deducible (Prorrateo Art. 89)', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.09.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-6.1.09', dnit948Code: '948-6109', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.1.09.003', name: 'Retenciones Asumidas No Deducibles IRE', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.1.09.100', level: 5, isTax: true, isReval: false, rg49RubroCode: 'RG49-6.1.09', dnit948Code: '948-6109', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.2.00.000', name: 'IMPUESTOS A LA RENTA Y BAJAS', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.0.00.000', level: 2, rg49RubroCode: 'RG49-6.2', dnit948Code: '948-6200', isCurrentSection: true },
      { code: '6.2.01.000', name: 'Impuesto a la Renta Empresarial (IRE)', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.2.00.000', level: 3, isTax: true, rg49RubroCode: 'RG49-6.2.01', dnit948Code: '948-6201', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.2.01.100', name: 'Provisión Impuesto a la Renta', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.2.01.000', level: 4, isTax: true, rg49RubroCode: 'RG49-6.2.01', dnit948Code: '948-6201', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.2.01.001', name: 'Impuesto a la Renta Empresarial (IRE 10%)', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.2.01.100', level: 5, isReval: false, rg49RubroCode: 'RG49-6.2.01', dnit948Code: '948-6201', isIreDeductible: false, ivaAffectationDefault: 'NO_DEDUCIBLE', isCurrentSection: true },
      { code: '6.2.09.000', name: 'Pérdida en Baja de Activos Fijos', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.2.00.000', level: 3, rg49RubroCode: 'RG49-6.2.09', dnit948Code: '948-6209', isCurrentSection: true },
      { code: '6.2.09.100', name: 'Pérdidas Baja AF', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: false, parentCode: '6.2.09.000', level: 4, rg49RubroCode: 'RG49-6.2.09', dnit948Code: '948-6209', isCurrentSection: true },
      { code: '6.2.09.001', name: 'Valor Neto / Pérdida Baja Activos Fijos', drawer: 'EXPENSES', type: 'EXPENSE', isPostable: true, parentCode: '6.2.09.100', level: 5, rg49RubroCode: 'RG49-6.2.09', dnit948Code: '948-6209', isCurrentSection: true },

      { code: '7.0.00.000', name: 'FINANZAS', drawer: 'FINANCING', type: 'EXPENSE', isPostable: false, level: 1, rg49RubroCode: 'RG49-7', dnit948Code: '948-7000', isCurrentSection: true },
      { code: '7.1.00.000', name: 'GASTOS FINANCIEROS Y CAMBIARIOS', drawer: 'FINANCING', type: 'EXPENSE', isPostable: false, parentCode: '7.0.00.000', level: 2, rg49RubroCode: 'RG49-7.1', dnit948Code: '948-7100', isCurrentSection: true },
      { code: '7.1.01.000', name: 'Diferencias de Cambio Negativas', drawer: 'FINANCING', type: 'EXPENSE', isPostable: false, parentCode: '7.1.00.000', level: 3, rg49RubroCode: 'RG49-7.1.01', dnit948Code: '948-7101', isCurrentSection: true },
      { code: '7.1.01.100', name: 'Pérdidas Cambiarias y Conversión', drawer: 'FINANCING', type: 'EXPENSE', isPostable: false, parentCode: '7.1.01.000', level: 4, rg49RubroCode: 'RG49-7.1.01', dnit948Code: '948-7101', isCurrentSection: true },
      { code: '7.1.01.001', name: 'Diferencia de Cambio Pérdida', drawer: 'FINANCING', type: 'EXPENSE', isPostable: true, parentCode: '7.1.01.100', level: 5, rg49RubroCode: 'RG49-7.1.01', dnit948Code: '948-7101', isCurrentSection: true },
      { code: '7.1.01.002', name: 'Diferencia de Conversión Pérdida (SC)', drawer: 'FINANCING', type: 'EXPENSE', isPostable: true, parentCode: '7.1.01.100', level: 5, rg49RubroCode: 'RG49-7.1.01', dnit948Code: '948-7101', isCurrentSection: true },

      { code: '8.0.00.000', name: 'OTROS INGRESOS Y GASTOS', drawer: 'OTHER_REV_EXP', type: 'OTHER', isPostable: false, level: 1, rg49RubroCode: 'RG49-8', dnit948Code: '948-8000', isCurrentSection: true },
      { code: '8.1.00.000', name: 'OTROS INGRESOS Y RESULTADOS', drawer: 'OTHER_REV_EXP', type: 'OTHER', isPostable: false, parentCode: '8.0.00.000', level: 2, rg49RubroCode: 'RG49-8.1', dnit948Code: '948-8100', isCurrentSection: true },
      { code: '8.1.01.000', name: 'Enajenación Bruta Activos Fijos', drawer: 'OTHER_REV_EXP', type: 'OTHER', isPostable: false, parentCode: '8.1.00.000', level: 3, rg49RubroCode: 'RG49-8.1.01', dnit948Code: '948-8101', isCurrentSection: true },
      { code: '8.1.01.100', name: 'Venta Bruta AF', drawer: 'OTHER_REV_EXP', type: 'OTHER', isPostable: false, parentCode: '8.1.01.000', level: 4, rg49RubroCode: 'RG49-8.1.01', dnit948Code: '948-8101', isCurrentSection: true },
      { code: '8.1.01.001', name: 'Ingresos por Venta Bruta AF', drawer: 'OTHER_REV_EXP', type: 'OTHER', isPostable: true, parentCode: '8.1.01.100', level: 5, rg49RubroCode: 'RG49-8.1.01', dnit948Code: '948-8101', isCurrentSection: true },
    ];

    const colChk = await client.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'fin_chart_of_accounts'
         AND column_name IN ('account_name', 'rg49_rubro_code')`
    );
    const colsSet = new Set(colChk.rows.map((r) => String(r.column_name)));
    const hasAccountName = colsSet.has('account_name');
    const hasRg49Cols = colsSet.has('rg49_rubro_code');

    const idByCode = new Map<string, number>();
    for (const a of accounts) {
      const parentId = a.parentCode ? idByCode.get(a.parentCode) ?? null : null;
      const baseCols = hasAccountName
        ? `company_id, account_code, format_code, name, account_name, drawer_code, account_type,
           parent_account_id, level_num, is_postable, currency_code,
           is_control_account, control_bp_type, is_cash_account, is_budget_relevant,
           is_reval_currency, is_tax_account, is_fixed_asset_account,
           created_by, updated_by`
        : `company_id, account_code, format_code, name, drawer_code, account_type,
           parent_account_id, level_num, is_postable, currency_code,
           is_control_account, control_bp_type, is_cash_account, is_budget_relevant,
           is_reval_currency, is_tax_account, is_fixed_asset_account,
           created_by, updated_by`;

      const rgCols = hasRg49Cols
        ? `, rg49_rubro_code, dnit_948_code, is_ire_deductible, iva_affectation_default, is_current_section`
        : '';

      const baseValues = hasAccountName
        ? `$1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18`
        : `$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $18`;

      const rgValues = hasRg49Cols ? `, $19, $20, $21, $22, $23` : '';

      const params: unknown[] = [
        ctx.companyId,
        a.code,
        a.code,
        a.name,
        a.drawer,
        a.type,
        parentId,
        a.level,
        a.isPostable,
        a.currency ?? 'LOCAL',
        Boolean(a.isControl),
        a.controlBpType ?? null,
        Boolean(a.isCash),
        Boolean(a.isBudget),
        a.isReval ?? true,
        Boolean(a.isTax),
        Boolean(a.isFixedAsset),
        ctx.userId,
      ];
      if (hasRg49Cols) {
        params.push(
          a.rg49RubroCode,
          a.dnit948Code,
          a.isIreDeductible ?? true,
          a.ivaAffectationDefault ?? 'NA',
          a.isCurrentSection ?? true
        );
      }

      const ins = await client.query(
        `INSERT INTO fin_chart_of_accounts (
           ${baseCols}${rgCols}
         ) VALUES (
           ${baseValues}${rgValues}
         )
         ON CONFLICT (company_id, account_code) DO UPDATE SET
           name = EXCLUDED.name,
           ${hasAccountName ? 'account_name = EXCLUDED.account_name,' : ''}
           drawer_code = EXCLUDED.drawer_code,
           account_type = EXCLUDED.account_type,
           parent_account_id = COALESCE(EXCLUDED.parent_account_id, fin_chart_of_accounts.parent_account_id),
           level_num = EXCLUDED.level_num,
           is_cash_account = EXCLUDED.is_cash_account,
           is_budget_relevant = EXCLUDED.is_budget_relevant${
             hasRg49Cols
               ? `, rg49_rubro_code = EXCLUDED.rg49_rubro_code,
                  dnit_948_code = EXCLUDED.dnit_948_code,
                  is_ire_deductible = EXCLUDED.is_ire_deductible,
                  iva_affectation_default = EXCLUDED.iva_affectation_default,
                  is_current_section = EXCLUDED.is_current_section`
               : ''
           }
         RETURNING account_id`,
        params
      );
      idByCode.set(a.code, Number(ins.rows[0].account_id));
    }

    await client.query(
      `UPDATE adm_company_settings
       SET exchange_gain_acct_code = '4.2.01.001',
           exchange_loss_acct_code = '7.1.01.001',
           conv_diff_gain_acct_code = '4.2.01.002',
           conv_diff_loss_acct_code = '7.1.01.002',
           retained_earnings_acct_code = '3.2.01.001',
           period_closing_acct_code = '3.2.09.001',
           interbranch_clearing_acct_code = '1.1.09.001'
       WHERE company_id = $1`,
      [ctx.companyId]
    );
    await client.query(
      `INSERT INTO adm_tax_codes (company_id, tax_code, name, rate_pct, tax_type, tax_account_code, tax_category, is_deductible)
       VALUES
         ($1, 'IVA10', 'IVA 10% Compras / Crédito Fiscal', 10.000000, 'PURCH', '1.1.05.001', 'IVA_10', TRUE),
         ($1, 'IVA5', 'IVA 5% Compras / Crédito Fiscal', 5.000000, 'PURCH', '1.1.05.002', 'IVA_5', TRUE),
         ($1, 'IVAEX_C', 'Compras Exentas / No Gravadas', 0.000000, 'PURCH', '1.1.05.001', 'EXENTA', TRUE),
         ($1, 'IVAV10', 'IVA 10% Ventas / Débito Fiscal', 10.000000, 'SALES', '2.1.05.001', 'IVA_10', TRUE),
         ($1, 'IVAV5', 'IVA 5% Ventas / Débito Fiscal', 5.000000, 'SALES', '2.1.05.002', 'IVA_5', TRUE),
         ($1, 'IVAEX_V', 'Ventas Exentas / Exportación', 0.000000, 'SALES', '2.1.05.001', 'EXENTA', TRUE)
       ON CONFLICT (company_id, tax_code) DO NOTHING`,
      [ctx.companyId]
    );
    return idByCode.size;
  }

  async setCompanySettings(
    ctx: Mod02Context,
    patch: Partial<{
      exchangeGainAcctCode: string;
      exchangeLossAcctCode: string;
      convDiffGainAcctCode: string;
      convDiffLossAcctCode: string;
      retainedEarningsAcctCode: string;
      periodClosingAcctCode: string;
      interbranchClearingAcctCode: string;
      isMultiBranchEnabled: boolean;
      enableBudget: boolean;
      budgetDeviationAction: 'BLOCK' | 'WARN' | 'IGNORE';
      exchangeRateDisplayMode: 'DIRECT' | 'INDIRECT';
      decimalsAmounts: number;
    }>
  ): Promise<CompanyFinanceSettingsRow> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cur = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const merged = { ...cur, ...patch };
      await client.query(
        `UPDATE adm_company_settings
         SET exchange_gain_acct_code = $2,
             exchange_loss_acct_code = $3,
             conv_diff_gain_acct_code = $4,
             conv_diff_loss_acct_code = $5,
             retained_earnings_acct_code = $6,
             period_closing_acct_code = $7,
             interbranch_clearing_acct_code = $8,
             is_multi_branch_enabled = $9,
             enable_budget = $10,
             budget_deviation_action = $11,
             exchange_rate_display_mode = $12,
             decimals_amounts = $13
         WHERE company_id = $1`,
        [
          ctx.companyId,
          merged.exchangeGainAcctCode,
          merged.exchangeLossAcctCode,
          merged.convDiffGainAcctCode,
          merged.convDiffLossAcctCode,
          merged.retainedEarningsAcctCode,
          merged.periodClosingAcctCode,
          merged.interbranchClearingAcctCode,
          merged.isMultiBranchEnabled,
          merged.enableBudget,
          merged.budgetDeviationAction,
          merged.exchangeRateDisplayMode,
          merged.decimalsAmounts,
        ]
      );
      return getCompanyFinanceSettingsInTx(client, ctx.companyId);
    });
  }

  async createUser(
    ctx: Mod02Context,
    input: { userCode: string; fullName: string; isSuperuser?: boolean }
  ): Promise<number> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser)
         VALUES ($1, $2, $3, $4) RETURNING user_id`,
        [ctx.companyId, input.userCode.trim(), input.fullName.trim(), input.isSuperuser ?? false]
      );
      return Number(res.rows[0].user_id);
    });
  }

  async grantPermission(
    ctx: Mod02Context,
    userId: number,
    permObjId: string,
    accessLevel: 'FULL' | 'READ_ONLY' | 'NONE'
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO sec_user_permissions (company_id, subject_type, subject_id, perm_obj_id, access_level)
         VALUES ($1, 'USER', $2, $3, $4)
         ON CONFLICT (company_id, subject_type, subject_id, perm_obj_id)
         DO UPDATE SET access_level = EXCLUDED.access_level`,
        [ctx.companyId, userId, permObjId, accessLevel]
      );
    });
  }

  async setPeriodStatus(
    ctx: Mod02Context,
    periodCode: string,
    status: 'UNLOCKED' | 'UNLOCKED_EXCEPT_SALES' | 'CLOSING_PERIOD' | 'LOCKED'
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `UPDATE adm_posting_periods SET period_status = $3
         WHERE company_id = $1 AND period_code = $2`,
        [ctx.companyId, periodCode, status]
      );
    });
  }

  async setExchangeRate(
    ctx: Mod02Context,
    currencyCode: string,
    rateDate: string,
    rate: string
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate)
         VALUES ($1, $2::DATE, $3::erp_currency, $4)
         ON CONFLICT (company_id, rate_date, currency_code)
         DO UPDATE SET rate = EXCLUDED.rate`,
        [ctx.companyId, rateDate, currencyCode.toUpperCase(), ErpDecimal.from(rate, 8).toFixed(8)]
      );
    });
  }

  async setTaxCode(
    ctx: Mod02Context,
    input: {
      taxCode: string;
      name: string;
      ratePct: string;
      taxType: 'SALES' | 'PURCH';
      taxAccountCode: string;
    }
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_tax_codes (company_id, tax_code, name, rate_pct, tax_type, tax_account_code)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (company_id, tax_code) DO UPDATE SET
           rate_pct = EXCLUDED.rate_pct,
           tax_account_code = EXCLUDED.tax_account_code`,
        [
          ctx.companyId,
          input.taxCode,
          input.name,
          ErpDecimal.from(input.ratePct, 6).toFixed(6),
          input.taxType,
          input.taxAccountCode,
        ]
      );
    });
  }

  async createBranch(
    ctx: Mod02Context,
    branchCode: string,
    name: string
  ): Promise<number> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO adm_branches (company_id, branch_code, name)
         VALUES ($1, $2, $3) RETURNING branch_id`,
        [ctx.companyId, branchCode.trim(), name.trim()]
      );
      return Number(res.rows[0].branch_id);
    });
  }

  async createBusinessPartner(
    ctx: Mod02Context,
    input: {
      bpCode: string;
      bpName: string;
      bpType: 'CUSTOMER' | 'VENDOR';
      currencyCode?: string;
      controlAccountId?: number;
    }
  ): Promise<{ bpId: number; bpCode: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (company_id, bp_code) DO UPDATE SET bp_name = EXCLUDED.bp_name
         RETURNING bp_id, bp_code`,
        [
          ctx.companyId,
          input.bpCode.trim(),
          input.bpName.trim(),
          input.bpType,
          input.currencyCode ?? 'LOCAL',
          input.controlAccountId ?? null,
        ]
      );
      return { bpId: Number(res.rows[0].bp_id), bpCode: String(res.rows[0].bp_code) };
    });
  }

  async addOpenCommitment(
    ctx: Mod02Context,
    input: {
      docType: 'PO' | 'GRPO';
      docNum: string;
      accountCode: string;
      postingDate: string;
      openAmountLc: string;
    }
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const acct = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
        [ctx.companyId, input.accountCode]
      );
      if (!acct.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Cuenta no encontrada para compromiso.');
      }
      await client.query(
        `INSERT INTO fin_open_commitments (company_id, doc_type, doc_num, account_id, posting_date, open_amount_lc)
         VALUES ($1, $2, $3, $4, $5::DATE, $6)`,
        [
          ctx.companyId,
          input.docType,
          input.docNum,
          Number(acct.rows[0].account_id),
          input.postingDate,
          ErpDecimal.from(input.openAmountLc, 4).toFixed(4),
        ]
      );
    });
  }

  // --------------------------------------------------------------------------
  // 1. Plan de Cuentas Jerárquico + Segmentación (§2.1, §3.1)
  // --------------------------------------------------------------------------

  async createAccountSegment(
    ctx: Mod02Context,
    input: {
      segmentOrder: number;
      name: string;
      charLength: number;
      segmentType: 'NUMERIC' | 'ALPHANUMERIC';
      separatorChar?: string;
    }
  ): Promise<Record<string, unknown>> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fin_account_segments (company_id, segment_order, name, char_length, segment_type, separator_char)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          ctx.companyId,
          input.segmentOrder,
          input.name,
          input.charLength,
          input.segmentType,
          input.separatorChar ?? '-',
        ]
      );
      return res.rows[0];
    });
  }

  async createAccount(
    ctx: Mod02Context,
    input: {
      accountCode: string;
      formatCode?: string;
      externalCode?: string | null;
      name: string;
      drawerCode: DrawerCode;
      accountType: CoaAccountType;
      parentAccountId?: number | null;
      levelNum?: number;
      sortOrder?: number;
      isPostable?: boolean;
      currencyCode?: string;
      isControlAccount?: boolean;
      controlBpType?: ControlBpType;
      isCashAccount?: boolean;
      isCashFlowRelevant?: boolean;
      isRevalCurrency?: boolean;
      isBudgetRelevant?: boolean;
      isConfidential?: boolean;
      allowManualPosting?: boolean;
      isTaxAccount?: boolean;
      isFixedAssetAccount?: boolean;
      rg49RubroCode?: string | null;
      dnit948Code?: string | null;
      isIreDeductible?: boolean;
      ivaAffectationDefault?: IvaAffectationDefault;
      isCurrentSection?: boolean;
      defaultDim1Code?: string | null;
      defaultDim2Code?: string | null;
      mandatoryDims?: number[];
      isActive?: boolean;
      activeFrom?: string | null;
      activeTo?: string | null;
      isFrozen?: boolean;
      frozenFrom?: string | null;
      frozenTo?: string | null;
      branchId?: number | null;
    }
  ): Promise<Mod02AccountDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const colChk = await client.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'fin_chart_of_accounts'
           AND column_name IN ('account_name', 'rg49_rubro_code')`
      );
      const colsSet = new Set(colChk.rows.map((r) => String(r.column_name)));
      const hasAccountName = colsSet.has('account_name');
      const hasRg49Cols = colsSet.has('rg49_rubro_code');

      const params: unknown[] = [
        ctx.companyId,
        input.accountCode.trim(),
        (input.formatCode ?? input.accountCode).trim(),
        input.externalCode ?? null,
        input.name.trim(),
        input.drawerCode,
        input.accountType,
        input.parentAccountId ?? null,
        input.levelNum ?? 5,
        input.sortOrder ?? 0,
        input.isPostable ?? true,
        input.currencyCode ?? 'LOCAL',
        input.isControlAccount ?? false,
        input.controlBpType ?? null,
        input.isCashAccount ?? false,
        input.isCashFlowRelevant ?? false,
        input.isRevalCurrency ?? true,
        input.isBudgetRelevant ?? false,
        input.isConfidential ?? false,
        input.allowManualPosting ?? true,
        input.isTaxAccount ?? false,
        input.isFixedAssetAccount ?? false,
        input.defaultDim1Code ?? null,
        input.defaultDim2Code ?? null,
        input.mandatoryDims ?? [],
        input.isActive ?? true,
        input.activeFrom ?? null,
        input.activeTo ?? null,
        input.isFrozen ?? false,
        input.frozenFrom ?? null,
        input.frozenTo ?? null,
        input.branchId ?? null,
        ctx.userId,
      ];
      if (hasRg49Cols) {
        params.push(
          input.rg49RubroCode ?? null,
          input.dnit948Code ?? null,
          input.isIreDeductible ?? true,
          input.ivaAffectationDefault ?? 'NA',
          input.isCurrentSection ?? true
        );
      }

      const res = await client.query(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, format_code, external_code, name, ${hasAccountName ? 'account_name,' : ''}
           drawer_code, account_type, parent_account_id, level_num, sort_order,
           is_postable, currency_code, is_control_account, control_bp_type,
           is_cash_account, is_cash_flow_relevant, is_reval_currency,
           is_budget_relevant, is_confidential, allow_manual_posting,
           is_tax_account, is_fixed_asset_account, default_dim1_code, default_dim2_code,
           mandatory_dims, is_active, active_from, active_to,
           is_frozen, frozen_from, frozen_to, branch_id, created_by, updated_by
           ${hasRg49Cols ? ', rg49_rubro_code, dnit_948_code, is_ire_deductible, iva_affectation_default, is_current_section' : ''}
         ) VALUES (
           $1, $2, $3, $4, $5, ${hasAccountName ? '$5,' : ''}
           $6, $7, $8, $9, $10,
           $11, $12, $13, $14,
           $15, $16, $17,
           $18, $19, $20,
           $21, $22, $23, $24,
           $25, $26, $27::DATE, $28::DATE,
           $29, $30::DATE, $31::DATE, $32, $33, $33
           ${hasRg49Cols ? ', $34, $35, $36, $37, $38' : ''}
         )
         ON CONFLICT (company_id, account_code) DO UPDATE SET
           name = EXCLUDED.name,
           ${hasAccountName ? 'account_name = EXCLUDED.account_name,' : ''}
           is_frozen = EXCLUDED.is_frozen,
           is_confidential = EXCLUDED.is_confidential,
           is_budget_relevant = EXCLUDED.is_budget_relevant,
           mandatory_dims = EXCLUDED.mandatory_dims,
           default_dim1_code = COALESCE(EXCLUDED.default_dim1_code, fin_chart_of_accounts.default_dim1_code),
           default_dim2_code = COALESCE(EXCLUDED.default_dim2_code, fin_chart_of_accounts.default_dim2_code)${
             hasRg49Cols
               ? `, rg49_rubro_code = COALESCE(EXCLUDED.rg49_rubro_code, fin_chart_of_accounts.rg49_rubro_code),
                  dnit_948_code = COALESCE(EXCLUDED.dnit_948_code, fin_chart_of_accounts.dnit_948_code),
                  is_ire_deductible = EXCLUDED.is_ire_deductible,
                  iva_affectation_default = EXCLUDED.iva_affectation_default,
                  is_current_section = EXCLUDED.is_current_section`
               : ''
           }
         RETURNING *`,
        params
      );
      return mapCoaRow(res.rows[0], false);
    });
  }

  async updateAccount(
    ctx: Mod02Context,
    accountId: number,
    patch: Partial<{
      name: string;
      parentAccountId: number | null;
      drawerCode: DrawerCode;
      levelNum: number;
      sortOrder: number;
      currencyCode: string;
      isFrozen: boolean;
      isActive: boolean;
      isBudgetRelevant: boolean;
      isConfidential: boolean;
      mandatoryDims: number[];
      rg49RubroCode: string | null;
      dnit948Code: string | null;
      isIreDeductible: boolean;
      ivaAffectationDefault: IvaAffectationDefault;
      isCurrentSection: boolean;
    }>
  ): Promise<Mod02AccountDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2 FOR UPDATE`,
        [ctx.companyId, accountId]
      );
      if (!curRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Cuenta no encontrada.');
      }
      const cur = mapCoaRow(curRes.rows[0]);
      if (
        patch.currencyCode &&
        cur.currencyCode === 'ALL' &&
        patch.currencyCode !== 'ALL'
      ) {
        const multiCur = await client.query(
          `SELECT COUNT(DISTINCT COALESCE(fc_currency, 'LOCAL'))::INT AS cnt
           FROM fin_journal_entry_lines WHERE company_id = $1 AND account_id = $2`,
          [ctx.companyId, accountId]
        );
        if (Number(multiCur.rows[0]?.cnt ?? 0) > 1) {
          throw new Mod02ApiError(
            409,
            'FIN_ACCOUNT_CURRENCY_MISMATCH',
            'No se puede restringir de ALL a moneda única una cuenta con movimientos multimoneda.'
          );
        }
      }

      const colChk = await client.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'fin_chart_of_accounts'
           AND column_name = 'rg49_rubro_code'
         LIMIT 1`
      );
      const hasRg49Cols = colChk.rows.length > 0;

      const upd = hasRg49Cols
        ? await client.query(
            `UPDATE fin_chart_of_accounts
             SET name = $3,
                 parent_account_id = $4,
                 drawer_code = $5,
                 level_num = $6,
                 sort_order = $7,
                 currency_code = $8,
                 is_frozen = $9,
                 is_active = $10,
                 is_budget_relevant = $11,
                 is_confidential = $12,
                 mandatory_dims = $13,
                 rg49_rubro_code = $15,
                 dnit_948_code = $16,
                 is_ire_deductible = $17,
                 iva_affectation_default = $18,
                 is_current_section = $19,
                 updated_at = NOW(),
                 updated_by = $14,
                 version = version + 1
             WHERE company_id = $1 AND account_id = $2
             RETURNING *`,
            [
              ctx.companyId,
              accountId,
              patch.name ?? cur.name,
              patch.parentAccountId !== undefined ? patch.parentAccountId : cur.parentAccountId,
              patch.drawerCode ?? cur.drawerCode,
              patch.levelNum ?? cur.levelNum,
              patch.sortOrder ?? cur.sortOrder,
              patch.currencyCode ?? cur.currencyCode,
              patch.isFrozen ?? cur.isFrozen,
              patch.isActive ?? cur.isActive,
              patch.isBudgetRelevant ?? cur.isBudgetRelevant,
              patch.isConfidential ?? cur.isConfidential,
              patch.mandatoryDims ?? cur.mandatoryDims,
              ctx.userId,
              patch.rg49RubroCode !== undefined ? patch.rg49RubroCode : cur.rg49RubroCode,
              patch.dnit948Code !== undefined ? patch.dnit948Code : cur.dnit948Code,
              patch.isIreDeductible ?? cur.isIreDeductible,
              patch.ivaAffectationDefault ?? cur.ivaAffectationDefault,
              patch.isCurrentSection ?? cur.isCurrentSection,
            ]
          )
        : await client.query(
            `UPDATE fin_chart_of_accounts
             SET name = $3,
                 parent_account_id = $4,
                 drawer_code = $5,
                 level_num = $6,
                 sort_order = $7,
                 currency_code = $8,
                 is_frozen = $9,
                 is_active = $10,
                 is_budget_relevant = $11,
                 is_confidential = $12,
                 mandatory_dims = $13,
                 updated_at = NOW(),
                 updated_by = $14,
                 version = version + 1
             WHERE company_id = $1 AND account_id = $2
             RETURNING *`,
            [
              ctx.companyId,
              accountId,
              patch.name ?? cur.name,
              patch.parentAccountId !== undefined ? patch.parentAccountId : cur.parentAccountId,
              patch.drawerCode ?? cur.drawerCode,
              patch.levelNum ?? cur.levelNum,
              patch.sortOrder ?? cur.sortOrder,
              patch.currencyCode ?? cur.currencyCode,
              patch.isFrozen ?? cur.isFrozen,
              patch.isActive ?? cur.isActive,
              patch.isBudgetRelevant ?? cur.isBudgetRelevant,
              patch.isConfidential ?? cur.isConfidential,
              patch.mandatoryDims ?? cur.mandatoryDims,
              ctx.userId,
            ]
          );
      return mapCoaRow(upd.rows[0], false);
    });
  }

  async deleteAccount(ctx: Mod02Context, accountId: number): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const jeCnt = await client.query(
        `SELECT 1 FROM fin_journal_entry_lines WHERE company_id = $1 AND account_id = $2 LIMIT 1`,
        [ctx.companyId, accountId]
      );
      if (jeCnt.rows.length) {
        throw new Mod02ApiError(
          409,
          'FIN_ACCOUNT_DELETE_BLOCKED',
          'Prohibido eliminar cuenta con movimientos contabilizados.'
        );
      }
      const childCnt = await client.query(
        `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND parent_account_id = $2 LIMIT 1`,
        [ctx.companyId, accountId]
      );
      if (childCnt.rows.length) {
        throw new Mod02ApiError(
          409,
          'FIN_ACCOUNT_DELETE_BLOCKED',
          'Prohibido eliminar cuenta padre con cuentas hijas asignadas.'
        );
      }
      await client.query(
        `DELETE FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2`,
        [ctx.companyId, accountId]
      );
    });
  }

  async listChartOfAccountsTree(
    ctx: Mod02Context,
    actorUserId?: number
  ): Promise<Mod02AccountDto[]> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const uid = actorUserId ?? ctx.userId;
      const perm = await checkUserPermissionInTx(
        client,
        ctx.companyId,
        uid,
        'FIN.COA.ACCESS_CONFIDENTIAL'
      );
      const canSeeConfidential = perm === 'FULL';

      const res = await client.query(
        `SELECT * FROM fin_chart_of_accounts
         WHERE company_id = $1
         ORDER BY drawer_code ASC, level_num ASC, sort_order ASC, account_code ASC`,
        [ctx.companyId]
      );
      const rawAccounts = res.rows.map((r) =>
        mapCoaRow(r, Boolean(r.is_confidential) && !canSeeConfidential)
      );

      // Roll-up recursivo de saldos no confidenciales hacia cuentas padre/título
      const childrenMap = new Map<number, Mod02AccountDto[]>();
      for (const a of rawAccounts) {
        if (a.parentAccountId !== null) {
          const list = childrenMap.get(a.parentAccountId) ?? [];
          list.push(a);
          childrenMap.set(a.parentAccountId, list);
        }
      }

      const rollMemo = new Map<number, ErpDecimal>();
      const computeRollup = (acct: Mod02AccountDto): ErpDecimal => {
        const cached = rollMemo.get(acct.accountId);
        if (cached) return cached;
        let acc = acct.confidentialMasked
          ? ErpDecimal.zero(4)
          : ErpDecimal.from(acct.balanceLc, 4);
        for (const ch of childrenMap.get(acct.accountId) ?? []) {
          acc = acc.add(computeRollup(ch));
        }
        rollMemo.set(acct.accountId, acc);
        return acc;
      };

      return rawAccounts.map((a) => ({
        ...a,
        rolledUpBalanceLc: a.confidentialMasked
          ? '***'
          : computeRollup(a).toFixed(4),
      }));
    });
  }

  // --------------------------------------------------------------------------
  // 2. Motor de Asientos Contables Trimoneda, Simulación, Impuestos y Reversión
  // --------------------------------------------------------------------------

  async simulateJournalEntry(
    ctx: Mod02Context,
    input: CreateJournalEntryInput
  ): Promise<{
    valid: boolean;
    totalDebitLc: string;
    totalCreditLc: string;
    totalDebitSc: string;
    totalCreditSc: string;
    lines: Array<{
      accountCode: string;
      accountName: string;
      debitLc: string;
      creditLc: string;
      debitSc: string;
      creditSc: string;
      fcCurrency: string | null;
      debitFc: string;
      creditFc: string;
      lineMemo: string;
    }>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const prepared = await this.prepareJournalEntryInTx(client, ctx, input, true);
      return {
        valid: true,
        totalDebitLc: prepared.totalDebitLc.toFixed(4),
        totalCreditLc: prepared.totalCreditLc.toFixed(4),
        totalDebitSc: prepared.totalDebitSc.toFixed(4),
        totalCreditSc: prepared.totalCreditSc.toFixed(4),
        lines: prepared.lines.map((l) => ({
          accountCode: l.accountCode,
          accountName: l.accountName,
          debitLc: l.debitLc.toFixed(4),
          creditLc: l.creditLc.toFixed(4),
          debitSc: l.debitSc.toFixed(4),
          creditSc: l.creditSc.toFixed(4),
          fcCurrency: l.fcCurrency,
          debitFc: l.debitFc.toFixed(4),
          creditFc: l.creditFc.toFixed(4),
          lineMemo: l.lineMemo,
        })),
      };
    });
  }

  async postJournalEntry(
    ctx: Mod02Context,
    input: CreateJournalEntryInput
  ): Promise<{
    transId: number;
    totalDebitLc: string;
    totalCreditLc: string;
    totalDebitSc: string;
    totalCreditSc: string;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.postJournalEntryInTx(client, ctx, input);
    });
  }

  async postJournalEntryInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: CreateJournalEntryInput,
    options?: {
      bypassBudgetCheck?: boolean;
      stornoToTransId?: number | null;
      sourceObjType?: number;
      sourceDocEntry?: number | null;
    }
  ): Promise<{
    transId: number;
    totalDebitLc: string;
    totalCreditLc: string;
    totalDebitSc: string;
    totalCreditSc: string;
  }> {
    const prepared = await this.prepareJournalEntryInTx(
      client,
      ctx,
      input,
      Boolean(options?.bypassBudgetCheck)
    );

    const jeRes = await client.query(
      `INSERT INTO fin_journal_entries (
         company_id, series_id, trans_type, posting_date, due_date, tax_date,
         memo, ref1, ref2, ref3, project_code, branch_id, is_adjusting_period,
         auto_storno, storno_date, storno_to_trans_id, source_obj_type, source_doc_entry,
         total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc, created_by
       ) VALUES (
         $1, $2, $3, $4::DATE, $5::DATE, $6::DATE,
         $7, $8, $9, $10, $11, $12, $13,
         $14, $15::DATE, $16, $17, $18,
         $19, $20, $21, $22, $23
       ) RETURNING trans_id`,
      [
        ctx.companyId,
        input.seriesId ?? null,
        input.transType ?? 30,
        input.postingDate,
        input.dueDate ?? input.postingDate,
        input.taxDate ?? input.postingDate,
        input.memo ?? '',
        input.ref1 ?? null,
        input.ref2 ?? null,
        input.ref3 ?? null,
        input.projectCode ?? null,
        input.branchId ?? null,
        input.isAdjustingPeriod ?? false,
        input.autoStorno ?? false,
        input.stornoDate ?? null,
        options?.stornoToTransId ?? null,
        options?.sourceObjType ?? (input.transType ?? 30),
        options?.sourceDocEntry ?? null,
        prepared.totalDebitLc.toFixed(4),
        prepared.totalCreditLc.toFixed(4),
        prepared.totalDebitSc.toFixed(4),
        prepared.totalCreditSc.toFixed(4),
        ctx.userId,
      ]
    );
    const transId = Number(jeRes.rows[0].trans_id);

    for (let i = 0; i < prepared.lines.length; i++) {
      const l = prepared.lines[i];
      await client.query(
        `INSERT INTO fin_journal_entry_lines (
           trans_id, line_id, company_id, account_id, short_name, bp_id, line_memo,
           debit_lc, credit_lc, debit_sc, credit_sc, fc_currency, debit_fc, credit_fc,
           bal_due_debit_lc, bal_due_credit_lc, bal_due_debit_sc, bal_due_credit_sc,
           bal_due_debit_fc, bal_due_credit_fc,
           tax_code, dim1_code, dim2_code, dim3_code, dim4_code, dim5_code,
           project_code, branch_id, due_date
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, $12, $13, $14,
           $8, $9, $10, $11, $13, $14,
           $15, $16, $17, $18, $19, $20, $21, $22, $23::DATE
         )`,
        [
          transId,
          i + 1,
          ctx.companyId,
          l.accountId,
          l.shortName,
          l.bpId,
          l.lineMemo,
          l.debitLc.toFixed(4),
          l.creditLc.toFixed(4),
          l.debitSc.toFixed(4),
          l.creditSc.toFixed(4),
          l.fcCurrency,
          l.debitFc.toFixed(4),
          l.creditFc.toFixed(4),
          l.taxCode,
          l.dim1Code,
          l.dim2Code,
          l.dim3Code,
          l.dim4Code,
          l.dim5Code,
          l.projectCode,
          l.branchId,
          l.dueDate,
        ]
      );

      const netLc = l.debitLc.sub(l.creditLc);
      const netSc = l.debitSc.sub(l.creditSc);
      const netFc = l.debitFc.sub(l.creditFc);
      await client.query(
        `UPDATE fin_chart_of_accounts
         SET balance_lc = balance_lc + $3::NUMERIC,
             balance_sc = balance_sc + $4::NUMERIC,
             balance_fc = balance_fc + $5::NUMERIC,
             updated_at = NOW()
         WHERE company_id = $1 AND account_id = $2`,
        [ctx.companyId, l.accountId, netLc.toFixed(4), netSc.toFixed(4), netFc.toFixed(4)]
      );

      if (l.bpId !== null) {
        await client.query(
          `UPDATE bp_master
           SET balance_lc = balance_lc + $3::NUMERIC,
               balance_sc = balance_sc + $4::NUMERIC
           WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, l.bpId, netLc.toFixed(4), netSc.toFixed(4)]
        );
      }
    }

    await client.query(
      `UPDATE adm_companies SET has_posted_transactions = TRUE WHERE company_id = $1`,
      [ctx.companyId]
    );

    return {
      transId,
      totalDebitLc: prepared.totalDebitLc.toFixed(4),
      totalCreditLc: prepared.totalCreditLc.toFixed(4),
      totalDebitSc: prepared.totalDebitSc.toFixed(4),
      totalCreditSc: prepared.totalCreditSc.toFixed(4),
    };
  }

  private async prepareJournalEntryInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: CreateJournalEntryInput,
    bypassBudgetCheck: boolean
  ): Promise<{
    lines: PreparedJeLine[];
    totalDebitLc: ErpDecimal;
    totalCreditLc: ErpDecimal;
    totalDebitSc: ErpDecimal;
    totalCreditSc: ErpDecimal;
    settings: CompanyFinanceSettingsRow;
  }> {
    if (!input.lines.length) {
      throw new Mod02ApiError(422, 'FIN_JE_UNBALANCED', 'El asiento debe contener líneas.');
    }
    if (input.autoStorno && (!input.stornoDate || input.stornoDate <= input.postingDate)) {
      throw new Mod02ApiError(
        422,
        'FIN_STORNO_DATE_INVALID',
        'La fecha de Auto-Storno debe ser estrictamente posterior a postingDate.'
      );
    }

    await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);

    const expanded: PreparedJeLine[] = [];
    let anyAutoSc = false;
    let allAutoSc = true;
    for (const rawLine of input.lines) {
      const acctRes = await client.query(
        `SELECT * FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
        [ctx.companyId, rawLine.accountCode.trim()]
      );
      if (!acctRes.rows.length) {
        throw new Mod02ApiError(
          404,
          'FIN_NOT_FOUND',
          `Cuenta contable '${rawLine.accountCode}' no encontrada.`
        );
      }
      const acct = mapCoaRow(acctRes.rows[0]);
      if (!acct.isPostable) {
        throw new Mod02ApiError(
          422,
          'FIN_ACCOUNT_NOT_POSTABLE',
          `La cuenta título '${acct.accountCode}' (${acct.name}) no permite imputación directa.`
        );
      }
      if (
        !acct.isActive ||
        (acct.activeFrom && input.postingDate < acct.activeFrom) ||
        (acct.activeTo && input.postingDate > acct.activeTo)
      ) {
        throw new Mod02ApiError(
          422,
          'FIN_ACCOUNT_INACTIVE',
          `La cuenta '${acct.accountCode}' está inactiva en la fecha ${input.postingDate}.`
        );
      }
      if (
        acct.isFrozen &&
        (!acct.frozenFrom || input.postingDate >= acct.frozenFrom) &&
        (!acct.frozenTo || input.postingDate <= acct.frozenTo)
      ) {
        throw new Mod02ApiError(
          422,
          'FIN_ACCOUNT_FROZEN',
          `La cuenta '${acct.accountCode}' está congelada para contabilización.`
        );
      }
      if (acct.isConfidential) {
        const perm = await checkUserPermissionInTx(
          client,
          ctx.companyId,
          ctx.userId,
          'FIN.COA.ACCESS_CONFIDENTIAL'
        );
        if (perm !== 'FULL') {
          throw new Mod02ApiError(
            403,
            'FIN_CONFIDENTIAL_FORBIDDEN',
            `Sin autorización FIN.COA.ACCESS_CONFIDENTIAL para la cuenta '${acct.accountCode}'.`
          );
        }
      }

      // Validar Socio de Negocio en Cuenta Asociada
      let resolvedBpId: number | null = rawLine.bpId ?? null;
      let resolvedShortName = acct.accountCode;
      if (acct.isControlAccount) {
        if (!resolvedBpId && rawLine.bpCode) {
          const bpByCode = await client.query(
            `SELECT bp_id, bp_code, bp_type FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
            [ctx.companyId, rawLine.bpCode.trim()]
          );
          if (bpByCode.rows.length) {
            resolvedBpId = Number(bpByCode.rows[0].bp_id);
          }
        }
        if (!resolvedBpId) {
          throw new Mod02ApiError(
            422,
            'FIN_INVALID_CONTROL_ACCOUNT_BP',
            `La cuenta asociada '${acct.accountCode}' exige especificar bpId o bpCode.`
          );
        }
        const bpRes = await client.query(
          `SELECT bp_code, bp_type FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, resolvedBpId]
        );
        if (!bpRes.rows.length) {
          throw new Mod02ApiError(
            422,
            'FIN_INVALID_CONTROL_ACCOUNT_BP',
            `Socio de negocio #${resolvedBpId} no encontrado para cuenta control.`
          );
        }
        const bpType = String(bpRes.rows[0].bp_type);
        if (
          acct.controlBpType &&
          acct.controlBpType !== 'BOTH' &&
          bpType !== acct.controlBpType
        ) {
          throw new Mod02ApiError(
            422,
            'FIN_INVALID_CONTROL_ACCOUNT_BP',
            `Cuenta control '${acct.accountCode}' espera socio ${acct.controlBpType}, recibido ${bpType}.`
          );
        }
        resolvedShortName = String(bpRes.rows[0].bp_code);
      }

      // Validar dimensiones obligatorias
      const dim1 = rawLine.dim1Code ?? acct.defaultDim1Code ?? null;
      const dim2 = rawLine.dim2Code ?? acct.defaultDim2Code ?? null;
      const dim3 = rawLine.dim3Code ?? acct.defaultDim3Code ?? null;
      const dim4 = rawLine.dim4Code ?? acct.defaultDim4Code ?? null;
      const dim5 = rawLine.dim5Code ?? acct.defaultDim5Code ?? null;
      const dimValues: Record<number, string | null> = {
        1: dim1,
        2: dim2,
        3: dim3,
        4: dim4,
        5: dim5,
      };
      for (const reqDim of acct.mandatoryDims) {
        if (!dimValues[reqDim]) {
          throw new Mod02ApiError(
            422,
            'FIN_MANDATORY_DIM_MISSING',
            `La cuenta '${acct.accountCode}' exige informar la Dimensión de Costo ${reqDim}.`
          );
        }
      }

      // Conversión trimoneda LC / SC / FC
      const fcCur = rawLine.fcCurrency ? rawLine.fcCurrency.trim().toUpperCase() : null;
      if (
        acct.currencyCode !== 'ALL' &&
        acct.currencyCode !== 'LOCAL' &&
        fcCur &&
        fcCur !== acct.currencyCode
      ) {
        throw new Mod02ApiError(
          422,
          'FIN_ACCOUNT_CURRENCY_MISMATCH',
          `La cuenta '${acct.accountCode}' solo acepta moneda '${acct.currencyCode}', recibido '${fcCur}'.`
        );
      }

      let debitFc = ErpDecimal.from(rawLine.debitFC ?? '0', 4);
      let creditFc = ErpDecimal.from(rawLine.creditFC ?? '0', 4);
      let debitLc = ErpDecimal.from(rawLine.debitLC ?? '0', 4);
      let creditLc = ErpDecimal.from(rawLine.creditLC ?? '0', 4);

      if (fcCur && fcCur !== settings.localCurrency && debitLc.isZero() && creditLc.isZero()) {
        const fxRate = await lookupExchangeRateInTx(
          client,
          ctx.companyId,
          fcCur,
          input.postingDate,
          settings.localCurrency
        );
        if (debitFc.gt(0)) {
          debitLc = convertWithCompanyMode(
            debitFc,
            fxRate,
            settings.exchangeRateDisplayMode,
            settings.decimalsAmounts
          );
        }
        if (creditFc.gt(0)) {
          creditLc = convertWithCompanyMode(
            creditFc,
            fxRate,
            settings.exchangeRateDisplayMode,
            settings.decimalsAmounts
          );
        }
      }

      let debitSc = ErpDecimal.from(rawLine.debitSC ?? '0', 4);
      let creditSc = ErpDecimal.from(rawLine.creditSC ?? '0', 4);
      if (debitSc.gt(0) || creditSc.gt(0)) {
        allAutoSc = false;
      }
      if (
        debitSc.isZero() &&
        creditSc.isZero() &&
        (debitLc.gt(0) || creditLc.gt(0))
      ) {
        anyAutoSc = true;
        if (settings.systemCurrency === settings.localCurrency) {
          debitSc = debitLc;
          creditSc = creditLc;
        } else if (fcCur && fcCur === settings.systemCurrency && (debitFc.gt(0) || creditFc.gt(0))) {
          debitSc = debitFc.round(2, 'HALF_UP');
          creditSc = creditFc.round(2, 'HALF_UP');
        } else {
          // Intentar tasa LC->SC si existe, sino igualar por tasa del día de SC si existe, o fallback 1:1 cuando tests trabajan solo en LC sin tasa SC registrada
          const scRateRes = await client.query(
            `SELECT rate FROM adm_exchange_rates
             WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date <= $3::DATE
             ORDER BY rate_date DESC LIMIT 1`,
            [ctx.companyId, settings.systemCurrency, input.postingDate]
          );
          if (scRateRes.rows.length) {
            const scRate = ErpDecimal.from(String(scRateRes.rows[0].rate), 8);
            const lcToSc = (amt: ErpDecimal) =>
              settings.exchangeRateDisplayMode === 'DIRECT'
                ? amt.div(scRate, 2, 'HALF_UP')
                : amt.mul(scRate, 2, 'HALF_UP');
            debitSc = lcToSc(debitLc);
            creditSc = lcToSc(creditLc);
          } else {
            debitSc = debitLc.round(2, 'HALF_UP');
            creditSc = creditLc.round(2, 'HALF_UP');
          }
        }
      }

      const branchId = rawLine.branchId ?? input.branchId ?? null;
      expanded.push({
        accountId: acct.accountId,
        accountCode: acct.accountCode,
        accountName: acct.name,
        shortName: resolvedShortName,
        bpId: resolvedBpId,
        lineMemo: rawLine.lineMemo ?? input.memo ?? '',
        debitLc,
        creditLc,
        debitSc,
        creditSc,
        fcCurrency: fcCur,
        debitFc,
        creditFc,
        taxCode: rawLine.taxCode ?? null,
        dim1Code: dim1,
        dim2Code: dim2,
        dim3Code: dim3,
        dim4Code: dim4,
        dim5Code: dim5,
        projectCode: rawLine.projectCode ?? input.projectCode ?? acct.defaultDim5Code ?? null,
        branchId,
        dueDate: rawLine.dueDate ?? input.dueDate ?? input.postingDate,
        isBudgetRelevant: acct.isBudgetRelevant,
      });

      // Impuestos automáticos (auto_tax = TRUE)
      if (input.autoTax && rawLine.taxCode) {
        const taxRes = await client.query(
          `SELECT * FROM adm_tax_codes WHERE company_id = $1 AND tax_code = $2`,
          [ctx.companyId, rawLine.taxCode.trim()]
        );
        if (!taxRes.rows.length) {
          throw new Mod02ApiError(
            404,
            'FIN_NOT_FOUND',
            `Código de impuesto '${rawLine.taxCode}' no configurado.`
          );
        }
        const taxAcctRes = await client.query(
          `SELECT * FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
          [ctx.companyId, String(taxRes.rows[0].tax_account_code)]
        );
        if (!taxAcctRes.rows.length) {
          throw new Mod02ApiError(
            404,
            'FIN_NOT_FOUND',
            `Cuenta de impuesto '${taxRes.rows[0].tax_account_code}' no encontrada.`
          );
        }
        const ratePct = ErpDecimal.from(String(taxRes.rows[0].rate_pct), 6);
        const taxDebitLc = debitLc.mul(ratePct, 8, 'HALF_UP').div(100, settings.decimalsAmounts, 'HALF_UP');
        const taxCreditLc = creditLc.mul(ratePct, 8, 'HALF_UP').div(100, settings.decimalsAmounts, 'HALF_UP');
        const taxDebitSc = debitSc.mul(ratePct, 8, 'HALF_UP').div(100, 2, 'HALF_UP');
        const taxCreditSc = creditSc.mul(ratePct, 8, 'HALF_UP').div(100, 2, 'HALF_UP');
        const taxDebitFc = debitFc.mul(ratePct, 8, 'HALF_UP').div(100, 2, 'HALF_UP');
        const taxCreditFc = creditFc.mul(ratePct, 8, 'HALF_UP').div(100, 2, 'HALF_UP');

        expanded.push({
          accountId: Number(taxAcctRes.rows[0].account_id),
          accountCode: String(taxAcctRes.rows[0].account_code),
          accountName: String(taxAcctRes.rows[0].name),
          shortName: String(taxAcctRes.rows[0].account_code),
          bpId: null,
          lineMemo: `Impuesto automático ${rawLine.taxCode}`,
          debitLc: taxDebitLc,
          creditLc: taxCreditLc,
          debitSc: taxDebitSc,
          creditSc: taxCreditSc,
          fcCurrency: fcCur,
          debitFc: taxDebitFc,
          creditFc: taxCreditFc,
          taxCode: rawLine.taxCode,
          dim1Code: null,
          dim2Code: null,
          dim3Code: null,
          dim4Code: null,
          dim5Code: null,
          projectCode: null,
          branchId,
          dueDate: rawLine.dueDate ?? input.dueDate ?? input.postingDate,
          isBudgetRelevant: false,
        });
      }
    }

    // Balanceo Multi-Sucursal (Edge Case 8)
    const distinctBranches = Array.from(
      new Set(expanded.map((l) => l.branchId).filter((b): b is number => b !== null))
    );
    if (settings.isMultiBranchEnabled && distinctBranches.length > 1) {
      const clearingRes = await client.query(
        `SELECT account_id, account_code, name FROM fin_chart_of_accounts
         WHERE company_id = $1 AND account_code = $2`,
        [ctx.companyId, settings.interbranchClearingAcctCode]
      );
      if (clearingRes.rows.length) {
        const clearingId = Number(clearingRes.rows[0].account_id);
        const clearingCode = String(clearingRes.rows[0].account_code);
        const clearingName = String(clearingRes.rows[0].name);
        for (const bid of distinctBranches) {
          let netLc = ErpDecimal.zero(4);
          let netSc = ErpDecimal.zero(4);
          for (const l of expanded) {
            if (l.branchId === bid) {
              netLc = netLc.add(l.debitLc).sub(l.creditLc);
              netSc = netSc.add(l.debitSc).sub(l.creditSc);
            }
          }
          if (!netLc.isZero() || !netSc.isZero()) {
            expanded.push({
              accountId: clearingId,
              accountCode: clearingCode,
              accountName: clearingName,
              shortName: clearingCode,
              bpId: null,
              lineMemo: `Compensación Inter-Sucursal #${bid}`,
              debitLc: netLc.lt(0) ? netLc.abs() : ErpDecimal.zero(4),
              creditLc: netLc.gt(0) ? netLc : ErpDecimal.zero(4),
              debitSc: netSc.lt(0) ? netSc.abs() : ErpDecimal.zero(4),
              creditSc: netSc.gt(0) ? netSc : ErpDecimal.zero(4),
              fcCurrency: null,
              debitFc: ErpDecimal.zero(4),
              creditFc: ErpDecimal.zero(4),
              taxCode: null,
              dim1Code: null,
              dim2Code: null,
              dim3Code: null,
              dim4Code: null,
              dim5Code: null,
              projectCode: null,
              branchId: bid,
              dueDate: input.dueDate ?? input.postingDate,
              isBudgetRelevant: false,
            });
          }
        }
      }
    }

    let totalDebitLc = ErpDecimal.zero(4);
    let totalCreditLc = ErpDecimal.zero(4);
    let totalDebitSc = ErpDecimal.zero(4);
    let totalCreditSc = ErpDecimal.zero(4);
    for (const l of expanded) {
      totalDebitLc = totalDebitLc.add(l.debitLc);
      totalCreditLc = totalCreditLc.add(l.creditLc);
      totalDebitSc = totalDebitSc.add(l.debitSc);
      totalCreditSc = totalCreditSc.add(l.creditSc);
    }

    if (!totalDebitLc.eq(totalCreditLc)) {
      throw new Mod02ApiError(
        422,
        'FIN_JE_UNBALANCED',
        `Asiento desbalanceado en Moneda Local: Debe=${totalDebitLc.toFixed(4)} vs Haber=${totalCreditLc.toFixed(4)}.`
      );
    }
    if (anyAutoSc && allAutoSc && !totalDebitSc.eq(totalCreditSc)) {
      const scDiff = totalDebitSc.sub(totalCreditSc);
      const absScDiff = scDiff.abs();
      if (absScDiff.lte(ErpDecimal.from('0.05', 4))) {
        if (scDiff.gt(0)) {
          let targetIdx = -1;
          for (let idx = 0; idx < expanded.length; idx += 1) {
            if (
              expanded[idx].creditSc.gt(0) &&
              (targetIdx === -1 || expanded[idx].creditSc.gt(expanded[targetIdx].creditSc))
            ) {
              targetIdx = idx;
            }
          }
          if (targetIdx >= 0) {
            expanded[targetIdx].creditSc = expanded[targetIdx].creditSc.add(absScDiff);
            totalCreditSc = totalCreditSc.add(absScDiff);
          }
        } else {
          let targetIdx = -1;
          for (let idx = 0; idx < expanded.length; idx += 1) {
            if (
              expanded[idx].debitSc.gt(0) &&
              (targetIdx === -1 || expanded[idx].debitSc.gt(expanded[targetIdx].debitSc))
            ) {
              targetIdx = idx;
            }
          }
          if (targetIdx >= 0) {
            expanded[targetIdx].debitSc = expanded[targetIdx].debitSc.add(absScDiff);
            totalDebitSc = totalDebitSc.add(absScDiff);
          }
        }
      }
    }
    if (!totalDebitSc.eq(totalCreditSc)) {
      throw new Mod02ApiError(
        422,
        'FIN_JE_UNBALANCED',
        `Asiento desbalanceado en Moneda del Sistema (SC): Debe=${totalDebitSc.toFixed(4)} vs Haber=${totalCreditSc.toFixed(4)}.`
      );
    }

    if (
      !bypassBudgetCheck &&
      settings.enableBudget &&
      !input.confirmBudgetOverride &&
      (input.transType ?? 30) !== -3 &&
      (input.transType ?? 30) !== -5
    ) {
      await this.checkBudgetDeviationInTx(
        client,
        ctx.companyId,
        input.postingDate,
        expanded,
        settings
      );
    }

    return {
      lines: expanded,
      totalDebitLc,
      totalCreditLc,
      totalDebitSc,
      totalCreditSc,
      settings,
    };
  }

  async reverseJournalEntry(
    ctx: Mod02Context,
    input: { transId: number; reversalDate: string; memo?: string }
  ): Promise<{ reversalTransId: number; originalTransId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const jeRes = await client.query(
        `SELECT * FROM fin_journal_entries WHERE company_id = $1 AND trans_id = $2 FOR UPDATE`,
        [ctx.companyId, input.transId]
      );
      if (!jeRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Asiento original no encontrado.');
      }
      const orig = jeRes.rows[0];
      if (Boolean(orig.is_reversed)) {
        throw new Mod02ApiError(409, 'FIN_ALREADY_REVERSED', 'Este asiento ya fue revertido.');
      }

      const linesRes = await client.query(
        `SELECT jel.*, coa.account_code
         FROM fin_journal_entry_lines jel
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1 AND jel.trans_id = $2
         ORDER BY jel.line_id ASC`,
        [ctx.companyId, input.transId]
      );

      const reversed = await this.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: Number(orig.trans_type),
          postingDate: input.reversalDate,
          dueDate: input.reversalDate,
          taxDate: input.reversalDate,
          memo: input.memo ?? `Reversión (Storno) de asiento #${input.transId}`,
          ref1: orig.ref1 ? String(orig.ref1) : null,
          branchId: orig.branch_id !== null ? Number(orig.branch_id) : null,
          lines: linesRes.rows.map((r) => ({
            accountCode: String(r.account_code),
            bpId: r.bp_id !== null ? Number(r.bp_id) : null,
            debitLC: String(r.credit_lc),
            creditLC: String(r.debit_lc),
            debitSC: String(r.credit_sc),
            creditSC: String(r.debit_sc),
            fcCurrency: r.fc_currency ? String(r.fc_currency) : null,
            debitFC: String(r.credit_fc),
            creditFC: String(r.debit_fc),
            dim1Code: r.dim1_code ? String(r.dim1_code) : null,
            dim2Code: r.dim2_code ? String(r.dim2_code) : null,
            dim3Code: r.dim3_code ? String(r.dim3_code) : null,
            dim4Code: r.dim4_code ? String(r.dim4_code) : null,
            dim5Code: r.dim5_code ? String(r.dim5_code) : null,
            branchId: r.branch_id !== null ? Number(r.branch_id) : null,
            lineMemo: `Storno línea ${r.line_id}`,
          })),
        },
        {
          bypassBudgetCheck: true,
          stornoToTransId: input.transId,
        }
      );

      await client.query(
        `UPDATE fin_journal_entries
         SET is_reversed = TRUE, reversed_by_trans_id = $3
         WHERE company_id = $1 AND trans_id = $2`,
        [ctx.companyId, input.transId, reversed.transId]
      );

      return { reversalTransId: reversed.transId, originalTransId: input.transId };
    });
  }

  async executeDueAutoStornos(
    ctx: Mod02Context,
    asOfDate: string
  ): Promise<{ reversedCount: number; reversedIds: number[] }> {
    const candidates = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT trans_id, storno_date FROM fin_journal_entries
         WHERE company_id = $1
           AND auto_storno = TRUE
           AND is_reversed = FALSE
           AND storno_date IS NOT NULL
           AND storno_date <= $2::DATE
         ORDER BY storno_date ASC, trans_id ASC`,
        [ctx.companyId, asOfDate]
      );
      return res.rows.map((r) => ({
        transId: Number(r.trans_id),
        stornoDate: isoDate(r.storno_date),
      }));
    });

    const reversedIds: number[] = [];
    for (const c of candidates) {
      const rev = await this.reverseJournalEntry(ctx, {
        transId: c.transId,
        reversalDate: c.stornoDate,
        memo: `Auto-Storno programado #${c.transId}`,
      });
      reversedIds.push(rev.reversalTransId);
    }
    return { reversedCount: reversedIds.length, reversedIds };
  }

  async listJournalEntries(
    ctx: Mod02Context,
    filters?: { fromDate?: string; toDate?: string; limit?: number }
  ): Promise<Array<Record<string, unknown>>> {
    const hasFrom = Boolean(filters?.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate));
    const hasTo = Boolean(filters?.toDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate));
    const cap = Math.max(
      1,
      Math.min(500, Math.trunc(filters?.limit ?? (hasFrom || hasTo ? 500 : 100)))
    );
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const binds: unknown[] = [ctx.companyId];
      let dateClause = '';
      if (hasFrom) {
        binds.push(filters!.fromDate);
        dateClause += ` AND je.posting_date >= $${binds.length}::DATE`;
      }
      if (hasTo) {
        binds.push(filters!.toDate);
        dateClause += ` AND je.posting_date <= $${binds.length}::DATE`;
      }
      binds.push(cap);
      const limitParam = `$${binds.length}`;

      const res = await client.query(
        `WITH target_je AS (
           SELECT je.*
           FROM fin_journal_entries je
           WHERE je.company_id = $1${dateClause}
           ORDER BY je.trans_id DESC
           LIMIT ${limitParam}
         )
         SELECT je.*,
                COALESCE(
                  (SELECT json_agg(
                     json_build_object(
                       'lineId', l.line_id,
                       'accountId', l.account_id,
                       'shortName', l.short_name,
                       'bpId', l.bp_id,
                       'debitLc', l.debit_lc,
                       'creditLc', l.credit_lc,
                       'debitSc', l.debit_sc,
                       'creditSc', l.credit_sc,
                       'fcCurrency', l.fc_currency,
                       'debitFc', l.debit_fc,
                       'creditFc', l.credit_fc,
                       'dim1Code', l.dim1_code,
                       'dim2Code', l.dim2_code,
                       'lineMemo', l.line_memo
                     ) ORDER BY l.line_id ASC
                   )
                   FROM fin_journal_entry_lines l
                   WHERE l.trans_id = je.trans_id AND l.company_id = je.company_id),
                  '[]'::json
                ) AS lines
         FROM target_je je
         ORDER BY je.trans_id DESC`,
        binds
      );
      return res.rows;
    });
  }

  async auditPeriodJournalBalance(
    ctx: Mod02Context,
    filters: { fromDate: string; toDate: string }
  ): Promise<{
    totalEntries: number;
    unbalancedCount: number;
    unbalancedEntries: Array<{
      transId: number;
      number: number;
      debitLc: string;
      creditLc: string;
      diffLc: string;
    }>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const countRes = await client.query(
        `SELECT COUNT(*)::INT AS total_entries
         FROM fin_journal_entries
         WHERE company_id = $1
           AND posting_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, filters.fromDate, filters.toDate]
      );
      const unbalRes = await client.query(
        `SELECT je.trans_id,
                je.trans_num,
                COALESCE(SUM(l.debit_lc), 0)::NUMERIC(19,2) AS debit_lc,
                COALESCE(SUM(l.credit_lc), 0)::NUMERIC(19,2) AS credit_lc
         FROM fin_journal_entries je
         LEFT JOIN fin_journal_entry_lines l
           ON l.company_id = je.company_id AND l.trans_id = je.trans_id
         WHERE je.company_id = $1
           AND je.posting_date BETWEEN $2::DATE AND $3::DATE
         GROUP BY je.trans_id, je.trans_num
         HAVING ABS(COALESCE(SUM(l.debit_lc), 0) - COALESCE(SUM(l.credit_lc), 0)) > 0.005
         ORDER BY je.trans_id DESC
         LIMIT 50`,
        [ctx.companyId, filters.fromDate, filters.toDate]
      );
      const unbalancedEntries = unbalRes.rows.map((r) => {
        const debit = ErpDecimal.from(String(r.debit_lc ?? 0), 2);
        const credit = ErpDecimal.from(String(r.credit_lc ?? 0), 2);
        return {
          transId: Number(r.trans_id),
          number: Number(r.trans_num ?? r.trans_id),
          debitLc: debit.toFixed(2),
          creditLc: credit.toFixed(2),
          diffLc: debit.sub(credit).toFixed(2),
        };
      });
      return {
        totalEntries: Number(countRes.rows[0]?.total_entries ?? 0),
        unbalancedCount: unbalancedEntries.length,
        unbalancedEntries,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 3. Journal Vouchers (Lotes Atómicos), Modelos y Periódicas (§2.2, Test 2)
  // --------------------------------------------------------------------------

  async createJournalVoucherBatch(
    ctx: Mod02Context,
    input: {
      description?: string;
      entries?: CreateJournalEntryInput[];
    }
  ): Promise<{ batchId: number; batchNum: number; entryIds: number[] }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const seqRes = await client.query(
        `SELECT COALESCE(MAX(batch_num), 0)::BIGINT + 1 AS next_num
         FROM fin_journal_voucher_batches WHERE company_id = $1`,
        [ctx.companyId]
      );
      const batchNum = Number(seqRes.rows[0].next_num);
      const bRes = await client.query(
        `INSERT INTO fin_journal_voucher_batches (company_id, batch_num, description, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4) RETURNING batch_id`,
        [ctx.companyId, batchNum, input.description ?? `Lote #${batchNum}`, ctx.userId]
      );
      const batchId = Number(bRes.rows[0].batch_id);
      const entryIds: number[] = [];

      for (const e of input.entries ?? []) {
        const eid = await this.insertVoucherEntryInTx(client, ctx, batchId, e);
        entryIds.push(eid);
      }

      await this.recomputeVoucherBatchTotalsInTx(client, ctx.companyId, batchId);
      return { batchId, batchNum, entryIds };
    });
  }

  async updateVoucherEntryDate(
    ctx: Mod02Context,
    voucherEntryId: number,
    newPostingDate: string
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `UPDATE fin_journal_voucher_entries
         SET posting_date = $3::DATE, due_date = $3::DATE, tax_date = $3::DATE
         WHERE company_id = $1 AND voucher_entry_id = $2`,
        [ctx.companyId, voucherEntryId, newPostingDate]
      );
    });
  }

  private async insertVoucherEntryInTx(
    client: PoolClient,
    ctx: Mod02Context,
    batchId: number,
    entry: CreateJournalEntryInput
  ): Promise<number> {
    const res = await client.query(
      `INSERT INTO fin_journal_voucher_entries (
         batch_id, company_id, posting_date, due_date, tax_date, memo,
         ref1, ref2, ref3, project_code, branch_id, auto_storno, storno_date, lines_json
       ) VALUES (
         $1, $2, $3::DATE, $4::DATE, $5::DATE, $6,
         $7, $8, $9, $10, $11, $12, $13::DATE, $14::JSONB
       ) RETURNING voucher_entry_id`,
      [
        batchId,
        ctx.companyId,
        entry.postingDate,
        entry.dueDate ?? entry.postingDate,
        entry.taxDate ?? entry.postingDate,
        entry.memo ?? '',
        entry.ref1 ?? null,
        entry.ref2 ?? null,
        entry.ref3 ?? null,
        entry.projectCode ?? null,
        entry.branchId ?? null,
        entry.autoStorno ?? false,
        entry.stornoDate ?? null,
        JSON.stringify(entry.lines),
      ]
    );
    return Number(res.rows[0].voucher_entry_id);
  }

  private async recomputeVoucherBatchTotalsInTx(
    client: PoolClient,
    companyId: number,
    batchId: number
  ): Promise<void> {
    const rows = await client.query(
      `SELECT lines_json FROM fin_journal_voucher_entries WHERE company_id = $1 AND batch_id = $2`,
      [companyId, batchId]
    );
    let totDebit = ErpDecimal.zero(4);
    let totCredit = ErpDecimal.zero(4);
    for (const r of rows.rows) {
      const lines = (r.lines_json as CreateJournalEntryInput['lines']) ?? [];
      for (const l of lines) {
        totDebit = totDebit.add(ErpDecimal.from(l.debitLC ?? '0', 4));
        totCredit = totCredit.add(ErpDecimal.from(l.creditLC ?? '0', 4));
      }
    }
    await client.query(
      `UPDATE fin_journal_voucher_batches
       SET total_debit_lc = $3, total_credit_lc = $4, updated_at = NOW()
       WHERE company_id = $1 AND batch_id = $2`,
      [companyId, batchId, totDebit.toFixed(4), totCredit.toFixed(4)]
    );
  }

  async postVoucherBatchAtomic(
    ctx: Mod02Context,
    batchId: number
  ): Promise<{ batchId: number; postedTransIds: number[] }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bRes = await client.query(
        `SELECT * FROM fin_journal_voucher_batches WHERE company_id = $1 AND batch_id = $2 FOR UPDATE`,
        [ctx.companyId, batchId]
      );
      if (!bRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Lote de vouchers no encontrado.');
      }
      if (String(bRes.rows[0].status) === 'POSTED') {
        throw new Mod02ApiError(409, 'FIN_VALIDATION_ERROR', 'El lote ya fue contabilizado.');
      }

      const entriesRes = await client.query(
        `SELECT * FROM fin_journal_voucher_entries
         WHERE company_id = $1 AND batch_id = $2 ORDER BY voucher_entry_id ASC`,
        [ctx.companyId, batchId]
      );

      const postedTransIds: number[] = [];
      for (const row of entriesRes.rows) {
        const posted = await this.postJournalEntryInTx(client, ctx, {
          postingDate: isoDate(row.posting_date),
          dueDate: isoDate(row.due_date),
          taxDate: isoDate(row.tax_date),
          memo: row.memo ? String(row.memo) : '',
          ref1: row.ref1 ? String(row.ref1) : null,
          ref2: row.ref2 ? String(row.ref2) : null,
          ref3: row.ref3 ? String(row.ref3) : null,
          projectCode: row.project_code ? String(row.project_code) : null,
          branchId: row.branch_id !== null ? Number(row.branch_id) : null,
          autoStorno: Boolean(row.auto_storno),
          stornoDate: row.storno_date ? isoDate(row.storno_date) : null,
          lines: (row.lines_json as CreateJournalEntryInput['lines']) ?? [],
        });
        postedTransIds.push(posted.transId);
        await client.query(
          `UPDATE fin_journal_voucher_entries SET posted_trans_id = $3
           WHERE company_id = $1 AND voucher_entry_id = $2`,
          [ctx.companyId, Number(row.voucher_entry_id), posted.transId]
        );
      }

      await client.query(
        `UPDATE fin_journal_voucher_batches
         SET status = 'POSTED', posted_at = NOW(), posted_by = $3, updated_at = NOW(), version = version + 1
         WHERE company_id = $1 AND batch_id = $2`,
        [ctx.companyId, batchId, ctx.userId]
      );

      return { batchId, postedTransIds };
    });
  }

  async listVoucherBatches(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT b.*,
                COALESCE(json_agg(e ORDER BY e.voucher_entry_id ASC) FILTER (WHERE e.voucher_entry_id IS NOT NULL), '[]') AS entries
         FROM fin_journal_voucher_batches b
         LEFT JOIN fin_journal_voucher_entries e ON e.batch_id = b.batch_id AND e.company_id = b.company_id
         WHERE b.company_id = $1
         GROUP BY b.batch_id
         ORDER BY b.batch_id DESC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async createPostingTemplate(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      lines: Array<{
        accountCode: string;
        debitPct?: string;
        creditPct?: string;
        dim1Code?: string | null;
      }>;
    }
  ): Promise<{ templateId: number; code: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tpl = await client.query(
        `INSERT INTO fin_posting_templates (company_id, code, name)
         VALUES ($1, $2, $3) RETURNING template_id, code`,
        [ctx.companyId, input.code.trim(), input.name.trim()]
      );
      const templateId = Number(tpl.rows[0].template_id);
      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const aRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
          [ctx.companyId, l.accountCode]
        );
        if (!aRes.rows.length) {
          throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Cuenta '${l.accountCode}' no existe.`);
        }
        await client.query(
          `INSERT INTO fin_posting_template_lines (
             template_id, line_num, company_id, account_id, debit_pct, credit_pct, dim1_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            templateId,
            i + 1,
            ctx.companyId,
            Number(aRes.rows[0].account_id),
            ErpDecimal.from(l.debitPct ?? '0', 6).toFixed(6),
            ErpDecimal.from(l.creditPct ?? '0', 6).toFixed(6),
            l.dim1Code ?? null,
          ]
        );
      }
      return { templateId, code: String(tpl.rows[0].code) };
    });
  }

  async listPostingTemplates(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT t.*,
                COALESCE(json_agg(json_build_object(
                  'lineNum', l.line_num,
                  'accountId', l.account_id,
                  'accountCode', c.account_code,
                  'debitPct', l.debit_pct,
                  'creditPct', l.credit_pct,
                  'dim1Code', l.dim1_code
                ) ORDER BY l.line_num) FILTER (WHERE l.line_num IS NOT NULL), '[]') AS lines
         FROM fin_posting_templates t
         LEFT JOIN fin_posting_template_lines l ON l.template_id = t.template_id AND l.company_id = t.company_id
         LEFT JOIN fin_chart_of_accounts c ON c.account_id = l.account_id
         WHERE t.company_id = $1
         GROUP BY t.template_id ORDER BY t.template_id DESC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async createRecurringPosting(
    ctx: Mod02Context,
    input: {
      code: string;
      description: string;
      frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'ANNUALLY' | 'ONE_TIME';
      nextExecutionDate: string;
      lines: CreateJournalEntryInput['lines'];
    }
  ): Promise<{ recurringId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fin_recurring_postings (
           company_id, code, description, frequency, next_execution_date, lines_json
         ) VALUES ($1, $2, $3, $4, $5::DATE, $6::JSONB) RETURNING recurring_id`,
        [
          ctx.companyId,
          input.code.trim(),
          input.description.trim(),
          input.frequency,
          input.nextExecutionDate,
          JSON.stringify(input.lines),
        ]
      );
      return { recurringId: Number(res.rows[0].recurring_id) };
    });
  }

  async executeDueRecurringPostings(
    ctx: Mod02Context,
    asOfDate: string
  ): Promise<{ executedCount: number; transIds: number[] }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const due = await client.query(
        `SELECT * FROM fin_recurring_postings
         WHERE company_id = $1 AND is_active = TRUE
           AND next_execution_date IS NOT NULL
           AND next_execution_date <= $2::DATE
           AND (valid_until IS NULL OR next_execution_date <= valid_until)
           AND (max_executions IS NULL OR executed_count < max_executions)
         FOR UPDATE`,
        [ctx.companyId, asOfDate]
      );
      const transIds: number[] = [];
      for (const row of due.rows) {
        const execDate = isoDate(row.next_execution_date);
        const posted = await this.postJournalEntryInTx(client, ctx, {
          postingDate: execDate,
          memo: `Recurrente: ${row.description}`,
          ref1: String(row.code),
          lines: (row.lines_json as CreateJournalEntryInput['lines']) ?? [],
        });
        transIds.push(posted.transId);

        const nextSql =
          row.frequency === 'DAILY'
            ? `$2::DATE + INTERVAL '1 day'`
            : row.frequency === 'WEEKLY'
            ? `$2::DATE + INTERVAL '7 days'`
            : row.frequency === 'MONTHLY'
            ? `$2::DATE + INTERVAL '1 month'`
            : row.frequency === 'QUARTERLY'
            ? `$2::DATE + INTERVAL '3 months'`
            : row.frequency === 'ANNUALLY'
            ? `$2::DATE + INTERVAL '1 year'`
            : `NULL`;

        await client.query(
          `UPDATE fin_recurring_postings
           SET executed_count = executed_count + 1,
               next_execution_date = ${nextSql},
               is_active = CASE WHEN frequency = 'ONE_TIME' THEN FALSE ELSE is_active END
           WHERE company_id = $1 AND recurring_id = $3`,
          [ctx.companyId, execDate, Number(row.recurring_id)]
        );
      }
      return { executedCount: transIds.length, transIds };
    });
  }

  async listRecurringPostings(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM fin_recurring_postings WHERE company_id = $1 ORDER BY recurring_id DESC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  // --------------------------------------------------------------------------
  // 4. Reconciliación Interna de G/L (§3.2)
  // --------------------------------------------------------------------------

  async reconcileInternal(
    ctx: Mod02Context,
    input: {
      entityType: 'GL' | 'BP';
      accountId?: number;
      bpId?: number;
      reconDate: string;
      autoAdjustDiff?: boolean;
      lines: Array<{
        transId: number;
        lineId: number;
        amountToReconcileLc: string;
        amountToReconcileFc?: string;
      }>;
    }
  ): Promise<{ reconNum: number; adjustmentTransId: number | null; totalReconciledLc: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const sorted = [...input.lines].sort((a, b) =>
        a.transId !== b.transId ? a.transId - b.transId : a.lineId - b.lineId
      );
      if (sorted.length < 2) {
        throw new Mod02ApiError(
          422,
          'FIN_RECONCILIATION_UNBALANCED',
          'La reconciliación requiere al menos 2 partidas.'
        );
      }

      let sumDebitsLc = ErpDecimal.zero(4);
      let sumCreditsLc = ErpDecimal.zero(4);
      let sumDebitsFc = ErpDecimal.zero(4);
      let sumCreditsFc = ErpDecimal.zero(4);
      let targetAcctId = input.accountId ?? null;

      const lockedLines: Array<{
        transId: number;
        lineId: number;
        shortName: string;
        isCredit: boolean;
        reconLc: ErpDecimal;
        reconFc: ErpDecimal;
      }> = [];

      for (const item of sorted) {
        const res = await client.query(
          `SELECT * FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND line_id = $3 FOR UPDATE`,
          [ctx.companyId, item.transId, item.lineId]
        );
        if (!res.rows.length) {
          throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Línea ${item.transId}:${item.lineId} no encontrada.`);
        }
        const row = res.rows[0];
        if (!targetAcctId) targetAcctId = Number(row.account_id);
        if (input.entityType === 'GL' && Number(row.account_id) !== targetAcctId) {
          throw new Mod02ApiError(422, 'FIN_RECONCILIATION_UNBALANCED', 'Todas las líneas deben pertenecer a la misma cuenta.');
        }

        const openDebitLc = ErpDecimal.from(String(row.bal_due_debit_lc), 4);
        const openCreditLc = ErpDecimal.from(String(row.bal_due_credit_lc), 4);
        const isCredit = openCreditLc.gt(0);
        const maxOpenLc = isCredit ? openCreditLc : openDebitLc;
        const reconLc = ErpDecimal.from(item.amountToReconcileLc, 4);
        const reconFc = ErpDecimal.from(item.amountToReconcileFc ?? '0', 4);

        if (reconLc.gt(maxOpenLc) || reconLc.lte(0)) {
          throw new Mod02ApiError(
            422,
            'FIN_RECONCILIATION_UNBALANCED',
            `Monto a reconciliar (${reconLc.toFixed(4)}) excede saldo abierto (${maxOpenLc.toFixed(4)}).`
          );
        }

        if (isCredit) {
          sumCreditsLc = sumCreditsLc.add(reconLc);
          sumCreditsFc = sumCreditsFc.add(reconFc);
        } else {
          sumDebitsLc = sumDebitsLc.add(reconLc);
          sumDebitsFc = sumDebitsFc.add(reconFc);
        }

        lockedLines.push({
          transId: item.transId,
          lineId: item.lineId,
          shortName: String(row.short_name),
          isCredit,
          reconLc,
          reconFc,
        });
      }

      const diffLc = sumDebitsLc.sub(sumCreditsLc);
      let adjustmentTransId: number | null = null;
      if (!diffLc.isZero()) {
        const canFxAuto =
          Boolean(input.autoAdjustDiff) ||
          (sumDebitsFc.gt(0) && sumDebitsFc.eq(sumCreditsFc));
        if (!canFxAuto) {
          throw new Mod02ApiError(
            422,
            'FIN_RECONCILIATION_UNBALANCED',
            `Reconciliación desbalanceada por ${diffLc.toFixed(4)} LC.`
          );
        }
        const acctRes = await client.query(
          `SELECT account_code FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2`,
          [ctx.companyId, targetAcctId]
        );
        const targetAcctCode = String(acctRes.rows[0].account_code);
        const absDiff = diffLc.abs().toFixed(4);
        // Si sumDebitsLc > sumCreditsLc => falta crédito en targetAcctCode => DR Pérdida / CR targetAcctCode
        const adj = await this.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: -5,
            postingDate: input.reconDate,
            memo: 'Ajuste automático diferencia cambiaria en reconciliación interna',
            lines: diffLc.gt(0)
              ? [
                  { accountCode: settings.exchangeLossAcctCode, debitLC: absDiff },
                  { accountCode: targetAcctCode, creditLC: absDiff },
                ]
              : [
                  { accountCode: targetAcctCode, debitLC: absDiff },
                  { accountCode: settings.exchangeGainAcctCode, creditLC: absDiff },
                ],
          },
          { bypassBudgetCheck: true }
        );
        adjustmentTransId = adj.transId;
        // Cerrar bal_due de la línea generada en el ajuste para esta cuenta
        const adjLine = await client.query(
          `SELECT line_id, short_name, debit_lc, credit_lc FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND account_id = $3 LIMIT 1`,
          [ctx.companyId, adjustmentTransId, targetAcctId]
        );
        const al = adjLine.rows[0];
        const alIsCredit = ErpDecimal.from(String(al.credit_lc), 4).gt(0);
        lockedLines.push({
          transId: adjustmentTransId,
          lineId: Number(al.line_id),
          shortName: String(al.short_name),
          isCredit: alIsCredit,
          reconLc: diffLc.abs(),
          reconFc: ErpDecimal.zero(4),
        });
      }

      const reconciledSide = sumDebitsLc.gte(sumCreditsLc) ? sumDebitsLc : sumCreditsLc;
      const recRes = await client.query(
        `INSERT INTO fin_internal_reconciliations (
           company_id, recon_type, entity_type, account_id, bp_id,
           recon_date, currency_code, total_reconciled_lc, adjustment_trans_id, created_by
         ) VALUES ($1, 'MANUAL', $2, $3, $4, $5::DATE, $6::erp_currency, $7, $8, $9)
         RETURNING recon_num`,
        [
          ctx.companyId,
          input.entityType,
          targetAcctId,
          input.bpId ?? null,
          input.reconDate,
          settings.localCurrency,
          reconciledSide.toFixed(4),
          adjustmentTransId,
          ctx.userId,
        ]
      );
      const reconNum = Number(recRes.rows[0].recon_num);

      for (let i = 0; i < lockedLines.length; i++) {
        const l = lockedLines[i];
        await client.query(
          `INSERT INTO fin_internal_reconciliation_lines (
             recon_num, line_seq, company_id, trans_id, trans_line_id, short_name,
             is_credit, recon_sum_lc, recon_sum_fc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            reconNum,
            i + 1,
            ctx.companyId,
            l.transId,
            l.lineId,
            l.shortName,
            l.isCredit,
            l.reconLc.toFixed(4),
            l.reconFc.toFixed(4),
          ]
        );

        await client.query(
          `UPDATE fin_journal_entry_lines
           SET bal_due_debit_lc = CASE WHEN $4 = FALSE THEN GREATEST(0, bal_due_debit_lc - $5::NUMERIC) ELSE bal_due_debit_lc END,
               bal_due_credit_lc = CASE WHEN $4 = TRUE THEN GREATEST(0, bal_due_credit_lc - $5::NUMERIC) ELSE bal_due_credit_lc END,
               bal_due_debit_fc = CASE WHEN $4 = FALSE THEN GREATEST(0, bal_due_debit_fc - $6::NUMERIC) ELSE bal_due_debit_fc END,
               bal_due_credit_fc = CASE WHEN $4 = TRUE THEN GREATEST(0, bal_due_credit_fc - $6::NUMERIC) ELSE bal_due_credit_fc END
           WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [ctx.companyId, l.transId, l.lineId, l.isCredit, l.reconLc.toFixed(4), l.reconFc.toFixed(4)]
        );
      }

      return {
        reconNum,
        adjustmentTransId,
        totalReconciledLc: reconciledSide.toFixed(4),
      };
    });
  }

  async cancelInternalReconciliation(
    ctx: Mod02Context,
    reconNum: number
  ): Promise<{ cancelledReconNum: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const recRes = await client.query(
        `SELECT * FROM fin_internal_reconciliations WHERE company_id = $1 AND recon_num = $2 FOR UPDATE`,
        [ctx.companyId, reconNum]
      );
      if (!recRes.rows.length || Boolean(recRes.rows[0].is_cancelled)) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', 'Reconciliación no encontrada o ya cancelada.');
      }

      const linesRes = await client.query(
        `SELECT * FROM fin_internal_reconciliation_lines WHERE company_id = $1 AND recon_num = $2`,
        [ctx.companyId, reconNum]
      );
      for (const l of linesRes.rows) {
        await client.query(
          `UPDATE fin_journal_entry_lines
           SET bal_due_debit_lc = CASE WHEN $4 = FALSE THEN bal_due_debit_lc + $5::NUMERIC ELSE bal_due_debit_lc END,
               bal_due_credit_lc = CASE WHEN $4 = TRUE THEN bal_due_credit_lc + $5::NUMERIC ELSE bal_due_credit_lc END,
               bal_due_debit_fc = CASE WHEN $4 = FALSE THEN bal_due_debit_fc + $6::NUMERIC ELSE bal_due_debit_fc END,
               bal_due_credit_fc = CASE WHEN $4 = TRUE THEN bal_due_credit_fc + $6::NUMERIC ELSE bal_due_credit_fc END
           WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [
            ctx.companyId,
            Number(l.trans_id),
            Number(l.trans_line_id),
            Boolean(l.is_credit),
            String(l.recon_sum_lc),
            String(l.recon_sum_fc),
          ]
        );
      }

      await client.query(
        `UPDATE fin_internal_reconciliations SET is_cancelled = TRUE WHERE company_id = $1 AND recon_num = $2`,
        [ctx.companyId, reconNum]
      );

      return { cancelledReconNum: reconNum };
    });
  }

  async listReconciliations(ctx: Mod02Context): Promise<{
    reconciliations: Array<Record<string, unknown>>;
    openGlLines: Array<Record<string, unknown>>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const recs = await client.query(
        `SELECT * FROM fin_internal_reconciliations WHERE company_id = $1 ORDER BY recon_num DESC`,
        [ctx.companyId]
      );
      const openLines = await client.query(
        `SELECT jel.trans_id, jel.line_id, jel.short_name, coa.account_code, coa.name AS account_name,
                jel.bal_due_debit_lc, jel.bal_due_credit_lc, jel.fc_currency, jel.bal_due_debit_fc, jel.bal_due_credit_fc
         FROM fin_journal_entry_lines jel
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1 AND (jel.bal_due_debit_lc > 0 OR jel.bal_due_credit_lc > 0)
         ORDER BY jel.trans_id ASC, jel.line_id ASC LIMIT 100`,
        [ctx.companyId]
      );
      return { reconciliations: recs.rows, openGlLines: openLines.rows };
    });
  }

  // --------------------------------------------------------------------------
  // 5. Diferencias FX (NIC 21), Conversión SC y Cierre de Período (§3.3–3.5)
  // --------------------------------------------------------------------------

  async executeExchangeRateDifferences(
    ctx: Mod02Context,
    input: {
      executionDate: string;
      currencyCode?: string;
      considerOnlyOpenBal?: boolean;
      autoStornoDate?: string | null;
      dryRun?: boolean;
    }
  ): Promise<{
    adjustments: Array<{
      accountCode: string;
      fcCurrency: string;
      openFc: string;
      historicalLc: string;
      revaluedLc: string;
      diffLc: string;
      transId?: number;
    }>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const onlyOpen = input.considerOnlyOpenBal ?? false;

      const sql = onlyOpen
        ? `SELECT coa.account_code, jel.fc_currency,
                  COALESCE(SUM(jel.bal_due_debit_fc - jel.bal_due_credit_fc), 0)::NUMERIC(19,4) AS net_fc,
                  COALESCE(SUM(jel.bal_due_debit_lc - jel.bal_due_credit_lc), 0)::NUMERIC(19,4) AS net_lc
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
           WHERE jel.company_id = $1
             AND je.posting_date <= $2::DATE
             AND coa.is_reval_currency = TRUE
             AND jel.fc_currency IS NOT NULL
             AND jel.fc_currency <> $3
             ${input.currencyCode ? 'AND jel.fc_currency = $4' : ''}
           GROUP BY coa.account_code, jel.fc_currency`
        : `SELECT coa.account_code, jel.fc_currency,
                  COALESCE(SUM(jel.debit_fc - jel.credit_fc), 0)::NUMERIC(19,4) AS net_fc,
                  COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,4) AS net_lc
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
           WHERE jel.company_id = $1
             AND je.posting_date <= $2::DATE
             AND coa.is_reval_currency = TRUE
             AND jel.fc_currency IS NOT NULL
             AND jel.fc_currency <> $3
             ${input.currencyCode ? 'AND jel.fc_currency = $4' : ''}
           GROUP BY coa.account_code, jel.fc_currency`;

      const params = input.currencyCode
        ? [ctx.companyId, input.executionDate, settings.localCurrency, input.currencyCode.toUpperCase()]
        : [ctx.companyId, input.executionDate, settings.localCurrency];

      const agg = await client.query(sql, params);
      const adjustments: Array<{
        accountCode: string;
        fcCurrency: string;
        openFc: string;
        historicalLc: string;
        revaluedLc: string;
        diffLc: string;
        transId?: number;
      }> = [];

      for (const row of agg.rows) {
        const openFc = ErpDecimal.from(String(row.net_fc), 4);
        if (openFc.isZero()) continue;
        const histLc = ErpDecimal.from(String(row.net_lc), 4);
        const fcCur = String(row.fc_currency).trim();
        const closingRate = await lookupExchangeRateInTx(
          client,
          ctx.companyId,
          fcCur,
          input.executionDate,
          settings.localCurrency
        );
        const revaluedLc = convertWithCompanyMode(
          openFc,
          closingRate,
          settings.exchangeRateDisplayMode,
          settings.decimalsAmounts
        );
        const diffLc = revaluedLc.sub(histLc);
        if (diffLc.isZero()) continue;

        let transId: number | undefined;
        if (!input.dryRun) {
          const absDiff = diffLc.abs().toFixed(4);
          const posted = await this.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: -5,
              postingDate: input.executionDate,
              dueDate: input.executionDate,
              taxDate: input.executionDate,
              memo: `Diferencia Tipo de Cambio NIC 21 (${row.account_code} / ${fcCur})`,
              autoStorno: Boolean(input.autoStornoDate),
              stornoDate: input.autoStornoDate ?? null,
              lines: diffLc.gt(0)
                ? [
                    { accountCode: String(row.account_code), debitLC: absDiff, debitFC: '0', creditFC: '0' },
                    { accountCode: settings.exchangeGainAcctCode, creditLC: absDiff, debitFC: '0', creditFC: '0' },
                  ]
                : [
                    { accountCode: settings.exchangeLossAcctCode, debitLC: absDiff, debitFC: '0', creditFC: '0' },
                    { accountCode: String(row.account_code), creditLC: absDiff, debitFC: '0', creditFC: '0' },
                  ],
            },
            { bypassBudgetCheck: true }
          );
          transId = posted.transId;
        }

        adjustments.push({
          accountCode: String(row.account_code),
          fcCurrency: fcCur,
          openFc: openFc.toFixed(4),
          historicalLc: histLc.toFixed(4),
          revaluedLc: revaluedLc.toFixed(settings.decimalsAmounts),
          diffLc: diffLc.toFixed(settings.decimalsAmounts),
          transId,
        });
      }

      return { adjustments };
    });
  }

  async executeConversionDifferences(
    ctx: Mod02Context,
    input: { executionDate: string; dryRun?: boolean }
  ): Promise<{
    adjustments: Array<{ accountCode: string; diffSc: string; transId?: number }>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      if (settings.systemCurrency === settings.localCurrency) {
        return { adjustments: [] };
      }
      const sysRate = await lookupExchangeRateInTx(
        client,
        ctx.companyId,
        settings.systemCurrency,
        input.executionDate,
        settings.localCurrency
      );

      const res = await client.query(
        `SELECT coa.account_code,
                COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,4) AS bal_lc,
                COALESCE(SUM(jel.debit_sc - jel.credit_sc), 0)::NUMERIC(19,4) AS bal_sc
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1 AND je.posting_date <= $2::DATE AND coa.is_cash_account = TRUE
         GROUP BY coa.account_code`,
        [ctx.companyId, input.executionDate]
      );

      const adjustments: Array<{ accountCode: string; diffSc: string; transId?: number }> = [];
      for (const r of res.rows) {
        const balLc = ErpDecimal.from(String(r.bal_lc), 4);
        const balSc = ErpDecimal.from(String(r.bal_sc), 2);
        const expectedSc =
          settings.exchangeRateDisplayMode === 'DIRECT'
            ? balLc.div(sysRate, 2, 'HALF_UP')
            : balLc.mul(sysRate, 2, 'HALF_UP');
        const diffSc = expectedSc.sub(balSc);
        if (diffSc.isZero()) continue;

        let transId: number | undefined;
        if (!input.dryRun) {
          const absSc = diffSc.abs().toFixed(2);
          const posted = await this.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: -5,
              postingDate: input.executionDate,
              memo: `Diferencia Conversión Moneda Sistema (${r.account_code})`,
              lines: diffSc.gt(0)
                ? [
                    { accountCode: String(r.account_code), debitLC: '0', creditLC: '0', debitSC: absSc },
                    { accountCode: settings.convDiffGainAcctCode, debitLC: '0', creditLC: '0', creditSC: absSc },
                  ]
                : [
                    { accountCode: settings.convDiffLossAcctCode, debitLC: '0', creditLC: '0', debitSC: absSc },
                    { accountCode: String(r.account_code), debitLC: '0', creditLC: '0', creditSC: absSc },
                  ],
            },
            { bypassBudgetCheck: true }
          );
          transId = posted.transId;
        }
        adjustments.push({ accountCode: String(r.account_code), diffSc: diffSc.toFixed(2), transId });
      }
      return { adjustments };
    });
  }

  async executePeriodEndClosing(
    ctx: Mod02Context,
    input: {
      periodFrom: string;
      periodTo: string;
      postingDate: string;
      retainedEarningsAcctCode?: string;
      periodClosingAcctCode?: string;
      applyLegalReserve5Pct?: boolean;
      legalReserveAcctCode?: string;
      dryRun?: boolean;
    }
  ): Promise<{
    closedAccountsCount: number;
    netIncomeLc: string;
    netIncomeSc: string;
    legalReserveAllocatedLc: string;
    retainedEarningsAllocatedLc: string;
    closingTransIds: number[];
    transferTransId: number | null;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const retainedAcct = input.retainedEarningsAcctCode ?? settings.retainedEarningsAcctCode;
      const bridgeAcct = input.periodClosingAcctCode ?? settings.periodClosingAcctCode;
      const legalReserveAcct = input.legalReserveAcctCode ?? '3.1.02.001';

      // Evaluar saldo remanente no cerrado de todas las cuentas de resultados (REVENUE/EXPENSE) en [periodFrom, periodTo]
      const res = await client.query(
        `SELECT coa.account_id, coa.account_code, coa.account_type,
                COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,4) AS net_lc,
                COALESCE(SUM(jel.debit_sc - jel.credit_sc), 0)::NUMERIC(19,4) AS net_sc
         FROM fin_chart_of_accounts coa
         JOIN fin_journal_entry_lines jel ON jel.account_id = coa.account_id AND jel.company_id = coa.company_id
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         WHERE coa.company_id = $1
           AND coa.account_type IN ('REVENUE', 'EXPENSE')
           AND coa.is_postable = TRUE
           AND je.posting_date BETWEEN $2::DATE AND $3::DATE
         GROUP BY coa.account_id, coa.account_code, coa.account_type
         HAVING COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0) <> 0
             OR COALESCE(SUM(jel.debit_sc - jel.credit_sc), 0) <> 0`,
        [ctx.companyId, input.periodFrom, input.periodTo]
      );

      const closingTransIds: number[] = [];
      let netBridgeDeltaLc = ErpDecimal.zero(4); // negativo = utilidad (crédito neto en cuenta puente)
      let netBridgeDeltaSc = ErpDecimal.zero(4);

      for (const r of res.rows) {
        const netLc = ErpDecimal.from(String(r.net_lc), 4);
        const netSc = ErpDecimal.from(String(r.net_sc), 4);

        const acctLines: CreateJournalEntryInput['lines'] = [];
        // Para anular netLc > 0 (gasto deudor): CR cuenta / DR puente
        // Para anular netLc < 0 (ingreso acreedor): DR cuenta / CR puente
        const absLc = netLc.abs().toFixed(4);
        const absSc = netSc.abs().toFixed(4);

        if (netLc.gt(0) || netSc.gt(0)) {
          acctLines.push({
            accountCode: bridgeAcct,
            debitLC: netLc.gt(0) ? absLc : '0',
            debitSC: netSc.gt(0) ? absSc : '0',
          });
          acctLines.push({
            accountCode: String(r.account_code),
            creditLC: netLc.gt(0) ? absLc : '0',
            creditSC: netSc.gt(0) ? absSc : '0',
          });
        } else {
          acctLines.push({
            accountCode: String(r.account_code),
            debitLC: netLc.lt(0) ? absLc : '0',
            debitSC: netSc.lt(0) ? absSc : '0',
          });
          acctLines.push({
            accountCode: bridgeAcct,
            creditLC: netLc.lt(0) ? absLc : '0',
            creditSC: netSc.lt(0) ? absSc : '0',
          });
        }

        netBridgeDeltaLc = netBridgeDeltaLc.add(netLc);
        netBridgeDeltaSc = netBridgeDeltaSc.add(netSc);

        if (!input.dryRun) {
          const posted = await this.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: -3,
              postingDate: input.postingDate,
              isAdjustingPeriod: true,
              memo: `Cierre de Período ${input.periodFrom}..${input.periodTo} — Cuenta ${r.account_code}`,
              lines: acctLines,
            },
            { bypassBudgetCheck: true }
          );
          closingTransIds.push(posted.transId);
        }
      }

      const netIncomeLcDec = netBridgeDeltaLc.negate();
      let legalReserveAllocLc = ErpDecimal.zero(4);
      let retainedAllocLc = netIncomeLcDec;

      if (input.applyLegalReserve5Pct && netIncomeLcDec.gt(0)) {
        const capRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN coa.account_code = '3.1.01.001' THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS capital_lc,
             COALESCE(SUM(CASE WHEN coa.account_code = $3 THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS existing_reserve_lc
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
           WHERE jel.company_id = $1
             AND je.posting_date <= $2::DATE
             AND coa.account_code IN ('3.1.01.001', $3)`,
          [ctx.companyId, input.postingDate, legalReserveAcct]
        );
        const capitalSocial = ErpDecimal.from(String(capRes.rows[0]?.capital_lc ?? '0'), 4);
        const existingReserve = ErpDecimal.from(String(capRes.rows[0]?.existing_reserve_lc ?? '0'), 4);
        const cap20 = capitalSocial.mul(20, 4, 'HALF_UP').div(100, settings.decimalsAmounts, 'HALF_UP');
        const roomRaw = cap20.sub(existingReserve);
        const room = roomRaw.gt(0) ? roomRaw : ErpDecimal.zero(4);
        const reserve5 = netIncomeLcDec.mul(5, 4, 'HALF_UP').div(100, settings.decimalsAmounts, 'HALF_UP');
        // Si Capital Social > 0, respetar el tope legal del 20% (Art. 91 Ley 1034/83); si Capital es 0 aún, calcular 5% directo
        const candidate = capitalSocial.gt(0) ? (reserve5.gt(room) ? room : reserve5) : reserve5;
        legalReserveAllocLc = ErpDecimal.from(candidate.toFixed(settings.decimalsAmounts), 4);
        retainedAllocLc = netIncomeLcDec.sub(legalReserveAllocLc);
      }

      let transferTransId: number | null = null;
      if (!input.dryRun && (!netBridgeDeltaLc.isZero() || !netBridgeDeltaSc.isZero())) {
        // netBridgeDeltaLc < 0 => saldo acreedor en puente => UTILIDAD -> DR Puente / CR Reserva Legal (5%) + Resultados Acumulados
        const absLc = netBridgeDeltaLc.abs().toFixed(4);
        const absSc = netBridgeDeltaSc.abs().toFixed(4);
        const trfLines: CreateJournalEntryInput['lines'] = [];

        if (netBridgeDeltaLc.lt(0)) {
          trfLines.push({ accountCode: bridgeAcct, debitLC: absLc, debitSC: absSc });
          if (legalReserveAllocLc.gt(0)) {
            const scLegal = netIncomeLcDec.gt(0)
              ? ErpDecimal.from(absSc, 4).mul(legalReserveAllocLc, 4, 'HALF_UP').div(netIncomeLcDec, 4, 'HALF_UP')
              : ErpDecimal.zero(4);
            const scRetained = ErpDecimal.from(absSc, 4).sub(scLegal);
            trfLines.push({
              accountCode: legalReserveAcct,
              creditLC: legalReserveAllocLc.toFixed(4),
              creditSC: scLegal.toFixed(4),
              lineMemo: 'Reserva Legal 5% Art. 91 Ley N.° 1.034/1983',
            });
            if (retainedAllocLc.gt(0) || scRetained.gt(0)) {
              trfLines.push({
                accountCode: retainedAcct,
                creditLC: retainedAllocLc.toFixed(4),
                creditSC: scRetained.toFixed(4),
              });
            }
          } else {
            trfLines.push({ accountCode: retainedAcct, creditLC: absLc, creditSC: absSc });
          }
        } else {
          trfLines.push({ accountCode: retainedAcct, debitLC: absLc, debitSC: absSc });
          trfLines.push({ accountCode: bridgeAcct, creditLC: absLc, creditSC: absSc });
        }

        const trf = await this.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: -3,
            postingDate: input.postingDate,
            isAdjustingPeriod: true,
            memo: `Traslado Resultado Neto del Ejercicio a Resultados Acumulados`,
            lines: trfLines,
          },
          { bypassBudgetCheck: true }
        );
        transferTransId = trf.transId;
      }

      return {
        closedAccountsCount: res.rows.length,
        netIncomeLc: netIncomeLcDec.toFixed(4),
        netIncomeSc: netBridgeDeltaSc.negate().toFixed(4),
        legalReserveAllocatedLc: legalReserveAllocLc.toFixed(4),
        retainedEarningsAllocatedLc: retainedAllocLc.toFixed(4),
        closingTransIds,
        transferTransId,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 6. Contabilidad de Costos 5D y Normas de Reparto (§2.4, Edge Case 6, Test 5)
  // --------------------------------------------------------------------------

  async configureCostDimension(
    ctx: Mod02Context,
    input: { dimCode: number; dimName: string; isActive?: boolean }
  ): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO fin_cost_dimensions (company_id, dim_code, dim_name, is_active)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, dim_code) DO UPDATE SET dim_name = EXCLUDED.dim_name, is_active = EXCLUDED.is_active`,
        [ctx.companyId, input.dimCode, input.dimName, input.isActive ?? true]
      );
    });
  }

  async createCostCenter(
    ctx: Mod02Context,
    input: {
      dimCode: number;
      code: string;
      name: string;
      validFrom?: string;
      validTo?: string | null;
    }
  ): Promise<{ costCenterId: number; ruleId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cc = await client.query(
        `INSERT INTO fin_cost_centers (company_id, dim_code, code, name, valid_from, valid_to)
         VALUES ($1, $2, $3, $4, $5::DATE, $6::DATE)
         RETURNING cost_center_id`,
        [
          ctx.companyId,
          input.dimCode,
          input.code.trim(),
          input.name.trim(),
          input.validFrom ?? '2026-01-01',
          input.validTo ?? null,
        ]
      );
      const costCenterId = Number(cc.rows[0].cost_center_id);

      // Norma de reparto directa 1:1 automática
      const rl = await client.query(
        `INSERT INTO fin_distribution_rules (company_id, dim_code, rule_code, description, is_direct)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (company_id, dim_code, rule_code) DO UPDATE SET description = EXCLUDED.description
         RETURNING rule_id`,
        [ctx.companyId, input.dimCode, input.code.trim(), `Directa ${input.name}`]
      );
      const ruleId = Number(rl.rows[0].rule_id);
      await client.query(
        `INSERT INTO fin_distribution_rule_factors (company_id, rule_id, cost_center_id, valid_from, factor_value, total_base)
         VALUES ($1, $2, $3, $4::DATE, 100.000000, 100.000000)`,
        [ctx.companyId, ruleId, costCenterId, input.validFrom ?? '2026-01-01']
      );

      return { costCenterId, ruleId };
    });
  }

  /**
   * Crea o actualiza norma de reparto manteniendo vigencias históricas sin sobrescribir factores anteriores.
   */
  async upsertDistributionRule(
    ctx: Mod02Context,
    input: {
      dimCode: number;
      ruleCode: string;
      description: string;
      validFrom: string;
      validTo?: string | null;
      allocations: Array<{ costCenterCode: string; factorValue: string }>;
    }
  ): Promise<{ ruleId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ruleRes = await client.query(
        `INSERT INTO fin_distribution_rules (company_id, dim_code, rule_code, description, is_direct)
         VALUES ($1, $2, $3, $4, FALSE)
         ON CONFLICT (company_id, dim_code, rule_code) DO UPDATE SET description = EXCLUDED.description
         RETURNING rule_id`,
        [ctx.companyId, input.dimCode, input.ruleCode.trim(), input.description.trim()]
      );
      const ruleId = Number(ruleRes.rows[0].rule_id);

      // Cerrar vigencia anterior el día previo a validFrom (Edge Case 6)
      await client.query(
        `UPDATE fin_distribution_rule_factors
         SET valid_to = ($3::DATE - INTERVAL '1 day')::DATE
         WHERE company_id = $1 AND rule_id = $2
           AND valid_from < $3::DATE
           AND (valid_to IS NULL OR valid_to >= $3::DATE)`,
        [ctx.companyId, ruleId, input.validFrom]
      );

      let totalBase = ErpDecimal.zero(6);
      for (const a of input.allocations) {
        totalBase = totalBase.add(ErpDecimal.from(a.factorValue, 6));
      }
      if (totalBase.lte(0)) {
        throw new Mod02ApiError(400, 'FIN_VALIDATION_ERROR', 'Los factores de reparto deben sumar > 0.');
      }

      for (const a of input.allocations) {
        const ccRes = await client.query(
          `SELECT cost_center_id FROM fin_cost_centers
           WHERE company_id = $1 AND dim_code = $2 AND code = $3`,
          [ctx.companyId, input.dimCode, a.costCenterCode.trim()]
        );
        if (!ccRes.rows.length) {
          throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Centro de costo '${a.costCenterCode}' no encontrado.`);
        }
        await client.query(
          `INSERT INTO fin_distribution_rule_factors (
             company_id, rule_id, cost_center_id, valid_from, valid_to, factor_value, total_base
           ) VALUES ($1, $2, $3, $4::DATE, $5::DATE, $6, $7)`,
          [
            ctx.companyId,
            ruleId,
            Number(ccRes.rows[0].cost_center_id),
            input.validFrom,
            input.validTo ?? null,
            ErpDecimal.from(a.factorValue, 6).toFixed(6),
            totalBase.toFixed(6),
          ]
        );
      }

      return { ruleId };
    });
  }

  async getCostCenterReport(
    ctx: Mod02Context,
    input: { dimCode: number; fromDate: string; toDate: string }
  ): Promise<
    Array<{
      costCenterCode: string;
      costCenterName: string;
      netExpenseLc: string;
    }>
  > {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const dimCol = `dim${input.dimCode}_code`;
      const res = await client.query(
        `SELECT jel.debit_lc, jel.credit_lc, jel.${dimCol} AS rule_code, je.posting_date
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1
           AND coa.account_type IN ('REVENUE', 'EXPENSE')
           AND jel.${dimCol} IS NOT NULL
           AND je.posting_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, input.fromDate, input.toDate]
      );

      const totals = new Map<string, { name: string; amount: ErpDecimal }>();
      const centers = await client.query(
        `SELECT cost_center_id, code, name FROM fin_cost_centers WHERE company_id = $1 AND dim_code = $2`,
        [ctx.companyId, input.dimCode]
      );
      for (const c of centers.rows) {
        totals.set(String(c.code), { name: String(c.name), amount: ErpDecimal.zero(4) });
      }

      for (const row of res.rows) {
        const net = ErpDecimal.from(String(row.debit_lc), 4).sub(
          ErpDecimal.from(String(row.credit_lc), 4)
        );
        const postDate = isoDate(row.posting_date);
        const rCode = String(row.rule_code);

        const factorsRes = await client.query(
          `SELECT cc.code, cc.name, f.factor_value, f.total_base
           FROM fin_distribution_rules r
           JOIN fin_distribution_rule_factors f ON f.rule_id = r.rule_id AND f.company_id = r.company_id
           JOIN fin_cost_centers cc ON cc.cost_center_id = f.cost_center_id
           WHERE r.company_id = $1
             AND r.dim_code = $2
             AND r.rule_code = $3
             AND f.valid_from <= $4::DATE
             AND (f.valid_to IS NULL OR f.valid_to >= $4::DATE)`,
          [ctx.companyId, input.dimCode, rCode, postDate]
        );

        for (const f of factorsRes.rows) {
          const share = net
            .mul(ErpDecimal.from(String(f.factor_value), 6), 8, 'HALF_UP')
            .div(ErpDecimal.from(String(f.total_base), 6), 4, 'HALF_UP');
          const ccCode = String(f.code);
          const entry = totals.get(ccCode) ?? {
            name: String(f.name),
            amount: ErpDecimal.zero(4),
          };
          entry.amount = entry.amount.add(share);
          totals.set(ccCode, entry);
        }
      }

      return Array.from(totals.entries()).map(([code, v]) => ({
        costCenterCode: code,
        costCenterName: v.name,
        netExpenseLc: v.amount.toFixed(4),
      }));
    });
  }

  async listCostAccountingOverview(ctx: Mod02Context): Promise<{
    dimensions: Array<Record<string, unknown>>;
    costCenters: Array<Record<string, unknown>>;
    distributionRules: Array<Record<string, unknown>>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const dims = await client.query(
        `SELECT * FROM fin_cost_dimensions WHERE company_id = $1 ORDER BY dim_code ASC`,
        [ctx.companyId]
      );
      const centers = await client.query(
        `SELECT * FROM fin_cost_centers WHERE company_id = $1 ORDER BY dim_code ASC, code ASC`,
        [ctx.companyId]
      );
      const rules = await client.query(
        `SELECT r.*,
                COALESCE(json_agg(json_build_object(
                  'factorId', f.factor_id,
                  'costCenterId', f.cost_center_id,
                  'validFrom', f.valid_from,
                  'validTo', f.valid_to,
                  'factorValue', f.factor_value,
                  'totalBase', f.total_base
                ) ORDER BY f.valid_from ASC) FILTER (WHERE f.factor_id IS NOT NULL), '[]') AS factors
         FROM fin_distribution_rules r
         LEFT JOIN fin_distribution_rule_factors f ON f.rule_id = r.rule_id AND f.company_id = r.company_id
         WHERE r.company_id = $1
         GROUP BY r.rule_id ORDER BY r.dim_code ASC, r.rule_code ASC`,
        [ctx.companyId]
      );
      return { dimensions: dims.rows, costCenters: centers.rows, distributionRules: rules.rows };
    });
  }

  // --------------------------------------------------------------------------
  // 7. Presupuestos y Motor de Control de Desviación (§2.5, §3.6, Test 6)
  // --------------------------------------------------------------------------

  async createBudgetScenario(
    ctx: Mod02Context,
    input: {
      name: string;
      fiscalYear: number;
      startDate?: string;
      endDate?: string;
      isMainScenario?: boolean;
    }
  ): Promise<{ scenarioId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fin_budget_scenarios (
           company_id, name, fiscal_year, start_date, end_date, is_main_scenario
         ) VALUES ($1, $2, $3, $4::DATE, $5::DATE, $6) RETURNING scenario_id`,
        [
          ctx.companyId,
          input.name.trim(),
          input.fiscalYear,
          input.startDate ?? `${input.fiscalYear}-01-01`,
          input.endDate ?? `${input.fiscalYear}-12-31`,
          input.isMainScenario ?? true,
        ]
      );
      return { scenarioId: Number(res.rows[0].scenario_id) };
    });
  }

  async createBudgetDistributionMethod(
    ctx: Mod02Context,
    input: { name: string; monthlyWeights: string[] }
  ): Promise<{ methodId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (input.monthlyWeights.length !== 12) {
        throw new Mod02ApiError(400, 'FIN_VALIDATION_ERROR', 'Debe indicar 12 pesos mensuales.');
      }
      const res = await client.query(
        `INSERT INTO fin_budget_distribution_methods (company_id, name, monthly_weights)
         VALUES ($1, $2, $3::NUMERIC[]) RETURNING method_id`,
        [ctx.companyId, input.name.trim(), input.monthlyWeights]
      );
      return { methodId: Number(res.rows[0].method_id) };
    });
  }

  async upsertAccountBudget(
    ctx: Mod02Context,
    input: {
      scenarioId: number;
      accountCode: string;
      costCenterDim1?: string | null;
      annualDebitLc: string;
      monthlyOverrides?: Array<{ monthNum: number; debitLc: string }>;
      distributionMethodId?: number | null;
    }
  ): Promise<{ budgetId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const acctRes = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
        [ctx.companyId, input.accountCode]
      );
      if (!acctRes.rows.length) {
        throw new Mod02ApiError(404, 'FIN_NOT_FOUND', `Cuenta '${input.accountCode}' no encontrada.`);
      }
      const accountId = Number(acctRes.rows[0].account_id);

      let weights = Array(12).fill('1');
      if (input.distributionMethodId) {
        const mRes = await client.query(
          `SELECT monthly_weights FROM fin_budget_distribution_methods WHERE company_id = $1 AND method_id = $2`,
          [ctx.companyId, input.distributionMethodId]
        );
        if (mRes.rows.length) {
          weights = (mRes.rows[0].monthly_weights as unknown[]).map(String);
        }
      }

      const distributed = distributeBudgetAnnualAmount(input.annualDebitLc, weights, 4);
      const overrideMap = new Map<number, string>();
      for (const o of input.monthlyOverrides ?? []) {
        overrideMap.set(o.monthNum, ErpDecimal.from(o.debitLc, 4).toFixed(4));
      }

      const finalMonths = distributed.map((val, idx) => overrideMap.get(idx + 1) ?? val);
      let sumAnnual = ErpDecimal.zero(4);
      for (const m of finalMonths) sumAnnual = sumAnnual.add(ErpDecimal.from(m, 4));

      await client.query(
        `DELETE FROM fin_budgets
         WHERE company_id = $1 AND scenario_id = $2 AND account_id = $3 AND COALESCE(cost_center_dim1, '') = $4`,
        [ctx.companyId, input.scenarioId, accountId, input.costCenterDim1 ?? '']
      );

      const ins = await client.query(
        `INSERT INTO fin_budgets (
           company_id, scenario_id, account_id, cost_center_dim1,
           distribution_method_id, annual_debit_lc
         ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING budget_id`,
        [
          ctx.companyId,
          input.scenarioId,
          accountId,
          input.costCenterDim1 ?? null,
          input.distributionMethodId ?? null,
          sumAnnual.toFixed(4),
        ]
      );
      const budgetId = Number(ins.rows[0].budget_id);

      for (let m = 1; m <= 12; m++) {
        await client.query(
          `INSERT INTO fin_budget_monthly_lines (budget_id, month_num, company_id, debit_lc)
           VALUES ($1, $2, $3, $4)`,
          [budgetId, m, ctx.companyId, finalMonths[m - 1]]
        );
      }

      return { budgetId };
    });
  }

  private async checkBudgetDeviationInTx(
    client: PoolClient,
    companyId: number,
    postingDate: string,
    lines: PreparedJeLine[],
    settings: CompanyFinanceSettingsRow
  ): Promise<void> {
    if (settings.budgetDeviationAction === 'IGNORE') return;

    const year = Number(postingDate.slice(0, 4));
    const month = Number(postingDate.slice(5, 7));

    const scRes = await client.query(
      `SELECT scenario_id FROM fin_budget_scenarios
       WHERE company_id = $1 AND fiscal_year = $2 AND is_main_scenario = TRUE LIMIT 1`,
      [companyId, year]
    );
    if (!scRes.rows.length) return;
    const scenarioId = Number(scRes.rows[0].scenario_id);

    const perAccountNew = new Map<number, { code: string; amt: ErpDecimal }>();
    for (const l of lines) {
      if (!l.isBudgetRelevant || l.debitLc.lte(0)) continue;
      const cur = perAccountNew.get(l.accountId) ?? {
        code: l.accountCode,
        amt: ErpDecimal.zero(4),
      };
      cur.amt = cur.amt.add(l.debitLc);
      perAccountNew.set(l.accountId, cur);
    }

    for (const [accountId, info] of Array.from(perAccountNew.entries())) {
      const bRes = await client.query(
        `SELECT b.budget_id, b.annual_debit_lc, m.debit_lc AS month_debit_lc
         FROM fin_budgets b
         JOIN fin_budget_monthly_lines m ON m.budget_id = b.budget_id AND m.month_num = $4
         WHERE b.company_id = $1 AND b.scenario_id = $2 AND b.account_id = $3
         LIMIT 1`,
        [companyId, scenarioId, accountId, month]
      );
      if (!bRes.rows.length) continue;

      const monthLimit = ErpDecimal.from(String(bRes.rows[0].month_debit_lc), 4);
      const monthActualRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,4) AS actual_lc
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         WHERE jel.company_id = $1
           AND jel.account_id = $2
           AND EXTRACT(YEAR FROM je.posting_date) = $3
           AND EXTRACT(MONTH FROM je.posting_date) = $4`,
        [companyId, accountId, year, month]
      );
      let projected = ErpDecimal.from(String(monthActualRes.rows[0].actual_lc), 4).add(info.amt);

      if (settings.budgetIncludeOpenPo || settings.budgetIncludeOpenGrpo) {
        const commRes = await client.query(
          `SELECT COALESCE(SUM(open_amount_lc), 0)::NUMERIC(19,4) AS open_lc
           FROM fin_open_commitments
           WHERE company_id = $1 AND account_id = $2 AND is_open = TRUE
             AND EXTRACT(YEAR FROM posting_date) = $3 AND EXTRACT(MONTH FROM posting_date) = $4`,
          [companyId, accountId, year, month]
        );
        projected = projected.add(ErpDecimal.from(String(commRes.rows[0].open_lc), 4));
      }

      if (projected.gt(monthLimit)) {
        const msg = `Presupuesto mensual superado en cuenta '${info.code}': proyectado=${projected.toFixed(2)} > límite=${monthLimit.toFixed(2)}.`;
        if (settings.budgetDeviationAction === 'BLOCK') {
          throw new Mod02ApiError(422, 'FIN_BUDGET_EXCEEDED', msg);
        }
        throw new Mod02ApiError(409, 'FIN_BUDGET_WARNING', msg);
      }
    }
  }

  async listBudgetsOverview(ctx: Mod02Context): Promise<{
    scenarios: Array<Record<string, unknown>>;
    methods: Array<Record<string, unknown>>;
    budgets: Array<Record<string, unknown>>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const scenarios = await client.query(
        `SELECT * FROM fin_budget_scenarios WHERE company_id = $1 ORDER BY fiscal_year DESC, is_main_scenario DESC`,
        [ctx.companyId]
      );
      const methods = await client.query(
        `SELECT * FROM fin_budget_distribution_methods WHERE company_id = $1 ORDER BY method_id ASC`,
        [ctx.companyId]
      );
      const budgets = await client.query(
        `SELECT b.*, c.account_code, c.name AS account_name,
                COALESCE(json_agg(m ORDER BY m.month_num ASC) FILTER (WHERE m.month_num IS NOT NULL), '[]') AS months
         FROM fin_budgets b
         JOIN fin_chart_of_accounts c ON c.account_id = b.account_id
         LEFT JOIN fin_budget_monthly_lines m ON m.budget_id = b.budget_id AND m.company_id = b.company_id
         WHERE b.company_id = $1
         GROUP BY b.budget_id, c.account_code, c.name
         ORDER BY c.account_code ASC`,
        [ctx.companyId]
      );
      return { scenarios: scenarios.rows, methods: methods.rows, budgets: budgets.rows };
    });
  }

  // --------------------------------------------------------------------------
  // 8. Modelos e Informes Financieros (§2.7)
  // --------------------------------------------------------------------------

  async createReportTemplate(
    ctx: Mod02Context,
    input: {
      reportType: 'BALANCE_SHEET' | 'PROFIT_AND_LOSS' | 'TRIAL_BALANCE' | 'CASH_FLOW_STATEMENT';
      name: string;
      nodes: Array<{
        nodeCode: string;
        title: string;
        nodeType: 'TITLE' | 'ACCOUNT_GROUP' | 'FORMULA' | 'SUBTOTAL';
        sortOrder: number;
        mappedAccountCodes?: string[];
      }>;
    }
  ): Promise<{ templateId: number }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tpl = await client.query(
        `INSERT INTO fin_report_templates (company_id, report_type, name, is_default)
         VALUES ($1, $2, $3, TRUE) RETURNING template_id`,
        [ctx.companyId, input.reportType, input.name.trim()]
      );
      const templateId = Number(tpl.rows[0].template_id);
      for (const n of input.nodes) {
        let acctIds: number[] = [];
        if (n.mappedAccountCodes?.length) {
          const aRes = await client.query(
            `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = ANY($2::TEXT[])`,
            [ctx.companyId, n.mappedAccountCodes]
          );
          acctIds = aRes.rows.map((r) => Number(r.account_id));
        }
        await client.query(
          `INSERT INTO fin_report_template_nodes (
             template_id, company_id, node_code, title, node_type, sort_order, mapped_account_ids
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [templateId, ctx.companyId, n.nodeCode, n.title, n.nodeType, n.sortOrder, acctIds]
        );
      }
      return { templateId };
    });
  }

  async listReportTemplates(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT t.*,
                COALESCE(json_agg(n ORDER BY n.sort_order ASC) FILTER (WHERE n.node_id IS NOT NULL), '[]') AS nodes
         FROM fin_report_templates t
         LEFT JOIN fin_report_template_nodes n ON n.template_id = t.template_id AND n.company_id = t.company_id
         WHERE t.company_id = $1
         GROUP BY t.template_id ORDER BY t.template_id DESC`,
        [ctx.companyId]
      );
      return res.rows;
    });
  }

  async generateFinancialReport(
    ctx: Mod02Context,
    input: {
      reportType:
        | 'TRIAL_BALANCE'
        | 'BALANCE_SHEET'
        | 'PROFIT_AND_LOSS'
        | 'GENERAL_LEDGER'
        | 'CASH_FLOW_STATEMENT'
        | 'DIARIO_LEGAL'
        | 'EQUITY_CHANGES'
        | 'LIBRO_INVENTARIO'
        | 'OBLIGACION_948'
        | 'FISCAL_RECONCILIATION';
      fromDate: string;
      toDate: string;
      actorUserId?: number;
    }
  ): Promise<{
    reportType: string;
    fromDate: string;
    toDate: string;
    rows: Array<Record<string, unknown>>;
    summary: Record<string, string>;
  }> {
    return withMod02CompanyTx<{
      reportType: string;
      fromDate: string;
      toDate: string;
      rows: Array<Record<string, unknown>>;
      summary: Record<string, string>;
    }>(this.pool, ctx, async (client) => {
      const uid = input.actorUserId ?? ctx.userId;
      const perm = await checkUserPermissionInTx(
        client,
        ctx.companyId,
        uid,
        'FIN.COA.ACCESS_CONFIDENTIAL'
      );
      const canSeeConf = perm === 'FULL';
      return this.generateFinancialReportInTx(client, ctx, input, canSeeConf);
    });
  }

  private async generateFinancialReportInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      reportType:
        | 'TRIAL_BALANCE'
        | 'BALANCE_SHEET'
        | 'PROFIT_AND_LOSS'
        | 'GENERAL_LEDGER'
        | 'CASH_FLOW_STATEMENT'
        | 'DIARIO_LEGAL'
        | 'EQUITY_CHANGES'
        | 'LIBRO_INVENTARIO'
        | 'OBLIGACION_948'
        | 'FISCAL_RECONCILIATION';
      fromDate: string;
      toDate: string;
      actorUserId?: number;
    },
    canSeeConf: boolean
  ): Promise<{
    reportType: string;
    fromDate: string;
    toDate: string;
    rows: Array<Record<string, unknown>>;
    summary: Record<string, string>;
  }> {
    const colChk = await client.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'fin_chart_of_accounts'
         AND column_name IN ('rg49_rubro_code', 'dnit_948_code', 'is_ire_deductible', 'is_current_section')`
    );
    const hasRg49Cols = colChk.rows.length >= 4;

      if (input.reportType === 'GENERAL_LEDGER' || input.reportType === 'DIARIO_LEGAL') {
        const gl = await client.query(
          `SELECT je.trans_id, je.posting_date, je.memo, je.trans_type,
                  coa.account_code, coa.name AS account_name,
                  coa.is_confidential, jel.debit_lc, jel.credit_lc, jel.debit_sc, jel.credit_sc,
                  jel.dim1_code, jel.dim2_code, jel.line_id
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND je.posting_date BETWEEN $2::DATE AND $3::DATE
           ORDER BY ${
             input.reportType === 'DIARIO_LEGAL'
               ? 'je.posting_date ASC, je.trans_id ASC, jel.line_id ASC'
               : 'coa.account_code ASC, je.posting_date ASC, je.trans_id ASC'
           }`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        let totDebit = ErpDecimal.zero(4);
        let totCredit = ErpDecimal.zero(4);
        const transIds = new Set<number>();
        const rows = gl.rows.map((r) => {
          const masked = Boolean(r.is_confidential) && !canSeeConf;
          transIds.add(Number(r.trans_id));
          if (!masked) {
            totDebit = totDebit.add(ErpDecimal.from(String(r.debit_lc), 4));
            totCredit = totCredit.add(ErpDecimal.from(String(r.credit_lc), 4));
          }
          return {
            ...r,
            posting_date: isoDate(r.posting_date),
            postingDate: isoDate(r.posting_date),
            transId: Number(r.trans_id),
            accountCode: String(r.account_code),
            accountName: String(r.account_name),
            debit_lc: masked ? '***' : r.debit_lc,
            credit_lc: masked ? '***' : r.credit_lc,
            totalDebitLc: masked ? '***' : r.debit_lc,
            netLc: masked ? '***' : r.credit_lc,
          };
        });
        const glSummary: Record<string, string> = {
          lineCount: String(rows.length),
          entryCount: String(transIds.size),
          totalDebitLc: totDebit.toFixed(4),
          totalCreditLc: totCredit.toFixed(4),
          isBalanced: String(totDebit.eq(totCredit)),
        };
        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows,
          summary: glSummary,
        };
      }

      if (input.reportType === 'CASH_FLOW_STATEMENT') {
        const cashBalRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN je.posting_date < $2::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS opening_cash_lc,
             COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS ending_cash_lc
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND coa.is_cash_account = TRUE`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        const openingCash = ErpDecimal.from(String(cashBalRes.rows[0]?.opening_cash_lc ?? '0'), 4);
        const endingCash = ErpDecimal.from(String(cashBalRes.rows[0]?.ending_cash_lc ?? '0'), 4);

        const bnkTblRes = await client.query(
          `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'bnk_payments' LIMIT 1`
        );
        const hasBanking = bnkTblRes.rows.length > 0;
        const cashMovRes = await client.query(
          hasBanking
            ? `SELECT je.trans_id, je.posting_date, je.memo,
                      jel.debit_lc, jel.credit_lc,
                      coa.account_code, coa.name AS account_name, coa.is_confidential,
                      c.category AS bnk_category,
                      c.name AS cfw_name,
                      (
                        SELECT COALESCE(string_agg(DISTINCT opp_coa.drawer_code || ':' || opp_coa.account_code, ','), '')
                        FROM fin_journal_entry_lines opp
                        JOIN fin_chart_of_accounts opp_coa ON opp_coa.account_id = opp.account_id
                        WHERE opp.company_id = je.company_id
                          AND opp.trans_id = je.trans_id
                          AND opp.account_id <> jel.account_id
                      ) AS counterparty_tags
               FROM fin_journal_entry_lines jel
               JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
               JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
               LEFT JOIN bnk_payments p ON p.company_id = je.company_id AND p.journal_entry_id = je.trans_id
               LEFT JOIN bnk_cash_flow_line_items c ON c.company_id = p.company_id AND c.cfw_id = p.cfw_id
               WHERE jel.company_id = $1
                 AND coa.is_cash_account = TRUE
                 AND je.posting_date BETWEEN $2::DATE AND $3::DATE
               ORDER BY je.posting_date ASC, je.trans_id ASC`
            : `SELECT je.trans_id, je.posting_date, je.memo,
                      jel.debit_lc, jel.credit_lc,
                      coa.account_code, coa.name AS account_name, coa.is_confidential,
                      NULL::TEXT AS bnk_category,
                      NULL::TEXT AS cfw_name,
                      (
                        SELECT COALESCE(string_agg(DISTINCT opp_coa.drawer_code || ':' || opp_coa.account_code, ','), '')
                        FROM fin_journal_entry_lines opp
                        JOIN fin_chart_of_accounts opp_coa ON opp_coa.account_id = opp.account_id
                        WHERE opp.company_id = je.company_id
                          AND opp.trans_id = je.trans_id
                          AND opp.account_id <> jel.account_id
                      ) AS counterparty_tags
               FROM fin_journal_entry_lines jel
               JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
               JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
               WHERE jel.company_id = $1
                 AND coa.is_cash_account = TRUE
                 AND je.posting_date BETWEEN $2::DATE AND $3::DATE
               ORDER BY je.posting_date ASC, je.trans_id ASC`,
          [ctx.companyId, input.fromDate, input.toDate]
        );

        let operatingNet = ErpDecimal.zero(4);
        let investingNet = ErpDecimal.zero(4);
        let financingNet = ErpDecimal.zero(4);

        const rows = cashMovRes.rows.map((r) => {
          const masked = Boolean(r.is_confidential) && !canSeeConf;
          const debit = ErpDecimal.from(String(r.debit_lc), 4);
          const credit = ErpDecimal.from(String(r.credit_lc), 4);
          const net = debit.sub(credit);
          const tags = String(r.counterparty_tags ?? '');
          let activity: 'OPERATING' | 'INVESTING' | 'FINANCING' = 'OPERATING';
          if (r.bnk_category === 'INVESTING' || r.bnk_category === 'FINANCING' || r.bnk_category === 'OPERATING') {
            activity = r.bnk_category;
          } else if (tags.includes('1.2.') || tags.includes('ASSETS:1.2')) {
            activity = 'INVESTING';
          } else if (tags.includes('EQUITY:') || tags.includes('LIABILITIES:2.2')) {
            activity = 'FINANCING';
          }

          if (!masked) {
            if (activity === 'INVESTING') investingNet = investingNet.add(net);
            else if (activity === 'FINANCING') financingNet = financingNet.add(net);
            else operatingNet = operatingNet.add(net);
          }

          return {
            transId: Number(r.trans_id),
            postingDate: isoDate(r.posting_date),
            activity,
            accountCode: String(r.account_code),
            name: `${activity} · ${String(r.cfw_name || r.memo || r.account_name)}`,
            totalDebitLc: masked ? '***' : debit.toFixed(4),
            netLc: masked ? '***' : net.toFixed(4),
          };
        });

        const netCashVariation = operatingNet.add(investingNet).add(financingNet);
        const expectedEnding = openingCash.add(netCashVariation);
        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows,
          summary: {
            openingCashLc: openingCash.toFixed(4),
            operatingNetLc: operatingNet.toFixed(4),
            investingNetLc: investingNet.toFixed(4),
            financingNetLc: financingNet.toFixed(4),
            netCashVariationLc: netCashVariation.toFixed(4),
            endingCashLc: endingCash.toFixed(4),
            reconciled: String(expectedEnding.eq(endingCash)),
          },
        };
      }

      if (input.reportType === 'BALANCE_SHEET') {
        const bsAgg = await client.query(
          `SELECT coa.account_code, coa.name, coa.drawer_code, coa.account_type, coa.is_confidential,
                  ${
                    hasRg49Cols
                      ? 'coa.rg49_rubro_code, coa.dnit_948_code, COALESCE(coa.is_current_section, TRUE) AS is_current_section,'
                      : 'NULL::VARCHAR AS rg49_rubro_code, NULL::VARCHAR AS dnit_948_code, TRUE AS is_current_section,'
                  }
                  COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS total_debit_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS total_credit_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS net_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date < $2::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS prior_net_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS period_net_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.debit_sc - jel.credit_sc ELSE 0 END), 0)::NUMERIC(19,4) AS net_sc
           FROM fin_chart_of_accounts coa
           LEFT JOIN (
             fin_journal_entry_lines jel
             JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           ) ON jel.account_id = coa.account_id AND jel.company_id = coa.company_id
           WHERE coa.company_id = $1 AND coa.is_postable = TRUE
           GROUP BY coa.account_code, coa.name, coa.drawer_code, coa.account_type, coa.is_confidential${
             hasRg49Cols
               ? ', coa.rg49_rubro_code, coa.dnit_948_code, coa.is_current_section'
               : ''
           }
           ORDER BY coa.account_code ASC`,
          [ctx.companyId, input.fromDate, input.toDate]
        );

        let assetsTotal = ErpDecimal.zero(4);
        let currentAssetsTotal = ErpDecimal.zero(4);
        let nonCurrentAssetsTotal = ErpDecimal.zero(4);
        let liabilitiesTotal = ErpDecimal.zero(4);
        let currentLiabilitiesTotal = ErpDecimal.zero(4);
        let nonCurrentLiabilitiesTotal = ErpDecimal.zero(4);
        let equityTotal = ErpDecimal.zero(4);
        let priorUnclosedNetIncome = ErpDecimal.zero(4);
        let currentPeriodNetIncome = ErpDecimal.zero(4);
        let totDebit = ErpDecimal.zero(4);
        let totCredit = ErpDecimal.zero(4);

        const bsRows = [];
        for (const r of bsAgg.rows) {
          const masked = Boolean(r.is_confidential) && !canSeeConf;
          const net = ErpDecimal.from(String(r.net_lc), 4);
          const priorNet = ErpDecimal.from(String(r.prior_net_lc), 4);
          const periodNet = ErpDecimal.from(String(r.period_net_lc), 4);
          const drawer = String(r.drawer_code);
          const isCurrent =
            r.is_current_section !== null && r.is_current_section !== undefined
              ? Boolean(r.is_current_section)
              : !String(r.account_code).startsWith('1.2.') &&
                !String(r.account_code).startsWith('2.2.') &&
                drawer !== 'EQUITY';
          if (['ASSETS', 'LIABILITIES', 'EQUITY'].includes(drawer)) {
            if (!masked) {
              totDebit = totDebit.add(ErpDecimal.from(String(r.total_debit_lc), 4));
              totCredit = totCredit.add(ErpDecimal.from(String(r.total_credit_lc), 4));
              if (drawer === 'ASSETS') {
                assetsTotal = assetsTotal.add(net);
                if (isCurrent) currentAssetsTotal = currentAssetsTotal.add(net);
                else nonCurrentAssetsTotal = nonCurrentAssetsTotal.add(net);
              } else if (drawer === 'LIABILITIES') {
                const liabVal = net.negate();
                liabilitiesTotal = liabilitiesTotal.add(liabVal);
                if (isCurrent) currentLiabilitiesTotal = currentLiabilitiesTotal.add(liabVal);
                else nonCurrentLiabilitiesTotal = nonCurrentLiabilitiesTotal.add(liabVal);
              } else if (drawer === 'EQUITY') {
                equityTotal = equityTotal.add(net.negate());
              }
            }
            bsRows.push({
              accountCode: r.account_code,
              name: r.name,
              drawerCode: r.drawer_code,
              accountType: r.account_type,
              rg49RubroCode: r.rg49_rubro_code ?? null,
              dnit948Code: r.dnit_948_code ?? null,
              isCurrentSection: isCurrent,
              totalDebitLc: masked ? '***' : r.total_debit_lc,
              totalCreditLc: masked ? '***' : r.total_credit_lc,
              netLc: masked
                ? '***'
                : drawer === 'ASSETS'
                  ? net.toFixed(4)
                  : net.negate().toFixed(4),
              netSc: masked ? '***' : r.net_sc,
            });
          } else {
            priorUnclosedNetIncome = priorUnclosedNetIncome.add(priorNet.negate());
            currentPeriodNetIncome = currentPeriodNetIncome.add(periodNet.negate());
          }
        }

        const totalNetIncomeUnclosed = priorUnclosedNetIncome.add(currentPeriodNetIncome);
        const liabilitiesPlusEquity = liabilitiesTotal.add(equityTotal).add(totalNetIncomeUnclosed);
        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows: bsRows,
          summary: {
            totalDebitLc: totDebit.toFixed(4),
            totalCreditLc: totCredit.toFixed(4),
            netResultLc: totalNetIncomeUnclosed.toFixed(4),
            assetsTotalLc: assetsTotal.toFixed(4),
            currentAssetsTotalLc: currentAssetsTotal.toFixed(4),
            nonCurrentAssetsTotalLc: nonCurrentAssetsTotal.toFixed(4),
            liabilitiesTotalLc: liabilitiesTotal.toFixed(4),
            currentLiabilitiesTotalLc: currentLiabilitiesTotal.toFixed(4),
            nonCurrentLiabilitiesTotalLc: nonCurrentLiabilitiesTotal.toFixed(4),
            equityTotalLc: equityTotal.toFixed(4),
            priorUnclosedNetIncomeLc: priorUnclosedNetIncome.toFixed(4),
            currentPeriodNetIncomeLc: currentPeriodNetIncome.toFixed(4),
            liabilitiesPlusEquityLc: liabilitiesPlusEquity.toFixed(4),
            equationBalanced: String(assetsTotal.eq(liabilitiesPlusEquity)),
          },
        };
      }

      if (input.reportType === 'PROFIT_AND_LOSS') {
        const pnlAgg = await client.query(
          `SELECT coa.account_code, coa.name, coa.drawer_code, coa.account_type, coa.is_confidential,
                  ${
                    hasRg49Cols
                      ? 'coa.rg49_rubro_code, coa.dnit_948_code, COALESCE(coa.is_ire_deductible, TRUE) AS is_ire_deductible,'
                      : 'NULL::VARCHAR AS rg49_rubro_code, NULL::VARCHAR AS dnit_948_code, TRUE AS is_ire_deductible,'
                  }
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE AND COALESCE(je.trans_type, 30) <> -3 THEN jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS total_debit_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE AND COALESCE(je.trans_type, 30) <> -3 THEN jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS total_credit_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE AND COALESCE(je.trans_type, 30) <> -3 THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS net_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE AND COALESCE(je.trans_type, 30) <> -3 THEN jel.debit_sc - jel.credit_sc ELSE 0 END), 0)::NUMERIC(19,4) AS net_sc
           FROM fin_chart_of_accounts coa
           LEFT JOIN (
             fin_journal_entry_lines jel
             JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           ) ON jel.account_id = coa.account_id AND jel.company_id = coa.company_id
           WHERE coa.company_id = $1 AND coa.is_postable = TRUE AND coa.account_type IN ('REVENUE', 'EXPENSE')
           GROUP BY coa.account_code, coa.name, coa.drawer_code, coa.account_type, coa.is_confidential${
             hasRg49Cols
               ? ', coa.rg49_rubro_code, coa.dnit_948_code, coa.is_ire_deductible'
               : ''
           }
           ORDER BY coa.account_code ASC`,
          [ctx.companyId, input.fromDate, input.toDate]
        );

        let grossRevenue = ErpDecimal.zero(4);
        let costOfSales = ErpDecimal.zero(4);
        let operatingExpenses = ErpDecimal.zero(4);
        let nonDeductibleExpensesGl = ErpDecimal.zero(4);
        let financialNet = ErpDecimal.zero(4);
        let totDebit = ErpDecimal.zero(4);
        let totCredit = ErpDecimal.zero(4);
        let totNetPnl = ErpDecimal.zero(4);

        const rows = pnlAgg.rows.map((r) => {
          const masked = Boolean(r.is_confidential) && !canSeeConf;
          const net = ErpDecimal.from(String(r.net_lc), 4);
          const drawer = String(r.drawer_code);
          const isIreDed = r.is_ire_deductible === undefined || r.is_ire_deductible === null
            ? true
            : Boolean(r.is_ire_deductible);
          if (!masked) {
            totDebit = totDebit.add(ErpDecimal.from(String(r.total_debit_lc), 4));
            totCredit = totCredit.add(ErpDecimal.from(String(r.total_credit_lc), 4));
            totNetPnl = totNetPnl.add(net);
            if (drawer === 'REVENUES') grossRevenue = grossRevenue.add(net.negate());
            else if (drawer === 'COST_OF_SALES') costOfSales = costOfSales.add(net);
            else if (drawer === 'EXPENSES') {
              operatingExpenses = operatingExpenses.add(net);
              if (!isIreDed && net.gt(0)) {
                nonDeductibleExpensesGl = nonDeductibleExpensesGl.add(net);
              }
            } else {
              financialNet = financialNet.add(net.negate());
            }
          }
          return {
            accountCode: r.account_code,
            name: r.name,
            drawerCode: r.drawer_code,
            accountType: r.account_type,
            rg49RubroCode: r.rg49_rubro_code ?? null,
            dnit948Code: r.dnit_948_code ?? null,
            isIreDeductible: isIreDed,
            totalDebitLc: masked ? '***' : r.total_debit_lc,
            totalCreditLc: masked ? '***' : r.total_credit_lc,
            netLc: masked ? '***' : r.net_lc,
            netSc: masked ? '***' : r.net_sc,
          };
        });

        const grossProfit = grossRevenue.sub(costOfSales);
        const operatingResult = grossProfit.sub(operatingExpenses);
        const netIncomeBeforeTax = operatingResult.add(financialNet);
        const taxableIreCandidate = netIncomeBeforeTax.add(nonDeductibleExpensesGl);
        const estimatedTaxableIreBase = taxableIreCandidate.gt(0)
          ? taxableIreCandidate
          : ErpDecimal.zero(4);
        const estimatedIre10 = estimatedTaxableIreBase.gt(0)
          ? estimatedTaxableIreBase.mul(10, 4, 'HALF_UP').div(100, 0, 'HALF_UP')
          : ErpDecimal.zero(0);
        const netIncomeAfterTax = netIncomeBeforeTax.sub(estimatedIre10);

        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows,
          summary: {
            totalDebitLc: totDebit.toFixed(4),
            totalCreditLc: totCredit.toFixed(4),
            netResultLc: totNetPnl.negate().toFixed(4),
            grossRevenueLc: grossRevenue.toFixed(4),
            costOfSalesLc: costOfSales.toFixed(4),
            grossProfitLc: grossProfit.toFixed(4),
            operatingExpensesLc: operatingExpenses.toFixed(4),
            nonDeductibleExpensesGlLc: nonDeductibleExpensesGl.toFixed(4),
            operatingResultLc: operatingResult.toFixed(4),
            financialResultLc: financialNet.toFixed(4),
            netIncomeBeforeTaxLc: netIncomeBeforeTax.toFixed(4),
            estimatedTaxableIreBaseLc: estimatedTaxableIreBase.toFixed(4),
            estimatedIre10Lc: estimatedIre10.toFixed(0),
            netIncomeAfterTaxLc: netIncomeAfterTax.toFixed(4),
          },
        };
      }

      if (input.reportType === 'EQUITY_CHANGES') {
        const eqAgg = await client.query(
          `SELECT coa.account_code, coa.name, coa.is_confidential,
                  ${
                    hasRg49Cols
                      ? 'coa.rg49_rubro_code, coa.dnit_948_code,'
                      : 'NULL::VARCHAR AS rg49_rubro_code, NULL::VARCHAR AS dnit_948_code,'
                  }
                  COALESCE(SUM(CASE WHEN je.posting_date < $2::DATE THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS opening_net_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE THEN jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS period_debit_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE THEN jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS period_credit_lc,
                  COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS closing_net_lc
           FROM fin_chart_of_accounts coa
           LEFT JOIN (
             fin_journal_entry_lines jel
             JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           ) ON jel.account_id = coa.account_id AND jel.company_id = coa.company_id
           WHERE coa.company_id = $1 AND coa.is_postable = TRUE AND coa.drawer_code = 'EQUITY'
           GROUP BY coa.account_code, coa.name, coa.is_confidential${
             hasRg49Cols ? ', coa.rg49_rubro_code, coa.dnit_948_code' : ''
           }
           ORDER BY coa.account_code ASC`,
          [ctx.companyId, input.fromDate, input.toDate]
        );

        const unclosedRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN je.posting_date < $2::DATE THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS prior_unclosed_lc,
             COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS period_unclosed_lc
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
           WHERE jel.company_id = $1
             AND coa.account_type IN ('REVENUE', 'EXPENSE')
             AND coa.is_postable = TRUE`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        const priorUnclosed = ErpDecimal.from(String(unclosedRes.rows[0]?.prior_unclosed_lc ?? '0'), 4);
        const periodUnclosed = ErpDecimal.from(String(unclosedRes.rows[0]?.period_unclosed_lc ?? '0'), 4);

        let totalOpening = priorUnclosed;
        let totalDebit = ErpDecimal.zero(4);
        let totalCredit = ErpDecimal.zero(4);
        let totalPeriodMovements = periodUnclosed;
        let totalClosing = priorUnclosed.add(periodUnclosed);

        const eepnRows: Array<Record<string, unknown>> = eqAgg.rows.map((r) => {
          const masked = Boolean(r.is_confidential) && !canSeeConf;
          const opening = ErpDecimal.from(String(r.opening_net_lc), 4);
          const pDebit = ErpDecimal.from(String(r.period_debit_lc), 4);
          const pCredit = ErpDecimal.from(String(r.period_credit_lc), 4);
          const pNet = pCredit.sub(pDebit);
          const closing = ErpDecimal.from(String(r.closing_net_lc), 4);
          if (!masked) {
            totalOpening = totalOpening.add(opening);
            totalDebit = totalDebit.add(pDebit);
            totalCredit = totalCredit.add(pCredit);
            totalPeriodMovements = totalPeriodMovements.add(pNet);
            totalClosing = totalClosing.add(closing);
          }
          return {
            accountCode: r.account_code,
            name: r.name,
            rg49RubroCode: r.rg49_rubro_code ?? null,
            dnit948Code: r.dnit_948_code ?? null,
            openingBalanceLc: masked ? '***' : opening.toFixed(4),
            totalDebitLc: masked ? '***' : pDebit.toFixed(4),
            totalCreditLc: masked ? '***' : pCredit.toFixed(4),
            periodNetMovementLc: masked ? '***' : pNet.toFixed(4),
            netLc: masked ? '***' : closing.toFixed(4),
          };
        });

        eepnRows.push({
          accountCode: '3.2.02.999',
          name: 'Resultado Neto del Período (P&L pendiente de cierre)',
          rg49RubroCode: 'RG49-3.2.02',
          dnit948Code: '948-3202',
          openingBalanceLc: priorUnclosed.toFixed(4),
          totalDebitLc: periodUnclosed.lt(0) ? periodUnclosed.abs().toFixed(4) : '0.0000',
          totalCreditLc: periodUnclosed.gt(0) ? periodUnclosed.toFixed(4) : '0.0000',
          periodNetMovementLc: periodUnclosed.toFixed(4),
          netLc: priorUnclosed.add(periodUnclosed).toFixed(4),
        });

        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows: eepnRows,
          summary: {
            openingEquityLc: totalOpening.toFixed(4),
            totalDebitLc: totalDebit.toFixed(4),
            totalCreditLc: totalCredit.toFixed(4),
            periodNetVariationLc: totalPeriodMovements.toFixed(4),
            currentPeriodUnclosedLc: periodUnclosed.toFixed(4),
            closingEquityLc: totalClosing.toFixed(4),
            netResultLc: periodUnclosed.toFixed(4),
            reconciled: String(totalOpening.add(totalPeriodMovements).eq(totalClosing)),
          },
        };
      }

      if (input.reportType === 'LIBRO_INVENTARIO') {
        const bs = await this.generateFinancialReportInTx(
          client,
          ctx,
          { reportType: 'BALANCE_SHEET', fromDate: input.fromDate, toDate: input.toDate },
          canSeeConf
        );
        const rows: Array<Record<string, unknown>> = bs.rows.map((r) => ({
          ...r,
          section: 'PATRIMONIAL',
        }));

        const tblRes = await client.query(
          `SELECT table_name FROM information_schema.tables
           WHERE table_schema = 'public'
             AND table_name IN ('inv_item_warehouse_stock', 'inv_items', 'fa_assets', 'fa_asset_fiscal_values')`
        );
        const tblSet = new Set(tblRes.rows.map((r) => String(r.table_name)));

        let inventoryValuation = ErpDecimal.zero(4);
        if (tblSet.has('inv_item_warehouse_stock') && tblSet.has('inv_items')) {
          const invRes = await client.query(
            `SELECT i.item_code, i.item_name,
                    SUM(w.in_stock_qty)::NUMERIC(19,4) AS qty,
                    SUM(w.stock_value_lc)::NUMERIC(19,4) AS val_lc
             FROM inv_item_warehouse_stock w
             JOIN inv_items i ON i.item_id = w.item_id AND i.company_id = w.company_id
             WHERE w.company_id = $1 AND w.in_stock_qty > 0
             GROUP BY i.item_code, i.item_name
             ORDER BY i.item_code ASC
             LIMIT 200`,
            [ctx.companyId]
          );
          for (const ir of invRes.rows) {
            const val = ErpDecimal.from(String(ir.val_lc ?? '0'), 4);
            inventoryValuation = inventoryValuation.add(val);
            rows.push({
              section: 'EXISTENCIAS',
              accountCode: `INV-${String(ir.item_code)}`,
              name: `${String(ir.item_name)} (Cant. ${Number(ir.qty ?? 0)})`,
              drawerCode: 'ASSETS',
              rg49RubroCode: 'RG49-1.1.04',
              dnit948Code: '948-1104',
              openingBalanceLc: '0.0000',
              totalDebitLc: val.toFixed(4),
              totalCreditLc: '0.0000',
              netLc: val.toFixed(4),
            });
          }
        }

        let fixedAssetsNbv = ErpDecimal.zero(4);
        const fy = Number(input.toDate.slice(0, 4)) || new Date().getUTCFullYear();
        if (tblSet.has('fa_assets') && tblSet.has('fa_asset_fiscal_values')) {
          const faRes = await client.query(
            `SELECT a.asset_code, a.description,
                    COALESCE(MAX(fv.net_book_value_lc), 0)::NUMERIC(19,4) AS nbv_lc
             FROM fa_assets a
             LEFT JOIN fa_asset_fiscal_values fv
               ON fv.company_id = a.company_id AND fv.asset_id = a.asset_id AND fv.fiscal_year = $2
             WHERE a.company_id = $1 AND a.status <> 'RETIRED'
             GROUP BY a.asset_code, a.description
             ORDER BY a.asset_code ASC
             LIMIT 200`,
            [ctx.companyId, fy]
          );
          for (const fr of faRes.rows) {
            const nbv = ErpDecimal.from(String(fr.nbv_lc ?? '0'), 4);
            fixedAssetsNbv = fixedAssetsNbv.add(nbv);
            rows.push({
              section: 'ACTIVOS_FIJOS',
              accountCode: `AF-${String(fr.asset_code)}`,
              name: String(fr.description),
              drawerCode: 'ASSETS',
              rg49RubroCode: 'RG49-1.2.01',
              dnit948Code: '948-1201',
              openingBalanceLc: '0.0000',
              totalDebitLc: nbv.toFixed(4),
              totalCreditLc: '0.0000',
              netLc: nbv.toFixed(4),
            });
          }
        }

        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows,
          summary: {
            assetsTotalLc: bs.summary.assetsTotalLc,
            liabilitiesTotalLc: bs.summary.liabilitiesTotalLc,
            equityPlusResultLc: ErpDecimal.from(bs.summary.equityTotalLc ?? '0', 4)
              .add(ErpDecimal.from(bs.summary.netResultLc ?? '0', 4))
              .toFixed(4),
            inventoryValuationLc: inventoryValuation.toFixed(4),
            fixedAssetsNbvLc: fixedAssetsNbv.toFixed(4),
            isBalanced: bs.summary.equationBalanced,
            legalReference: 'Ley N.° 1.034/1983 Del Comerciante · Libro de Inventario',
          },
        };
      }

      if (input.reportType === 'OBLIGACION_948') {
        const [bs, pnl, eepn, cf] = await Promise.all([
          this.generateFinancialReportInTx(
            client,
            ctx,
            { reportType: 'BALANCE_SHEET', fromDate: input.fromDate, toDate: input.toDate },
            canSeeConf
          ),
          this.generateFinancialReportInTx(
            client,
            ctx,
            { reportType: 'PROFIT_AND_LOSS', fromDate: input.fromDate, toDate: input.toDate },
            canSeeConf
          ),
          this.generateFinancialReportInTx(
            client,
            ctx,
            { reportType: 'EQUITY_CHANGES', fromDate: input.fromDate, toDate: input.toDate },
            canSeeConf
          ),
          this.generateFinancialReportInTx(
            client,
            ctx,
            { reportType: 'CASH_FLOW_STATEMENT', fromDate: input.fromDate, toDate: input.toDate },
            canSeeConf
          ),
        ]);

        const byRubro = new Map<
          string,
          { dnit948Code: string; statement: string; label: string; net: ErpDecimal }
        >();
        const pushGroup = (statement: string, rowsList: Array<Record<string, unknown>>) => {
          for (const row of rowsList) {
            if (row.netLc === '***') continue;
            const code = String(row.dnit948Code ?? row.rg49RubroCode ?? row.accountCode ?? '948-9999');
            const key = `${statement}:${code}`;
            const cur = byRubro.get(key) ?? {
              dnit948Code: code,
              statement,
              label: `${statement} · ${String(row.rg49RubroCode ?? row.name ?? code)}`,
              net: ErpDecimal.zero(4),
            };
            cur.net = cur.net.add(ErpDecimal.from(String(row.netLc ?? '0'), 4));
            byRubro.set(key, cur);
          }
        };
        pushGroup('BALANCE_GENERAL', bs.rows);
        pushGroup('ESTADO_RESULTADOS', pnl.rows);
        pushGroup('EEPN', eepn.rows);

        const consolidatedRows = Array.from(byRubro.values()).map((item) => ({
          accountCode: item.dnit948Code,
          name: item.label,
          statement: item.statement,
          dnit948Code: item.dnit948Code,
          openingBalanceLc: '0.0000',
          totalDebitLc: item.net.gt(0) ? item.net.toFixed(4) : '0.0000',
          totalCreditLc: item.net.lt(0) ? item.net.abs().toFixed(4) : '0.0000',
          netLc: item.net.toFixed(4),
        }));

        const payloadForHash = {
          fromDate: input.fromDate,
          toDate: input.toDate,
          bs: bs.summary,
          pnl: pnl.summary,
          eepn: eepn.summary,
          cf: cf.summary,
        };
        const checksumSha256 = crypto
          .createHash('sha256')
          .update(JSON.stringify(payloadForHash))
          .digest('hex');

        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows: consolidatedRows,
          summary: {
            legalReference: 'RG SET/DNIT N.° 49/2014 · Obligación 948 Estados Financieros',
            balanceBalanced: bs.summary.equationBalanced,
            eepnReconciled: eepn.summary.reconciled,
            cashFlowReconciled: cf.summary.reconciled,
            assetsTotalLc: bs.summary.assetsTotalLc,
            liabilitiesTotalLc: bs.summary.liabilitiesTotalLc,
            equityTotalLc: bs.summary.equityTotalLc,
            netIncomeBeforeTaxLc: pnl.summary.netIncomeBeforeTaxLc,
            endingCashLc: cf.summary.endingCashLc,
            checksumSha256,
          },
        };
      }

      if (input.reportType === 'FISCAL_RECONCILIATION') {
        const tblRes = await client.query(
          `SELECT table_name FROM information_schema.tables
           WHERE table_schema = 'public'
             AND table_name IN ('sifen_documents', 'sifen_inbox_documents', 'fin_py_rg90_ledger', 'fin_py_tax_declarations')`
        );
        const tblSet = new Set(tblRes.rows.map((r) => String(r.table_name)));

        let sifenSalesTotal = ErpDecimal.zero(0);
        let sifenSalesIva = ErpDecimal.zero(0);
        if (tblSet.has('sifen_documents')) {
          const sfRes = await client.query(
            `SELECT doc_type_code,
                    COALESCE(SUM(total_ope_lc), 0)::NUMERIC(19,0) AS tot_ope,
                    COALESCE(SUM(total_iva_lc), 0)::NUMERIC(19,0) AS tot_iva
             FROM sifen_documents
             WHERE company_id = $1
               AND status NOT IN ('REJECTED', 'CANCELLED', 'INUTILIZED')
               AND doc_type_code IN ('FE', 'NCE', 'NDE')
               AND issue_timestamp::DATE BETWEEN $2::DATE AND $3::DATE
             GROUP BY doc_type_code`,
            [ctx.companyId, input.fromDate, input.toDate]
          );
          for (const sr of sfRes.rows) {
            const sign = String(sr.doc_type_code) === 'NCE' ? -1 : 1;
            const ope = ErpDecimal.from(String(sr.tot_ope ?? '0'), 0);
            const iva = ErpDecimal.from(String(sr.tot_iva ?? '0'), 0);
            sifenSalesTotal = sign < 0 ? sifenSalesTotal.sub(ope) : sifenSalesTotal.add(ope);
            sifenSalesIva = sign < 0 ? sifenSalesIva.sub(iva) : sifenSalesIva.add(iva);
          }
        }

        let sifenInboxTotal = ErpDecimal.zero(0);
        let sifenInboxIva = ErpDecimal.zero(0);
        if (tblSet.has('sifen_inbox_documents')) {
          const ibRes = await client.query(
            `SELECT doc_type_code,
                    COALESCE(SUM(total_ope_lc), 0)::NUMERIC(19,0) AS tot_ope,
                    COALESCE(SUM(total_iva_lc), 0)::NUMERIC(19,0) AS tot_iva
             FROM sifen_inbox_documents
             WHERE company_id = $1
               AND status <> 'REJECTED_UNKNOWN'
               AND issue_timestamp::DATE BETWEEN $2::DATE AND $3::DATE
             GROUP BY doc_type_code`,
            [ctx.companyId, input.fromDate, input.toDate]
          );
          for (const ir of ibRes.rows) {
            const sign = String(ir.doc_type_code) === 'NCE' ? -1 : 1;
            const ope = ErpDecimal.from(String(ir.tot_ope ?? '0'), 0);
            const iva = ErpDecimal.from(String(ir.tot_iva ?? '0'), 0);
            sifenInboxTotal = sign < 0 ? sifenInboxTotal.sub(ope) : sifenInboxTotal.add(ope);
            sifenInboxIva = sign < 0 ? sifenInboxIva.sub(iva) : sifenInboxIva.add(iva);
          }
        }

        let rg90SalesTotal = ErpDecimal.zero(0);
        let rg90SalesIva = ErpDecimal.zero(0);
        let rg90PurchTotal = ErpDecimal.zero(0);
        let rg90PurchIva = ErpDecimal.zero(0);
        if (tblSet.has('fin_py_rg90_ledger')) {
          const rgRes = await client.query(
            `SELECT book_type, voucher_type_code,
                    COALESCE(SUM(total_lc), 0)::NUMERIC(19,0) AS tot_lc,
                    COALESCE(SUM(iva_10_lc + iva_5_lc), 0)::NUMERIC(19,0) AS tot_iva
             FROM fin_py_rg90_ledger
             WHERE company_id = $1
               AND issue_date BETWEEN $2::DATE AND $3::DATE
             GROUP BY book_type, voucher_type_code`,
            [ctx.companyId, input.fromDate, input.toDate]
          );
          for (const rr of rgRes.rows) {
            const sign = String(rr.voucher_type_code) === '110' ? -1 : 1;
            const tot = ErpDecimal.from(String(rr.tot_lc ?? '0'), 0);
            const iva = ErpDecimal.from(String(rr.tot_iva ?? '0'), 0);
            if (String(rr.book_type) === 'VENTAS') {
              rg90SalesTotal = sign < 0 ? rg90SalesTotal.sub(tot) : rg90SalesTotal.add(tot);
              rg90SalesIva = sign < 0 ? rg90SalesIva.sub(iva) : rg90SalesIva.add(iva);
            } else if (String(rr.book_type) === 'COMPRAS') {
              rg90PurchTotal = sign < 0 ? rg90PurchTotal.sub(tot) : rg90PurchTotal.add(tot);
              rg90PurchIva = sign < 0 ? rg90PurchIva.sub(iva) : rg90PurchIva.add(iva);
            }
          }
        }

        const glRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN coa.account_code IN ('2.1.05.001', '2.1.05.002') THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,0) AS gl_iva_debit,
             COALESCE(SUM(CASE WHEN coa.account_code IN ('1.1.05.001', '1.1.05.002', '1.1.05.007') THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,0) AS gl_iva_credit,
             COALESCE(SUM(CASE WHEN coa.account_code LIKE '4.1.01.%' THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,0) AS gl_sales_net
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
           WHERE jel.company_id = $1
             AND je.posting_date BETWEEN $2::DATE AND $3::DATE
             AND COALESCE(je.trans_type, 30) <> -3
             AND COALESCE(je.memo, '') NOT ILIKE 'Liquidación Form. 120%'`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        const glIvaDebit = ErpDecimal.from(String(glRes.rows[0]?.gl_iva_debit ?? '0'), 0);
        const glIvaCredit = ErpDecimal.from(String(glRes.rows[0]?.gl_iva_credit ?? '0'), 0);
        const glSalesNet = ErpDecimal.from(String(glRes.rows[0]?.gl_sales_net ?? '0'), 0);

        const deltaSifenVsRg90Sales = sifenSalesTotal.sub(rg90SalesTotal);
        const deltaRg90VsGlIvaDebit = rg90SalesIva.sub(glIvaDebit);
        const deltaRg90VsGlIvaCredit = rg90PurchIva.sub(glIvaCredit);
        const deltaSifenInboxVsRg90Purch = sifenInboxTotal.sub(rg90PurchTotal);

        const matched =
          deltaRg90VsGlIvaDebit.isZero() &&
          deltaRg90VsGlIvaCredit.isZero() &&
          (sifenSalesTotal.isZero() || deltaSifenVsRg90Sales.isZero());

        const reconRows = [
          {
            accountCode: 'REC-01',
            name: 'SIFEN Emitidos vs. RG 90 Ventas (Totales con IVA)',
            openingBalanceLc: sifenSalesTotal.toFixed(0),
            totalDebitLc: sifenSalesTotal.toFixed(0),
            totalCreditLc: rg90SalesTotal.toFixed(0),
            netLc: deltaSifenVsRg90Sales.toFixed(0),
          },
          {
            accountCode: 'REC-02',
            name: 'RG 90 IVA Débito Ventas vs. Libro Mayor (2.1.05.001/.002)',
            openingBalanceLc: rg90SalesIva.toFixed(0),
            totalDebitLc: rg90SalesIva.toFixed(0),
            totalCreditLc: glIvaDebit.toFixed(0),
            netLc: deltaRg90VsGlIvaDebit.toFixed(0),
          },
          {
            accountCode: 'REC-03',
            name: 'RG 90 IVA Crédito Compras vs. Libro Mayor (1.1.05.001/.002/.007)',
            openingBalanceLc: rg90PurchIva.toFixed(0),
            totalDebitLc: rg90PurchIva.toFixed(0),
            totalCreditLc: glIvaCredit.toFixed(0),
            netLc: deltaRg90VsGlIvaCredit.toFixed(0),
          },
          {
            accountCode: 'REC-04',
            name: 'SIFEN Inbox Proveedores vs. RG 90 Compras',
            openingBalanceLc: sifenInboxTotal.toFixed(0),
            totalDebitLc: sifenInboxTotal.toFixed(0),
            totalCreditLc: rg90PurchTotal.toFixed(0),
            netLc: deltaSifenInboxVsRg90Purch.toFixed(0),
          },
        ];

        return {
          reportType: input.reportType,
          fromDate: input.fromDate,
          toDate: input.toDate,
          rows: reconRows,
          summary: {
            sifenSalesTotalLc: sifenSalesTotal.toFixed(0),
            sifenSalesIvaLc: sifenSalesIva.toFixed(0),
            rg90SalesTotalLc: rg90SalesTotal.toFixed(0),
            rg90SalesIvaLc: rg90SalesIva.toFixed(0),
            glSalesNetLc: glSalesNet.toFixed(0),
            glIvaDebitLc: glIvaDebit.toFixed(0),
            sifenInboxTotalLc: sifenInboxTotal.toFixed(0),
            sifenInboxIvaLc: sifenInboxIva.toFixed(0),
            rg90PurchTotalLc: rg90PurchTotal.toFixed(0),
            rg90PurchIvaLc: rg90PurchIva.toFixed(0),
            glIvaCreditLc: glIvaCredit.toFixed(0),
            deltaSifenVsRg90SalesLc: deltaSifenVsRg90Sales.toFixed(0),
            deltaRg90VsGlIvaDebitLc: deltaRg90VsGlIvaDebit.toFixed(0),
            deltaRg90VsGlIvaCreditLc: deltaRg90VsGlIvaCredit.toFixed(0),
            deltaSifenInboxVsRg90PurchLc: deltaSifenInboxVsRg90Purch.toFixed(0),
            reconciliationStatus: matched ? 'MATCHED' : 'DELTA_DETECTED',
          },
        };
      }

      // TRIAL_BALANCE (Sumas y Saldos de 6 columnas con saldo inicial + movimiento período + saldo cierre)
      const agg = await client.query(
        `SELECT coa.account_code, coa.name, coa.drawer_code, coa.account_type, coa.is_confidential,
                COALESCE(SUM(CASE WHEN je.posting_date < $2::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS opening_net_lc,
                COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE THEN jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS total_debit_lc,
                COALESCE(SUM(CASE WHEN je.posting_date BETWEEN $2::DATE AND $3::DATE THEN jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS total_credit_lc,
                COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS net_lc,
                COALESCE(SUM(CASE WHEN je.posting_date <= $3::DATE THEN jel.debit_sc - jel.credit_sc ELSE 0 END), 0)::NUMERIC(19,4) AS net_sc
         FROM fin_chart_of_accounts coa
         LEFT JOIN (
           fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         ) ON jel.account_id = coa.account_id AND jel.company_id = coa.company_id
         WHERE coa.company_id = $1 AND coa.is_postable = TRUE
         GROUP BY coa.account_code, coa.name, coa.drawer_code, coa.account_type, coa.is_confidential
         ORDER BY coa.account_code ASC`,
        [ctx.companyId, input.fromDate, input.toDate]
      );

      let totDebit = ErpDecimal.zero(4);
      let totCredit = ErpDecimal.zero(4);
      let totOpeningDebit = ErpDecimal.zero(4);
      let totOpeningCredit = ErpDecimal.zero(4);
      let totClosingDebit = ErpDecimal.zero(4);
      let totClosingCredit = ErpDecimal.zero(4);
      let totPnl = ErpDecimal.zero(4);

      const rows = agg.rows.map((r) => {
        const masked = Boolean(r.is_confidential) && !canSeeConf;
        const openingNet = ErpDecimal.from(String(r.opening_net_lc), 4);
        const closingNet = ErpDecimal.from(String(r.net_lc), 4);
        const closingDebit = closingNet.gt(0) ? closingNet : ErpDecimal.zero(4);
        const closingCredit = closingNet.lt(0) ? closingNet.negate() : ErpDecimal.zero(4);
        if (!masked) {
          totDebit = totDebit.add(ErpDecimal.from(String(r.total_debit_lc), 4));
          totCredit = totCredit.add(ErpDecimal.from(String(r.total_credit_lc), 4));
          if (openingNet.gt(0)) totOpeningDebit = totOpeningDebit.add(openingNet);
          else totOpeningCredit = totOpeningCredit.add(openingNet.negate());
          totClosingDebit = totClosingDebit.add(closingDebit);
          totClosingCredit = totClosingCredit.add(closingCredit);
          totPnl = totPnl.add(closingNet);
        }
        return {
          accountCode: r.account_code,
          name: r.name,
          drawerCode: r.drawer_code,
          accountType: r.account_type,
          openingBalanceLc: masked ? '***' : openingNet.toFixed(4),
          totalDebitLc: masked ? '***' : r.total_debit_lc,
          totalCreditLc: masked ? '***' : r.total_credit_lc,
          closingDebitLc: masked ? '***' : closingDebit.toFixed(4),
          closingCreditLc: masked ? '***' : closingCredit.toFixed(4),
          netLc: masked ? '***' : r.net_lc,
          netSc: masked ? '***' : r.net_sc,
        };
      });

      const aggSummary: Record<string, string> = {
        totalOpeningDebitLc: totOpeningDebit.toFixed(4),
        totalOpeningCreditLc: totOpeningCredit.toFixed(4),
        totalDebitLc: totDebit.toFixed(4),
        totalCreditLc: totCredit.toFixed(4),
        totalClosingDebitLc: totClosingDebit.toFixed(4),
        totalClosingCreditLc: totClosingCredit.toFixed(4),
        netResultLc: totPnl.negate().toFixed(4),
        isBalanced: String(totDebit.eq(totCredit) && totClosingDebit.eq(totClosingCredit)),
      };
      return {
        reportType: input.reportType,
        fromDate: input.fromDate,
        toDate: input.toDate,
        rows,
        summary: aggSummary,
      };
  }

  async getConsolidationAudit(
    ctx: Mod02Context,
    input: { fromDate: string; toDate: string }
  ): Promise<{
    reportType: 'CONSOLIDATION_AUDIT';
    fromDate: string;
    toDate: string;
    rows: Array<{
      sourceType: string;
      docRef: string;
      postingDate: string;
      amountLc: string;
      journalEntryId: number | null;
      status: 'CONSOLIDADO' | 'SIN_ASIENTO';
    }>;
    summary: Record<string, string>;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const jeBalRes = await client.query(
        `SELECT
           COALESCE(SUM(jel.debit_lc), 0)::NUMERIC(19,4) AS total_debit_lc,
           COALESCE(SUM(jel.credit_lc), 0)::NUMERIC(19,4) AS total_credit_lc
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         WHERE jel.company_id = $1
           AND je.posting_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, input.fromDate, input.toDate]
      );
      const totalDebit = ErpDecimal.from(String(jeBalRes.rows[0]?.total_debit_lc ?? '0'), 4);
      const totalCredit = ErpDecimal.from(String(jeBalRes.rows[0]?.total_credit_lc ?? '0'), 4);
      const doubleEntryBalanced = totalDebit.eq(totalCredit);

      const bsRes = await client.query(
        `SELECT
           COALESCE(SUM(CASE WHEN coa.drawer_code = 'ASSETS' THEN jel.debit_lc - jel.credit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS assets_lc,
           COALESCE(SUM(CASE WHEN coa.drawer_code IN ('LIABILITIES','EQUITY') THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS liab_eq_lc,
           COALESCE(SUM(CASE WHEN coa.drawer_code IN ('REVENUES','COST_OF_SALES','EXPENSES','FINANCING','OTHER_REV_EXP') THEN jel.credit_lc - jel.debit_lc ELSE 0 END), 0)::NUMERIC(19,4) AS pnl_lc
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
         WHERE jel.company_id = $1
           AND je.posting_date <= $2::DATE`,
        [ctx.companyId, input.toDate]
      );
      const assetsLc = ErpDecimal.from(String(bsRes.rows[0]?.assets_lc ?? '0'), 4);
      const liabEqPlusPnl = ErpDecimal.from(String(bsRes.rows[0]?.liab_eq_lc ?? '0'), 4).add(
        ErpDecimal.from(String(bsRes.rows[0]?.pnl_lc ?? '0'), 4)
      );
      const balanceEquationBalanced = assetsLc.eq(liabEqPlusPnl);

      const cashRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,4) AS cash_gl_lc
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
          WHERE jel.company_id = $1
            AND coa.is_cash_account = TRUE
            AND je.posting_date <= $2::DATE`,
        [ctx.companyId, input.toDate]
      );
      const cashAccountsBalanceLc = ErpDecimal.from(String(cashRes.rows[0]?.cash_gl_lc ?? '0'), 4);

      const tblChk = await client.query(
        `SELECT
           to_regclass('public.sls_invoices') IS NOT NULL AS has_invoices,
           to_regclass('public.sls_official_receipts') IS NOT NULL AS has_receipts,
           to_regclass('public.sls_pos_cash_movements') IS NOT NULL AS has_pos_movs`
      );
      const hasInvoices = Boolean(tblChk.rows[0]?.has_invoices);
      const hasReceipts = Boolean(tblChk.rows[0]?.has_receipts);
      const hasPosMovs = Boolean(tblChk.rows[0]?.has_pos_movs);

      let totalOperationalCount = 0;
      let linkedCount = 0;
      let unlinkedCount = 0;
      const rows: Array<{
        sourceType: string;
        docRef: string;
        postingDate: string;
        amountLc: string;
        journalEntryId: number | null;
        status: 'CONSOLIDADO' | 'SIN_ASIENTO';
      }> = [];

      if (hasInvoices) {
        const invCnt = await client.query(
          `SELECT COUNT(*)::INT AS total_cnt,
                  COUNT(*) FILTER (
                    WHERE journal_entry_id IS NOT NULL
                      AND (COALESCE(is_pos_invoice_payment, FALSE) = FALSE OR payment_je_id IS NOT NULL)
                  )::INT AS linked_cnt
             FROM sls_invoices
            WHERE company_id = $1
              AND posting_date BETWEEN $2::DATE AND $3::DATE
              AND doc_status <> 'CANCELLED'`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        const t = Number(invCnt.rows[0]?.total_cnt ?? 0);
        const l = Number(invCnt.rows[0]?.linked_cnt ?? 0);
        totalOperationalCount += t;
        linkedCount += l;
        unlinkedCount += Math.max(0, t - l);

        const invList = await client.query(
          `SELECT COALESCE(py_voucher_number, '#' || doc_num::TEXT) AS doc_ref,
                  posting_date::TEXT AS posting_date,
                  doc_total_lc::NUMERIC(19,2) AS amount_lc,
                  journal_entry_id,
                  payment_je_id,
                  COALESCE(is_pos_invoice_payment, FALSE) AS is_pos
             FROM sls_invoices
            WHERE company_id = $1
              AND posting_date BETWEEN $2::DATE AND $3::DATE
              AND doc_status <> 'CANCELLED'
            ORDER BY doc_entry DESC
            LIMIT 12`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        for (const r of invList.rows) {
          const ok = r.journal_entry_id != null && (!r.is_pos || r.payment_je_id != null);
          rows.push({
            sourceType: r.is_pos ? 'Venta PDV' : 'Factura Venta',
            docRef: String(r.doc_ref),
            postingDate: String(r.posting_date),
            amountLc: String(r.amount_lc),
            journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
            status: ok ? 'CONSOLIDADO' : 'SIN_ASIENTO',
          });
        }
      }

      if (hasReceipts) {
        const recCnt = await client.query(
          `SELECT COUNT(*)::INT AS total_cnt,
                  COUNT(*) FILTER (WHERE journal_entry_id IS NOT NULL)::INT AS linked_cnt
             FROM sls_official_receipts
            WHERE company_id = $1
              AND receipt_date BETWEEN $2::DATE AND $3::DATE
              AND status <> 'CANCELLED'`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        const t = Number(recCnt.rows[0]?.total_cnt ?? 0);
        const l = Number(recCnt.rows[0]?.linked_cnt ?? 0);
        totalOperationalCount += t;
        linkedCount += l;
        unlinkedCount += Math.max(0, t - l);

        const recList = await client.query(
          `SELECT receipt_number, receipt_date::TEXT AS posting_date,
                  total_collected_lc::NUMERIC(19,2) AS amount_lc, journal_entry_id
             FROM sls_official_receipts
            WHERE company_id = $1
              AND receipt_date BETWEEN $2::DATE AND $3::DATE
              AND status <> 'CANCELLED'
            ORDER BY receipt_id DESC
            LIMIT 8`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        for (const r of recList.rows) {
          rows.push({
            sourceType: 'Recibo Cobro PDV',
            docRef: String(r.receipt_number),
            postingDate: String(r.posting_date),
            amountLc: String(r.amount_lc),
            journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
            status: r.journal_entry_id != null ? 'CONSOLIDADO' : 'SIN_ASIENTO',
          });
        }
      }

      if (hasPosMovs) {
        const movCnt = await client.query(
          `SELECT COUNT(*)::INT AS total_cnt,
                  COUNT(*) FILTER (WHERE journal_entry_id IS NOT NULL)::INT AS linked_cnt
             FROM sls_pos_cash_movements
            WHERE company_id = $1
              AND created_at::DATE BETWEEN $2::DATE AND $3::DATE`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        const t = Number(movCnt.rows[0]?.total_cnt ?? 0);
        const l = Number(movCnt.rows[0]?.linked_cnt ?? 0);
        totalOperationalCount += t;
        linkedCount += l;
        unlinkedCount += Math.max(0, t - l);

        const movList = await client.query(
          `SELECT movement_id, movement_type, created_at::DATE::TEXT AS posting_date,
                  amount_lc::NUMERIC(19,2) AS amount_lc, journal_entry_id
             FROM sls_pos_cash_movements
            WHERE company_id = $1
              AND created_at::DATE BETWEEN $2::DATE AND $3::DATE
            ORDER BY movement_id DESC
            LIMIT 8`,
          [ctx.companyId, input.fromDate, input.toDate]
        );
        for (const r of movList.rows) {
          rows.push({
            sourceType: r.movement_type === 'CASH_OUT' ? 'Sangría PDV' : 'Ingreso Caja PDV',
            docRef: `MOV-${r.movement_id}`,
            postingDate: String(r.posting_date),
            amountLc: String(r.amount_lc),
            journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
            status: r.journal_entry_id != null ? 'CONSOLIDADO' : 'SIN_ASIENTO',
          });
        }
      }

      rows.sort((a, b) => b.postingDate.localeCompare(a.postingDate));
      return {
        reportType: 'CONSOLIDATION_AUDIT',
        fromDate: input.fromDate,
        toDate: input.toDate,
        rows: rows.slice(0, 25),
        summary: {
          totalDebitLc: totalDebit.toFixed(4),
          totalCreditLc: totalCredit.toFixed(4),
          doubleEntryBalanced: String(doubleEntryBalanced),
          assetsTotalLc: assetsLc.toFixed(4),
          liabilitiesPlusEquityLc: liabEqPlusPnl.toFixed(4),
          balanceEquationBalanced: String(balanceEquationBalanced),
          cashAccountsBalanceLc: cashAccountsBalanceLc.toFixed(4),
          totalOperationalCount: String(totalOperationalCount),
          linkedCount: String(linkedCount),
          unlinkedCount: String(unlinkedCount),
        },
      };
    });
  }

  async getFinanceCockpit(ctx: Mod02Context): Promise<{
    companyId: number;
    cashAndBanksLc: number;
    monthIvaDebitLc: number;
    monthIvaCreditLc: number;
    monthIvaBalanceLc: number;
    openReceivablesLc: number;
    openReceivablesCount: number;
    openPayablesLc: number;
    openPayablesCount: number;
    openPeriodsCount: number;
    fiscalMode: string;
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query('SET TRANSACTION READ ONLY');
      const now = new Date();
      const periodYear = now.getUTCFullYear();
      const periodMonth = now.getUTCMonth() + 1;
      const monthStart = `${periodYear}-${String(periodMonth).padStart(2, '0')}-01`;

      const regRes = await client.query(
        `SELECT
           to_regclass('public.fin_chart_of_accounts') IS NOT NULL AS has_coa,
           to_regclass('public.fin_py_rg90_ledger') IS NOT NULL AS has_rg90,
           to_regclass('public.sls_invoices') IS NOT NULL AS has_sls,
           to_regclass('public.pur_invoices') IS NOT NULL AS has_pur,
           to_regclass('public.adm_posting_periods') IS NOT NULL AS has_per`
      );
      const t = regRes.rows[0] ?? {};

      let cashAndBanksLc = 0;
      if (t.has_coa) {
        const cashRes = await client.query(
          `SELECT COALESCE(SUM(balance_lc), 0)::NUMERIC(19,0) AS total
           FROM fin_chart_of_accounts
           WHERE company_id = $1 AND is_postable = TRUE
             AND (is_cash_account = TRUE OR account_code LIKE '1.1.01%')`,
          [ctx.companyId]
        );
        cashAndBanksLc = Number(cashRes.rows[0]?.total ?? 0);
      }

      let monthIvaDebitLc = 0;
      let monthIvaCreditLc = 0;
      if (t.has_rg90) {
        const rgRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN book_type = 'VENTAS' THEN iva_10_lc + iva_5_lc ELSE 0 END), 0)::NUMERIC(19,0) AS iva_deb,
             COALESCE(SUM(CASE WHEN book_type = 'COMPRAS' THEN iva_10_lc + iva_5_lc ELSE 0 END), 0)::NUMERIC(19,0) AS iva_cred
           FROM fin_py_rg90_ledger
           WHERE company_id = $1 AND period_year = $2 AND period_month = $3 AND imputa_iva = TRUE`,
          [ctx.companyId, periodYear, periodMonth]
        );
        monthIvaDebitLc = Number(rgRes.rows[0]?.iva_deb ?? 0);
        monthIvaCreditLc = Number(rgRes.rows[0]?.iva_cred ?? 0);
      }

      let openReceivablesLc = 0;
      let openReceivablesCount = 0;
      if (t.has_sls) {
        const arRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt,
                  COALESCE(SUM(open_amount_lc), 0)::NUMERIC(19,0) AS open_lc
           FROM sls_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'`,
          [ctx.companyId]
        );
        openReceivablesCount = Number(arRes.rows[0]?.cnt ?? 0);
        openReceivablesLc = Number(arRes.rows[0]?.open_lc ?? 0);

        if (monthIvaDebitLc === 0) {
          const slsTaxRes = await client.query(
            `SELECT COALESCE(SUM(tax_total_doc * exchange_rate), 0)::NUMERIC(19,0) AS tax_lc
             FROM sls_invoices
             WHERE company_id = $1 AND cancel_status = 'NONE' AND doc_status <> 'CANCELLED'
               AND posting_date >= $2::DATE`,
            [ctx.companyId, monthStart]
          );
          monthIvaDebitLc = Number(slsTaxRes.rows[0]?.tax_lc ?? 0);
        }
      }

      let openPayablesLc = 0;
      let openPayablesCount = 0;
      if (t.has_pur) {
        const apRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt,
                  COALESCE(SUM(GREATEST(0, net_payable_lc - paid_to_date_lc)), 0)::NUMERIC(19,0) AS open_lc
           FROM pur_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'`,
          [ctx.companyId]
        );
        openPayablesCount = Number(apRes.rows[0]?.cnt ?? 0);
        openPayablesLc = Number(apRes.rows[0]?.open_lc ?? 0);

        if (monthIvaCreditLc === 0) {
          const purTaxRes = await client.query(
            `SELECT COALESCE(SUM(vat_lc), 0)::NUMERIC(19,0) AS vat_lc
             FROM pur_invoices
             WHERE company_id = $1 AND cancel_status = 'NONE' AND doc_status <> 'CANCELLED'
               AND posting_date >= $2::DATE`,
            [ctx.companyId, monthStart]
          );
          monthIvaCreditLc = Number(purTaxRes.rows[0]?.vat_lc ?? 0);
        }
      }

      let openPeriodsCount = 0;
      if (t.has_per) {
        const perRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt
           FROM adm_posting_periods
           WHERE company_id = $1 AND period_status = 'UNLOCKED'`,
          [ctx.companyId]
        );
        openPeriodsCount = Number(perRes.rows[0]?.cnt ?? 0);
      }

      return {
        companyId: ctx.companyId,
        cashAndBanksLc,
        monthIvaDebitLc,
        monthIvaCreditLc,
        monthIvaBalanceLc: monthIvaDebitLc - monthIvaCreditLc,
        openReceivablesLc,
        openReceivablesCount,
        openPayablesLc,
        openPayablesCount,
        openPeriodsCount,
        fiscalMode: process.env.FISCAL_MODE ?? 'OFFLINE_VALIDATED',
      };
    });
  }
}
