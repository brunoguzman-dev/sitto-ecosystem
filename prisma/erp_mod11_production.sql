-- ============================================================================
-- SITTO ERP — MÓDULO 11: PRODUCCIÓN Y MANUFACTURA (PRODUCTION & SHOP FLOOR)
-- Cumple con modules/10.md (10_MODULE_PRODUCTION.md) y arquitectura Gate 10/11.
-- PostgreSQL 17+ con dominios exactos, Backflush atómico, Varianzas WIP y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extensiones idempotentes sobre maestros compartidos (Módulo 01 / 02 / 06)
-- ----------------------------------------------------------------------------
ALTER TABLE demo_items
  ADD COLUMN IF NOT EXISTS qty_ordered erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valuation_method VARCHAR(20) NOT NULL DEFAULT 'MOVING_AVERAGE',
  ADD COLUMN IF NOT EXISTS standard_cost_lc erp_price NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_phantom_item BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS manage_by_batches BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS issue_method VARCHAR(15) NOT NULL DEFAULT 'BACKFLUSH',
  ADD COLUMN IF NOT EXISTS default_warehouse_code erp_code NOT NULL DEFAULT 'ALM-PLANTA-01',
  ADD COLUMN IF NOT EXISTS inventory_account_code erp_code NOT NULL DEFAULT '1.1.04.001',
  ADD COLUMN IF NOT EXISTS wip_account_code erp_code NOT NULL DEFAULT '1.1.04.002',
  ADD COLUMN IF NOT EXISTS wip_variance_account_code erp_code NOT NULL DEFAULT '5.1.04.001';

ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS use_perpetual_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS allow_over_production BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS allow_zero_cost_receipt BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF to_regclass('public.pur_inventory_audit_log') IS NOT NULL THEN
    ALTER TABLE pur_inventory_audit_log
      ADD COLUMN IF NOT EXISTS source_prod_order_id BIGINT;
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 2. Catálogo de Etapas de Ruta (Equivalente a ORST)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prod_route_stages (
    route_stage_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    description             VARCHAR(150) NOT NULL,
    default_waiting_days    INTEGER NOT NULL DEFAULT 0 CHECK (default_waiting_days >= 0),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 3. Listas de Materiales / BOM (ObjType 66 — OITT + ITT1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prod_bom_headers (
    bom_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    parent_item_id          BIGINT NOT NULL,
    parent_item_code        erp_code NOT NULL,
    parent_item_name        VARCHAR(200) NOT NULL DEFAULT '',
    bom_type                VARCHAR(15) NOT NULL DEFAULT 'PRODUCTION'
                            CHECK (bom_type IN ('PRODUCTION', 'SALES', 'ASSEMBLY', 'TEMPLATE')),
    base_quantity           erp_qty NOT NULL DEFAULT 1 CHECK (base_quantity > 0),
    default_warehouse_code  erp_code NOT NULL DEFAULT 'ALM-PLANTA-01',
    price_list_code         VARCHAR(40) NOT NULL DEFAULT 'STANDARD',
    planned_avg_prod_size   erp_qty NOT NULL DEFAULT 1 CHECK (planned_avg_prod_size > 0),
    hide_components_print   BOOLEAN NOT NULL DEFAULT FALSE,
    project_code            erp_code,
    dim1_code               erp_code,
    dim2_code               erp_code,
    dim3_code               erp_code,
    dim4_code               erp_code,
    dim5_code               erp_code,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, parent_item_id)
);

CREATE TABLE IF NOT EXISTS prod_bom_lines (
    bom_id                  BIGINT NOT NULL REFERENCES prod_bom_headers(bom_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    visual_order            INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_type               VARCHAR(15) NOT NULL
                            CHECK (line_type IN ('ITEM', 'RESOURCE', 'ROUTE_STAGE', 'TEXT')),
    item_id                 BIGINT,
    item_code               erp_code,
    resource_id             BIGINT,
    resource_code           erp_code,
    route_stage_id          BIGINT REFERENCES prod_route_stages(route_stage_id),
    route_stage_code        VARCHAR(30),
    stage_seq_num           INTEGER,
    description             VARCHAR(255),
    quantity                erp_qty NOT NULL DEFAULT 0,
    additional_qty          erp_qty NOT NULL DEFAULT 0 CHECK (additional_qty >= 0),
    scrap_pct               erp_percent NOT NULL DEFAULT 0 CHECK (scrap_pct >= 0 AND scrap_pct < 100),
    uom_code                VARCHAR(20) NOT NULL DEFAULT 'UN',
    warehouse_code          erp_code,
    issue_method            VARCHAR(15) NOT NULL DEFAULT 'BACKFLUSH'
                            CHECK (issue_method IN ('MANUAL', 'BACKFLUSH')),
    wip_account_code        erp_code,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    waiting_days            INTEGER NOT NULL DEFAULT 0 CHECK (waiting_days >= 0),
    dim1_code               erp_code,
    project_code            erp_code,
    PRIMARY KEY (bom_id, line_num)
);

CREATE INDEX IF NOT EXISTS idx_prod_bom_lines_item
    ON prod_bom_lines (company_id, item_id) WHERE item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_prod_bom_lines_rsc
    ON prod_bom_lines (company_id, resource_id) WHERE resource_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Órdenes de Fabricación, Etapas de Ruta y Líneas (ObjType 202 — OWOR/WOR4/WOR1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prod_orders (
    doc_entry                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    series_id                   BIGINT NOT NULL DEFAULT 1,
    doc_num                     BIGINT NOT NULL,
    doc_num_formatted           VARCHAR(60) NOT NULL,
    order_type                  VARCHAR(15) NOT NULL DEFAULT 'STANDARD'
                                CHECK (order_type IN ('STANDARD', 'SPECIAL', 'DISASSEMBLY')),
    status                      VARCHAR(15) NOT NULL DEFAULT 'PLANNED'
                                CHECK (status IN ('PLANNED', 'RELEASED', 'CLOSED', 'CANCELLED')),

    parent_item_id              BIGINT NOT NULL,
    parent_item_code            erp_code NOT NULL,
    parent_item_name            VARCHAR(200) NOT NULL,
    uom_code                    VARCHAR(20) NOT NULL DEFAULT 'UN',
    planned_qty                 erp_qty NOT NULL CHECK (planned_qty > 0),
    completed_qty               erp_qty NOT NULL DEFAULT 0 CHECK (completed_qty >= 0),
    rejected_qty                erp_qty NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
    warehouse_code              erp_code NOT NULL DEFAULT 'ALM-PLANTA-01',
    priority                    INTEGER NOT NULL DEFAULT 100 CHECK (priority BETWEEN 0 AND 999),

    posting_date                DATE NOT NULL,
    start_date                  DATE NOT NULL,
    due_date                    DATE NOT NULL,
    closing_date                DATE,
    route_calc_method           VARCHAR(25) NOT NULL DEFAULT 'ON_START_DATE'
                                CHECK (route_calc_method IN (
                                    'ON_START_DATE', 'ON_END_DATE',
                                    'START_DATE_FORWARD', 'END_DATE_BACKWARD', 'MANUAL'
                                )),

    origin_type                 VARCHAR(15) NOT NULL DEFAULT 'MANUAL'
                                CHECK (origin_type IN ('MANUAL', 'MRP', 'SALES_ORDER')),
    linked_sales_order_entry    BIGINT,
    linked_sales_order_line     INTEGER,
    bp_id                       BIGINT,
    bp_code                     erp_code,
    branch_id                   BIGINT,
    project_code                erp_code,
    dim1_code                   erp_code,
    dim2_code                   erp_code,
    dim3_code                   erp_code,
    dim4_code                   erp_code,
    dim5_code                   erp_code,

    actual_item_comp_cost_lc    erp_amount NOT NULL DEFAULT 0,
    actual_resource_cost_lc     erp_amount NOT NULL DEFAULT 0,
    actual_additional_cost_lc   erp_amount NOT NULL DEFAULT 0,
    actual_product_cost_lc      erp_amount NOT NULL DEFAULT 0,
    actual_byproduct_cost_lc    erp_amount NOT NULL DEFAULT 0,
    wip_balance_lc              erp_amount NOT NULL DEFAULT 0,
    total_variance_lc           erp_amount NOT NULL DEFAULT 0,
    closing_journal_entry_id    BIGINT,

    remarks                     TEXT,
    attachment_ids              BIGINT[] NOT NULL DEFAULT '{}',
    udf_values                  JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  BIGINT NOT NULL DEFAULT 0,
    version                     INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, doc_num),
    CONSTRAINT chk_prod_dates CHECK (start_date <= due_date)
);

CREATE INDEX IF NOT EXISTS idx_prod_orders_open
    ON prod_orders (company_id, status, due_date, parent_item_id)
    WHERE status IN ('PLANNED', 'RELEASED');

CREATE TABLE IF NOT EXISTS prod_order_stages (
    order_stage_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry                   BIGINT NOT NULL REFERENCES prod_orders(doc_entry) ON DELETE CASCADE,
    stage_seq_num               INTEGER NOT NULL,
    company_id                  BIGINT NOT NULL,
    route_stage_id              BIGINT REFERENCES prod_route_stages(route_stage_id),
    route_stage_code            VARCHAR(30) NOT NULL,
    name                        VARCHAR(150) NOT NULL,
    start_date                  DATE NOT NULL,
    end_date                    DATE NOT NULL,
    waiting_days                INTEGER NOT NULL DEFAULT 0,
    required_days               NUMERIC(10, 2) NOT NULL DEFAULT 0,
    completion_pct              erp_percent NOT NULL DEFAULT 0 CHECK (completion_pct BETWEEN 0 AND 100),
    UNIQUE (doc_entry, stage_seq_num)
);

CREATE TABLE IF NOT EXISTS prod_order_lines (
    doc_entry                   BIGINT NOT NULL REFERENCES prod_orders(doc_entry) ON DELETE CASCADE,
    line_num                    INTEGER NOT NULL,
    visual_order                INTEGER NOT NULL,
    company_id                  BIGINT NOT NULL,
    line_type                   VARCHAR(15) NOT NULL CHECK (line_type IN ('ITEM', 'RESOURCE', 'TEXT')),
    item_id                     BIGINT,
    item_code                   erp_code,
    resource_id                 BIGINT,
    resource_code               erp_code,
    order_stage_id              BIGINT REFERENCES prod_order_stages(order_stage_id) ON DELETE SET NULL,
    stage_seq_num               INTEGER,
    description                 VARCHAR(255),

    base_qty                    erp_qty NOT NULL DEFAULT 0,
    additional_qty              erp_qty NOT NULL DEFAULT 0,
    scrap_pct                   erp_percent NOT NULL DEFAULT 0,
    planned_qty                 erp_qty NOT NULL DEFAULT 0,
    issued_qty                  erp_qty NOT NULL DEFAULT 0,
    open_qty                    erp_qty GENERATED ALWAYS AS (planned_qty - issued_qty) STORED,
    uom_code                    VARCHAR(20) NOT NULL DEFAULT 'UN',
    warehouse_code              erp_code,
    issue_method                VARCHAR(15) NOT NULL DEFAULT 'BACKFLUSH'
                                CHECK (issue_method IN ('MANUAL', 'BACKFLUSH')),
    start_date                  DATE,
    end_date                    DATE,
    wip_account_code            erp_code,
    actual_issued_cost_lc       erp_amount NOT NULL DEFAULT 0,
    dim1_code                   erp_code,
    project_code                erp_code,
    PRIMARY KEY (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 5. Transacciones de Planta (ObjType 60 Emisión, ObjType 59 Recibo / Devolución)
--    y Trazabilidad Bidireccional de Lotes (Genealogía Recall)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prod_transactions (
    trans_entry                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    obj_type                    INTEGER NOT NULL CHECK (obj_type IN (60, 59)),
    trans_subtype               VARCHAR(25) NOT NULL
                                CHECK (trans_subtype IN ('ISSUE', 'RECEIPT', 'RETURN_COMPONENT')),
    doc_num                     BIGINT NOT NULL,
    prod_order_entry            BIGINT NOT NULL REFERENCES prod_orders(doc_entry) ON DELETE CASCADE,
    posting_date                DATE NOT NULL,
    receipt_type                VARCHAR(15)
                                CHECK (receipt_type IS NULL OR receipt_type IN ('COMPLETED', 'REJECTED')),
    warehouse_code              erp_code NOT NULL,
    total_value_lc              erp_amount NOT NULL DEFAULT 0,
    journal_entry_id            BIGINT,
    remarks                     TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_prod_trans_order
    ON prod_transactions (company_id, prod_order_entry, trans_entry DESC);

CREATE TABLE IF NOT EXISTS prod_transaction_lines (
    trans_line_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    trans_entry                 BIGINT NOT NULL REFERENCES prod_transactions(trans_entry) ON DELETE CASCADE,
    line_num                    INTEGER NOT NULL,
    company_id                  BIGINT NOT NULL,
    prod_order_entry            BIGINT NOT NULL,
    order_line_num              INTEGER,
    line_type                   VARCHAR(15) NOT NULL
                                CHECK (line_type IN ('PARENT_ITEM', 'BYPRODUCT', 'ITEM', 'RESOURCE')),
    item_id                     BIGINT,
    item_code                   erp_code,
    resource_id                 BIGINT,
    resource_code               erp_code,
    description                 VARCHAR(255),
    quantity                    erp_qty NOT NULL,
    unit_cost_lc                erp_price NOT NULL DEFAULT 0,
    total_cost_lc               erp_amount NOT NULL DEFAULT 0,
    warehouse_code              erp_code NOT NULL,
    batch_number                VARCHAR(80),
    bin_code                    VARCHAR(60),
    journal_entry_id            BIGINT
);

CREATE TABLE IF NOT EXISTS prod_batch_serial_log (
    log_id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    batch_number                VARCHAR(80) NOT NULL,
    item_id                     BIGINT NOT NULL,
    item_code                   erp_code NOT NULL,
    item_name                   VARCHAR(200) NOT NULL DEFAULT '',
    direction                   VARCHAR(5) NOT NULL CHECK (direction IN ('IN', 'OUT')),
    quantity                    erp_qty NOT NULL,
    warehouse_code              erp_code NOT NULL DEFAULT 'ALM-PLANTA-01',
    bin_code                    VARCHAR(60),
    source_obj_type             INTEGER NOT NULL,
    source_doc_entry            BIGINT NOT NULL DEFAULT 0,
    source_prod_order_id        BIGINT,
    bp_code                     erp_code,
    bp_name                     VARCHAR(200),
    manufacturing_date          DATE,
    expiration_date             DATE,
    posting_date                DATE NOT NULL,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prod_batch_lookup
    ON prod_batch_serial_log (company_id, batch_number, log_id);
CREATE INDEX IF NOT EXISTS idx_prod_batch_order
    ON prod_batch_serial_log (company_id, source_prod_order_id)
    WHERE source_prod_order_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 6. Row-Level Security (FORCE RLS) y Permisos Explícitos (solo tablas prod_*)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'prod_route_stages',
    'prod_bom_headers',
    'prod_bom_lines',
    'prod_orders',
    'prod_order_stages',
    'prod_order_lines',
    'prod_transactions',
    'prod_transaction_lines',
    'prod_batch_serial_log'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod11_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod11_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON SEQUENCE prod_route_stages_route_stage_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prod_bom_headers_bom_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prod_orders_doc_entry_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prod_order_stages_order_stage_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prod_transactions_trans_entry_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prod_transaction_lines_trans_line_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prod_batch_serial_log_log_id_seq TO erp_app_user;
