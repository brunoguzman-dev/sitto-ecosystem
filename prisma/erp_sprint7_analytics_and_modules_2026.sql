-- ============================================================================
-- SITTO ERP — SPRINT 7 (2026): VISTAS ANALÍTICAS REALES, IDEMPOTENCIA CRM->O2C
-- Y CATÁLOGO PERSISTENTE DE MÓDULOS POR EMPRESA (adm_company_modules)
-- Idempotente y compatible con multi-DB local y single-DB Supabase.
-- ============================================================================

-- 1. Idempotencia CRM->O2C (MOD02 / Single-DB)
DO $$
BEGIN
  IF to_regclass('public.sls_invoices') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE sls_invoices ADD COLUMN IF NOT EXISTS py_voucher_number VARCHAR(40)';
    EXECUTE 'ALTER TABLE sls_invoices ADD COLUMN IF NOT EXISTS source_opportunity_id BIGINT';
  END IF;

  IF to_regclass('public.sls_quotations') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE sls_quotations ADD COLUMN IF NOT EXISTS source_opportunity_id BIGINT';
    EXECUTE $idx$
      CREATE UNIQUE INDEX IF NOT EXISTS uq_sls_quotations_source_opp_active
        ON sls_quotations (company_id, source_opportunity_id)
        WHERE source_opportunity_id IS NOT NULL
          AND cancel_status = 'NONE'
          AND doc_status <> 'CANCELLED'
    $idx$;
  END IF;
END $$;

