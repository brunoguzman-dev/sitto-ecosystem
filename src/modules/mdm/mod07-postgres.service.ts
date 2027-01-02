import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import {
  validateParaguayPartnerIdentity,
  validateTimbradoNumber,
  type PyCreditEnforcement,
  type PyPaymentConditionCode,
  type PyTaxDocType,
  type PyTaxpayerType,
} from '@/lib/paraguay-catalog-2026';
import {
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { syncMod09CatalogToOperationalInTx } from '@/modules/inventory/mod09-operational-sync';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  classifyAgingBucket,
  computeSimpleMoratoryInterestLc,
  diffCalendarDays,
  Mod07ApiError,
  type BlanketAgreementDto,
  type BlanketAgreementLineDto,
  type BlanketAgreementMethod,
  type BlanketAgreementScheduleDto,
  type BlanketAgreementScope,
  type BlanketAgreementStatus,
  type BlanketAgreementType,
  type BpAddressDto,
  type BpBalanceSummaryDto,
  type BpBankAccountDto,
  type BpCatalogNumberDto,
  type BpConsolidationType,
  type BpContactDto,
  type BpCreditEvaluationDto,
  type BpDunningLevelDto,
  type BpDunningRunDto,
  type BpDunningRunLineDto,
  type BpDunningTermDto,
  type BpEntityClass,
  type BpGroupDto,
  type BpMasterDto,
  type BpReconOpenItemDto,
  type BpType,
  type EffectiveDiscountRule,
  type HistoricalAgingReportDto,
  type HistoricalAgingRowDto,
} from './mod07-shared';

let mod07SchemaInitPromise: Promise<void> | null = null;

