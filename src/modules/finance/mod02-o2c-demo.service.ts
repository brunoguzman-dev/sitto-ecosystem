import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  DEMO_PY_ISSUER,
  type ParaguayDocKind,
  type Rg90SourceRow,
  buildParaguayDocumentPdf,
  buildRg90Export,
  generateParaguayDeArtifacts,
  getActiveFiscalMode,
  validateParaguayTaxId,
} from '@/lib/paraguay-fiscal-docs';
import { getMod01Service } from '@/modules/administration/mod01-http';
import { type Mod02Context, getMod02Pool, isoDate, withMod02CompanyTx } from './mod02-db';
import { getMod02FinanceService, getMod02FixedAssetsService } from './mod02-http';
import { Mod02FinancePgService } from './mod02-postgres.service';
import { type CreateJournalEntryInput, Mod02ApiError } from './mod02-shared';

export type O2cStage = 'QUOTATION' | 'ORDER' | 'DELIVERY' | 'INVOICE' | 'PAID';
export type KanbanColumn = 'PENDIENTE' | 'EN_PROGRESO' | 'COMPLETADA';

export interface O2cCustomerDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  docType: 'RUC' | 'CI';
  taxId: string;
  currencyCode: string;
  controlAcctCode: string;
  balanceLc: string;
  balanceSc: string;
}

export interface O2cInventoryItemDto {
  itemId: number;
  itemCode: string;
  name: string;
  unitMeasure: string;
  unitPricePyg: string;
  unitPriceUsd: string;
  qtyOnHand: string;
  qtyCommitted: string;
  qtyAvailable: string;
  avgCostPyg: string;
  taxRatePct: 10 | 5 | 0;
  revenueAccountCode: string;
  taxCode: string;
  dim1Code: string | null;
}

export interface O2cLineDto {
  itemCode: string;
  itemName: string;
  unitMeasure: string;
  quantity: string;
  unitPriceFc: string;
  unitPriceLc: string;
  avgCostPyg: string;
  taxRatePct: 10 | 5 | 0;
  lineSubtotalFc: string;
  lineTaxFc: string;
  lineTotalFc: string;
  lineSubtotalLc: string;
  lineTaxLc: string;
  lineTotalLc: string;
  cogsTotalLc: string;
  revenueAccountCode: string;
  dim1Code: string | null;
}

export interface O2cFlowDto {
  flowId: number;
  flowCode: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpDocType: 'RUC' | 'CI';
  bpTaxId: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  currentStage: O2cStage;
  quotationNumber: string | null;
  quotationDate: string | null;
  orderNumber: string | null;
  orderDate: string | null;
  deliveryNumber: string | null;
  deliveryDate: string | null;
  deliveryJeTransId: number | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  invoiceId: number | null;
  invoiceJeTransId: number | null;
  timbradoNumber: string | null;
  cdc44: string | null;
  qrPayload: string | null;
  xmlDe: string | null;
  fiscalMode: string;
  fiscalStatus: string;
  paymentNumber: string | null;
  paymentDate: string | null;
  paymentMethod: string | null;
  paymentAccountCode: string | null;
  paymentJeTransId: number | null;
  paidAmountLc: string;
  paidAmountFc: string;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalLc: string;
  totalFc: string;
  totalSc: string;
  cogsTotalLc: string;
  lines: O2cLineDto[];
  remarks: string | null;
}

