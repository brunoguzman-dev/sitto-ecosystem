-- ============================================================================
-- SITTO ERP — MÓDULO 07: SOCIOS DE NEGOCIOS (BUSINESS PARTNERS)
-- Cumple 100% con modules/06.md (06_MODULE_BUSINESS_PARTNERS.md) y Gate 06/07.
-- PostgreSQL 17+ con dominios exactos, Consolidación Padre/Hijo, Acuerdos
-- Globales (1250000025), Reconciliación Multi-SN (321), Dunning y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Grupos de Socios de Negocios (OCRG)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bp_groups (
    bp_group_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    group_type              VARCHAR(15) NOT NULL CHECK (group_type IN ('CUSTOMER', 'VENDOR')),
    default_price_list_id   BIGINT,
    default_effective_disc  VARCHAR(15) NOT NULL DEFAULT 'LOWEST'
                            CHECK (default_effective_disc IN ('LOWEST', 'HIGHEST', 'AVERAGE', 'TOTAL', 'MULTIPLIED')),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, group_type, code)
);

-- ----------------------------------------------------------------------------
-- 2. Extensión Idempotente de bp_master (OCRD — ObjType 2)
-- ----------------------------------------------------------------------------
ALTER TABLE bp_master
  ADD COLUMN IF NOT EXISTS series_id                  BIGINT,
  ADD COLUMN IF NOT EXISTS foreign_name               VARCHAR(200),
  ADD COLUMN IF NOT EXISTS bp_group_id                BIGINT,
  ADD COLUMN IF NOT EXISTS entity_class               VARCHAR(15) NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN IF NOT EXISTS tax_id                     VARCHAR(50),
  ADD COLUMN IF NOT EXISTS additional_id              VARCHAR(50),
  ADD COLUMN IF NOT EXISTS unified_tax_id             VARCHAR(50),
  ADD COLUMN IF NOT EXISTS phone1                     VARCHAR(50),
  ADD COLUMN IF NOT EXISTS phone2                     VARCHAR(50),
  ADD COLUMN IF NOT EXISTS mobile_phone               VARCHAR(50),
  ADD COLUMN IF NOT EXISTS email                      VARCHAR(150),
  ADD COLUMN IF NOT EXISTS website                    VARCHAR(150),
  ADD COLUMN IF NOT EXISTS salesperson_id             BIGINT,
  ADD COLUMN IF NOT EXISTS owner_employee_id          BIGINT,
  ADD COLUMN IF NOT EXISTS territory_id               BIGINT,
  ADD COLUMN IF NOT EXISTS industry_id                BIGINT,
  ADD COLUMN IF NOT EXISTS shipping_type_id           BIGINT,
  ADD COLUMN IF NOT EXISTS channel_bp_id              BIGINT,
  ADD COLUMN IF NOT EXISTS project_code               erp_code,
  ADD COLUMN IF NOT EXISTS language_code              VARCHAR(10),
  ADD COLUMN IF NOT EXISTS alias_name                 VARCHAR(120),
  ADD COLUMN IF NOT EXISTS consolidating_bp_id        BIGINT,
  ADD COLUMN IF NOT EXISTS consolidation_type         VARCHAR(15),
  ADD COLUMN IF NOT EXISTS payment_terms_id           BIGINT,
  ADD COLUMN IF NOT EXISTS price_list_id              BIGINT,
  ADD COLUMN IF NOT EXISTS discount_pct               erp_percent NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS effective_discount_rule    VARCHAR(15) NOT NULL DEFAULT 'LOWEST',
  ADD COLUMN IF NOT EXISTS credit_limit_lc            erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS commitment_limit_lc        erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS dunning_term_id            BIGINT,
  ADD COLUMN IF NOT EXISTS interest_rate_pct          erp_percent NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS avg_payment_delay_days     INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS priority_num               SMALLINT NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS default_payment_method     VARCHAR(30),
  ADD COLUMN IF NOT EXISTS payment_block_code         VARCHAR(30),
  ADD COLUMN IF NOT EXISTS is_single_payment          BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS house_bank_account_id      BIGINT,
  ADD COLUMN IF NOT EXISTS collection_authorized      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS dp_clearing_account_id     BIGINT,
  ADD COLUMN IF NOT EXISTS dp_interim_account_id      BIGINT,
  ADD COLUMN IF NOT EXISTS control_account_code       erp_code,
  ADD COLUMN IF NOT EXISTS dp_clearing_account_code   erp_code,
  ADD COLUMN IF NOT EXISTS tax_status                 VARCHAR(15) NOT NULL DEFAULT 'LIABLE',
  ADD COLUMN IF NOT EXISTS default_tax_code_id        BIGINT,
  ADD COLUMN IF NOT EXISTS default_tax_code           erp_code,
  ADD COLUMN IF NOT EXISTS wht_liable                 BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_affiliated_company      BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS cash_flow_planning_group   VARCHAR(30),
  ADD COLUMN IF NOT EXISTS default_bill_to_id         BIGINT,
  ADD COLUMN IF NOT EXISTS default_ship_to_id         BIGINT,
  ADD COLUMN IF NOT EXISTS default_contact_id         BIGINT,
  ADD COLUMN IF NOT EXISTS properties_flags           SMALLINT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS account_balance_lc         erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS account_balance_sc         erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS account_balance_fc         erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deliveries_balance_lc      erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS orders_balance_lc          erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS uncollected_checks_lc      erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active                  BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS active_from                DATE,
  ADD COLUMN IF NOT EXISTS active_to                  DATE,
  ADD COLUMN IF NOT EXISTS is_frozen                  BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS frozen_from                DATE,
  ADD COLUMN IF NOT EXISTS frozen_to                  DATE,
  ADD COLUMN IF NOT EXISTS frozen_remarks             VARCHAR(255),
  ADD COLUMN IF NOT EXISTS is_personal_data_protected BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_anonymized              BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS marketing_consent          BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS remarks                    TEXT,
  ADD COLUMN IF NOT EXISTS attachment_ids             BIGINT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS udf_values                 JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS created_by                 BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_by                 BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS version                    INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS tax_doc_type               VARCHAR(25) NOT NULL DEFAULT 'RUC',
  ADD COLUMN IF NOT EXISTS py_taxpayer_type           VARCHAR(30) NOT NULL DEFAULT 'CONTRIBUYENTE_IRE_IVA',
  ADD COLUMN IF NOT EXISTS credit_limit_enforcement   VARCHAR(10) NOT NULL DEFAULT 'WARN',
  ADD COLUMN IF NOT EXISTS payment_condition_code     VARCHAR(25) NOT NULL DEFAULT 'CONTADO',
  ADD COLUMN IF NOT EXISTS default_wht_code           VARCHAR(30),
  ADD COLUMN IF NOT EXISTS vendor_timbrado_number     VARCHAR(8),
  ADD COLUMN IF NOT EXISTS vendor_timbrado_valid_to   DATE,
  ADD COLUMN IF NOT EXISTS py_department_code         SMALLINT,
  ADD COLUMN IF NOT EXISTS py_city_name               VARCHAR(100);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_bp_no_self_consolidate'
  ) THEN
    ALTER TABLE bp_master
      ADD CONSTRAINT chk_bp_no_self_consolidate
      CHECK (consolidating_bp_id IS NULL OR consolidating_bp_id <> bp_id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_bp_type_group ON bp_master (company_id, bp_type, bp_group_id, is_active);
CREATE INDEX IF NOT EXISTS idx_bp_tax_id     ON bp_master (company_id, tax_id) WHERE tax_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bp_parent     ON bp_master (company_id, consolidating_bp_id) WHERE consolidating_bp_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. Subentidades del Socio de Negocios
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bp_contacts (
    contact_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    contact_code            VARCHAR(50) NOT NULL,
    first_name              VARCHAR(80),
    middle_name             VARCHAR(80),
    last_name               VARCHAR(80),
    title                   VARCHAR(40),
    position                VARCHAR(100),
    phone1                  VARCHAR(50),
    phone2                  VARCHAR(50),
    mobile_phone            VARCHAR(50),
    email                   VARCHAR(150),
    email_group_code        VARCHAR(30),
    birthday                DATE,
    gender                  VARCHAR(15),
    profession              VARCHAR(80),
    city_of_birth           VARCHAR(80),
    connected_address_id    BIGINT,
    is_default              BOOLEAN NOT NULL DEFAULT FALSE,
    marketing_consent       BOOLEAN NOT NULL DEFAULT TRUE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    remarks                 VARCHAR(255),
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    UNIQUE (company_id, bp_id, contact_code)
);

CREATE TABLE IF NOT EXISTS bp_addresses (
    address_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    address_type            VARCHAR(10) NOT NULL CHECK (address_type IN ('BILL_TO', 'SHIP_TO')),
    address_name            VARCHAR(80) NOT NULL,
    street                  VARCHAR(200),
    street_no               VARCHAR(30),
    block                   VARCHAR(100),
    building_floor_room     VARCHAR(120),
    zip_code                VARCHAR(30),
    city                    VARCHAR(100),
    county                  VARCHAR(100),
    state_code              VARCHAR(20),
    country_code            CHAR(2) NOT NULL DEFAULT 'PY',
    tax_code_override_id    BIGINT,
    tax_id_override         VARCHAR(50),
    gln_code                VARCHAR(50),
    latitude                NUMERIC(10, 7),
    longitude               NUMERIC(10, 7),
    is_default              BOOLEAN NOT NULL DEFAULT FALSE,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    UNIQUE (company_id, bp_id, address_type, address_name)
);

ALTER TABLE bp_addresses
  ADD COLUMN IF NOT EXISTS py_department_code         SMALLINT,
  ADD COLUMN IF NOT EXISTS py_district_name           VARCHAR(100);

CREATE TABLE IF NOT EXISTS bp_bank_accounts (
    bp_bank_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    bank_country_code       CHAR(2) NOT NULL DEFAULT 'PY',
    bank_code               VARCHAR(30) NOT NULL,
    account_number          VARCHAR(80) NOT NULL,
    account_holder_name     VARCHAR(150),
    branch_code             VARCHAR(40),
    iban                    VARCHAR(50),
    bic_swift               VARCHAR(20),
    control_key             VARCHAR(10),
    mandate_id              VARCHAR(60),
    mandate_sign_date       DATE,
    is_default              BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, bp_id, bank_country_code, bank_code, account_number)
);

