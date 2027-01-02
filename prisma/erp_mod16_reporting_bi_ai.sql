-- ============================================================================
-- SITTO ERP — MÓDULO 16: INFORMES, BI & IA (REPORTING, QUERY MANAGER,
-- LAYOUTS, PERVASIVE ANALYTICS, SCHEDULES, ENTERPRISE SEARCH & AI COPILOT)
-- Basado en MODULES/15.md + MODULES/00.md sobre sitto_erp_mod02_db (PostgreSQL 17+)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA IF NOT EXISTS analytics;

-- ----------------------------------------------------------------------------
-- 1. Query Manager y Auditoría de Ejecución SQL
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS rpt_query_categories (
    category_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    permission_group_mask   INTEGER NOT NULL DEFAULT 1,
    is_system_category      BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS rpt_saved_queries (
    query_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    category_id             BIGINT NOT NULL REFERENCES rpt_query_categories(category_id) ON DELETE CASCADE,
    query_code              VARCHAR(50) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    description             TEXT,
    query_type              VARCHAR(20) NOT NULL DEFAULT 'USER_SQL'
                            CHECK (query_type IN ('SYSTEM', 'USER_SQL', 'VISUAL_BUILDER', 'SEMANTIC_MODEL')),
    sql_text                TEXT NOT NULL,
    visual_spec_json        JSONB,
    parameters_schema_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
    execution_target        VARCHAR(15) NOT NULL DEFAULT 'READ_REPLICA'
                            CHECK (execution_target IN ('READ_REPLICA', 'PRIMARY')),
    timeout_ms              INTEGER NOT NULL DEFAULT 15000 CHECK (timeout_ms BETWEEN 1000 AND 120000),
    max_rows                INTEGER NOT NULL DEFAULT 50000 CHECK (max_rows BETWEEN 1 AND 500000),
    is_ast_verified         BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 1,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 1,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, query_code)
);

CREATE TABLE IF NOT EXISTS rpt_query_execution_logs (
    exec_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    user_id                 BIGINT NOT NULL,
    query_id                BIGINT REFERENCES rpt_saved_queries(query_id) ON DELETE SET NULL,
    source_channel          VARCHAR(20) NOT NULL
                            CHECK (source_channel IN ('QUERY_MANAGER', 'ALERT', 'FORMATTED_SEARCH', 'KPI', 'DASHBOARD', 'SCHEDULE', 'AI_COPILOT')),
    sql_hash_sha256         CHAR(64) NOT NULL,
    parameters_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
    status                  VARCHAR(15) NOT NULL CHECK (status IN ('SUCCESS', 'TIMEOUT', 'BLOCKED_AST', 'ERROR')),
    rows_returned           INTEGER NOT NULL DEFAULT 0,
    duration_ms             INTEGER NOT NULL DEFAULT 0,
    error_code              VARCHAR(60),
    executed_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rpt_exec_audit
  ON rpt_query_execution_logs (company_id, executed_at DESC, user_id);

-- ----------------------------------------------------------------------------
-- 2. Gestor de Informes, Layouts de Impresión y Secuencias
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS rpt_layout_templates (
    layout_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    layout_code             VARCHAR(50) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    target_obj_type         INTEGER NOT NULL,
    doc_subtype             VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
    engine_type             VARCHAR(20) NOT NULL DEFAULT 'HTML_PDF'
                            CHECK (engine_type IN ('HTML_PDF', 'TYPST_PDF', 'ZPL_LABEL', 'XLSX_TEMPLATE')),
    language_code           VARCHAR(10) NOT NULL DEFAULT 'es-PY',
    paper_size              VARCHAR(20) NOT NULL DEFAULT 'A4',
    orientation             VARCHAR(10) NOT NULL DEFAULT 'PORTRAIT' CHECK (orientation IN ('PORTRAIT', 'LANDSCAPE')),
    template_source         TEXT NOT NULL,
    data_query_id           BIGINT REFERENCES rpt_saved_queries(query_id) ON DELETE SET NULL,
    assets_json             JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_system_layout        BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 1,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 1,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, layout_code)
);

