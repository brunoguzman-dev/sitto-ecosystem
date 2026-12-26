-- ============================================================================
-- SITTO ERP — MÓDULO 05: VENTAS - CLIENTES (ORDER-TO-CASH COMPLETO)
-- Cumple 100% con modules/04.md (04_MODULE_SALES.md) y Gate 04/05.
-- PostgreSQL 17+ con dominios exactos, ATP, Drop-Ship, GSNI, Factura de Reserva,
-- Factura+Pago POS, Anticipos, Notas de Crédito, Sales BOM y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extensiones idempotentes sobre configuración y maestros compartidos
-- ----------------------------------------------------------------------------
ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS use_perpetual_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS use_gsni_account BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS auto_reopen_order_on_return BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS gsni_account_code erp_code NOT NULL DEFAULT '1.1.04.099',
  ADD COLUMN IF NOT EXISTS ar_dp_clearing_acct_code erp_code NOT NULL DEFAULT '2.1.04.001',
  ADD COLUMN IF NOT EXISTS ar_dp_tax_clearing_acct_code erp_code NOT NULL DEFAULT '2.1.04.002';

CREATE TABLE IF NOT EXISTS sls_warehouses (
    warehouse_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    warehouse_code          erp_code NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    branch_id               BIGINT,
    is_drop_ship            BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS sls_bom_definitions (
    bom_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    parent_item_id          BIGINT NOT NULL,
    parent_item_code        erp_code NOT NULL,
    bom_type                VARCHAR(20) NOT NULL DEFAULT 'SALES_BOM'
                            CHECK (bom_type IN ('SALES_BOM', 'ASSEMBLY_BOM')),
    hide_components         BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, parent_item_code)
);

