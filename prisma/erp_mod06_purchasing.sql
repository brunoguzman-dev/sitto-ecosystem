-- ============================================================================
-- SITTO ERP — MÓDULO 06: COMPRAS - PROVEEDORES (PROCURE-TO-PAY)
-- Cumple con modules/05.md (05_MODULE_PURCHASING.md) y arquitectura Gate 05/06.
-- PostgreSQL 17+ con dominios exactos, inmutabilidad contable y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extensiones idempotentes sobre maestros compartidos (Módulo 01 / 02 / 07)
-- ----------------------------------------------------------------------------
ALTER TABLE demo_items
  ADD COLUMN IF NOT EXISTS qty_ordered erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_purchase_price_lc erp_price NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valuation_method VARCHAR(20) NOT NULL DEFAULT 'MOVING_AVERAGE',
  ADD COLUMN IF NOT EXISTS standard_cost_lc erp_price NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_fixed_asset BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_virtual_asset BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS fa_class_code erp_code,
  ADD COLUMN IF NOT EXISTS over_receipt_tolerance_pct erp_percent NOT NULL DEFAULT 0;

ALTER TABLE adm_tax_codes
  ADD COLUMN IF NOT EXISTS non_deductible_pct erp_percent NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS non_deductible_account_code erp_code;