CREATE TABLE IF NOT EXISTS rpt_layout_defaults (
    default_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    target_obj_type         INTEGER NOT NULL,
    doc_subtype             VARCHAR(20) NOT NULL DEFAULT 'STANDARD',
    scope_type              VARCHAR(20) NOT NULL CHECK (scope_type IN ('COMPANY', 'BRANCH', 'USER', 'BUSINESS_PARTNER')),
    scope_entity_id         BIGINT NOT NULL DEFAULT 0,
    layout_id               BIGINT NOT NULL REFERENCES rpt_layout_templates(layout_id) ON DELETE CASCADE,
    UNIQUE (company_id, target_obj_type, doc_subtype, scope_type, scope_entity_id)
);

CREATE TABLE IF NOT EXISTS rpt_print_sequences (
    sequence_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    target_obj_type         INTEGER NOT NULL,
    steps_json              JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, target_obj_type, name)
);

-- ----------------------------------------------------------------------------
-- 3. Capa Semántica, KPIs y Dashboards (Pervasive Analytics)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS rpt_semantic_models (
    model_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    model_code              VARCHAR(60) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    module_code             VARCHAR(30) NOT NULL,
    db_view_name            VARCHAR(100) NOT NULL,
    required_permission     VARCHAR(80) NOT NULL,
    dimensions_json         JSONB NOT NULL DEFAULT '[]'::jsonb,
    measures_json           JSONB NOT NULL DEFAULT '[]'::jsonb,
    refresh_strategy        VARCHAR(20) NOT NULL DEFAULT 'REALTIME_VIEW'
                            CHECK (refresh_strategy IN ('REALTIME_VIEW', 'MATERIALIZED_15M', 'MATERIALIZED_HOURLY', 'MATERIALIZED_DAILY')),
    last_refreshed_at       TIMESTAMPTZ,
    is_ai_enabled           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, model_code)
);

