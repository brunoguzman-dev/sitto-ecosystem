#!/usr/bin/env node
/**
 * Script idempotente para cargar o resetear los datos demo de
 * "Grupo Industrial Sur S.A." (Paraguay — PYG / USD) en PostgreSQL.
 *
 * Uso:
 *   npm run demo:seed          # Carga idempotente sin duplicar
 *   npm run demo:reset         # Resetea y recarga desde cero la sociedad demo
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

const reset = process.argv.includes('--reset');
const connectionString =
  process.env.MOD02_DATABASE_URL ??
  process.env.SITTO_ERP_MOD02_DB_URL ??
  process.env.DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

function buildPgPoolConfig(cs) {
  let cleaned = cs;
  let urlWantsSsl = false;
  let host = '';
  try {
    const u = new URL(cs);
    host = u.hostname;
    const m = u.searchParams.get('sslmode');
    urlWantsSsl = !!m && m !== 'disable';
    u.searchParams.delete('sslmode');
    u.searchParams.delete('ssl');
    cleaned = u.toString();
  } catch {}
  const isLocal = ['localhost', '127.0.0.1', '::1', ''].includes(host);
  const mode = (process.env.PGSSL_MODE ?? '').toLowerCase();
  let ssl = false;
  if (mode === 'disable') ssl = false;
  else if (mode === 'verify-full' || mode === 'verify')
    ssl = { rejectUnauthorized: true, ...(process.env.PGSSL_CA ? { ca: process.env.PGSSL_CA } : {}) };
  else if (mode === 'require' || urlWantsSsl || (!isLocal && mode === '')) ssl = { rejectUnauthorized: false };
  return { connectionString: cleaned, ssl };
}

const DEMO_CODE = 'GRUPO-IND-SUR-PY';
const DEMO_NAME = 'Grupo Industrial Sur S.A.';
const DEMO_RUC = '80091234-9';

async function main() {
  const pool = new Pool({ ...buildPgPoolConfig(connectionString), max: 4 });
  try {
    const sqlPath = path.join(process.cwd(), 'prisma', 'erp_mod02_finance.sql');
    if (fs.existsSync(sqlPath)) {
      const ddl = fs.readFileSync(sqlPath, 'utf8');
      await pool.query(ddl);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Crear o actualizar sociedad demo
      const existing = await client.query(
        `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
        [DEMO_CODE]
      );
      let companyId;
      if (existing.rows.length === 0) {
        const cRes = await client.query(
          `INSERT INTO adm_companies (company_code, legal_name, tax_id)
           VALUES ($1, $2, $3) RETURNING company_id`,
          [DEMO_CODE, DEMO_NAME, DEMO_RUC]
        );
        companyId = Number(cRes.rows[0].company_id);
      } else {
        companyId = Number(existing.rows[0].company_id);
        await client.query(
          `UPDATE adm_companies SET legal_name = $2, tax_id = $3 WHERE company_id = $1`,
          [companyId, DEMO_NAME, DEMO_RUC]
        );
      }

      if (reset) {
        await client.query("SET LOCAL session_replication_role = 'replica'");
        await client.query(`DELETE FROM demo_ws_kanban_cards WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_outbox_events WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_o2c_flows WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_sales_invoices WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM demo_items WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM fin_journal_entry_lines WHERE company_id = $1`, [companyId]);
        await client.query(`DELETE FROM fin_journal_entries WHERE company_id = $1`, [companyId]);
        await client.query(
          `UPDATE fin_chart_of_accounts SET balance_lc = 0, balance_sc = 0, balance_fc = 0 WHERE company_id = $1`,
          [companyId]
        );
        await client.query(
          `UPDATE bp_master SET balance_lc = 0, balance_sc = 0 WHERE company_id = $1`,
          [companyId]
        );
        await client.query("SET LOCAL session_replication_role = 'origin'");
      }

      await client.query('SET LOCAL ROLE erp_app_user');
      await client.query("SELECT set_config('app.current_company_id', $1, true)", [
        String(companyId),
      ]);

      await client.query(
        `INSERT INTO adm_company_settings (
           company_id, local_currency, system_currency, exchange_rate_display_mode,
           decimals_amounts, is_multi_branch_enabled, enable_budget, budget_deviation_action,
           exchange_gain_acct_code, exchange_loss_acct_code,
           conv_diff_gain_acct_code, conv_diff_loss_acct_code,
           retained_earnings_acct_code, period_closing_acct_code, interbranch_clearing_acct_code
         ) VALUES (
           $1, 'PYG', 'USD', 'DIRECT', 0, FALSE, FALSE, 'WARN',
           '4.2.01.001', '7.1.01.001', '4.2.01.002', '7.1.01.002',
           '3.2.01.001', '3.2.09.001', '1.1.09.001'
         )
         ON CONFLICT (company_id) DO NOTHING`,
        [companyId]
      );

      await client.query(
        `INSERT INTO adm_branches (company_id, branch_code, name, is_main_branch)
         VALUES ($1, 'MAIN', 'Casa Matriz Asunción', TRUE)
         ON CONFLICT (company_id, branch_code) DO NOTHING`,
        [companyId]
      );

      await client.query(
        `INSERT INTO adm_users (company_id, user_code, full_name, is_superuser)
         VALUES ($1, 'manager', 'Dirección Financiera Sur', TRUE)
         ON CONFLICT (company_id, user_code) DO NOTHING`,
        [companyId]
      );

      for (let m = 1; m <= 12; m++) {
        const pad2 = String(m).padStart(2, '0');
        const lastD = new Date(Date.UTC(2026, m, 0)).getUTCDate();
        await client.query(
          `INSERT INTO adm_posting_periods (
             company_id, period_code, fiscal_year, posting_date_from, posting_date_to, period_status
           ) VALUES ($1, $2, 2026, $3::date, $4::date, 'UNLOCKED')
           ON CONFLICT (company_id, period_code) DO NOTHING`,
          [
            companyId,
            `2026-${pad2}`,
            `2026-${pad2}-01`,
            `2026-${pad2}-${pad2 === '02' ? '28' : String(lastD).padStart(2, '0')}`,
          ]
        );
      }

      // 2. Plan de Cuentas 8 Cajones
      const drawers = [
        { code: '1.0.00.000', name: 'ACTIVO', d: 'ASSETS', t: 'OTHER' },
        { code: '2.0.00.000', name: 'PASIVO', d: 'LIABILITIES', t: 'OTHER' },
        { code: '3.0.00.000', name: 'PATRIMONIO NETO', d: 'EQUITY', t: 'OTHER' },
        { code: '4.0.00.000', name: 'INGRESOS', d: 'REVENUES', t: 'REVENUE' },
        { code: '5.0.00.000', name: 'COSTO DE VENTAS', d: 'COST_OF_SALES', t: 'EXPENSE' },
        { code: '6.0.00.000', name: 'GASTOS OPERATIVOS', d: 'EXPENSES', t: 'EXPENSE' },
        { code: '7.0.00.000', name: 'FINANZAS', d: 'FINANCING', t: 'EXPENSE' },
        { code: '8.0.00.000', name: 'OTROS INGRESOS Y GASTOS', d: 'OTHER_REV_EXP', t: 'OTHER' },
      ];
      const rootIds = new Map();
      for (const dr of drawers) {
        const r = await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, drawer_code, level_num,
             is_postable, account_type, currency_code
           ) VALUES ($1, $2::erp_code, $2::varchar, $3, $4, 1, FALSE, $5, 'LOCAL')
           ON CONFLICT (company_id, account_code) DO UPDATE SET name = EXCLUDED.name
           RETURNING account_id`,
          [companyId, dr.code, dr.name, dr.d, dr.t]
        );
        rootIds.set(dr.d, Number(r.rows[0].account_id));
      }

      const leafAccounts = [
        { code: '1.1.01.001', name: 'Banco Itaú Paraguay - Cta. Cte. PYG', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '1.1.01.002', name: 'Banco Continental - Cta. Cte. USD', d: 'ASSETS', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, bud: false },
        { code: '1.1.02.001', name: 'Clientes Nacionales Control', d: 'ASSETS', t: 'OTHER', cur: 'ALL', ctrl: true, bp: 'CUSTOMER', bud: false },
        { code: '1.1.05.001', name: 'IVA Crédito Fiscal 10%', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '1.1.09.001', name: 'Compensación Multi-Sucursal', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '1.2.01.001', name: 'Activos Fijos Rodados y Maquinaria', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '1.2.01.099', name: 'Depreciación Acumulada Activos Fijos', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '1.2.09.001', name: 'Puente Capitalización Activos Fijos', d: 'ASSETS', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '2.1.01.001', name: 'Proveedores Control', d: 'LIABILITIES', t: 'OTHER', cur: 'ALL', ctrl: true, bp: 'VENDOR', bud: false },
        { code: '2.1.05.001', name: 'IVA Débito Fiscal 10%', d: 'LIABILITIES', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, bud: false },
        { code: '3.1.01.001', name: 'Capital Social Integrado', d: 'EQUITY', t: 'OTHER', cur: 'ALL', ctrl: false, bp: null, bud: false },
        { code: '3.2.01.001', name: 'Resultados Acumulados', d: 'EQUITY', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '3.2.09.001', name: 'Puente Cierre de Período', d: 'EQUITY', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '3.3.01.001', name: 'Reserva de Revaluación NIC 16', d: 'EQUITY', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '4.1.01.001', name: 'Ventas de Equipos y Tableros Industriales', d: 'REVENUES', t: 'REVENUE', cur: 'ALL', ctrl: false, bp: null, bud: false },
        { code: '4.1.02.001', name: 'Servicios de Ingeniería y Montaje Industrial', d: 'REVENUES', t: 'REVENUE', cur: 'ALL', ctrl: false, bp: null, bud: false },
        { code: '4.2.01.001', name: 'Diferencia de Cambio Ganancia', d: 'REVENUES', t: 'REVENUE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '4.2.01.002', name: 'Diferencia de Conversión Ganancia (SC)', d: 'REVENUES', t: 'REVENUE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '4.2.09.001', name: 'Ganancia en Venta de Activos Fijos', d: 'REVENUES', t: 'REVENUE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '5.1.01.001', name: 'Costo de Mercaderías Vendidas', d: 'COST_OF_SALES', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, bud: true },
        { code: '6.1.01.001', name: 'Honorarios y Gastos Generales', d: 'EXPENSES', t: 'EXPENSE', cur: 'ALL', ctrl: false, bp: null, bud: true },
        { code: '6.1.02.001', name: 'Depreciación del Ejercicio', d: 'EXPENSES', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '6.2.09.001', name: 'Valor Neto / Pérdida Baja Activos Fijos', d: 'EXPENSES', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '7.1.01.001', name: 'Diferencia de Cambio Pérdida', d: 'FINANCING', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '7.1.01.002', name: 'Diferencia de Conversión Pérdida (SC)', d: 'FINANCING', t: 'EXPENSE', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
        { code: '8.1.01.001', name: 'Ingresos por Venta Bruta AF', d: 'OTHER_REV_EXP', t: 'OTHER', cur: 'LOCAL', ctrl: false, bp: null, bud: false },
      ];

      const acctIdByCode = new Map();
      for (const a of leafAccounts) {
        const res = await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, parent_account_id,
             drawer_code, level_num, is_postable, account_type,
             currency_code, is_control_account, control_bp_type, is_budget_relevant
           ) VALUES ($1, $2::erp_code, $2::varchar, $3, $4, $5, 2, TRUE, $6, $7, $8, $9, $10)
           ON CONFLICT (company_id, account_code) DO UPDATE
           SET name = EXCLUDED.name, currency_code = EXCLUDED.currency_code
           RETURNING account_id`,
          [companyId, a.code, a.name, rootIds.get(a.d), a.d, a.t, a.cur, a.ctrl, a.bp, a.bud]
        );
        acctIdByCode.set(a.code, Number(res.rows[0].account_id));
      }

      // 3. Tipos de cambio USD
      for (const d of ['2026-01-01', '2026-11-01', '2026-11-05', '2026-11-15', '2026-11-18', '2026-11-20', '2026-11-30']) {
        await client.query(
          `INSERT INTO adm_exchange_rates (company_id, currency_code, rate_date, rate)
           VALUES ($1, 'USD', $2::date, 7550.000000)
           ON CONFLICT (company_id, rate_date, currency_code) DO UPDATE SET rate = EXCLUDED.rate`,
          [companyId, d]
        );
      }

      // 4. Dimensiones y Centros de Costo
      await client.query(
        `INSERT INTO fin_cost_dimensions (company_id, dim_code, dim_name, is_active)
         VALUES ($1, 1, 'Unidad Operativa Industrial', TRUE)
         ON CONFLICT (company_id, dim_code) DO UPDATE SET dim_name = EXCLUDED.dim_name`,
        [companyId]
      );
      for (const cc of [
        { code: 'ADM', name: 'Administración Central Asunción' },
        { code: 'COM', name: 'Comercial e Ingeniería Gran Asunción' },
        { code: 'PROD', name: 'Planta Industrial Villeta' },
      ]) {
        await client.query(
          `INSERT INTO fin_cost_centers (company_id, dim_code, code, name, valid_from, is_active)
           VALUES ($1, 1, $2, $3, '2026-01-01', TRUE)
           ON CONFLICT (company_id, dim_code, code) DO UPDATE SET name = EXCLUDED.name`,
          [companyId, cc.code, cc.name]
        );
      }

      // 5. Presupuesto Principal 2026
      const scenRes = await client.query(
        `INSERT INTO fin_budget_scenarios (
           company_id, name, fiscal_year, start_date, end_date, is_main_scenario
         ) VALUES ($1, 'Presupuesto Industrial Sur 2026', 2026, '2026-01-01', '2026-12-31', TRUE)
         ON CONFLICT (company_id, name, fiscal_year) DO UPDATE SET is_main_scenario = TRUE
         RETURNING scenario_id`,
        [companyId]
      );
      const scenarioId = Number(scenRes.rows[0].scenario_id);
      const expAcctId = acctIdByCode.get('6.1.01.001');
      const existingBud = await client.query(
        `SELECT budget_id FROM fin_budgets WHERE company_id = $1 AND scenario_id = $2 AND account_id = $3 LIMIT 1`,
        [companyId, scenarioId, expAcctId]
      );
      if (existingBud.rows.length === 0) {
        const bRes = await client.query(
          `INSERT INTO fin_budgets (
             company_id, scenario_id, account_id, cost_center_dim1,
             annual_debit_lc, annual_credit_lc, annual_debit_sc, annual_credit_sc
           ) VALUES ($1, $2, $3, 'ADM', 180000000, 0, 23841.06, 0)
           RETURNING budget_id`,
          [companyId, scenarioId, expAcctId]
        );
        const budgetId = Number(bRes.rows[0].budget_id);
        for (let m = 1; m <= 12; m++) {
          await client.query(
            `INSERT INTO fin_budget_monthly_lines (
               company_id, budget_id, month_num, debit_lc, credit_lc, debit_sc, credit_sc
             ) VALUES ($1, $2, $3, 15000000, 0, 1986.75, 0)
             ON CONFLICT (budget_id, month_num) DO NOTHING`,
            [companyId, budgetId, m]
          );
        }
      }

      // 6. Clientes paraguayos
      const bpMap = new Map();
      const ctrlAcctId = acctIdByCode.get('1.1.02.001');
      for (const c of [
        { code: 'C-SUR-01', name: 'Agroindustrial Chaco S.A. (RUC 80045112-0)', ruc: '80045112-0' },
        { code: 'C-SUR-02', name: 'Constructora Del Este S.R.L. (RUC 80078341-7)', ruc: '80078341-7' },
        { code: 'C-SUR-03', name: 'Frigorífico Guaraní S.A. (RUC 80061908-0)', ruc: '80061908-0' },
      ]) {
        const r = await client.query(
          `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id)
           VALUES ($1, $2, $3, 'CUSTOMER', 'MULTI', $4)
           ON CONFLICT (company_id, bp_code) DO UPDATE SET bp_name = EXCLUDED.bp_name, control_account_id = EXCLUDED.control_account_id
           RETURNING bp_id`,
          [companyId, c.code, c.name, ctrlAcctId]
        );
        bpMap.set(c.code, { bpId: Number(r.rows[0].bp_id), ...c });
      }

      // 7. Artículos / Productos
      for (const it of [
        { code: 'IND-001', name: 'Tablero Eléctrico Trifásico IP65 400A', um: 'UN', pyg: 12500000, usd: 1650.0, stock: 15, cost: 8500000, taxRate: 10, acct: '4.1.01.001', dim1: 'PROD' },
        { code: 'IND-002', name: 'Bomba Centrífuga Industrial 15HP Inox', um: 'UN', pyg: 18000000, usd: 2380.0, stock: 10, cost: 12400000, taxRate: 10, acct: '4.1.01.001', dim1: 'COM' },
        { code: 'IND-003', name: 'Servicio de Montaje y Puesta en Marcha en Planta', um: 'SER', pyg: 6500000, usd: 860.0, stock: 99, cost: 3200000, taxRate: 10, acct: '4.1.02.001', dim1: 'PROD' },
      ]) {
        await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure,
             unit_price_pyg, unit_price_usd, qty_on_hand, qty_committed, avg_cost_pyg, tax_rate_pct,
             revenue_account_code, tax_code, dim1_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, 'IVAV10', $11)
           ON CONFLICT (company_id, item_code) DO UPDATE
           SET name = EXCLUDED.name, unit_price_pyg = EXCLUDED.unit_price_pyg, unit_price_usd = EXCLUDED.unit_price_usd,
               qty_on_hand = EXCLUDED.qty_on_hand, avg_cost_pyg = EXCLUDED.avg_cost_pyg, tax_rate_pct = EXCLUDED.tax_rate_pct`,
          [companyId, it.code, it.name, it.um, it.pyg, it.usd, it.stock, it.cost, it.taxRate, it.acct, it.dim1]
        );
      }

      // 8. Asientos y Facturas Demo (si no existen)
      const jeCheck = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM fin_journal_entries WHERE company_id = $1`,
        [companyId]
      );
      if (Number(jeCheck.rows[0].cnt) === 0) {
        // Asiento 1: Capital Inicial
        const je1 = await client.query(
          `INSERT INTO fin_journal_entries (
             company_id, trans_num, trans_type, posting_date, due_date, tax_date,
             memo, ref1, total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc, created_by
           ) VALUES ($1, 1, 30, '2026-11-01', '2026-11-01', '2026-11-01',
             'Aporte de Capital Operativo — Grupo Industrial Sur S.A.', 'CAP-INI-2026',
             250000000, 250000000, 33112.5828, 33112.5828, 1)
           RETURNING trans_id`,
          [companyId]
        );
        const t1 = Number(je1.rows[0].trans_id);
        await client.query(
          `INSERT INTO fin_journal_entry_lines (
             trans_id, line_id, company_id, account_id, short_name,
             debit_lc, credit_lc, debit_sc, credit_sc, debit_fc, credit_fc,
             bal_due_debit_lc, bal_due_credit_lc, bal_due_debit_sc, bal_due_credit_sc,
             bal_due_debit_fc, bal_due_credit_fc, due_date, line_memo
           ) VALUES
           ($1, 1, $2, $3, '1.1.01.001', 250000000, 0, 33112.5828, 0, 0, 0, 250000000, 0, 33112.5828, 0, 0, 0, '2026-11-01', 'Depósito inicial Banco Itaú PYG'),
           ($1, 2, $2, $4, '3.1.01.001', 0, 250000000, 0, 33112.5828, 0, 0, 0, 250000000, 0, 33112.5828, 0, 0, '2026-11-01', 'Capital Social Integrado PYG')`,
          [t1, companyId, acctIdByCode.get('1.1.01.001'), acctIdByCode.get('3.1.01.001')]
        );

        // Asiento 2 + Factura 001-001-0004501 (PYG: 31.500.000 + IVA 3.150.000 = 34.650.000 PYG)
        const c1 = bpMap.get('C-SUR-01');
        const je2 = await client.query(
          `INSERT INTO fin_journal_entries (
             company_id, trans_num, trans_type, posting_date, due_date, tax_date,
             memo, ref1, ref2, total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc, created_by
           ) VALUES ($1, 2, 13, '2026-11-15', '2026-12-15', '2026-11-15',
             'Factura de Venta 001-001-0004501 — Agroindustrial Chaco S.A. (PYG)', '001-001-0004501', 'C-SUR-01',
             34650000, 34650000, 4589.4040, 4589.4040, 1)
           RETURNING trans_id`,
          [companyId]
        );
        const t2 = Number(je2.rows[0].trans_id);
        await client.query(
          `INSERT INTO fin_journal_entry_lines (
             trans_id, line_id, company_id, account_id, short_name, bp_id,
             debit_lc, credit_lc, debit_sc, credit_sc, debit_fc, credit_fc,
             bal_due_debit_lc, bal_due_credit_lc, bal_due_debit_sc, bal_due_credit_sc,
             bal_due_debit_fc, bal_due_credit_fc, dim1_code, due_date, line_memo
           ) VALUES
           ($1, 1, $2, $3, 'C-SUR-01', $4, 34650000, 0, 4589.4040, 0, 0, 0, 34650000, 0, 4589.4040, 0, 0, 0, NULL, '2026-12-15', 'Deudor Factura Venta PYG — Agroindustrial Chaco S.A.'),
           ($1, 2, $2, $5, '4.1.01.001', NULL, 0, 25000000, 0, 3311.2583, 0, 0, 0, 25000000, 0, 3311.2583, 0, 0, 'PROD', '2026-12-15', 'Ingreso Venta IND-001 — Tablero Eléctrico Trifásico IP65 400A'),
           ($1, 3, $2, $6, '4.1.02.001', NULL, 0, 6500000, 0, 860.9272, 0, 0, 0, 6500000, 0, 860.9272, 0, 0, 'PROD', '2026-12-15', 'Ingreso Venta IND-003 — Servicio de Montaje y Puesta en Marcha'),
           ($1, 4, $2, $7, '2.1.05.001', NULL, 0, 3150000, 0, 417.2185, 0, 0, 0, 3150000, 0, 417.2185, 0, 0, NULL, '2026-12-15', 'IVA Débito Fiscal 10% Paraguay')`,
          [
            t2,
            companyId,
            acctIdByCode.get('1.1.02.001'),
            c1.bpId,
            acctIdByCode.get('4.1.01.001'),
            acctIdByCode.get('4.1.02.001'),
            acctIdByCode.get('2.1.05.001'),
          ]
        );

        await client.query(
          `INSERT INTO demo_sales_invoices (
             company_id, invoice_number, posting_date, due_date,
             bp_id, bp_code, bp_name, bp_tax_id,
             currency_code, exchange_rate,
             subtotal_fc, tax_fc, total_fc,
             subtotal_lc, tax_lc, total_lc, total_sc,
             journal_trans_id, journal_number, status, remarks, lines_json
           ) VALUES (
             $1, '001-001-0004501', '2026-11-15', '2026-12-15',
             $2, 'C-SUR-01', 'Agroindustrial Chaco S.A.', '80045112-0',
             'PYG', 7550,
             31500000, 3150000, 34650000,
             31500000, 3150000, 34650000, 4589.40,
             $3::bigint, $3::integer, 'POSTED', 'Provisión de tableros eléctricos y montaje Planta Chaco',
             $4::jsonb
           )
           ON CONFLICT (company_id, invoice_number) DO NOTHING`,
          [
            companyId,
            c1.bpId,
            t2,
            JSON.stringify([
              {
                itemCode: 'IND-001',
                itemName: 'Tablero Eléctrico Trifásico IP65 400A',
                quantity: '2',
                unitPriceFc: '12500000',
                lineSubtotalFc: '25000000',
                lineTaxFc: '2500000',
                lineTotalFc: '27500000',
                lineSubtotalLc: '25000000',
                lineTaxLc: '2500000',
                lineTotalLc: '27500000',
                revenueAccountCode: '4.1.01.001',
                dim1Code: 'PROD',
              },
              {
                itemCode: 'IND-003',
                itemName: 'Servicio de Montaje y Puesta en Marcha en Planta',
                quantity: '1',
                unitPriceFc: '6500000',
                lineSubtotalFc: '6500000',
                lineTaxFc: '650000',
                lineTotalFc: '7150000',
                lineSubtotalLc: '6500000',
                lineTaxLc: '650000',
                lineTotalLc: '7150000',
                revenueAccountCode: '4.1.02.001',
                dim1Code: 'PROD',
              },
            ]),
          ]
        );

        // Asiento 3 + Factura 001-001-0004502 (USD: 2,380.00 + IVA 238.00 = 2,618.00 USD @ 7550 = 19.765.900 PYG)
        const c2 = bpMap.get('C-SUR-02');
        const je3 = await client.query(
          `INSERT INTO fin_journal_entries (
             company_id, trans_num, trans_type, posting_date, due_date, tax_date,
             memo, ref1, ref2, total_debit_lc, total_credit_lc, total_debit_sc, total_credit_sc, created_by
           ) VALUES ($1, 3, 13, '2026-11-18', '2026-12-18', '2026-11-18',
             'Factura de Venta 001-001-0004502 — Constructora Del Este S.R.L. (USD)', '001-001-0004502', 'C-SUR-02',
             19765900, 19765900, 2618.0000, 2618.0000, 1)
           RETURNING trans_id`,
          [companyId]
        );
        const t3 = Number(je3.rows[0].trans_id);
        await client.query(
          `INSERT INTO fin_journal_entry_lines (
             trans_id, line_id, company_id, account_id, short_name, bp_id,
             debit_lc, credit_lc, debit_sc, credit_sc, fc_currency, debit_fc, credit_fc,
             bal_due_debit_lc, bal_due_credit_lc, bal_due_debit_sc, bal_due_credit_sc,
             bal_due_debit_fc, bal_due_credit_fc, dim1_code, due_date, line_memo
           ) VALUES
           ($1, 1, $2, $3, 'C-SUR-02', $4, 19765900, 0, 2618.0000, 0, 'USD', 2618.00, 0, 19765900, 0, 2618.0000, 0, 2618.00, 0, NULL, '2026-12-18', 'Deudor Factura Venta USD — Constructora Del Este S.R.L.'),
           ($1, 2, $2, $5, '4.1.01.001', NULL, 0, 17969000, 0, 2380.0000, 'USD', 0, 2380.00, 0, 17969000, 0, 2380.0000, 0, 2380.00, 'COM', '2026-12-18', 'Ingreso Venta IND-002 — Bomba Centrífuga Industrial 15HP Inox'),
           ($1, 3, $2, $6, '2.1.05.001', NULL, 0, 1796900, 0, 238.0000, 'USD', 0, 238.00, 0, 1796900, 0, 238.0000, 0, 238.00, NULL, '2026-12-18', 'IVA Débito Fiscal 10% Paraguay')`,
          [
            t3,
            companyId,
            acctIdByCode.get('1.1.02.001'),
            c2.bpId,
            acctIdByCode.get('4.1.01.001'),
            acctIdByCode.get('2.1.05.001'),
          ]
        );

        await client.query(
          `INSERT INTO demo_sales_invoices (
             company_id, invoice_number, posting_date, due_date,
             bp_id, bp_code, bp_name, bp_tax_id,
             currency_code, exchange_rate,
             subtotal_fc, tax_fc, total_fc,
             subtotal_lc, tax_lc, total_lc, total_sc,
             journal_trans_id, journal_number, status, remarks, lines_json
           ) VALUES (
             $1, '001-001-0004502', '2026-11-18', '2026-12-18',
             $2, 'C-SUR-02', 'Constructora Del Este S.R.L.', '80078341-7',
             'USD', 7550,
             2380.00, 238.00, 2618.00,
             17969000, 1796900, 19765900, 2618.00,
             $3::bigint, $3::integer, 'POSTED', 'Venta en USD Bomba Centrífuga Industrial 15HP',
             $4::jsonb
           )
           ON CONFLICT (company_id, invoice_number) DO NOTHING`,
          [
            companyId,
            c2.bpId,
            t3,
            JSON.stringify([
              {
                itemCode: 'IND-002',
                itemName: 'Bomba Centrífuga Industrial 15HP Inox',
                quantity: '1',
                unitPriceFc: '2380.00',
                lineSubtotalFc: '2380.00',
                lineTaxFc: '238.00',
                lineTotalFc: '2618.00',
                lineSubtotalLc: '17969000',
                lineTaxLc: '1796900',
                lineTotalLc: '19765900',
                revenueAccountCode: '4.1.01.001',
                dim1Code: 'COM',
              },
            ]),
          ]
        );

        // Actualizar saldos de cuentas y clientes
        await client.query(
          `UPDATE bp_master SET balance_lc = 34650000, balance_sc = 4589.4040 WHERE company_id = $1 AND bp_code = 'C-SUR-01'`,
          [companyId]
        );
        await client.query(
          `UPDATE bp_master SET balance_lc = 19765900, balance_sc = 2618.0000 WHERE company_id = $1 AND bp_code = 'C-SUR-02'`,
          [companyId]
        );
      }

      await client.query('COMMIT');
      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: reset ? 'RESET_AND_SEED' : 'IDEMPOTENT_SEED',
            companyId,
            companyCode: DEMO_CODE,
            legalName: DEMO_NAME,
            taxId: DEMO_RUC,
          },
          null,
          2
        )
      );
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[seed-demo-grupo-industrial-sur] ERROR:', err);
  process.exit(1);
});
