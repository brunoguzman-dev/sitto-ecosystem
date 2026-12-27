-- ============================================================================
-- SITTO ERP — MÓDULO 09: INVENTARIO, ALMACENES, UBICACIONES, PRECIOS Y PICK & PACK
-- Cumple 100% con modules/08.md (08_MODULE_INVENTORY.md) y Gate 08/09.
-- PostgreSQL 17+ con invariante Stock = Bins = Lotes/Series = FIFO = Contabilidad
-- y aislamiento multiempresa vía FORCE ROW LEVEL SECURITY.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Unidades de Medida (OUOM/OUGP), Grupos de Artículos y Maestro (ObjType 4)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_uoms (
    uom_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    uom_code                VARCHAR(30) NOT NULL,
    uom_name                VARCHAR(100) NOT NULL,
    length_val              erp_qty DEFAULT 0,
    width_val               erp_qty DEFAULT 0,
    height_val              erp_qty DEFAULT 0,
    volume_val              erp_qty DEFAULT 0,
    weight_val              erp_qty DEFAULT 0,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, uom_code)
);

CREATE TABLE IF NOT EXISTS inv_uom_groups (
    uom_group_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    base_uom_id             BIGINT NOT NULL REFERENCES inv_uoms(uom_id),
    is_manual_group         BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS inv_uom_group_lines (
    uom_group_id            BIGINT NOT NULL REFERENCES inv_uom_groups(uom_group_id) ON DELETE CASCADE,
    alt_uom_id              BIGINT NOT NULL REFERENCES inv_uoms(uom_id),
    company_id              BIGINT NOT NULL,
    alt_qty                 erp_qty NOT NULL CHECK (alt_qty > 0),
    base_qty                erp_qty NOT NULL CHECK (base_qty > 0),
    weight_factor           erp_qty DEFAULT 0,
    PRIMARY KEY (uom_group_id, alt_uom_id)
);

CREATE TABLE IF NOT EXISTS inv_item_groups (
    item_group_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    default_gl_method       VARCHAR(15) NOT NULL DEFAULT 'WAREHOUSE'
                            CHECK (default_gl_method IN ('WAREHOUSE', 'ITEM_GROUP', 'ITEM_LEVEL')),
    default_valuation_mthd  VARCHAR(20) NOT NULL DEFAULT 'MOVING_AVERAGE'
                            CHECK (default_valuation_mthd IN ('MOVING_AVERAGE', 'FIFO', 'STANDARD', 'SERIAL_BATCH')),
    default_planning_sys    VARCHAR(10) NOT NULL DEFAULT 'MRP' CHECK (default_planning_sys IN ('MRP', 'NONE')),
    default_procure_mthd    VARCHAR(10) NOT NULL DEFAULT 'BUY' CHECK (default_procure_mthd IN ('BUY', 'MAKE')),
    default_uom_group_id    BIGINT REFERENCES inv_uom_groups(uom_group_id),
    default_cycle_code      VARCHAR(30),
    gl_accounts_json        JSONB NOT NULL DEFAULT '{}'::JSONB,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS inv_items (
    item_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT,
    item_code               erp_code NOT NULL,
    item_name               VARCHAR(200) NOT NULL,
    foreign_name            VARCHAR(200),
    item_type               VARCHAR(15) NOT NULL DEFAULT 'ITEMS'
                            CHECK (item_type IN ('ITEMS', 'LABOR', 'TRAVEL', 'FIXED_ASSET')),
    item_group_id           BIGINT NOT NULL REFERENCES inv_item_groups(item_group_id),
    uom_group_id            BIGINT NOT NULL REFERENCES inv_uom_groups(uom_group_id),
    default_barcode         VARCHAR(80),

    is_inventory_item       BOOLEAN NOT NULL DEFAULT TRUE,
    is_sales_item           BOOLEAN NOT NULL DEFAULT TRUE,
    is_purchase_item        BOOLEAN NOT NULL DEFAULT TRUE,
    is_fixed_asset          BOOLEAN NOT NULL DEFAULT FALSE,
    is_phantom_item         BOOLEAN NOT NULL DEFAULT FALSE,
    is_tax_liable           BOOLEAN NOT NULL DEFAULT TRUE,
    is_wht_liable           BOOLEAN NOT NULL DEFAULT TRUE,

    gl_method               VARCHAR(15) NOT NULL DEFAULT 'WAREHOUSE'
                            CHECK (gl_method IN ('WAREHOUSE', 'ITEM_GROUP', 'ITEM_LEVEL')),
    valuation_method        VARCHAR(20) NOT NULL DEFAULT 'MOVING_AVERAGE'
                            CHECK (valuation_method IN ('MOVING_AVERAGE', 'FIFO', 'STANDARD', 'SERIAL_BATCH')),
    tracking_method         VARCHAR(15) NOT NULL DEFAULT 'NONE'
                            CHECK (tracking_method IN ('NONE', 'BATCH', 'SERIAL')),
    tracking_issue_mode     VARCHAR(20) NOT NULL DEFAULT 'ON_EVERY_TRANS'
                            CHECK (tracking_issue_mode IN ('ON_EVERY_TRANS', 'ON_RELEASE_ONLY')),
    manage_stock_by_whse    BOOLEAN NOT NULL DEFAULT TRUE,
    default_warehouse_id    BIGINT,
    gl_accounts_json        JSONB NOT NULL DEFAULT '{}'::JSONB,

    inv_uom_id              BIGINT NOT NULL REFERENCES inv_uoms(uom_id),
    sales_uom_id            BIGINT NOT NULL REFERENCES inv_uoms(uom_id),
    purch_uom_id            BIGINT NOT NULL REFERENCES inv_uoms(uom_id),
    count_uom_id            BIGINT REFERENCES inv_uoms(uom_id),

    manufacturer_id         BIGINT,
    preferred_vendor_id     BIGINT,
    supplier_catalog_no     VARCHAR(80),
    sales_weight            erp_qty NOT NULL DEFAULT 0,
    sales_volume            erp_qty NOT NULL DEFAULT 0,
    min_inventory_global    erp_qty NOT NULL DEFAULT 0,
    max_inventory_global    erp_qty NOT NULL DEFAULT 0,
    reorder_level_global    erp_qty NOT NULL DEFAULT 0,

    planning_system         VARCHAR(10) NOT NULL DEFAULT 'MRP' CHECK (planning_system IN ('MRP', 'NONE')),
    procurement_method      VARCHAR(10) NOT NULL DEFAULT 'BUY' CHECK (procurement_method IN ('BUY', 'MAKE')),
    order_multiple          erp_qty NOT NULL DEFAULT 0,
    min_order_qty           erp_qty NOT NULL DEFAULT 0,
    lead_time_days          INTEGER NOT NULL DEFAULT 0 CHECK (lead_time_days >= 0),
    tolerance_days          INTEGER NOT NULL DEFAULT 0 CHECK (tolerance_days >= 0),
    issue_method_prod       VARCHAR(15) NOT NULL DEFAULT 'BACKFLUSH'
                            CHECK (issue_method_prod IN ('MANUAL', 'BACKFLUSH')),

    properties_flags        SMALLINT[] NOT NULL DEFAULT '{}',
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    is_frozen               BOOLEAN NOT NULL DEFAULT FALSE,
    image_url               TEXT,
    media_gallery_json      JSONB NOT NULL DEFAULT '[]'::JSONB,
    description             TEXT,
    brand                   VARCHAR(100),
    model                   VARCHAR(100),
    standard_cost_lc        NUMERIC(19,6) NOT NULL DEFAULT 0,
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, item_code)
);

CREATE TABLE IF NOT EXISTS inv_item_barcodes (
    barcode_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id) ON DELETE CASCADE,
    uom_id                  BIGINT NOT NULL REFERENCES inv_uoms(uom_id),
    barcode                 VARCHAR(80) NOT NULL,
    free_text               VARCHAR(120),
    is_default_for_uom      BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, barcode)
);