CREATE TABLE IF NOT EXISTS bp_payment_methods (
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    payment_method_code     VARCHAR(30) NOT NULL,
    PRIMARY KEY (company_id, bp_id, payment_method_code)
);

CREATE TABLE IF NOT EXISTS bp_withholding_taxes (
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    wht_code_id             BIGINT NOT NULL,
    exemption_pct           erp_percent NOT NULL DEFAULT 0,
    exemption_valid_from    DATE,
    exemption_valid_to      DATE,
    exemption_cert_num      VARCHAR(60),
    PRIMARY KEY (company_id, bp_id, wht_code_id)
);

CREATE TABLE IF NOT EXISTS bp_control_accounts (
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    account_role            VARCHAR(30) NOT NULL
                            CHECK (account_role IN ('AR_CONTROL', 'AP_CONTROL', 'DP_CLEARING', 'DP_INTERIM', 'OPEN_DEBTS')),
    account_id              BIGINT NOT NULL,
    PRIMARY KEY (company_id, bp_id, account_role, account_id)
);

CREATE TABLE IF NOT EXISTS bp_branches (
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    branch_id               BIGINT NOT NULL,
    is_disabled             BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (company_id, bp_id, branch_id)
);

CREATE TABLE IF NOT EXISTS bp_catalog_numbers (
    catalog_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id) ON DELETE CASCADE,
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    bp_catalog_no           VARCHAR(80) NOT NULL,
    bp_item_description     VARCHAR(255),
    bp_barcode              VARCHAR(80),
    is_default              BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, bp_id, item_id, bp_catalog_no)
);