-- 2. Vistas semánticas reales en analytics.* (reemplazan las vistas demo_* evitando 42P16)
DO $$
BEGIN
  IF to_regclass('public.sls_invoices') IS NOT NULL
     AND to_regclass('public.sls_invoice_lines') IS NOT NULL
     AND to_regclass('public.inv_items') IS NOT NULL
     AND to_regclass('public.inv_uoms') IS NOT NULL
     AND to_regclass('public.inv_item_warehouse_stock') IS NOT NULL
     AND to_regclass('public.prc_item_prices') IS NOT NULL
     AND to_regclass('public.prc_price_lists') IS NOT NULL
     AND to_regclass('public.bp_master') IS NOT NULL
  THEN
    EXECUTE 'CREATE SCHEMA IF NOT EXISTS analytics';
    EXECUTE 'DROP VIEW IF EXISTS analytics.sem_sales_analysis';
    EXECUTE 'DROP VIEW IF EXISTS analytics.sem_inventory_status';
    EXECUTE 'DROP VIEW IF EXISTS analytics.sem_bp_receivables';

    EXECUTE $v1$
      CREATE VIEW analytics.sem_sales_analysis
      WITH (security_barrier = true, security_invoker = true) AS
      SELECT
          inv.doc_entry AS flow_id,
          inv.company_id,
          ('INV-' || inv.doc_num::TEXT)::VARCHAR(60) AS flow_code,
          inv.bp_code,
          inv.bp_name,
          inv.bp_tax_id,
          inv.currency_code,
          inv.exchange_rate,
          CASE
            WHEN inv.open_amount_lc <= 0 AND inv.paid_to_date_lc > 0 THEN 'PAID'
            ELSE 'INVOICE'
          END::VARCHAR(20) AS current_stage,
          COALESCE(NULLIF(inv.py_voucher_number, ''), 'INV-' || inv.doc_num::TEXT)::VARCHAR(60) AS invoice_number,
          inv.posting_date,
          EXTRACT(YEAR FROM inv.posting_date)::INTEGER AS fiscal_year,
          EXTRACT(QUARTER FROM inv.posting_date)::INTEGER AS fiscal_quarter,
          EXTRACT(MONTH FROM inv.posting_date)::INTEGER AS fiscal_month,
          COALESCE(il.net_lc, ROUND(inv.subtotal_doc * inv.exchange_rate, 0))::NUMERIC(19,4) AS net_amount_lc,
          COALESCE(il.tax_lc, ROUND(inv.tax_total_doc * inv.exchange_rate, 0))::NUMERIC(19,4) AS tax_amount_lc,
          inv.doc_total_lc::NUMERIC(19,4) AS total_lc,
          inv.doc_total_sc::NUMERIC(19,4) AS total_sc,
          inv.doc_total_doc::NUMERIC(19,4) AS total_doc,
          GREATEST(
            COALESCE(il.net_lc, ROUND(inv.subtotal_doc * inv.exchange_rate, 0)) - inv.gross_profit_total_lc,
            0
          )::NUMERIC(19,4) AS cogs_lc,
          inv.gross_profit_total_lc::NUMERIC(19,4) AS gross_profit_lc,
          CASE
            WHEN NULLIF(inv.exchange_rate, 0) IS NULL THEN 0::NUMERIC(19,4)
            ELSE ROUND(inv.gross_profit_total_lc / inv.exchange_rate, 2)::NUMERIC(19,4)
          END AS gross_profit_sc,
          CASE
            WHEN NULLIF(COALESCE(il.net_lc, ROUND(inv.subtotal_doc * inv.exchange_rate, 0)), 0) IS NULL
              THEN 0::NUMERIC(9,2)
            ELSE ROUND(
              (inv.gross_profit_total_lc / COALESCE(il.net_lc, ROUND(inv.subtotal_doc * inv.exchange_rate, 0))) * 100,
              2
            )::NUMERIC(9,2)
          END AS gross_margin_pct,
          inv.paid_to_date_lc::NUMERIC(19,4) AS paid_amount_lc,
          inv.open_amount_lc::NUMERIC(19,4) AS open_amount_lc
      FROM sls_invoices inv
      LEFT JOIN (
          SELECT
              company_id,
              doc_entry,
              COALESCE(SUM(line_total_lc), 0) AS net_lc,
              COALESCE(SUM(tax_amount_lc), 0) AS tax_lc
          FROM sls_invoice_lines
          GROUP BY company_id, doc_entry
      ) il
        ON il.company_id = inv.company_id
       AND il.doc_entry = inv.doc_entry
      WHERE inv.company_id = erp_current_company_id()
        AND inv.cancel_status = 'NONE'
        AND inv.doc_status <> 'CANCELLED'
    $v1$;

    EXECUTE $v2$
      CREATE VIEW analytics.sem_inventory_status
      WITH (security_barrier = true, security_invoker = true) AS
      SELECT
          i.item_id,
          i.company_id,
          i.item_code,
          i.item_name,
          COALESCE(u.uom_code, 'UN')::VARCHAR(30) AS unit_measure,
          COALESCE(i.default_tax_code, 'IVA10')::VARCHAR(20) AS tax_code,
          CASE UPPER(COALESCE(i.default_tax_code, 'IVA10'))
            WHEN 'IVA5' THEN 5::NUMERIC(9,2)
            WHEN 'EXENTA' THEN 0::NUMERIC(9,2)
            WHEN 'EXENTO' THEN 0::NUMERIC(9,2)
            ELSE 10::NUMERIC(9,2)
          END AS tax_rate_pct,
          'GENERAL'::VARCHAR(30) AS dim1_code,
          COALESCE(stk.qty_on_hand, 0)::NUMERIC(19,4) AS qty_on_hand,
          COALESCE(stk.qty_committed, 0)::NUMERIC(19,4) AS qty_committed,
          GREATEST(COALESCE(stk.qty_on_hand, 0) - COALESCE(stk.qty_committed, 0), 0)::NUMERIC(19,4) AS qty_available,
          CASE
            WHEN COALESCE(stk.qty_on_hand, 0) > 0
              THEN ROUND(stk.stock_value_lc / stk.qty_on_hand, 4)
            ELSE i.standard_cost_lc
          END::NUMERIC(19,4) AS avg_cost_pyg,
          COALESCE(stk.stock_value_lc, 0)::NUMERIC(19,4) AS inventory_value_lc,
          COALESCE(CASE WHEN prc.currency_code = 'PYG' THEN prc.price ELSE NULL END, 0)::NUMERIC(19,4) AS unit_price_pyg,
          COALESCE(CASE WHEN prc.currency_code = 'USD' THEN prc.price ELSE NULL END, 0)::NUMERIC(19,4) AS unit_price_usd,
          (
            COALESCE(stk.qty_on_hand, 0)
            * COALESCE(CASE WHEN prc.currency_code = 'PYG' THEN prc.price ELSE NULL END, 0)
          )::NUMERIC(19,4) AS potential_revenue_lc
      FROM inv_items i
      LEFT JOIN inv_uoms u
        ON u.uom_id = i.inv_uom_id
       AND u.company_id = i.company_id
      LEFT JOIN LATERAL (
          SELECT
              COALESCE(SUM(ws.in_stock_qty), 0) AS qty_on_hand,
              COALESCE(SUM(ws.committed_qty), 0) AS qty_committed,
              COALESCE(SUM(ws.stock_value_lc), 0) AS stock_value_lc
          FROM inv_item_warehouse_stock ws
          WHERE ws.company_id = i.company_id
            AND ws.item_id = i.item_id
      ) stk ON TRUE
      LEFT JOIN LATERAL (
          SELECT
              p.price,
              p.currency_code
          FROM prc_item_prices p
          JOIN prc_price_lists pl
            ON pl.price_list_id = p.price_list_id
           AND pl.company_id = p.company_id
          WHERE p.company_id = i.company_id
            AND p.item_id = i.item_id
            AND p.uom_id = i.inv_uom_id
            AND pl.is_active = TRUE
          ORDER BY pl.list_num ASC
          LIMIT 1
      ) prc ON TRUE
      WHERE i.company_id = erp_current_company_id()
        AND i.is_active = TRUE
    $v2$;

    EXECUTE $v3$
      CREATE VIEW analytics.sem_bp_receivables
      WITH (security_barrier = true, security_invoker = true) AS
      SELECT
          bp.bp_id,
          bp.company_id,
          bp.bp_code,
          bp.bp_name,
          bp.bp_type,
          bp.currency_code,
          bp.balance_lc::NUMERIC(19,4) AS balance_lc,
          bp.balance_sc::NUMERIC(19,4) AS balance_sc,
          COUNT(inv.doc_entry) FILTER (WHERE inv.doc_status = 'OPEN' AND inv.open_amount_lc > 0)::INTEGER AS open_invoices_count,
          COALESCE(SUM(inv.doc_total_lc), 0)::NUMERIC(19,4) AS total_invoiced_lc,
          COALESCE(SUM(inv.paid_to_date_lc), 0)::NUMERIC(19,4) AS total_paid_lc,
          COALESCE(SUM(inv.open_amount_lc) FILTER (WHERE inv.doc_status = 'OPEN'), 0)::NUMERIC(19,4) AS open_receivables_lc
      FROM bp_master bp
      LEFT JOIN sls_invoices inv
        ON inv.bp_id = bp.bp_id
       AND inv.company_id = bp.company_id
       AND inv.cancel_status = 'NONE'
       AND inv.doc_status <> 'CANCELLED'
      WHERE bp.company_id = erp_current_company_id()
      GROUP BY bp.bp_id, bp.company_id, bp.bp_code, bp.bp_name, bp.bp_type, bp.currency_code, bp.balance_lc, bp.balance_sc
    $v3$;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE 'GRANT USAGE ON SCHEMA analytics TO erp_app_user';
      EXECUTE 'GRANT SELECT ON analytics.sem_sales_analysis, analytics.sem_inventory_status, analytics.sem_bp_receivables TO erp_app_user';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
      EXECUTE 'GRANT USAGE ON SCHEMA analytics TO erp_readonly_role';
      EXECUTE 'GRANT SELECT ON analytics.sem_sales_analysis, analytics.sem_inventory_status, analytics.sem_bp_receivables TO erp_readonly_role';
    END IF;
  END IF;
END $$;

-- 2. Activación persistente de módulos ERP por empresa (Core vs Avanzado Beta Privada)
CREATE TABLE IF NOT EXISTS adm_company_modules (
    company_id   BIGINT NOT NULL,
    module_code  VARCHAR(8) NOT NULL,
    is_enabled   BOOLEAN NOT NULL DEFAULT TRUE,
    tier         VARCHAR(20) NOT NULL DEFAULT 'CORE'
                 CHECK (tier IN ('CORE', 'ADVANCED_BETA')),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by   BIGINT,
    PRIMARY KEY (company_id, module_code)
);

ALTER TABLE adm_company_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE adm_company_modules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_adm_company_modules_isolation ON adm_company_modules;
CREATE POLICY p_adm_company_modules_isolation ON adm_company_modules
  USING (company_id = erp_current_company_id())
  WITH CHECK (company_id = erp_current_company_id());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON adm_company_modules TO erp_app_user;
  END IF;
END $$;