export interface O2cOutboxEventDto {
  eventId: number;
  flowId: number;
  topic: string;
  targetRole: string;
  kanbanColumn: KanbanColumn;
  payload: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export interface WsKanbanCardDto {
  cardId: number;
  flowId: number;
  flowCode: string;
  title: string;
  description: string;
  assignedRole: string;
  kanbanColumn: KanbanColumn;
  stage: O2cStage;
  referenceDoc: string;
  amountDisplay: string;
  checklist: Array<{ id: string; texto: string; completado: boolean }>;
  updatedAt: string;
}

export interface O2cJournalSimulationResult {
  step: 'DELIVERY' | 'INVOICE' | 'PAID';
  title: string;
  postingDate: string;
  dueDate: string;
  memo: string;
  isBalanced: boolean;
  totalDebitLc: string;
  totalCreditLc: string;
  totalDebitSc: string;
  totalCreditSc: string;
  lines: Array<{
    lineId: number;
    accountCode: string;
    accountName: string;
    bpCode?: string;
    debitLc: string;
    creditLc: string;
    debitSc: string;
    creditSc: string;
    fcCurrency?: string;
    debitFc?: string;
    creditFc?: string;
    memo: string;
  }>;
}

export class Mod02O2cDemoService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool, finance?: Mod02FinancePgService) {
    this.pool = pool ?? getMod02Pool();
    this.finance = finance ?? getMod02FinanceService();
  }

  async ensureContext(): Promise<Mod02Context> {
    const existing = await this.pool.query(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [DEMO_PY_ISSUER.companyCode]
    );
    if (existing.rows.length > 0) {
      const companyId = Number(existing.rows[0].company_id);
      const flowsCnt = await this.pool.query(
        `SELECT COUNT(*)::int AS cnt FROM demo_o2c_flows WHERE company_id = $1`,
        [companyId]
      ).catch(() => ({ rows: [{ cnt: 0 }] }));
      if (Number(flowsCnt.rows[0]?.cnt ?? 0) > 0) {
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
    }

    const seeded = await this.seedDemoDayParaguay({ reset: false });
    return seeded.ctx;
  }

  /**
   * Seed / Reset 100% idempotente para Demo Day Paraguay:
   * - Sociedad Grupo Industrial Sur S.A. (RUC 80091234-9 · PYG / USD)
   * - Cuentas contables 8 cajones + Inventario + IVA 10% + IVA 5%
   * - 4 clientes B2B (RUC Mod 11 y CI) + 4 artículos con Stock y Costo Promedio
   * - 3 flujos O2C realistas en distintas etapas (PAID, INVOICE, QUOTATION)
   * - Tarjetas Kanban sincronizadas por rol
   */
  async seedDemoDayParaguay(options?: { reset?: boolean }) {
    const reset = Boolean(options?.reset);

    // 1. Resolver o asegurar sociedad en Mod01 / Mod02 (evitar escanear Mod01 si ya existe)
    let companyId: number;
    let userId: number;
    let branchId: number | null;

    const existing = await this.pool.query(
      `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
      [DEMO_PY_ISSUER.companyCode]
    );

    if (existing.rows.length === 0) {
      try {
        const mod01 = getMod01Service();
        const mod01Companies = await mod01.listCompaniesUnscoped();
        if (!mod01Companies.some((c) => c.companyCode === DEMO_PY_ISSUER.companyCode)) {
          const createdMod01 = await mod01.createCompany({
            companyCode: DEMO_PY_ISSUER.companyCode,
            legalName: DEMO_PY_ISSUER.legalName,
            tradeName: 'Grupo Industrial Sur Paraguay',
            taxId: DEMO_PY_ISSUER.ruc,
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
        // Idempotente si Mod01 ya existía
      }
    }

    const existingAfterMod01 =
      existing.rows.length > 0
        ? existing
        : await this.pool.query(
            `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
            [DEMO_PY_ISSUER.companyCode]
          );

    if (existingAfterMod01.rows.length === 0) {
      const created = await this.finance.createFinanceCompany({
        companyCode: DEMO_PY_ISSUER.companyCode,
        legalName: DEMO_PY_ISSUER.legalName,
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
    } else {
      companyId = Number(existingAfterMod01.rows[0].company_id);
      const [usr, br] = await Promise.all([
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

    await this.pool.query(
      `UPDATE adm_companies SET tax_id = $2, legal_name = $3 WHERE company_id = $1`,
      [companyId, DEMO_PY_ISSUER.ruc, DEMO_PY_ISSUER.legalName]
    );

    const ctx: Mod02Context = { companyId, userId, branchId };

    if (reset) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL session_replication_role = 'replica'");
        await client.query(`DELETE FROM demo_ws_kanban_cards WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_outbox_events WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_o2c_flows WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_sales_invoices WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_items WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM fin_internal_reconciliation_lines WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM fin_internal_reconciliations WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM fin_journal_entry_lines WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM fin_journal_entries WHERE company_id = $1`, [companyId]);
        await client.query(
          `UPDATE fin_chart_of_accounts SET balance_lc = 0, balance_sc = 0, balance_fc = 0 WHERE company_id = $1`,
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

    // 3. Plan de Cuentas 8 Cajones + Cuentas específicas (Inventario, IVA 5%, Capital, Servicios)
    const coaCountRes = await withMod02CompanyTx(this.pool, ctx, (client) =>
      client.query(`SELECT COUNT(*)::int AS cnt FROM fin_chart_of_accounts WHERE company_id = $1`, [companyId])
    );
    if (Number(coaCountRes.rows[0]?.cnt ?? 0) < 20) {
      await this.finance.seedStandard8DrawerAccounts(ctx);
    }

    const demoCustomers = [
      { bpCode: 'C-SUR-01', bpName: 'Agroindustrial Chaco S.A.', docType: 'RUC', taxId: '80045112-0' },
      { bpCode: 'C-SUR-02', bpName: 'Constructora Del Este S.R.L.', docType: 'RUC', taxId: '80078341-7' },
      { bpCode: 'C-SUR-03', bpName: 'Frigorífico Guaraní S.A.', docType: 'RUC', taxId: '80061908-0' },
      { bpCode: 'C-SUR-04', bpName: 'Carlos Benítez (Consumidor Final)', docType: 'CI', taxId: '4521890' },
    ];

    const demoItems: Array<{
      itemCode: string;
      name: string;
      unitMeasure: string;
      unitPricePyg: string;
      unitPriceUsd: string;
      qtyOnHand: string;
      avgCostPyg: string;
      taxRatePct: 10 | 5 | 0;
      revenueAccountCode: string;
      taxCode: string;
      dim1Code: string;
    }> = [
      {
        itemCode: 'IND-001',
        name: 'Tablero Eléctrico Trifásico IP65 400A',
        unitMeasure: 'UN',
        unitPricePyg: '12500000',
        unitPriceUsd: '1655.63',
        qtyOnHand: '25',
        avgCostPyg: '8200000',
        taxRatePct: 10,
        revenueAccountCode: '4.1.01.001',
        taxCode: 'IVA10',
        dim1Code: 'PROD',
      },
      {
        itemCode: 'IND-002',
        name: 'Bomba Centrífuga Industrial 15HP Inox',
        unitMeasure: 'UN',
        unitPricePyg: '18000000',
        unitPriceUsd: '2384.11',
        qtyOnHand: '18',
        avgCostPyg: '11900000',
        taxRatePct: 10,
        revenueAccountCode: '4.1.01.001',
        taxCode: 'IVA10',
        dim1Code: 'COM',
      },
      {
        itemCode: 'IND-003',
        name: 'Insumo Agroindustrial Fertilizante Base Mineral',
        unitMeasure: 'TON',
        unitPricePyg: '4200000',
        unitPriceUsd: '556.29',
        qtyOnHand: '40',
        avgCostPyg: '2950000',
        taxRatePct: 5,
        revenueAccountCode: '4.1.01.001',
        taxCode: 'IVA5',
        dim1Code: 'PROD',
      },
      {
        itemCode: 'IND-004',
        name: 'Kit Técnico Capacitación Zona Franca (Exento)',
        unitMeasure: 'KIT',
        unitPricePyg: '3500000',
        unitPriceUsd: '463.58',
        qtyOnHand: '30',
        avgCostPyg: '1800000',
        taxRatePct: 0,
        revenueAccountCode: '4.1.02.001',
        taxCode: 'EXENTO',
        dim1Code: 'ADM',
      },
    ];

    const rateDates = [
      '2026-01-01',
      '2026-11-01',
      '2026-11-10',
      '2026-11-12',
      '2026-11-15',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-30',
    ];

    // 4. Batched setup TX: Cuentas extra, tipos de cambio, clientes y artículos
    const precheck = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const parentRes = await client.query(
        `SELECT account_code, account_id FROM fin_chart_of_accounts
         WHERE company_id = $1 AND account_code IN ('1.0.00.000', '2.0.00.000', '3.0.00.000', '4.0.00.000', '1.1.02.001')`,
        [companyId]
      );
      const acctByCode = new Map<string, number>();
      for (const row of parentRes.rows) {
        acctByCode.set(String(row.account_code), Number(row.account_id));
      }

      const extraAccts: Array<{
        code: string;
        name: string;
        parentId: number | null;
        drawer: string;
        type: string;
        cur: string;
        isTax: boolean;
      }> = [
        {
          code: '1.1.04.001',
          name: 'Mercaderías / Inventario General',
          parentId: acctByCode.get('1.0.00.000') ?? null,
          drawer: 'ASSETS',
          type: 'OTHER',
          cur: 'LOCAL',
          isTax: false,
        },
        {
          code: '2.1.05.002',
          name: 'IVA Débito Fiscal 5%',
          parentId: acctByCode.get('2.0.00.000') ?? null,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          cur: 'ALL',
          isTax: true,
        },
        {
          code: '3.1.01.001',
          name: 'Capital Social Integrado',
          parentId: acctByCode.get('3.0.00.000') ?? null,
          drawer: 'EQUITY',
          type: 'OTHER',
          cur: 'ALL',
          isTax: false,
        },
        {
          code: '4.1.02.001',
          name: 'Servicios de Ingeniería y Montaje Industrial',
          parentId: acctByCode.get('4.0.00.000') ?? null,
          drawer: 'REVENUES',
          type: 'REVENUE',
          cur: 'ALL',
          isTax: false,
        },
      ];

      for (const a of extraAccts) {
        await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, parent_account_id,
             drawer_code, level_num, is_postable, account_type, currency_code, is_tax_account
           ) VALUES ($1, $2::erp_code, $2::varchar, $3, $4, $5, 2, TRUE, $6, $7, $8)
           ON CONFLICT (company_id, account_code) DO UPDATE SET name = EXCLUDED.name`,
          [companyId, a.code, a.name, a.parentId, a.drawer, a.type, a.cur, a.isTax]
        );
      }

      await client.query(
        `UPDATE fin_chart_of_accounts
         SET name = CASE account_code
             WHEN '1.1.01.001' THEN 'Banco Itaú Paraguay - Cta. Cte. PYG'
             WHEN '1.1.01.002' THEN 'Banco Continental - Cta. Cte. USD'
             WHEN '4.1.01.001' THEN 'Ventas de Equipos y Tableros Industriales'
             ELSE name
           END,
           currency_code = CASE account_code
             WHEN '2.1.05.001' THEN 'ALL'
             ELSE currency_code
           END
         WHERE company_id = $1 AND account_code IN ('1.1.01.001', '1.1.01.002', '4.1.01.001', '2.1.05.001')`,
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
        const label = `${c.bpName} (${c.docType} ${c.taxId})`;
        await client.query(
          `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
           VALUES ($1, $2, $3, 'CUSTOMER', 'MULTI', $4)
           ON CONFLICT (company_id, bp_code) DO UPDATE SET bp_name = EXCLUDED.bp_name, control_account_id = EXCLUDED.control_account_id`,
          [companyId, c.bpCode, label, ctrlAcctId]
        );
      }

      const existingItemsRes = await client.query(
        `SELECT item_code FROM demo_items WHERE company_id = $1`,
        [companyId]
      );
      const existingItemCodes = new Set(existingItemsRes.rows.map((r) => String(r.item_code)));
      for (const it of demoItems) {
        if (!existingItemCodes.has(it.itemCode) || reset) {
          await client.query(
            `INSERT INTO demo_items (
               company_id, item_code, name, unit_measure,
               unit_price_pyg, unit_price_usd, qty_on_hand, qty_committed,
               avg_cost_pyg, tax_rate_pct, revenue_account_code, tax_code, dim1_code
             ) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7::numeric, 0, $8::numeric, $9::numeric, $10, $11, $12)
             ON CONFLICT (company_id, item_code) DO UPDATE
             SET name = EXCLUDED.name,
                 unit_price_pyg = EXCLUDED.unit_price_pyg,
                 unit_price_usd = EXCLUDED.unit_price_usd,
                 qty_on_hand = EXCLUDED.qty_on_hand,
                 qty_committed = 0,
                 avg_cost_pyg = EXCLUDED.avg_cost_pyg,
                 tax_rate_pct = EXCLUDED.tax_rate_pct,
                 revenue_account_code = EXCLUDED.revenue_account_code,
                 tax_code = EXCLUDED.tax_code,
                 dim1_code = EXCLUDED.dim1_code`,
            [
              companyId,
              it.itemCode,
              it.name,
              it.unitMeasure,
              it.unitPricePyg,
              it.unitPriceUsd,
              it.qtyOnHand,
              it.avgCostPyg,
              String(it.taxRatePct),
              it.revenueAccountCode,
              it.taxCode,
              it.dim1Code,
            ]
          );
        }
      }

      const capJeRes = reset
        ? { rows: [] }
        : await client.query(
            `SELECT 1 FROM fin_journal_entries WHERE company_id = $1 AND ref1 = 'CAP-INI-2026' LIMIT 1`,
            [companyId]
          );
      const flowCodesRes = reset
        ? { rows: [] }
        : await client.query(`SELECT flow_code FROM demo_o2c_flows WHERE company_id = $1`, [companyId]);

      return {
        hasCapJe: capJeRes.rows.length > 0,
        existingFlowCodes: new Set(flowCodesRes.rows.map((r) => String(r.flow_code))),
      };
    });

    // 5. Centros de Costo y Presupuesto
    await this.finance.configureCostDimension(ctx, {
      dimCode: 1,
      dimName: 'Unidad Operativa Industrial',
    });
    const existingCost = await this.finance.listCostAccountingOverview(ctx);
    for (const cc of [
      { code: 'ADM', name: 'Administración Central Asunción' },
      { code: 'COM', name: 'Comercial Gran Asunción' },
      { code: 'PROD', name: 'Centro Logístico Villeta' },
    ]) {
      if (!existingCost.costCenters.some((c) => Number(c.dim_code) === 1 && String(c.code) === cc.code)) {
        await this.finance.createCostCenter(ctx, {
          dimCode: 1,
          code: cc.code,
          name: cc.name,
          validFrom: '2026-01-01',
        });
      }
    }

    // 8. Asiento de Apertura de Capital e Inventario Inicial (si no existe)
    if (!precheck.hasCapJe) {
      // Banco 250M + Inventario Inicial (25*8.2M + 18*11.9M + 40*2.95M + 30*1.8M = 205M + 214.2M + 118M + 54M = 591.2M)
      // Capital = 841.200.000 PYG
      const invTotalLc = '591200000';
      const cashInitLc = '250000000';
      const capitalLc = '841200000';
      const exch = ErpDecimal.from('7550');
      const bankSc = ErpDecimal.from(cashInitLc).div(exch, 2);
      const invSc = ErpDecimal.from(invTotalLc).div(exch, 2);
      const capSc = bankSc.add(invSc);

      await this.finance.postJournalEntry(ctx, {
        postingDate: '2026-11-01',
        memo: 'Apertura Capital Social e Inventario Inicial — Grupo Industrial Sur S.A.',
        ref1: 'CAP-INI-2026',
        lines: [
          {
            accountCode: '1.1.01.001',
            debitLC: cashInitLc,
            creditLC: '0',
            debitSC: bankSc.toFixed(2),
            creditSC: '0',
            lineMemo: 'Saldo inicial Banco Itaú Paraguay PYG',
          },
          {
            accountCode: '1.1.04.001',
            debitLC: invTotalLc,
            creditLC: '0',
            debitSC: invSc.toFixed(2),
            creditSC: '0',
            lineMemo: 'Inventario Inicial valorizado a Costo Promedio',
          },
          {
            accountCode: '3.1.01.001',
            debitLC: '0',
            creditLC: capitalLc,
            debitSC: '0',
            creditSC: capSc.toFixed(2),
            lineMemo: 'Capital Social Integrado PYG',
          },
        ],
      });
    }

    // 9. Flujos O2C Demo Day (si aún no existen)
    if (!precheck.existingFlowCodes.has('O2C-2026-0001')) {
      // Flujo 1: Completo 5 pasos (PAID) — PYG con mezcla IVA 10% + IVA 5%
      const f1 = await this.createQuotation(ctx, {
        flowCode: 'O2C-2026-0001',
        bpCode: 'C-SUR-01',
        currencyCode: 'PYG',
        exchangeRate: '7550',
        postingDate: '2026-11-12',
        remarks: 'Provisión planta Agroindustrial Chaco S.A. (IVA 10% + 5%)',
        lines: [
          { itemCode: 'IND-001', quantity: '2' },
          { itemCode: 'IND-003', quantity: '2' },
        ],
      });
      await this.convertToOrder(ctx, f1.flowId, '2026-11-12');
      await this.createDelivery(ctx, f1.flowId, '2026-11-13');
      await this.createInvoice(ctx, f1.flowId, '2026-11-14');
      await this.recordPayment(ctx, f1.flowId, {
        paymentDate: '2026-11-15',
        paymentMethod: 'TRANSFERENCIA_SIPAP',
      });
    }

    if (!precheck.existingFlowCodes.has('O2C-2026-0002')) {
      // Flujo 2: Pasos 1–4 (INVOICE) en USD con IVA 10% + Exento — listo para cobrar en vivo
      const f2 = await this.createQuotation(ctx, {
        flowCode: 'O2C-2026-0002',
        bpCode: 'C-SUR-02',
        currencyCode: 'USD',
        exchangeRate: '7550',
        postingDate: '2026-11-18',
        remarks: 'Contrato Constructora Del Este USD (IVA 10% + Exento)',
        lines: [
          { itemCode: 'IND-002', quantity: '1' },
          { itemCode: 'IND-004', quantity: '1' },
        ],
      });
      await this.convertToOrder(ctx, f2.flowId, '2026-11-18');
      await this.createDelivery(ctx, f2.flowId, '2026-11-18');
      await this.createInvoice(ctx, f2.flowId, '2026-11-19');
    }

    if (!precheck.existingFlowCodes.has('O2C-2026-0003')) {
      // Flujo 3: Paso 1 (QUOTATION) listo para demostrar los 5 pasos en vivo durante el Demo Day
      await this.createQuotation(ctx, {
        flowCode: 'O2C-2026-0003',
        bpCode: 'C-SUR-03',
        currencyCode: 'PYG',
        exchangeRate: '7550',
        postingDate: '2026-11-20',
        remarks: 'Oferta activa Demo Day — Frigorífico Guaraní S.A.',
        lines: [{ itemCode: 'IND-001', quantity: '1' }],
      });
    }

    const finalState = await this.getState(ctx);
    return {
      ctx,
      resetApplied: reset,
      ...finalState,
    };
  }

  // ==========================================================================
  // LECTURA DEL ESTADO COMPLETO (SOCIEDAD, CLIENTES, INVENTARIO, FLUJOS, KANBAN)
  // ==========================================================================

  async getState(ctx: Mod02Context): Promise<{
    company: {
      companyId: number;
      companyCode: string;
      legalName: string;
      taxId: string;
      timbradoNumber: string;
      localCurrency: string;
      systemCurrency: string;
      defaultUsdRate: string;
      fiscalMode: string;
    };
    customers: O2cCustomerDto[];
    items: O2cInventoryItemDto[];
    flows: O2cFlowDto[];
    outboxEvents: O2cOutboxEventDto[];
    kanbanCards: WsKanbanCardDto[];
    counts: {
      accounts: number;
      journalEntries: number;
      invoicesPosted: number;
      flowsCount: number;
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
        company_code: DEMO_PY_ISSUER.companyCode,
        legal_name: DEMO_PY_ISSUER.legalName,
        tax_id: DEMO_PY_ISSUER.ruc,
        local_currency: 'PYG',
        system_currency: 'USD',
      };

      const rateRes = await client.query(
        `SELECT rate FROM adm_exchange_rates WHERE company_id = $1 AND currency_code = 'USD' ORDER BY rate_date DESC LIMIT 1`,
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
      const customers: O2cCustomerDto[] = custRes.rows.map((r) => {
        const rawName = String(r.bp_name);
        const ciMatch = /\(CI\s+([^)]+)\)/i.exec(rawName);
        const rucMatch = /\(RUC\s+([^)]+)\)/i.exec(rawName);
        const docType: 'RUC' | 'CI' = ciMatch ? 'CI' : 'RUC';
        const taxId = ciMatch ? ciMatch[1].trim() : rucMatch ? rucMatch[1].trim() : '80045112-0';
        const cleanName = rawName.replace(/\s*\((RUC|CI)\s+[^)]+\)/i, '').trim();
        return {
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: cleanName,
          docType,
          taxId,
          currencyCode: String(r.currency_code),
          controlAcctCode: String(r.control_acct_code),
          balanceLc: ErpDecimal.from(r.balance_lc).toFixed(0),
          balanceSc: ErpDecimal.from(r.balance_sc).toFixed(2),
        };
      });

      const itemsRes = await client.query(
        `SELECT item_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
                qty_on_hand, qty_committed, avg_cost_pyg, tax_rate_pct,
                revenue_account_code, tax_code, dim1_code
         FROM demo_items
         WHERE company_id = $1 AND is_active = TRUE
         ORDER BY item_code ASC`,
        [ctx.companyId]
      );
      const items: O2cInventoryItemDto[] = itemsRes.rows.map((r) => {
        const onHand = ErpDecimal.from(r.qty_on_hand ?? 0, 2);
        const committed = ErpDecimal.from(r.qty_committed ?? 0, 2);
        const avail = onHand.sub(committed);
        const rateNum = Number(r.tax_rate_pct ?? 10);
        const taxRatePct: 10 | 5 | 0 = rateNum === 5 ? 5 : rateNum === 0 ? 0 : 10;
        return {
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          name: String(r.name),
          unitMeasure: String(r.unit_measure),
          unitPricePyg: ErpDecimal.from(r.unit_price_pyg).toFixed(0),
          unitPriceUsd: ErpDecimal.from(r.unit_price_usd).toFixed(2),
          qtyOnHand: onHand.round(2).toString(),
          qtyCommitted: committed.round(2).toString(),
          qtyAvailable: avail.round(2).toString(),
          avgCostPyg: ErpDecimal.from(r.avg_cost_pyg ?? 0).toFixed(0),
          taxRatePct,
          revenueAccountCode: String(r.revenue_account_code),
          taxCode: String(r.tax_code),
          dim1Code: r.dim1_code ? String(r.dim1_code) : null,
        };
      });

      const flowsRes = await client.query(
        `SELECT * FROM demo_o2c_flows WHERE company_id = $1 ORDER BY flow_id DESC`,
        [ctx.companyId]
      );
      const flows: O2cFlowDto[] = flowsRes.rows.map((r) => this.mapFlowRow(r));

      const evRes = await client.query(
        `SELECT * FROM demo_outbox_events WHERE company_id = $1 ORDER BY event_id DESC LIMIT 40`,
        [ctx.companyId]
      );
      const outboxEvents: O2cOutboxEventDto[] = evRes.rows.map((r) => ({
        eventId: Number(r.event_id),
        flowId: Number(r.flow_id),
        topic: String(r.topic),
        targetRole: String(r.target_role),
        kanbanColumn: String(r.kanban_column) as KanbanColumn,
        payload: (r.payload_json ?? {}) as Record<string, unknown>,
        status: String(r.status),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));

      const cardRes = await client.query(
        `SELECT * FROM demo_ws_kanban_cards WHERE company_id = $1 ORDER BY updated_at DESC, card_id DESC`,
        [ctx.companyId]
      );
      const kanbanCards: WsKanbanCardDto[] = cardRes.rows.map((r) => ({
        cardId: Number(r.card_id),
        flowId: Number(r.flow_id),
        flowCode: String(r.flow_code),
        title: String(r.title),
        description: String(r.description),
        assignedRole: String(r.assigned_role),
        kanbanColumn: String(r.kanban_column) as KanbanColumn,
        stage: String(r.stage) as O2cStage,
        referenceDoc: String(r.reference_doc),
        amountDisplay: String(r.amount_display),
        checklist: Array.isArray(r.checklist_json)
          ? (r.checklist_json as Array<{ id: string; texto: string; completado: boolean }>)
          : [],
        updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
      }));

      const coaCnt = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_chart_of_accounts WHERE company_id = $1`,
        [ctx.companyId]
      );
      const jeCnt = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_journal_entries WHERE company_id = $1`,
        [ctx.companyId]
      );

      return {
        company: {
          companyId: Number(compRow.company_id),
          companyCode: String(compRow.company_code),
          legalName: String(compRow.legal_name),
          taxId: String(compRow.tax_id),
          timbradoNumber: DEMO_PY_ISSUER.timbradoNumber,
          localCurrency: String(compRow.local_currency),
          systemCurrency: String(compRow.system_currency),
          defaultUsdRate,
          fiscalMode: getActiveFiscalMode(),
        },
        customers,
        items,
        flows,
        outboxEvents,
        kanbanCards,
        counts: {
          accounts: Number(coaCnt.rows[0]?.cnt ?? 0),
          journalEntries: Number(jeCnt.rows[0]?.cnt ?? 0),
          invoicesPosted: flows.filter((f) => f.invoiceNumber !== null).length,
          flowsCount: flows.length,
        },
      };
    });
  }

  private mapFlowRow(r: Record<string, unknown>): O2cFlowDto {
    const cur: 'PYG' | 'USD' = String(r.currency_code) === 'USD' ? 'USD' : 'PYG';
    const fcDec = cur === 'USD' ? 2 : 0;
    return {
      flowId: Number(r.flow_id),
      flowCode: String(r.flow_code),
      bpId: Number(r.bp_id),
      bpCode: String(r.bp_code),
      bpName: String(r.bp_name),
      bpDocType: String(r.bp_doc_type) === 'CI' ? 'CI' : 'RUC',
      bpTaxId: String(r.bp_tax_id),
      currencyCode: cur,
      exchangeRate: ErpDecimal.from(String(r.exchange_rate ?? '7550')).toFixed(2),
      currentStage: String(r.current_stage) as O2cStage,
      quotationNumber: r.quotation_number ? String(r.quotation_number) : null,
      quotationDate: r.quotation_date ? isoDate(r.quotation_date) : null,
      orderNumber: r.order_number ? String(r.order_number) : null,
      orderDate: r.order_date ? isoDate(r.order_date) : null,
      deliveryNumber: r.delivery_number ? String(r.delivery_number) : null,
      deliveryDate: r.delivery_date ? isoDate(r.delivery_date) : null,
      deliveryJeTransId: r.delivery_je_trans_id ? Number(r.delivery_je_trans_id) : null,
      invoiceNumber: r.invoice_number ? String(r.invoice_number) : null,
      invoiceDate: r.invoice_date ? isoDate(r.invoice_date) : null,
      invoiceId: r.invoice_id ? Number(r.invoice_id) : null,
      invoiceJeTransId: r.invoice_je_trans_id ? Number(r.invoice_je_trans_id) : null,
      timbradoNumber: r.timbrado_number ? String(r.timbrado_number) : null,
      cdc44: r.cdc_44 ? String(r.cdc_44) : null,
      qrPayload: r.qr_payload ? String(r.qr_payload) : null,
      xmlDe: r.xml_de ? String(r.xml_de) : null,
      fiscalMode: String(r.fiscal_mode ?? getActiveFiscalMode()),
      fiscalStatus: String(r.fiscal_status ?? 'PENDING'),
      paymentNumber: r.payment_number ? String(r.payment_number) : null,
      paymentDate: r.payment_date ? isoDate(r.payment_date) : null,
      paymentMethod: r.payment_method ? String(r.payment_method) : null,
      paymentAccountCode: r.payment_account_code ? String(r.payment_account_code) : null,
      paymentJeTransId: r.payment_je_trans_id ? Number(r.payment_je_trans_id) : null,
      paidAmountLc: ErpDecimal.from(String(r.paid_amount_lc ?? 0)).toFixed(0),
      paidAmountFc: ErpDecimal.from(String(r.paid_amount_fc ?? 0)).toFixed(fcDec),
      gravado10Lc: ErpDecimal.from(String(r.gravado_10_lc ?? 0)).toFixed(0),
      iva10Lc: ErpDecimal.from(String(r.iva_10_lc ?? 0)).toFixed(0),
      gravado5Lc: ErpDecimal.from(String(r.gravado_5_lc ?? 0)).toFixed(0),
      iva5Lc: ErpDecimal.from(String(r.iva_5_lc ?? 0)).toFixed(0),
      exentoLc: ErpDecimal.from(String(r.exento_lc ?? 0)).toFixed(0),
      totalLc: ErpDecimal.from(String(r.total_lc ?? 0)).toFixed(0),
      totalFc: ErpDecimal.from(String(r.total_fc ?? 0)).toFixed(fcDec),
      totalSc: ErpDecimal.from(String(r.total_sc ?? 0)).toFixed(2),
      cogsTotalLc: ErpDecimal.from(String(r.cogs_total_lc ?? 0)).toFixed(0),
      lines: Array.isArray(r.lines_json) ? (r.lines_json as O2cLineDto[]) : [],
      remarks: r.remarks ? String(r.remarks) : null,
    };
  }

  private async getFlowByIdInTx(
    client: PoolClient,
    companyId: number,
    flowId: number
  ): Promise<O2cFlowDto> {
    const res = await client.query(
      `SELECT * FROM demo_o2c_flows WHERE company_id = $1 AND flow_id = $2`,
      [companyId, flowId]
    );
    if (!res.rows.length) {
      throw new Mod02ApiError(404, 'O2C_FLOW_NOT_FOUND', `Flujo O2C #${flowId} no encontrado.`);
    }
    return this.mapFlowRow(res.rows[0]);
  }

  // ==========================================================================
  // ALTAS RÁPIDAS: CLIENTE (VALIDACIÓN RUC MOD 11 / CI) Y ARTÍCULO CON IVA/COSTO
  // ==========================================================================

  async createCustomerQuick(
    ctx: Mod02Context,
    input: { bpCode: string; bpName: string; docType: 'RUC' | 'CI'; taxId: string }
  ): Promise<O2cCustomerDto> {
    const bpCode = input.bpCode.trim().toUpperCase();
    const bpName = input.bpName.trim();
    const docType: 'RUC' | 'CI' = input.docType === 'CI' ? 'CI' : 'RUC';
    if (!bpCode || !bpName) {
      throw new Mod02ApiError(400, 'O2C_INVALID_CUSTOMER', 'Código y Razón Social son obligatorios.');
    }
    const taxCheck = validateParaguayTaxId(docType, input.taxId);
    if (!taxCheck.valid) {
      throw new Mod02ApiError(422, 'O2C_INVALID_PARAGUAY_TAX_ID', taxCheck.error ?? 'RUC/CI inválido.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ctrlRes = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.02.001' LIMIT 1`,
        [ctx.companyId]
      );
      const ctrlAcctId = ctrlRes.rows.length ? Number(ctrlRes.rows[0].account_id) : null;
      const storedName = `${bpName} (${docType} ${taxCheck.formatted})`;
      const res = await client.query(
        `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
         VALUES ($1, $2, $3, 'CUSTOMER', 'MULTI', $4)
         ON CONFLICT (company_id, bp_code) DO UPDATE
         SET bp_name = EXCLUDED.bp_name, control_account_id = EXCLUDED.control_account_id
         RETURNING bp_id, bp_code, balance_lc, balance_sc`,
        [ctx.companyId, bpCode, storedName, ctrlAcctId]
      );
      const r = res.rows[0];
      return {
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName,
        docType,
        taxId: taxCheck.formatted,
        currencyCode: 'MULTI',
        controlAcctCode: '1.1.02.001',
        balanceLc: ErpDecimal.from(r.balance_lc).toFixed(0),
        balanceSc: ErpDecimal.from(r.balance_sc).toFixed(2),
      };
    });
  }

  async createItemQuick(
    ctx: Mod02Context,
    input: {
      itemCode: string;
      name: string;
      unitMeasure?: string;
      unitPricePyg: string | number;
      avgCostPyg: string | number;
      qtyOnHand: string | number;
      taxRatePct: 10 | 5 | 0;
      dim1Code?: string;
    }
  ): Promise<O2cInventoryItemDto> {
    const itemCode = input.itemCode.trim().toUpperCase();
    const name = input.name.trim();
    if (!itemCode || !name) {
      throw new Mod02ApiError(400, 'O2C_INVALID_ITEM', 'Código y descripción son obligatorios.');
    }
    const pricePyg = ErpDecimal.from(input.unitPricePyg).round(0);
    const avgCost = ErpDecimal.from(input.avgCostPyg).round(0);
    const qty = ErpDecimal.from(input.qtyOnHand).round(2);
    if (pricePyg.lte(ErpDecimal.zero()) || avgCost.lt(ErpDecimal.zero()) || qty.lt(ErpDecimal.zero())) {
      throw new Mod02ApiError(400, 'O2C_INVALID_ITEM_NUMBERS', 'Precio, costo o stock inicial inválido.');
    }
    const priceUsd = pricePyg.div(ErpDecimal.from('7550'), 2);
    const taxRate: 10 | 5 | 0 = input.taxRatePct === 5 ? 5 : input.taxRatePct === 0 ? 0 : 10;
    const taxCode = taxRate === 10 ? 'IVA10' : taxRate === 5 ? 'IVA5' : 'EXENTO';
    const revAcct = taxRate === 0 ? '4.1.02.001' : '4.1.01.001';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure,
           unit_price_pyg, unit_price_usd, qty_on_hand, qty_committed,
           avg_cost_pyg, tax_rate_pct, revenue_account_code, tax_code, dim1_code
         ) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7::numeric, 0, $8::numeric, $9::numeric, $10, $11, $12)
         ON CONFLICT (company_id, item_code) DO UPDATE
         SET name = EXCLUDED.name,
             unit_price_pyg = EXCLUDED.unit_price_pyg,
             unit_price_usd = EXCLUDED.unit_price_usd,
             qty_on_hand = EXCLUDED.qty_on_hand,
             avg_cost_pyg = EXCLUDED.avg_cost_pyg,
             tax_rate_pct = EXCLUDED.tax_rate_pct,
             revenue_account_code = EXCLUDED.revenue_account_code,
             tax_code = EXCLUDED.tax_code,
             dim1_code = EXCLUDED.dim1_code
         RETURNING *`,
        [
          ctx.companyId,
          itemCode,
          name,
          (input.unitMeasure || 'UN').trim().toUpperCase(),
          pricePyg.toString(),
          priceUsd.toFixed(2),
          qty.toString(),
          avgCost.toString(),
          String(taxRate),
          revAcct,
          taxCode,
          (input.dim1Code || 'PROD').trim().toUpperCase(),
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
        qtyOnHand: ErpDecimal.from(r.qty_on_hand).round(2).toString(),
        qtyCommitted: ErpDecimal.from(r.qty_committed).round(2).toString(),
        qtyAvailable: ErpDecimal.from(r.qty_on_hand).sub(ErpDecimal.from(r.qty_committed)).round(2).toString(),
        avgCostPyg: ErpDecimal.from(r.avg_cost_pyg).toFixed(0),
        taxRatePct: taxRate,
        revenueAccountCode: String(r.revenue_account_code),
        taxCode: String(r.tax_code),
        dim1Code: r.dim1_code ? String(r.dim1_code) : null,
      };
    });
  }

  // ==========================================================================
  // PASO 1: OFERTA DE VENTAS (QUOTATION)
  // ==========================================================================

  async createQuotation(
    ctx: Mod02Context,
    input: {
      flowCode?: string;
      bpCode: string;
      currencyCode: 'PYG' | 'USD';
      exchangeRate?: string | number;
      postingDate?: string;
      remarks?: string;
      lines: Array<{ itemCode: string; quantity: string | number; unitPrice?: string | number }>;
    }
  ): Promise<O2cFlowDto> {
    if (!input.lines || input.lines.length === 0) {
      throw new Mod02ApiError(400, 'O2C_EMPTY_LINES', 'La oferta debe incluir al menos un artículo.');
    }

    const postingDate = (input.postingDate || '2026-11-20').slice(0, 10);
    const currencyCode: 'PYG' | 'USD' = input.currencyCode === 'USD' ? 'USD' : 'PYG';
    const exchangeRate = ErpDecimal.from(input.exchangeRate ?? '7550');
    if (exchangeRate.lte(ErpDecimal.zero())) {
      throw new Mod02ApiError(400, 'O2C_INVALID_RATE', 'Tipo de cambio inválido.');
    }

    await this.finance.setExchangeRate(ctx, 'USD', postingDate, exchangeRate.toString());

    const state = await this.getState(ctx);
    const customer = state.customers.find(
      (c) => c.bpCode.toUpperCase() === input.bpCode.trim().toUpperCase()
    );
    if (!customer) {
      throw new Mod02ApiError(404, 'O2C_CUSTOMER_NOT_FOUND', `Cliente '${input.bpCode}' no encontrado.`);
    }

    // Validar documento fiscal del cliente
    const taxCheck = validateParaguayTaxId(customer.docType, customer.taxId);
    if (!taxCheck.valid) {
      throw new Mod02ApiError(422, 'O2C_INVALID_TAX_ID', taxCheck.error ?? 'RUC/CI del cliente inválido.');
    }

    const fcDec = currencyCode === 'USD' ? 2 : 0;
    const computedLines: O2cLineDto[] = [];
    let gravado10Lc = ErpDecimal.zero();
    let iva10Lc = ErpDecimal.zero();
    let gravado5Lc = ErpDecimal.zero();
    let iva5Lc = ErpDecimal.zero();
    let exentoLc = ErpDecimal.zero();
    let totalFc = ErpDecimal.zero();
    let cogsTotalLc = ErpDecimal.zero();

    for (const raw of input.lines) {
      const item = state.items.find((it) => it.itemCode.toUpperCase() === raw.itemCode.trim().toUpperCase());
      if (!item) {
        throw new Mod02ApiError(404, 'O2C_ITEM_NOT_FOUND', `Artículo '${raw.itemCode}' no encontrado.`);
      }
      const qty = ErpDecimal.from(raw.quantity);
      if (qty.lte(ErpDecimal.zero())) {
        throw new Mod02ApiError(400, 'O2C_INVALID_QTY', 'La cantidad debe ser mayor a cero.');
      }

      const defaultUnit =
        currencyCode === 'USD' ? ErpDecimal.from(item.unitPriceUsd) : ErpDecimal.from(item.unitPricePyg);
      const unitPriceFc =
        raw.unitPrice !== undefined && String(raw.unitPrice).trim() !== ''
          ? ErpDecimal.from(raw.unitPrice)
          : defaultUnit;
      const unitPriceLc =
        currencyCode === 'USD' ? unitPriceFc.mul(exchangeRate, 0) : unitPriceFc.round(0);

      const subFc = qty.mul(unitPriceFc, fcDec);
      const rateDec = ErpDecimal.from(item.taxRatePct).div(ErpDecimal.from('100'), 4);
      const taxFc = subFc.mul(rateDec, fcDec);
      const totFc = subFc.add(taxFc);

      const subLc = currencyCode === 'USD' ? subFc.mul(exchangeRate, 0) : subFc.round(0);
      const taxLc = currencyCode === 'USD' ? taxFc.mul(exchangeRate, 0) : taxFc.round(0);
      const totLc = subLc.add(taxLc);

      const lineCogsLc = qty.mul(ErpDecimal.from(item.avgCostPyg), 0);
      cogsTotalLc = cogsTotalLc.add(lineCogsLc);
      totalFc = totalFc.add(totFc);

      if (item.taxRatePct === 10) {
        gravado10Lc = gravado10Lc.add(subLc);
        iva10Lc = iva10Lc.add(taxLc);
      } else if (item.taxRatePct === 5) {
        gravado5Lc = gravado5Lc.add(subLc);
        iva5Lc = iva5Lc.add(taxLc);
      } else {
        exentoLc = exentoLc.add(subLc);
      }

      computedLines.push({
        itemCode: item.itemCode,
        itemName: item.name,
        unitMeasure: item.unitMeasure,
        quantity: qty.toString(),
        unitPriceFc: unitPriceFc.toFixed(fcDec),
        unitPriceLc: unitPriceLc.toFixed(0),
        avgCostPyg: item.avgCostPyg,
        taxRatePct: item.taxRatePct,
        lineSubtotalFc: subFc.toFixed(fcDec),
        lineTaxFc: taxFc.toFixed(fcDec),
        lineTotalFc: totFc.toFixed(fcDec),
        lineSubtotalLc: subLc.toFixed(0),
        lineTaxLc: taxLc.toFixed(0),
        lineTotalLc: totLc.toFixed(0),
        cogsTotalLc: lineCogsLc.toFixed(0),
        revenueAccountCode: item.revenueAccountCode,
        dim1Code: item.dim1Code ?? 'COM',
      });
    }

    const totalLc = gravado10Lc.add(iva10Lc).add(gravado5Lc).add(iva5Lc).add(exentoLc);
    const totalSc =
      currencyCode === 'USD' ? totalFc.round(2) : totalLc.div(exchangeRate, 2);

    const nextSeq = state.flows.length + 1;
    const flowCode = (input.flowCode ?? `O2C-2026-${String(nextSeq).padStart(4, '0')}`).trim();
    const quotationNumber = `OF-${String(1000 + nextSeq)}`;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO demo_o2c_flows (
           company_id, flow_code, bp_id, bp_code, bp_name, bp_doc_type, bp_tax_id,
           currency_code, exchange_rate, current_stage,
           quotation_number, quotation_date,
           gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc,
           total_lc, total_fc, total_sc, cogs_total_lc, lines_json, remarks
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8::erp_currency, $9::numeric, 'QUOTATION',
           $10, $11::date,
           $12::numeric, $13::numeric, $14::numeric, $15::numeric, $16::numeric,
           $17::numeric, $18::numeric, $19::numeric, $20::numeric, $21::jsonb, $22
         ) RETURNING *`,
        [
          ctx.companyId,
          flowCode,
          customer.bpId,
          customer.bpCode,
          customer.bpName,
          customer.docType,
          customer.taxId,
          currencyCode,
          exchangeRate.toFixed(2),
          quotationNumber,
          postingDate,
          gravado10Lc.toFixed(0),
          iva10Lc.toFixed(0),
          gravado5Lc.toFixed(0),
          iva5Lc.toFixed(0),
          exentoLc.toFixed(0),
          totalLc.toFixed(0),
          totalFc.toFixed(fcDec),
          totalSc.toFixed(2),
          cogsTotalLc.toFixed(0),
          JSON.stringify(computedLines),
          input.remarks ?? 'Oferta comercial B2B Paraguay',
        ]
      );
      return this.mapFlowRow(res.rows[0]);
    });
  }

  // ==========================================================================
  // PASO 2: PEDIDO DE CLIENTE (COMPROMETE STOCK + CREA TARJETA KANBAN LOGÍSTICA)
  // ==========================================================================

  async convertToOrder(ctx: Mod02Context, flowId: number, orderDate?: string): Promise<O2cFlowDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const flow = await this.getFlowByIdInTx(client, ctx.companyId, flowId);
      if (flow.currentStage !== 'QUOTATION') {
        throw new Mod02ApiError(
          409,
          'O2C_INVALID_TRANSITION',
          `El flujo ${flow.flowCode} está en ${flow.currentStage}; solo puede pasar a Pedido desde Oferta.`
        );
      }

      // Verificar disponibilidad y comprometer stock
      for (const line of flow.lines) {
        const itRes = await client.query(
          `SELECT qty_on_hand, qty_committed FROM demo_items
           WHERE company_id = $1 AND item_code = $2 FOR UPDATE`,
          [ctx.companyId, line.itemCode]
        );
        if (!itRes.rows.length) {
          throw new Mod02ApiError(404, 'O2C_ITEM_NOT_FOUND', `Artículo '${line.itemCode}' no encontrado.`);
        }
        const onHand = ErpDecimal.from(itRes.rows[0].qty_on_hand);
        const committed = ErpDecimal.from(itRes.rows[0].qty_committed);
        const available = onHand.sub(committed);
        const reqQty = ErpDecimal.from(line.quantity);
        if (available.lt(reqQty)) {
          throw new Mod02ApiError(
            422,
            'O2C_INSUFFICIENT_STOCK',
            `Stock disponible insuficiente para ${line.itemCode}: disponible=${available.toString()}, requerido=${reqQty.toString()}.`
          );
        }
        await client.query(
          `UPDATE demo_items
           SET qty_committed = qty_committed + $3::numeric
           WHERE company_id = $1 AND item_code = $2`,
          [ctx.companyId, line.itemCode, reqQty.toString()]
        );
      }

      const dateIso = (orderDate || flow.quotationDate || '2026-11-20').slice(0, 10);
      const orderNumber = `PED-${flow.flowCode.replace('O2C-2026-', '')}`;

      const upd = await client.query(
        `UPDATE demo_o2c_flows
         SET current_stage = 'ORDER', order_number = $3, order_date = $4::date, updated_at = NOW()
         WHERE company_id = $1 AND flow_id = $2
         RETURNING *`,
        [ctx.companyId, flowId, orderNumber, dateIso]
      );
      const updated = this.mapFlowRow(upd.rows[0]);

      // Puente Outbox -> Tarjeta Kanban en rol Logística (Por hacer)
      await this.emitOutboxAndSyncKanbanInTx(client, ctx.companyId, updated, {
        topic: 'sales.order.confirmed',
        targetRole: 'LOGISTICA',
        kanbanColumn: 'PENDIENTE',
        title: `Preparar despacho ${orderNumber} · ${updated.bpName}`,
        description: `Pedido confirmado desde Oferta ${updated.quotationNumber}. Reservar mercadería y preparar Nota de Remisión.`,
        referenceDoc: orderNumber,
      });

      return updated;
    });
  }

  // ==========================================================================
  // PASO 3: ENTREGA / REMISIÓN (DESCUENTA STOCK + ASIENTO COGS CUADRADO)
  // ==========================================================================

  private buildDeliveryJournalInput(flow: O2cFlowDto, postingDate: string): CreateJournalEntryInput {
    const cogsLc = ErpDecimal.from(flow.cogsTotalLc);
    const rate = ErpDecimal.from(flow.exchangeRate);
    const cogsSc = cogsLc.div(rate, 2);
    const dim1 = flow.lines[0]?.dim1Code ?? 'PROD';

    return {
      postingDate,
      dueDate: postingDate,
      transType: 15, // ObjType 15 = Entrega / Remisión
      ref1: flow.deliveryNumber ?? `REM-${flow.flowCode}`,
      ref2: flow.bpCode,
      memo: `Entrega / Remisión ${flow.flowCode} — Costo de Ventas (CPP)`,
      lines: [
        {
          accountCode: '5.1.01.001',
          debitLC: cogsLc.toFixed(0),
          creditLC: '0',
          debitSC: cogsSc.toFixed(2),
          creditSC: '0',
          dim1Code: dim1,
          lineMemo: `Costo de Mercaderías Vendidas — ${flow.bpName}`,
        },
        {
          accountCode: '1.1.04.001',
          debitLC: '0',
          creditLC: cogsLc.toFixed(0),
          debitSC: '0',
          creditSC: cogsSc.toFixed(2),
          lineMemo: `Salida Inventario Promedio — ${flow.lines.map((l) => `${l.itemCode} x${l.quantity}`).join(', ')}`,
        },
      ],
    };
  }

  async simulateStepJournal(
    ctx: Mod02Context,
    flowId: number,
    step: 'DELIVERY' | 'INVOICE' | 'PAID',
    paymentInput?: { paymentDate?: string; paymentMethod?: string }
  ): Promise<O2cJournalSimulationResult> {
    const flow = await withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.getFlowByIdInTx(client, ctx.companyId, flowId)
    );

    let jeInput: CreateJournalEntryInput;
    let title = '';
    if (step === 'DELIVERY') {
      const dDate = flow.orderDate || flow.quotationDate || '2026-11-20';
      jeInput = this.buildDeliveryJournalInput(flow, dDate);
      title = `Asiento de Entrega (Costo de Ventas) — ${flow.flowCode}`;
    } else if (step === 'INVOICE') {
      const iDate = flow.deliveryDate || flow.orderDate || '2026-11-20';
      const invNum = flow.invoiceNumber || `001-001-${String(4600 + flow.flowId).padStart(7, '0')}`;
      jeInput = this.buildInvoiceJournalInput(flow, invNum, iDate);
      title = `Asiento de Factura de Clientes (${flow.currencyCode}) — ${invNum}`;
    } else {
      const pDate = paymentInput?.paymentDate || flow.invoiceDate || '2026-11-20';
      jeInput = this.buildPaymentJournalInput(flow, pDate, paymentInput?.paymentMethod);
      title = `Asiento de Pago Recibido (${flow.currencyCode}) — ${flow.invoiceNumber ?? flow.flowCode}`;
    }

    const sim = await this.finance.simulateJournalEntry(ctx, jeInput);
    return {
      step,
      title,
      postingDate: jeInput.postingDate,
      dueDate: jeInput.dueDate ?? jeInput.postingDate,
      memo: jeInput.memo ?? '',
      isBalanced: sim.valid,
      totalDebitLc: ErpDecimal.from(sim.totalDebitLc).toFixed(0),
      totalCreditLc: ErpDecimal.from(sim.totalCreditLc).toFixed(0),
      totalDebitSc: ErpDecimal.from(sim.totalDebitSc).toFixed(2),
      totalCreditSc: ErpDecimal.from(sim.totalCreditSc).toFixed(2),
      lines: sim.lines.map((l, idx) => ({
        lineId: idx + 1,
        accountCode: l.accountCode,
        accountName: l.accountName,
        bpCode: jeInput.lines[idx]?.bpId ? flow.bpCode : undefined,
        debitLc: ErpDecimal.from(l.debitLc).toFixed(0),
        creditLc: ErpDecimal.from(l.creditLc).toFixed(0),
        debitSc: ErpDecimal.from(l.debitSc).toFixed(2),
        creditSc: ErpDecimal.from(l.creditSc).toFixed(2),
        fcCurrency: l.fcCurrency ?? undefined,
        debitFc: l.fcCurrency ? ErpDecimal.from(l.debitFc).toFixed(2) : undefined,
        creditFc: l.fcCurrency ? ErpDecimal.from(l.creditFc).toFixed(2) : undefined,
        memo: l.lineMemo,
      })),
    };
  }

  async createDelivery(ctx: Mod02Context, flowId: number, deliveryDate?: string): Promise<O2cFlowDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const flowSnapshot = await this.getFlowByIdInTx(client, ctx.companyId, flowId);
      if (flowSnapshot.currentStage !== 'ORDER') {
        throw new Mod02ApiError(
          409,
          'O2C_INVALID_TRANSITION',
          `El flujo ${flowSnapshot.flowCode} está en ${flowSnapshot.currentStage}; requiere Pedido confirmado para registrar Entrega.`
        );
      }

      const dateIso = (deliveryDate || flowSnapshot.orderDate || '2026-11-20').slice(0, 10);
      await client.query(
        `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate)
         VALUES ($1, $2::DATE, 'USD'::erp_currency, $3)
         ON CONFLICT (company_id, rate_date, currency_code) DO UPDATE SET rate = EXCLUDED.rate`,
        [ctx.companyId, dateIso, ErpDecimal.from(flowSnapshot.exchangeRate, 8).toFixed(8)]
      );

      const deliveryNumber = `REM-${flowSnapshot.flowCode.replace('O2C-2026-', '')}`;
      const jeInput = this.buildDeliveryJournalInput(
        { ...flowSnapshot, deliveryNumber },
        dateIso
      );
      const postedJe = await this.finance.postJournalEntryInTx(client, ctx, jeInput);

      for (const line of flowSnapshot.lines) {
        const qty = ErpDecimal.from(line.quantity);
        await client.query(
          `UPDATE demo_items
           SET qty_on_hand = GREATEST(0, qty_on_hand - $3::numeric),
               qty_committed = GREATEST(0, qty_committed - $3::numeric)
           WHERE company_id = $1 AND item_code = $2`,
          [ctx.companyId, line.itemCode, qty.toString()]
        );
      }

      const upd = await client.query(
        `UPDATE demo_o2c_flows
         SET current_stage = 'DELIVERY',
             delivery_number = $3,
             delivery_date = $4::date,
             delivery_je_trans_id = $5,
             updated_at = NOW()
         WHERE company_id = $1 AND flow_id = $2
         RETURNING *`,
        [ctx.companyId, flowId, deliveryNumber, dateIso, postedJe.transId]
      );
      const updated = this.mapFlowRow(upd.rows[0]);

      await this.emitOutboxAndSyncKanbanInTx(client, ctx.companyId, updated, {
        topic: 'sales.delivery.posted',
        targetRole: 'LOGISTICA',
        kanbanColumn: 'EN_PROGRESO',
        title: `Entrega en ruta ${deliveryNumber} · ${updated.bpName}`,
        description: `Mercadería despachada (${updated.lines.map((l) => `${l.itemCode} x${l.quantity}`).join(', ')}). Asiento COGS JDT-${postedJe.transId}. Listo para emitir Factura.`,
        referenceDoc: deliveryNumber,
      });

      return updated;
    });
  }

  // ==========================================================================
  // PASO 4: FACTURA DE CLIENTES (SIFEN DE + KUDE + XML + ASIENTO IVA 10%/5%)
  // ==========================================================================

  private buildInvoiceJournalInput(
    flow: O2cFlowDto,
    invoiceNumber: string,
    postingDate: string
  ): CreateJournalEntryInput {
    const rate = ErpDecimal.from(flow.exchangeRate);
    const isUsd = flow.currencyCode === 'USD';
    const creditLines: CreateJournalEntryInput['lines'] = [];
    let sumCreditSc = ErpDecimal.zero(2);

    // Ingresos por línea
    for (const l of flow.lines) {
      const creditSc = isUsd
        ? ErpDecimal.from(l.lineSubtotalFc, 2)
        : ErpDecimal.from(l.lineSubtotalLc).div(rate, 2);
      sumCreditSc = sumCreditSc.add(creditSc);

      creditLines.push({
        accountCode: l.revenueAccountCode,
        ...(isUsd ? { fcCurrency: 'USD', debitFC: '0', creditFC: l.lineSubtotalFc } : {}),
        debitLC: '0',
        creditLC: l.lineSubtotalLc,
        debitSC: '0',
        creditSC: creditSc.toFixed(2),
        dim1Code: l.dim1Code,
        lineMemo: `Venta ${l.itemCode} (IVA ${l.taxRatePct}%)`,
      });
    }

    // IVA Débito Fiscal 10% (2.1.05.001)
    const iva10Lc = ErpDecimal.from(flow.iva10Lc);
    if (iva10Lc.gt(ErpDecimal.zero())) {
      const iva10Fc = isUsd ? iva10Lc.div(rate, 2) : ErpDecimal.zero(2);
      const iva10Sc = isUsd ? iva10Fc : iva10Lc.div(rate, 2);
      sumCreditSc = sumCreditSc.add(iva10Sc);
      creditLines.push({
        accountCode: '2.1.05.001',
        ...(isUsd ? { fcCurrency: 'USD', debitFC: '0', creditFC: iva10Fc.toFixed(2) } : {}),
        debitLC: '0',
        creditLC: iva10Lc.toFixed(0),
        debitSC: '0',
        creditSC: iva10Sc.toFixed(2),
        lineMemo: 'IVA Débito Fiscal 10% Paraguay',
      });
    }

    // IVA Débito Fiscal 5% (2.1.05.002)
    const iva5Lc = ErpDecimal.from(flow.iva5Lc);
    if (iva5Lc.gt(ErpDecimal.zero())) {
      const iva5Fc = isUsd ? iva5Lc.div(rate, 2) : ErpDecimal.zero(2);
      const iva5Sc = isUsd ? iva5Fc : iva5Lc.div(rate, 2);
      sumCreditSc = sumCreditSc.add(iva5Sc);
      creditLines.push({
        accountCode: '2.1.05.002',
        ...(isUsd ? { fcCurrency: 'USD', debitFC: '0', creditFC: iva5Fc.toFixed(2) } : {}),
        debitLC: '0',
        creditLC: iva5Lc.toFixed(0),
        debitSC: '0',
        creditSC: iva5Sc.toFixed(2),
        lineMemo: 'IVA Débito Fiscal 5% Paraguay',
      });
    }

    // Recalcular total FC exacto para cuadre USD si hubo redondeos
    const debitLine: CreateJournalEntryInput['lines'][number] = {
      accountCode: '1.1.02.001',
      bpId: flow.bpId,
      ...(isUsd ? { fcCurrency: 'USD', debitFC: sumCreditSc.toFixed(2), creditFC: '0' } : {}),
      debitLC: flow.totalLc,
      creditLC: '0',
      debitSC: sumCreditSc.toFixed(2),
      creditSC: '0',
      lineMemo: `Deudor Factura ${invoiceNumber} (${flow.bpDocType} ${flow.bpTaxId})`,
    };

    return {
      postingDate,
      dueDate: postingDate,
      transType: 13,
      ref1: invoiceNumber,
      ref2: flow.bpCode,
      memo: `Factura Electrónica ${invoiceNumber} — ${flow.bpName} (${flow.currencyCode})`,
      lines: [debitLine, ...creditLines],
    };
  }

  async createInvoice(ctx: Mod02Context, flowId: number, invoiceDate?: string): Promise<O2cFlowDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const flowSnapshot = await this.getFlowByIdInTx(client, ctx.companyId, flowId);
      if (flowSnapshot.currentStage !== 'DELIVERY') {
        throw new Mod02ApiError(
          409,
          'O2C_INVALID_TRANSITION',
          `El flujo ${flowSnapshot.flowCode} está en ${flowSnapshot.currentStage}; primero debe registrar Entrega.`
        );
      }

      const taxCheck = validateParaguayTaxId(flowSnapshot.bpDocType, flowSnapshot.bpTaxId);
      if (!taxCheck.valid) {
        throw new Mod02ApiError(422, 'O2C_INVALID_PARAGUAY_TAX_ID', taxCheck.error ?? 'RUC/CI inválido.');
      }

      const dateIso = (invoiceDate || flowSnapshot.deliveryDate || '2026-11-20').slice(0, 10);
      await client.query(
        `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate)
         VALUES ($1, $2::DATE, 'USD'::erp_currency, $3)
         ON CONFLICT (company_id, rate_date, currency_code) DO UPDATE SET rate = EXCLUDED.rate`,
        [ctx.companyId, dateIso, ErpDecimal.from(flowSnapshot.exchangeRate, 8).toFixed(8)]
      );

      const invoiceNumber = `001-001-${String(4600 + flowSnapshot.flowId).padStart(7, '0')}`;
      const jeInput = this.buildInvoiceJournalInput(flowSnapshot, invoiceNumber, dateIso);
      const postedJe = await this.finance.postJournalEntryInTx(client, ctx, jeInput);

      // Generar DE SIFEN Paraguay (CDC 44, QR, XML v150)
      const deArtifacts = generateParaguayDeArtifacts({
        invoiceNumber,
        postingDate: dateIso,
        recipientDocType: flowSnapshot.bpDocType,
        recipientTaxId: flowSnapshot.bpTaxId,
        recipientName: flowSnapshot.bpName,
        currencyCode: flowSnapshot.currencyCode,
        exchangeRate: flowSnapshot.exchangeRate,
        gravado10Lc: flowSnapshot.gravado10Lc,
        iva10Lc: flowSnapshot.iva10Lc,
        gravado5Lc: flowSnapshot.gravado5Lc,
        iva5Lc: flowSnapshot.iva5Lc,
        exentoLc: flowSnapshot.exentoLc,
        totalLc: flowSnapshot.totalLc,
        totalFc: flowSnapshot.totalFc,
        lines: flowSnapshot.lines.map((l) => ({
          itemCode: l.itemCode,
          itemName: l.itemName,
          quantity: l.quantity,
          unitPriceLc: l.unitPriceLc,
          taxRatePct: l.taxRatePct,
          gravadoLc: l.taxRatePct === 0 ? '0' : l.lineSubtotalLc,
          ivaLc: l.lineTaxLc,
          exentoLc: l.taxRatePct === 0 ? l.lineSubtotalLc : '0',
          totalLc: l.lineTotalLc,
        })),
      });

      const subLc = ErpDecimal.from(flowSnapshot.gravado10Lc)
        .add(ErpDecimal.from(flowSnapshot.gravado5Lc))
        .add(ErpDecimal.from(flowSnapshot.exentoLc));
      const taxLc = ErpDecimal.from(flowSnapshot.iva10Lc).add(ErpDecimal.from(flowSnapshot.iva5Lc));
      const rate = ErpDecimal.from(flowSnapshot.exchangeRate);
      const isUsd = flowSnapshot.currencyCode === 'USD';
      const subFc = isUsd ? subLc.div(rate, 2).toFixed(2) : subLc.toFixed(0);
      const taxFc = isUsd ? taxLc.div(rate, 2).toFixed(2) : taxLc.toFixed(0);

      const invRes = await client.query(
        `INSERT INTO demo_sales_invoices (
           company_id, invoice_number, posting_date, due_date,
           bp_id, bp_code, bp_name, bp_tax_id,
           currency_code, exchange_rate,
           subtotal_fc, tax_fc, total_fc,
           subtotal_lc, tax_lc, total_lc, total_sc,
           journal_trans_id, journal_number, status, remarks, lines_json
         ) VALUES (
           $1, $2, $3::date, $3::date,
           $4, $5, $6, $7,
           $8::erp_currency, $9::numeric,
           $10::numeric, $11::numeric, $12::numeric,
           $13::numeric, $14::numeric, $15::numeric, $16::numeric,
           $17::bigint, $17::integer, 'POSTED', $18, $19::jsonb
         )
         ON CONFLICT (company_id, invoice_number) DO UPDATE
         SET journal_trans_id = EXCLUDED.journal_trans_id, total_lc = EXCLUDED.total_lc
         RETURNING invoice_id`,
        [
          ctx.companyId,
          invoiceNumber,
          dateIso,
          flowSnapshot.bpId,
          flowSnapshot.bpCode,
          flowSnapshot.bpName,
          flowSnapshot.bpTaxId,
          flowSnapshot.currencyCode,
          flowSnapshot.exchangeRate,
          subFc,
          taxFc,
          flowSnapshot.totalFc,
          subLc.toFixed(0),
          taxLc.toFixed(0),
          flowSnapshot.totalLc,
          flowSnapshot.totalSc,
          postedJe.transId,
          `Factura Electrónica O2C ${flowSnapshot.flowCode}`,
          JSON.stringify(flowSnapshot.lines),
        ]
      );
      const invoiceId = Number(invRes.rows[0].invoice_id);

      const upd = await client.query(
        `UPDATE demo_o2c_flows
         SET current_stage = 'INVOICE',
             invoice_number = $3,
             invoice_date = $4::date,
             invoice_id = $5,
             invoice_je_trans_id = $6,
             timbrado_number = $7,
             cdc_44 = $8,
             qr_payload = $9,
             xml_de = $10,
             fiscal_mode = $11,
             fiscal_status = $12,
             updated_at = NOW()
         WHERE company_id = $1 AND flow_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          flowId,
          invoiceNumber,
          dateIso,
          invoiceId,
          postedJe.transId,
          deArtifacts.timbradoNumber,
          deArtifacts.cdc44,
          deArtifacts.qrPayload,
          deArtifacts.xmlDe,
          deArtifacts.fiscalMode,
          deArtifacts.fiscalStatus,
        ]
      );
      const updated = this.mapFlowRow(upd.rows[0]);

      await this.emitOutboxAndSyncKanbanInTx(client, ctx.companyId, updated, {
        topic: 'sales.invoice.emitted',
        targetRole: 'FACTURACION_COBRANZAS',
        kanbanColumn: 'EN_PROGRESO',
        title: `Gestionar cobro ${invoiceNumber} · ${updated.bpName}`,
        description: `KuDE y XML DE emitidos (CDC ${deArtifacts.cdc44.slice(0, 14)}...). Asiento JDT-${postedJe.transId}. Pendiente cobro en Tesorería.`,
        referenceDoc: invoiceNumber,
      });

      return updated;
    });
  }

  // ==========================================================================
  // PASO 5: PAGO RECIBIDO (BANCO VS CLIENTE + CIERRE TARJETA KANBAN)
  // ==========================================================================

  private buildPaymentJournalInput(
    flow: O2cFlowDto,
    postingDate: string,
    paymentMethod = 'TRANSFERENCIA_SIPAP'
  ): CreateJournalEntryInput {
    const isUsd = flow.currencyCode === 'USD';
    const bankAccountCode = isUsd ? '1.1.01.002' : '1.1.01.001';
    const rate = ErpDecimal.from(flow.exchangeRate);
    const scAmount = isUsd
      ? ErpDecimal.from(flow.totalFc, 2).toFixed(2)
      : ErpDecimal.from(flow.totalLc).div(rate, 2).toFixed(2);

    return {
      postingDate,
      dueDate: postingDate,
      transType: 24, // ObjType 24 = Pago Recibido
      ref1: flow.paymentNumber ?? `REC-${flow.flowCode}`,
      ref2: flow.bpCode,
      memo: `Cobro Factura ${flow.invoiceNumber ?? flow.flowCode} (${paymentMethod}) — ${flow.bpName}`,
      lines: [
        {
          accountCode: bankAccountCode,
          ...(isUsd ? { fcCurrency: 'USD', debitFC: flow.totalFc, creditFC: '0' } : {}),
          debitLC: flow.totalLc,
          creditLC: '0',
          debitSC: scAmount,
          creditSC: '0',
          lineMemo: `Ingreso Bancario ${bankAccountCode} — ${paymentMethod}`,
        },
        {
          accountCode: '1.1.02.001',
          bpId: flow.bpId,
          ...(isUsd ? { fcCurrency: 'USD', debitFC: '0', creditFC: flow.totalFc } : {}),
          debitLC: '0',
          creditLC: flow.totalLc,
          debitSC: '0',
          creditSC: scAmount,
          lineMemo: `Cancelación Deudor ${flow.invoiceNumber ?? flow.flowCode}`,
        },
      ],
    };
  }

  async recordPayment(
    ctx: Mod02Context,
    flowId: number,
    input?: { paymentDate?: string; paymentMethod?: string }
  ): Promise<O2cFlowDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const flowSnapshot = await this.getFlowByIdInTx(client, ctx.companyId, flowId);
      if (flowSnapshot.currentStage !== 'INVOICE') {
        throw new Mod02ApiError(
          409,
          'O2C_INVALID_TRANSITION',
          `El flujo ${flowSnapshot.flowCode} está en ${flowSnapshot.currentStage}; primero debe emitir la Factura de clientes.`
        );
      }

      const dateIso = (input?.paymentDate || flowSnapshot.invoiceDate || '2026-11-20').slice(0, 10);
      const paymentMethod = (input?.paymentMethod || 'TRANSFERENCIA_SIPAP').trim().toUpperCase();
      const paymentNumber = `REC-${flowSnapshot.flowCode.replace('O2C-2026-', '')}`;
      const paymentAccountCode = flowSnapshot.currencyCode === 'USD' ? '1.1.01.002' : '1.1.01.001';

      await client.query(
        `INSERT INTO adm_exchange_rates (company_id, rate_date, currency_code, rate)
         VALUES ($1, $2::DATE, 'USD'::erp_currency, $3)
         ON CONFLICT (company_id, rate_date, currency_code) DO UPDATE SET rate = EXCLUDED.rate`,
        [ctx.companyId, dateIso, ErpDecimal.from(flowSnapshot.exchangeRate, 8).toFixed(8)]
      );

      const jeInput = this.buildPaymentJournalInput(
        { ...flowSnapshot, paymentNumber },
        dateIso,
        paymentMethod
      );
      const postedJe = await this.finance.postJournalEntryInTx(client, ctx, jeInput);

      const upd = await client.query(
        `UPDATE demo_o2c_flows
         SET current_stage = 'PAID',
             payment_number = $3,
             payment_date = $4::date,
             payment_method = $5,
             payment_account_code = $6,
             payment_je_trans_id = $7,
             paid_amount_lc = total_lc,
             paid_amount_fc = total_fc,
             updated_at = NOW()
         WHERE company_id = $1 AND flow_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          flowId,
          paymentNumber,
          dateIso,
          paymentMethod,
          paymentAccountCode,
          postedJe.transId,
        ]
      );
      const updated = this.mapFlowRow(upd.rows[0]);

      await this.emitOutboxAndSyncKanbanInTx(client, ctx.companyId, updated, {
        topic: 'banking.payment.received',
        targetRole: 'FACTURACION_COBRANZAS',
        kanbanColumn: 'COMPLETADA',
        title: `Ciclo cerrado ${paymentNumber} · ${updated.bpName}`,
        description: `Cobro recibido vía ${paymentMethod} en cuenta ${paymentAccountCode}. Asiento JDT-${postedJe.transId}. Ciclo O2C completado al 100%.`,
        referenceDoc: paymentNumber,
      });

      return updated;
    });
  }

  // ==========================================================================
  // PUENTE DE EVENTOS DESACOPLADO (OUTBOX + PROYECCIÓN KANBAN WORKSPACES)
  // ==========================================================================

  private async emitOutboxAndSyncKanbanInTx(
    client: PoolClient,
    companyId: number,
    flow: O2cFlowDto,
    meta: {
      topic: string;
      targetRole: 'LOGISTICA' | 'FACTURACION_COBRANZAS';
      kanbanColumn: KanbanColumn;
      title: string;
      description: string;
      referenceDoc: string;
    }
  ): Promise<void> {
    const amountDisplay =
      flow.currencyCode === 'USD'
        ? `USD ${Number(flow.totalFc).toLocaleString('en-US', { minimumFractionDigits: 2 })} (Gs. ${Number(flow.totalLc).toLocaleString('es-PY')})`
        : `Gs. ${Number(flow.totalLc).toLocaleString('es-PY')}`;

    const checklist = [
      { id: 'c1', texto: `Oferta ${flow.quotationNumber ?? '-'} aprobada`, completado: true },
      { id: 'c2', texto: `Pedido ${flow.orderNumber ?? '-'} con stock reservado`, completado: ['ORDER', 'DELIVERY', 'INVOICE', 'PAID'].includes(flow.currentStage) },
      { id: 'c3', texto: `Entrega ${flow.deliveryNumber ?? '-'} y asiento COGS`, completado: ['DELIVERY', 'INVOICE', 'PAID'].includes(flow.currentStage) },
      { id: 'c4', texto: `Factura KuDE ${flow.invoiceNumber ?? '-'} y XML DE`, completado: ['INVOICE', 'PAID'].includes(flow.currentStage) },
      { id: 'c5', texto: `Cobro ${flow.paymentNumber ?? '-'} conciliado en banco`, completado: flow.currentStage === 'PAID' },
    ];

    await client.query(
      `INSERT INTO demo_outbox_events (
         company_id, flow_id, topic, target_role, kanban_column, payload_json, status
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'DELIVERED')`,
      [
        companyId,
        flow.flowId,
        meta.topic,
        meta.targetRole,
        meta.kanbanColumn,
        JSON.stringify({
          flowCode: flow.flowCode,
          bpName: flow.bpName,
          referenceDoc: meta.referenceDoc,
          stage: flow.currentStage,
          amountDisplay,
        }),
      ]
    );

    await client.query(
      `INSERT INTO demo_ws_kanban_cards (
         company_id, flow_id, flow_code, title, description,
         assigned_role, kanban_column, stage, reference_doc, amount_display, checklist_json, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, NOW())
       ON CONFLICT (company_id, flow_id) DO UPDATE
       SET title = EXCLUDED.title,
           description = EXCLUDED.description,
           assigned_role = EXCLUDED.assigned_role,
           kanban_column = EXCLUDED.kanban_column,
           stage = EXCLUDED.stage,
           reference_doc = EXCLUDED.reference_doc,
           amount_display = EXCLUDED.amount_display,
           checklist_json = EXCLUDED.checklist_json,
           updated_at = NOW()`,
      [
        companyId,
        flow.flowId,
        flow.flowCode,
        meta.title,
        meta.description,
        meta.targetRole,
        meta.kanbanColumn,
        flow.currentStage,
        meta.referenceDoc,
        amountDisplay,
        JSON.stringify(checklist),
      ]
    );
  }

  async moveKanbanCard(
    ctx: Mod02Context,
    cardId: number,
    nextColumn: KanbanColumn
  ): Promise<WsKanbanCardDto> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `UPDATE demo_ws_kanban_cards
         SET kanban_column = $3, updated_at = NOW()
         WHERE company_id = $1 AND card_id = $2
         RETURNING *`,
        [ctx.companyId, cardId, nextColumn]
      );
      if (!res.rows.length) {
        throw new Mod02ApiError(404, 'KANBAN_CARD_NOT_FOUND', `Tarjeta Kanban #${cardId} no encontrada.`);
      }
      const r = res.rows[0];
      return {
        cardId: Number(r.card_id),
        flowId: Number(r.flow_id),
        flowCode: String(r.flow_code),
        title: String(r.title),
        description: String(r.description),
        assignedRole: String(r.assigned_role),
        kanbanColumn: String(r.kanban_column) as KanbanColumn,
        stage: String(r.stage) as O2cStage,
        referenceDoc: String(r.reference_doc),
        amountDisplay: String(r.amount_display),
        checklist: Array.isArray(r.checklist_json)
          ? (r.checklist_json as Array<{ id: string; texto: string; completado: boolean }>)
          : [],
        updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
      };
    });
  }

  // ==========================================================================
  // GENERACIÓN DE DOCUMENTOS DIGITALES DESCARGABLES (PDF, XML, RG 90)
  // ==========================================================================

  async generateDocumentDownload(
    ctx: Mod02Context,
    flowId: number,
    docType: ParaguayDocKind | 'XML'
  ): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    const flow = await withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.getFlowByIdInTx(client, ctx.companyId, flowId)
    );

    if (docType === 'XML') {
      if (!flow.xmlDe) {
        throw new Mod02ApiError(400, 'O2C_XML_NOT_READY', 'La Factura aún no fue emitida para generar XML DE.');
      }
      return {
        buffer: Buffer.from(flow.xmlDe, 'utf8'),
        contentType: 'application/xml; charset=utf-8',
        filename: `DE_${flow.invoiceNumber ?? flow.flowCode}_CDC_${flow.cdc44 ?? 'DEMO'}.xml`,
      };
    }

    let documentNumber = flow.quotationNumber ?? flow.flowCode;
    let documentDate = flow.quotationDate ?? '2026-11-20';
    let journalTransId: number | null = null;

    if (docType === 'ORDER') {
      documentNumber = flow.orderNumber ?? `PED-${flow.flowCode}`;
      documentDate = flow.orderDate ?? documentDate;
    } else if (docType === 'DELIVERY') {
      documentNumber = flow.deliveryNumber ?? `REM-${flow.flowCode}`;
      documentDate = flow.deliveryDate ?? documentDate;
      journalTransId = flow.deliveryJeTransId;
    } else if (docType === 'KUDE') {
      if (!flow.invoiceNumber) {
        throw new Mod02ApiError(400, 'O2C_KUDE_NOT_READY', 'Debe emitir la Factura de clientes para descargar KuDE.');
      }
      documentNumber = flow.invoiceNumber;
      documentDate = flow.invoiceDate ?? documentDate;
      journalTransId = flow.invoiceJeTransId;
    } else if (docType === 'RECEIPT') {
      if (!flow.paymentNumber) {
        throw new Mod02ApiError(400, 'O2C_RECEIPT_NOT_READY', 'Debe registrar el Pago recibido para descargar el Recibo.');
      }
      documentNumber = flow.paymentNumber;
      documentDate = flow.paymentDate ?? documentDate;
      journalTransId = flow.paymentJeTransId;
    }

    const pdfBuffer = buildParaguayDocumentPdf({
      kind: docType,
      flowCode: flow.flowCode,
      documentNumber,
      documentDate,
      bpCode: flow.bpCode,
      bpName: flow.bpName,
      bpDocType: flow.bpDocType,
      bpTaxId: flow.bpTaxId,
      currencyCode: flow.currencyCode,
      exchangeRate: flow.exchangeRate,
      gravado10Lc: flow.gravado10Lc,
      iva10Lc: flow.iva10Lc,
      gravado5Lc: flow.gravado5Lc,
      iva5Lc: flow.iva5Lc,
      exentoLc: flow.exentoLc,
      totalLc: flow.totalLc,
      totalFc: flow.totalFc,
      journalTransId,
      timbradoNumber: flow.timbradoNumber ?? DEMO_PY_ISSUER.timbradoNumber,
      cdc44: flow.cdc44,
      qrPayload: flow.qrPayload,
      fiscalMode: flow.fiscalMode,
      paymentMethod: flow.paymentMethod,
      paymentAccountCode: flow.paymentAccountCode,
      remarks: flow.remarks,
      lines: flow.lines,
    });

    return {
      buffer: pdfBuffer,
      contentType: 'application/pdf',
      filename: `${docType}_${documentNumber}.pdf`,
    };
  }

  async generateRg90Report(
    ctx: Mod02Context,
    format: 'CSV' | 'JSON'
  ): Promise<{ content: string; contentType: string; filename: string }> {
    const state = await this.getState(ctx);
    const invoicedRows: Rg90SourceRow[] = state.flows
      .filter((f) => Boolean(f.invoiceNumber && f.cdc44))
      .map((f) => ({
        flowCode: f.flowCode,
        invoiceNumber: f.invoiceNumber!,
        invoiceDate: f.invoiceDate!,
        timbradoNumber: f.timbradoNumber ?? DEMO_PY_ISSUER.timbradoNumber,
        bpDocType: f.bpDocType,
        bpTaxId: f.bpTaxId,
        bpName: f.bpName,
        currencyCode: f.currencyCode,
        exchangeRate: f.exchangeRate,
        gravado10Lc: f.gravado10Lc,
        iva10Lc: f.iva10Lc,
        gravado5Lc: f.gravado5Lc,
        iva5Lc: f.iva5Lc,
        exentoLc: f.exentoLc,
        totalLc: f.totalLc,
        totalFc: f.totalFc,
        cdc44: f.cdc44!,
        fiscalMode: f.fiscalMode,
        isPaid: f.currentStage === 'PAID',
      }));

    return buildRg90Export(invoicedRows, format);
  }
}

let sharedO2cDemoService: Mod02O2cDemoService | null = null;

export function getMod02O2cDemoService(): Mod02O2cDemoService {
  if (!sharedO2cDemoService) {
    sharedO2cDemoService = new Mod02O2cDemoService();
  }
  return sharedO2cDemoService;
}