CREATE TABLE IF NOT EXISTS sls_bom_components (
    bom_id                  BIGINT NOT NULL REFERENCES sls_bom_definitions(bom_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    component_item_id       BIGINT NOT NULL,
    component_item_code     erp_code NOT NULL,
    component_description   VARCHAR(200) NOT NULL,
    quantity                erp_qty NOT NULL CHECK (quantity > 0),
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    PRIMARY KEY (bom_id, line_num)
);

-- ----------------------------------------------------------------------------
-- 2. Oferta de Venta (Sales Quotation — ObjType 23 — OQUT/QUT1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_quotations (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 23,
    doc_num                 BIGINT NOT NULL,
    doc_type                VARCHAR(15) NOT NULL DEFAULT 'ITEM' CHECK (doc_type IN ('ITEM', 'SERVICE')),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_tax_id               VARCHAR(50),
    bp_ref_num              VARCHAR(80),
    posting_date            DATE NOT NULL,
    valid_until_date        DATE NOT NULL,
    required_delivery_date  DATE,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    subtotal_doc            erp_amount NOT NULL DEFAULT 0,
    tax_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    gross_profit_total_lc   erp_amount NOT NULL DEFAULT 0,
    opportunity_id          BIGINT,
    blanket_agreement_id    BIGINT,
    payment_terms_id        BIGINT,
    salesperson_id          BIGINT,
    branch_id               BIGINT,
    is_alternative          BOOLEAN NOT NULL DEFAULT FALSE,
    remarks                 VARCHAR(500),
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_quotation_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_quotations(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    tree_type               VARCHAR(25) NOT NULL DEFAULT 'NONE'
                            CHECK (tree_type IN ('NONE', 'SALES_BOM_PARENT', 'SALES_BOM_CHILD', 'ASSEMBLY_BOM_PARENT')),
    item_id                 BIGINT,
    item_code               erp_code,
    bp_catalog_no           VARCHAR(80),
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    open_quantity           erp_qty NOT NULL,
    uom_code                VARCHAR(30) NOT NULL DEFAULT 'UN',
    unit_price              erp_price NOT NULL DEFAULT 0,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    tax_amount_doc          erp_amount NOT NULL DEFAULT 0,
    gross_profit_lc         erp_amount NOT NULL DEFAULT 0,
    required_date           DATE,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 3. Pedido de Venta (Sales Order — ObjType 17 — ORDR/RDR1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_orders (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 17,
    doc_num                 BIGINT NOT NULL,
    doc_type                VARCHAR(15) NOT NULL DEFAULT 'ITEM' CHECK (doc_type IN ('ITEM', 'SERVICE')),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_tax_id               VARCHAR(50),
    bp_ref_num              VARCHAR(80),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    subtotal_doc            erp_amount NOT NULL DEFAULT 0,
    tax_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    gross_profit_total_lc   erp_amount NOT NULL DEFAULT 0,
    confirmed               BOOLEAN NOT NULL DEFAULT TRUE,
    partial_delivery_ok     BOOLEAN NOT NULL DEFAULT TRUE,
    shipping_type_id        BIGINT,
    ship_to_address         VARCHAR(255),
    payment_terms_id        BIGINT,
    salesperson_id          BIGINT,
    branch_id               BIGINT,
    blanket_agreement_id    BIGINT,
    opportunity_id          BIGINT,
    procurement_doc_created BOOLEAN NOT NULL DEFAULT FALSE,
    pick_status             VARCHAR(20) NOT NULL DEFAULT 'NOT_PICKED'
                            CHECK (pick_status IN ('NOT_PICKED', 'RELEASED', 'PARTIALLY_PICKED', 'PICKED')),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_order_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_orders(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    tree_type               VARCHAR(25) NOT NULL DEFAULT 'NONE'
                            CHECK (tree_type IN ('NONE', 'SALES_BOM_PARENT', 'SALES_BOM_CHILD', 'ASSEMBLY_BOM_PARENT')),
    item_id                 BIGINT,
    item_code               erp_code,
    bp_catalog_no           VARCHAR(80),
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    open_quantity           erp_qty NOT NULL,
    uom_code                VARCHAR(30) NOT NULL DEFAULT 'UN',
    unit_price              erp_price NOT NULL DEFAULT 0,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    tax_amount_doc          erp_amount NOT NULL DEFAULT 0,
    gross_profit_lc         erp_amount NOT NULL DEFAULT 0,
    ship_date               DATE,
    backorder_allowed       BOOLEAN NOT NULL DEFAULT TRUE,
    is_drop_ship            BOOLEAN NOT NULL DEFAULT FALSE,
    procure_po_vendor_id    BIGINT,
    linked_po_doc_entry     BIGINT,
    linked_po_line_num      INTEGER,
    linked_prod_order_id    BIGINT,
    picked_quantity         erp_qty NOT NULL DEFAULT 0,
    released_pick_qty       erp_qty NOT NULL DEFAULT 0,
    blanket_agr_line_num    INTEGER,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 4. Entrega de Venta (Delivery Note — ObjType 15 — ODLN/DLN1/DLN7)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_deliveries (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 15,
    doc_num                 BIGINT NOT NULL,
    doc_type                VARCHAR(15) NOT NULL DEFAULT 'ITEM' CHECK (doc_type IN ('ITEM', 'SERVICE')),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry     BIGINT,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_tax_id               VARCHAR(50),
    bp_ref_num              VARCHAR(80),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    subtotal_doc            erp_amount NOT NULL DEFAULT 0,
    tax_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    cogs_total_lc           erp_amount NOT NULL DEFAULT 0,
    shipping_type_id        BIGINT,
    tracking_number         VARCHAR(100),
    carrier_name            VARCHAR(120),
    uses_gsni_account       BOOLEAN NOT NULL DEFAULT FALSE,
    is_from_reserve_invoice BOOLEAN NOT NULL DEFAULT FALSE,
    journal_entry_id        BIGINT,
    blanket_agreement_id    BIGINT,
    salesperson_id          BIGINT,
    branch_id               BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_delivery_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_deliveries(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    tree_type               VARCHAR(25) NOT NULL DEFAULT 'NONE'
                            CHECK (tree_type IN ('NONE', 'SALES_BOM_PARENT', 'SALES_BOM_CHILD', 'ASSEMBLY_BOM_PARENT')),
    item_id                 BIGINT,
    item_code               erp_code,
    bp_catalog_no           VARCHAR(80),
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    open_quantity           erp_qty NOT NULL,
    uom_code                VARCHAR(30) NOT NULL DEFAULT 'UN',
    unit_price              erp_price NOT NULL DEFAULT 0,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    tax_amount_doc          erp_amount NOT NULL DEFAULT 0,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    cogs_amount_lc          erp_amount NOT NULL DEFAULT 0,
    gsni_account_code       erp_code,
    return_reason_id        BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS sls_delivery_packages (
    doc_entry               BIGINT NOT NULL REFERENCES sls_deliveries(doc_entry) ON DELETE CASCADE,
    package_num             INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    package_type_code       VARCHAR(30),
    weight                  erp_qty NOT NULL DEFAULT 0,
    weight_unit_code        VARCHAR(15) DEFAULT 'KG',
    tracking_code           VARCHAR(100),
    items_json              JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (doc_entry, package_num)
);

-- ----------------------------------------------------------------------------
-- 5. Solicitud de Devolución (Return Request — ObjType 234000031) & Devolución (16)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_return_requests (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 234,
    doc_num                 BIGINT NOT NULL,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    rma_number              VARCHAR(60),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_return_request_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_return_requests(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    open_quantity           erp_qty NOT NULL,
    unit_price              erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    return_reason_id        BIGINT,
    return_reason_text      VARCHAR(150),
    return_action           VARCHAR(20) NOT NULL DEFAULT 'RETURN'
                            CHECK (return_action IN ('RETURN', 'CREDIT_MEMO', 'REPLACEMENT')),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS sls_returns (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 16,
    doc_num                 BIGINT NOT NULL,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry     BIGINT,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    posting_date            DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    subtotal_doc            erp_amount NOT NULL DEFAULT 0,
    tax_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    cost_total_lc           erp_amount NOT NULL DEFAULT 0,
    reopened_base_order     BOOLEAN NOT NULL DEFAULT FALSE,
    journal_entry_id        BIGINT,
    blanket_agreement_id    BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_return_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_returns(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    open_quantity           erp_qty NOT NULL,
    unit_price              erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    line_cost_lc            erp_amount NOT NULL DEFAULT 0,
    return_reason_id        BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 6. Solicitud y Factura de Anticipo de Clientes (ObjType 203 — ODPI/DPI1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_down_payments (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 203,
    doc_num                 BIGINT NOT NULL,
    dp_type                 VARCHAR(15) NOT NULL CHECK (dp_type IN ('REQUEST', 'INVOICE')),
    dp_percentage           erp_percent NOT NULL DEFAULT 100 CHECK (dp_percentage > 0 AND dp_percentage <= 100),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    net_total_doc           erp_amount NOT NULL DEFAULT 0,
    tax_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    paid_to_date_doc        erp_amount NOT NULL DEFAULT 0,
    paid_to_date_lc         erp_amount NOT NULL DEFAULT 0,
    drawn_total_doc         erp_amount NOT NULL DEFAULT 0,
    drawn_total_lc          erp_amount NOT NULL DEFAULT 0,
    drawn_tax_doc           erp_amount NOT NULL DEFAULT 0,
    open_draw_amount_doc    erp_amount NOT NULL DEFAULT 0,
    clearing_account_code   erp_code NOT NULL DEFAULT '2.1.04.001',
    tax_clearing_acct_code  erp_code NOT NULL DEFAULT '2.1.04.002',
    journal_entry_id        BIGINT,
    payment_journal_entry_id BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_down_payment_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_down_payments(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(255) NOT NULL,
    quantity                erp_qty NOT NULL DEFAULT 1,
    unit_price              erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_net_doc            erp_amount NOT NULL DEFAULT 0,
    line_tax_doc            erp_amount NOT NULL DEFAULT 0,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 7. Factura de Clientes, Factura + Pago y Factura de Reserva (ObjType 13)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_invoices (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 13,
    doc_num                 BIGINT NOT NULL,
    doc_type                VARCHAR(15) NOT NULL DEFAULT 'ITEM' CHECK (doc_type IN ('ITEM', 'SERVICE')),
    is_reserve_invoice      BOOLEAN NOT NULL DEFAULT FALSE,
    is_pos_invoice_payment  BOOLEAN NOT NULL DEFAULT FALSE,
    linked_incoming_pmt_id  BIGINT,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry     BIGINT,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_tax_id               VARCHAR(50),
    bp_ref_num              VARCHAR(80),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    subtotal_doc            erp_amount NOT NULL DEFAULT 0,
    freight_total_doc       erp_amount NOT NULL DEFAULT 0,
    tax_total_doc           erp_amount NOT NULL DEFAULT 0,
    wht_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_before_dp     erp_amount NOT NULL DEFAULT 0,
    dp_drawn_net_doc        erp_amount NOT NULL DEFAULT 0,
    dp_drawn_tax_doc        erp_amount NOT NULL DEFAULT 0,
    dp_drawn_gross_doc      erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    doc_total_sc            erp_amount NOT NULL DEFAULT 0,
    paid_to_date_doc        erp_amount NOT NULL DEFAULT 0,
    paid_to_date_lc         erp_amount NOT NULL DEFAULT 0,
    open_amount_lc          erp_amount NOT NULL DEFAULT 0,
    gross_profit_total_lc   erp_amount NOT NULL DEFAULT 0,
    num_installments        SMALLINT NOT NULL DEFAULT 1,
    dunning_level           SMALLINT NOT NULL DEFAULT 0,
    last_dunning_date       DATE,
    edocument_uuid          VARCHAR(100),
    edocument_status        VARCHAR(20) DEFAULT 'NOT_APPLICABLE'
                            CHECK (edocument_status IN ('NOT_APPLICABLE', 'PENDING', 'AUTHORIZED', 'REJECTED', 'CANCELLED')),
    payment_terms_id        BIGINT,
    salesperson_id          BIGINT,
    branch_id               BIGINT,
    blanket_agreement_id    BIGINT,
    journal_entry_id        BIGINT,
    payment_je_id           BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_invoice_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_invoices(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    line_status             VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
    tree_type               VARCHAR(25) NOT NULL DEFAULT 'NONE'
                            CHECK (tree_type IN ('NONE', 'SALES_BOM_PARENT', 'SALES_BOM_CHILD', 'ASSEMBLY_BOM_PARENT')),
    item_id                 BIGINT,
    item_code               erp_code,
    bp_catalog_no           VARCHAR(80),
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    account_code            erp_code NOT NULL DEFAULT '4.1.01.001',
    quantity                erp_qty NOT NULL,
    open_quantity           erp_qty NOT NULL,
    delivered_reserve_qty   erp_qty NOT NULL DEFAULT 0,
    open_reserve_deliv_qty  erp_qty NOT NULL DEFAULT 0,
    uom_code                VARCHAR(30) NOT NULL DEFAULT 'UN',
    unit_price              erp_price NOT NULL DEFAULT 0,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    tax_amount_doc          erp_amount NOT NULL DEFAULT 0,
    tax_amount_lc           erp_amount NOT NULL DEFAULT 0,
    base_cost_unit_lc       erp_price NOT NULL DEFAULT 0,
    gross_profit_lc         erp_amount NOT NULL DEFAULT 0,
    commission_pct          erp_percent NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 8. Nota de Crédito de Clientes (ObjType 14 — ORIN/RIN1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_credit_memos (
    doc_entry                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id               BIGINT NOT NULL,
    series_id                BIGINT NOT NULL DEFAULT 14,
    doc_num                  BIGINT NOT NULL,
    doc_type                 VARCHAR(15) NOT NULL DEFAULT 'ITEM' CHECK (doc_type IN ('ITEM', 'SERVICE')),
    doc_status               VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status            VARCHAR(20) NOT NULL DEFAULT 'NONE'
                             CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry      BIGINT,
    bp_id                    BIGINT NOT NULL,
    bp_code                  erp_code NOT NULL,
    bp_name                  VARCHAR(200) NOT NULL,
    posting_date             DATE NOT NULL,
    due_date                 DATE NOT NULL,
    tax_date                 DATE NOT NULL,
    currency_code            erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate            erp_rate NOT NULL DEFAULT 1,
    subtotal_doc             erp_amount NOT NULL DEFAULT 0,
    tax_total_doc            erp_amount NOT NULL DEFAULT 0,
    doc_total_doc            erp_amount NOT NULL DEFAULT 0,
    doc_total_lc             erp_amount NOT NULL DEFAULT 0,
    applied_to_inv_lc        erp_amount NOT NULL DEFAULT 0,
    open_credit_lc           erp_amount NOT NULL DEFAULT 0,
    edocument_uuid           VARCHAR(100),
    edocument_status         VARCHAR(20) DEFAULT 'NOT_APPLICABLE',
    auto_reconciled_recon_id BIGINT,
    journal_entry_id         BIGINT,
    blanket_agreement_id     BIGINT,
    base_obj_type            INTEGER,
    base_doc_entry           BIGINT,
    remarks                  VARCHAR(500),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by               BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_credit_memo_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES sls_credit_memos(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(255) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    unit_price              erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_doc          erp_amount NOT NULL DEFAULT 0,
    tax_amount_doc          erp_amount NOT NULL DEFAULT 0,
    without_qty_posting     BOOLEAN NOT NULL DEFAULT FALSE,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    return_reason_id        BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 9. Tablas Satélite, Asistentes, Periódicas, Borradores y Kardex de Ventas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sls_document_installments (
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    installment_id          SMALLINT NOT NULL,
    due_date                DATE NOT NULL,
    percentage              erp_percent NOT NULL,
    total_doc               erp_amount NOT NULL,
    total_lc                erp_amount NOT NULL,
    total_sc                erp_amount NOT NULL,
    paid_doc                erp_amount NOT NULL DEFAULT 0,
    paid_lc                 erp_amount NOT NULL DEFAULT 0,
    status                  VARCHAR(10) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    dunning_level           SMALLINT NOT NULL DEFAULT 0,
    last_dunning_date       DATE,
    PRIMARY KEY (company_id, obj_type, doc_entry, installment_id)
);

CREATE TABLE IF NOT EXISTS sls_invoice_down_payments (
    company_id              BIGINT NOT NULL,
    invoice_doc_entry       BIGINT NOT NULL REFERENCES sls_invoices(doc_entry),
    dp_doc_entry            BIGINT NOT NULL REFERENCES sls_down_payments(doc_entry),
    line_seq                INTEGER NOT NULL,
    drawn_net_doc           erp_amount NOT NULL CHECK (drawn_net_doc >= 0),
    drawn_tax_doc           erp_amount NOT NULL CHECK (drawn_tax_doc >= 0),
    drawn_gross_doc         erp_amount NOT NULL CHECK (drawn_gross_doc > 0),
    drawn_net_lc            erp_amount NOT NULL,
    drawn_tax_lc            erp_amount NOT NULL,
    drawn_gross_lc          erp_amount NOT NULL,
    PRIMARY KEY (invoice_doc_entry, line_seq)
);

CREATE TABLE IF NOT EXISTS sls_recurring_templates (
    template_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    description             VARCHAR(150) NOT NULL,
    target_obj_type         INTEGER NOT NULL CHECK (target_obj_type IN (23, 17, 15, 13)),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    draft_entry             BIGINT NOT NULL DEFAULT 0,
    frequency               VARCHAR(20) NOT NULL
                            CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUALLY', 'ANNUALLY', 'ONE_TIME')),
    frequency_day           SMALLINT,
    next_execution_date     DATE NOT NULL,
    valid_until             DATE,
    template_payload        JSONB NOT NULL DEFAULT '{}'::JSONB,
    execution_count         INTEGER NOT NULL DEFAULT 0,
    last_executed_doc_entry BIGINT,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS sls_doc_generation_runs (
    run_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    run_name                VARCHAR(120) NOT NULL,
    source_obj_type         INTEGER NOT NULL,
    target_obj_type         INTEGER NOT NULL,
    consolidation_mode      VARCHAR(25) NOT NULL
                            CHECK (consolidation_mode IN ('NO_CONSOLIDATION', 'BY_BP', 'BY_BP_PAYMENT_TERMS', 'BY_BP_SHIP_TO')),
    posting_date            DATE NOT NULL,
    tax_date                DATE NOT NULL,
    status                  VARCHAR(20) NOT NULL CHECK (status IN ('SIMULATED', 'EXECUTED', 'PARTIAL_FAILURE', 'FAILED')),
    source_docs_count       INTEGER NOT NULL DEFAULT 0,
    target_docs_created     INTEGER NOT NULL DEFAULT 0,
    results_json            JSONB NOT NULL DEFAULT '[]'::JSONB,
    executed_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    executed_by             BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sls_drafts (
    draft_entry             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    target_obj_type         INTEGER NOT NULL CHECK (target_obj_type IN (23, 17, 15, 13, 14)),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    posting_date            DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    status                  VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'GENERATED', 'REJECTED')),
    generated_doc_entry     BIGINT,
    payload_json            JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS sls_inventory_audit_log (
    audit_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL DEFAULT 0,
    line_num                INTEGER NOT NULL DEFAULT 0,
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    in_qty                  erp_qty NOT NULL DEFAULT 0,
    out_qty                 erp_qty NOT NULL DEFAULT 0,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    trans_value_lc          erp_amount NOT NULL DEFAULT 0,
    qty_after               erp_qty NOT NULL DEFAULT 0,
    value_after_lc          erp_amount NOT NULL DEFAULT 0,
    avg_cost_after_lc       erp_price NOT NULL DEFAULT 0,
    je_id                   BIGINT,
    posting_date            DATE NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sls_document_relations (
    relation_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    base_obj_type           INTEGER NOT NULL,
    base_doc_entry          BIGINT NOT NULL,
    base_doc_num            BIGINT NOT NULL DEFAULT 0,
    target_obj_type         INTEGER NOT NULL,
    target_doc_entry        BIGINT NOT NULL,
    target_doc_num          BIGINT NOT NULL DEFAULT 0,
    relation_type           VARCHAR(30) NOT NULL DEFAULT 'COPIED_TO',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, base_obj_type, base_doc_entry, target_obj_type, target_doc_entry)
);

CREATE INDEX IF NOT EXISTS idx_sls_orders_open      ON sls_orders (company_id, doc_status, bp_id, due_date) WHERE doc_status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_sls_deliveries_open  ON sls_deliveries (company_id, doc_status, bp_id) WHERE doc_status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_sls_invoices_open    ON sls_invoices (company_id, doc_status, bp_id, due_date) WHERE doc_status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_sls_dp_open_draw     ON sls_down_payments (company_id, bp_id) WHERE open_draw_amount_doc > 0;
CREATE INDEX IF NOT EXISTS idx_sls_inv_audit_item   ON sls_inventory_audit_log (company_id, item_id, posting_date, audit_id);

-- ----------------------------------------------------------------------------
-- 9.5 Extensiones Paraguay 2026: Timbrados, NDE, POS Cierre Z y Recibos Oficiales
-- ----------------------------------------------------------------------------
ALTER TABLE sls_invoices
  ADD COLUMN IF NOT EXISTS py_doc_type_code    VARCHAR(10) NOT NULL DEFAULT 'FAC',
  ADD COLUMN IF NOT EXISTS timbrado_id         BIGINT,
  ADD COLUMN IF NOT EXISTS timbrado_number     VARCHAR(20),
  ADD COLUMN IF NOT EXISTS py_voucher_number   VARCHAR(30),
  ADD COLUMN IF NOT EXISTS py_sale_condition   VARCHAR(15) NOT NULL DEFAULT 'CONTADO',
  ADD COLUMN IF NOT EXISTS pos_session_id      BIGINT,
  ADD COLUMN IF NOT EXISTS linked_remision_id  BIGINT,
  ADD COLUMN IF NOT EXISTS debit_memo_reason   VARCHAR(200),
  ADD COLUMN IF NOT EXISTS receipt_number      VARCHAR(30);

ALTER TABLE sls_credit_memos
  ADD COLUMN IF NOT EXISTS timbrado_id         BIGINT,
  ADD COLUMN IF NOT EXISTS timbrado_number     VARCHAR(20),
  ADD COLUMN IF NOT EXISTS py_voucher_number   VARCHAR(30),
  ADD COLUMN IF NOT EXISTS credit_reason       VARCHAR(200);

ALTER TABLE sls_deliveries
  ADD COLUMN IF NOT EXISTS linked_remision_id     BIGINT,
  ADD COLUMN IF NOT EXISTS linked_remision_number VARCHAR(30);

CREATE TABLE IF NOT EXISTS sls_pos_sessions (
    session_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    branch_id           BIGINT,
    register_code       VARCHAR(30) NOT NULL DEFAULT 'CAJA-01',
    cashier_user_id     BIGINT NOT NULL DEFAULT 0,
    cashier_name        VARCHAR(120) NOT NULL DEFAULT 'Cajero',
    opened_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at           TIMESTAMPTZ,
    opening_float_lc    erp_amount NOT NULL DEFAULT 0,
    expected_cash_lc    erp_amount NOT NULL DEFAULT 0,
    expected_card_lc    erp_amount NOT NULL DEFAULT 0,
    expected_transfer_lc erp_amount NOT NULL DEFAULT 0,
    expected_check_lc   erp_amount NOT NULL DEFAULT 0,
    expected_wht_lc     erp_amount NOT NULL DEFAULT 0,
    counted_cash_lc     erp_amount,
    cash_variance_lc    erp_amount,
    sales_count         INTEGER NOT NULL DEFAULT 0,
    total_sales_lc      erp_amount NOT NULL DEFAULT 0,
    z_closure_je_id     BIGINT,
    status              VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    remarks             VARCHAR(400)
);

CREATE TABLE IF NOT EXISTS sls_official_receipts (
    receipt_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    receipt_number          VARCHAR(30) NOT NULL,
    receipt_date            DATE NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_tax_id               VARCHAR(50),
    invoice_doc_entry       BIGINT REFERENCES sls_invoices(doc_entry),
    invoice_voucher_number  VARCHAR(30),
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    cash_amount_lc          erp_amount NOT NULL DEFAULT 0,
    transfer_amount_lc      erp_amount NOT NULL DEFAULT 0,
    card_amount_lc          erp_amount NOT NULL DEFAULT 0,
    check_amount_lc         erp_amount NOT NULL DEFAULT 0,
    wht_iva_amount_lc       erp_amount NOT NULL DEFAULT 0,
    wht_cert_number         VARCHAR(40),
    total_collected_lc      erp_amount NOT NULL DEFAULT 0,
    change_given_lc         erp_amount NOT NULL DEFAULT 0,
    pos_session_id          BIGINT REFERENCES sls_pos_sessions(session_id),
    journal_entry_id        BIGINT,
    recon_num               BIGINT,
    status                  VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
    remarks                 VARCHAR(400),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, receipt_number)
);

CREATE TABLE IF NOT EXISTS sls_pos_cash_movements (
    movement_id             BIGSERIAL PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    session_id              BIGINT NOT NULL,
    movement_type           VARCHAR(16) NOT NULL CHECK (movement_type IN ('CASH_IN', 'CASH_OUT')),
    amount_lc               NUMERIC(18,2) NOT NULL CHECK (amount_lc > 0),
    reason                  TEXT NOT NULL,
    journal_entry_id        BIGINT,
    created_by              BIGINT NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sls_pos_cash_mov_session
    ON sls_pos_cash_movements(company_id, session_id);

-- ----------------------------------------------------------------------------
-- 10. Row-Level Security (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'sls_warehouses',
    'sls_bom_definitions',
    'sls_bom_components',
    'sls_quotations',
    'sls_quotation_lines',
    'sls_orders',
    'sls_order_lines',
    'sls_deliveries',
    'sls_delivery_lines',
    'sls_delivery_packages',
    'sls_return_requests',
    'sls_return_request_lines',
    'sls_returns',
    'sls_return_lines',
    'sls_down_payments',
    'sls_down_payment_lines',
    'sls_invoices',
    'sls_invoice_lines',
    'sls_credit_memos',
    'sls_credit_memo_lines',
    'sls_document_installments',
    'sls_invoice_down_payments',
    'sls_recurring_templates',
    'sls_doc_generation_runs',
    'sls_drafts',
    'sls_inventory_audit_log',
    'sls_document_relations',
    'sls_pos_sessions',
    'sls_pos_cash_movements',
    'sls_official_receipts'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod05_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod05_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
