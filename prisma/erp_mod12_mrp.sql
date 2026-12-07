-- ============================================================================
-- SITTO ERP — MÓDULO 12: MRP (MATERIAL REQUIREMENTS PLANNING)
-- Cumple con modules/11.md (11_MODULE_MRP.md) y arquitectura Gate 11/12.
-- PostgreSQL 17+ con dominios exactos, Low-Level Codes, Pegging y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extensiones idempotentes sobre maestros compartidos (demo_items)
-- ----------------------------------------------------------------------------
ALTER TABLE demo_items
  ADD COLUMN IF NOT EXISTS planning_system VARCHAR(15) NOT NULL DEFAULT 'MRP',
  ADD COLUMN IF NOT EXISTS procurement_method VARCHAR(10) NOT NULL DEFAULT 'BUY',
  ADD COLUMN IF NOT EXISTS order_interval_code VARCHAR(30),
  ADD COLUMN IF NOT EXISTS order_multiple erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_order_qty erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lead_time_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tolerance_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_stock_qty erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_stock_qty erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reorder_point_qty erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS preferred_vendor_code erp_code;

-- ----------------------------------------------------------------------------
-- 2. Almacenes Nettable, Saldos por Almacén y Eventos de Demanda/Oferta
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mrp_warehouses (
    warehouse_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    warehouse_code          erp_code NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    is_nettable             BOOLEAN NOT NULL DEFAULT TRUE,
    is_drop_ship            BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS mrp_item_warehouse_stock (
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    warehouse_code          erp_code NOT NULL,
    in_stock_qty            erp_qty NOT NULL DEFAULT 0,
    committed_qty           erp_qty NOT NULL DEFAULT 0,
    ordered_qty             erp_qty NOT NULL DEFAULT 0,
    min_stock_qty           erp_qty NOT NULL DEFAULT 0,
    max_stock_qty           erp_qty NOT NULL DEFAULT 0,
    reorder_point_qty       erp_qty NOT NULL DEFAULT 0,
    PRIMARY KEY (company_id, item_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS mrp_demand_supply_events (
    event_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'ALM-PLANTA-01',
    event_date              DATE NOT NULL,
    flow_direction          VARCHAR(10) NOT NULL CHECK (flow_direction IN ('SUPPLY', 'DEMAND')),
    source_type             VARCHAR(35) NOT NULL,
    source_obj_type         INTEGER NOT NULL,
    source_doc_entry        BIGINT NOT NULL DEFAULT 0,
    source_doc_num          BIGINT NOT NULL DEFAULT 0,
    source_line_num         INTEGER NOT NULL DEFAULT 0,
    bp_code                 erp_code,
    quantity                erp_qty NOT NULL CHECK (quantity > 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mrp_events_lookup
    ON mrp_demand_supply_events (company_id, item_id, warehouse_code, event_date);

-- ----------------------------------------------------------------------------
-- 3. Intervalos de Pedido y Previsiones de Demanda (ObjType 198 — OFCT/FCT1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mrp_order_intervals (
    interval_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    frequency_type          VARCHAR(15) NOT NULL
                            CHECK (frequency_type IN ('EVERY_N_DAYS', 'WEEKLY', 'MONTHLY')),
    interval_days           INTEGER CHECK (interval_days IS NULL OR interval_days >= 1),
    day_of_week             SMALLINT CHECK (day_of_week IS NULL OR day_of_week BETWEEN 1 AND 7),
    day_of_month            SMALLINT CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS mrp_forecasts (
    forecast_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    forecast_method         VARCHAR(20) NOT NULL DEFAULT 'BASIC'
                            CHECK (forecast_method IN ('BASIC', 'INTELLIGENT_TESM', 'INTELLIGENT_LRDTS', 'HISTORICAL_COPY')),
    view_bucket             VARCHAR(10) NOT NULL DEFAULT 'MONTHLY'
                            CHECK (view_bucket IN ('DAILY', 'WEEKLY', 'MONTHLY')),
    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL,
    branch_id               BIGINT,
    hist_source_obj_type    INTEGER CHECK (hist_source_obj_type IS NULL OR hist_source_obj_type IN (17, 15, 13)),
    hist_start_date         DATE,
    hist_end_date           DATE,
    growth_factor_pct       erp_percent NOT NULL DEFAULT 0,
    outlier_sensitivity_pct erp_percent DEFAULT 25,
    accuracy_mape_pct       erp_percent,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    remarks                 TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, code),
    CONSTRAINT chk_fct_dates CHECK (start_date <= end_date)
);

CREATE TABLE IF NOT EXISTS mrp_forecast_lines (
    forecast_id             BIGINT NOT NULL REFERENCES mrp_forecasts(forecast_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    warehouse_code          erp_code,
    forecast_date           DATE NOT NULL,
    quantity                erp_qty NOT NULL CHECK (quantity >= 0),
    is_manual_override      BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (forecast_id, line_num)
);

CREATE INDEX IF NOT EXISTS idx_mrp_fct_lookup
    ON mrp_forecast_lines (company_id, forecast_id, item_id, warehouse_code, forecast_date);

-- ----------------------------------------------------------------------------
-- 4. Escenarios MRP, Corridas, Resultados, Pegging y Recomendaciones (ObjType 199)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mrp_scenarios (
    scenario_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    name                        VARCHAR(120) NOT NULL,
    description                 VARCHAR(255),
    is_simulation               BOOLEAN NOT NULL DEFAULT FALSE,

    start_date                  DATE NOT NULL,
    end_date                    DATE NOT NULL,
    display_bucket              VARCHAR(15) NOT NULL DEFAULT 'WEEKLY'
                                CHECK (display_bucket IN ('DAILY', 'WEEKLY', 'MONTHLY', 'FULL_HORIZON')),
    ignore_past_due_data        BOOLEAN NOT NULL DEFAULT FALSE,
    max_past_due_date           DATE,
    consider_holidays_prod      BOOLEAN NOT NULL DEFAULT TRUE,
    consider_holidays_purch     BOOLEAN NOT NULL DEFAULT TRUE,
    sort_results_by             VARCHAR(20) NOT NULL DEFAULT 'ITEM_CODE',
    display_items_no_req        BOOLEAN NOT NULL DEFAULT FALSE,

    item_selection_mode         VARCHAR(20) NOT NULL DEFAULT 'ALL_MRP'
                                CHECK (item_selection_mode IN ('ALL_MRP', 'FILTER_CRITERIA', 'EXPLICIT_LIST')),
    item_filter_json            JSONB NOT NULL DEFAULT '{}'::JSONB,
    explicit_item_codes         VARCHAR(50)[] NOT NULL DEFAULT '{}',
    auto_include_bom_components BOOLEAN NOT NULL DEFAULT TRUE,

    run_scope                   VARCHAR(15) NOT NULL DEFAULT 'BY_COMPANY'
                                CHECK (run_scope IN ('BY_COMPANY', 'BY_WAREHOUSE')),
    selected_warehouse_codes    VARCHAR(50)[] NOT NULL DEFAULT '{}',
    branch_id                   BIGINT,
    include_existing_inventory  BOOLEAN NOT NULL DEFAULT TRUE,
    include_demand              BOOLEAN NOT NULL DEFAULT TRUE,
    include_supply              BOOLEAN NOT NULL DEFAULT TRUE,
    inventory_level_policy      VARCHAR(20) NOT NULL DEFAULT 'MIN_LEVEL'
                                CHECK (inventory_level_policy IN ('NONE', 'MIN_LEVEL', 'MAX_LEVEL', 'MIN_AND_MAX', 'REQUIRED_LEVEL')),

    doc_sources_json            JSONB NOT NULL DEFAULT '{
        "salesQuotations": false,
        "salesOrders": true,
        "arReserveInvoices": true,
        "salesBlanketAgreements": true,
        "purchaseOrders": true,
        "apReserveInvoices": true,
        "productionOrders": true,
        "inventoryTransferRequests": true,
        "consumeForecast": true,
        "forecastConsumptionMode": "BACKWARD_THEN_FORWARD",
        "backwardConsumptionDays": 7,
        "forwardConsumptionDays": 7
    }'::JSONB,
    forecast_id                 BIGINT REFERENCES mrp_forecasts(forecast_id) ON DELETE SET NULL,
    recommendation_target_purch VARCHAR(25) NOT NULL DEFAULT 'PURCHASE_ORDER'
                                CHECK (recommendation_target_purch IN ('PURCHASE_ORDER', 'PURCHASE_QUOTATION', 'PURCHASE_REQUEST')),
    consider_whse_transfer_first BOOLEAN NOT NULL DEFAULT FALSE,

    last_run_id                 BIGINT,
    last_run_at                 TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  BIGINT NOT NULL DEFAULT 0,
    version                     INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, name),
    CONSTRAINT chk_mrp_dates CHECK (start_date <= end_date)
);

CREATE TABLE IF NOT EXISTS mrp_runs (
    run_id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    scenario_id                 BIGINT NOT NULL REFERENCES mrp_scenarios(scenario_id) ON DELETE CASCADE,
    status                      VARCHAR(15) NOT NULL DEFAULT 'RUNNING'
                                CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED')),
    started_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at                 TIMESTAMPTZ,
    items_processed             INTEGER NOT NULL DEFAULT 0,
    max_bom_depth               SMALLINT NOT NULL DEFAULT 0,
    recommendations_count       INTEGER NOT NULL DEFAULT 0,
    past_due_warnings_count     INTEGER NOT NULL DEFAULT 0,
    error_message               TEXT,
    executed_by                 BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS mrp_run_results (
    result_id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id                      BIGINT NOT NULL REFERENCES mrp_runs(run_id) ON DELETE CASCADE,
    company_id                  BIGINT NOT NULL,
    item_id                     BIGINT NOT NULL,
    item_code                   erp_code NOT NULL,
    warehouse_code              erp_code NOT NULL DEFAULT 'ALL',
    low_level_code              SMALLINT NOT NULL DEFAULT 0,
    bucket_date                 DATE NOT NULL,
    is_past_due_bucket          BOOLEAN NOT NULL DEFAULT FALSE,
    opening_stock_qty           erp_qty NOT NULL DEFAULT 0,
    supply_qty                  erp_qty NOT NULL DEFAULT 0,
    gross_demand_qty            erp_qty NOT NULL DEFAULT 0,
    net_requirement_qty         erp_qty NOT NULL DEFAULT 0,
    recommended_receipt_qty     erp_qty NOT NULL DEFAULT 0,
    closing_stock_qty           erp_qty NOT NULL DEFAULT 0,
    safety_stock_target_qty     erp_qty NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_mrp_results_lookup
    ON mrp_run_results (run_id, item_id, warehouse_code, bucket_date);

CREATE TABLE IF NOT EXISTS mrp_run_pegging (
    pegging_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id                      BIGINT NOT NULL REFERENCES mrp_runs(run_id) ON DELETE CASCADE,
    company_id                  BIGINT NOT NULL,
    item_id                     BIGINT NOT NULL,
    item_code                   erp_code NOT NULL,
    warehouse_code              erp_code NOT NULL DEFAULT 'ALL',
    event_date                  DATE NOT NULL,
    flow_direction              VARCHAR(10) NOT NULL CHECK (flow_direction IN ('SUPPLY', 'DEMAND')),
    source_type                 VARCHAR(35) NOT NULL
                                CHECK (source_type IN (
                                    'INITIAL_STOCK', 'SAFETY_STOCK', 'FORECAST_NET',
                                    'SALES_QUOTATION', 'SALES_ORDER', 'AR_RESERVE_INV', 'SALES_BLANKET',
                                    'PURCHASE_ORDER', 'PURCHASE_REQUEST', 'PURCHASE_QUOTATION', 'AP_RESERVE_INV', 'PURCHASE_BLANKET',
                                    'PRODUCTION_ORDER_SUPPLY', 'PRODUCTION_ORDER_COMPONENT',
                                    'BOM_DEPENDENT_DEMAND', 'TRANSFER_REQ_IN', 'TRANSFER_REQ_OUT',
                                    'MRP_RECOMMENDATION'
                                )),
    source_obj_type             INTEGER,
    source_doc_entry            BIGINT,
    source_doc_num              BIGINT,
    source_line_num             INTEGER,
    parent_recommendation_id    BIGINT,
    bp_code                     erp_code,
    quantity                    erp_qty NOT NULL,
    consumed_forecast_qty       erp_qty NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_mrp_pegging_item
    ON mrp_run_pegging (run_id, item_id, warehouse_code, event_date);

CREATE TABLE IF NOT EXISTS mrp_recommendations (
    recommendation_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id                      BIGINT NOT NULL REFERENCES mrp_runs(run_id) ON DELETE CASCADE,
    scenario_id                 BIGINT NOT NULL REFERENCES mrp_scenarios(scenario_id) ON DELETE CASCADE,
    company_id                  BIGINT NOT NULL,
    order_type                  VARCHAR(25) NOT NULL
                                CHECK (order_type IN ('PURCHASE_ORDER', 'PURCHASE_QUOTATION', 'PURCHASE_REQUEST', 'PRODUCTION_ORDER', 'INVENTORY_TRANSFER_REQ')),
    item_id                     BIGINT NOT NULL,
    item_code                   erp_code NOT NULL,
    item_name                   VARCHAR(200) NOT NULL DEFAULT '',
    warehouse_code              erp_code NOT NULL,
    from_warehouse_code         erp_code,
    vendor_bp_id                BIGINT,
    vendor_bp_code              erp_code,
    uom_code                    VARCHAR(20) NOT NULL DEFAULT 'UN',
    recommended_qty             erp_qty NOT NULL CHECK (recommended_qty > 0),
    user_adjusted_qty           erp_qty NOT NULL CHECK (user_adjusted_qty > 0),
    release_date                DATE NOT NULL,
    due_date                    DATE NOT NULL,
    is_past_due_release         BOOLEAN NOT NULL DEFAULT FALSE,
    unit_price_doc              erp_price NOT NULL DEFAULT 0,
    currency_code               erp_currency NOT NULL DEFAULT 'PYG',
    line_total_doc              erp_amount NOT NULL DEFAULT 0,
    exception_code              VARCHAR(40),
    status                      VARCHAR(20) NOT NULL DEFAULT 'RECOMMENDED'
                                CHECK (status IN ('RECOMMENDED', 'SELECTED', 'CONVERTED', 'DISMISSED', 'FAILED')),
    converted_obj_type          INTEGER,
    converted_doc_entry         BIGINT,
    converted_at                TIMESTAMPTZ,
    converted_by                BIGINT,
    conversion_error            TEXT,
    version                     INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_mrp_rec_run_status
    ON mrp_recommendations (run_id, status, order_type, vendor_bp_code, release_date);

CREATE TABLE IF NOT EXISTS mrp_transfer_requests (
    doc_entry                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    doc_num                     BIGINT NOT NULL,
    posting_date                DATE NOT NULL,
    due_date                    DATE NOT NULL,
    from_warehouse_code         erp_code NOT NULL,
    to_warehouse_code           erp_code NOT NULL,
    item_id                     BIGINT NOT NULL,
    item_code                   erp_code NOT NULL,
    quantity                    erp_qty NOT NULL CHECK (quantity > 0),
    mrp_recommendation_id       BIGINT,
    status                      VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, doc_num)
);

-- ----------------------------------------------------------------------------
-- 5. Row-Level Security (FORCE RLS) y Permisos Explícitos (solo tablas mrp_*)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'mrp_warehouses',
    'mrp_item_warehouse_stock',
    'mrp_demand_supply_events',
    'mrp_order_intervals',
    'mrp_forecasts',
    'mrp_forecast_lines',
    'mrp_scenarios',
    'mrp_runs',
    'mrp_run_results',
    'mrp_run_pegging',
    'mrp_recommendations',
    'mrp_transfer_requests'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod12_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod12_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON SEQUENCE mrp_warehouses_warehouse_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_demand_supply_events_event_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_order_intervals_interval_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_forecasts_forecast_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_scenarios_scenario_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_runs_run_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_run_results_result_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_run_pegging_pegging_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_recommendations_recommendation_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE mrp_transfer_requests_doc_entry_seq TO erp_app_user;