export class Mod07BpPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod07SchemaInitialized(): Promise<void> {
    if (!mod07SchemaInitPromise) {
      mod07SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT
             (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'bp_blanket_agreements'
              LIMIT 1) AS has_tbl,
             (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'bp_master' AND column_name = 'tax_doc_type'
              LIMIT 1) AS has_py_col`
        );
        if (chk.rows[0]?.has_tbl && chk.rows[0]?.has_py_col) return;
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod07_bp.sql',
          'tablas Socios de Negocio (Mod 07)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod07SchemaInitPromise = null;
        throw err;
      });
    }
    await mod07SchemaInitPromise;
  }

  private async ensureSalesSchemaForDunningIfPresent(): Promise<void> {
    const chk = await this.pool.query(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'sls_document_installments'
       LIMIT 1`
    );
    if (chk.rows.length > 0) return;
    const ddl = readBootstrapSqlOrThrow(
      'prisma/erp_mod05_sales.sql',
      'sls_document_installments (Mod 05)'
    );
    await this.pool.query(ddl);
  }

  async ensureCompanyBpBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod07SchemaInitialized();

    const coaCount = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.0.00.000'`,
        [ctx.companyId]
      );
      return Number(r.rows[0]?.cnt ?? 0);
    });
    if (coaCount === 0) {
      await this.finance.seedStandard8DrawerAccounts(ctx);
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const findParent = async (code: string): Promise<number | null> => {
        const r = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2 LIMIT 1`,
          [ctx.companyId, code]
        );
        return r.rows.length ? Number(r.rows[0].account_id) : null;
      };
      const pAssets = await findParent('1.0.00.000');
      const pLiab = await findParent('2.0.00.000');
      const pRev = await findParent('4.0.00.000');
      const requiredAccounts: Array<{
        code: string;
        name: string;
        drawer: string;
        type: string;
        parentId: number | null;
        isControl?: boolean;
        controlBpType?: string | null;
      }> = [
        {
          code: '1.1.04.001',
          name: 'Inventario de Mercaderías',
          drawer: 'ASSETS',
          type: 'OTHER',
          parentId: pAssets,
        },
        {
          code: '1.1.04.099',
          name: 'Mercancías Enviadas No Facturadas (GSNI)',
          drawer: 'ASSETS',
          type: 'OTHER',
          parentId: pAssets,
        },
        {
          code: '2.1.04.001',
          name: 'Anticipos de Clientes',
          drawer: 'LIABILITIES',
          type: 'OTHER',
          parentId: pLiab,
        },
        {
          code: '2.1.04.002',
          name: 'IVA Débito Anticipos Clientes',
          drawer: 'LIABILITIES',
          type: 'OTHER',
          parentId: pLiab,
        },
        {
          code: '4.1.02.001',
          name: 'Devoluciones y Descuentos sobre Ventas',
          drawer: 'REVENUES',
          type: 'REVENUE',
          parentId: pRev,
        },
        {
          code: '4.2.02.001',
          name: 'Intereses Moratorios Ganados',
          drawer: 'REVENUES',
          type: 'REVENUE',
          parentId: pRev,
        },
        {
          code: '4.2.02.002',
          name: 'Ingresos por Cargos de Reclamación',
          drawer: 'REVENUES',
          type: 'REVENUE',
          parentId: pRev,
        },
      ];
      for (const a of requiredAccounts) {
        await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, drawer_code, account_type,
             parent_account_id, level_num, sort_order, is_postable, currency_code,
             is_control_account, control_bp_type, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 2, 100, TRUE, 'ALL', $8, $9, TRUE)
           ON CONFLICT (company_id, account_code) DO NOTHING`,
          [
            ctx.companyId,
            a.code,
            a.code,
            a.name,
            a.drawer,
            a.type,
            a.parentId,
            Boolean(a.isControl),
            a.controlBpType ?? null,
          ]
        );
      }
    });
  }

  async ensureSeedData(ctx: Mod02Context): Promise<void> {
    await this.ensureCompanyBpBootstrapped(ctx);
    if (!isDemoSeedingAllowed()) return;
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const grpCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bp_groups WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(grpCnt.rows[0]?.cnt ?? 0) === 0) {
        await client.query(
          `INSERT INTO bp_groups (company_id, code, name, group_type, default_effective_disc)
           VALUES
             ($1, 'CLI-NAC', 'Clientes Nacionales', 'CUSTOMER', 'HIGHEST'),
             ($1, 'CLI-MAY', 'Clientes Mayoristas', 'CUSTOMER', 'LOWEST'),
             ($1, 'PROV-NAC', 'Proveedores Nacionales', 'VENDOR', 'LOWEST')
           ON CONFLICT (company_id, group_type, code) DO NOTHING`,
          [ctx.companyId]
        );
      }

      const dunCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bp_dunning_terms WHERE company_id = $1`,
        [ctx.companyId]
      );
      let defaultTermId: number | null = null;
      if (Number(dunCnt.rows[0]?.cnt ?? 0) === 0) {
        const dt = await client.query(
          `INSERT INTO bp_dunning_terms (
             company_id, code, name, grouping_method, days_in_year, days_in_month,
             annual_interest_pct, fee_per_letter_lc, min_balance_lc, auto_post_type,
             interest_account_code, fee_account_code
           ) VALUES ($1, 'RECL-STD', 'Reclamación Estándar PY', 'ONE_LETTER_PER_BP', 365, 30, 18, 25000, 0, 'INTEREST_AND_FEE', '4.2.02.001', '4.2.02.002')
           RETURNING dunning_term_id`,
          [ctx.companyId]
        );
        defaultTermId = Number(dt.rows[0].dunning_term_id);
        await client.query(
          `INSERT INTO bp_dunning_levels (
             dunning_term_id, level_num, company_id, letter_name, effective_after_days, min_balance_lc, fee_amount_lc, calculate_interest, email_subject_tpl
           ) VALUES
             ($1, 1, $2, '1er Aviso Amistoso', 15, 0, 25000, TRUE, 'Recordatorio de vencimiento'),
             ($1, 2, $2, '2do Aviso Formal', 30, 0, 50000, TRUE, 'Aviso formal de mora'),
             ($1, 3, $2, 'Aviso Pre-Legal', 60, 0, 100000, TRUE, 'Notificación pre-judicial')
           ON CONFLICT (dunning_term_id, level_num) DO NOTHING`,
          [defaultTermId, ctx.companyId]
        );
      } else {
        const dt = await client.query(
          `SELECT dunning_term_id FROM bp_dunning_terms WHERE company_id = $1 ORDER BY dunning_term_id ASC LIMIT 1`,
          [ctx.companyId]
        );
        defaultTermId = dt.rows.length ? Number(dt.rows[0].dunning_term_id) : null;
      }

      const arRes = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.02.001' LIMIT 1`,
        [ctx.companyId]
      );
      const apRes = await client.query(
        `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '2.1.01.001' LIMIT 1`,
        [ctx.companyId]
      );
      const arAcctId = arRes.rows.length ? Number(arRes.rows[0].account_id) : null;
      const apAcctId = apRes.rows.length ? Number(apRes.rows[0].account_id) : null;
      const cliGrp = await client.query(
        `SELECT bp_group_id FROM bp_groups WHERE company_id = $1 AND group_type = 'CUSTOMER' ORDER BY bp_group_id ASC LIMIT 1`,
        [ctx.companyId]
      );
      const provGrp = await client.query(
        `SELECT bp_group_id FROM bp_groups WHERE company_id = $1 AND group_type = 'VENDOR' ORDER BY bp_group_id ASC LIMIT 1`,
        [ctx.companyId]
      );
      const cliGroupId = cliGrp.rows.length ? Number(cliGrp.rows[0].bp_group_id) : null;
      const provGroupId = provGrp.rows.length ? Number(provGrp.rows[0].bp_group_id) : null;

      // Ensure realistic customers, vendors and leads exist
      const seedBps = [
        {
          bpCode: 'C-IND-SUR',
          bpName: 'Grupo Industrial Sur S.A.',
          bpType: 'CUSTOMER',
          taxId: '80091234-9',
          creditLimit: '500000000',
          acctId: arAcctId,
          acctCode: '1.1.02.001',
          groupId: cliGroupId,
          email: 'cuentas@industrialsur.com.py',
        },
        {
          bpCode: 'C-SUP-ESTE',
          bpName: 'Supermercados del Este S.A.',
          bpType: 'CUSTOMER',
          taxId: '80045120-1',
          creditLimit: '250000000',
          acctId: arAcctId,
          acctCode: '1.1.02.001',
          groupId: cliGroupId,
          email: 'pagos@supereste.com.py',
        },
        {
          bpCode: 'P-TEC-PY',
          bpName: 'Tecnología & Logística del Paraguay S.A.',
          bpType: 'VENDOR',
          taxId: '80077412-4',
          creditLimit: '0',
          acctId: apAcctId,
          acctCode: '2.1.01.001',
          groupId: provGroupId,
          email: 'facturacion@tecpy.com.py',
        },
        {
          bpCode: 'L-PROSPECT-01',
          bpName: 'Distribuidora Chaco Central S.R.L.',
          bpType: 'LEAD',
          taxId: '80112233-3',
          creditLimit: '0',
          acctId: arAcctId,
          acctCode: '1.1.02.001',
          groupId: cliGroupId,
          email: 'gerencia@chacocentral.com.py',
        },
      ];

      for (const bp of seedBps) {
        await client.query(
          `INSERT INTO bp_master (
             company_id, bp_code, bp_name, bp_type, currency_code, control_account_id,
             control_account_code, bp_group_id, tax_id, email, credit_limit_lc,
             dunning_term_id, created_by, updated_by
           ) VALUES ($1, $2, $3, $4, 'ALL', $5, $6, $7, $8, $9, $10, $11, $12, $12)
           ON CONFLICT (company_id, bp_code) DO NOTHING`,
          [
            ctx.companyId,
            bp.bpCode,
            bp.bpName,
            bp.bpType,
            bp.acctId,
            bp.acctCode,
            bp.groupId,
            bp.taxId,
            bp.email,
            bp.creditLimit,
            bp.bpType === 'CUSTOMER' ? defaultTermId : null,
            ctx.userId,
          ]
        );
      }

      // Ensure at least one item exists in demo_items for catalog & blanket agreement demo
      await client.query(
        `INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
           revenue_account_code, tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
         ) VALUES ($1, 'ART-1001', 'Inversor Trifásico Industrial 15kW', 'UN', 3500000, 480, '4.1.01.001', 'IVA10', 120, 2100000, 10.00)
         ON CONFLICT (company_id, item_code) DO NOTHING`,
        [ctx.companyId]
      );

      const cRow = await client.query(
        `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_type = 'CUSTOMER' ORDER BY bp_id ASC LIMIT 1`,
        [ctx.companyId]
      );
      const itemRow = await client.query(
        `SELECT item_id, item_code, name FROM demo_items WHERE company_id = $1 ORDER BY item_id ASC LIMIT 1`,
        [ctx.companyId]
      );

      if (cRow.rows.length && itemRow.rows.length) {
        const bpId = Number(cRow.rows[0].bp_id);
        const bpCode = String(cRow.rows[0].bp_code);
        const bpName = String(cRow.rows[0].bp_name);
        const itemId = Number(itemRow.rows[0].item_id);
        const itemCode = String(itemRow.rows[0].item_code);

        await client.query(
          `INSERT INTO bp_contacts (
             company_id, bp_id, contact_code, first_name, last_name, position, email, is_default
           ) VALUES ($1, $2, 'ADMIN-01', 'Carlos', 'Benítez', 'Gerente Administrativo', 'cbenitez@cliente.com.py', TRUE)
           ON CONFLICT (company_id, bp_id, contact_code) DO NOTHING`,
          [ctx.companyId, bpId]
        );
        await client.query(
          `INSERT INTO bp_addresses (
             company_id, bp_id, address_type, address_name, street, city, country_code, is_default
           ) VALUES
             ($1, $2, 'BILL_TO', 'Casa Matriz', 'Av. España 1240', 'Asunción', 'PY', TRUE),
             ($1, $2, 'SHIP_TO', 'Depósito Central', 'Ruta Transchaco Km 14', 'Mariano Roque Alonso', 'PY', TRUE)
           ON CONFLICT (company_id, bp_id, address_type, address_name) DO NOTHING`,
          [ctx.companyId, bpId]
        );
        await client.query(
          `INSERT INTO bp_catalog_numbers (
             company_id, bp_id, item_id, item_code, bp_catalog_no, bp_item_description, is_default
           ) VALUES ($1, $2, $3, $4, 'CLI-INV-15KW', 'Inversor Trifásico Cliente', TRUE)
           ON CONFLICT (company_id, bp_id, item_id, bp_catalog_no) DO NOTHING`,
          [ctx.companyId, bpId, itemId, itemCode]
        );

        const baCnt = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM bp_blanket_agreements WHERE company_id = $1`,
          [ctx.companyId]
        );
        if (Number(baCnt.rows[0]?.cnt ?? 0) === 0) {
          const ba = await client.query(
            `INSERT INTO bp_blanket_agreements (
               company_id, series_id, agreement_num, agreement_scope, agreement_type, agreement_method,
               status, bp_id, bp_code, bp_name, currency_code, description, start_date, end_date,
               created_by, updated_by
             ) VALUES (
               $1, 25, 1, 'SALES', 'GENERAL', 'ITEM', 'APPROVED', $2, $3, $4, 'PYG',
               'Acuerdo marco anual de suministro', '2026-01-01'::DATE, '2026-12-31'::DATE, $5, $5
             ) RETURNING agreement_id`,
            [ctx.companyId, bpId, bpCode, bpName, ctx.userId]
          );
          const agrId = Number(ba.rows[0].agreement_id);
          await client.query(
            `INSERT INTO bp_blanket_agreement_lines (
               agreement_id, line_num, company_id, item_id, item_code, description, uom_code,
               planned_qty, unit_price_doc, open_qty
             ) VALUES ($1, 1, $2, $3, $4, 'Suministro programado', 'UN', 500, 3250000, 500)`,
            [agrId, ctx.companyId, itemId, itemCode]
          );
        }
      }
    });
  }

  private async resolveControlAccountInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      bpType: BpType;
      controlAccountId?: number | null;
      controlAccountCode?: string | null;
    }
  ): Promise<{ accountId: number | null; accountCode: string | null }> {
    const requestedCode =
      input.controlAccountCode?.trim() ||
      (input.bpType === 'VENDOR'
        ? '2.1.01.001'
        : input.bpType === 'CUSTOMER'
          ? '1.1.02.001'
          : null);

    if (input.controlAccountId) {
      const res = await client.query(
        `SELECT account_id, account_code, is_postable, is_control_account, control_bp_type
         FROM fin_chart_of_accounts
         WHERE company_id = $1 AND account_id = $2`,
        [ctx.companyId, input.controlAccountId]
      );
      if (!res.rows.length) {
        throw new Mod07ApiError(
          422,
          'BP_INVALID_CONTROL_ACCOUNT',
          `Cuenta asociada #${input.controlAccountId} no existe.`
        );
      }
      const row = res.rows[0];
      if (!Boolean(row.is_postable) || !Boolean(row.is_control_account)) {
        throw new Mod07ApiError(
          422,
          'BP_INVALID_CONTROL_ACCOUNT',
          `La cuenta '${row.account_code}' no es una cuenta asociada imputable.`
        );
      }
      return {
        accountId: Number(row.account_id),
        accountCode: String(row.account_code),
      };
    }

    if (!requestedCode) return { accountId: null, accountCode: null };

    const res = await client.query(
      `SELECT account_id, account_code, is_postable, is_control_account
       FROM fin_chart_of_accounts
       WHERE company_id = $1 AND account_code = $2`,
      [ctx.companyId, requestedCode]
    );
    if (!res.rows.length) {
      if (input.bpType === 'LEAD') return { accountId: null, accountCode: null };
      throw new Mod07ApiError(
        422,
        'BP_INVALID_CONTROL_ACCOUNT',
        `Cuenta asociada '${requestedCode}' no encontrada.`
      );
    }
    const row = res.rows[0];
    if (!Boolean(row.is_postable) || !Boolean(row.is_control_account)) {
      throw new Mod07ApiError(
        422,
        'BP_INVALID_CONTROL_ACCOUNT',
        `La cuenta '${requestedCode}' no está marcada como cuenta asociada.`
      );
    }
    return {
      accountId: Number(row.account_id),
      accountCode: String(row.account_code),
    };
  }

  private async bpHasTransactionsInTx(
    client: PoolClient,
    companyId: number,
    bpId: number
  ): Promise<boolean> {
    const jeRes = await client.query(
      `SELECT 1 FROM fin_journal_entry_lines WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
      [companyId, bpId]
    );
    if (jeRes.rows.length > 0) return true;

    const tblChecks = [
      'sls_quotations',
      'sls_orders',
      'sls_deliveries',
      'sls_invoices',
      'pur_orders',
      'pur_invoices',
    ];
    for (const tbl of tblChecks) {
      const exists = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
        [tbl]
      );
      if (exists.rows.length > 0) {
        const hit = await client.query(
          `SELECT 1 FROM ${tbl} WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
          [companyId, bpId]
        );
        if (hit.rows.length > 0) return true;
      }
    }
    return false;
  }

  private async validateConsolidationHierarchyInTx(
    client: PoolClient,
    companyId: number,
    bpId: number | null,
    bpType: BpType,
    consolidatingBpId: number | null
  ): Promise<void> {
    if (!consolidatingBpId) return;
    if (bpId && consolidatingBpId === bpId) {
      throw new Mod07ApiError(
        422,
        'BP_INVALID_CONSOLIDATION_HIERARCHY',
        'Un socio no puede consolidarse consigo mismo.'
      );
    }
    const parentRes = await client.query(
      `SELECT bp_id, bp_type, consolidating_bp_id
       FROM bp_master
       WHERE company_id = $1 AND bp_id = $2`,
      [companyId, consolidatingBpId]
    );
    if (!parentRes.rows.length) {
      throw new Mod07ApiError(
        404,
        'BP_PARENT_NOT_FOUND',
        `Socio consolidador #${consolidatingBpId} no encontrado.`
      );
    }
    const parent = parentRes.rows[0];
    if (String(parent.bp_type) !== bpType) {
      throw new Mod07ApiError(
        422,
        'BP_INVALID_CONSOLIDATION_HIERARCHY',
        'El socio consolidador y el socio hijo deben tener el mismo tipo.'
      );
    }
    if (parent.consolidating_bp_id !== null) {
      throw new Mod07ApiError(
        422,
        'BP_INVALID_CONSOLIDATION_HIERARCHY',
        'Jerarquía máxima de 1 nivel: el socio consolidador seleccionado ya consolida en otro padre.'
      );
    }
    if (bpId) {
      const childChk = await client.query(
        `SELECT 1 FROM bp_master WHERE company_id = $1 AND consolidating_bp_id = $2 LIMIT 1`,
        [companyId, bpId]
      );
      if (childChk.rows.length > 0) {
        throw new Mod07ApiError(
          422,
          'BP_INVALID_CONSOLIDATION_HIERARCHY',
          'Este socio ya actúa como padre de otros socios y no puede convertirse en hijo.'
        );
      }
    }
  }

  async assertBpActiveForPostingInTx(
    client: PoolClient,
    companyId: number,
    bpId: number,
    postingDate: string
  ): Promise<void> {
    const res = await client.query(
      `SELECT bp_code, is_active, is_frozen, frozen_from, frozen_to, frozen_remarks
       FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
      [companyId, bpId]
    );
    if (!res.rows.length) {
      throw new Mod07ApiError(404, 'BP_NOT_FOUND', `Socio #${bpId} no encontrado.`);
    }
    const r = res.rows[0];
    if (!Boolean(r.is_active)) {
      throw new Mod07ApiError(
        422,
        'BP_INACTIVE',
        `Socio '${r.bp_code}' está inactivo.`
      );
    }
    if (Boolean(r.is_frozen)) {
      const from = r.frozen_from ? isoDate(r.frozen_from) : null;
      const to = r.frozen_to ? isoDate(r.frozen_to) : null;
      const inRange =
        (!from || postingDate >= from) && (!to || postingDate <= to);
      if (inRange) {
        throw new Mod07ApiError(
          422,
          'BP_FROZEN_ON_POSTING_DATE',
          `Socio '${r.bp_code}' congelado para contabilización en fecha ${postingDate}.`
        );
      }
    }
  }

  async listGroups(ctx: Mod02Context): Promise<BpGroupDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM bp_groups WHERE company_id = $1 ORDER BY group_type ASC, code ASC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        bpGroupId: Number(r.bp_group_id),
        companyId: Number(r.company_id),
        code: String(r.code),
        name: String(r.name),
        groupType: String(r.group_type) as 'CUSTOMER' | 'VENDOR',
        defaultPriceListId:
          r.default_price_list_id !== null ? Number(r.default_price_list_id) : null,
        defaultEffectiveDisc: String(
          r.default_effective_disc ?? 'LOWEST'
        ) as EffectiveDiscountRule,
        isActive: Boolean(r.is_active),
      }));
    });
  }

  async createGroup(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      groupType: 'CUSTOMER' | 'VENDOR';
      defaultEffectiveDisc?: EffectiveDiscountRule;
    }
  ): Promise<BpGroupDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bp_groups (company_id, code, name, group_type, default_effective_disc)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.groupType,
          input.defaultEffectiveDisc ?? 'LOWEST',
        ]
      );
      const r = res.rows[0];
      return {
        bpGroupId: Number(r.bp_group_id),
        companyId: Number(r.company_id),
        code: String(r.code),
        name: String(r.name),
        groupType: String(r.group_type) as 'CUSTOMER' | 'VENDOR',
        defaultPriceListId: null,
        defaultEffectiveDisc: String(
          r.default_effective_disc
        ) as EffectiveDiscountRule,
        isActive: Boolean(r.is_active),
      };
    });
  }

  private async bpIdsWithTransactionsInTx(
    client: PoolClient,
    companyId: number,
    bpIds: number[]
  ): Promise<Set<number>> {
    const out = new Set<number>();
    if (!bpIds.length) return out;

    const jeRes = await client.query<{ bp_id: number | string }>(
      `SELECT DISTINCT bp_id FROM fin_journal_entry_lines WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[])`,
      [companyId, bpIds]
    );
    for (const r of jeRes.rows) out.add(Number(r.bp_id));

    const tblChecks = [
      'sls_quotations',
      'sls_orders',
      'sls_deliveries',
      'sls_invoices',
      'pur_orders',
      'pur_invoices',
    ];
    const tblExistRes = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [tblChecks]
    );
    for (const tRow of tblExistRes.rows) {
      const tbl = String(tRow.table_name);
      if (!/^[a-z0-9_]+$/.test(tbl)) continue;
      const hitRes = await client.query<{ bp_id: number | string }>(
        `SELECT DISTINCT bp_id FROM ${tbl} WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[])`,
        [companyId, bpIds]
      );
      for (const r of hitRes.rows) out.add(Number(r.bp_id));
    }
    return out;
  }

  private mapBpRowToDto(
    row: Record<string, unknown>,
    deps: {
      contacts: Array<Record<string, unknown>>;
      addresses: Array<Record<string, unknown>>;
      bankAccounts: Array<Record<string, unknown>>;
      paymentMethodCodes: string[];
      branchIds: number[];
      hasTransactions: boolean;
      consolidatingBpCode: string | null;
    }
  ): BpMasterDto {
    const bpId = Number(row.bp_id);
    const companyId = Number(row.company_id);
    const balanceLc = String(row.balance_lc ?? row.account_balance_lc ?? '0.0000');
    const vendorTimbradoValidTo = row.vendor_timbrado_valid_to
      ? isoDate(row.vendor_timbrado_valid_to)
      : null;
    const todayIso = new Date().toISOString().slice(0, 10);
    const vendorTimbradoExpired = Boolean(
      vendorTimbradoValidTo && vendorTimbradoValidTo < todayIso
    );

    return {
      bpId,
      companyId,
      bpCode: String(row.bp_code),
      bpType: String(row.bp_type) as BpType,
      bpName: String(row.bp_name),
      foreignName: row.foreign_name ? String(row.foreign_name) : null,
      bpGroupId: row.bp_group_id !== null && row.bp_group_id !== undefined ? Number(row.bp_group_id) : null,
      entityClass: (row.entity_class ? String(row.entity_class) : 'COMPANY') as BpEntityClass,
      currencyCode: String(row.currency_code ?? 'LOCAL').trim(),
      taxId: row.tax_id ? String(row.tax_id) : null,
      additionalId: row.additional_id ? String(row.additional_id) : null,
      taxDocType: (row.tax_doc_type ? String(row.tax_doc_type) : 'RUC') as PyTaxDocType,
      pyTaxpayerType: (row.py_taxpayer_type
        ? String(row.py_taxpayer_type)
        : 'CONTRIBUYENTE_IRE_IVA') as PyTaxpayerType,
      creditLimitEnforcement: (row.credit_limit_enforcement
        ? String(row.credit_limit_enforcement)
        : 'WARN') as PyCreditEnforcement,
      paymentConditionCode: (row.payment_condition_code
        ? String(row.payment_condition_code)
        : 'CONTADO') as PyPaymentConditionCode,
      defaultWhtCode: row.default_wht_code ? String(row.default_wht_code) : null,
      vendorTimbradoNumber: row.vendor_timbrado_number
        ? String(row.vendor_timbrado_number).trim()
        : null,
      vendorTimbradoValidTo,
      vendorTimbradoExpired,
      pyDepartmentCode:
        row.py_department_code !== null && row.py_department_code !== undefined
          ? Number(row.py_department_code)
          : null,
      pyCityName: row.py_city_name ? String(row.py_city_name) : null,
      phone1: row.phone1 ? String(row.phone1) : row.phone ? String(row.phone) : null,
      mobilePhone: row.mobile_phone ? String(row.mobile_phone) : null,
      email: row.email ? String(row.email) : null,
      website: row.website ? String(row.website) : null,
      salespersonId: row.salesperson_id !== null && row.salesperson_id !== undefined ? Number(row.salesperson_id) : null,
      territoryId: row.territory_id !== null && row.territory_id !== undefined ? Number(row.territory_id) : null,
      industryId: row.industry_id !== null && row.industry_id !== undefined ? Number(row.industry_id) : null,
      consolidatingBpId:
        row.consolidating_bp_id !== null && row.consolidating_bp_id !== undefined
          ? Number(row.consolidating_bp_id)
          : null,
      consolidatingBpCode: deps.consolidatingBpCode,
      consolidationType: row.consolidation_type
        ? (String(row.consolidation_type) as BpConsolidationType)
        : null,
      paymentTermsId:
        row.payment_terms_id !== null && row.payment_terms_id !== undefined
          ? Number(row.payment_terms_id)
          : null,
      priceListId:
        row.price_list_id !== null && row.price_list_id !== undefined
          ? Number(row.price_list_id)
          : null,
      discountPct: String(row.discount_pct ?? '0'),
      effectiveDiscountRule: (row.effective_discount_rule
        ? String(row.effective_discount_rule)
        : 'LOWEST') as EffectiveDiscountRule,
      creditLimitLc: String(row.credit_limit_lc ?? '0'),
      commitmentLimitLc: String(row.commitment_limit_lc ?? '0'),
      dunningTermId:
        row.dunning_term_id !== null && row.dunning_term_id !== undefined
          ? Number(row.dunning_term_id)
          : null,
      interestRatePct: String(row.interest_rate_pct ?? '0'),
      avgPaymentDelayDays: Number(row.avg_payment_delay_days ?? 0),
      priorityNum: Number(row.priority_num ?? 5),
      defaultPaymentMethod: row.default_payment_method ? String(row.default_payment_method) : null,
      paymentBlockCode: row.payment_block_code ? String(row.payment_block_code) : null,
      isSinglePayment: Boolean(row.is_single_payment),
      controlAccountId:
        row.control_account_id !== null && row.control_account_id !== undefined
          ? Number(row.control_account_id)
          : null,
      controlAccountCode: row.control_account_code ? String(row.control_account_code) : null,
      dpClearingAccountCode: row.dp_clearing_account_code
        ? String(row.dp_clearing_account_code)
        : null,
      taxStatus: (row.tax_status ? String(row.tax_status) : 'LIABLE') as
        | 'LIABLE'
        | 'EXEMPT'
        | 'EU',
      defaultTaxCode: row.default_tax_code ? String(row.default_tax_code) : null,
      whtLiable: Boolean(row.wht_liable),
      propertiesFlags: Array.isArray(row.properties_flags)
        ? row.properties_flags.map(Number)
        : [],
      accountBalanceLc: balanceLc,
      accountBalanceSc: String(row.balance_sc ?? row.account_balance_sc ?? '0.0000'),
      deliveriesBalanceLc: String(row.deliveries_balance_lc ?? '0.0000'),
      ordersBalanceLc: String(row.orders_balance_lc ?? '0.0000'),
      uncollectedChecksLc: String(row.uncollected_checks_lc ?? '0.0000'),
      isActive: row.is_active !== undefined ? Boolean(row.is_active) : true,
      isFrozen: Boolean(row.is_frozen),
      frozenFrom: row.frozen_from ? isoDate(row.frozen_from) : null,
      frozenTo: row.frozen_to ? isoDate(row.frozen_to) : null,
      frozenRemarks: row.frozen_remarks ? String(row.frozen_remarks) : null,
      marketingConsent:
        row.marketing_consent !== undefined ? Boolean(row.marketing_consent) : true,
      hasTransactions: deps.hasTransactions,
      remarks: row.remarks ? String(row.remarks) : null,
      contacts: deps.contacts.map((c) => ({
        contactId: Number(c.contact_id),
        contactCode: String(c.contact_code),
        firstName: c.first_name ? String(c.first_name) : null,
        lastName: c.last_name ? String(c.last_name) : null,
        position: c.position ? String(c.position) : null,
        phone1: c.phone1 ? String(c.phone1) : null,
        mobilePhone: c.mobile_phone ? String(c.mobile_phone) : null,
        email: c.email ? String(c.email) : null,
        isDefault: Boolean(c.is_default),
        marketingConsent: Boolean(c.marketing_consent),
        isActive: Boolean(c.is_active),
      })),
      addresses: deps.addresses.map((a) => ({
        addressId: Number(a.address_id),
        addressType: String(a.address_type) as 'BILL_TO' | 'SHIP_TO',
        addressName: String(a.address_name),
        street: a.street ? String(a.street) : null,
        city: a.city ? String(a.city) : null,
        stateCode: a.state_code ? String(a.state_code) : null,
        countryCode: String(a.country_code),
        zipCode: a.zip_code ? String(a.zip_code) : null,
        pyDepartmentCode:
          a.py_department_code !== null && a.py_department_code !== undefined
            ? Number(a.py_department_code)
            : null,
        pyDistrictName: a.py_district_name ? String(a.py_district_name) : null,
        taxCodeOverrideId:
          a.tax_code_override_id !== null ? Number(a.tax_code_override_id) : null,
        glnCode: a.gln_code ? String(a.gln_code) : null,
        isDefault: Boolean(a.is_default),
      })),
      bankAccounts: deps.bankAccounts.map((b) => ({
        bpBankId: Number(b.bp_bank_id),
        bankCountryCode: String(b.bank_country_code),
        bankCode: String(b.bank_code),
        accountNumber: String(b.account_number),
        accountHolderName: b.account_holder_name ? String(b.account_holder_name) : null,
        iban: b.iban ? String(b.iban) : null,
        bicSwift: b.bic_swift ? String(b.bic_swift) : null,
        isDefault: Boolean(b.is_default),
      })),
      paymentMethodCodes: deps.paymentMethodCodes,
      branchIds: deps.branchIds,
    };
  }

  private async hydrateBpDtosBatchInTx(
    client: PoolClient,
    companyId: number,
    rows: Array<Record<string, unknown>>
  ): Promise<BpMasterDto[]> {
    if (!rows.length) return [];
    if (rows.length === 1) {
      return [await this.hydrateBpDtoInTx(client, rows[0])];
    }
    const bpIds = rows.map((r) => Number(r.bp_id));
    const parentIds = Array.from(
      new Set(
        rows
          .map((r) => (r.consolidating_bp_id ? Number(r.consolidating_bp_id) : null))
          .filter((id): id is number => id !== null && Number.isInteger(id))
      )
    );

    const [contactsRes, addrRes, bankRes, pmRes, brRes, txSet, parentRes] =
      await Promise.all([
        client.query(
          `SELECT * FROM bp_contacts WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[]) ORDER BY bp_id ASC, is_default DESC, contact_id ASC`,
          [companyId, bpIds]
        ),
        client.query(
          `SELECT * FROM bp_addresses WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[]) ORDER BY bp_id ASC, address_type ASC, is_default DESC, address_id ASC`,
          [companyId, bpIds]
        ),
        client.query(
          `SELECT * FROM bp_bank_accounts WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[]) ORDER BY bp_id ASC, is_default DESC, bp_bank_id ASC`,
          [companyId, bpIds]
        ),
        client.query(
          `SELECT bp_id, payment_method_code FROM bp_payment_methods WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[])`,
          [companyId, bpIds]
        ),
        client.query(
          `SELECT bp_id, branch_id FROM bp_branches WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[]) AND is_disabled = FALSE`,
          [companyId, bpIds]
        ),
        this.bpIdsWithTransactionsInTx(client, companyId, bpIds),
        parentIds.length > 0
          ? client.query(
              `SELECT bp_id, bp_code FROM bp_master WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[])`,
              [companyId, parentIds]
            )
          : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      ]);

    const groupByBp = (src: Array<Record<string, unknown>>) => {
      const m = new Map<number, Array<Record<string, unknown>>>();
      for (const r of src) {
        const id = Number(r.bp_id);
        const arr = m.get(id) ?? [];
        arr.push(r);
        m.set(id, arr);
      }
      return m;
    };

    const contactsByBp = groupByBp(contactsRes.rows);
    const addrByBp = groupByBp(addrRes.rows);
    const bankByBp = groupByBp(bankRes.rows);
    const pmByBp = new Map<number, string[]>();
    for (const r of pmRes.rows) {
      const id = Number(r.bp_id);
      const arr = pmByBp.get(id) ?? [];
      arr.push(String(r.payment_method_code));
      pmByBp.set(id, arr);
    }
    const brByBp = new Map<number, number[]>();
    for (const r of brRes.rows) {
      const id = Number(r.bp_id);
      const arr = brByBp.get(id) ?? [];
      arr.push(Number(r.branch_id));
      brByBp.set(id, arr);
    }
    const parentCodeById = new Map<number, string>(
      parentRes.rows.map((p) => [Number(p.bp_id), String(p.bp_code)])
    );

    return rows.map((row) => {
      const id = Number(row.bp_id);
      const parentId = row.consolidating_bp_id ? Number(row.consolidating_bp_id) : null;
      return this.mapBpRowToDto(row, {
        contacts: contactsByBp.get(id) ?? [],
        addresses: addrByBp.get(id) ?? [],
        bankAccounts: bankByBp.get(id) ?? [],
        paymentMethodCodes: pmByBp.get(id) ?? [],
        branchIds: brByBp.get(id) ?? [],
        hasTransactions: txSet.has(id),
        consolidatingBpCode: parentId ? parentCodeById.get(parentId) ?? null : null,
      });
    });
  }

  private async hydrateBpDtoInTx(
    client: PoolClient,
    row: Record<string, unknown>
  ): Promise<BpMasterDto> {
    const bpId = Number(row.bp_id);
    const companyId = Number(row.company_id);

    const [contactsRes, addrRes, bankRes, pmRes, brRes, hasTx, parentRes] =
      await Promise.all([
        client.query(
          `SELECT * FROM bp_contacts WHERE company_id = $1 AND bp_id = $2 ORDER BY is_default DESC, contact_id ASC`,
          [companyId, bpId]
        ),
        client.query(
          `SELECT * FROM bp_addresses WHERE company_id = $1 AND bp_id = $2 ORDER BY address_type ASC, is_default DESC, address_id ASC`,
          [companyId, bpId]
        ),
        client.query(
          `SELECT * FROM bp_bank_accounts WHERE company_id = $1 AND bp_id = $2 ORDER BY is_default DESC, bp_bank_id ASC`,
          [companyId, bpId]
        ),
        client.query(
          `SELECT payment_method_code FROM bp_payment_methods WHERE company_id = $1 AND bp_id = $2`,
          [companyId, bpId]
        ),
        client.query(
          `SELECT branch_id FROM bp_branches WHERE company_id = $1 AND bp_id = $2 AND is_disabled = FALSE`,
          [companyId, bpId]
        ),
        this.bpHasTransactionsInTx(client, companyId, bpId),
        row.consolidating_bp_id
          ? client.query(
              `SELECT bp_code FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
              [companyId, Number(row.consolidating_bp_id)]
            )
          : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      ]);

    const balanceLc = String(row.balance_lc ?? row.account_balance_lc ?? '0.0000');

    const vendorTimbradoValidTo = row.vendor_timbrado_valid_to
      ? isoDate(row.vendor_timbrado_valid_to)
      : null;
    const todayIso = new Date().toISOString().slice(0, 10);
    const vendorTimbradoExpired = Boolean(
      vendorTimbradoValidTo && vendorTimbradoValidTo < todayIso
    );

    return {
      bpId,
      companyId,
      bpCode: String(row.bp_code),
      bpType: String(row.bp_type) as BpType,
      bpName: String(row.bp_name),
      foreignName: row.foreign_name ? String(row.foreign_name) : null,
      bpGroupId: row.bp_group_id !== null && row.bp_group_id !== undefined ? Number(row.bp_group_id) : null,
      entityClass: (row.entity_class ? String(row.entity_class) : 'COMPANY') as BpEntityClass,
      currencyCode: String(row.currency_code ?? 'LOCAL').trim(),
      taxId: row.tax_id ? String(row.tax_id) : null,
      additionalId: row.additional_id ? String(row.additional_id) : null,
      taxDocType: (row.tax_doc_type ? String(row.tax_doc_type) : 'RUC') as PyTaxDocType,
      pyTaxpayerType: (row.py_taxpayer_type
        ? String(row.py_taxpayer_type)
        : 'CONTRIBUYENTE_IRE_IVA') as PyTaxpayerType,
      creditLimitEnforcement: (row.credit_limit_enforcement
        ? String(row.credit_limit_enforcement)
        : 'WARN') as PyCreditEnforcement,
      paymentConditionCode: (row.payment_condition_code
        ? String(row.payment_condition_code)
        : 'CONTADO') as PyPaymentConditionCode,
      defaultWhtCode: row.default_wht_code ? String(row.default_wht_code) : null,
      vendorTimbradoNumber: row.vendor_timbrado_number
        ? String(row.vendor_timbrado_number).trim()
        : null,
      vendorTimbradoValidTo,
      vendorTimbradoExpired,
      pyDepartmentCode:
        row.py_department_code !== null && row.py_department_code !== undefined
          ? Number(row.py_department_code)
          : null,
      pyCityName: row.py_city_name ? String(row.py_city_name) : null,
      phone1: row.phone1 ? String(row.phone1) : row.phone ? String(row.phone) : null,
      mobilePhone: row.mobile_phone ? String(row.mobile_phone) : null,
      email: row.email ? String(row.email) : null,
      website: row.website ? String(row.website) : null,
      salespersonId: row.salesperson_id !== null && row.salesperson_id !== undefined ? Number(row.salesperson_id) : null,
      territoryId: row.territory_id !== null && row.territory_id !== undefined ? Number(row.territory_id) : null,
      industryId: row.industry_id !== null && row.industry_id !== undefined ? Number(row.industry_id) : null,
      consolidatingBpId:
        row.consolidating_bp_id !== null && row.consolidating_bp_id !== undefined
          ? Number(row.consolidating_bp_id)
          : null,
      consolidatingBpCode: parentRes.rows.length ? String(parentRes.rows[0].bp_code) : null,
      consolidationType: row.consolidation_type
        ? (String(row.consolidation_type) as BpConsolidationType)
        : null,
      paymentTermsId:
        row.payment_terms_id !== null && row.payment_terms_id !== undefined
          ? Number(row.payment_terms_id)
          : null,
      priceListId:
        row.price_list_id !== null && row.price_list_id !== undefined
          ? Number(row.price_list_id)
          : null,
      discountPct: String(row.discount_pct ?? '0'),
      effectiveDiscountRule: (row.effective_discount_rule
        ? String(row.effective_discount_rule)
        : 'LOWEST') as EffectiveDiscountRule,
      creditLimitLc: String(row.credit_limit_lc ?? '0'),
      commitmentLimitLc: String(row.commitment_limit_lc ?? '0'),
      dunningTermId:
        row.dunning_term_id !== null && row.dunning_term_id !== undefined
          ? Number(row.dunning_term_id)
          : null,
      interestRatePct: String(row.interest_rate_pct ?? '0'),
      avgPaymentDelayDays: Number(row.avg_payment_delay_days ?? 0),
      priorityNum: Number(row.priority_num ?? 5),
      defaultPaymentMethod: row.default_payment_method ? String(row.default_payment_method) : null,
      paymentBlockCode: row.payment_block_code ? String(row.payment_block_code) : null,
      isSinglePayment: Boolean(row.is_single_payment),
      controlAccountId:
        row.control_account_id !== null && row.control_account_id !== undefined
          ? Number(row.control_account_id)
          : null,
      controlAccountCode: row.control_account_code ? String(row.control_account_code) : null,
      dpClearingAccountCode: row.dp_clearing_account_code
        ? String(row.dp_clearing_account_code)
        : null,
      taxStatus: (row.tax_status ? String(row.tax_status) : 'LIABLE') as
        | 'LIABLE'
        | 'EXEMPT'
        | 'EU',
      defaultTaxCode: row.default_tax_code ? String(row.default_tax_code) : null,
      whtLiable: Boolean(row.wht_liable),
      propertiesFlags: Array.isArray(row.properties_flags)
        ? row.properties_flags.map(Number)
        : [],
      accountBalanceLc: balanceLc,
      accountBalanceSc: String(row.balance_sc ?? row.account_balance_sc ?? '0.0000'),
      deliveriesBalanceLc: String(row.deliveries_balance_lc ?? '0.0000'),
      ordersBalanceLc: String(row.orders_balance_lc ?? '0.0000'),
      uncollectedChecksLc: String(row.uncollected_checks_lc ?? '0.0000'),
      isActive: row.is_active !== undefined ? Boolean(row.is_active) : true,
      isFrozen: Boolean(row.is_frozen),
      frozenFrom: row.frozen_from ? isoDate(row.frozen_from) : null,
      frozenTo: row.frozen_to ? isoDate(row.frozen_to) : null,
      frozenRemarks: row.frozen_remarks ? String(row.frozen_remarks) : null,
      marketingConsent:
        row.marketing_consent !== undefined ? Boolean(row.marketing_consent) : true,
      hasTransactions: hasTx,
      remarks: row.remarks ? String(row.remarks) : null,
      contacts: contactsRes.rows.map((c) => ({
        contactId: Number(c.contact_id),
        contactCode: String(c.contact_code),
        firstName: c.first_name ? String(c.first_name) : null,
        lastName: c.last_name ? String(c.last_name) : null,
        position: c.position ? String(c.position) : null,
        phone1: c.phone1 ? String(c.phone1) : null,
        mobilePhone: c.mobile_phone ? String(c.mobile_phone) : null,
        email: c.email ? String(c.email) : null,
        isDefault: Boolean(c.is_default),
        marketingConsent: Boolean(c.marketing_consent),
        isActive: Boolean(c.is_active),
      })),
      addresses: addrRes.rows.map((a) => ({
        addressId: Number(a.address_id),
        addressType: String(a.address_type) as 'BILL_TO' | 'SHIP_TO',
        addressName: String(a.address_name),
        street: a.street ? String(a.street) : null,
        city: a.city ? String(a.city) : null,
        stateCode: a.state_code ? String(a.state_code) : null,
        countryCode: String(a.country_code),
        zipCode: a.zip_code ? String(a.zip_code) : null,
        pyDepartmentCode:
          a.py_department_code !== null && a.py_department_code !== undefined
            ? Number(a.py_department_code)
            : null,
        pyDistrictName: a.py_district_name ? String(a.py_district_name) : null,
        taxCodeOverrideId:
          a.tax_code_override_id !== null ? Number(a.tax_code_override_id) : null,
        glnCode: a.gln_code ? String(a.gln_code) : null,
        isDefault: Boolean(a.is_default),
      })),
      bankAccounts: bankRes.rows.map((b) => ({
        bpBankId: Number(b.bp_bank_id),
        bankCountryCode: String(b.bank_country_code),
        bankCode: String(b.bank_code),
        accountNumber: String(b.account_number),
        accountHolderName: b.account_holder_name ? String(b.account_holder_name) : null,
        iban: b.iban ? String(b.iban) : null,
        bicSwift: b.bic_swift ? String(b.bic_swift) : null,
        isDefault: Boolean(b.is_default),
      })),
      paymentMethodCodes: pmRes.rows.map((p) => String(p.payment_method_code)),
      branchIds: brRes.rows.map((b) => Number(b.branch_id)),
    };
  }

  async listBusinessPartners(
    ctx: Mod02Context,
    filters?: {
      bpType?: BpType | '';
      search?: string;
      top?: number;
      skip?: number;
    }
  ): Promise<{ items: BpMasterDto[]; count: number }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const clauses = ['company_id = $1'];
      const params: unknown[] = [ctx.companyId];
      if (filters?.bpType) {
        params.push(filters.bpType);
        clauses.push(`bp_type = $${params.length}`);
      }
      if (filters?.search?.trim()) {
        params.push(`%${filters.search.trim().toLowerCase()}%`);
        const idx = params.length;
        clauses.push(
          `(LOWER(bp_code) LIKE $${idx} OR LOWER(bp_name) LIKE $${idx} OR LOWER(COALESCE(tax_id, '')) LIKE $${idx})`
        );
      }
      const whereSql = clauses.join(' AND ');
      const cntRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bp_master WHERE ${whereSql}`,
        params
      );
      const top = Math.min(Math.max(filters?.top ?? 100, 1), 500);
      const skip = Math.max(filters?.skip ?? 0, 0);
      const listRes = await client.query(
        `SELECT * FROM bp_master WHERE ${whereSql} ORDER BY bp_id ASC LIMIT ${top} OFFSET ${skip}`,
        params
      );
      const items = await this.hydrateBpDtosBatchInTx(client, ctx.companyId, listRes.rows);
      return { items, count: Number(cntRes.rows[0]?.cnt ?? items.length) };
    });
  }

  private validateAndNormalizeBpFiscalInput(input: {
    taxDocType?: PyTaxDocType;
    taxId?: string | null;
    vendorTimbradoNumber?: string | null;
    vendorTimbradoValidTo?: string | null;
  }): {
    taxDocType: PyTaxDocType;
    normalizedTaxId: string | null;
    normalizedVendorTimbrado: string | null;
    normalizedVendorValidTo: string | null;
  } {
    const taxDocType: PyTaxDocType = input.taxDocType ?? 'RUC';
    let normalizedTaxId: string | null = input.taxId?.trim() || null;

    if (taxDocType === 'INNOMINADO') {
      const check = validateParaguayPartnerIdentity('INNOMINADO', normalizedTaxId);
      normalizedTaxId = check.formatted;
    } else if (normalizedTaxId !== null) {
      const check = validateParaguayPartnerIdentity(taxDocType, normalizedTaxId);
      if (!check.valid) {
        throw new Mod07ApiError(
          422,
          'BP_INVALID_TAX_ID',
          check.error ?? `Documento tributario (${taxDocType}) inválido.`
        );
      }
      normalizedTaxId = check.formatted;
    }

    let normalizedVendorTimbrado: string | null = input.vendorTimbradoNumber?.trim() || null;
    if (normalizedVendorTimbrado !== null) {
      if (!validateTimbradoNumber(normalizedVendorTimbrado)) {
        throw new Mod07ApiError(
          422,
          'BP_INVALID_VENDOR_TIMBRADO',
          'El timbrado del proveedor debe contener exactamente 8 dígitos numéricos.'
        );
      }
    }

    let normalizedVendorValidTo: string | null = input.vendorTimbradoValidTo?.trim() || null;
    if (normalizedVendorValidTo !== null) {
      if (!/^\d{4}-\d{2}-\d{2}/.test(normalizedVendorValidTo)) {
        throw new Mod07ApiError(
          422,
          'BP_INVALID_VENDOR_TIMBRADO',
          'La fecha de vigencia del timbrado del proveedor debe usar formato YYYY-MM-DD.'
        );
      }
      normalizedVendorValidTo = normalizedVendorValidTo.slice(0, 10);
    }

    return {
      taxDocType,
      normalizedTaxId,
      normalizedVendorTimbrado,
      normalizedVendorValidTo,
    };
  }

  async createBusinessPartner(
    ctx: Mod02Context,
    input: {
      bpCode: string;
      bpType: BpType;
      bpName: string;
      foreignName?: string;
      bpGroupId?: number | null;
      entityClass?: BpEntityClass;
      currencyCode?: string;
      taxId?: string;
      taxDocType?: PyTaxDocType;
      pyTaxpayerType?: PyTaxpayerType;
      creditLimitEnforcement?: PyCreditEnforcement;
      paymentConditionCode?: PyPaymentConditionCode;
      defaultWhtCode?: string | null;
      vendorTimbradoNumber?: string | null;
      vendorTimbradoValidTo?: string | null;
      pyDepartmentCode?: number | null;
      pyCityName?: string | null;
      phone1?: string;
      mobilePhone?: string;
      email?: string;
      website?: string;
      salespersonId?: number | null;
      territoryId?: number | null;
      paymentTermsId?: number | null;
      priceListId?: number | null;
      discountPct?: string;
      effectiveDiscountRule?: EffectiveDiscountRule;
      creditLimitLc?: string;
      commitmentLimitLc?: string;
      dunningTermId?: number | null;
      interestRatePct?: string;
      controlAccountId?: number | null;
      controlAccountCode?: string | null;
      dpClearingAccountCode?: string | null;
      consolidatingBpId?: number | null;
      consolidationType?: BpConsolidationType | null;
      taxStatus?: 'LIABLE' | 'EXEMPT' | 'EU';
      defaultTaxCode?: string;
      whtLiable?: boolean;
      paymentBlockCode?: string | null;
      isSinglePayment?: boolean;
      propertiesFlags?: number[];
      isFrozen?: boolean;
      frozenFrom?: string | null;
      frozenTo?: string | null;
      remarks?: string;
      contacts?: Array<Partial<BpContactDto> & { contactCode: string }>;
      addresses?: Array<Partial<BpAddressDto> & { addressType: 'BILL_TO' | 'SHIP_TO'; addressName: string }>;
      bankAccounts?: Array<{
        bankCountryCode?: string;
        bankCode: string;
        accountNumber: string;
        accountHolderName?: string;
        iban?: string;
        bicSwift?: string;
        isDefault?: boolean;
      }>;
      paymentMethodCodes?: string[];
      branchIds?: number[];
    }
  ): Promise<BpMasterDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpCode = input.bpCode.trim();
      if (!bpCode || !input.bpName.trim()) {
        throw new Mod07ApiError(422, 'BP_INVALID_PAYLOAD', 'bpCode y bpName son obligatorios.');
      }
      const fiscalNorm = this.validateAndNormalizeBpFiscalInput({
        taxDocType: input.taxDocType,
        taxId: input.taxId,
        vendorTimbradoNumber: input.vendorTimbradoNumber,
        vendorTimbradoValidTo: input.vendorTimbradoValidTo,
      });
      const dup = await client.query(
        `SELECT 1 FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
        [ctx.companyId, bpCode]
      );
      if (dup.rows.length) {
        throw new Mod07ApiError(409, 'BP_DUPLICATE_CODE', `El código '${bpCode}' ya existe.`);
      }

      if (fiscalNorm.taxDocType !== 'INNOMINADO' && fiscalNorm.normalizedTaxId && fiscalNorm.normalizedTaxId.trim().length > 0) {
        const cleanTaxId = fiscalNorm.normalizedTaxId.trim();
        const dupTax = await client.query(
          `SELECT bp_code FROM bp_master
           WHERE company_id = $1
             AND tax_id IS NOT NULL
             AND LOWER(TRIM(tax_id)) = LOWER($2)
           LIMIT 1`,
          [ctx.companyId, cleanTaxId]
        );
        if (dupTax.rows.length) {
          throw new Mod07ApiError(
            409,
            'BP_DUPLICATE_TAX_ID',
            `Ya existe otro socio ('${String(dupTax.rows[0].bp_code)}') con el documento '${cleanTaxId}'.`
          );
        }
      }

      await this.validateConsolidationHierarchyInTx(
        client,
        ctx.companyId,
        null,
        input.bpType,
        input.consolidatingBpId ?? null
      );

      const ctrl = await this.resolveControlAccountInTx(client, ctx, {
        bpType: input.bpType,
        controlAccountId: input.controlAccountId,
        controlAccountCode: input.controlAccountCode,
      });

      let bpGroupId = input.bpGroupId ?? null;
      if (!bpGroupId && (input.bpType === 'CUSTOMER' || input.bpType === 'VENDOR')) {
        const gRes = await client.query(
          `SELECT bp_group_id FROM bp_groups WHERE company_id = $1 AND group_type = $2 ORDER BY bp_group_id ASC LIMIT 1`,
          [ctx.companyId, input.bpType]
        );
        bpGroupId = gRes.rows.length ? Number(gRes.rows[0].bp_group_id) : null;
      }

      const ins = await client.query(
        `INSERT INTO bp_master (
           company_id, bp_code, bp_name, foreign_name, bp_type, bp_group_id, entity_class,
           currency_code, tax_id, tax_doc_type, py_taxpayer_type,
           credit_limit_enforcement, payment_condition_code, default_wht_code,
           vendor_timbrado_number, vendor_timbrado_valid_to, py_department_code, py_city_name,
           phone1, phone, mobile_phone, email, website,
           salesperson_id, territory_id, consolidating_bp_id, consolidation_type,
           payment_terms_id, price_list_id, discount_pct, effective_discount_rule,
           credit_limit_lc, commitment_limit_lc, dunning_term_id, interest_rate_pct,
           payment_block_code, is_single_payment, control_account_id, control_account_code,
           dp_clearing_account_code, tax_status, default_tax_code, wht_liable,
           properties_flags, is_frozen, frozen_from, frozen_to, remarks,
           created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14,
           $15, $16::DATE, $17, $18,
           $19, $19, $20, $21, $22,
           $23, $24, $25, $26,
           $27, $28, $29, $30,
           $31, $32, $33, $34,
           $35, $36, $37, $38,
           $39, $40, $41, $42,
           $43, $44, $45::DATE, $46::DATE, $47,
           $48, $48
         ) RETURNING *`,
        [
          ctx.companyId,
          bpCode,
          input.bpName.trim(),
          input.foreignName ?? null,
          input.bpType,
          bpGroupId,
          input.entityClass ?? 'COMPANY',
          input.currencyCode ?? 'ALL',
          fiscalNorm.normalizedTaxId,
          fiscalNorm.taxDocType,
          input.pyTaxpayerType ?? 'CONTRIBUYENTE_IRE_IVA',
          input.creditLimitEnforcement ?? 'WARN',
          input.paymentConditionCode ?? 'CONTADO',
          input.defaultWhtCode?.trim() || null,
          fiscalNorm.normalizedVendorTimbrado,
          fiscalNorm.normalizedVendorValidTo,
          input.pyDepartmentCode ?? null,
          input.pyCityName?.trim() || null,
          input.phone1 ?? null,
          input.mobilePhone ?? null,
          input.email ?? null,
          input.website ?? null,
          input.salespersonId ?? null,
          input.territoryId ?? null,
          input.consolidatingBpId ?? null,
          input.consolidationType ?? null,
          input.paymentTermsId ?? null,
          input.priceListId ?? null,
          input.discountPct ?? '0',
          input.effectiveDiscountRule ?? 'LOWEST',
          input.creditLimitLc ?? '0',
          input.commitmentLimitLc ?? '0',
          input.dunningTermId ?? null,
          input.interestRatePct ?? '0',
          input.paymentBlockCode ?? null,
          Boolean(input.isSinglePayment),
          ctrl.accountId,
          ctrl.accountCode,
          input.dpClearingAccountCode ?? '2.1.04.001',
          input.taxStatus ?? 'LIABLE',
          input.defaultTaxCode ?? 'IVA10',
          Boolean(input.whtLiable),
          input.propertiesFlags ?? [],
          Boolean(input.isFrozen),
          input.frozenFrom ?? null,
          input.frozenTo ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const bpId = Number(ins.rows[0].bp_id);

      for (const c of input.contacts ?? []) {
        await client.query(
          `INSERT INTO bp_contacts (
             company_id, bp_id, contact_code, first_name, last_name, position,
             phone1, mobile_phone, email, is_default, marketing_consent
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            ctx.companyId,
            bpId,
            c.contactCode,
            c.firstName ?? null,
            c.lastName ?? null,
            c.position ?? null,
            c.phone1 ?? null,
            c.mobilePhone ?? null,
            c.email ?? null,
            Boolean(c.isDefault),
            c.marketingConsent !== undefined ? Boolean(c.marketingConsent) : true,
          ]
        );
      }

      for (const a of input.addresses ?? []) {
        await client.query(
          `INSERT INTO bp_addresses (
             company_id, bp_id, address_type, address_name, street, city, state_code,
             country_code, zip_code, py_department_code, py_district_name,
             tax_code_override_id, gln_code, is_default
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            ctx.companyId,
            bpId,
            a.addressType,
            a.addressName,
            a.street ?? null,
            a.city ?? null,
            a.stateCode ?? null,
            a.countryCode ?? 'PY',
            a.zipCode ?? null,
            a.pyDepartmentCode ?? null,
            a.pyDistrictName ?? null,
            a.taxCodeOverrideId ?? null,
            a.glnCode ?? null,
            Boolean(a.isDefault),
          ]
        );
      }

      for (const b of input.bankAccounts ?? []) {
        await client.query(
          `INSERT INTO bp_bank_accounts (
             company_id, bp_id, bank_country_code, bank_code, account_number,
             account_holder_name, iban, bic_swift, is_default
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            ctx.companyId,
            bpId,
            b.bankCountryCode ?? 'PY',
            b.bankCode,
            b.accountNumber,
            b.accountHolderName ?? null,
            b.iban ?? null,
            b.bicSwift ?? null,
            Boolean(b.isDefault),
          ]
        );
      }

      for (const pm of input.paymentMethodCodes ?? []) {
        await client.query(
          `INSERT INTO bp_payment_methods (company_id, bp_id, payment_method_code)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [ctx.companyId, bpId, pm]
        );
      }

      for (const br of input.branchIds ?? []) {
        await client.query(
          `INSERT INTO bp_branches (company_id, bp_id, branch_id, is_disabled)
           VALUES ($1, $2, $3, FALSE) ON CONFLICT DO NOTHING`,
          [ctx.companyId, bpId, br]
        );
      }

      return this.hydrateBpDtoInTx(client, ins.rows[0]);
    });
  }

  async updateBusinessPartner(
    ctx: Mod02Context,
    bpId: number,
    input: Partial<{
      bpCode: string;
      bpType: BpType;
      bpName: string;
      foreignName: string | null;
      currencyCode: string;
      taxId: string | null;
      taxDocType: PyTaxDocType;
      pyTaxpayerType: PyTaxpayerType;
      creditLimitEnforcement: PyCreditEnforcement;
      paymentConditionCode: PyPaymentConditionCode;
      defaultWhtCode: string | null;
      vendorTimbradoNumber: string | null;
      vendorTimbradoValidTo: string | null;
      pyDepartmentCode: number | null;
      pyCityName: string | null;
      creditLimitLc: string;
      commitmentLimitLc: string;
      dunningTermId: number | null;
      interestRatePct: string;
      consolidatingBpId: number | null;
      consolidationType: BpConsolidationType | null;
      controlAccountId: number | null;
      controlAccountCode: string | null;
      paymentBlockCode: string | null;
      isSinglePayment: boolean;
      whtLiable: boolean;
      isActive: boolean;
      isFrozen: boolean;
      frozenFrom: string | null;
      frozenTo: string | null;
      frozenRemarks: string | null;
      propertiesFlags: number[];
      remarks: string | null;
    }>
  ): Promise<BpMasterDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, bpId]
      );
      if (!curRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_NOT_FOUND', `Socio #${bpId} no encontrado.`);
      }
      const cur = curRes.rows[0];
      const hasTx = await this.bpHasTransactionsInTx(client, ctx.companyId, bpId);

      if (input.bpCode !== undefined && input.bpCode.trim() !== String(cur.bp_code) && hasTx) {
        throw new Mod07ApiError(
          409,
          'BP_IMMUTABLE_CODE',
          'No se puede modificar el código de socio tras registrar transacciones.'
        );
      }

      if (input.bpType !== undefined && input.bpType !== String(cur.bp_type)) {
        const curType = String(cur.bp_type);
        if (!(curType === 'LEAD' && input.bpType === 'CUSTOMER')) {
          throw new Mod07ApiError(
            409,
            'BP_IMMUTABLE_TYPE',
            `Transición de tipo prohibida (${curType} -> ${input.bpType}).`
          );
        }
      }

      if (
        input.currencyCode !== undefined &&
        input.currencyCode.trim() !== String(cur.currency_code).trim() &&
        hasTx
      ) {
        const curCurr = String(cur.currency_code).trim();
        const nextCurr = input.currencyCode.trim();
        // Solo se permite pasar de moneda única hacia 'ALL'; nunca 'ALL' -> única ni FX A -> FX B
        if (nextCurr !== 'ALL' || curCurr === 'ALL') {
          throw new Mod07ApiError(
            409,
            'BP_IMMUTABLE_CURRENCY',
            `No se puede cambiar la moneda de '${curCurr}' a '${nextCurr}' tras registrar transacciones.`
          );
        }
      }

      const nextType = (input.bpType ?? String(cur.bp_type)) as BpType;
      const nextConsolidatingId =
        input.consolidatingBpId !== undefined
          ? input.consolidatingBpId
          : cur.consolidating_bp_id !== null
            ? Number(cur.consolidating_bp_id)
            : null;
      await this.validateConsolidationHierarchyInTx(
        client,
        ctx.companyId,
        bpId,
        nextType,
        nextConsolidatingId
      );

      let nextCtrlId =
        cur.control_account_id !== null ? Number(cur.control_account_id) : null;
      let nextCtrlCode = cur.control_account_code
        ? String(cur.control_account_code)
        : null;
      if (input.controlAccountId !== undefined || input.controlAccountCode !== undefined) {
        const resolved = await this.resolveControlAccountInTx(client, ctx, {
          bpType: nextType,
          controlAccountId: input.controlAccountId,
          controlAccountCode: input.controlAccountCode,
        });
        nextCtrlId = resolved.accountId;
        nextCtrlCode = resolved.accountCode;
      }

      const fiscalNorm = this.validateAndNormalizeBpFiscalInput({
        taxDocType:
          input.taxDocType ??
          ((cur.tax_doc_type ? String(cur.tax_doc_type) : 'RUC') as PyTaxDocType),
        taxId:
          input.taxId !== undefined
            ? input.taxId
            : cur.tax_id
              ? String(cur.tax_id)
              : null,
        vendorTimbradoNumber:
          input.vendorTimbradoNumber !== undefined
            ? input.vendorTimbradoNumber
            : cur.vendor_timbrado_number
              ? String(cur.vendor_timbrado_number)
              : null,
        vendorTimbradoValidTo:
          input.vendorTimbradoValidTo !== undefined
            ? input.vendorTimbradoValidTo
            : cur.vendor_timbrado_valid_to
              ? isoDate(cur.vendor_timbrado_valid_to)
              : null,
      });

      if (
        fiscalNorm.taxDocType !== 'INNOMINADO' &&
        fiscalNorm.normalizedTaxId &&
        fiscalNorm.normalizedTaxId.trim().length > 0
      ) {
        const cleanTaxId = fiscalNorm.normalizedTaxId.trim();
        const dupTax = await client.query(
          `SELECT bp_code FROM bp_master
           WHERE company_id = $1
             AND bp_id <> $2
             AND tax_id IS NOT NULL
             AND LOWER(TRIM(tax_id)) = LOWER($3)
           LIMIT 1`,
          [ctx.companyId, bpId, cleanTaxId]
        );
        if (dupTax.rows.length) {
          throw new Mod07ApiError(
            409,
            'BP_DUPLICATE_TAX_ID',
            `Ya existe otro socio ('${String(dupTax.rows[0].bp_code)}') con el documento '${cleanTaxId}'.`
          );
        }
      }

      const upd = await client.query(
        `UPDATE bp_master SET
           bp_code = $3,
           bp_type = $4,
           bp_name = $5,
           foreign_name = $6,
           currency_code = $7,
           tax_id = $8,
           tax_doc_type = $9,
           py_taxpayer_type = $10,
           credit_limit_enforcement = $11,
           payment_condition_code = $12,
           default_wht_code = $13,
           vendor_timbrado_number = $14,
           vendor_timbrado_valid_to = $15::DATE,
           py_department_code = $16,
           py_city_name = $17,
           wht_liable = $18,
           credit_limit_lc = $19,
           commitment_limit_lc = $20,
           dunning_term_id = $21,
           interest_rate_pct = $22,
           consolidating_bp_id = $23,
           consolidation_type = $24,
           control_account_id = $25,
           control_account_code = $26,
           payment_block_code = $27,
           is_single_payment = $28,
           is_active = $29,
           is_frozen = $30,
           frozen_from = $31::DATE,
           frozen_to = $32::DATE,
           frozen_remarks = $33,
           properties_flags = $34,
           remarks = $35,
           updated_at = NOW(),
           updated_by = $36,
           version = version + 1
         WHERE company_id = $1 AND bp_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          bpId,
          input.bpCode?.trim() ?? String(cur.bp_code),
          nextType,
          input.bpName?.trim() ?? String(cur.bp_name),
          input.foreignName !== undefined ? input.foreignName : cur.foreign_name,
          input.currencyCode?.trim() ?? String(cur.currency_code).trim(),
          fiscalNorm.normalizedTaxId,
          fiscalNorm.taxDocType,
          input.pyTaxpayerType ?? (cur.py_taxpayer_type ? String(cur.py_taxpayer_type) : 'CONTRIBUYENTE_IRE_IVA'),
          input.creditLimitEnforcement ?? (cur.credit_limit_enforcement ? String(cur.credit_limit_enforcement) : 'WARN'),
          input.paymentConditionCode ?? (cur.payment_condition_code ? String(cur.payment_condition_code) : 'CONTADO'),
          input.defaultWhtCode !== undefined ? input.defaultWhtCode : cur.default_wht_code,
          fiscalNorm.normalizedVendorTimbrado,
          fiscalNorm.normalizedVendorValidTo,
          input.pyDepartmentCode !== undefined ? input.pyDepartmentCode : cur.py_department_code,
          input.pyCityName !== undefined ? input.pyCityName : cur.py_city_name,
          input.whtLiable !== undefined ? input.whtLiable : Boolean(cur.wht_liable),
          input.creditLimitLc ?? String(cur.credit_limit_lc ?? '0'),
          input.commitmentLimitLc ?? String(cur.commitment_limit_lc ?? '0'),
          input.dunningTermId !== undefined
            ? input.dunningTermId
            : cur.dunning_term_id,
          input.interestRatePct ?? String(cur.interest_rate_pct ?? '0'),
          nextConsolidatingId,
          input.consolidationType !== undefined
            ? input.consolidationType
            : cur.consolidation_type,
          nextCtrlId,
          nextCtrlCode,
          input.paymentBlockCode !== undefined
            ? input.paymentBlockCode
            : cur.payment_block_code,
          input.isSinglePayment !== undefined
            ? input.isSinglePayment
            : Boolean(cur.is_single_payment),
          input.isActive !== undefined ? input.isActive : Boolean(cur.is_active),
          input.isFrozen !== undefined ? input.isFrozen : Boolean(cur.is_frozen),
          input.frozenFrom !== undefined ? input.frozenFrom : cur.frozen_from,
          input.frozenTo !== undefined ? input.frozenTo : cur.frozen_to,
          input.frozenRemarks !== undefined
            ? input.frozenRemarks
            : cur.frozen_remarks,
          input.propertiesFlags ?? (Array.isArray(cur.properties_flags) ? cur.properties_flags : []),
          input.remarks !== undefined ? input.remarks : cur.remarks,
          ctx.userId,
        ]
      );
      return this.hydrateBpDtoInTx(client, upd.rows[0]);
    });
  }

  async convertLeadToCustomer(
    ctx: Mod02Context,
    bpId: number,
    input: {
      taxId?: string;
      taxDocType?: PyTaxDocType;
      controlAccountId?: number | null;
      controlAccountCode?: string | null;
      creditLimitLc?: string;
    }
  ): Promise<BpMasterDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, bpId]
      );
      if (!curRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_NOT_FOUND', `Socio #${bpId} no encontrado.`);
      }
      const cur = curRes.rows[0];
      if (String(cur.bp_type) !== 'LEAD') {
        throw new Mod07ApiError(
          409,
          'BP_NOT_A_LEAD',
          `El socio '${cur.bp_code}' tiene tipo '${cur.bp_type}', solo LEAD puede convertirse a CUSTOMER.`
        );
      }
      const taxDocType =
        input.taxDocType ??
        ((cur.tax_doc_type ? String(cur.tax_doc_type) : 'RUC') as PyTaxDocType);
      const nextTaxIdRaw = (input.taxId ?? (cur.tax_id ? String(cur.tax_id) : '')).trim();
      if (!nextTaxIdRaw && taxDocType !== 'INNOMINADO') {
        throw new Mod07ApiError(
          422,
          'BP_TAX_ID_REQUIRED',
          'Debe informar taxId (RUC/CI) para convertir el Lead a Cliente.'
        );
      }
      const fiscalNorm = this.validateAndNormalizeBpFiscalInput({
        taxDocType,
        taxId: nextTaxIdRaw,
      });
      const nextTaxId = fiscalNorm.normalizedTaxId ?? nextTaxIdRaw;
      if (fiscalNorm.taxDocType !== 'INNOMINADO' && nextTaxId.trim().length > 0) {
        const dupTax = await client.query(
          `SELECT bp_code FROM bp_master
           WHERE company_id = $1
             AND bp_id <> $2
             AND tax_id IS NOT NULL
             AND LOWER(TRIM(tax_id)) = LOWER($3)
           LIMIT 1`,
          [ctx.companyId, bpId, nextTaxId.trim()]
        );
        if (dupTax.rows.length) {
          throw new Mod07ApiError(
            409,
            'BP_DUPLICATE_TAX_ID',
            `Ya existe otro socio ('${String(dupTax.rows[0].bp_code)}') con el documento '${nextTaxId.trim()}'.`
          );
        }
      }
      const ctrl = await this.resolveControlAccountInTx(client, ctx, {
        bpType: 'CUSTOMER',
        controlAccountId:
          input.controlAccountId ??
          (cur.control_account_id !== null ? Number(cur.control_account_id) : null),
        controlAccountCode:
          input.controlAccountCode ??
          (cur.control_account_code ? String(cur.control_account_code) : '1.1.02.001'),
      });
      if (!ctrl.accountId) {
        throw new Mod07ApiError(
          422,
          'BP_CONTROL_ACCOUNT_REQUIRED',
          'Se requiere cuenta asociada CxC válida.'
        );
      }
      const upd = await client.query(
        `UPDATE bp_master SET
           bp_type = 'CUSTOMER',
           tax_id = $3,
           tax_doc_type = $4,
           control_account_id = $5,
           control_account_code = $6,
           credit_limit_lc = $7,
           updated_at = NOW(),
           updated_by = $8,
           version = version + 1
         WHERE company_id = $1 AND bp_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          bpId,
          nextTaxId,
          fiscalNorm.taxDocType,
          ctrl.accountId,
          ctrl.accountCode,
          input.creditLimitLc ?? String(cur.credit_limit_lc ?? '0'),
          ctx.userId,
        ]
      );
      return this.hydrateBpDtoInTx(client, upd.rows[0]);
    });
  }

  async getConsolidatedBalanceSummaryInTx(
    client: PoolClient,
    companyId: number,
    bpId: number,
    additionalExposureLc = '0'
  ): Promise<BpBalanceSummaryDto> {
    const settingsRes = await client.query(
      `SELECT decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
      [companyId]
    );
    const dec = Number(settingsRes.rows[0]?.decimals_amounts ?? 2);

    const selfRes = await client.query(
      `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
      [companyId, bpId]
    );
    if (!selfRes.rows.length) {
      throw new Mod07ApiError(404, 'BP_NOT_FOUND', `Socio #${bpId} no encontrado.`);
    }
    const selfRow = selfRes.rows[0];
    const rootBpId =
      selfRow.consolidating_bp_id !== null && selfRow.consolidating_bp_id !== undefined
        ? Number(selfRow.consolidating_bp_id)
        : bpId;

    const rootRes = await client.query(
      `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
      [companyId, rootBpId]
    );
    const rootRow = rootRes.rows[0] ?? selfRow;

    const familyRes = await client.query(
      `SELECT bp_id, balance_lc, deliveries_balance_lc, orders_balance_lc, uncollected_checks_lc
       FROM bp_master
       WHERE company_id = $1 AND (bp_id = $2 OR consolidating_bp_id = $2)`,
      [companyId, rootBpId]
    );
    const childBpIds = familyRes.rows
      .map((r) => Number(r.bp_id))
      .filter((id) => id !== rootBpId);

    let consAcct = ErpDecimal.zero(4);
    let consDeliv = ErpDecimal.zero(4);
    let consOrd = ErpDecimal.zero(4);
    let consChecks = ErpDecimal.zero(4);

    for (const member of familyRes.rows) {
      consAcct = consAcct.add(ErpDecimal.from(String(member.balance_lc ?? '0'), 4));
      consDeliv = consDeliv.add(
        ErpDecimal.from(String(member.deliveries_balance_lc ?? '0'), 4)
      );
      consOrd = consOrd.add(ErpDecimal.from(String(member.orders_balance_lc ?? '0'), 4));
      consChecks = consChecks.add(
        ErpDecimal.from(String(member.uncollected_checks_lc ?? '0'), 4)
      );
    }

    const extra = ErpDecimal.from(additionalExposureLc, 4);
    const totalExposure = consAcct.add(consDeliv).add(consOrd).add(extra);
    const limitLc = ErpDecimal.from(String(rootRow.credit_limit_lc ?? '0'), 4);
    const available = limitLc.gt(0) ? limitLc.sub(totalExposure) : ErpDecimal.zero(4);
    const exceeded = limitLc.gt(0) && totalExposure.gt(limitLc);

    return {
      bpId,
      bpCode: String(selfRow.bp_code),
      bpName: String(selfRow.bp_name),
      bpType: String(selfRow.bp_type) as BpType,
      consolidatingBpId:
        selfRow.consolidating_bp_id !== null && selfRow.consolidating_bp_id !== undefined
          ? Number(selfRow.consolidating_bp_id)
          : null,
      consolidationType: selfRow.consolidation_type
        ? (String(selfRow.consolidation_type) as BpConsolidationType)
        : null,
      childBpIds,
      accountBalanceLc: ErpDecimal.from(String(selfRow.balance_lc ?? '0'), 4).toFixed(dec),
      accountBalanceSc: ErpDecimal.from(String(selfRow.balance_sc ?? '0'), 4).toFixed(2),
      deliveriesBalanceLc: ErpDecimal.from(
        String(selfRow.deliveries_balance_lc ?? '0'),
        4
      ).toFixed(dec),
      ordersBalanceLc: ErpDecimal.from(
        String(selfRow.orders_balance_lc ?? '0'),
        4
      ).toFixed(dec),
      uncollectedChecksLc: ErpDecimal.from(
        String(selfRow.uncollected_checks_lc ?? '0'),
        4
      ).toFixed(dec),
      creditLimitLc: limitLc.toFixed(dec),
      commitmentLimitLc: ErpDecimal.from(
        String(rootRow.commitment_limit_lc ?? '0'),
        4
      ).toFixed(dec),
      consolidatedAccountBalanceLc: consAcct.toFixed(dec),
      consolidatedExposureLc: totalExposure.toFixed(dec),
      availableCreditLc: available.toFixed(dec),
      isCreditLimitExceeded: exceeded,
      avgPaymentDelayDays: Number(selfRow.avg_payment_delay_days ?? 0),
    };
  }

  async getBalanceSummary(
    ctx: Mod02Context,
    bpId: number,
    additionalExposureLc = '0'
  ): Promise<BpBalanceSummaryDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.getConsolidatedBalanceSummaryInTx(
        client,
        ctx.companyId,
        bpId,
        additionalExposureLc
      )
    );
  }

  async evaluatePartnerCreditExposure(
    ctx: Mod02Context,
    bpId: number,
    additionalAmountLc = '0'
  ): Promise<BpCreditEvaluationDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settingsRes = await client.query(
        `SELECT decimals_amounts FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const dec = Number(settingsRes.rows[0]?.decimals_amounts ?? 0);

      const bpRes = await client.query(
        `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_NOT_FOUND', `Socio #${bpId} no encontrado.`);
      }
      const row = bpRes.rows[0];
      const rootBpId =
        row.consolidating_bp_id !== null && row.consolidating_bp_id !== undefined
          ? Number(row.consolidating_bp_id)
          : bpId;

      const rootRes =
        rootBpId === bpId
          ? bpRes
          : await client.query(
              `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
              [ctx.companyId, rootBpId]
            );
      const rootRow = rootRes.rows[0] ?? row;

      const familyRes = await client.query(
        `SELECT balance_lc, deliveries_balance_lc, orders_balance_lc, uncollected_checks_lc
         FROM bp_master
         WHERE company_id = $1 AND (bp_id = $2 OR consolidating_bp_id = $2)`,
        [ctx.companyId, rootBpId]
      );

      let bal = ErpDecimal.zero(4);
      let ord = ErpDecimal.zero(4);
      let deliv = ErpDecimal.zero(4);
      let checks = ErpDecimal.zero(4);
      for (const m of familyRes.rows) {
        bal = bal.add(ErpDecimal.from(String(m.balance_lc ?? '0'), 4));
        ord = ord.add(ErpDecimal.from(String(m.orders_balance_lc ?? '0'), 4));
        deliv = deliv.add(ErpDecimal.from(String(m.deliveries_balance_lc ?? '0'), 4));
        checks = checks.add(ErpDecimal.from(String(m.uncollected_checks_lc ?? '0'), 4));
      }

      const addDec = ErpDecimal.from(additionalAmountLc || '0', 4);
      const projected = bal.add(ord).add(deliv).add(checks).add(addDec);
      const limit = ErpDecimal.from(String(rootRow.credit_limit_lc ?? '0'), 4);
      const commitLimit = ErpDecimal.from(String(rootRow.commitment_limit_lc ?? '0'), 4);
      const available = limit.gt(0) ? limit.sub(projected) : ErpDecimal.zero(4);
      const enforcement = (
        rootRow.credit_limit_enforcement ? String(rootRow.credit_limit_enforcement) : 'WARN'
      ) as PyCreditEnforcement;

      let action: 'ALLOW' | 'WARN' | 'BLOCK' = 'ALLOW';
      let allowed = true;
      let reason: string | null = null;

      if (limit.gt(0) && projected.gt(limit)) {
        if (enforcement === 'BLOCK') {
          action = 'BLOCK';
          allowed = false;
          reason = `Exposición proyectada (${projected.toFixed(dec)} Gs.) supera el límite de crédito autorizado (${limit.toFixed(dec)} Gs.) para ${String(row.bp_name)}.`;
        } else if (enforcement === 'WARN') {
          action = 'WARN';
          allowed = true;
          reason = `Advertencia: la operación excede el límite de crédito (${limit.toFixed(dec)} Gs.).`;
        } else {
          action = 'ALLOW';
          allowed = true;
        }
      }

      return {
        bpId,
        bpCode: String(row.bp_code),
        bpName: String(row.bp_name),
        creditLimitLc: limit.toFixed(dec),
        commitmentLimitLc: commitLimit.toFixed(dec),
        currentBalanceLc: bal.toFixed(dec),
        ordersBalanceLc: ord.toFixed(dec),
        deliveriesBalanceLc: deliv.toFixed(dec),
        uncollectedChecksLc: checks.toFixed(dec),
        additionalAmountLc: addDec.toFixed(dec),
        projectedExposureLc: projected.toFixed(dec),
        availableCreditLc: available.toFixed(dec),
        enforcement,
        action,
        allowed,
        reason,
      };
    });
  }

  async getStatementOfAccount(
    ctx: Mod02Context,
    bpId: number,
    filters?: { openOnly?: boolean; fromDate?: string; toDate?: string }
  ): Promise<{
    bpId: number;
    bpCode: string;
    bpName: string;
    currentBalanceLc: string;
    lines: Array<{
      transId: number;
      lineId: number;
      postingDate: string;
      dueDate: string | null;
      sourceObjType: number;
      sourceDocEntry: number | null;
      ref1: string | null;
      memo: string;
      debitLc: string;
      creditLc: string;
      openBalanceLc: string;
      runningBalanceLc: string;
    }>;
  }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT bp_id, bp_code, bp_name, balance_lc FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_NOT_FOUND', `Socio #${bpId} no encontrado.`);
      }
      const bp = bpRes.rows[0];
      const clauses = ['jel.company_id = $1', 'jel.bp_id = $2'];
      const params: unknown[] = [ctx.companyId, bpId];
      if (filters?.fromDate) {
        params.push(filters.fromDate);
        clauses.push(`je.posting_date >= $${params.length}::DATE`);
      }
      if (filters?.toDate) {
        params.push(filters.toDate);
        clauses.push(`je.posting_date <= $${params.length}::DATE`);
      }
      if (filters?.openOnly) {
        clauses.push(`(jel.bal_due_debit_lc > 0 OR jel.bal_due_credit_lc > 0)`);
      }

      const res = await client.query(
        `SELECT jel.trans_id, jel.line_id, je.posting_date, COALESCE(jel.due_date, je.due_date) AS due_date,
                je.source_obj_type, je.source_doc_entry, je.ref1, jel.line_memo,
                jel.debit_lc, jel.credit_lc, jel.bal_due_debit_lc, jel.bal_due_credit_lc
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY je.posting_date ASC, jel.trans_id ASC, jel.line_id ASC`,
        params
      );

      let running = ErpDecimal.zero(4);
      const lines = res.rows.map((r) => {
        const d = ErpDecimal.from(String(r.debit_lc), 4);
        const c = ErpDecimal.from(String(r.credit_lc), 4);
        running = running.add(d).sub(c);
        const open = ErpDecimal.from(String(r.bal_due_debit_lc), 4).sub(
          ErpDecimal.from(String(r.bal_due_credit_lc), 4)
        );
        return {
          transId: Number(r.trans_id),
          lineId: Number(r.line_id),
          postingDate: isoDate(r.posting_date),
          dueDate: r.due_date ? isoDate(r.due_date) : null,
          sourceObjType: Number(r.source_obj_type),
          sourceDocEntry:
            r.source_doc_entry !== null ? Number(r.source_doc_entry) : null,
          ref1: r.ref1 ? String(r.ref1) : null,
          memo: String(r.line_memo ?? ''),
          debitLc: d.toFixed(2),
          creditLc: c.toFixed(2),
          openBalanceLc: open.toFixed(2),
          runningBalanceLc: running.toFixed(2),
        };
      });

      return {
        bpId,
        bpCode: String(bp.bp_code),
        bpName: String(bp.bp_name),
        currentBalanceLc: ErpDecimal.from(String(bp.balance_lc ?? '0'), 4).toFixed(2),
        lines,
      };
    });
  }

  // --------------------------------------------------------------------------
  // Catálogo de Números de Artículo por SN (OSCN)
  // --------------------------------------------------------------------------
  async listCatalogNumbers(
    ctx: Mod02Context,
    bpId?: number | null
  ): Promise<BpCatalogNumberDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const params: unknown[] = [ctx.companyId];
      let filterSql = '';
      if (bpId) {
        params.push(bpId);
        filterSql = ` AND cn.bp_id = $2`;
      }
      const res = await client.query(
        `SELECT cn.*, bp.bp_code, bp.bp_name, it.name AS item_name
         FROM bp_catalog_numbers cn
         JOIN bp_master bp ON bp.bp_id = cn.bp_id
         LEFT JOIN demo_items it ON it.item_id = cn.item_id
         WHERE cn.company_id = $1${filterSql}
         ORDER BY bp.bp_code ASC, cn.bp_catalog_no ASC`,
        params
      );
      return res.rows.map((r) => ({
        catalogId: Number(r.catalog_id),
        companyId: Number(r.company_id),
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        itemId: Number(r.item_id),
        itemCode: String(r.item_code),
        itemName: String(r.item_name ?? r.item_code),
        bpCatalogNo: String(r.bp_catalog_no),
        bpItemDescription: r.bp_item_description ? String(r.bp_item_description) : null,
        bpBarcode: r.bp_barcode ? String(r.bp_barcode) : null,
        isDefault: Boolean(r.is_default),
      }));
    });
  }

  async upsertCatalogNumber(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      itemId?: number;
      itemCode?: string;
      bpCatalogNo: string;
      bpItemDescription?: string;
      bpBarcode?: string;
      isDefault?: boolean;
    }
  ): Promise<BpCatalogNumberDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = input.bpId
        ? await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, input.bpId]
          )
        : await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
            [ctx.companyId, input.bpCode?.trim() ?? '']
          );
      if (!bpRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_NOT_FOUND', 'Socio de negocios no encontrado.');
      }
      const bp = bpRes.rows[0];

      const itemRes = input.itemId
        ? await client.query(
            `SELECT item_id, item_code, name FROM demo_items WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, input.itemId]
          )
        : await client.query(
            `SELECT item_id, item_code, name FROM demo_items WHERE company_id = $1 AND item_code = $2`,
            [ctx.companyId, input.itemCode?.trim() ?? '']
          );
      if (!itemRes.rows.length) {
        throw new Mod07ApiError(404, 'ITEM_NOT_FOUND', 'Artículo no encontrado.');
      }
      const item = itemRes.rows[0];

      const ins = await client.query(
        `INSERT INTO bp_catalog_numbers (
           company_id, bp_id, item_id, item_code, bp_catalog_no, bp_item_description, bp_barcode, is_default
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (company_id, bp_id, item_id, bp_catalog_no) DO UPDATE SET
           bp_item_description = EXCLUDED.bp_item_description,
           bp_barcode = EXCLUDED.bp_barcode,
           is_default = EXCLUDED.is_default
         RETURNING *`,
        [
          ctx.companyId,
          Number(bp.bp_id),
          Number(item.item_id),
          String(item.item_code),
          input.bpCatalogNo.trim(),
          input.bpItemDescription ?? null,
          input.bpBarcode ?? null,
          Boolean(input.isDefault ?? true),
        ]
      );
      const r = ins.rows[0];
      return {
        catalogId: Number(r.catalog_id),
        companyId: Number(r.company_id),
        bpId: Number(r.bp_id),
        bpCode: String(bp.bp_code),
        bpName: String(bp.bp_name),
        itemId: Number(r.item_id),
        itemCode: String(r.item_code),
        itemName: String(item.name),
        bpCatalogNo: String(r.bp_catalog_no),
        bpItemDescription: r.bp_item_description ? String(r.bp_item_description) : null,
        bpBarcode: r.bp_barcode ? String(r.bp_barcode) : null,
        isDefault: Boolean(r.is_default),
      };
    });
  }

  async resolveCatalogNumberInTx(
    client: PoolClient,
    companyId: number,
    bpId: number,
    bpCatalogNo: string
  ): Promise<{ itemId: number; itemCode: string; bpCatalogNo: string; description: string } | null> {
    const res = await client.query(
      `SELECT cn.item_id, cn.item_code, cn.bp_catalog_no,
              COALESCE(cn.bp_item_description, it.name) AS resolved_desc
       FROM bp_catalog_numbers cn
       LEFT JOIN demo_items it ON it.item_id = cn.item_id
       WHERE cn.company_id = $1 AND cn.bp_id = $2 AND cn.bp_catalog_no = $3
       ORDER BY cn.is_default DESC LIMIT 1`,
      [companyId, bpId, bpCatalogNo.trim()]
    );
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      itemId: Number(r.item_id),
      itemCode: String(r.item_code),
      bpCatalogNo: String(r.bp_catalog_no),
      description: String(r.resolved_desc ?? r.item_code),
    };
  }

  // --------------------------------------------------------------------------
  // Acuerdos Globales (Blanket Agreements — ObjType 1250000025)
  // --------------------------------------------------------------------------
  private async hydrateBlanketAgreementInTx(
    client: PoolClient,
    hdr: Record<string, unknown>
  ): Promise<BlanketAgreementDto> {
    const agreementId = Number(hdr.agreement_id);
    const companyId = Number(hdr.company_id);

    const [linesRes, schedRes, fulCntRes] = await Promise.all([
      client.query(
        `SELECT * FROM bp_blanket_agreement_lines
         WHERE company_id = $1 AND agreement_id = $2 ORDER BY line_num ASC`,
        [companyId, agreementId]
      ),
      client.query(
        `SELECT * FROM bp_blanket_agreement_schedules
         WHERE company_id = $1 AND agreement_id = $2 ORDER BY line_num ASC, schedule_seq ASC`,
        [companyId, agreementId]
      ),
      client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bp_blanket_agreement_fulfillments
         WHERE company_id = $1 AND agreement_id = $2`,
        [companyId, agreementId]
      ),
    ]);

    const schedByLine = new Map<number, BlanketAgreementScheduleDto[]>();
    for (const s of schedRes.rows) {
      const ln = Number(s.line_num);
      const list = schedByLine.get(ln) ?? [];
      list.push({
        scheduleSeq: Number(s.schedule_seq),
        frequency: String(s.frequency) as BlanketAgreementScheduleDto['frequency'],
        fromDate: isoDate(s.from_date),
        toDate: isoDate(s.to_date),
        releaseInfo: s.release_info ? String(s.release_info) : null,
        plannedQty: String(s.planned_qty),
        plannedAmountDoc: String(s.planned_amount_doc),
      });
      schedByLine.set(ln, list);
    }

    const lines: BlanketAgreementLineDto[] = linesRes.rows.map((l) => ({
      agreementId,
      lineNum: Number(l.line_num),
      itemId: l.item_id !== null ? Number(l.item_id) : null,
      itemCode: l.item_code ? String(l.item_code) : null,
      description: l.description ? String(l.description) : null,
      uomCode: l.uom_code ? String(l.uom_code) : null,
      plannedQty: String(l.planned_qty),
      unitPriceDoc: String(l.unit_price_doc),
      cumulOrderedQty: String(l.cumul_ordered_qty),
      cumulDeliveredQty: String(l.cumul_delivered_qty),
      cumulInvoicedQty: String(l.cumul_invoiced_qty),
      cumulReturnedQty: String(l.cumul_returned_qty ?? '0'),
      openQty: String(l.open_qty),
      plannedAmountDoc: String(l.planned_amount_doc),
      discountPct: String(l.discount_pct),
      cumulOrderedAmtDoc: String(l.cumul_ordered_amt_doc),
      cumulDeliveredAmtDoc: String(l.cumul_delivered_amt_doc),
      cumulInvoicedAmtDoc: String(l.cumul_invoiced_amt_doc),
      cumulReturnedAmtDoc: String(l.cumul_returned_amt_doc ?? '0'),
      openAmountDoc: String(l.open_amount_doc),
      warehouseCode: l.warehouse_code ? String(l.warehouse_code) : null,
      schedules: schedByLine.get(Number(l.line_num)) ?? [],
    }));

    return {
      agreementId,
      companyId,
      agreementNum: Number(hdr.agreement_num),
      agreementScope: String(hdr.agreement_scope) as BlanketAgreementScope,
      agreementType: String(hdr.agreement_type) as BlanketAgreementType,
      agreementMethod: String(hdr.agreement_method) as BlanketAgreementMethod,
      status: String(hdr.status) as BlanketAgreementStatus,
      bpId: Number(hdr.bp_id),
      bpCode: String(hdr.bp_code),
      bpName: String(hdr.bp_name),
      currencyCode: String(hdr.currency_code).trim(),
      description: hdr.description ? String(hdr.description) : null,
      startDate: isoDate(hdr.start_date),
      endDate: isoDate(hdr.end_date),
      signingDate: hdr.signing_date ? isoDate(hdr.signing_date) : null,
      terminationDate: hdr.termination_date ? isoDate(hdr.termination_date) : null,
      paymentTermsId:
        hdr.payment_terms_id !== null ? Number(hdr.payment_terms_id) : null,
      ignorePricesInAgr: Boolean(hdr.ignore_prices_in_agr),
      renewalReminder: Boolean(hdr.renewal_reminder),
      remindDaysBefore: Number(hdr.remind_days_before ?? 30),
      remarks: hdr.remarks ? String(hdr.remarks) : null,
      lines,
      fulfillmentCount: Number(fulCntRes.rows[0]?.cnt ?? 0),
    };
  }

  async listBlanketAgreements(
    ctx: Mod02Context,
    filters?: { bpId?: number; scope?: BlanketAgreementScope }
  ): Promise<BlanketAgreementDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const clauses = ['company_id = $1'];
      const params: unknown[] = [ctx.companyId];
      if (filters?.bpId) {
        params.push(filters.bpId);
        clauses.push(`bp_id = $${params.length}`);
      }
      if (filters?.scope) {
        params.push(filters.scope);
        clauses.push(`agreement_scope = $${params.length}`);
      }
      const res = await client.query(
        `SELECT * FROM bp_blanket_agreements WHERE ${clauses.join(' AND ')} ORDER BY agreement_id DESC`,
        params
      );
      const out: BlanketAgreementDto[] = [];
      for (const r of res.rows) {
        out.push(await this.hydrateBlanketAgreementInTx(client, r));
      }
      return out;
    });
  }

  async createBlanketAgreement(
    ctx: Mod02Context,
    input: {
      agreementScope: BlanketAgreementScope;
      agreementType: BlanketAgreementType;
      agreementMethod: BlanketAgreementMethod;
      bpId?: number;
      bpCode?: string;
      currencyCode: string;
      description?: string;
      startDate: string;
      endDate: string;
      signingDate?: string;
      paymentTermsId?: number | null;
      ignorePricesInAgr?: boolean;
      renewalReminder?: boolean;
      remindDaysBefore?: number;
      remarks?: string;
      status?: 'DRAFT' | 'APPROVED';
      lines: Array<{
        itemId?: number;
        itemCode?: string;
        description?: string;
        uomCode?: string;
        plannedQty?: string;
        unitPriceDoc?: string;
        plannedAmountDoc?: string;
        discountPct?: string;
        warehouseCode?: string;
        schedules?: Array<{
          frequency: BlanketAgreementScheduleDto['frequency'];
          fromDate: string;
          toDate: string;
          plannedQty?: string;
          plannedAmountDoc?: string;
        }>;
      }>;
    }
  ): Promise<BlanketAgreementDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    if (!input.lines.length) {
      throw new Mod07ApiError(422, 'BP_AGREEMENT_NO_LINES', 'Debe especificar al menos una línea.');
    }
    if (input.startDate > input.endDate) {
      throw new Mod07ApiError(422, 'BP_AGREEMENT_INVALID_DATES', 'startDate debe ser <= endDate.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = input.bpId
        ? await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, input.bpId]
          )
        : await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
            [ctx.companyId, input.bpCode?.trim() ?? '']
          );
      if (!bpRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_NOT_FOUND', 'Socio de negocios no encontrado.');
      }
      const bp = bpRes.rows[0];

      const numRes = await client.query(
        `SELECT COALESCE(MAX(agreement_num), 0)::BIGINT + 1 AS next_num
         FROM bp_blanket_agreements WHERE company_id = $1`,
        [ctx.companyId]
      );
      const agreementNum = Number(numRes.rows[0].next_num);

      const hdrIns = await client.query(
        `INSERT INTO bp_blanket_agreements (
           company_id, series_id, agreement_num, agreement_scope, agreement_type,
           agreement_method, status, bp_id, bp_code, bp_name, currency_code,
           description, start_date, end_date, signing_date, payment_terms_id,
           ignore_prices_in_agr, renewal_reminder, remind_days_before, remarks,
           created_by, updated_by
         ) VALUES (
           $1, 25, $2, $3, $4,
           $5, $6, $7, $8, $9, $10,
           $11, $12::DATE, $13::DATE, $14::DATE, $15,
           $16, $17, $18, $19, $20, $20
         ) RETURNING *`,
        [
          ctx.companyId,
          agreementNum,
          input.agreementScope,
          input.agreementType,
          input.agreementMethod,
          input.status ?? 'DRAFT',
          Number(bp.bp_id),
          String(bp.bp_code),
          String(bp.bp_name),
          input.currencyCode.trim().toUpperCase(),
          input.description ?? null,
          input.startDate,
          input.endDate,
          input.signingDate ?? input.startDate,
          input.paymentTermsId ?? null,
          Boolean(input.ignorePricesInAgr),
          Boolean(input.renewalReminder),
          input.remindDaysBefore ?? 30,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const agreementId = Number(hdrIns.rows[0].agreement_id);

      for (let i = 0; i < input.lines.length; i++) {
        const line = input.lines[i];
        let itemId = line.itemId ?? null;
        let itemCode = line.itemCode?.trim() ?? null;
        let desc = line.description ?? null;
        if (itemCode || itemId) {
          await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
          const itRes = itemId
            ? await client.query(
                `SELECT item_id, item_code, name FROM demo_items WHERE company_id = $1 AND item_id = $2`,
                [ctx.companyId, itemId]
              )
            : await client.query(
                `SELECT item_id, item_code, name FROM demo_items WHERE company_id = $1 AND item_code = $2`,
                [ctx.companyId, itemCode]
              );
          if (itRes.rows.length) {
            itemId = Number(itRes.rows[0].item_id);
            itemCode = String(itRes.rows[0].item_code);
            desc = desc ?? String(itRes.rows[0].name);
          }
        }
        const plannedQty = line.plannedQty ?? '0';
        const plannedAmt = line.plannedAmountDoc ?? '0';
        const lineNum = i + 1;
        await client.query(
          `INSERT INTO bp_blanket_agreement_lines (
             agreement_id, line_num, company_id, item_id, item_code, description, uom_code,
             planned_qty, unit_price_doc, open_qty, planned_amount_doc, discount_pct,
             open_amount_doc, warehouse_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $8, $10, $11, $10, $12)`,
          [
            agreementId,
            lineNum,
            ctx.companyId,
            itemId,
            itemCode,
            desc,
            line.uomCode ?? 'UN',
            plannedQty,
            line.unitPriceDoc ?? '0',
            plannedAmt,
            line.discountPct ?? '0',
            line.warehouseCode ?? 'WH-01',
          ]
        );

        for (let s = 0; s < (line.schedules ?? []).length; s++) {
          const sc = line.schedules![s];
          await client.query(
            `INSERT INTO bp_blanket_agreement_schedules (
               agreement_id, line_num, schedule_seq, company_id, frequency,
               from_date, to_date, planned_qty, planned_amount_doc
             ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE, $8, $9)`,
            [
              agreementId,
              lineNum,
              s + 1,
              ctx.companyId,
              sc.frequency,
              sc.fromDate,
              sc.toDate,
              sc.plannedQty ?? '0',
              sc.plannedAmountDoc ?? '0',
            ]
          );
        }
      }

      return this.hydrateBlanketAgreementInTx(client, hdrIns.rows[0]);
    });
  }

  async transitionBlanketAgreementStatus(
    ctx: Mod02Context,
    agreementId: number,
    action: 'APPROVE' | 'HOLD' | 'TERMINATE' | 'CANCEL'
  ): Promise<BlanketAgreementDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM bp_blanket_agreements WHERE company_id = $1 AND agreement_id = $2 FOR UPDATE`,
        [ctx.companyId, agreementId]
      );
      if (!curRes.rows.length) {
        throw new Mod07ApiError(
          404,
          'BP_AGREEMENT_NOT_FOUND',
          `Acuerdo global #${agreementId} no encontrado.`
        );
      }
      const cur = curRes.rows[0];
      const statusMap: Record<typeof action, BlanketAgreementStatus> = {
        APPROVE: 'APPROVED',
        HOLD: 'ON_HOLD',
        TERMINATE: 'TERMINATED',
        CANCEL: 'CANCELLED',
      };
      const nextStatus = statusMap[action];

      if (action === 'CANCEL') {
        const fulRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM bp_blanket_agreement_fulfillments WHERE company_id = $1 AND agreement_id = $2`,
          [ctx.companyId, agreementId]
        );
        if (Number(fulRes.rows[0]?.cnt ?? 0) > 0) {
          throw new Mod07ApiError(
            409,
            'BP_BLANKET_HAS_FULFILLMENTS',
            'Un acuerdo global con documentos vinculados no puede cancelarse; use TERMINATE.'
          );
        }
      }

      const upd = await client.query(
        `UPDATE bp_blanket_agreements SET
           status = $3,
           termination_date = CASE WHEN $5::TEXT = 'TERMINATED' THEN CURRENT_DATE ELSE termination_date END,
           updated_at = NOW(),
           updated_by = $4,
           version = version + 1
         WHERE company_id = $1 AND agreement_id = $2
         RETURNING *`,
        [ctx.companyId, agreementId, nextStatus, ctx.userId, nextStatus]
      );
      return this.hydrateBlanketAgreementInTx(client, upd.rows[0]);
    });
  }

  async getBlanketAgreementFulfillment(
    ctx: Mod02Context,
    agreementId: number
  ): Promise<{
    agreement: BlanketAgreementDto;
    fulfillments: Array<{
      fulfillmentId: number;
      agreementLineNum: number;
      docObjType: number;
      docEntry: number;
      docLineNum: number;
      postingDate: string;
      fulfilledQty: string;
      fulfilledAmountDoc: string;
    }>;
  }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrRes = await client.query(
        `SELECT * FROM bp_blanket_agreements WHERE company_id = $1 AND agreement_id = $2`,
        [ctx.companyId, agreementId]
      );
      if (!hdrRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_AGREEMENT_NOT_FOUND', 'Acuerdo global no encontrado.');
      }
      const agreement = await this.hydrateBlanketAgreementInTx(client, hdrRes.rows[0]);
      const fRes = await client.query(
        `SELECT * FROM bp_blanket_agreement_fulfillments
         WHERE company_id = $1 AND agreement_id = $2
         ORDER BY fulfillment_id ASC`,
        [ctx.companyId, agreementId]
      );
      return {
        agreement,
        fulfillments: fRes.rows.map((f) => ({
          fulfillmentId: Number(f.fulfillment_id),
          agreementLineNum: Number(f.agreement_line_num),
          docObjType: Number(f.doc_obj_type),
          docEntry: Number(f.doc_entry),
          docLineNum: Number(f.doc_line_num),
          postingDate: isoDate(f.posting_date),
          fulfilledQty: String(f.fulfilled_qty),
          fulfilledAmountDoc: String(f.fulfilled_amount_doc),
        })),
      };
    });
  }

  /**
   * Integración transaccional con documentos O2C/P2P:
   * - Evita doble conteo entre Pedido -> Entrega -> Factura usando:
   *   cumul_effective_qty = GREATEST(cumul_ordered_qty, cumul_delivered_qty, cumul_invoiced_qty) - cumul_returned_qty
   *   open_qty = GREATEST(0, planned_qty - cumul_effective_qty)
   * - Si Devolución / NC (16/14/21/19): incrementa cumul_returned_qty, reabriendo open_qty.
   */
  async applyBlanketAgreementLineInTx(
    client: PoolClient,
    companyId: number,
    input: {
      agreementId?: number | null;
      bpId: number;
      scope: BlanketAgreementScope;
      itemId: number | null;
      postingDate: string;
      docObjType: number;
      docEntry: number;
      docLineNum: number;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      quantity: string;
      lineTotalDoc?: string;
    }
  ): Promise<{
    agreementId: number;
    agreementLineNum: number;
    unitPriceOverride: string | null;
    discountPctOverride: string | null;
  } | null> {
    if (!input.itemId) return null;

    let agrRes;
    if (input.agreementId) {
      agrRes = await client.query(
        `SELECT * FROM bp_blanket_agreements
         WHERE company_id = $1 AND agreement_id = $2 AND status = 'APPROVED'
           AND $3::DATE BETWEEN start_date AND end_date
         FOR UPDATE`,
        [companyId, input.agreementId, input.postingDate]
      );
    } else {
      agrRes = await client.query(
        `SELECT DISTINCT ba.*
         FROM bp_blanket_agreements ba
         JOIN bp_blanket_agreement_lines bal ON bal.agreement_id = ba.agreement_id
         WHERE ba.company_id = $1 AND ba.bp_id = $2 AND ba.agreement_scope = $3
           AND ba.status = 'APPROVED'
           AND $4::DATE BETWEEN ba.start_date AND ba.end_date
           AND bal.item_id = $5
         ORDER BY ba.agreement_id ASC LIMIT 1`,
        [companyId, input.bpId, input.scope, input.postingDate, input.itemId]
      );
    }
    if (!agrRes.rows.length) return null;
    const agr = agrRes.rows[0];
    const agreementId = Number(agr.agreement_id);

    const lineRes = await client.query(
      `SELECT * FROM bp_blanket_agreement_lines
       WHERE company_id = $1 AND agreement_id = $2 AND item_id = $3
       ORDER BY line_num ASC LIMIT 1 FOR UPDATE`,
      [companyId, agreementId, input.itemId]
    );
    if (!lineRes.rows.length) return null;
    const ln = lineRes.rows[0];
    const agrLineNum = Number(ln.line_num);
    const reqQty = ErpDecimal.from(input.quantity, 6);
    const reqAmt = ErpDecimal.from(input.lineTotalDoc ?? '0', 4);
    const openQty = ErpDecimal.from(String(ln.open_qty), 6);
    const isSpecific = String(agr.agreement_type) === 'SPECIFIC';
    const isReturnOrCredit = [14, 16, 19, 21].includes(input.docObjType);
    const isOrder = [17, 22].includes(input.docObjType);
    const isDelivery = [15, 20].includes(input.docObjType);
    const isInvoice = [13, 18].includes(input.docObjType);
    const isCopiedFromLowerStage = Boolean(input.baseObjType && input.baseDocEntry);

    if (
      !isReturnOrCredit &&
      !isCopiedFromLowerStage &&
      isSpecific &&
      String(agr.agreement_method) === 'ITEM' &&
      reqQty.gt(openQty)
    ) {
      throw new Mod07ApiError(
        422,
        'BP_BLANKET_AGREEMENT_EXCEEDED',
        `Cantidad solicitada (${reqQty.toFixed(2)}) excede el saldo abierto del acuerdo (${openQty.toFixed(2)}).`
      );
    }

    let orderedQty = ErpDecimal.from(String(ln.cumul_ordered_qty), 6);
    let deliveredQty = ErpDecimal.from(String(ln.cumul_delivered_qty), 6);
    let invoicedQty = ErpDecimal.from(String(ln.cumul_invoiced_qty), 6);
    let returnedQty = ErpDecimal.from(String(ln.cumul_returned_qty ?? '0'), 6);

    let orderedAmt = ErpDecimal.from(String(ln.cumul_ordered_amt_doc), 4);
    let deliveredAmt = ErpDecimal.from(String(ln.cumul_delivered_amt_doc), 4);
    let invoicedAmt = ErpDecimal.from(String(ln.cumul_invoiced_amt_doc), 4);
    let returnedAmt = ErpDecimal.from(String(ln.cumul_returned_amt_doc ?? '0'), 4);

    if (isOrder) {
      orderedQty = orderedQty.add(reqQty);
      orderedAmt = orderedAmt.add(reqAmt);
    } else if (isDelivery) {
      deliveredQty = deliveredQty.add(reqQty);
      deliveredAmt = deliveredAmt.add(reqAmt);
    } else if (isInvoice) {
      invoicedQty = invoicedQty.add(reqQty);
      invoicedAmt = invoicedAmt.add(reqAmt);
    } else if (isReturnOrCredit) {
      returnedQty = returnedQty.add(reqQty);
      returnedAmt = returnedAmt.add(reqAmt);
    }

    const maxQty = ErpDecimal.from(
      Math.max(
        Number(orderedQty.toFixed(6)),
        Number(deliveredQty.toFixed(6)),
        Number(invoicedQty.toFixed(6))
      ).toFixed(6),
      6
    );
    const effectiveQty = maxQty.sub(returnedQty);
    const plannedQty = ErpDecimal.from(String(ln.planned_qty), 6);
    const nextOpenQty = plannedQty.gt(effectiveQty)
      ? plannedQty.sub(effectiveQty)
      : ErpDecimal.zero(6);

    const maxAmt = ErpDecimal.from(
      Math.max(
        Number(orderedAmt.toFixed(4)),
        Number(deliveredAmt.toFixed(4)),
        Number(invoicedAmt.toFixed(4))
      ).toFixed(4),
      4
    );
    const effectiveAmt = maxAmt.sub(returnedAmt);
    const plannedAmt = ErpDecimal.from(String(ln.planned_amount_doc), 4);
    const nextOpenAmt = plannedAmt.gt(effectiveAmt)
      ? plannedAmt.sub(effectiveAmt)
      : ErpDecimal.zero(4);

    await client.query(
      `UPDATE bp_blanket_agreement_lines SET
         cumul_ordered_qty = $3,
         cumul_delivered_qty = $4,
         cumul_invoiced_qty = $5,
         cumul_returned_qty = $6,
         open_qty = $7,
         cumul_ordered_amt_doc = $8,
         cumul_delivered_amt_doc = $9,
         cumul_invoiced_amt_doc = $10,
         cumul_returned_amt_doc = $11,
         open_amount_doc = $12
       WHERE agreement_id = $1 AND line_num = $2`,
      [
        agreementId,
        agrLineNum,
        orderedQty.toFixed(6),
        deliveredQty.toFixed(6),
        invoicedQty.toFixed(6),
        returnedQty.toFixed(6),
        nextOpenQty.toFixed(6),
        orderedAmt.toFixed(4),
        deliveredAmt.toFixed(4),
        invoicedAmt.toFixed(4),
        returnedAmt.toFixed(4),
        nextOpenAmt.toFixed(4),
      ]
    );

    const signedQty = isReturnOrCredit
      ? `-${reqQty.toFixed(6)}`
      : reqQty.toFixed(6);
    const signedAmt = isReturnOrCredit
      ? `-${reqAmt.toFixed(4)}`
      : reqAmt.toFixed(4);

    await client.query(
      `INSERT INTO bp_blanket_agreement_fulfillments (
         company_id, agreement_id, agreement_line_num, doc_obj_type, doc_entry,
         doc_line_num, base_obj_type, base_doc_entry, posting_date,
         fulfilled_qty, fulfilled_amount_doc
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::DATE, $10, $11)`,
      [
        companyId,
        agreementId,
        agrLineNum,
        input.docObjType,
        input.docEntry,
        input.docLineNum,
        input.baseObjType ?? null,
        input.baseDocEntry ?? null,
        input.postingDate,
        signedQty,
        signedAmt,
      ]
    );

    const useAgrPrice = !Boolean(agr.ignore_prices_in_agr);
    return {
      agreementId,
      agreementLineNum: agrLineNum,
      unitPriceOverride:
        useAgrPrice && String(agr.agreement_method) === 'ITEM'
          ? String(ln.unit_price_doc)
          : null,
      discountPctOverride:
        useAgrPrice && String(agr.agreement_method) === 'MONETARY'
          ? String(ln.discount_pct)
          : null,
    };
  }

  // --------------------------------------------------------------------------
  // Reconciliaciones Internas de SN (Individual y Multi-SN trans_type=321)
  // --------------------------------------------------------------------------
  async listOpenItemsForReconciliation(
    ctx: Mod02Context,
    bpIds: number[]
  ): Promise<BpReconOpenItemDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hasList = bpIds.length > 0;
      const res = await client.query(
        hasList
          ? `SELECT jel.*, je.posting_date, COALESCE(jel.due_date, je.due_date) AS eff_due_date,
                    je.source_obj_type, je.source_doc_entry, je.ref1,
                    coa.account_code, bp.bp_code, bp.bp_name, bp.bp_type
             FROM fin_journal_entry_lines jel
             JOIN fin_journal_entries je ON je.trans_id = jel.trans_id
             JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
             JOIN bp_master bp ON bp.bp_id = jel.bp_id
             WHERE jel.company_id = $1
               AND jel.bp_id = ANY($2::BIGINT[])
               AND (jel.bal_due_debit_lc > 0 OR jel.bal_due_credit_lc > 0)
             ORDER BY je.posting_date ASC, jel.trans_id ASC, jel.line_id ASC`
          : `SELECT jel.*, je.posting_date, COALESCE(jel.due_date, je.due_date) AS eff_due_date,
                    je.source_obj_type, je.source_doc_entry, je.ref1,
                    coa.account_code, bp.bp_code, bp.bp_name, bp.bp_type
             FROM fin_journal_entry_lines jel
             JOIN fin_journal_entries je ON je.trans_id = jel.trans_id
             JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
             JOIN bp_master bp ON bp.bp_id = jel.bp_id
             WHERE jel.company_id = $1
               AND jel.bp_id IS NOT NULL
               AND (jel.bal_due_debit_lc > 0 OR jel.bal_due_credit_lc > 0)
             ORDER BY je.posting_date ASC, jel.trans_id ASC, jel.line_id ASC
             LIMIT 200`,
        hasList ? [ctx.companyId, bpIds] : [ctx.companyId]
      );

      return res.rows.map((r) => {
        const isCredit = ErpDecimal.from(String(r.bal_due_credit_lc), 4).gt(0);
        const origAmt = isCredit ? String(r.credit_lc) : String(r.debit_lc);
        const openAmt = isCredit
          ? String(r.bal_due_credit_lc)
          : String(r.bal_due_debit_lc);
        return {
          transId: Number(r.trans_id),
          lineId: Number(r.line_id),
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          bpType: String(r.bp_type) as BpType,
          accountCode: String(r.account_code),
          postingDate: isoDate(r.posting_date),
          dueDate: r.eff_due_date ? isoDate(r.eff_due_date) : null,
          sourceObjType: Number(r.source_obj_type),
          sourceDocEntry:
            r.source_doc_entry !== null ? Number(r.source_doc_entry) : null,
          ref1: r.ref1 ? String(r.ref1) : null,
          memo: String(r.line_memo ?? ''),
          isCredit,
          originalAmountLc: ErpDecimal.from(origAmt, 4).toFixed(2),
          openBalanceLc: ErpDecimal.from(openAmt, 4).toFixed(2),
          currencyCode: String(r.fc_currency ?? 'PYG').trim(),
        };
      });
    });
  }

  async listInternalReconciliations(ctx: Mod02Context): Promise<
    Array<{
      reconNum: number;
      reconType: string;
      reconDate: string;
      bpId: number | null;
      bpCode: string | null;
      totalReconciledLc: string;
      isCancelled: boolean;
      adjustmentTransId: number | null;
    }>
  > {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT r.*, bp.bp_code
         FROM fin_internal_reconciliations r
         LEFT JOIN bp_master bp ON bp.bp_id = r.bp_id
         WHERE r.company_id = $1 AND r.entity_type = 'BP'
         ORDER BY r.recon_num DESC LIMIT 100`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        reconNum: Number(r.recon_num),
        reconType: String(r.recon_type),
        reconDate: isoDate(r.recon_date),
        bpId: r.bp_id !== null ? Number(r.bp_id) : null,
        bpCode: r.bp_code ? String(r.bp_code) : null,
        totalReconciledLc: ErpDecimal.from(String(r.total_reconciled_lc), 4).toFixed(2),
        isCancelled: Boolean(r.is_cancelled),
        adjustmentTransId:
          r.adjustment_trans_id !== null ? Number(r.adjustment_trans_id) : null,
      }));
    });
  }

  async executeInternalReconciliation(
    ctx: Mod02Context,
    input: {
      reconDate: string;
      reconType?: 'MANUAL' | 'AUTOMATIC' | 'SEMI_AUTOMATIC';
      lines: Array<{
        transId: number;
        lineId: number;
        amountToReconcileLc: string;
        amountToReconcileFc?: string;
      }>;
    }
  ): Promise<{
    reconNum: number;
    transferTransId: number | null;
    totalReconciledLc: string;
    distinctBpIds: number[];
  }> {
    await this.ensureCompanyBpBootstrapped(ctx);
    if (!input.lines.length) {
      throw new Mod07ApiError(422, 'BP_RECON_NO_LINES', 'Debe seleccionar líneas para reconciliar.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const sorted = [...input.lines].sort(
        (a, b) => a.transId - b.transId || a.lineId - b.lineId
      );

      let sumDebitsLc = ErpDecimal.zero(4);
      let sumCreditsLc = ErpDecimal.zero(4);
      const netByBp = new Map<
        number,
        { netLc: ErpDecimal; accountCode: string; bpCode: string }
      >();
      const locked: Array<{
        transId: number;
        lineId: number;
        bpId: number;
        shortName: string;
        isCredit: boolean;
        reconLc: ErpDecimal;
        reconFc: ErpDecimal;
        sourceObjType: number;
        sourceDocEntry: number | null;
      }> = [];

      for (const item of sorted) {
        const res = await client.query(
          `SELECT jel.*, je.source_obj_type, je.source_doc_entry, coa.account_code, bp.bp_code
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           JOIN bp_master bp ON bp.bp_id = jel.bp_id
           WHERE jel.company_id = $1 AND jel.trans_id = $2 AND jel.line_id = $3
           FOR UPDATE OF jel`,
          [ctx.companyId, item.transId, item.lineId]
        );
        if (!res.rows.length) {
          throw new Mod07ApiError(
            404,
            'BP_RECON_LINE_NOT_FOUND',
            `Línea ${item.transId}:${item.lineId} no encontrada o sin socio asociado.`
          );
        }
        const row = res.rows[0];
        const bpId = Number(row.bp_id);
        const openD = ErpDecimal.from(String(row.bal_due_debit_lc), 4);
        const openC = ErpDecimal.from(String(row.bal_due_credit_lc), 4);
        const isCredit = openC.gt(0);
        const maxOpen = isCredit ? openC : openD;
        const reconLc = ErpDecimal.from(item.amountToReconcileLc, 4);
        const reconFc = ErpDecimal.from(item.amountToReconcileFc ?? '0', 4);

        if (reconLc.lte(0) || reconLc.gt(maxOpen)) {
          throw new Mod07ApiError(
            422,
            'BP_RECON_AMOUNT_INVALID',
            `Monto ${reconLc.toFixed(2)} excede el saldo abierto (${maxOpen.toFixed(2)}).`
          );
        }

        if (isCredit) sumCreditsLc = sumCreditsLc.add(reconLc);
        else sumDebitsLc = sumDebitsLc.add(reconLc);

        const prev = netByBp.get(bpId) ?? {
          netLc: ErpDecimal.zero(4),
          accountCode: String(row.account_code),
          bpCode: String(row.bp_code),
        };
        prev.netLc = isCredit ? prev.netLc.sub(reconLc) : prev.netLc.add(reconLc);
        netByBp.set(bpId, prev);

        locked.push({
          transId: item.transId,
          lineId: item.lineId,
          bpId,
          shortName: String(row.short_name),
          isCredit,
          reconLc,
          reconFc,
          sourceObjType: Number(row.source_obj_type),
          sourceDocEntry:
            row.source_doc_entry !== null ? Number(row.source_doc_entry) : null,
        });
      }

      const globalDiff = sumDebitsLc.sub(sumCreditsLc);
      if (!globalDiff.isZero()) {
        throw new Mod07ApiError(
          422,
          'BP_RECON_UNBALANCED',
          `La suma de débitos (${sumDebitsLc.toFixed(2)}) debe igualar a créditos (${sumCreditsLc.toFixed(2)}). Diferencia: ${globalDiff.toFixed(2)}`
        );
      }

      const distinctBpIds = Array.from(netByBp.keys());
      let transferTransId: number | null = null;

      // Reconciliación Multi-SN con transferencia neta entre socios -> asiento puente trans_type = 321
      const nonZeroBps = Array.from(netByBp.entries()).filter(
        ([, v]) => !v.netLc.isZero()
      );
      if (distinctBpIds.length > 1 && nonZeroBps.length > 0) {
        const jeLines = nonZeroBps.map(([bpId, info]) => {
          if (info.netLc.gt(0)) {
            return {
              accountCode: info.accountCode,
              bpId,
              creditLC: info.netLc.toFixed(settings.decimalsAmounts),
              lineMemo: `Compensación Multi-SN (${info.bpCode})`,
            };
          }
          return {
            accountCode: info.accountCode,
            bpId,
            debitLC: info.netLc.abs().toFixed(settings.decimalsAmounts),
            lineMemo: `Compensación Multi-SN (${info.bpCode})`,
          };
        });
        const posted = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 321,
            postingDate: input.reconDate,
            dueDate: input.reconDate,
            taxDate: input.reconDate,
            memo: 'Asiento Puente Reconciliación Interna Multi-SN',
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 321 }
        );
        transferTransId = posted.transId;
        // Cerrar bal_due en las líneas del asiento puente 321 para mantener cuadre exacto
        await client.query(
          `UPDATE fin_journal_entry_lines SET
             bal_due_debit_lc = 0, bal_due_credit_lc = 0,
             bal_due_debit_sc = 0, bal_due_credit_sc = 0
           WHERE company_id = $1 AND trans_id = $2`,
          [ctx.companyId, transferTransId]
        );
      }

      const totalReconciledLc = sumDebitsLc.toFixed(4);
      const reconHdr = await client.query(
        `INSERT INTO fin_internal_reconciliations (
           company_id, recon_type, entity_type, bp_id, recon_date,
           currency_code, total_reconciled_lc, adjustment_trans_id, created_by
         ) VALUES ($1, $2, 'BP', $3, $4::DATE, $5, $6, $7, $8)
         RETURNING recon_num`,
        [
          ctx.companyId,
          input.reconType ?? 'MANUAL',
          distinctBpIds[0] ?? null,
          input.reconDate,
          settings.localCurrency,
          totalReconciledLc,
          transferTransId,
          ctx.userId,
        ]
      );
      const reconNum = Number(reconHdr.rows[0].recon_num);

      for (let i = 0; i < locked.length; i++) {
        const l = locked[i];
        await client.query(
          `INSERT INTO fin_internal_reconciliation_lines (
             recon_num, line_seq, company_id, trans_id, trans_line_id,
             short_name, is_credit, recon_sum_lc, recon_sum_fc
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
          l.isCredit
            ? `UPDATE fin_journal_entry_lines
               SET bal_due_credit_lc = GREATEST(0::NUMERIC, bal_due_credit_lc - $4::NUMERIC)
               WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`
            : `UPDATE fin_journal_entry_lines
               SET bal_due_debit_lc = GREATEST(0::NUMERIC, bal_due_debit_lc - $4::NUMERIC)
               WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [ctx.companyId, l.transId, l.lineId, l.reconLc.toFixed(4)]
        );

        // Sincronizar Facturas de Venta o Compra asociadas
        if (l.sourceObjType === 13 && l.sourceDocEntry) {
          const slsChk = await client.query(
            `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'sls_invoices' LIMIT 1`
          );
          if (slsChk.rows.length) {
            await client.query(
              `UPDATE sls_invoices SET
                 paid_to_date_lc = paid_to_date_lc + $3::NUMERIC,
                 open_amount_lc = GREATEST(0::NUMERIC, open_amount_lc - $3::NUMERIC),
                 doc_status = CASE WHEN GREATEST(0::NUMERIC, open_amount_lc - $3::NUMERIC) = 0 THEN 'CLOSED' ELSE doc_status END,
                 updated_at = NOW()
               WHERE company_id = $1 AND doc_entry = $2`,
              [ctx.companyId, l.sourceDocEntry, l.reconLc.toFixed(4)]
            );
          }
        }
        if (l.sourceObjType === 18 && l.sourceDocEntry) {
          const purChk = await client.query(
            `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pur_invoices' LIMIT 1`
          );
          if (purChk.rows.length) {
            await client.query(
              `UPDATE pur_invoices SET
                 paid_amount_lc = paid_amount_lc + $3::NUMERIC,
                 doc_status = CASE WHEN GREATEST(0::NUMERIC, net_payable_lc - (paid_amount_lc + $3::NUMERIC)) = 0 THEN 'CLOSED' ELSE doc_status END
               WHERE company_id = $1 AND doc_entry = $2`,
              [ctx.companyId, l.sourceDocEntry, l.reconLc.toFixed(4)]
            );
          }
        }
      }

      // Mantener account_balance_lc sincronizado con balance_lc
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = ANY($2::BIGINT[])`,
        [ctx.companyId, distinctBpIds]
      );

      return {
        reconNum,
        transferTransId,
        totalReconciledLc: ErpDecimal.from(totalReconciledLc, 4).toFixed(2),
        distinctBpIds,
      };
    });
  }

  async cancelInternalReconciliation(
    ctx: Mod02Context,
    reconNum: number
  ): Promise<{ reconNum: number; isCancelled: boolean }> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrRes = await client.query(
        `SELECT * FROM fin_internal_reconciliations
         WHERE company_id = $1 AND recon_num = $2 FOR UPDATE`,
        [ctx.companyId, reconNum]
      );
      if (!hdrRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_RECON_NOT_FOUND', `Reconciliación #${reconNum} no encontrada.`);
      }
      const hdr = hdrRes.rows[0];
      if (Boolean(hdr.is_cancelled)) {
        throw new Mod07ApiError(409, 'BP_RECON_ALREADY_CANCELLED', 'La reconciliación ya está cancelada.');
      }

      const linesRes = await client.query(
        `SELECT * FROM fin_internal_reconciliation_lines WHERE company_id = $1 AND recon_num = $2`,
        [ctx.companyId, reconNum]
      );
      for (const l of linesRes.rows) {
        const isCredit = Boolean(l.is_credit);
        await client.query(
          isCredit
            ? `UPDATE fin_journal_entry_lines SET bal_due_credit_lc = bal_due_credit_lc + $4::NUMERIC
               WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`
            : `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = bal_due_debit_lc + $4::NUMERIC
               WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [ctx.companyId, Number(l.trans_id), Number(l.trans_line_id), String(l.recon_sum_lc)]
        );
      }

      if (hdr.adjustment_trans_id) {
        const origJeLines = await client.query(
          `SELECT jel.*, coa.account_code FROM fin_journal_entry_lines jel
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND jel.trans_id = $2`,
          [ctx.companyId, Number(hdr.adjustment_trans_id)]
        );
        if (origJeLines.rows.length) {
          await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: 321,
              postingDate: isoDate(hdr.recon_date),
              memo: `Reversión Reconciliación Multi-SN #${reconNum}`,
              lines: origJeLines.rows.map((r) => ({
                accountCode: String(r.account_code),
                bpId: r.bp_id !== null ? Number(r.bp_id) : null,
                debitLC: String(r.credit_lc),
                creditLC: String(r.debit_lc),
              })),
            },
            { bypassBudgetCheck: true, sourceObjType: 321 }
          );
        }
      }

      await client.query(
        `UPDATE fin_internal_reconciliations SET is_cancelled = TRUE WHERE company_id = $1 AND recon_num = $2`,
        [ctx.companyId, reconNum]
      );
      return { reconNum, isCancelled: true };
    });
  }

  // --------------------------------------------------------------------------
  // Asistente de Reclamaciones (Dunning Wizard)
  // --------------------------------------------------------------------------
  async listDunningTerms(ctx: Mod02Context): Promise<BpDunningTermDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM bp_dunning_terms WHERE company_id = $1 ORDER BY dunning_term_id ASC`,
        [ctx.companyId]
      );
      const out: BpDunningTermDto[] = [];
      for (const r of res.rows) {
        const termId = Number(r.dunning_term_id);
        const lvRes = await client.query(
          `SELECT * FROM bp_dunning_levels WHERE company_id = $1 AND dunning_term_id = $2 ORDER BY level_num ASC`,
          [ctx.companyId, termId]
        );
        out.push({
          dunningTermId: termId,
          companyId: Number(r.company_id),
          code: String(r.code),
          name: String(r.name),
          groupingMethod: String(r.grouping_method) as BpDunningTermDto['groupingMethod'],
          daysInYear: Number(r.days_in_year) as 360 | 365,
          daysInMonth: Number(r.days_in_month),
          annualInterestPct: String(r.annual_interest_pct),
          feePerLetterLc: String(r.fee_per_letter_lc),
          minBalanceLc: String(r.min_balance_lc),
          autoPostType: String(r.auto_post_type) as BpDunningTermDto['autoPostType'],
          interestAccountCode: String(r.interest_account_code),
          feeAccountCode: String(r.fee_account_code),
          includeCreditMemos: Boolean(r.include_credit_memos),
          includeUnreconPmts: Boolean(r.include_unrecon_pmts),
          levels: lvRes.rows.map((l) => ({
            levelNum: Number(l.level_num),
            letterName: String(l.letter_name),
            effectiveAfterDays: Number(l.effective_after_days),
            minBalanceLc: String(l.min_balance_lc),
            feeAmountLc: String(l.fee_amount_lc),
            calculateInterest: Boolean(l.calculate_interest),
            emailSubjectTpl: l.email_subject_tpl ? String(l.email_subject_tpl) : null,
          })),
        });
      }
      return out;
    });
  }

  async upsertDunningTerm(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      groupingMethod?: BpDunningTermDto['groupingMethod'];
      daysInYear?: 360 | 365;
      annualInterestPct: string;
      feePerLetterLc?: string;
      minBalanceLc?: string;
      autoPostType?: BpDunningTermDto['autoPostType'];
      interestAccountCode?: string;
      feeAccountCode?: string;
      levels: BpDunningLevelDto[];
    }
  ): Promise<BpDunningTermDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const code = input.code.trim().toUpperCase();
      const res = await client.query(
        `INSERT INTO bp_dunning_terms (
           company_id, code, name, grouping_method, days_in_year,
           annual_interest_pct, fee_per_letter_lc, min_balance_lc, auto_post_type,
           interest_account_code, fee_account_code
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           grouping_method = EXCLUDED.grouping_method,
           days_in_year = EXCLUDED.days_in_year,
           annual_interest_pct = EXCLUDED.annual_interest_pct,
           fee_per_letter_lc = EXCLUDED.fee_per_letter_lc,
           min_balance_lc = EXCLUDED.min_balance_lc,
           auto_post_type = EXCLUDED.auto_post_type,
           interest_account_code = EXCLUDED.interest_account_code,
           fee_account_code = EXCLUDED.fee_account_code
         RETURNING *`,
        [
          ctx.companyId,
          code,
          input.name.trim(),
          input.groupingMethod ?? 'ONE_LETTER_PER_BP',
          input.daysInYear ?? 365,
          input.annualInterestPct,
          input.feePerLetterLc ?? '0',
          input.minBalanceLc ?? '0',
          input.autoPostType ?? 'INTEREST_AND_FEE',
          input.interestAccountCode ?? '4.2.02.001',
          input.feeAccountCode ?? '4.2.02.002',
        ]
      );
      const termId = Number(res.rows[0].dunning_term_id);
      await client.query(
        `DELETE FROM bp_dunning_levels WHERE company_id = $1 AND dunning_term_id = $2`,
        [ctx.companyId, termId]
      );
      for (const lv of input.levels) {
        await client.query(
          `INSERT INTO bp_dunning_levels (
             dunning_term_id, level_num, company_id, letter_name, effective_after_days,
             min_balance_lc, fee_amount_lc, calculate_interest, email_subject_tpl
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            termId,
            lv.levelNum,
            ctx.companyId,
            lv.letterName,
            lv.effectiveAfterDays,
            lv.minBalanceLc ?? '0',
            lv.feeAmountLc ?? '0',
            lv.calculateInterest,
            lv.emailSubjectTpl ?? null,
          ]
        );
      }
      const r = res.rows[0];
      return {
        dunningTermId: termId,
        companyId: Number(r.company_id),
        code: String(r.code),
        name: String(r.name),
        groupingMethod: String(r.grouping_method) as BpDunningTermDto['groupingMethod'],
        daysInYear: Number(r.days_in_year) as 360 | 365,
        daysInMonth: Number(r.days_in_month),
        annualInterestPct: String(r.annual_interest_pct),
        feePerLetterLc: String(r.fee_per_letter_lc),
        minBalanceLc: String(r.min_balance_lc),
        autoPostType: String(r.auto_post_type) as BpDunningTermDto['autoPostType'],
        interestAccountCode: String(r.interest_account_code),
        feeAccountCode: String(r.fee_account_code),
        includeCreditMemos: Boolean(r.include_credit_memos),
        includeUnreconPmts: Boolean(r.include_unrecon_pmts),
        levels: input.levels,
      };
    });
  }

  async recommendDunningRun(
    ctx: Mod02Context,
    input: { runDate: string; runCode?: string; bpId?: number; decimals?: number }
  ): Promise<BpDunningRunDto> {
    await this.ensureSeedData(ctx);
    await this.ensureSalesSchemaForDunningIfPresent();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const runCode =
        input.runCode?.trim() ||
        `DUN-${input.runDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;

      const clauses = [
        'bp.company_id = $1',
        "bp.bp_type = 'CUSTOMER'",
        'bp.is_active = TRUE',
        'bp.dunning_term_id IS NOT NULL',
        "inv.doc_status = 'OPEN'",
        "inv.cancel_status = 'NONE'",
        "inst.status = 'OPEN'",
      ];
      const params: unknown[] = [ctx.companyId];
      if (input.bpId) {
        params.push(input.bpId);
        clauses.push(`bp.bp_id = $${params.length}`);
      }

      const candRes = await client.query(
        `SELECT bp.bp_id, bp.bp_code, bp.bp_name, bp.interest_rate_pct AS bp_interest_pct,
                dt.*,
                inv.doc_entry, inv.doc_num, inv.currency_code AS inv_currency,
                inst.installment_id, inst.due_date, inst.total_lc, inst.paid_lc,
                inst.dunning_level AS prev_level, inst.last_dunning_date
         FROM sls_document_installments inst
         JOIN sls_invoices inv ON inv.company_id = inst.company_id AND inv.doc_entry = inst.doc_entry AND inst.obj_type = 13
         JOIN bp_master bp ON bp.bp_id = inv.bp_id
         JOIN bp_dunning_terms dt ON dt.dunning_term_id = bp.dunning_term_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY bp.bp_id ASC, inv.doc_entry ASC, inst.installment_id ASC`,
        params
      );

      const runIns = await client.query(
        `INSERT INTO bp_dunning_runs (company_id, run_code, run_date, status, bp_filter_json)
         VALUES ($1, $2, $3::DATE, 'RECOMMENDED', $4::JSONB)
         RETURNING *`,
        [
          ctx.companyId,
          runCode,
          input.runDate,
          JSON.stringify({ bpId: input.bpId ?? null }),
        ]
      );
      const runId = Number(runIns.rows[0].run_id);

      const linesOut: BpDunningRunLineDto[] = [];
      let totalOverdue = ErpDecimal.zero(4);
      let totalInterest = ErpDecimal.zero(4);
      let totalFees = ErpDecimal.zero(4);
      const bpSet = new Set<number>();
      let lineSeq = 0;

      for (const row of candRes.rows) {
        const dueDate = isoDate(row.due_date);
        const overdueDays = diffCalendarDays(input.runDate, dueDate);
        if (overdueDays <= 0) continue; // Excluir cuotas aún no vencidas

        const openLc = ErpDecimal.from(String(row.total_lc), 4).sub(
          ErpDecimal.from(String(row.paid_lc), 4)
        );
        if (openLc.lte(0)) continue;

        const termId = Number(row.dunning_term_id);
        const lvRes = await client.query(
          `SELECT * FROM bp_dunning_levels
           WHERE company_id = $1 AND dunning_term_id = $2
           ORDER BY level_num ASC`,
          [ctx.companyId, termId]
        );
        const prevLevel = Number(row.prev_level ?? 0);
        let matchedLevel: Record<string, unknown> | null = null;
        for (const lv of lvRes.rows) {
          const lvNum = Number(lv.level_num);
          const afterDays = Number(lv.effective_after_days);
          const minBal = ErpDecimal.from(String(lv.min_balance_lc ?? '0'), 4);
          if (overdueDays >= afterDays && lvNum > prevLevel && openLc.gte(minBal)) {
            matchedLevel = lv;
          }
        }
        if (!matchedLevel) continue;

        const lastDunDate = row.last_dunning_date ? isoDate(row.last_dunning_date) : null;
        const interestDays = lastDunDate
          ? Math.max(0, diffCalendarDays(input.runDate, lastDunDate))
          : overdueDays;
        const bpRate = ErpDecimal.from(String(row.bp_interest_pct ?? '0'), 4);
        const termRate = ErpDecimal.from(String(row.annual_interest_pct ?? '0'), 4);
        const effRate = bpRate.gt(0) ? bpRate.toFixed(6) : termRate.toFixed(6);
        const calcDecimals =
          input.decimals ??
          (settings.localCurrency === 'PYG' && settings.decimalsAmounts === 0 ? 0 : 2);

        const interestLcStr = Boolean(matchedLevel.calculate_interest)
          ? computeSimpleMoratoryInterestLc({
              openAmountLc: openLc.toFixed(4),
              annualRatePct: effRate,
              interestDays,
              daysInYear: Number(row.days_in_year ?? 365),
              decimals: calcDecimals,
            })
          : '0.00';

        const feeAmtStr = ErpDecimal.from(
          String(matchedLevel.fee_amount_lc ?? row.fee_per_letter_lc ?? '0'),
          4
        ).toFixed(calcDecimals);

        lineSeq += 1;
        const newLevelNum = Number(matchedLevel.level_num);
        const bpId = Number(row.bp_id);
        bpSet.add(bpId);

        await client.query(
          `INSERT INTO bp_dunning_run_lines (
             run_id, line_num, company_id, bp_id, bp_code, bp_name, dunning_term_id,
             doc_obj_type, doc_entry, doc_num, installment_id, due_date, overdue_days,
             prev_dunning_level, new_dunning_level, open_amount_lc, interest_amount_lc,
             fee_amount_lc, is_selected
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 13, $8, $9, $10, $11::DATE, $12, $13, $14, $15, $16, $17, TRUE)`,
          [
            runId,
            lineSeq,
            ctx.companyId,
            bpId,
            String(row.bp_code),
            String(row.bp_name),
            termId,
            Number(row.doc_entry),
            Number(row.doc_num),
            Number(row.installment_id),
            dueDate,
            overdueDays,
            prevLevel,
            newLevelNum,
            openLc.toFixed(4),
            interestLcStr,
            feeAmtStr,
          ]
        );

        totalOverdue = totalOverdue.add(openLc);
        totalInterest = totalInterest.add(ErpDecimal.from(interestLcStr, 4));
        totalFees = totalFees.add(ErpDecimal.from(feeAmtStr, 4));

        linesOut.push({
          lineNum: lineSeq,
          bpId,
          bpCode: String(row.bp_code),
          bpName: String(row.bp_name),
          docObjType: 13,
          docEntry: Number(row.doc_entry),
          docNum: Number(row.doc_num),
          installmentId: Number(row.installment_id),
          dueDate,
          overdueDays,
          prevDunningLevel: prevLevel,
          newDunningLevel: newLevelNum,
          openAmountLc: openLc.toFixed(calcDecimals),
          interestAmountLc: interestLcStr,
          feeAmountLc: feeAmtStr,
          isSelected: true,
          generatedInvEntry: null,
          letterSentAt: null,
        });
      }

      await client.query(
        `UPDATE bp_dunning_runs SET
           total_customers = $3,
           total_overdue_lc = $4,
           total_interest_lc = $5,
           total_fees_lc = $6
         WHERE company_id = $1 AND run_id = $2`,
        [
          ctx.companyId,
          runId,
          bpSet.size,
          totalOverdue.toFixed(4),
          totalInterest.toFixed(4),
          totalFees.toFixed(4),
        ]
      );

      return {
        runId,
        runCode,
        runDate: input.runDate,
        status: 'RECOMMENDED',
        totalCustomers: bpSet.size,
        totalOverdueLc: totalOverdue.toFixed(2),
        totalInterestLc: totalInterest.toFixed(2),
        totalFeesLc: totalFees.toFixed(2),
        executedAt: null,
        lines: linesOut,
      };
    });
  }

  async executeDunningRun(
    ctx: Mod02Context,
    runId: number
  ): Promise<BpDunningRunDto> {
    await this.ensureCompanyBpBootstrapped(ctx);
    await this.ensureSalesSchemaForDunningIfPresent();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const runRes = await client.query(
        `SELECT * FROM bp_dunning_runs WHERE company_id = $1 AND run_id = $2 FOR UPDATE`,
        [ctx.companyId, runId]
      );
      if (!runRes.rows.length) {
        throw new Mod07ApiError(404, 'BP_DUNNING_RUN_NOT_FOUND', `Corrida #${runId} no encontrada.`);
      }
      const runRow = runRes.rows[0];
      if (String(runRow.status) === 'EXECUTED') {
        throw new Mod07ApiError(409, 'BP_DUNNING_ALREADY_EXECUTED', 'La corrida ya fue ejecutada.');
      }
      const runDate = isoDate(runRow.run_date);

      const linesRes = await client.query(
        `SELECT * FROM bp_dunning_run_lines
         WHERE company_id = $1 AND run_id = $2 AND is_selected = TRUE
         ORDER BY bp_id ASC, line_num ASC FOR UPDATE`,
        [ctx.companyId, runId]
      );

      // Agrupar líneas por socio + término para auto-contabilizar Factura de Servicio de Intereses/Cargos
      const byBp = new Map<number, typeof linesRes.rows>();
      for (const l of linesRes.rows) {
        const bpId = Number(l.bp_id);
        const arr = byBp.get(bpId) ?? [];
        arr.push(l);
        byBp.set(bpId, arr);
      }

      for (const [bpId, groupLines] of Array.from(byBp.entries())) {
        const bpRowRes = await client.query(
          `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, bpId]
        );
        const bp = bpRowRes.rows[0];
        const termId = groupLines[0].dunning_term_id
          ? Number(groupLines[0].dunning_term_id)
          : null;
        const termRes = termId
          ? await client.query(
              `SELECT * FROM bp_dunning_terms WHERE company_id = $1 AND dunning_term_id = $2`,
              [ctx.companyId, termId]
            )
          : { rows: [] as Record<string, unknown>[] };
        const term = termRes.rows[0];
        const autoPostType = term ? String(term.auto_post_type) : 'NONE';

        let sumInterest = ErpDecimal.zero(4);
        let sumFee = ErpDecimal.zero(4);

        for (const l of groupLines) {
          sumInterest = sumInterest.add(ErpDecimal.from(String(l.interest_amount_lc), 4));
          sumFee = sumFee.add(ErpDecimal.from(String(l.fee_amount_lc), 4));

          await client.query(
            `UPDATE sls_document_installments
             SET dunning_level = $5, last_dunning_date = $6::DATE
             WHERE company_id = $1 AND obj_type = $2 AND doc_entry = $3 AND installment_id = $4`,
            [
              ctx.companyId,
              Number(l.doc_obj_type),
              Number(l.doc_entry),
              Number(l.installment_id),
              Number(l.new_dunning_level),
              runDate,
            ]
          );
          await client.query(
            `UPDATE sls_invoices
             SET dunning_level = GREATEST(dunning_level, $3), last_dunning_date = $4::DATE
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(l.doc_entry), Number(l.new_dunning_level), runDate]
          );
        }

        const chargeInterest =
          autoPostType === 'INTEREST_ONLY' || autoPostType === 'INTEREST_AND_FEE'
            ? sumInterest
            : ErpDecimal.zero(4);
        const chargeFee =
          autoPostType === 'FEE_ONLY' || autoPostType === 'INTEREST_AND_FEE'
            ? sumFee
            : ErpDecimal.zero(4);
        const totalCharge = chargeInterest.add(chargeFee);

        let generatedInvEntry: number | null = null;
        if (autoPostType !== 'NONE' && totalCharge.gt(0)) {
          const arAcct = bp.control_account_code
            ? String(bp.control_account_code)
            : '1.1.02.001';
          const intAcct = term?.interest_account_code
            ? String(term.interest_account_code)
            : '4.2.02.001';
          const feeAcct = term?.fee_account_code
            ? String(term.fee_account_code)
            : '4.2.02.002';

          const nextDocNum = await nextAtomicDocNumInTx(client, {
            companyId: ctx.companyId,
            scopeKey: 'sls_invoices',
            fallbackTable: 'sls_invoices',
          });

          const invIns = await client.query(
            `INSERT INTO sls_invoices (
               company_id, series_id, doc_num, doc_type, doc_status,
               bp_id, bp_code, bp_name, bp_tax_id, posting_date, due_date, tax_date,
               currency_code, exchange_rate, subtotal_doc, tax_total_doc,
               doc_total_before_dp, doc_total_doc, doc_total_lc, doc_total_sc,
               open_amount_lc, remarks, created_by
             ) VALUES (
               $1, 13, $2, 'SERVICE', 'OPEN',
               $3, $4, $5, $6, $7::DATE, $7::DATE, $7::DATE,
               $8, 1, $9, 0,
               $9, $9, $9, 0,
               $9, $10, $11
             ) RETURNING doc_entry`,
            [
              ctx.companyId,
              nextDocNum,
              bpId,
              String(bp.bp_code),
              String(bp.bp_name),
              bp.tax_id ? String(bp.tax_id) : null,
              runDate,
              settings.localCurrency,
              totalCharge.toFixed(2),
              `Nota de Débito/Servicio por Mora e Intereses (${runRow.run_code})`,
              ctx.userId,
            ]
          );
          generatedInvEntry = Number(invIns.rows[0].doc_entry);

          if (chargeInterest.gt(0)) {
            await client.query(
              `INSERT INTO sls_invoice_lines (
                 doc_entry, line_num, company_id, description, account_code,
                 quantity, open_quantity, unit_price, tax_code, tax_rate_pct,
                 line_total_doc, line_total_lc
               ) VALUES ($1, 1, $2, 'Intereses moratorios por reclamación', $3, 1, 1, $4, 'EXENTO', 0, $5, $5)`,
              [generatedInvEntry, ctx.companyId, intAcct, chargeInterest.toFixed(2), chargeInterest.toFixed(2)]
            );
          }
          if (chargeFee.gt(0)) {
            await client.query(
              `INSERT INTO sls_invoice_lines (
                 doc_entry, line_num, company_id, description, account_code,
                 quantity, open_quantity, unit_price, tax_code, tax_rate_pct,
                 line_total_doc, line_total_lc
               ) VALUES ($1, 2, $2, 'Gastos administrativos de cobranza', $3, 1, 1, $4, 'EXENTO', 0, $5, $5)`,
              [generatedInvEntry, ctx.companyId, feeAcct, chargeFee.toFixed(2), chargeFee.toFixed(2)]
            );
          }

          const jeLines: Array<{
            accountCode: string;
            bpId?: number | null;
            debitLC?: string;
            creditLC?: string;
            lineMemo: string;
          }> = [
            {
              accountCode: arAcct,
              bpId,
              debitLC: totalCharge.toFixed(2),
              lineMemo: `Cargos por reclamación ${runRow.run_code}`,
            },
          ];
          if (chargeInterest.gt(0)) {
            jeLines.push({
              accountCode: intAcct,
              creditLC: chargeInterest.toFixed(2),
              lineMemo: 'Intereses moratorios',
            });
          }
          if (chargeFee.gt(0)) {
            jeLines.push({
              accountCode: feeAcct,
              creditLC: chargeFee.toFixed(2),
              lineMemo: 'Cargos administrativos de reclamación',
            });
          }
          const posted = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: 13,
              postingDate: runDate,
              dueDate: runDate,
              taxDate: runDate,
              memo: `Factura Servicio Dunning ${runRow.run_code} - ${bp.bp_code}`,
              lines: jeLines,
            },
            {
              bypassBudgetCheck: true,
              sourceObjType: 13,
              sourceDocEntry: generatedInvEntry,
            }
          );
          await client.query(
            `UPDATE sls_invoices SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, generatedInvEntry, posted.transId]
          );
          await client.query(
            `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
             WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, bpId]
          );
        }

        // Encolar notificación en outbox y marcar envío
        await client.query(
          `INSERT INTO demo_outbox_events (
             company_id, flow_id, topic, target_role, kanban_column, payload_json, status
           ) VALUES ($1, $2, 'bp.dunning.letter.queued', 'COBRANZAS', 'RECLAMACIONES', $3::JSONB, 'PENDING')`,
          [
            ctx.companyId,
            runId,
            JSON.stringify({
              runId,
              runCode: runRow.run_code,
              bpId,
              bpCode: bp.bp_code,
              email: bp.email ?? null,
              totalChargeLc: totalCharge.toFixed(2),
              generatedInvEntry,
            }),
          ]
        );

        await client.query(
          `UPDATE bp_dunning_run_lines
           SET generated_inv_entry = $3, letter_sent_at = NOW()
           WHERE company_id = $1 AND run_id = $2 AND bp_id = $4 AND is_selected = TRUE`,
          [ctx.companyId, runId, generatedInvEntry, bpId]
        );
      }

      const updRun = await client.query(
        `UPDATE bp_dunning_runs SET status = 'EXECUTED', executed_at = NOW(), executed_by = $3
         WHERE company_id = $1 AND run_id = $2 RETURNING *`,
        [ctx.companyId, runId, ctx.userId]
      );
      const finalLines = await client.query(
        `SELECT * FROM bp_dunning_run_lines WHERE company_id = $1 AND run_id = $2 ORDER BY line_num ASC`,
        [ctx.companyId, runId]
      );
      const rr = updRun.rows[0];
      return {
        runId: Number(rr.run_id),
        runCode: String(rr.run_code),
        runDate: isoDate(rr.run_date),
        status: 'EXECUTED',
        totalCustomers: Number(rr.total_customers),
        totalOverdueLc: ErpDecimal.from(String(rr.total_overdue_lc), 4).toFixed(2),
        totalInterestLc: ErpDecimal.from(String(rr.total_interest_lc), 4).toFixed(2),
        totalFeesLc: ErpDecimal.from(String(rr.total_fees_lc), 4).toFixed(2),
        executedAt: rr.executed_at ? new Date(String(rr.executed_at)).toISOString() : null,
        lines: finalLines.rows.map((l) => ({
          lineNum: Number(l.line_num),
          bpId: Number(l.bp_id),
          bpCode: String(l.bp_code),
          bpName: String(l.bp_name),
          docObjType: Number(l.doc_obj_type),
          docEntry: Number(l.doc_entry),
          docNum: Number(l.doc_num),
          installmentId: Number(l.installment_id),
          dueDate: isoDate(l.due_date),
          overdueDays: Number(l.overdue_days),
          prevDunningLevel: Number(l.prev_dunning_level),
          newDunningLevel: Number(l.new_dunning_level),
          openAmountLc: ErpDecimal.from(String(l.open_amount_lc), 4).toFixed(2),
          interestAmountLc: ErpDecimal.from(String(l.interest_amount_lc), 4).toFixed(2),
          feeAmountLc: ErpDecimal.from(String(l.fee_amount_lc), 4).toFixed(2),
          isSelected: Boolean(l.is_selected),
          generatedInvEntry:
            l.generated_inv_entry !== null ? Number(l.generated_inv_entry) : null,
          letterSentAt: l.letter_sent_at
            ? new Date(String(l.letter_sent_at)).toISOString()
            : null,
        })),
      };
    });
  }

  // --------------------------------------------------------------------------
  // Informes de Socios de Negocios (Historical Aging, Exposure, Fulfillments, etc.)
  // --------------------------------------------------------------------------
  async runHistoricalAgingReport(
    ctx: Mod02Context,
    input: {
      bpType?: 'CUSTOMER' | 'VENDOR';
      agingDate: string;
      dateBasis?: 'DUE_DATE' | 'POSTING_DATE' | 'TAX_DATE';
    }
  ): Promise<HistoricalAgingReportDto> {
    await this.ensureSeedData(ctx);
    const bpType = input.bpType ?? 'CUSTOMER';
    const dateBasis = input.dateBasis ?? 'DUE_DATE';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const jeLinesRes = await client.query(
        `SELECT jel.trans_id, jel.line_id, jel.bp_id, bp.bp_code, bp.bp_name, bp.bp_type,
                jel.debit_lc, jel.credit_lc, je.posting_date, je.tax_date,
                COALESCE(jel.due_date, je.due_date) AS due_date
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         JOIN bp_master bp ON bp.bp_id = jel.bp_id
         WHERE jel.company_id = $1
           AND coa.is_control_account = TRUE
           AND bp.bp_type = $2
           AND je.posting_date <= $3::DATE
         ORDER BY bp.bp_code ASC, je.posting_date ASC, jel.trans_id ASC`,
        [ctx.companyId, bpType, input.agingDate]
      );

      // Reconciliaciones efectivas HASTA agingDate inclusive (ignorando posteriores!)
      const reconRes = await client.query(
        `SELECT irl.trans_id, irl.trans_line_id, irl.is_credit, SUM(irl.recon_sum_lc) AS sum_lc
         FROM fin_internal_reconciliation_lines irl
         JOIN fin_internal_reconciliations ir ON ir.recon_num = irl.recon_num
         WHERE irl.company_id = $1
           AND ir.recon_date <= $2::DATE
           AND ir.is_cancelled = FALSE
         GROUP BY irl.trans_id, irl.trans_line_id, irl.is_credit`,
        [ctx.companyId, input.agingDate]
      );
      const reconMap = new Map<string, ErpDecimal>();
      for (const rr of reconRes.rows) {
        reconMap.set(
          `${Number(rr.trans_id)}:${Number(rr.trans_line_id)}`,
          ErpDecimal.from(String(rr.sum_lc), 4)
        );
      }

      // Saldo exacto del Libro Mayor en la cuenta asociada a agingDate
      const glRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::erp_amount AS gl_net
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         LEFT JOIN bp_master bp ON bp.bp_id = jel.bp_id
         WHERE jel.company_id = $1
           AND coa.is_control_account = TRUE
           AND (coa.control_bp_type = $2 OR bp.bp_type = $2)
           AND je.posting_date <= $3::DATE`,
        [ctx.companyId, bpType, input.agingDate]
      );
      const controlAccountBalance = ErpDecimal.from(
        String(glRes.rows[0]?.gl_net ?? '0'),
        4
      );

      const bpAgg = new Map<
        number,
        {
          bpCode: string;
          bpName: string;
          bpType: BpType;
          total: ErpDecimal;
          future: ErpDecimal;
          b1: ErpDecimal;
          b2: ErpDecimal;
          b3: ErpDecimal;
          b4: ErpDecimal;
        }
      >();

      let grandTotal = ErpDecimal.zero(4);

      for (const line of jeLinesRes.rows) {
        const debit = ErpDecimal.from(String(line.debit_lc), 4);
        const credit = ErpDecimal.from(String(line.credit_lc), 4);
        const isCreditLine = credit.gt(0);
        const origMag = isCreditLine ? credit : debit;
        const reconSum =
          reconMap.get(`${Number(line.trans_id)}:${Number(line.line_id)}`) ??
          ErpDecimal.zero(4);
        const openMag = origMag.sub(reconSum);
        if (openMag.isZero() || openMag.lte(0)) continue;

        const signedOpen = isCreditLine ? ErpDecimal.zero(4).sub(openMag) : openMag;
        const refDate =
          dateBasis === 'POSTING_DATE'
            ? isoDate(line.posting_date)
            : dateBasis === 'TAX_DATE'
              ? isoDate(line.tax_date)
              : isoDate(line.due_date ?? line.posting_date);
        const daysPast = diffCalendarDays(input.agingDate, refDate);
        const bucket = classifyAgingBucket(daysPast);

        const bpId = Number(line.bp_id);
        const cur = bpAgg.get(bpId) ?? {
          bpCode: String(line.bp_code),
          bpName: String(line.bp_name),
          bpType: String(line.bp_type) as BpType,
          total: ErpDecimal.zero(4),
          future: ErpDecimal.zero(4),
          b1: ErpDecimal.zero(4),
          b2: ErpDecimal.zero(4),
          b3: ErpDecimal.zero(4),
          b4: ErpDecimal.zero(4),
        };
        cur.total = cur.total.add(signedOpen);
        if (bucket === 'FUTURE_NOT_DUE') cur.future = cur.future.add(signedOpen);
        else if (bucket === 'BUCKET_1_30') cur.b1 = cur.b1.add(signedOpen);
        else if (bucket === 'BUCKET_31_60') cur.b2 = cur.b2.add(signedOpen);
        else if (bucket === 'BUCKET_61_90') cur.b3 = cur.b3.add(signedOpen);
        else cur.b4 = cur.b4.add(signedOpen);
        bpAgg.set(bpId, cur);

        grandTotal = grandTotal.add(signedOpen);
      }

      const rows: HistoricalAgingRowDto[] = Array.from(bpAgg.entries()).map(
        ([bpId, agg]) => ({
          bpId,
          bpCode: agg.bpCode,
          bpName: agg.bpName,
          bpType: agg.bpType,
          totalOpenLc: agg.total.toFixed(2),
          futureNotDueLc: agg.future.toFixed(2),
          bucket1To30Lc: agg.b1.toFixed(2),
          bucket31To60Lc: agg.b2.toFixed(2),
          bucket61To90Lc: agg.b3.toFixed(2),
          bucketOver90Lc: agg.b4.toFixed(2),
        })
      );

      // Si hubo reconciliación sin documento en una de las puntas (ej. un pago no en cuentas control),
      // verificamos variance exacta entre Aging reconstruido y saldo Mayor a la fecha de corte.
      const variance = grandTotal.sub(controlAccountBalance);
      return {
        agingDate: input.agingDate,
        bpType,
        dateBasis,
        controlAccountBalanceLc: controlAccountBalance.toFixed(2),
        agingTotalLc: grandTotal.toFixed(2),
        varianceLc: variance.toFixed(2),
        rows,
      };
    });
  }

  async runBpReport(
    ctx: Mod02Context,
    reportType:
      | 'aging'
      | 'dunning-history'
      | 'credit-exposure'
      | 'blanket-fulfillment'
      | 'inactive',
    params: Record<string, unknown>
  ): Promise<unknown> {
    await this.ensureSeedData(ctx);
    if (reportType === 'aging') {
      return this.runHistoricalAgingReport(ctx, {
        bpType: (params.bpType as 'CUSTOMER' | 'VENDOR') ?? 'CUSTOMER',
        agingDate:
          typeof params.agingDate === 'string' && params.agingDate
            ? params.agingDate
            : new Date().toISOString().slice(0, 10),
        dateBasis:
          (params.dateBasis as 'DUE_DATE' | 'POSTING_DATE' | 'TAX_DATE') ??
          'DUE_DATE',
      });
    }

    if (reportType === 'credit-exposure') {
      const bps = await this.listBusinessPartners(ctx, { bpType: 'CUSTOMER' });
      const items: BpBalanceSummaryDto[] = [];
      for (const b of bps.items) {
        items.push(await this.getBalanceSummary(ctx, b.bpId));
      }
      return { reportType, items };
    }

    if (reportType === 'blanket-fulfillment') {
      const agreements = await this.listBlanketAgreements(ctx);
      return { reportType, items: agreements };
    }

    if (reportType === 'dunning-history') {
      return withMod02CompanyTx(this.pool, ctx, async (client) => {
        const res = await client.query(
          `SELECT * FROM bp_dunning_runs WHERE company_id = $1 ORDER BY run_id DESC LIMIT 50`,
          [ctx.companyId]
        );
        return {
          reportType,
          items: res.rows.map((r) => ({
            runId: Number(r.run_id),
            runCode: String(r.run_code),
            runDate: isoDate(r.run_date),
            status: String(r.status),
            totalCustomers: Number(r.total_customers),
            totalOverdueLc: ErpDecimal.from(String(r.total_overdue_lc), 4).toFixed(2),
            totalInterestLc: ErpDecimal.from(String(r.total_interest_lc), 4).toFixed(2),
            totalFeesLc: ErpDecimal.from(String(r.total_fees_lc), 4).toFixed(2),
          })),
        };
      });
    }

    // inactive / duplicate detection
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT bp_id, bp_code, bp_name, bp_type, tax_id, is_active, is_frozen, balance_lc
         FROM bp_master
         WHERE company_id = $1 AND (is_active = FALSE OR is_frozen = TRUE OR ABS(balance_lc) = 0)
         ORDER BY bp_code ASC`,
        [ctx.companyId]
      );
      return {
        reportType: 'inactive',
        items: res.rows.map((r) => ({
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          bpType: String(r.bp_type),
          taxId: r.tax_id ? String(r.tax_id) : null,
          isActive: Boolean(r.is_active),
          isFrozen: Boolean(r.is_frozen),
          balanceLc: String(r.balance_lc),
        })),
      };
    });
  }
}
