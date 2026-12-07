import type { Pool } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { getMod01Service } from '@/modules/administration/mod01-http';
import { type Mod02Context, getMod02Pool, isoDate, withMod02CompanyTx } from './mod02-db';
import { getMod02FinanceService, getMod02FixedAssetsService } from './mod02-http';
import { Mod02FinancePgService } from './mod02-postgres.service';
import { type CreateJournalEntryInput, Mod02ApiError } from './mod02-shared';

export const DEMO_COMPANY_CODE = 'GRUPO-IND-SUR-PY';
export const DEMO_COMPANY_NAME = 'Grupo Industrial Sur S.A.';
export const DEMO_COMPANY_TAX_ID = '80091234-9';

export interface DemoCustomerDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  taxId: string;
  currencyCode: string;
  controlAcctCode: string;
  balanceLc: string;
  balanceSc: string;
}

export interface DemoItemDto {
  itemId: number;
  itemCode: string;
  name: string;
  unitMeasure: string;
  unitPricePyg: string;
  unitPriceUsd: string;
  revenueAccountCode: string;
  taxCode: string;
  dim1Code: string | null;
}

export interface DemoInvoiceLineInput {
  itemCode: string;
  quantity: string | number;
  unitPrice?: string | number;
  dim1Code?: string | null;
}

export interface EmitDemoSalesInvoiceInput {
  invoiceNumber?: string;
  postingDate?: string;
  dueDate?: string;
  bpCode: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate?: string | number;
  remarks?: string;
  lines: DemoInvoiceLineInput[];
}

export interface SimulatedInvoiceLineDto {
  itemCode: string;
  itemName: string;
  quantity: string;
  unitPriceFc: string;
  lineSubtotalFc: string;
  lineTaxFc: string;
  lineTotalFc: string;
  lineSubtotalLc: string;
  lineTaxLc: string;
  lineTotalLc: string;
  revenueAccountCode: string;
  dim1Code: string | null;
}

export interface SimulatedSalesInvoiceResult {
  companyName: string;
  companyTaxId: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpTaxId: string;
  postingDate: string;
  dueDate: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  subtotalFc: string;
  taxFc: string;
  totalFc: string;
  subtotalLc: string;
  taxLc: string;
  totalLc: string;
  totalSc: string;
  lines: SimulatedInvoiceLineDto[];
  journalPreview: {
    isBalanced: boolean;
    totalDebitLc: string;
    totalCreditLc: string;
    totalDebitSc: string;
    totalCreditSc: string;
    lines: Array<{
      lineNum: number;
      accountCode: string;
      accountName: string;
      shortName: string;
      debitLc: string;
      creditLc: string;
      debitSc: string;
      creditSc: string;
      fcCurrency: string | null;
      debitFc: string;
      creditFc: string;
      dim1Code: string | null;
      lineMemo: string;
    }>;
  };
}

export interface DemoSalesInvoiceDto {
  invoiceId: number;
  invoiceNumber: string;
  postingDate: string;
  dueDate: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpTaxId: string | null;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  subtotalFc: string;
  taxFc: string;
  totalFc: string;
  subtotalLc: string;
  taxLc: string;
  totalLc: string;
  totalSc: string;
  journalTransId: number | null;
  journalNumber: number | null;
  status: string;
  remarks: string | null;
  lines: SimulatedInvoiceLineDto[];
}