CREATE TABLE IF NOT EXISTS rpt_kpis (
    kpi_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(50) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    description             VARCHAR(255),
    semantic_model_id       BIGINT REFERENCES rpt_semantic_models(model_id) ON DELETE SET NULL,
    saved_query_id          BIGINT REFERENCES rpt_saved_queries(query_id) ON DELETE SET NULL,
    value_measure_field     VARCHAR(80) NOT NULL,
    value_aggregation       VARCHAR(15) NOT NULL DEFAULT 'SUM' CHECK (value_aggregation IN ('SUM', 'AVG', 'COUNT', 'MIN', 'MAX', 'RAW')),
    date_dimension_field    VARCHAR(80),
    time_range_preset       VARCHAR(25) NOT NULL DEFAULT 'CURRENT_MONTH'
                            CHECK (time_range_preset IN ('TODAY', 'MTD', 'QTD', 'YTD', 'LAST_30_DAYS', 'CURRENT_MONTH', 'PREVIOUS_MONTH', 'ALL_TIME')),
    comparison_preset       VARCHAR(25) DEFAULT 'PREVIOUS_PERIOD'
                            CHECK (comparison_preset IN ('NONE', 'PREVIOUS_PERIOD', 'SAME_PERIOD_LAST_YEAR', 'FIXED_GOAL')),
    goal_value              erp_amount,
    goal_direction          VARCHAR(20) NOT NULL DEFAULT 'HIGHER_IS_BETTER'
                            CHECK (goal_direction IN ('HIGHER_IS_BETTER', 'LOWER_IS_BETTER')),
    threshold_warning_val   erp_amount,
    threshold_critical_val  erp_amount,
    unit_format             VARCHAR(20) NOT NULL DEFAULT 'CURRENCY'
                            CHECK (unit_format IN ('CURRENCY', 'PERCENT', 'NUMBER', 'DAYS', 'HOURS')),
    filters_json            JSONB NOT NULL DEFAULT '[]'::jsonb,
    drilldown_target_json   JSONB,
    is_system_kpi           BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 1,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS rpt_dashboards (
    dashboard_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(50) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    description             VARCHAR(255),
    owner_user_id           BIGINT NOT NULL,
    visibility              VARCHAR(15) NOT NULL DEFAULT 'COMPANY_PUBLIC'
                            CHECK (visibility IN ('PRIVATE', 'ROLE_SHARED', 'COMPANY_PUBLIC')),
    shared_group_ids        BIGINT[] NOT NULL DEFAULT '{}',
    is_default_cockpit      BOOLEAN NOT NULL DEFAULT FALSE,
    global_filters_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 1,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 1,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS rpt_dashboard_widgets (
    widget_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dashboard_id            BIGINT NOT NULL REFERENCES rpt_dashboards(dashboard_id) ON DELETE CASCADE,
    company_id              BIGINT NOT NULL,
    title                   VARCHAR(120) NOT NULL,
    widget_type             VARCHAR(25) NOT NULL
                            CHECK (widget_type IN (
                                'KPI_CARD', 'COUNT_WIDGET', 'BAR_CHART', 'LINE_CHART',
                                'AREA_CHART', 'PIE_DONUT', 'FUNNEL_CHART', 'PIVOT_TABLE',
                                'DATA_GRID', 'WORKBENCH', 'ALERTS_FEED'
                            )),
    kpi_id                  BIGINT REFERENCES rpt_kpis(kpi_id) ON DELETE SET NULL,
    semantic_model_id       BIGINT REFERENCES rpt_semantic_models(model_id) ON DELETE SET NULL,
    saved_query_id          BIGINT REFERENCES rpt_saved_queries(query_id) ON DELETE SET NULL,
    chart_config_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    grid_position_json      JSONB NOT NULL DEFAULT '{"x":0,"y":0,"w":4,"h":3}'::jsonb,
    refresh_interval_sec    INTEGER DEFAULT 300
);

-- ----------------------------------------------------------------------------
-- 4. Informes Programados, Búsqueda Empresarial y Copiloto IA
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS rpt_schedules (
    schedule_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    report_source_type      VARCHAR(20) NOT NULL CHECK (report_source_type IN ('STANDARD_REPORT', 'SAVED_QUERY', 'LAYOUT_REPORT')),
    report_code             VARCHAR(80),
    saved_query_id          BIGINT REFERENCES rpt_saved_queries(query_id) ON DELETE SET NULL,
    layout_id               BIGINT REFERENCES rpt_layout_templates(layout_id) ON DELETE SET NULL,
    output_format           VARCHAR(10) NOT NULL DEFAULT 'PDF' CHECK (output_format IN ('PDF', 'XLSX', 'CSV')),
    parameters_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
    cron_expression         VARCHAR(60) NOT NULL,
    timezone_iana           VARCHAR(60) NOT NULL DEFAULT 'America/Asuncion',
    run_as_user_id          BIGINT NOT NULL,
    recipient_user_ids      BIGINT[] NOT NULL DEFAULT '{}',
    recipient_emails        VARCHAR(150)[] NOT NULL DEFAULT '{}',
    send_if_empty           BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at             TIMESTAMPTZ,
    next_run_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS rpt_schedule_runs (
    run_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    schedule_id             BIGINT NOT NULL REFERENCES rpt_schedules(schedule_id) ON DELETE CASCADE,
    company_id              BIGINT NOT NULL,
    status                  VARCHAR(15) NOT NULL CHECK (status IN ('RUNNING', 'SENT', 'SKIPPED_EMPTY', 'FAILED')),
    rows_count              INTEGER NOT NULL DEFAULT 0,
    artifact_storage_key    VARCHAR(255),
    error_message           TEXT,
    started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at             TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS rpt_search_index (
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL,
    entity_key              VARCHAR(100) NOT NULL,
    display_code            VARCHAR(100) NOT NULL,
    display_title           VARCHAR(255) NOT NULL,
    subtitle                VARCHAR(255),
    branch_id               BIGINT,
    owner_employee_id       BIGINT,
    is_confidential         BOOLEAN NOT NULL DEFAULT FALSE,
    search_vector           TSVECTOR NOT NULL,
    search_text_norm        TEXT NOT NULL,
    metadata_json           JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (company_id, obj_type, entity_key)
);

CREATE INDEX IF NOT EXISTS idx_rpt_search_fts
  ON rpt_search_index USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS idx_rpt_search_trgm
  ON rpt_search_index USING GIN (search_text_norm gin_trgm_ops);

CREATE TABLE IF NOT EXISTS rpt_ai_interactions (
    interaction_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    session_id              UUID NOT NULL,
    user_id                 BIGINT NOT NULL,
    user_prompt             TEXT NOT NULL,
    detected_intent         VARCHAR(40) NOT NULL
                            CHECK (detected_intent IN ('NL2SQL_QUERY', 'VARIANCE_EXPLANATION', 'ANOMALY_SCAN', 'FORECAST_SUMMARY', 'BLOCKED_UNAUTHORIZED')),
    semantic_models_used    VARCHAR(60)[] NOT NULL DEFAULT '{}',
    generated_sql           TEXT,
    ast_validation_passed   BOOLEAN NOT NULL DEFAULT FALSE,
    rows_returned           INTEGER NOT NULL DEFAULT 0,
    deterministic_data_json JSONB,
    assistant_response_md   TEXT NOT NULL,
    chart_suggestion_json   JSONB,
    execution_time_ms       INTEGER NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. Vistas de Seguridad y Capa Semántica Analítica (WITH security_invoker + security_barrier)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE VIEW analytics.sec_chart_of_accounts
WITH (security_barrier = true, security_invoker = true) AS
SELECT
    account_id,
    company_id,
    account_code,
    format_code,
    external_code,
    name,
    drawer_code,
    account_type,
    parent_account_id,
    level_num,
    sort_order,
    is_postable,
    currency_code,
    is_control_account,
    control_bp_type,
    is_cash_account,
    is_budget_relevant,
    is_confidential,
    default_dim1_code,
    default_dim2_code,
    branch_id,
    balance_lc,
    balance_sc,
    balance_fc
FROM fin_chart_of_accounts
WHERE company_id = erp_current_company_id()
  AND is_confidential = FALSE;

CREATE OR REPLACE VIEW analytics.sec_journal_entry_lines
WITH (security_barrier = true, security_invoker = true) AS
SELECT
    jel.trans_id,
    jel.line_id,
    jel.company_id,
    jel.account_id,
    jel.short_name,
    jel.bp_id,
    jel.line_memo,
    jel.debit_lc,
    jel.credit_lc,
    jel.debit_sc,
    jel.credit_sc,
    jel.fc_currency,
    jel.debit_fc,
    jel.credit_fc,
    jel.tax_code,
    jel.dim1_code,
    jel.dim2_code,
    jel.dim3_code,
    jel.dim4_code,
    jel.dim5_code,
    jel.project_code,
    jel.branch_id,
    jel.due_date
FROM fin_journal_entry_lines jel
JOIN fin_chart_of_accounts coa
  ON coa.account_id = jel.account_id
 AND coa.company_id = jel.company_id
WHERE jel.company_id = erp_current_company_id()
  AND coa.is_confidential = FALSE;

CREATE OR REPLACE VIEW analytics.sem_sales_analysis
WITH (security_barrier = true, security_invoker = true) AS
SELECT
    f.flow_id,
    f.company_id,
    f.flow_code,
    f.bp_code,
    f.bp_name,
    f.bp_tax_id,
    f.currency_code,
    f.exchange_rate,
    f.current_stage,
    f.invoice_number,
    COALESCE(f.invoice_date, f.delivery_date, f.order_date, f.quotation_date, f.created_at::DATE) AS posting_date,
    EXTRACT(YEAR FROM COALESCE(f.invoice_date, f.delivery_date, f.order_date, f.quotation_date, f.created_at::DATE))::INTEGER AS fiscal_year,
    EXTRACT(QUARTER FROM COALESCE(f.invoice_date, f.delivery_date, f.order_date, f.quotation_date, f.created_at::DATE))::INTEGER AS fiscal_quarter,
    EXTRACT(MONTH FROM COALESCE(f.invoice_date, f.delivery_date, f.order_date, f.quotation_date, f.created_at::DATE))::INTEGER AS fiscal_month,
    (f.gravado_10_lc + f.gravado_5_lc + f.exento_lc)::NUMERIC(19,4) AS net_amount_lc,
    (f.iva_10_lc + f.iva_5_lc)::NUMERIC(19,4) AS tax_amount_lc,
    f.total_lc::NUMERIC(19,4) AS total_lc,
    f.total_sc::NUMERIC(19,4) AS total_sc,
    f.total_fc::NUMERIC(19,4) AS total_doc,
    f.cogs_total_lc::NUMERIC(19,4) AS cogs_lc,
    ((f.gravado_10_lc + f.gravado_5_lc + f.exento_lc) - f.cogs_total_lc)::NUMERIC(19,4) AS gross_profit_lc,
    CASE
      WHEN NULLIF(f.exchange_rate, 0) IS NULL THEN 0::NUMERIC(19,4)
      WHEN f.currency_code = 'USD' THEN ROUND(((f.gravado_10_lc + f.gravado_5_lc + f.exento_lc) - f.cogs_total_lc) / f.exchange_rate, 2)::NUMERIC(19,4)
      ELSE ROUND(((f.gravado_10_lc + f.gravado_5_lc + f.exento_lc) - f.cogs_total_lc) / f.exchange_rate, 2)::NUMERIC(19,4)
    END AS gross_profit_sc,
    CASE
      WHEN NULLIF((f.gravado_10_lc + f.gravado_5_lc + f.exento_lc), 0) IS NULL THEN 0::NUMERIC(9,2)
      ELSE ROUND((((f.gravado_10_lc + f.gravado_5_lc + f.exento_lc) - f.cogs_total_lc) / (f.gravado_10_lc + f.gravado_5_lc + f.exento_lc)) * 100, 2)::NUMERIC(9,2)
    END AS gross_margin_pct,
    f.paid_amount_lc::NUMERIC(19,4) AS paid_amount_lc,
    (f.total_lc - f.paid_amount_lc)::NUMERIC(19,4) AS open_amount_lc
FROM demo_o2c_flows f
WHERE f.company_id = erp_current_company_id();

CREATE OR REPLACE VIEW analytics.sem_gl_balances
WITH (security_barrier = true, security_invoker = true) AS
SELECT
    jel.company_id,
    je.trans_id,
    je.trans_num,
    je.trans_type,
    je.posting_date,
    EXTRACT(YEAR FROM je.posting_date)::INTEGER AS fiscal_year,
    EXTRACT(MONTH FROM je.posting_date)::INTEGER AS fiscal_month,
    coa.account_code,
    coa.name AS account_name,
    coa.drawer_code,
    coa.account_type,
    coa.is_confidential,
    COALESCE(jel.dim1_code, 'SIN_DIM') AS dim1_code,
    COALESCE(jel.project_code, 'SIN_PROY') AS project_code,
    jel.branch_id,
    jel.debit_lc::NUMERIC(19,4) AS debit_lc,
    jel.credit_lc::NUMERIC(19,4) AS credit_lc,
    (jel.debit_lc - jel.credit_lc)::NUMERIC(19,4) AS net_lc,
    jel.debit_sc::NUMERIC(19,4) AS debit_sc,
    jel.credit_sc::NUMERIC(19,4) AS credit_sc,
    (jel.debit_sc - jel.credit_sc)::NUMERIC(19,4) AS net_sc
FROM fin_journal_entry_lines jel
JOIN fin_journal_entries je
  ON je.trans_id = jel.trans_id
 AND je.company_id = jel.company_id
JOIN fin_chart_of_accounts coa
  ON coa.account_id = jel.account_id
 AND coa.company_id = jel.company_id
WHERE jel.company_id = erp_current_company_id();

CREATE OR REPLACE VIEW analytics.sem_inventory_status
WITH (security_barrier = true, security_invoker = true) AS
SELECT
    i.item_id,
    i.company_id,
    i.item_code,
    i.name AS item_name,
    i.unit_measure,
    i.tax_code,
    i.tax_rate_pct::NUMERIC(9,2) AS tax_rate_pct,
    COALESCE(i.dim1_code, 'GENERAL') AS dim1_code,
    i.qty_on_hand::NUMERIC(19,4) AS qty_on_hand,
    i.qty_committed::NUMERIC(19,4) AS qty_committed,
    (i.qty_on_hand - i.qty_committed)::NUMERIC(19,4) AS qty_available,
    i.avg_cost_pyg::NUMERIC(19,4) AS avg_cost_pyg,
    (i.qty_on_hand * i.avg_cost_pyg)::NUMERIC(19,4) AS inventory_value_lc,
    i.unit_price_pyg::NUMERIC(19,4) AS unit_price_pyg,
    i.unit_price_usd::NUMERIC(19,4) AS unit_price_usd,
    (i.qty_on_hand * i.unit_price_pyg)::NUMERIC(19,4) AS potential_revenue_lc
FROM demo_items i
WHERE i.company_id = erp_current_company_id();

CREATE OR REPLACE VIEW analytics.sem_bp_receivables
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
    COUNT(f.flow_id) FILTER (WHERE f.current_stage = 'INVOICE' AND (f.total_lc - f.paid_amount_lc) > 0)::INTEGER AS open_invoices_count,
    COALESCE(SUM(f.total_lc) FILTER (WHERE f.current_stage IN ('INVOICE', 'PAID')), 0)::NUMERIC(19,4) AS total_invoiced_lc,
    COALESCE(SUM(f.paid_amount_lc), 0)::NUMERIC(19,4) AS total_paid_lc,
    COALESCE(SUM(f.total_lc - f.paid_amount_lc) FILTER (WHERE f.current_stage = 'INVOICE'), 0)::NUMERIC(19,4) AS open_receivables_lc
FROM bp_master bp
LEFT JOIN demo_o2c_flows f
  ON f.bp_id = bp.bp_id
 AND f.company_id = bp.company_id
WHERE bp.company_id = erp_current_company_id()
GROUP BY bp.bp_id, bp.company_id, bp.bp_code, bp.bp_name, bp.bp_type, bp.currency_code, bp.balance_lc, bp.balance_sc;

-- ----------------------------------------------------------------------------
-- 6. Row-Level Security (FORCE RLS) y Permisos por Rol
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'rpt_query_categories',
    'rpt_saved_queries',
    'rpt_query_execution_logs',
    'rpt_layout_templates',
    'rpt_layout_defaults',
    'rpt_print_sequences',
    'rpt_semantic_models',
    'rpt_kpis',
    'rpt_dashboards',
    'rpt_dashboard_widgets',
    'rpt_schedules',
    'rpt_schedule_runs',
    'rpt_search_index',
    'rpt_ai_interactions'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod16_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod16_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
  END LOOP;
END
$$;

GRANT USAGE ON SCHEMA public TO erp_app_user;
GRANT USAGE ON SCHEMA analytics TO erp_app_user;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO erp_app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
GRANT EXECUTE ON FUNCTION erp_current_company_id(), erp_current_user_id() TO erp_app_user;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA analytics FROM erp_readonly_role;
GRANT USAGE ON SCHEMA public TO erp_readonly_role;
GRANT USAGE ON SCHEMA analytics TO erp_readonly_role;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO erp_readonly_role;
GRANT EXECUTE ON FUNCTION erp_current_company_id(), erp_current_user_id() TO erp_readonly_role;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT LIKE 'iam\_%' ESCAPE '\'
      AND tablename NOT LIKE 'ws\_%' ESCAPE '\'
      AND tablename NOT LIKE 'wal\_%' ESCAPE '\'
      AND tablename NOT LIKE 'sc\_%' ESCAPE '\'
      AND tablename <> 'sitto_schema_migrations'
      AND (
        tablename LIKE 'adm\_%' ESCAPE '\'
        OR tablename LIKE 'fin\_%' ESCAPE '\'
        OR tablename LIKE 'bp\_%' ESCAPE '\'
        OR tablename LIKE 'crm\_%' ESCAPE '\'
        OR tablename LIKE 'sls\_%' ESCAPE '\'
        OR tablename LIKE 'pur\_%' ESCAPE '\'
        OR tablename LIKE 'inv\_%' ESCAPE '\'
        OR tablename LIKE 'rsc\_%' ESCAPE '\'
        OR tablename LIKE 'prod\_%' ESCAPE '\'
        OR tablename LIKE 'mrp\_%' ESCAPE '\'
        OR tablename LIKE 'svc\_%' ESCAPE '\'
        OR tablename LIKE 'srv\_%' ESCAPE '\'
        OR tablename LIKE 'hr\_%' ESCAPE '\'
        OR tablename LIKE 'prj\_%' ESCAPE '\'
        OR tablename LIKE 'bi\_%' ESCAPE '\'
        OR tablename LIKE 'rpt\_%' ESCAPE '\'
        OR tablename LIKE 'sifen\_%' ESCAPE '\'
        OR tablename LIKE 'bnk\_%' ESCAPE '\'
        OR tablename LIKE 'fa\_%' ESCAPE '\'
        OR tablename LIKE 'apr\_%' ESCAPE '\'
        OR tablename LIKE 'ext\_%' ESCAPE '\'
        OR tablename LIKE 'sec\_%' ESCAPE '\'
        OR tablename LIKE 'tax\_%' ESCAPE '\'
        OR tablename LIKE 'prc\_%' ESCAPE '\'
        OR tablename LIKE 'mkt\_%' ESCAPE '\'
        OR tablename LIKE 'sys\_%' ESCAPE '\'
        OR tablename LIKE 'demo\_%' ESCAPE '\'
      )
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM erp_readonly_role', t);
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO erp_readonly_role', t);
    END IF;
  END LOOP;
END
$$;