CREATE INDEX IF NOT EXISTS idx_bp_catalog_lookup ON bp_catalog_numbers (company_id, bp_id, bp_catalog_no);

-- ----------------------------------------------------------------------------
-- 4. Acuerdos Globales (Blanket Agreements — ObjType 1250000025 — OOAT/OAT1/2/4)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bp_blanket_agreements (
    agreement_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 25,
    agreement_num           BIGINT NOT NULL,
    agreement_scope         VARCHAR(15) NOT NULL CHECK (agreement_scope IN ('SALES', 'PURCHASING')),
    agreement_type          VARCHAR(15) NOT NULL CHECK (agreement_type IN ('GENERAL', 'SPECIFIC')),
    agreement_method        VARCHAR(15) NOT NULL CHECK (agreement_method IN ('ITEM', 'MONETARY')),
    status                  VARCHAR(15) NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT', 'APPROVED', 'ON_HOLD', 'TERMINATED', 'CANCELLED')),

    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id),
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    contact_person_id       BIGINT,
    bp_ref_num              VARCHAR(100),
    currency_code           erp_currency NOT NULL,
    description             VARCHAR(200),

    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL,
    signing_date            DATE,
    termination_date        DATE,
    owner_employee_id       BIGINT,
    payment_terms_id        BIGINT,
    payment_method_code     VARCHAR(30),
    shipping_type_id        BIGINT,
    project_code            erp_code,
    price_mode              VARCHAR(10) NOT NULL DEFAULT 'NET' CHECK (price_mode IN ('NET', 'GROSS')),
    ignore_prices_in_agr    BOOLEAN NOT NULL DEFAULT FALSE,
    allow_exchange_rate_ov  BOOLEAN NOT NULL DEFAULT TRUE,
    renewal_reminder        BOOLEAN NOT NULL DEFAULT FALSE,
    remind_days_before      INTEGER DEFAULT 30,
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, series_id, agreement_num),
    CONSTRAINT chk_ba_dates CHECK (start_date <= end_date)
);