CREATE TABLE IF NOT EXISTS inv_item_alternatives (
    company_id              BIGINT NOT NULL,
    orig_item_id            BIGINT NOT NULL REFERENCES inv_items(item_id) ON DELETE CASCADE,
    alt_item_id             BIGINT NOT NULL REFERENCES inv_items(item_id) ON DELETE CASCADE,
    match_factor_pct        erp_percent NOT NULL DEFAULT 100 CHECK (match_factor_pct BETWEEN 0 AND 100),
    remarks                 VARCHAR(200),
    PRIMARY KEY (company_id, orig_item_id, alt_item_id),
    CHECK (orig_item_id <> alt_item_id)
);

CREATE TABLE IF NOT EXISTS inv_item_preferred_vendors (
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id) ON DELETE CASCADE,
    vendor_bp_id            BIGINT NOT NULL,
    priority_order          SMALLINT NOT NULL DEFAULT 1,
    PRIMARY KEY (company_id, item_id, vendor_bp_id)
);

-- ----------------------------------------------------------------------------
-- 2. Almacenes, Ubicaciones (Bin Locations), Stock Almacén y Capas FIFO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_warehouses (
    warehouse_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    warehouse_code          erp_code NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    branch_id               BIGINT,
    is_drop_ship            BOOLEAN NOT NULL DEFAULT FALSE,
    is_nettable             BOOLEAN NOT NULL DEFAULT TRUE,
    enable_bin_locations    BOOLEAN NOT NULL DEFAULT FALSE,
    bin_separator           CHAR(1) NOT NULL DEFAULT '-',
    default_bin_id          BIGINT,
    enforce_default_bin     BOOLEAN NOT NULL DEFAULT FALSE,
    enable_receiving_bins   BOOLEAN NOT NULL DEFAULT FALSE,
    auto_alloc_on_receipt   VARCHAR(25) NOT NULL DEFAULT 'DEFAULT_BIN'
                            CHECK (auto_alloc_on_receipt IN ('DEFAULT_BIN', 'RECEIVING_BIN', 'LAST_BIN_RECEIVED', 'ITEM_CURRENT_BIN', 'MANUAL')),
    auto_alloc_on_issue     VARCHAR(30) NOT NULL DEFAULT 'BIN_CODE_ASC'
                            CHECK (auto_alloc_on_issue IN (
                                'SINGLE_CHOICE', 'BIN_CODE_ASC', 'BIN_CODE_DESC',
                                'ALT_SORT_ASC', 'ALT_SORT_DESC', 'DESCENDING_QTY', 'ASCENDING_QTY',
                                'FIFO_BIN', 'LIFO_BIN', 'MANUAL'
                            )),
    gl_inventory_acct_code  erp_code NOT NULL DEFAULT '1.1.04.001',
    gl_accounts_json        JSONB NOT NULL DEFAULT '{}'::JSONB,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS inv_bin_locations (
    bin_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    bin_code                VARCHAR(100) NOT NULL,
    sublevel1_code          VARCHAR(20),
    sublevel2_code          VARCHAR(20),
    sublevel3_code          VARCHAR(20),
    sublevel4_code          VARCHAR(20),
    description             VARCHAR(150),
    alt_sort_code           VARCHAR(50),
    barcode                 VARCHAR(80),
    is_system_bin           BOOLEAN NOT NULL DEFAULT FALSE,
    is_receiving_bin        BOOLEAN NOT NULL DEFAULT FALSE,
    is_inactive             BOOLEAN NOT NULL DEFAULT FALSE,
    exclude_from_auto_alloc BOOLEAN NOT NULL DEFAULT FALSE,
    min_level_qty           erp_qty NOT NULL DEFAULT 0,
    max_level_qty           erp_qty,
    max_weight              erp_qty,
    max_volume              erp_qty,
    item_restriction        VARCHAR(25) NOT NULL DEFAULT 'NONE'
                            CHECK (item_restriction IN ('NONE', 'SPECIFIC_ITEM', 'SINGLE_ITEM_ONLY', 'SPECIFIC_ITEM_GROUP', 'SINGLE_ITEM_GROUP_ONLY')),
    restricted_item_id      BIGINT REFERENCES inv_items(item_id),
    restricted_group_id     BIGINT REFERENCES inv_item_groups(item_group_id),
    batch_restriction       VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (batch_restriction IN ('NONE', 'SINGLE_BATCH_ONLY')),
    uom_restriction         VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (uom_restriction IN ('NONE', 'SPECIFIC_UOM', 'SINGLE_UOM_ONLY')),
    restricted_uom_id       BIGINT REFERENCES inv_uoms(uom_id),
    transaction_restriction VARCHAR(25) NOT NULL DEFAULT 'NONE'
                            CHECK (transaction_restriction IN ('NONE', 'ALL_TRANSACTIONS', 'INBOUND_ONLY', 'OUTBOUND_ONLY', 'ALL_EXCEPT_COUNTING')),
    restriction_reason      VARCHAR(200),
    attributes_json         JSONB NOT NULL DEFAULT '{}'::JSONB,
    UNIQUE (company_id, bin_code)
);

CREATE INDEX IF NOT EXISTS idx_bin_whse_sort
    ON inv_bin_locations (company_id, warehouse_id, is_inactive, is_receiving_bin, alt_sort_code, bin_code);

CREATE TABLE IF NOT EXISTS inv_item_warehouse_stock (
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    in_stock_qty            erp_qty NOT NULL DEFAULT 0 CHECK (in_stock_qty >= 0),
    committed_qty           erp_qty NOT NULL DEFAULT 0 CHECK (committed_qty >= 0),
    ordered_qty             erp_qty NOT NULL DEFAULT 0 CHECK (ordered_qty >= 0),
    avg_unit_cost_lc        erp_price NOT NULL DEFAULT 0,
    standard_cost_lc        erp_price NOT NULL DEFAULT 0,
    stock_value_lc          erp_amount NOT NULL DEFAULT 0,
    min_stock_qty           erp_qty NOT NULL DEFAULT 0,
    max_stock_qty           erp_qty NOT NULL DEFAULT 0,
    reorder_point_qty       erp_qty NOT NULL DEFAULT 0,
    default_bin_id          BIGINT REFERENCES inv_bin_locations(bin_id),
    is_locked               BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (company_id, item_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS inv_bin_stock (
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    bin_id                  BIGINT NOT NULL REFERENCES inv_bin_locations(bin_id),
    on_hand_qty             erp_qty NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0),
    first_receipt_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_receipt_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (company_id, item_id, warehouse_id, bin_id)
);

CREATE TABLE IF NOT EXISTS inv_fifo_layers (
    layer_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    orig_doc_obj_type       INTEGER NOT NULL,
    orig_doc_entry          BIGINT NOT NULL,
    orig_line_num           INTEGER NOT NULL DEFAULT 1,
    posting_date            DATE NOT NULL,
    orig_qty                erp_qty NOT NULL CHECK (orig_qty > 0),
    open_qty                erp_qty NOT NULL CHECK (open_qty >= 0),
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    open_value_lc           erp_amount NOT NULL DEFAULT 0,
    is_closed               BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_fifo_open
    ON inv_fifo_layers (company_id, item_id, warehouse_id, posting_date ASC, layer_id ASC)
    WHERE is_closed = FALSE AND open_qty > 0;

CREATE TABLE IF NOT EXISTS inv_audit_log (
    audit_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    posting_date            DATE NOT NULL,
    obj_type                INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL DEFAULT 0,
    line_num                INTEGER NOT NULL DEFAULT 1,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    item_code               erp_code NOT NULL,
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    warehouse_code          erp_code NOT NULL,
    in_qty                  erp_qty NOT NULL DEFAULT 0,
    out_qty                 erp_qty NOT NULL DEFAULT 0,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    trans_value_lc          erp_amount NOT NULL DEFAULT 0,
    qty_after               erp_qty NOT NULL DEFAULT 0,
    value_after_lc          erp_amount NOT NULL DEFAULT 0,
    je_id                   BIGINT,
    gl_account_code         erp_code NOT NULL DEFAULT '1.1.04.001',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_audit_hist
    ON inv_audit_log (company_id, posting_date, item_id, warehouse_id, audit_id);

-- ----------------------------------------------------------------------------
-- 3. Lotes (10000044), Números de Serie (10000045) y Libro Recall
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_batches (
    batch_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    batch_number            VARCHAR(80) NOT NULL,
    status                  VARCHAR(20) NOT NULL DEFAULT 'RELEASED'
                            CHECK (status IN ('RELEASED', 'NOT_ACCESSIBLE', 'LOCKED')),
    mnf_serial              VARCHAR(80),
    lot_number              VARCHAR(80),
    admission_date          DATE NOT NULL,
    manufacturing_date      DATE,
    expiration_date         DATE,
    location_text           VARCHAR(100),
    notes                   TEXT,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    open_value_lc           erp_amount NOT NULL DEFAULT 0,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, item_id, batch_number)
);

CREATE TABLE IF NOT EXISTS inv_batch_stock (
    company_id              BIGINT NOT NULL,
    batch_id                BIGINT NOT NULL REFERENCES inv_batches(batch_id),
    item_id                 BIGINT NOT NULL,
    warehouse_id            BIGINT NOT NULL,
    bin_id                  BIGINT NOT NULL DEFAULT 0,
    on_hand_qty             erp_qty NOT NULL DEFAULT 0 CHECK (on_hand_qty >= 0),
    committed_qty           erp_qty NOT NULL DEFAULT 0 CHECK (committed_qty >= 0),
    PRIMARY KEY (company_id, batch_id, warehouse_id, bin_id)
);

CREATE INDEX IF NOT EXISTS idx_batch_exp_fefo
    ON inv_batches (company_id, item_id, status, expiration_date ASC NULLS LAST, admission_date ASC);

CREATE TABLE IF NOT EXISTS inv_serials (
    serial_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    serial_number           VARCHAR(80) NOT NULL,
    mnf_serial              VARCHAR(80),
    lot_number              VARCHAR(80),
    status                  VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE'
                            CHECK (status IN ('AVAILABLE', 'ALLOCATED', 'UNAVAILABLE')),
    current_warehouse_id    BIGINT,
    current_bin_id          BIGINT,
    admission_date          DATE NOT NULL,
    manufacturing_date      DATE,
    expiration_date         DATE,
    warranty_start_date     DATE,
    warranty_end_date       DATE,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    notes                   TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, item_id, serial_number)
);

CREATE TABLE IF NOT EXISTS inv_batch_serial_log (
    log_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    posting_date            DATE NOT NULL,
    obj_type                INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    line_num                INTEGER NOT NULL,
    item_id                 BIGINT NOT NULL,
    warehouse_id            BIGINT NOT NULL,
    bin_id                  BIGINT,
    bp_id                   BIGINT,
    bp_name                 VARCHAR(200),
    tracking_type           VARCHAR(10) NOT NULL CHECK (tracking_type IN ('BATCH', 'SERIAL')),
    batch_id                BIGINT REFERENCES inv_batches(batch_id),
    serial_id               BIGINT REFERENCES inv_serials(serial_id),
    direction               VARCHAR(5) NOT NULL CHECK (direction IN ('IN', 'OUT')),
    quantity                erp_qty NOT NULL CHECK (quantity > 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bs_log_batch  ON inv_batch_serial_log (company_id, batch_id, posting_date) WHERE batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bs_log_serial ON inv_batch_serial_log (company_id, serial_id, posting_date) WHERE serial_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Operaciones de Inventario (59, 60, 1250000001, 67, 1470000065, 10000071, 162)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_stock_adjustments (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL CHECK (obj_type IN (59, 60)),
    series_id               BIGINT NOT NULL DEFAULT 59,
    doc_num                 BIGINT NOT NULL,
    doc_num_formatted       VARCHAR(60) NOT NULL,
    posting_date            DATE NOT NULL,
    doc_date                DATE NOT NULL,
    ref2                    VARCHAR(100),
    price_list_id           BIGINT,
    branch_id               BIGINT,
    project_code            erp_code,
    source_prod_order_id    BIGINT,
    journal_entry_id        BIGINT,
    total_value_lc          erp_amount NOT NULL DEFAULT 0,
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, obj_type, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS inv_stock_adjustment_lines (
    doc_entry               BIGINT NOT NULL REFERENCES inv_stock_adjustments(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    quantity                erp_qty NOT NULL CHECK (quantity > 0),
    uom_id                  BIGINT NOT NULL,
    num_per_uom             erp_qty NOT NULL DEFAULT 1,
    inv_quantity            erp_qty NOT NULL,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    offset_account_id       BIGINT NOT NULL,
    offset_account_code     erp_code NOT NULL,
    dim1_code               erp_code,
    project_code            erp_code,
    allocations_json        JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS inv_stock_transfers (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL CHECK (obj_type IN (1250000001, 67)),
    series_id               BIGINT NOT NULL DEFAULT 67,
    doc_num                 BIGINT NOT NULL,
    doc_num_formatted       VARCHAR(60) NOT NULL,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    from_warehouse_id       BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    to_warehouse_id         BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    from_branch_id          BIGINT,
    to_branch_id            BIGINT,
    bp_id                   BIGINT,
    journal_entry_id        BIGINT,
    total_value_lc          erp_amount NOT NULL DEFAULT 0,
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, obj_type, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS inv_stock_transfer_lines (
    doc_entry               BIGINT NOT NULL REFERENCES inv_stock_transfers(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    from_warehouse_id       BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    to_warehouse_id         BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    quantity                erp_qty NOT NULL CHECK (quantity > 0),
    open_quantity           erp_qty NOT NULL DEFAULT 0,
    uom_id                  BIGINT NOT NULL,
    num_per_uom             erp_qty NOT NULL DEFAULT 1,
    inv_quantity            erp_qty NOT NULL,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    from_allocations_json   JSONB NOT NULL DEFAULT '[]'::JSONB,
    to_allocations_json     JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS inv_countings (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 147,
    doc_num                 BIGINT NOT NULL,
    counting_type           VARCHAR(20) NOT NULL DEFAULT 'SINGLE_COUNTER'
                            CHECK (counting_type IN ('SINGLE_COUNTER', 'MULTIPLE_COUNTERS')),
    count_date              DATE NOT NULL,
    count_time              TIME NOT NULL DEFAULT '00:00:00',
    status                  VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    branch_id               BIGINT,
    ref2                    VARCHAR(100),
    remarks                 TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS inv_counting_lines (
    doc_entry               BIGINT NOT NULL REFERENCES inv_countings(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    warehouse_id            BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    bin_id                  BIGINT,
    is_frozen_item          BOOLEAN NOT NULL DEFAULT FALSE,
    in_whse_qty_snapshot    erp_qty NOT NULL,
    is_counted              BOOLEAN NOT NULL DEFAULT FALSE,
    counted_qty             erp_qty NOT NULL DEFAULT 0,
    variance_qty            erp_qty NOT NULL DEFAULT 0,
    variance_pct            erp_percent NOT NULL DEFAULT 0,
    uom_id                  BIGINT NOT NULL,
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    allocations_json        JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS inv_counting_multi_entries (
    doc_entry               BIGINT NOT NULL,
    line_num                INTEGER NOT NULL,
    counter_type            VARCHAR(10) NOT NULL CHECK (counter_type IN ('USER', 'EMPLOYEE', 'TEAM')),
    counter_id              BIGINT NOT NULL,
    company_id              BIGINT NOT NULL,
    counted_qty             erp_qty NOT NULL,
    is_team_count           BOOLEAN NOT NULL DEFAULT FALSE,
    counted_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (doc_entry, line_num, counter_type, counter_id),
    FOREIGN KEY (doc_entry, line_num) REFERENCES inv_counting_lines(doc_entry, line_num) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inv_stock_postings (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 100,
    doc_num                 BIGINT NOT NULL,
    posting_date            DATE NOT NULL,
    count_date              DATE NOT NULL,
    price_source            VARCHAR(25) NOT NULL DEFAULT 'ITEM_COST'
                            CHECK (price_source IN ('ITEM_COST', 'LAST_EVALUATED', 'PRICE_LIST', 'MANUAL')),
    price_list_id           BIGINT,
    branch_id               BIGINT,
    journal_entry_id        BIGINT,
    total_variance_val_lc   erp_amount NOT NULL DEFAULT 0,
    remarks                 TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS inv_stock_posting_lines (
    doc_entry               BIGINT NOT NULL REFERENCES inv_stock_postings(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    base_counting_entry     BIGINT REFERENCES inv_countings(doc_entry),
    base_counting_line      INTEGER,
    item_id                 BIGINT NOT NULL,
    warehouse_id            BIGINT NOT NULL,
    bin_id                  BIGINT,
    in_whse_qty_on_count    erp_qty NOT NULL,
    counted_qty             erp_qty NOT NULL,
    variance_qty            erp_qty NOT NULL,
    unit_cost_lc            erp_price NOT NULL,
    variance_value_lc       erp_amount NOT NULL,
    offset_account_id       BIGINT NOT NULL,
    allocations_json        JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS inv_revaluations (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 162,
    doc_num                 BIGINT NOT NULL,
    reval_type              VARCHAR(25) NOT NULL
                            CHECK (reval_type IN ('PRICE_CHANGE', 'INVENTORY_DEBIT_CREDIT')),
    posting_date            DATE NOT NULL,
    doc_date                DATE NOT NULL,
    branch_id               BIGINT,
    journal_entry_id        BIGINT,
    total_reval_value_lc    erp_amount NOT NULL DEFAULT 0,
    remarks                 TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS inv_revaluation_lines (
    doc_entry               BIGINT NOT NULL REFERENCES inv_revaluations(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    warehouse_id            BIGINT REFERENCES inv_warehouses(warehouse_id),
    fifo_layer_id           BIGINT,
    quantity_affected       erp_qty NOT NULL,
    old_unit_cost_lc        erp_price NOT NULL,
    new_unit_cost_lc        erp_price NOT NULL,
    debit_credit_amount_lc  erp_amount NOT NULL,
    increase_acct_id        BIGINT NOT NULL,
    decrease_acct_id        BIGINT NOT NULL,
    PRIMARY KEY (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 5. Listas de Precios, Precios Especiales y Grupos de Descuento (Motor 5)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prc_price_lists (
    price_list_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    list_num                INTEGER NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    base_price_list_id      BIGINT REFERENCES prc_price_lists(price_list_id),
    factor                  erp_rate NOT NULL DEFAULT 1.00000000 CHECK (factor > 0),
    rounding_method         VARCHAR(25) NOT NULL DEFAULT 'NO_ROUNDING'
                            CHECK (rounding_method IN (
                                'NO_ROUNDING', 'ROUND_TO_FULL_DECIMAL', 'ROUND_TO_FULL_AMOUNT',
                                'ROUND_TO_FULL_TENS', 'FIXED_ENDING_99', 'FIXED_ENDING_90', 'FIXED_INTERVAL'
                            )),
    primary_currency        erp_currency NOT NULL DEFAULT 'PYG',
    is_gross_price          BOOLEAN NOT NULL DEFAULT FALSE,
    valid_from              DATE,
    valid_to                DATE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, list_num),
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS prc_item_prices (
    company_id              BIGINT NOT NULL,
    price_list_id           BIGINT NOT NULL REFERENCES prc_price_lists(price_list_id) ON DELETE CASCADE,
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id) ON DELETE CASCADE,
    uom_id                  BIGINT NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    price                   erp_price NOT NULL DEFAULT 0 CHECK (price >= 0),
    is_manual_override      BOOLEAN NOT NULL DEFAULT FALSE,
    additional_prices_json  JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (company_id, price_list_id, item_id, uom_id)
);

CREATE TABLE IF NOT EXISTS prc_special_prices (
    special_price_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT,
    price_list_id           BIGINT REFERENCES prc_price_lists(price_list_id),
    item_id                 BIGINT NOT NULL REFERENCES inv_items(item_id),
    uom_id                  BIGINT NOT NULL,
    base_discount_pct       erp_percent NOT NULL DEFAULT 0,
    fixed_price             erp_price,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    auto_update_from_list   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_prc_special_prices_scope
    ON prc_special_prices (company_id, COALESCE(bp_id, 0), COALESCE(price_list_id, 0), item_id, uom_id);

CREATE TABLE IF NOT EXISTS prc_special_price_periods (
    period_rule_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    special_price_id        BIGINT NOT NULL REFERENCES prc_special_prices(special_price_id) ON DELETE CASCADE,
    company_id              BIGINT NOT NULL,
    valid_from              DATE NOT NULL,
    valid_to                DATE,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    fixed_price             erp_price,
    scales_json             JSONB NOT NULL DEFAULT '[]'::JSONB
);

CREATE TABLE IF NOT EXISTS prc_discount_groups (
    disc_group_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(120) NOT NULL DEFAULT 'Grupo Descuento',
    scope_type              VARCHAR(15) NOT NULL CHECK (scope_type IN ('ALL_BP', 'BP_GROUP', 'SPECIFIC_BP')),
    bp_group_id             BIGINT,
    bp_id                   BIGINT,
    valid_from              DATE,
    valid_to                DATE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS prc_discount_group_rules (
    rule_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    disc_group_id           BIGINT NOT NULL REFERENCES prc_discount_groups(disc_group_id) ON DELETE CASCADE,
    company_id              BIGINT NOT NULL,
    target_type             VARCHAR(20) NOT NULL
                            CHECK (target_type IN ('ITEM_GROUP', 'ITEM_PROPERTY', 'MANUFACTURER', 'SPECIFIC_ITEM')),
    target_id               BIGINT NOT NULL,
    discount_type           VARCHAR(15) NOT NULL DEFAULT 'PERCENTAGE'
                            CHECK (discount_type IN ('PERCENTAGE', 'PAID_FREE_QTY')),
    discount_pct            erp_percent DEFAULT 0,
    paid_qty                erp_qty,
    free_qty                erp_qty,
    max_free_qty            erp_qty
);

-- ----------------------------------------------------------------------------
-- 6. Gestor Pick & Pack (ObjType 156 — OPKL / PKL1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_pick_lists (
    pick_entry              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    pick_date               DATE NOT NULL,
    picker_user_id          BIGINT,
    picker_name             VARCHAR(120),
    status                  VARCHAR(20) NOT NULL DEFAULT 'RELEASED'
                            CHECK (status IN ('RELEASED', 'PARTIALLY_PICKED', 'PICKED', 'PARTIALLY_DELIVERED', 'CLOSED', 'CANCELLED')),
    branch_id               BIGINT,
    remarks                 TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS inv_pick_list_lines (
    pick_entry              BIGINT NOT NULL REFERENCES inv_pick_lists(pick_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    base_obj_type           INTEGER NOT NULL CHECK (base_obj_type IN (17, 13, 1250000001, 202)),
    base_doc_entry          BIGINT NOT NULL,
    base_line_num           INTEGER NOT NULL,
    item_id                 BIGINT NOT NULL,
    warehouse_id            BIGINT NOT NULL,
    released_qty            erp_qty NOT NULL CHECK (released_qty > 0),
    picked_qty              erp_qty NOT NULL DEFAULT 0 CHECK (picked_qty >= 0),
    delivered_qty           erp_qty NOT NULL DEFAULT 0 CHECK (delivered_qty >= 0),
    line_status             VARCHAR(20) NOT NULL DEFAULT 'RELEASED'
                            CHECK (line_status IN ('RELEASED', 'PICKED', 'CLOSED')),
    allocations_json        JSONB NOT NULL DEFAULT '[]'::JSONB,
    generated_doc_entry     BIGINT,
    PRIMARY KEY (pick_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 6.5 Extensiones Paraguay 2026: NCM Mercosur, Unidades SIFEN y Nota Remisión (NRE)
-- ----------------------------------------------------------------------------
ALTER TABLE inv_uoms
  ADD COLUMN IF NOT EXISTS sifen_uom_code VARCHAR(10) NOT NULL DEFAULT '77';

ALTER TABLE inv_items
  ADD COLUMN IF NOT EXISTS ncm_code           VARCHAR(20),
  ADD COLUMN IF NOT EXISTS sifen_uom_code     VARCHAR(10) NOT NULL DEFAULT '77',
  ADD COLUMN IF NOT EXISTS default_tax_code   erp_code NOT NULL DEFAULT 'IVA10',
  ADD COLUMN IF NOT EXISTS country_of_origin  CHAR(3) NOT NULL DEFAULT 'PRY',
  ADD COLUMN IF NOT EXISTS image_url          TEXT,
  ADD COLUMN IF NOT EXISTS media_gallery_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS description        TEXT,
  ADD COLUMN IF NOT EXISTS brand              VARCHAR(100),
  ADD COLUMN IF NOT EXISTS model              VARCHAR(100),
  ADD COLUMN IF NOT EXISTS standard_cost_lc   NUMERIC(19,6) NOT NULL DEFAULT 0;

ALTER TABLE inv_warehouses
  ADD COLUMN IF NOT EXISTS department_code   SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS city_name         VARCHAR(100) NOT NULL DEFAULT 'Asunción',
  ADD COLUMN IF NOT EXISTS street_address    VARCHAR(220);

CREATE TABLE IF NOT EXISTS inv_py_remision_notes (
    remision_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    remision_number         VARCHAR(30) NOT NULL,
    timbrado_number         VARCHAR(20) NOT NULL,
    timbrado_id             BIGINT,
    issue_date              DATE NOT NULL,
    transfer_start_date     DATE NOT NULL,
    transfer_end_date       DATE NOT NULL,
    reason_code             VARCHAR(35) NOT NULL,
    origin_warehouse_id     BIGINT REFERENCES inv_warehouses(warehouse_id),
    dest_warehouse_id       BIGINT REFERENCES inv_warehouses(warehouse_id),
    origin_department_code  SMALLINT NOT NULL DEFAULT 1,
    origin_address          VARCHAR(220) NOT NULL,
    dest_department_code    SMALLINT NOT NULL DEFAULT 1,
    dest_address            VARCHAR(220) NOT NULL,
    recipient_bp_id         BIGINT,
    recipient_tax_id        VARCHAR(30),
    recipient_name          VARCHAR(200),
    carrier_tax_id          VARCHAR(30),
    carrier_name            VARCHAR(200),
    driver_doc_number       VARCHAR(30) NOT NULL,
    driver_name             VARCHAR(160) NOT NULL,
    vehicle_plate           VARCHAR(20) NOT NULL,
    trailer_plate           VARCHAR(20),
    linked_transfer_entry   BIGINT REFERENCES inv_stock_transfers(doc_entry),
    status                  VARCHAR(20) NOT NULL DEFAULT 'EMITIDA'
                            CHECK (status IN ('EMITIDA', 'EN_TRANSITO', 'ENTREGADA', 'ANULADA')),
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, timbrado_number, remision_number)
);

CREATE TABLE IF NOT EXISTS inv_py_remision_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    remision_id             BIGINT NOT NULL REFERENCES inv_py_remision_notes(remision_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT REFERENCES inv_items(item_id),
    item_code               erp_code NOT NULL,
    description             VARCHAR(220) NOT NULL,
    sifen_uom_code          VARCHAR(10) NOT NULL DEFAULT '77',
    uom_code                VARCHAR(30) NOT NULL DEFAULT 'UN',
    ncm_code                VARCHAR(20),
    quantity                erp_qty NOT NULL CHECK (quantity > 0),
    UNIQUE (remision_id, line_num)
);

-- ----------------------------------------------------------------------------
-- 6B. Inventario de Doble Entrada (Ubicaciones Físicas/Virtuales y Movimientos)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_locations (
    location_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id         BIGINT NOT NULL,
    location_code      VARCHAR(60) NOT NULL,
    name               VARCHAR(150) NOT NULL,
    usage_type         VARCHAR(20) NOT NULL
                       CHECK (usage_type IN ('INTERNAL','SUPPLIER','CUSTOMER','INVENTORY_LOSS','PRODUCTION','TRANSIT')),
    warehouse_id       BIGINT REFERENCES inv_warehouses(warehouse_id) ON DELETE SET NULL,
    is_scrap_location  BOOLEAN NOT NULL DEFAULT FALSE,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, location_code)
);
CREATE INDEX IF NOT EXISTS idx_inv_locations_company_usage ON inv_locations(company_id, usage_type);

CREATE TABLE IF NOT EXISTS inv_stock_moves (
    move_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    posting_date        DATE NOT NULL,
    move_type           VARCHAR(25) NOT NULL
                        CHECK (move_type IN ('RECEIPT','INTERNAL_TRANSFER','DELIVERY','ADJUSTMENT_GAIN','ADJUSTMENT_LOSS','COUNT_VARIANCE')),
    reason_code         VARCHAR(40),
    obj_type            INTEGER NOT NULL,
    doc_entry           BIGINT NOT NULL,
    doc_num             BIGINT NOT NULL,
    doc_ref             VARCHAR(40),
    line_num            INTEGER NOT NULL DEFAULT 1,
    item_id             BIGINT NOT NULL REFERENCES inv_items(item_id),
    item_code           erp_code NOT NULL,
    source_location_id  BIGINT NOT NULL REFERENCES inv_locations(location_id),
    dest_location_id    BIGINT NOT NULL REFERENCES inv_locations(location_id),
    quantity            erp_qty NOT NULL CHECK (quantity > 0),
    uom_id              BIGINT REFERENCES inv_uoms(uom_id),
    unit_cost_lc        erp_price NOT NULL DEFAULT 0,
    total_value_lc      erp_amount NOT NULL DEFAULT 0,
    batch_number        VARCHAR(100),
    serial_number       VARCHAR(100),
    journal_entry_id    BIGINT,
    remarks             TEXT,
    created_by          BIGINT NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (source_location_id <> dest_location_id)
);
CREATE INDEX IF NOT EXISTS idx_inv_stock_moves_company_date ON inv_stock_moves(company_id, posting_date DESC, move_id DESC);
CREATE INDEX IF NOT EXISTS idx_inv_stock_moves_company_item ON inv_stock_moves(company_id, item_id, move_id DESC);

-- ----------------------------------------------------------------------------
-- 7. Row-Level Security (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'inv_uoms',
    'inv_uom_groups',
    'inv_uom_group_lines',
    'inv_item_groups',
    'inv_items',
    'inv_item_barcodes',
    'inv_item_alternatives',
    'inv_item_preferred_vendors',
    'inv_warehouses',
    'inv_bin_locations',
    'inv_item_warehouse_stock',
    'inv_bin_stock',
    'inv_fifo_layers',
    'inv_audit_log',
    'inv_batches',
    'inv_batch_stock',
    'inv_serials',
    'inv_batch_serial_log',
    'inv_stock_adjustments',
    'inv_stock_adjustment_lines',
    'inv_stock_transfers',
    'inv_stock_transfer_lines',
    'inv_countings',
    'inv_counting_lines',
    'inv_counting_multi_entries',
    'inv_stock_postings',
    'inv_stock_posting_lines',
    'inv_revaluations',
    'inv_revaluation_lines',
    'prc_price_lists',
    'prc_item_prices',
    'prc_special_prices',
    'prc_special_price_periods',
    'prc_discount_groups',
    'prc_discount_group_rules',
    'inv_pick_lists',
    'inv_pick_list_lines',
    'inv_py_remision_notes',
    'inv_py_remision_lines',
    'inv_locations',
    'inv_stock_moves'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod09_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod09_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