export class Mod02DemoCommercialService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool, finance?: Mod02FinancePgService) {
    this.pool = pool ?? getMod02Pool();
    this.finance = finance ?? getMod02FinanceService();
  }

  /**
   * Resuelve o inicializa el contexto de la sociedad demo "Grupo Industrial Sur S.A."
   */
  async ensureGrupoIndustrialSurContext(): Promise<Mod02Context> {
    const existing = await this.pool.query(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [DEMO_COMPANY_CODE]
    );
    if (existing.rows.length > 0) {
      const companyId = Number(existing.rows[0].company_id);
      const usr = await this.pool.query(
        `SELECT user_id FROM adm_users WHERE company_id = $1 ORDER BY user_id ASC LIMIT 1`,
        [companyId]
      );
      const br = await this.pool.query(
        `SELECT branch_id FROM adm_branches WHERE company_id = $1 ORDER BY branch_id ASC LIMIT 1`,
        [companyId]
      );
      return {
        companyId,
        userId: usr.rows.length ? Number(usr.rows[0].user_id) : 1,
        branchId: br.rows.length ? Number(br.rows[0].branch_id) : null,
      };
    }

    const seeded = await this.seedGrupoIndustrialSurDemo({ reset: false });
    return seeded.ctx;
  }

  /**
   * Carga o resetea de forma 100% idempotente los datos demo de "Grupo Industrial Sur S.A."
   */
  async seedGrupoIndustrialSurDemo(options?: { reset?: boolean }): Promise<{
    ctx: Mod02Context;
    company: {
      companyId: number;
      companyCode: string;
      legalName: string;
      taxId: string;
      localCurrency: string;
      systemCurrency: string;
    };
    counts: {
      accounts: number;
      costCenters: number;
      budgets: number;
      customers: number;
      items: number;
      invoices: number;
      journalEntries: number;
    };
    resetApplied: boolean;
  }> {
    const reset = Boolean(options?.reset);

    // 1. Asegurar sociedad también en Módulo 01 (Gestión) sólo si no existe aún en adm_companies
    const existing = await this.pool.query(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [DEMO_COMPANY_CODE]
    );

    if (existing.rows.length === 0) {
      try {
        const mod01 = getMod01Service();
        const mod01Companies = await mod01.listCompaniesUnscoped();
        const hasMod01 = mod01Companies.some((c) => c.companyCode === DEMO_COMPANY_CODE);
        if (!hasMod01) {
          const createdMod01 = await mod01.createCompany({
            companyCode: DEMO_COMPANY_CODE,
            legalName: DEMO_COMPANY_NAME,
            tradeName: 'Grupo Industrial Sur Paraguay',
            taxId: DEMO_COMPANY_TAX_ID,
            countryCode: 'PY',
            localizationCode: 'PY-SIFEN',
            localCurrency: 'PYG',
            systemCurrency: 'USD',
            exchangeRateDisplayMode: 'DIRECT',
            usePerpetualInventory: true,
            defaultValuationMethod: 'MOVING_AVERAGE',
            glDeterminationMode: 'ADVANCED',
            adminUserCode: 'manager.sur',
            adminFullName: 'Dirección Industrial Sur',
            adminEmail: 'finanzas@industrialsur.com.py',
          });
          await mod01.generateFiscalYear(
            {
              companyId: createdMod01.company.companyId,
              userId: createdMod01.adminUser.userId,
              branchId: createdMod01.mainBranch.branchId,
            },
            {
              fiscalYear: 2026,
              subperiodType: 'MONTH',
              periodIndId: createdMod01.defaultPeriodIndId,
            }
          );
        }
      } catch {
        // Si Mod01 ya fue inicializado concurrentemente, continuar de forma idempotente
      }
    }

    // 2. Asegurar sociedad en Módulo 02 (Finanzas)
    let companyId: number;
    let userId: number;
    let branchId: number | null;

    const existingAfterMod01 =
      existing.rows.length > 0
        ? existing
        : await this.pool.query(
            `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
            [DEMO_COMPANY_CODE]
          );

    if (existingAfterMod01.rows.length === 0) {
      const created = await this.finance.createFinanceCompany({
        companyCode: DEMO_COMPANY_CODE,
        legalName: DEMO_COMPANY_NAME,
        localCurrency: 'PYG',
        systemCurrency: 'USD',
        exchangeRateDisplayMode: 'DIRECT',
        decimalsAmounts: 0,
        enableBudget: false,
        fiscalYear: 2026,
      });
      companyId = created.companyId;
      userId = created.adminUserId;
      branchId = created.mainBranchId;

      await this.pool.query(
        `UPDATE adm_companies SET tax_id = $2, legal_name = $3 WHERE company_id = $1`,
        [companyId, DEMO_COMPANY_TAX_ID, DEMO_COMPANY_NAME]
      );
    } else {
      companyId = Number(existingAfterMod01.rows[0].company_id);
      const [, usr, br] = await Promise.all([
        this.pool.query(
          `UPDATE adm_companies SET tax_id = $2, legal_name = $3 WHERE company_id = $1`,
          [companyId, DEMO_COMPANY_TAX_ID, DEMO_COMPANY_NAME]
        ),
        this.pool.query(
          `SELECT user_id FROM adm_users WHERE company_id = $1 ORDER BY user_id ASC LIMIT 1`,
          [companyId]
        ),
        this.pool.query(
          `SELECT branch_id FROM adm_branches WHERE company_id = $1 ORDER BY branch_id ASC LIMIT 1`,
          [companyId]
        ),
      ]);
      userId = usr.rows.length ? Number(usr.rows[0].user_id) : 1;
      branchId = br.rows.length ? Number(br.rows[0].branch_id) : null;
    }

    const ctx: Mod02Context = { companyId, userId, branchId };

    // Si se solicitó reset, limpiar transacciones previas de la sociedad demo bajo sesión superusuario
    if (reset) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL session_replication_role = 'replica'");
        await client.query(`DELETE FROM demo_sales_invoices WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_items WHERE company_id = $1`, [companyId]);
        await client.query(
          `DELETE FROM fin_internal_reconciliation_lines WHERE company_id = $1`,
          [companyId]
        );
        await client.query(
          `DELETE FROM fin_internal_reconciliations WHERE company_id = $1`,
          [companyId]
        );
        await client.query(`DELETE FROM fin_journal_entry_lines WHERE company_id = $1`, [
          companyId,
        ]);
        await client.query(`DELETE FROM fin_journal_entries WHERE company_id = $1`, [companyId]);
        await client.query(
          `UPDATE fin_chart_of_accounts
           SET balance_lc = 0, balance_sc = 0, balance_fc = 0
           WHERE company_id = $1`,
          [companyId]
        );
        await client.query(`DELETE FROM bp_master WHERE company_id = $1`, [companyId]);
        await client.query("SET LOCAL session_replication_role = 'origin'");
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }

    // 3. Plan de Cuentas 8 Cajones + Cuentas específicas de Grupo Industrial Sur S.A.
    const coaCountRes = await withMod02CompanyTx(this.pool, ctx, (client) =>
      client.query(`SELECT COUNT(*)::int AS cnt FROM fin_chart_of_accounts WHERE company_id = $1`, [companyId])
    );
    if (Number(coaCountRes.rows[0]?.cnt ?? 0) < 20) {
      await this.finance.seedStandard8DrawerAccounts(ctx);
    }

    const rateDates = [
      '2026-01-01',
      '2026-03-01',
      '2026-06-01',
      '2026-11-01',
      '2026-11-05',
      '2026-11-15',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-30',
      '2026-12-31',
    ];

    const demoCustomers = [
      {
        bpCode: 'C-SUR-01',
        bpName: 'Agroindustrial Chaco S.A.',
        taxId: '80045112-0',
        currencyCode: 'MULTI',
      },
      {
        bpCode: 'C-SUR-02',
        bpName: 'Constructora Del Este S.R.L.',
        taxId: '80078341-7',
        currencyCode: 'MULTI',
      },
      {
        bpCode: 'C-SUR-03',
        bpName: 'Frigorífico Guaraní S.A.',
        taxId: '80061908-0',
        currencyCode: 'MULTI',
      },
    ];

    const demoItems = [
      {
        itemCode: 'IND-001',
        name: 'Tablero Eléctrico Trifásico IP65 400A',
        unitMeasure: 'UN',
        unitPricePyg: '12500000',
        unitPriceUsd: '1650.00',
        revenueAccountCode: '4.1.01.001',
        taxCode: 'IVAV10',
        dim1Code: 'PROD',
      },
      {
        itemCode: 'IND-002',
        name: 'Bomba Centrífuga Industrial 15HP Inox',
        unitMeasure: 'UN',
        unitPricePyg: '18000000',
        unitPriceUsd: '2380.00',
        revenueAccountCode: '4.1.01.001',
        taxCode: 'IVAV10',
        dim1Code: 'COM',
      },
      {
        itemCode: 'IND-003',
        name: 'Servicio de Montaje y Puesta en Marcha en Planta',
        unitMeasure: 'SER',
        unitPricePyg: '6500000',
        unitPriceUsd: '860.00',
        revenueAccountCode: '4.1.02.001',
        taxCode: 'IVAV10',
        dim1Code: 'PROD',
      },
    ];

    // 4. Batched setup TX: Cuentas extra, tipos de cambio, clientes y artículos
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const parentRes = await client.query(
        `SELECT account_code, account_id FROM fin_chart_of_accounts
         WHERE company_id = $1 AND account_code IN ('4.0.00.000', '3.0.00.000', '1.1.02.001')`,
        [companyId]
      );
      const acctByCode = new Map<string, number>();
      for (const row of parentRes.rows) {
        acctByCode.set(String(row.account_code), Number(row.account_id));
      }

      await client.query(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, format_code, name, parent_account_id,
           drawer_code, level_num, is_postable, account_type, currency_code
         ) VALUES (
           $1, '4.1.02.001'::erp_code, '4.1.02.001'::varchar, 'Servicios de Ingeniería y Montaje Industrial', $2,
           'REVENUES', 2, TRUE, 'REVENUE', 'ALL'
         )
         ON CONFLICT (company_id, account_code) DO UPDATE
         SET name = EXCLUDED.name`,
        [companyId, acctByCode.get('4.0.00.000') ?? null]
      );

      await client.query(
        `INSERT INTO fin_chart_of_accounts (
           company_id, account_code, format_code, name, parent_account_id,
           drawer_code, level_num, is_postable, account_type, currency_code
         ) VALUES (
           $1, '3.1.01.001'::erp_code, '3.1.01.001'::varchar, 'Capital Social Integrado', $2,
           'EQUITY', 2, TRUE, 'OTHER', 'ALL'
         )
         ON CONFLICT (company_id, account_code) DO UPDATE
         SET name = EXCLUDED.name`,
        [companyId, acctByCode.get('3.0.00.000') ?? null]
      );

      await client.query(
        `UPDATE fin_chart_of_accounts
         SET name = CASE account_code
             WHEN '1.1.01.001' THEN 'Banco Itaú Paraguay - Cta. Cte. PYG'
             WHEN '1.1.01.002' THEN 'Banco Continental - Cta. Cte. USD'
             WHEN '4.1.01.001' THEN 'Ventas de Equipos y Tableros Industriales'
             ELSE name
           END
         WHERE company_id = $1 AND account_code IN ('1.1.01.001', '1.1.01.002', '4.1.01.001')`,
        [companyId]
      );

      await client.query(
        `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate)
         SELECT $1, d::DATE, 'USD'::erp_currency, 7550.00000000
         FROM unnest($2::text[]) AS d
         ON CONFLICT (company_id, rate_date, currency_code)
         DO UPDATE SET rate = EXCLUDED.rate`,
        [companyId, rateDates]
      );

      const ctrlAcctId = acctByCode.get('1.1.02.001') ?? null;
      for (const c of demoCustomers) {
        await client.query(
          `INSERT INTO bp_master (
             company_id, bp_code, bp_name, bp_type, currency_code, control_account_id
           ) VALUES ($1, $2, $3, 'CUSTOMER', $4, $5)
           ON CONFLICT (company_id, bp_code) DO UPDATE
           SET bp_name = EXCLUDED.bp_name,
               currency_code = EXCLUDED.currency_code,
               control_account_id = EXCLUDED.control_account_id`,
          [companyId, c.bpCode, `${c.bpName} (RUC ${c.taxId})`, c.currencyCode, ctrlAcctId]
        );
      }

      for (const item of demoItems) {
        await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure,
             unit_price_pyg, unit_price_usd, revenue_account_code, tax_code, dim1_code
           ) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7, $8, $9)
           ON CONFLICT (company_id, item_code) DO UPDATE
           SET name = EXCLUDED.name,
               unit_price_pyg = EXCLUDED.unit_price_pyg,
               unit_price_usd = EXCLUDED.unit_price_usd,
               revenue_account_code = EXCLUDED.revenue_account_code,
               dim1_code = EXCLUDED.dim1_code`,
          [
            companyId,
            item.itemCode,
            item.name,
            item.unitMeasure,
            item.unitPricePyg,
            item.unitPriceUsd,
            item.revenueAccountCode,
            item.taxCode,
            item.dim1Code,
          ]
        );
      }
    });

    // 5. Dimensiones, Centros de Costo y Norma de Reparto Industrial
    await this.finance.configureCostDimension(ctx, {
      dimCode: 1,
      dimName: 'Unidad Operativa Industrial',
    });
    await this.finance.configureCostDimension(ctx, {
      dimCode: 2,
      dimName: 'Planta y Logística',
    });

    const existingCost = await this.finance.listCostAccountingOverview(ctx);
    for (const cc of [
      { code: 'ADM', name: 'Administración Central Asunción' },
      { code: 'COM', name: 'Comercial e Ingeniería Gran Asunción' },
      { code: 'PROD', name: 'Planta Industrial Villeta' },
    ]) {
      if (
        !existingCost.costCenters.some(
          (c) => Number(c.dim_code) === 1 && String(c.code) === cc.code
        )
      ) {
        await this.finance.createCostCenter(ctx, {
          dimCode: 1,
          code: cc.code,
          name: cc.name,
          validFrom: '2026-01-01',
        });
      }
    }

    if (
      !existingCost.distributionRules.some(
        (r) => String(r.rule_code) === 'REP-IND-SUR'
      )
    ) {
      await this.finance.upsertDistributionRule(ctx, {
        dimCode: 1,
        ruleCode: 'REP-IND-SUR',
        description: 'Distribución Planta 50% / Comercial 30% / Administración 20%',
        validFrom: '2026-01-01',
        allocations: [
          { costCenterCode: 'PROD', factorValue: '50' },
          { costCenterCode: 'COM', factorValue: '30' },
          { costCenterCode: 'ADM', factorValue: '20' },
        ],
      });
    }

    // 6. Presupuesto Principal 2026
    const budgetData = await this.finance.listBudgetsOverview(ctx);
    const mainRow = budgetData.scenarios.find((s) => Boolean(s.is_main_scenario));
    let mainScenarioId: number;
    if (!mainRow) {
      const createdScen = await this.finance.createBudgetScenario(ctx, {
        name: 'Presupuesto Industrial Sur 2026',
        fiscalYear: 2026,
        isMainScenario: true,
      });
      mainScenarioId = createdScen.scenarioId;
    } else {
      mainScenarioId = Number(mainRow.scenario_id);
    }
    if (budgetData.budgets.length === 0) {
      await this.finance.upsertAccountBudget(ctx, {
        scenarioId: mainScenarioId,
        accountCode: '6.1.01.001',
        costCenterDim1: 'ADM',
        annualDebitLc: '180000000',
      });
    }

    // 7. Activos Fijos base NIC 16
    const fa = getMod02FixedAssetsService();
    await fa.upsertDepreciationArea(ctx, {
      code: 'IFRS_MAIN',
      name: 'Área Contable NIIF Principal',
      areaType: 'POSTING_TO_GL',
      postingMethod: 'INDIRECT',
      retirementPostingMode: 'NET',
      isMainArea: true,
    });
    await fa.upsertDepreciationType(ctx, {
      code: 'LINEAL_60M',
      name: 'Lineal 60 Meses',
      method: 'STRAIGHT_LINE',
    });
    await fa.upsertAccountDetermination(ctx, {
      code: 'AF_DEFAULT',
      name: 'Determinación Estándar Activos Fijos',
      assetBalanceAcctCode: '1.2.01.001',
      acquisitionClearingAcctCode: '1.2.09.001',
      accumDepAcctCode: '1.2.01.099',
      depExpenseAcctCode: '6.1.02.001',
      revaluationReserveAcctCode: '3.3.01.001',
      retirementRevenueAcctCode: '8.1.01.001',
      retirementNbvAcctCode: '6.2.09.001',
      retirementGainAcctCode: '4.2.09.001',
      retirementLossAcctCode: '6.2.09.001',
    });

    // 10. Asientos Contables Base (Capital Inicial y Gastos Operativos) + Facturas Emitidas
    const existingSeedDocs = reset
      ? { refs: new Set<string>(), invs: new Set<string>() }
      : await withMod02CompanyTx(this.pool, ctx, async (client) => {
          const [jeRes, invRes] = await Promise.all([
            client.query(`SELECT DISTINCT ref1 FROM fin_journal_entries WHERE company_id = $1 AND ref1 IS NOT NULL`, [companyId]),
            client.query(`SELECT invoice_number FROM demo_sales_invoices WHERE company_id = $1`, [companyId]),
          ]);
          return {
            refs: new Set(jeRes.rows.map((r) => String(r.ref1))),
            invs: new Set(invRes.rows.map((r) => String(r.invoice_number))),
          };
        });
    const hasCapitalJe = existingSeedDocs.refs.has('CAP-INI-2026');
    if (!hasCapitalJe) {
      await this.finance.postJournalEntry(ctx, {
        postingDate: '2026-11-01',
        memo: 'Aporte de Capital Operativo — Grupo Industrial Sur S.A.',
        ref1: 'CAP-INI-2026',
        lines: [
          {
            accountCode: '1.1.01.001',
            debitLC: '250000000',
            creditLC: '0',
            lineMemo: 'Depósito inicial Banco Itaú PYG',
          },
          {
            accountCode: '3.1.01.001',
            debitLC: '0',
            creditLC: '250000000',
            lineMemo: 'Capital Social Integrado PYG',
          },
        ],
      });
    }

    const hasExpenseJe = existingSeedDocs.refs.has('OP-VIL-2026');
    if (!hasExpenseJe) {
      await this.finance.postJournalEntry(ctx, {
        postingDate: '2026-11-05',
        memo: 'Gastos Operativos y Mantenimiento Planta Villeta',
        ref1: 'OP-VIL-2026',
        lines: [
          {
            accountCode: '6.1.01.001',
            debitLC: '15000000',
            creditLC: '0',
            dim1Code: 'PROD',
            lineMemo: 'Mantenimiento preventivo tableros Planta Villeta',
          },
          {
            accountCode: '1.1.01.001',
            debitLC: '0',
            creditLC: '15000000',
            lineMemo: 'Pago transferencia Banco Itaú PYG',
          },
        ],
      });
    }

    // 11. Facturas de Venta Demo pre-registradas (PYG y USD) con sus asientos contables cuadrados
    const hasInv1 = existingSeedDocs.invs.has('001-001-0004501');
    if (!hasInv1) {
      await this.emitSalesInvoiceWithJournal(ctx, {
        invoiceNumber: '001-001-0004501',
        postingDate: '2026-11-15',
        dueDate: '2026-12-15',
        bpCode: 'C-SUR-01',
        currencyCode: 'PYG',
        exchangeRate: '7550',
        remarks: 'Provisión de tableros eléctricos y montaje Planta Chaco',
        lines: [
          { itemCode: 'IND-001', quantity: '2', dim1Code: 'PROD' },
          { itemCode: 'IND-003', quantity: '1', dim1Code: 'PROD' },
        ],
      });
    }

    const hasInv2 = existingSeedDocs.invs.has('001-001-0004502');
    if (!hasInv2) {
      await this.emitSalesInvoiceWithJournal(ctx, {
        invoiceNumber: '001-001-0004502',
        postingDate: '2026-11-18',
        dueDate: '2026-12-18',
        bpCode: 'C-SUR-02',
        currencyCode: 'USD',
        exchangeRate: '7550',
        remarks: 'Exportación/Venta en USD Bomba Centrífuga Industrial 15HP',
        lines: [{ itemCode: 'IND-002', quantity: '1', dim1Code: 'COM' }],
      });
    }

    const summary = await this.getCommercialWorkspaceState(ctx);
    return {
      ctx,
      company: summary.company,
      counts: {
        accounts: summary.counts.accounts,
        costCenters: summary.counts.costCenters,
        budgets: summary.counts.budgets,
        customers: summary.customers.length,
        items: summary.items.length,
        invoices: summary.invoices.length,
        journalEntries: summary.counts.journalEntries,
      },
      resetApplied: reset,
    };
  }

  /**
   * Obtiene el catálogo completo para la pantalla comercial demo (empresa, clientes, artículos, facturas y KPIs contables)
   */
  async getCommercialWorkspaceState(ctx: Mod02Context): Promise<{
    company: {
      companyId: number;
      companyCode: string;
      legalName: string;
      taxId: string;
      localCurrency: string;
      systemCurrency: string;
      defaultUsdRate: string;
    };
    customers: DemoCustomerDto[];
    items: DemoItemDto[];
    invoices: DemoSalesInvoiceDto[];
    counts: {
      accounts: number;
      costCenters: number;
      budgets: number;
      journalEntries: number;
    };
  }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const compRes = await client.query(
        `SELECT c.company_id, c.company_code, c.legal_name, c.tax_id,
                s.local_currency, s.system_currency
         FROM adm_companies c
         JOIN adm_company_settings s ON s.company_id = c.company_id
         WHERE c.company_id = $1`,
        [ctx.companyId]
      );
      const compRow = compRes.rows[0] ?? {
        company_id: ctx.companyId,
        company_code: DEMO_COMPANY_CODE,
        legal_name: DEMO_COMPANY_NAME,
        tax_id: DEMO_COMPANY_TAX_ID,
        local_currency: 'PYG',
        system_currency: 'USD',
      };

      const rateRes = await client.query(
        `SELECT rate FROM adm_exchange_rates
         WHERE company_id = $1 AND currency_code = 'USD'
         ORDER BY rate_date DESC LIMIT 1`,
        [ctx.companyId]
      );
      const defaultUsdRate = rateRes.rows.length
        ? ErpDecimal.from(rateRes.rows[0].rate).toFixed(2)
        : '7550.00';

      const custRes = await client.query(
        `SELECT bp.bp_id, bp.bp_code, bp.bp_name, bp.currency_code,
                COALESCE(coa.account_code, '1.1.02.001') AS control_acct_code,
                bp.balance_lc, bp.balance_sc
         FROM bp_master bp
         LEFT JOIN fin_chart_of_accounts coa
           ON coa.company_id = bp.company_id AND coa.account_id = bp.control_account_id
         WHERE bp.company_id = $1 AND bp.bp_type = 'CUSTOMER'
         ORDER BY bp.bp_code ASC`,
        [ctx.companyId]
      );

      const customers: DemoCustomerDto[] = custRes.rows.map((r) => {
        const rawName = String(r.bp_name);
        const rucMatch = rawName.match(/\(RUC\s+([^)]+)\)/i);
        return {
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: rawName.replace(/\s*\(RUC\s+[^)]+\)/i, '').trim(),
          taxId: rucMatch ? rucMatch[1].trim() : '80000000-1',
          currencyCode: String(r.currency_code),
          controlAcctCode: String(r.control_acct_code),
          balanceLc: ErpDecimal.from(r.balance_lc).toFixed(0),
          balanceSc: ErpDecimal.from(r.balance_sc).toFixed(2),
        };
      });

      const itemsRes = await client.query(
        `SELECT item_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
                revenue_account_code, tax_code, dim1_code
         FROM demo_items
         WHERE company_id = $1 AND is_active = TRUE
         ORDER BY item_code ASC`,
        [ctx.companyId]
      );
      const items: DemoItemDto[] = itemsRes.rows.map((r) => ({
        itemId: Number(r.item_id),
        itemCode: String(r.item_code),
        name: String(r.name),
        unitMeasure: String(r.unit_measure),
        unitPricePyg: ErpDecimal.from(r.unit_price_pyg).toFixed(0),
        unitPriceUsd: ErpDecimal.from(r.unit_price_usd).toFixed(2),
        revenueAccountCode: String(r.revenue_account_code),
        taxCode: String(r.tax_code),
        dim1Code: r.dim1_code ? String(r.dim1_code) : null,
      }));

      const invRes = await client.query(
        `SELECT *
         FROM demo_sales_invoices
         WHERE company_id = $1
         ORDER BY invoice_id DESC`,
        [ctx.companyId]
      );
      const invoices: DemoSalesInvoiceDto[] = invRes.rows.map((r) => ({
        invoiceId: Number(r.invoice_id),
        invoiceNumber: String(r.invoice_number),
        postingDate: isoDate(r.posting_date),
        dueDate: isoDate(r.due_date),
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        bpTaxId: r.bp_tax_id ? String(r.bp_tax_id) : null,
        currencyCode: (String(r.currency_code) === 'USD' ? 'USD' : 'PYG') as 'PYG' | 'USD',
        exchangeRate: ErpDecimal.from(r.exchange_rate).toFixed(2),
        subtotalFc: ErpDecimal.from(r.subtotal_fc).toFixed(
          String(r.currency_code) === 'USD' ? 2 : 0
        ),
        taxFc: ErpDecimal.from(r.tax_fc).toFixed(String(r.currency_code) === 'USD' ? 2 : 0),
        totalFc: ErpDecimal.from(r.total_fc).toFixed(String(r.currency_code) === 'USD' ? 2 : 0),
        subtotalLc: ErpDecimal.from(r.subtotal_lc).toFixed(0),
        taxLc: ErpDecimal.from(r.tax_lc).toFixed(0),
        totalLc: ErpDecimal.from(r.total_lc).toFixed(0),
        totalSc: ErpDecimal.from(r.total_sc).toFixed(2),
        journalTransId: r.journal_trans_id ? Number(r.journal_trans_id) : null,
        journalNumber: r.journal_number ? Number(r.journal_number) : null,
        status: String(r.status),
        remarks: r.remarks ? String(r.remarks) : null,
        lines: Array.isArray(r.lines_json) ? (r.lines_json as SimulatedInvoiceLineDto[]) : [],
      }));

      const coaCount = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_chart_of_accounts WHERE company_id = $1`,
        [ctx.companyId]
      );
      const ccCount = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_cost_centers WHERE company_id = $1`,
        [ctx.companyId]
      );
      const budCount = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_budgets WHERE company_id = $1`,
        [ctx.companyId]
      );
      const jeCount = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_journal_entries WHERE company_id = $1`,
        [ctx.companyId]
      );

      return {
        company: {
          companyId: Number(compRow.company_id),
          companyCode: String(compRow.company_code),
          legalName: String(compRow.legal_name),
          taxId: String(compRow.tax_id),
          localCurrency: String(compRow.local_currency),
          systemCurrency: String(compRow.system_currency),
          defaultUsdRate,
        },
        customers,
        items,
        invoices,
        counts: {
          accounts: Number(coaCount.rows[0]?.cnt ?? 0),
          costCenters: Number(ccCount.rows[0]?.cnt ?? 0),
          budgets: Number(budCount.rows[0]?.cnt ?? 0),
          journalEntries: Number(jeCount.rows[0]?.cnt ?? 0),
        },
      };
    });
  }

  async listInvoices(ctx: Mod02Context): Promise<DemoSalesInvoiceDto[]> {
    const state = await this.getCommercialWorkspaceState(ctx);
    return state.invoices;
  }

  /**
   * Registro rápido de Cliente conectado a cuenta asociada de Deudores (1.1.02.001)
   */
  async createCustomerQuick(
    ctx: Mod02Context,
    input: {
      bpCode: string;
      bpName: string;
      taxId: string;
      currencyCode?: 'PYG' | 'USD' | 'MULTI';
    }
  ): Promise<DemoCustomerDto> {
    const bpCode = input.bpCode.trim().toUpperCase();
    const bpName = input.bpName.trim();
    const taxId = (input.taxId || '80000000-1').trim();
    if (!bpCode || !bpName) {
      throw new Mod02ApiError(
        400,
        'DEMO_CUSTOMER_INVALID',
        'Código y razón social del cliente son obligatorios.'
      );
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ctrlRes = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts
         WHERE company_id = $1 AND account_code = '1.1.02.001' LIMIT 1`,
        [ctx.companyId]
      );
      const ctrlAcctId = ctrlRes.rows.length ? Number(ctrlRes.rows[0].account_id) : null;
      const storedName = `${bpName} (RUC ${taxId})`;
      const currency = input.currencyCode ?? 'MULTI';
      const res = await client.query(
        `INSERT INTO bp_master (
           company_id, bp_code, bp_name, bp_type, currency_code, control_account_id
         ) VALUES ($1, $2, $3, 'CUSTOMER', $4, $5)
         ON CONFLICT (company_id, bp_code) DO UPDATE
         SET bp_name = EXCLUDED.bp_name,
             currency_code = EXCLUDED.currency_code,
             control_account_id = EXCLUDED.control_account_id
         RETURNING bp_id, bp_code, bp_name, currency_code, balance_lc, balance_sc`,
        [ctx.companyId, bpCode, storedName, currency, ctrlAcctId]
      );
      const r = res.rows[0];
      return {
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName,
        taxId,
        currencyCode: String(r.currency_code),
        controlAcctCode: '1.1.02.001',
        balanceLc: ErpDecimal.from(r.balance_lc).toFixed(0),
        balanceSc: ErpDecimal.from(r.balance_sc).toFixed(2),
      };
    });
  }

  /**
   * Registro rápido de Artículo conectado a cuenta de ingresos (4.1.01.001 / 4.1.02.001)
   */
  async createItemQuick(
    ctx: Mod02Context,
    input: {
      itemCode: string;
      name: string;
      unitMeasure?: string;
      unitPricePyg: string | number;
      unitPriceUsd?: string | number;
      revenueAccountCode?: string;
      dim1Code?: string | null;
    }
  ): Promise<DemoItemDto> {
    const itemCode = input.itemCode.trim().toUpperCase();
    const name = input.name.trim();
    if (!itemCode || !name) {
      throw new Mod02ApiError(
        400,
        'DEMO_ITEM_INVALID',
        'Código y descripción del artículo son obligatorios.'
      );
    }
    const pricePyg = ErpDecimal.from(input.unitPricePyg);
    if (pricePyg.lte(ErpDecimal.zero())) {
      throw new Mod02ApiError(
        400,
        'DEMO_ITEM_PRICE_INVALID',
        'El precio en Guaraníes (PYG) debe ser mayor a cero.'
      );
    }
    const priceUsd =
      input.unitPriceUsd !== undefined && String(input.unitPriceUsd).trim() !== ''
        ? ErpDecimal.from(input.unitPriceUsd).round(2)
        : pricePyg.div(ErpDecimal.from('7550'), 2);

    const revenueAccountCode = (input.revenueAccountCode || '4.1.01.001').trim();
    const dim1Code = input.dim1Code ? input.dim1Code.trim().toUpperCase() : 'COM';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure,
           unit_price_pyg, unit_price_usd, revenue_account_code, tax_code, dim1_code
         ) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7, 'IVAV10', $8)
         ON CONFLICT (company_id, item_code) DO UPDATE
         SET name = EXCLUDED.name,
             unit_price_pyg = EXCLUDED.unit_price_pyg,
             unit_price_usd = EXCLUDED.unit_price_usd,
             revenue_account_code = EXCLUDED.revenue_account_code,
             dim1_code = EXCLUDED.dim1_code
         RETURNING *`,
        [
          ctx.companyId,
          itemCode,
          name,
          (input.unitMeasure || 'UN').trim().toUpperCase(),
          pricePyg.round(0).toString(),
          priceUsd.toString(),
          revenueAccountCode,
          dim1Code,
        ]
      );
      const r = res.rows[0];
      return {
        itemId: Number(r.item_id),
        itemCode: String(r.item_code),
        name: String(r.name),
        unitMeasure: String(r.unit_measure),
        unitPricePyg: ErpDecimal.from(r.unit_price_pyg).toFixed(0),
        unitPriceUsd: ErpDecimal.from(r.unit_price_usd).toFixed(2),
        revenueAccountCode: String(r.revenue_account_code),
        taxCode: String(r.tax_code),
        dim1Code: r.dim1_code ? String(r.dim1_code) : null,
      };
    });
  }

  /**
   * Construye el payload de asiento contable de una factura simulada o emitida
   */
  private buildInvoiceJournalInput(params: {
    invoiceNumber?: string;
    postingDate: string;
    dueDate: string;
    currencyCode: 'PYG' | 'USD';
    exchangeRate: ErpDecimal;
    customer: DemoCustomerDto;
    totalFc: ErpDecimal;
    totalLc: ErpDecimal;
    taxFc: ErpDecimal;
    taxLc: ErpDecimal;
    lines: SimulatedInvoiceLineDto[];
  }): CreateJournalEntryInput {
    const {
      invoiceNumber,
      postingDate,
      dueDate,
      currencyCode,
      exchangeRate,
      customer,
      totalFc,
      totalLc,
      taxFc,
      taxLc,
      lines,
    } = params;

    const creditLines: CreateJournalEntryInput['lines'] = [];
    let sumCreditSc = ErpDecimal.zero(2);

    for (const l of lines) {
      const creditSc =
        currencyCode === 'USD'
          ? ErpDecimal.from(l.lineSubtotalFc, 2)
          : ErpDecimal.from(l.lineSubtotalLc).div(exchangeRate, 2);
      sumCreditSc = sumCreditSc.add(creditSc);

      if (currencyCode === 'USD') {
        creditLines.push({
          accountCode: l.revenueAccountCode,
          fcCurrency: 'USD',
          debitFC: '0',
          creditFC: l.lineSubtotalFc,
          debitLC: '0',
          creditLC: l.lineSubtotalLc,
          debitSC: '0',
          creditSC: creditSc.toFixed(2),
          dim1Code: l.dim1Code,
          lineMemo: `Ingreso Venta ${l.itemCode} — ${l.itemName}`,
        });
      } else {
        creditLines.push({
          accountCode: l.revenueAccountCode,
          debitLC: '0',
          creditLC: l.lineSubtotalLc,
          debitSC: '0',
          creditSC: creditSc.toFixed(2),
          dim1Code: l.dim1Code,
          lineMemo: `Ingreso Venta ${l.itemCode} — ${l.itemName}`,
        });
      }
    }

    if (taxLc.gt(ErpDecimal.zero())) {
      const taxSc =
        currencyCode === 'USD'
          ? taxFc.round(2)
          : taxLc.div(exchangeRate, 2);
      sumCreditSc = sumCreditSc.add(taxSc);

      if (currencyCode === 'USD') {
        creditLines.push({
          accountCode: '2.1.05.001',
          fcCurrency: 'USD',
          debitFC: '0',
          creditFC: taxFc.toFixed(2),
          debitLC: '0',
          creditLC: taxLc.toFixed(0),
          debitSC: '0',
          creditSC: taxSc.toFixed(2),
          lineMemo: 'IVA Débito Fiscal 10% Paraguay',
        });
      } else {
        creditLines.push({
          accountCode: '2.1.05.001',
          debitLC: '0',
          creditLC: taxLc.toFixed(0),
          debitSC: '0',
          creditSC: taxSc.toFixed(2),
          lineMemo: 'IVA Débito Fiscal 10% Paraguay',
        });
      }
    }

    const debitLine: CreateJournalEntryInput['lines'][number] =
      currencyCode === 'USD'
        ? {
            accountCode: customer.controlAcctCode || '1.1.02.001',
            bpId: customer.bpId,
            fcCurrency: 'USD',
            debitFC: totalFc.toFixed(2),
            creditFC: '0',
            debitLC: totalLc.toFixed(0),
            creditLC: '0',
            debitSC: sumCreditSc.toFixed(2),
            creditSC: '0',
            lineMemo: `Deudor Factura Venta USD — ${customer.bpName}`,
          }
        : {
            accountCode: customer.controlAcctCode || '1.1.02.001',
            bpId: customer.bpId,
            debitLC: totalLc.toFixed(0),
            creditLC: '0',
            debitSC: sumCreditSc.toFixed(2),
            creditSC: '0',
            lineMemo: `Deudor Factura Venta PYG — ${customer.bpName}`,
          };

    return {
      postingDate,
      dueDate,
      transType: 13,
      ref1: invoiceNumber ?? null,
      ref2: customer.bpCode,
      memo: `Factura de Venta ${invoiceNumber ?? ''} — ${customer.bpName} (${currencyCode})`.trim(),
      lines: [debitLine, ...creditLines],
    };
  }

  /**
   * Simula la Factura de Venta (PYG o USD) y construye la Vista Previa del Asiento Contable Cuadrado (LC/SC/FC)
   */
  async simulateSalesInvoiceJournal(
    ctx: Mod02Context,
    input: EmitDemoSalesInvoiceInput
  ): Promise<SimulatedSalesInvoiceResult> {
    if (!input.lines || input.lines.length === 0) {
      throw new Mod02ApiError(
        400,
        'DEMO_INVOICE_EMPTY_LINES',
        'La factura debe incluir al menos un artículo.'
      );
    }

    const postingDate = (input.postingDate || '2026-11-20').slice(0, 10);
    const dueDate = (input.dueDate || postingDate).slice(0, 10);
    const currencyCode: 'PYG' | 'USD' = input.currencyCode === 'USD' ? 'USD' : 'PYG';
    const exchangeRate = ErpDecimal.from(input.exchangeRate ?? '7550');
    if (exchangeRate.lte(ErpDecimal.zero())) {
      throw new Mod02ApiError(
        400,
        'DEMO_INVOICE_INVALID_RATE',
        'El tipo de cambio USD/PYG debe ser mayor a cero.'
      );
    }

    // Asegurar que la fecha tenga tipo de cambio registrado en adm_exchange_rates
    await this.finance.setExchangeRate(ctx, 'USD', postingDate, exchangeRate.toString());

    const state = await this.getCommercialWorkspaceState(ctx);
    const customer = state.customers.find(
      (c) => c.bpCode.toUpperCase() === input.bpCode.trim().toUpperCase()
    );
    if (!customer) {
      throw new Mod02ApiError(
        404,
        'DEMO_CUSTOMER_NOT_FOUND',
        `Cliente '${input.bpCode}' no encontrado en la sociedad.`
      );
    }

    const simulatedLines: SimulatedInvoiceLineDto[] = [];
    let subtotalFc = ErpDecimal.zero();
    let taxFc = ErpDecimal.zero();
    let subtotalLc = ErpDecimal.zero();
    let taxLc = ErpDecimal.zero();

    const vatRate = ErpDecimal.from('0.10'); // IVA 10% Paraguay

    for (const rawLine of input.lines) {
      const item = state.items.find(
        (it) => it.itemCode.toUpperCase() === rawLine.itemCode.trim().toUpperCase()
      );
      if (!item) {
        throw new Mod02ApiError(
          404,
          'DEMO_ITEM_NOT_FOUND',
          `Artículo '${rawLine.itemCode}' no encontrado.`
        );
      }
      const qty = ErpDecimal.from(rawLine.quantity);
      if (qty.lte(ErpDecimal.zero())) {
        throw new Mod02ApiError(
          400,
          'DEMO_LINE_QTY_INVALID',
          'La cantidad debe ser mayor a cero.'
        );
      }

      const defaultUnitPrice =
        currencyCode === 'USD'
          ? ErpDecimal.from(item.unitPriceUsd)
          : ErpDecimal.from(item.unitPricePyg);
      const unitPriceFc =
        rawLine.unitPrice !== undefined && String(rawLine.unitPrice).trim() !== ''
          ? ErpDecimal.from(rawLine.unitPrice)
          : defaultUnitPrice;

      const fcDecimals = currencyCode === 'USD' ? 2 : 0;
      const lineSubFc = qty.mul(unitPriceFc, fcDecimals);
      const lineTaxFc = lineSubFc.mul(vatRate, fcDecimals);
      const lineTotFc = lineSubFc.add(lineTaxFc);

      const lineSubLc =
        currencyCode === 'USD' ? lineSubFc.mul(exchangeRate, 0) : lineSubFc.round(0);
      const lineTaxLc =
        currencyCode === 'USD' ? lineTaxFc.mul(exchangeRate, 0) : lineTaxFc.round(0);
      const lineTotLc = lineSubLc.add(lineTaxLc);

      subtotalFc = subtotalFc.add(lineSubFc);
      taxFc = taxFc.add(lineTaxFc);
      subtotalLc = subtotalLc.add(lineSubLc);
      taxLc = taxLc.add(lineTaxLc);

      simulatedLines.push({
        itemCode: item.itemCode,
        itemName: item.name,
        quantity: qty.toString(),
        unitPriceFc: unitPriceFc.toFixed(fcDecimals),
        lineSubtotalFc: lineSubFc.toFixed(fcDecimals),
        lineTaxFc: lineTaxFc.toFixed(fcDecimals),
        lineTotalFc: lineTotFc.toFixed(fcDecimals),
        lineSubtotalLc: lineSubLc.toFixed(0),
        lineTaxLc: lineTaxLc.toFixed(0),
        lineTotalLc: lineTotLc.toFixed(0),
        revenueAccountCode: item.revenueAccountCode,
        dim1Code: rawLine.dim1Code ?? item.dim1Code ?? 'COM',
      });
    }

    const fcDecimals = currencyCode === 'USD' ? 2 : 0;
    const totalFc = subtotalFc.add(taxFc);
    const totalLc = subtotalLc.add(taxLc);

    const jeInput = this.buildInvoiceJournalInput({
      invoiceNumber: input.invoiceNumber,
      postingDate,
      dueDate,
      currencyCode,
      exchangeRate,
      customer,
      totalFc,
      totalLc,
      taxFc,
      taxLc,
      lines: simulatedLines,
    });

    const simulatedJe = await this.finance.simulateJournalEntry(ctx, jeInput);

    return {
      companyName: state.company.legalName,
      companyTaxId: state.company.taxId,
      bpId: customer.bpId,
      bpCode: customer.bpCode,
      bpName: customer.bpName,
      bpTaxId: customer.taxId,
      postingDate,
      dueDate,
      currencyCode,
      exchangeRate: exchangeRate.toFixed(2),
      subtotalFc: subtotalFc.toFixed(fcDecimals),
      taxFc: taxFc.toFixed(fcDecimals),
      totalFc: totalFc.toFixed(fcDecimals),
      subtotalLc: subtotalLc.toFixed(0),
      taxLc: taxLc.toFixed(0),
      totalLc: totalLc.toFixed(0),
      totalSc: ErpDecimal.from(simulatedJe.totalDebitSc).toFixed(2),
      lines: simulatedLines,
      journalPreview: {
        isBalanced: simulatedJe.valid,
        totalDebitLc: ErpDecimal.from(simulatedJe.totalDebitLc).toFixed(0),
        totalCreditLc: ErpDecimal.from(simulatedJe.totalCreditLc).toFixed(0),
        totalDebitSc: ErpDecimal.from(simulatedJe.totalDebitSc).toFixed(2),
        totalCreditSc: ErpDecimal.from(simulatedJe.totalCreditSc).toFixed(2),
        lines: simulatedJe.lines.map((l, idx) => ({
          lineNum: idx + 1,
          accountCode: l.accountCode,
          accountName: l.accountName,
          shortName: idx === 0 ? customer.bpCode : l.accountCode,
          debitLc: ErpDecimal.from(l.debitLc).toFixed(0),
          creditLc: ErpDecimal.from(l.creditLc).toFixed(0),
          debitSc: ErpDecimal.from(l.debitSc).toFixed(2),
          creditSc: ErpDecimal.from(l.creditSc).toFixed(2),
          fcCurrency: l.fcCurrency,
          debitFc: ErpDecimal.from(l.debitFc).toFixed(2),
          creditFc: ErpDecimal.from(l.creditFc).toFixed(2),
          dim1Code: jeInput.lines[idx]?.dim1Code ?? null,
          lineMemo: l.lineMemo,
        })),
      },
    };
  }

  /**
   * Emite la Factura de Venta y contabiliza automáticamente su Asiento Contable cuadrado en Finanzas (S03)
   */
  async emitSalesInvoiceWithJournal(
    ctx: Mod02Context,
    input: EmitDemoSalesInvoiceInput
  ): Promise<{
    invoice: DemoSalesInvoiceDto;
    journalEntry: {
      transId: number;
      number: number;
      postingDate: string;
      totalDebitLc: string;
      totalCreditLc: string;
      totalDebitSc: string;
      totalCreditSc: string;
    };
  }> {
    const sim = await this.simulateSalesInvoiceJournal(ctx, input);

    let invoiceNumber = (input.invoiceNumber ?? '').trim();
    if (!invoiceNumber) {
      const existing = await this.listInvoices(ctx);
      const nextSeq = 4501 + existing.length;
      invoiceNumber = `001-001-${String(nextSeq).padStart(7, '0')}`;
    }

    const state = await this.getCommercialWorkspaceState(ctx);
    const customer = state.customers.find((c) => c.bpCode === sim.bpCode)!;

    const jeInput = this.buildInvoiceJournalInput({
      invoiceNumber,
      postingDate: sim.postingDate,
      dueDate: sim.dueDate,
      currencyCode: sim.currencyCode,
      exchangeRate: ErpDecimal.from(sim.exchangeRate),
      customer,
      totalFc: ErpDecimal.from(sim.totalFc),
      totalLc: ErpDecimal.from(sim.totalLc),
      taxFc: ErpDecimal.from(sim.taxFc),
      taxLc: ErpDecimal.from(sim.taxLc),
      lines: sim.lines,
    });

    const postedJe = await this.finance.postJournalEntry(ctx, jeInput);

    const invoice = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO demo_sales_invoices (
           company_id, invoice_number, posting_date, due_date,
           bp_id, bp_code, bp_name, bp_tax_id,
           currency_code, exchange_rate,
           subtotal_fc, tax_fc, total_fc,
           subtotal_lc, tax_lc, total_lc, total_sc,
           journal_trans_id, journal_number, status, remarks, lines_json
         ) VALUES (
           $1, $2, $3::date, $4::date,
           $5, $6, $7, $8,
           $9::erp_currency, $10::numeric,
           $11::numeric, $12::numeric, $13::numeric,
           $14::numeric, $15::numeric, $16::numeric, $17::numeric,
           $18, $19, 'POSTED', $20, $21::jsonb
         )
         ON CONFLICT (company_id, invoice_number) DO UPDATE
         SET journal_trans_id = EXCLUDED.journal_trans_id,
             journal_number = EXCLUDED.journal_number,
             total_lc = EXCLUDED.total_lc,
             total_fc = EXCLUDED.total_fc
         RETURNING *`,
        [
          ctx.companyId,
          invoiceNumber,
          sim.postingDate,
          sim.dueDate,
          sim.bpId,
          sim.bpCode,
          sim.bpName,
          sim.bpTaxId,
          sim.currencyCode,
          sim.exchangeRate,
          sim.subtotalFc,
          sim.taxFc,
          sim.totalFc,
          sim.subtotalLc,
          sim.taxLc,
          sim.totalLc,
          sim.totalSc,
          postedJe.transId,
          postedJe.transId,
          input.remarks ?? `Factura comercial ${sim.currencyCode}`,
          JSON.stringify(sim.lines),
        ]
      );
      const r = res.rows[0];
      const fcDec = sim.currencyCode === 'USD' ? 2 : 0;
      return {
        invoiceId: Number(r.invoice_id),
        invoiceNumber: String(r.invoice_number),
        postingDate: isoDate(r.posting_date),
        dueDate: isoDate(r.due_date),
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        bpTaxId: r.bp_tax_id ? String(r.bp_tax_id) : null,
        currencyCode: sim.currencyCode,
        exchangeRate: ErpDecimal.from(r.exchange_rate).toFixed(2),
        subtotalFc: ErpDecimal.from(r.subtotal_fc).toFixed(fcDec),
        taxFc: ErpDecimal.from(r.tax_fc).toFixed(fcDec),
        totalFc: ErpDecimal.from(r.total_fc).toFixed(fcDec),
        subtotalLc: ErpDecimal.from(r.subtotal_lc).toFixed(0),
        taxLc: ErpDecimal.from(r.tax_lc).toFixed(0),
        totalLc: ErpDecimal.from(r.total_lc).toFixed(0),
        totalSc: ErpDecimal.from(r.total_sc).toFixed(2),
        journalTransId: Number(r.journal_trans_id),
        journalNumber: Number(r.journal_number),
        status: String(r.status),
        remarks: r.remarks ? String(r.remarks) : null,
        lines: sim.lines,
      };
    });

    return {
      invoice,
      journalEntry: {
        transId: postedJe.transId,
        number: postedJe.transId,
        postingDate: sim.postingDate,
        totalDebitLc: ErpDecimal.from(postedJe.totalDebitLc).toFixed(0),
        totalCreditLc: ErpDecimal.from(postedJe.totalCreditLc).toFixed(0),
        totalDebitSc: ErpDecimal.from(postedJe.totalDebitSc).toFixed(2),
        totalCreditSc: ErpDecimal.from(postedJe.totalCreditSc).toFixed(2),
      },
    };
  }
}

let sharedDemoCommercialService: Mod02DemoCommercialService | null = null;

export function getMod02DemoCommercialService(): Mod02DemoCommercialService {
  if (!sharedDemoCommercialService) {
    sharedDemoCommercialService = new Mod02DemoCommercialService();
  }
  return sharedDemoCommercialService;
}