CREATE TABLE IF NOT EXISTS bp_blanket_agreement_lines (
    agreement_id            BIGINT NOT NULL REFERENCES bp_blanket_agreements(agreement_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    item_group_id           BIGINT,
    description             VARCHAR(200),
    uom_id                  BIGINT,
    uom_code                VARCHAR(30),
    num_per_uom             erp_qty NOT NULL DEFAULT 1,

    planned_qty             erp_qty NOT NULL DEFAULT 0,
    unit_price_doc          erp_price NOT NULL DEFAULT 0,
    cumul_ordered_qty       erp_qty NOT NULL DEFAULT 0,
    cumul_delivered_qty     erp_qty NOT NULL DEFAULT 0,
    cumul_invoiced_qty      erp_qty NOT NULL DEFAULT 0,
    cumul_returned_qty      erp_qty NOT NULL DEFAULT 0,
    open_qty                erp_qty NOT NULL DEFAULT 0,

    planned_amount_doc      erp_amount NOT NULL DEFAULT 0,
    discount_pct            erp_percent NOT NULL DEFAULT 0,
    cumul_ordered_amt_doc   erp_amount NOT NULL DEFAULT 0,
    cumul_delivered_amt_doc erp_amount NOT NULL DEFAULT 0,
    cumul_invoiced_amt_doc  erp_amount NOT NULL DEFAULT 0,
    cumul_returned_amt_doc  erp_amount NOT NULL DEFAULT 0,
    open_amount_doc         erp_amount NOT NULL DEFAULT 0,

    shipping_type_id        BIGINT,
    warehouse_id            BIGINT,
    warehouse_code          erp_code,
    project_code            erp_code,
    free_text               VARCHAR(255),
    PRIMARY KEY (agreement_id, line_num)
);

CREATE TABLE IF NOT EXISTS bp_blanket_agreement_schedules (
    agreement_id            BIGINT NOT NULL,
    line_num                INTEGER NOT NULL,
    schedule_seq            INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    frequency               VARCHAR(15) NOT NULL
                            CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUALLY', 'ANNUALLY', 'ONE_TIME')),
    from_date               DATE NOT NULL,
    to_date                 DATE NOT NULL,
    release_info            VARCHAR(150),
    planned_qty             erp_qty NOT NULL DEFAULT 0,
    planned_amount_doc      erp_amount NOT NULL DEFAULT 0,
    warehouse_id            BIGINT,
    PRIMARY KEY (agreement_id, line_num, schedule_seq),
    FOREIGN KEY (agreement_id, line_num) REFERENCES bp_blanket_agreement_lines(agreement_id, line_num) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bp_blanket_agreement_fulfillments (
    fulfillment_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    agreement_id            BIGINT NOT NULL REFERENCES bp_blanket_agreements(agreement_id),
    agreement_line_num      INTEGER NOT NULL,
    doc_obj_type            INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    doc_line_num            INTEGER NOT NULL DEFAULT 0,
    base_obj_type           INTEGER,
    base_doc_entry          BIGINT,
    posting_date            DATE NOT NULL,
    fulfilled_qty           erp_qty NOT NULL DEFAULT 0,
    fulfilled_amount_doc    erp_amount NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ba_active_lookup
    ON bp_blanket_agreements (company_id, bp_id, agreement_scope, status, start_date, end_date)
    WHERE status = 'APPROVED';

-- ----------------------------------------------------------------------------
-- 5. Asistente de Reclamaciones (Dunning Terms, Levels 1..10 & Runs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bp_dunning_terms (
    dunning_term_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    grouping_method         VARCHAR(30) NOT NULL DEFAULT 'ONE_LETTER_PER_BP'
                            CHECK (grouping_method IN ('ONE_LETTER_PER_BP', 'ONE_LETTER_PER_LEVEL', 'ONE_LETTER_PER_INVOICE')),
    days_in_year            SMALLINT NOT NULL DEFAULT 365 CHECK (days_in_year IN (360, 365)),
    days_in_month           SMALLINT NOT NULL DEFAULT 30,
    annual_interest_pct     erp_percent NOT NULL DEFAULT 0,
    exchange_rate_mode      VARCHAR(20) NOT NULL DEFAULT 'RUN_DATE_RATE'
                            CHECK (exchange_rate_mode IN ('RUN_DATE_RATE', 'INVOICE_DATE_RATE')),
    fee_per_letter_lc       erp_amount NOT NULL DEFAULT 0,
    min_balance_lc          erp_amount NOT NULL DEFAULT 0,
    auto_post_type          VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (auto_post_type IN ('NONE', 'INTEREST_ONLY', 'FEE_ONLY', 'INTEREST_AND_FEE')),
    interest_account_id     BIGINT,
    fee_account_id          BIGINT,
    interest_account_code   erp_code NOT NULL DEFAULT '4.2.01.001',
    fee_account_code        erp_code NOT NULL DEFAULT '4.2.01.002',
    apply_interest_on_fee   BOOLEAN NOT NULL DEFAULT FALSE,
    include_credit_memos    BOOLEAN NOT NULL DEFAULT TRUE,
    include_unrecon_pmts    BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS bp_dunning_levels (
    dunning_term_id         BIGINT NOT NULL REFERENCES bp_dunning_terms(dunning_term_id) ON DELETE CASCADE,
    level_num               SMALLINT NOT NULL CHECK (level_num BETWEEN 1 AND 10),
    company_id              BIGINT NOT NULL,
    letter_name             VARCHAR(100) NOT NULL,
    effective_after_days    INTEGER NOT NULL CHECK (effective_after_days >= 1),
    min_balance_lc          erp_amount NOT NULL DEFAULT 0,
    fee_amount_lc           erp_amount NOT NULL DEFAULT 0,
    calculate_interest      BOOLEAN NOT NULL DEFAULT TRUE,
    email_subject_tpl       VARCHAR(200),
    letter_template_id      BIGINT,
    PRIMARY KEY (dunning_term_id, level_num)
);

CREATE TABLE IF NOT EXISTS bp_dunning_runs (
    run_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    run_code                VARCHAR(50) NOT NULL,
    run_date                DATE NOT NULL,
    status                  VARCHAR(15) NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT', 'RECOMMENDED', 'EXECUTED', 'CANCELLED')),
    bp_filter_json          JSONB NOT NULL DEFAULT '{}'::JSONB,
    total_customers         INTEGER NOT NULL DEFAULT 0,
    total_overdue_lc        erp_amount NOT NULL DEFAULT 0,
    total_interest_lc       erp_amount NOT NULL DEFAULT 0,
    total_fees_lc           erp_amount NOT NULL DEFAULT 0,
    executed_at             TIMESTAMPTZ,
    executed_by             BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, run_code)
);

CREATE TABLE IF NOT EXISTS bp_dunning_run_lines (
    run_id                  BIGINT NOT NULL REFERENCES bp_dunning_runs(run_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL REFERENCES bp_master(bp_id),
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    dunning_term_id         BIGINT,
    doc_obj_type            INTEGER NOT NULL,
    doc_entry               BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL DEFAULT 0,
    installment_id          SMALLINT NOT NULL DEFAULT 1,
    due_date                DATE NOT NULL,
    overdue_days            INTEGER NOT NULL,
    prev_dunning_level      SMALLINT NOT NULL DEFAULT 0,
    new_dunning_level       SMALLINT NOT NULL,
    open_amount_lc          erp_amount NOT NULL,
    interest_amount_lc      erp_amount NOT NULL DEFAULT 0,
    fee_amount_lc           erp_amount NOT NULL DEFAULT 0,
    is_selected             BOOLEAN NOT NULL DEFAULT TRUE,
    generated_inv_entry     BIGINT,
    letter_sent_at          TIMESTAMPTZ,
    PRIMARY KEY (run_id, line_num)
);

-- ----------------------------------------------------------------------------
-- 6. Seguridad Multi-Tenant (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'bp_groups',
    'bp_contacts',
    'bp_addresses',
    'bp_bank_accounts',
    'bp_payment_methods',
    'bp_withholding_taxes',
    'bp_control_accounts',
    'bp_branches',
    'bp_catalog_numbers',
    'bp_blanket_agreements',
    'bp_blanket_agreement_lines',
    'bp_blanket_agreement_schedules',
    'bp_blanket_agreement_fulfillments',
    'bp_dunning_terms',
    'bp_dunning_levels',
    'bp_dunning_runs',
    'bp_dunning_run_lines'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod07_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod07_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