-- ----------------------------------------------------------------------------
-- 2. Catálogos de Retenciones (WHT) y Tipos de Precios de Entrega (Landed Costs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_wht_codes (
    wht_code_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    erp_code NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    category                VARCHAR(15) NOT NULL DEFAULT 'INVOICE'
                            CHECK (category IN ('INVOICE', 'PAYMENT')),
    base_type               VARCHAR(10) NOT NULL DEFAULT 'VAT'
                            CHECK (base_type IN ('NET', 'VAT')),
    rate_pct                erp_percent NOT NULL DEFAULT 30,
    threshold_amount_lc     erp_amount NOT NULL DEFAULT 0,
    gl_account_code         erp_code NOT NULL DEFAULT '2.1.06.001',
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS pur_landed_cost_types (
    lc_type_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    erp_code NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    default_alloc_method    VARCHAR(35) NOT NULL DEFAULT 'CASH_VALUE_BEFORE_CUSTOMS'
                            CHECK (default_alloc_method IN (
                                'CASH_VALUE_BEFORE_CUSTOMS',
                                'CASH_VALUE_AFTER_CUSTOMS',
                                'QUANTITY',
                                'WEIGHT',
                                'VOLUME',
                                'EQUAL'
                            )),
    clearing_account_code   erp_code NOT NULL DEFAULT '2.1.09.002',
    include_for_customs_def BOOLEAN NOT NULL DEFAULT TRUE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 3. Solicitud de Compra (ObjType 1470000113 — Purchase Request)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_requests (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    requester_user_id       BIGINT NOT NULL DEFAULT 0,
    requester_name          VARCHAR(120) NOT NULL DEFAULT 'Solicitante',
    department_code         erp_code,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    posting_date            DATE NOT NULL,
    req_date                DATE NOT NULL,
    valid_until             DATE,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    total_estimated_lc      erp_amount NOT NULL DEFAULT 0,
    branch_id               BIGINT,
    dim1_code               erp_code,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_request_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_requests(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    unit_measure            VARCHAR(20) NOT NULL DEFAULT 'UN',
    quantity                erp_qty NOT NULL,
    open_qty                erp_qty NOT NULL,
    req_date                DATE NOT NULL,
    line_vendor_id          BIGINT,
    line_vendor_code        erp_code,
    est_unit_price_fc       erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (line_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    dim1_code               erp_code,
    project_code            erp_code,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 4. Oferta de Compra / RFQ (ObjType 540000006 — Purchase Quotation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_quotations (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    rfq_group_num           VARCHAR(50),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    award_status            VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                            CHECK (award_status IN ('PENDING', 'AWARDED', 'LOST', 'PARTIAL')),
    posting_date            DATE NOT NULL,
    valid_until             DATE NOT NULL,
    req_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    subtotal_fc             erp_amount NOT NULL DEFAULT 0,
    subtotal_lc             erp_amount NOT NULL DEFAULT 0,
    vat_lc                  erp_amount NOT NULL DEFAULT 0,
    total_lc                erp_amount NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    branch_id               BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, doc_num)
);

CREATE INDEX IF NOT EXISTS idx_pur_quotations_group
    ON pur_quotations (company_id, rfq_group_num)
    WHERE rfq_group_num IS NOT NULL;

CREATE TABLE IF NOT EXISTS pur_quotation_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_quotations(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    unit_measure            VARCHAR(20) NOT NULL DEFAULT 'UN',
    requested_qty           erp_qty NOT NULL,
    quoted_qty              erp_qty NOT NULL DEFAULT 0,
    open_qty                erp_qty NOT NULL,
    quoted_unit_price_fc    erp_price NOT NULL DEFAULT 0,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    lead_time_days          INTEGER NOT NULL DEFAULT 5,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (line_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 5. Pedido de Compra (ObjType 22 — Purchase Order)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_orders (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    doc_type                VARCHAR(15) NOT NULL DEFAULT 'ITEM'
                            CHECK (doc_type IN ('ITEM', 'SERVICE')),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    posting_date            DATE NOT NULL,
    delivery_date           DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    subtotal_fc             erp_amount NOT NULL DEFAULT 0,
    subtotal_lc             erp_amount NOT NULL DEFAULT 0,
    vat_fc                  erp_amount NOT NULL DEFAULT 0,
    vat_lc                  erp_amount NOT NULL DEFAULT 0,
    total_fc                erp_amount NOT NULL DEFAULT 0,
    total_lc                erp_amount NOT NULL DEFAULT 0,
    is_drop_ship_po         BOOLEAN NOT NULL DEFAULT FALSE,
    linked_so_doc_entry     BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    branch_id               BIGINT,
    dim1_code               erp_code,
    project_code            erp_code,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_order_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_orders(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    unit_measure            VARCHAR(20) NOT NULL DEFAULT 'UN',
    quantity                erp_qty NOT NULL,
    open_qty                erp_qty NOT NULL,
    unit_price_fc           erp_price NOT NULL DEFAULT 0,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_subtotal_fc        erp_amount NOT NULL DEFAULT 0,
    line_subtotal_lc        erp_amount NOT NULL DEFAULT 0,
    line_vat_lc             erp_amount NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    expense_account_code    erp_code,
    over_receipt_tol_pct    erp_percent NOT NULL DEFAULT 0,
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (line_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    dim1_code               erp_code,
    project_code            erp_code,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 6. Entrada de Mercancías OP (ObjType 20 — Goods Receipt PO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_goods_receipts (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_ref_num              VARCHAR(80),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry     BIGINT,
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    subtotal_fc             erp_amount NOT NULL DEFAULT 0,
    subtotal_lc             erp_amount NOT NULL DEFAULT 0,
    freight_cap_lc          erp_amount NOT NULL DEFAULT 0,
    non_deductible_vat_lc   erp_amount NOT NULL DEFAULT 0,
    total_inventory_lc      erp_amount NOT NULL DEFAULT 0,
    total_lc                erp_amount NOT NULL DEFAULT 0,
    journal_entry_id        BIGINT,
    use_perpetual_inv       BOOLEAN NOT NULL DEFAULT TRUE,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    branch_id               BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_goods_receipt_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_goods_receipts(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'WH-01',
    quantity                erp_qty NOT NULL,
    open_qty                erp_qty NOT NULL,
    returned_qty            erp_qty NOT NULL DEFAULT 0,
    unit_price_fc           erp_price NOT NULL DEFAULT 0,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    non_deductible_pct      erp_percent NOT NULL DEFAULT 0,
    non_deductible_cost_lc  erp_amount NOT NULL DEFAULT 0,
    freight_alloc_lc        erp_amount NOT NULL DEFAULT 0,
    landed_cost_added_lc    erp_amount NOT NULL DEFAULT 0,
    line_subtotal_fc        erp_amount NOT NULL DEFAULT 0,
    line_subtotal_lc        erp_amount NOT NULL DEFAULT 0,
    stock_value_lc          erp_amount NOT NULL DEFAULT 0,
    weight_total            NUMERIC(19, 6) NOT NULL DEFAULT 1,
    volume_total            NUMERIC(19, 6) NOT NULL DEFAULT 1,
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (line_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    dim1_code               erp_code,
    project_code            erp_code,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 7. Solicitud de Devolución (234000032) y Devolución de Mercancías (21)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_return_requests (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    posting_date            DATE NOT NULL,
    req_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    total_lc                erp_amount NOT NULL DEFAULT 0,
    reason_code             VARCHAR(80) NOT NULL DEFAULT 'DEFECTO_CALIDAD',
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_return_request_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_return_requests(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    quantity                erp_qty NOT NULL,
    open_qty                erp_qty NOT NULL,
    unit_price_fc           erp_price NOT NULL DEFAULT 0,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    return_reason           VARCHAR(200),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS pur_goods_returns (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'CLOSED'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE',
    posting_date            DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    reopen_base_po          BOOLEAN NOT NULL DEFAULT FALSE,
    total_returned_lc       erp_amount NOT NULL DEFAULT 0,
    journal_entry_id        BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_goods_return_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_goods_returns(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    quantity                erp_qty NOT NULL,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 8. Anticipos a Proveedores (ObjType 204: REQUEST e INVOICE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_down_payments (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    dp_type                 VARCHAR(15) NOT NULL DEFAULT 'INVOICE'
                            CHECK (dp_type IN ('REQUEST', 'INVOICE')),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_ref_num              VARCHAR(80),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    dp_pct                  erp_percent NOT NULL DEFAULT 100,
    net_amount_fc           erp_amount NOT NULL DEFAULT 0,
    net_amount_lc           erp_amount NOT NULL DEFAULT 0,
    vat_amount_fc           erp_amount NOT NULL DEFAULT 0,
    vat_amount_lc           erp_amount NOT NULL DEFAULT 0,
    gross_amount_fc         erp_amount NOT NULL DEFAULT 0,
    gross_amount_lc         erp_amount NOT NULL DEFAULT 0,
    paid_amount_lc          erp_amount NOT NULL DEFAULT 0,
    drawn_amount_lc         erp_amount NOT NULL DEFAULT 0,
    clearing_account_code   erp_code NOT NULL DEFAULT '1.1.06.001',
    journal_entry_id        BIGINT,
    payment_journal_entry_id BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_down_payment_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_down_payments(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    quantity                erp_qty NOT NULL DEFAULT 1,
    unit_price_fc           erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    line_net_lc             erp_amount NOT NULL DEFAULT 0,
    line_vat_lc             erp_amount NOT NULL DEFAULT 0,
    line_gross_lc           erp_amount NOT NULL DEFAULT 0,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 9. Factura de Proveedores y Factura de Reserva (ObjType 18 / 18R)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_invoices (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_ref_num              VARCHAR(80),
    vendor_timbrado         VARCHAR(40),
    doc_type                VARCHAR(15) NOT NULL DEFAULT 'ITEM'
                            CHECK (doc_type IN ('ITEM', 'SERVICE')),
    is_reserve_invoice      BOOLEAN NOT NULL DEFAULT FALSE,
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry     BIGINT,
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    subtotal_fc             erp_amount NOT NULL DEFAULT 0,
    subtotal_lc             erp_amount NOT NULL DEFAULT 0,
    vat_fc                  erp_amount NOT NULL DEFAULT 0,
    vat_lc                  erp_amount NOT NULL DEFAULT 0,
    non_deductible_vat_lc   erp_amount NOT NULL DEFAULT 0,
    wht_total_lc            erp_amount NOT NULL DEFAULT 0,
    dp_drawn_net_lc         erp_amount NOT NULL DEFAULT 0,
    dp_drawn_vat_lc         erp_amount NOT NULL DEFAULT 0,
    dp_drawn_gross_lc       erp_amount NOT NULL DEFAULT 0,
    price_diff_lc           erp_amount NOT NULL DEFAULT 0,
    fx_diff_lc              erp_amount NOT NULL DEFAULT 0,
    inv_diff_portion_lc     erp_amount NOT NULL DEFAULT 0,
    cogs_diff_portion_lc    erp_amount NOT NULL DEFAULT 0,
    total_fc                erp_amount NOT NULL DEFAULT 0,
    total_lc                erp_amount NOT NULL DEFAULT 0,
    net_payable_lc          erp_amount NOT NULL DEFAULT 0,
    paid_to_date_lc         erp_amount NOT NULL DEFAULT 0,
    journal_entry_id        BIGINT,
    fa_capitalization_entry BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    branch_id               BIGINT,
    dim1_code               erp_code,
    project_code            erp_code,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, doc_num)
);

ALTER TABLE pur_invoices
  ADD COLUMN IF NOT EXISTS base_obj_type INTEGER,
  ADD COLUMN IF NOT EXISTS base_doc_entry BIGINT;

-- Índice único parcial anti-duplicidad de comprobante del proveedor
CREATE UNIQUE INDEX IF NOT EXISTS uq_pur_invoices_vendor_ref
    ON pur_invoices (company_id, bp_id, LOWER(TRIM(bp_ref_num)))
    WHERE bp_ref_num IS NOT NULL
      AND LENGTH(TRIM(bp_ref_num)) > 0
      AND cancel_status = 'NONE';

CREATE TABLE IF NOT EXISTS pur_invoice_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_invoices(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    quantity                erp_qty NOT NULL,
    open_qty                erp_qty NOT NULL,
    unit_price_fc           erp_price NOT NULL DEFAULT 0,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    deductible_vat_lc       erp_amount NOT NULL DEFAULT 0,
    non_deductible_vat_lc   erp_amount NOT NULL DEFAULT 0,
    line_subtotal_fc        erp_amount NOT NULL DEFAULT 0,
    line_subtotal_lc        erp_amount NOT NULL DEFAULT 0,
    line_vat_lc             erp_amount NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    wht_liable              BOOLEAN NOT NULL DEFAULT TRUE,
    expense_account_code    erp_code,
    price_diff_lc           erp_amount NOT NULL DEFAULT 0,
    fx_diff_lc              erp_amount NOT NULL DEFAULT 0,
    inv_diff_lc             erp_amount NOT NULL DEFAULT 0,
    cogs_diff_lc            erp_amount NOT NULL DEFAULT 0,
    is_fixed_asset          BOOLEAN NOT NULL DEFAULT FALSE,
    created_asset_codes     JSONB NOT NULL DEFAULT '[]'::JSONB,
    line_status             VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (line_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    dim1_code               erp_code,
    project_code            erp_code,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 10. Nota de Crédito de Proveedores (ObjType 19 — A/P Credit Memo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_credit_memos (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    bp_ref_num              VARCHAR(80),
    doc_status              VARCHAR(15) NOT NULL DEFAULT 'CLOSED'
                            CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE',
    posting_date            DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    without_qty_posting     BOOLEAN NOT NULL DEFAULT FALSE,
    reverse_wht             BOOLEAN NOT NULL DEFAULT FALSE,
    subtotal_fc             erp_amount NOT NULL DEFAULT 0,
    subtotal_lc             erp_amount NOT NULL DEFAULT 0,
    vat_lc                  erp_amount NOT NULL DEFAULT 0,
    wht_reversed_lc         erp_amount NOT NULL DEFAULT 0,
    total_lc                erp_amount NOT NULL DEFAULT 0,
    journal_entry_id        BIGINT,
    fa_credit_memo_entry    BIGINT,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_credit_memo_lines (
    line_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_credit_memos(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    description             VARCHAR(220) NOT NULL,
    quantity                erp_qty NOT NULL,
    unit_price_fc           erp_price NOT NULL DEFAULT 0,
    unit_price_lc           erp_price NOT NULL DEFAULT 0,
    tax_code                erp_code NOT NULL DEFAULT 'IVA10',
    tax_rate_pct            erp_percent NOT NULL DEFAULT 10,
    without_qty_posting     BOOLEAN NOT NULL DEFAULT FALSE,
    line_subtotal_lc        erp_amount NOT NULL DEFAULT 0,
    line_vat_lc             erp_amount NOT NULL DEFAULT 0,
    line_total_lc           erp_amount NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    base_line_num           INTEGER,
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 11. Cuotas, Retenciones WHT y Cruce de Anticipos en Facturas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_document_installments (
    installment_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    inst_num                INTEGER NOT NULL,
    due_date                DATE NOT NULL,
    pct_weight              erp_percent NOT NULL DEFAULT 100,
    amount_fc               erp_amount NOT NULL DEFAULT 0,
    amount_lc               erp_amount NOT NULL DEFAULT 0,
    paid_to_date_lc         erp_amount NOT NULL DEFAULT 0,
    status                  VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (status IN ('OPEN', 'CLOSED')),
    UNIQUE (company_id, obj_type, doc_entry, inst_num)
);

CREATE TABLE IF NOT EXISTS pur_document_wht_lines (
    wht_line_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    wht_code                erp_code NOT NULL,
    category                VARCHAR(15) NOT NULL DEFAULT 'INVOICE',
    base_type               VARCHAR(10) NOT NULL DEFAULT 'VAT',
    taxable_amount_lc       erp_amount NOT NULL DEFAULT 0,
    rate_pct                erp_percent NOT NULL DEFAULT 0,
    wht_amount_lc           erp_amount NOT NULL DEFAULT 0,
    gl_account_code         erp_code NOT NULL DEFAULT '2.1.06.001'
);

CREATE TABLE IF NOT EXISTS pur_invoice_down_payments (
    draw_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    invoice_doc_entry       BIGINT NOT NULL REFERENCES pur_invoices(doc_entry) ON DELETE CASCADE,
    dp_doc_entry            BIGINT NOT NULL REFERENCES pur_down_payments(doc_entry),
    drawn_net_lc            erp_amount NOT NULL DEFAULT 0,
    drawn_vat_lc            erp_amount NOT NULL DEFAULT 0,
    drawn_gross_lc          erp_amount NOT NULL DEFAULT 0,
    is_reversed             BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 12. Precios de Entrega / Importación (ObjType 69 — Landed Costs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_landed_costs (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    vendor_bp_id            BIGINT NOT NULL,
    vendor_bp_code          erp_code NOT NULL,
    vendor_bp_name          VARCHAR(200) NOT NULL,
    broker_bp_id            BIGINT,
    broker_bp_code          erp_code,
    reference_num           VARCHAR(100),
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'USD',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    is_closed_customs       BOOLEAN NOT NULL DEFAULT TRUE,
    customs_affects_inv     BOOLEAN NOT NULL DEFAULT TRUE,
    projected_customs_lc    erp_amount NOT NULL DEFAULT 0,
    actual_customs_lc       erp_amount NOT NULL DEFAULT 0,
    total_fob_lc            erp_amount NOT NULL DEFAULT 0,
    total_before_customs_lc erp_amount NOT NULL DEFAULT 0,
    total_after_customs_lc  erp_amount NOT NULL DEFAULT 0,
    total_added_inv_lc      erp_amount NOT NULL DEFAULT 0,
    total_added_var_lc      erp_amount NOT NULL DEFAULT 0,
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_ORIG')),
    cancelled_doc_entry     BIGINT,
    journal_entry_id        BIGINT,
    remarks                 VARCHAR(500),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, doc_num)
);

CREATE TABLE IF NOT EXISTS pur_landed_cost_items (
    lc_item_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_landed_costs(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    base_obj_type           INTEGER NOT NULL DEFAULT 20,
    base_doc_entry          BIGINT NOT NULL,
    base_line_num           INTEGER NOT NULL,
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    description             VARCHAR(220) NOT NULL,
    line_qty                erp_qty NOT NULL,
    qty_still_in_stock      erp_qty NOT NULL,
    fob_value_lc            erp_amount NOT NULL DEFAULT 0,
    alloc_before_customs_lc erp_amount NOT NULL DEFAULT 0,
    cif_value_lc            erp_amount NOT NULL DEFAULT 0,
    customs_rate_pct        erp_percent NOT NULL DEFAULT 0,
    customs_duty_lc         erp_amount NOT NULL DEFAULT 0,
    alloc_after_customs_lc  erp_amount NOT NULL DEFAULT 0,
    total_landed_added_lc   erp_amount NOT NULL DEFAULT 0,
    added_to_inventory_lc   erp_amount NOT NULL DEFAULT 0,
    added_to_variance_lc    erp_amount NOT NULL DEFAULT 0,
    new_unit_cost_lc        erp_price NOT NULL DEFAULT 0,
    UNIQUE (doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS pur_landed_cost_charges (
    lc_charge_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    doc_entry               BIGINT NOT NULL REFERENCES pur_landed_costs(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    lc_type_id              BIGINT REFERENCES pur_landed_cost_types(lc_type_id),
    lc_type_code            erp_code NOT NULL,
    lc_type_name            VARCHAR(120) NOT NULL,
    alloc_method            VARCHAR(35) NOT NULL,
    include_for_customs     BOOLEAN NOT NULL DEFAULT TRUE,
    amount_fc               erp_amount NOT NULL DEFAULT 0,
    amount_lc               erp_amount NOT NULL DEFAULT 0,
    clearing_account_code   erp_code NOT NULL DEFAULT '2.1.09.002',
    UNIQUE (doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 13. Transacciones Periódicas, Auditoría de Inventario y Mapa de Relaciones
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pur_recurring_templates (
    template_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    erp_code NOT NULL,
    name                    VARCHAR(160) NOT NULL,
    target_obj_type         INTEGER NOT NULL DEFAULT 18 CHECK (target_obj_type IN (22, 18)),
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    frequency               VARCHAR(20) NOT NULL DEFAULT 'MONTHLY'
                            CHECK (frequency IN ('WEEKLY', 'MONTHLY', 'QUARTERLY')),
    next_execution_date     DATE NOT NULL,
    auto_post               BOOLEAN NOT NULL DEFAULT FALSE,
    template_payload        JSONB NOT NULL DEFAULT '{}'::JSONB,
    last_executed_doc_entry BIGINT,
    execution_count         INTEGER NOT NULL DEFAULT 0,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS pur_inventory_audit_log (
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

CREATE INDEX IF NOT EXISTS idx_pur_inv_audit_item
    ON pur_inventory_audit_log (company_id, item_id, posting_date, audit_id);

CREATE TABLE IF NOT EXISTS pur_document_relations (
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

-- ----------------------------------------------------------------------------
-- 13.5 Extensiones Paraguay 2026: Timbrados, Autofactura (AFE) y Despacho SOFIA
-- ----------------------------------------------------------------------------
ALTER TABLE pur_invoices
  ADD COLUMN IF NOT EXISTS vendor_timbrado_valid_to   DATE,
  ADD COLUMN IF NOT EXISTS py_voucher_type            VARCHAR(25) NOT NULL DEFAULT 'FACTURA',
  ADD COLUMN IF NOT EXISTS autofactura_seller_ci      VARCHAR(30),
  ADD COLUMN IF NOT EXISTS autofactura_seller_name    VARCHAR(200),
  ADD COLUMN IF NOT EXISTS autofactura_seller_address VARCHAR(250),
  ADD COLUMN IF NOT EXISTS autofactura_regime         VARCHAR(35),
  ADD COLUMN IF NOT EXISTS own_timbrado_id            BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_pur_invoices_py_voucher_type'
  ) THEN
    ALTER TABLE pur_invoices
      ADD CONSTRAINT chk_pur_invoices_py_voucher_type
      CHECK (py_voucher_type IN ('FACTURA', 'AUTOFACTURA', 'DESPACHO_IMPORTACION', 'BOLETA_RESIMPLE'));
  END IF;
END
$$;

ALTER TABLE pur_credit_memos
  ADD COLUMN IF NOT EXISTS vendor_timbrado          VARCHAR(40),
  ADD COLUMN IF NOT EXISTS vendor_timbrado_valid_to DATE;

ALTER TABLE pur_landed_costs
  ADD COLUMN IF NOT EXISTS sofia_dispatch_number    VARCHAR(50),
  ADD COLUMN IF NOT EXISTS customs_office           VARCHAR(100),
  ADD COLUMN IF NOT EXISTS fob_usd                  erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS freight_usd              erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS insurance_usd            erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cif_usd                  erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cif_lc                   erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS valuation_fee_lc         erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consular_indi_fee_lc     erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS import_vat_10_lc         erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS import_vat_5_lc          erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ire_advance_lc           erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS customs_tax_je_id        BIGINT;

-- ----------------------------------------------------------------------------
-- 14. Row-Level Security (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'pur_wht_codes',
    'pur_landed_cost_types',
    'pur_requests',
    'pur_request_lines',
    'pur_quotations',
    'pur_quotation_lines',
    'pur_orders',
    'pur_order_lines',
    'pur_goods_receipts',
    'pur_goods_receipt_lines',
    'pur_return_requests',
    'pur_return_request_lines',
    'pur_goods_returns',
    'pur_goods_return_lines',
    'pur_down_payments',
    'pur_down_payment_lines',
    'pur_invoices',
    'pur_invoice_lines',
    'pur_credit_memos',
    'pur_credit_memo_lines',
    'pur_document_installments',
    'pur_document_wht_lines',
    'pur_invoice_down_payments',
    'pur_landed_costs',
    'pur_landed_cost_items',
    'pur_landed_cost_charges',
    'pur_recurring_templates',
    'pur_inventory_audit_log',
    'pur_document_relations'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod06_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod06_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
