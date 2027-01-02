-- ============================================================================
-- SITTO ERP — MÓDULO 01: GESTIÓN (ADMINISTRACIÓN) — POSTGRESQL 17+ MIGRATION
-- Cumple 100% con MODULES/01.md (01_MODULE_ADMINISTRATION.md) y MODULES/00.md.
-- Tablas adm_*, apr_authorizer_substitutes, soporte Saldos Iniciales,
-- Seguridad RBAC/Propiedad de Datos, Aprobaciones, Extensibilidad y RLS estricto.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Roles de Base de Datos (Aplicación RLS + Solo Lectura para Alertas SQL)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    CREATE ROLE erp_app_user NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
    CREATE ROLE erp_readonly_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT erp_app_user TO %I', current_user);
  EXECUTE format('GRANT erp_readonly_role TO %I', current_user);
END
$$;

-- ----------------------------------------------------------------------------
-- 1. Dominios Monetarios y Contexto RLS (MODULES/00.md §4.1)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_amount') THEN
    CREATE DOMAIN erp_amount AS NUMERIC(19, 4);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_price') THEN
    CREATE DOMAIN erp_price AS NUMERIC(19, 6);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_qty') THEN
    CREATE DOMAIN erp_qty AS NUMERIC(19, 6);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_rate') THEN
    CREATE DOMAIN erp_rate AS NUMERIC(19, 8);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_percent') THEN
    CREATE DOMAIN erp_percent AS NUMERIC(9, 6);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_currency') THEN
    CREATE DOMAIN erp_currency AS CHAR(3);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'erp_code') THEN
    CREATE DOMAIN erp_code AS VARCHAR(50);
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION erp_current_company_id()
RETURNS BIGINT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_company_id', true), '')::BIGINT;
$$;

CREATE OR REPLACE FUNCTION erp_current_user_id()
RETURNS BIGINT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::BIGINT;
$$;

CREATE OR REPLACE FUNCTION erp_current_branch_id()
RETURNS BIGINT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_branch_id', true), '')::BIGINT;
$$;

-- ----------------------------------------------------------------------------
-- 2.1 Sociedades e Inicialización del Sistema
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_companies (
    company_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_code                VARCHAR(30) NOT NULL UNIQUE,
    legal_name                  VARCHAR(200) NOT NULL,
    trade_name                  VARCHAR(200),
    tax_id                      VARCHAR(50) NOT NULL,
    additional_tax_id           VARCHAR(50),
    country_code                CHAR(2) NOT NULL,
    localization_code           VARCHAR(20) NOT NULL,
    language_code               VARCHAR(10) NOT NULL DEFAULT 'es-ES',
    address_street              VARCHAR(200),
    address_city                VARCHAR(100),
    address_state               VARCHAR(50),
    address_zip                 VARCHAR(30),
    phone                       VARCHAR(50),
    email                       VARCHAR(120),
    website                     VARCHAR(150),
    logo_url                    TEXT,
    header_image_url            TEXT,
    document_footer_note        TEXT,
    default_paper_format        VARCHAR(12) NOT NULL DEFAULT 'A4'
                                CHECK (default_paper_format IN ('A4', 'OFICIO')),
    status                      VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                                CHECK (status IN ('INITIALIZING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED')),
    has_posted_transactions     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  BIGINT NOT NULL,
    version                     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS adm_company_settings (
    company_id                      BIGINT PRIMARY KEY REFERENCES adm_companies(company_id),

    -- Inmutables tras primera transacción
    local_currency                  erp_currency NOT NULL,
    system_currency                 erp_currency NOT NULL,
    default_account_currency        VARCHAR(15) NOT NULL DEFAULT 'LOCAL'
                                    CHECK (default_account_currency IN ('LOCAL', 'ALL_CURRENCIES')),
    exchange_rate_display_mode      VARCHAR(10) NOT NULL DEFAULT 'DIRECT'
                                    CHECK (exchange_rate_display_mode IN ('DIRECT', 'INDIRECT')),
    use_perpetual_inventory         BOOLEAN NOT NULL DEFAULT TRUE,
    manage_cost_per_warehouse       BOOLEAN NOT NULL DEFAULT FALSE,
    default_valuation_method        VARCHAR(20) NOT NULL DEFAULT 'MOVING_AVERAGE'
                                    CHECK (default_valuation_method IN ('MOVING_AVERAGE', 'FIFO', 'STANDARD', 'SERIAL_BATCH')),
    gl_determination_mode           VARCHAR(15) NOT NULL DEFAULT 'ADVANCED'
                                    CHECK (gl_determination_mode IN ('CLASSIC', 'ADVANCED')),
    use_segmentation_accounts       BOOLEAN NOT NULL DEFAULT FALSE,
    is_multi_branch_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    enable_fixed_assets             BOOLEAN NOT NULL DEFAULT TRUE,
    enable_extended_tax_reporting   BOOLEAN NOT NULL DEFAULT FALSE,
    enable_separate_net_gross_price BOOLEAN NOT NULL DEFAULT FALSE,

    -- Configurables en operación
    decimals_amounts                SMALLINT NOT NULL DEFAULT 2 CHECK (decimals_amounts BETWEEN 0 AND 4),
    decimals_prices                 SMALLINT NOT NULL DEFAULT 4 CHECK (decimals_prices BETWEEN 0 AND 6),
    decimals_rates                  SMALLINT NOT NULL DEFAULT 6 CHECK (decimals_rates BETWEEN 0 AND 8),
    decimals_quantities             SMALLINT NOT NULL DEFAULT 2 CHECK (decimals_quantities BETWEEN 0 AND 6),
    decimals_percentages            SMALLINT NOT NULL DEFAULT 2 CHECK (decimals_percentages BETWEEN 0 AND 4),
    rounding_method                 VARCHAR(20) NOT NULL DEFAULT 'BY_CURRENCY'
                                    CHECK (rounding_method IN ('BY_CURRENCY', 'BY_DOCUMENT')),
    rounding_tie_breaker            VARCHAR(15) NOT NULL DEFAULT 'HALF_UP'
                                    CHECK (rounding_tie_breaker IN ('HALF_UP', 'HALF_EVEN')),
    date_format                     VARCHAR(20) NOT NULL DEFAULT 'DD/MM/YYYY',
    thousand_separator              CHAR(1) NOT NULL DEFAULT '.',
    decimal_separator               CHAR(1) NOT NULL DEFAULT ',',

    check_credit_limit              BOOLEAN NOT NULL DEFAULT TRUE,
    check_commitment_limit          BOOLEAN NOT NULL DEFAULT FALSE,
    credit_limit_trigger_docs       VARCHAR(30)[] NOT NULL DEFAULT ARRAY['SALES_ORDER', 'DELIVERY', 'AR_INVOICE'],
    default_customer_payment_term   BIGINT,
    default_vendor_payment_term     BIGINT,
    default_customer_price_list     BIGINT,
    default_vendor_price_list       BIGINT,
    enable_dunning                  BOOLEAN NOT NULL DEFAULT TRUE,

    allow_negative_stock            VARCHAR(10) NOT NULL DEFAULT 'BLOCK'
                                    CHECK (allow_negative_stock IN ('BLOCK', 'WARN', 'ALLOW')),
    block_neg_stock_by_warehouse    BOOLEAN NOT NULL DEFAULT TRUE,
    manage_batch_serial_mode        VARCHAR(20) NOT NULL DEFAULT 'ON_EVERY_TRANS'
                                    CHECK (manage_batch_serial_mode IN ('ON_EVERY_TRANS', 'ON_RELEASE_ONLY')),
    effective_price_mode            VARCHAR(20) NOT NULL DEFAULT 'HIERARCHY_FIRST'
                                    CHECK (effective_price_mode IN ('HIERARCHY_FIRST', 'LOWEST_PRICE', 'HIGHEST_PRICE')),
    auto_add_warehouses_to_items    BOOLEAN NOT NULL DEFAULT TRUE,

    enable_cost_accounting          BOOLEAN NOT NULL DEFAULT TRUE,
    active_cost_dimensions          SMALLINT NOT NULL DEFAULT 5 CHECK (active_cost_dimensions BETWEEN 1 AND 5),
    enable_budget                   BOOLEAN NOT NULL DEFAULT FALSE,
    budget_deviation_action         VARCHAR(15) NOT NULL DEFAULT 'WARN'
                                    CHECK (budget_deviation_action IN ('BLOCK', 'WARN', 'IGNORE')),
    cash_flow_assignment_mode       VARCHAR(15) NOT NULL DEFAULT 'OPTIONAL'
                                    CHECK (cash_flow_assignment_mode IN ('MANDATORY', 'WARNING', 'OPTIONAL', 'IGNORE')),
    max_days_for_cancelling_docs    INTEGER NOT NULL DEFAULT 30 CHECK (max_days_for_cancelling_docs >= 0),

    enable_approval_process         BOOLEAN NOT NULL DEFAULT TRUE,
    enable_approval_in_di_api       BOOLEAN NOT NULL DEFAULT TRUE,
    enable_data_ownership           BOOLEAN NOT NULL DEFAULT FALSE,
    data_ownership_mode             VARCHAR(25) NOT NULL DEFAULT 'BY_DOCUMENT_ONLY'
                                    CHECK (data_ownership_mode IN ('BY_DOCUMENT_ONLY', 'BY_BP_ONLY', 'BY_BP_AND_DOCUMENT')),
    enable_personal_data_protection BOOLEAN NOT NULL DEFAULT TRUE,
    block_posting_if_rate_missing   BOOLEAN NOT NULL DEFAULT TRUE,

    attachments_storage_bucket      VARCHAR(150),
    max_attachment_size_mb          INTEGER NOT NULL DEFAULT 25,

    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                      BIGINT NOT NULL,
    version                         INTEGER NOT NULL DEFAULT 1
);

-- ----------------------------------------------------------------------------
-- 2.2 Sucursales (Multi-Branch) y Parametrizaciones por Documento
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_branches (
    branch_id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL REFERENCES adm_companies(company_id),
    branch_code                 VARCHAR(30) NOT NULL,
    name                        VARCHAR(120) NOT NULL,
    is_main_branch              BOOLEAN NOT NULL DEFAULT FALSE,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    tax_id_override             VARCHAR(50),
    default_customer_id         BIGINT,
    default_vendor_id           BIGINT,
    default_warehouse_id        BIGINT,
    default_resource_whse_id    BIGINT,
    address_street              VARCHAR(200),
    address_city                VARCHAR(100),
    address_state               VARCHAR(50),
    address_country             CHAR(2),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  BIGINT NOT NULL,
    version                     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, branch_code)
);

CREATE TABLE IF NOT EXISTS adm_document_settings (
    company_id                      BIGINT NOT NULL,
    obj_type                        INTEGER NOT NULL,
    calc_gross_profit               BOOLEAN NOT NULL DEFAULT TRUE,
    gross_profit_base_price_source  VARCHAR(25) NOT NULL DEFAULT 'ITEM_COST'
                                    CHECK (gross_profit_base_price_source IN ('ITEM_COST', 'LAST_PURCHASE_PRICE', 'LAST_EVALUATED_PRICE', 'PRICE_LIST')),
    gross_profit_price_list_id      BIGINT,
    gross_profit_formula            VARCHAR(15) NOT NULL DEFAULT 'SALES_PRICE'
                                    CHECK (gross_profit_formula IN ('SALES_PRICE', 'BASE_PRICE')),
    min_inventory_response          VARCHAR(15) NOT NULL DEFAULT 'WARN'
                                    CHECK (min_inventory_response IN ('BLOCK', 'WARN', 'IGNORE')),
    allow_change_after_print        BOOLEAN NOT NULL DEFAULT FALSE,
    auto_create_pick_list           BOOLEAN NOT NULL DEFAULT FALSE,
    split_po_by_warehouse           BOOLEAN NOT NULL DEFAULT FALSE,
    allow_partial_delivery          BOOLEAN NOT NULL DEFAULT TRUE,
    auto_reopen_order_on_return     BOOLEAN NOT NULL DEFAULT TRUE,
    default_journal_remark_tpl      VARCHAR(200),
    edocument_enabled               BOOLEAN NOT NULL DEFAULT FALSE,
    edocument_mapping_id            BIGINT,
    extra_config                    JSONB NOT NULL DEFAULT '{}'::JSONB,
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                      BIGINT NOT NULL,
    PRIMARY KEY (company_id, obj_type)
);

-- ----------------------------------------------------------------------------
-- 2.3 Períodos Contables, Indicadores y Series de Numeración Documental
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_period_indicators (
    period_ind_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    code                VARCHAR(30) NOT NULL,
    description         VARCHAR(100),
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS adm_posting_periods (
    period_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    period_code         VARCHAR(30) NOT NULL,
    period_name         VARCHAR(100) NOT NULL,
    fiscal_year         SMALLINT NOT NULL,
    period_category     VARCHAR(30) NOT NULL,
    subperiod_type      VARCHAR(15) NOT NULL CHECK (subperiod_type IN ('YEAR', 'QUARTER', 'MONTH', 'DAYS')),
    subperiod_num       SMALLINT NOT NULL,
    period_ind_id       BIGINT NOT NULL REFERENCES adm_period_indicators(period_ind_id),

    posting_date_from   DATE NOT NULL,
    posting_date_to     DATE NOT NULL,
    due_date_from       DATE NOT NULL,
    due_date_to         DATE NOT NULL,
    tax_date_from       DATE NOT NULL,
    tax_date_to         DATE NOT NULL,

    period_status       VARCHAR(25) NOT NULL DEFAULT 'UNLOCKED'
                        CHECK (period_status IN ('UNLOCKED', 'UNLOCKED_EXCEPT_SALES', 'CLOSING_PERIOD', 'LOCKED')),
    auto_lock_days_after SMALLINT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by          BIGINT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by          BIGINT NOT NULL,
    version             INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, period_code),
    CONSTRAINT chk_period_dates CHECK (
        posting_date_from <= posting_date_to AND
        due_date_from <= due_date_to AND
        tax_date_from <= tax_date_to
    )
);

CREATE INDEX IF NOT EXISTS idx_periods_posting_range
    ON adm_posting_periods (company_id, posting_date_from, posting_date_to);

CREATE TABLE IF NOT EXISTS adm_document_series (
    series_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id      BIGINT NOT NULL,
    obj_type        INTEGER NOT NULL,
    doc_subtype     VARCHAR(20) NOT NULL DEFAULT 'DEFAULT',
    series_name     VARCHAR(30) NOT NULL,
    prefix          VARCHAR(20) DEFAULT '',
    suffix          VARCHAR(20) DEFAULT '',
    initial_num     BIGINT NOT NULL,
    next_num        BIGINT NOT NULL,
    last_num        BIGINT,
    branch_id       BIGINT REFERENCES adm_branches(branch_id),
    period_ind_id   BIGINT NOT NULL REFERENCES adm_period_indicators(period_ind_id),
    is_manual       BOOLEAN NOT NULL DEFAULT FALSE,
    is_locked       BOOLEAN NOT NULL DEFAULT FALSE,
    is_digital      BOOLEAN NOT NULL DEFAULT FALSE,
    version         INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, obj_type, doc_subtype, series_name, period_ind_id)
);

-- ----------------------------------------------------------------------------
-- 2.4 Usuarios, Grupos, Políticas de Contraseña, Sucursales y Defaults
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_password_policies (
    company_id                  BIGINT PRIMARY KEY REFERENCES adm_companies(company_id),
    min_length                  SMALLINT NOT NULL DEFAULT 10,
    require_uppercase           SMALLINT NOT NULL DEFAULT 1,
    require_lowercase           SMALLINT NOT NULL DEFAULT 1,
    require_digits              SMALLINT NOT NULL DEFAULT 1,
    require_special_chars       SMALLINT NOT NULL DEFAULT 1,
    password_expiry_days        INTEGER NOT NULL DEFAULT 90,
    prevent_reuse_last_n        SMALLINT NOT NULL DEFAULT 5,
    max_failed_login_attempts   SMALLINT NOT NULL DEFAULT 5,
    lockout_duration_minutes    INTEGER NOT NULL DEFAULT 30,
    mfa_required                BOOLEAN NOT NULL DEFAULT FALSE,
    session_idle_timeout_min    INTEGER NOT NULL DEFAULT 60
);

CREATE TABLE IF NOT EXISTS adm_users (
    user_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    user_code               VARCHAR(50) NOT NULL,
    full_name               VARCHAR(150) NOT NULL,
    email                   VARCHAR(150) NOT NULL,
    mobile_phone            VARCHAR(50),
    password_hash           TEXT,
    sitto_account_id        UUID,
    sitto_handle_cached     VARCHAR(32),
    mfa_secret_encrypted    TEXT,
    is_superuser            BOOLEAN NOT NULL DEFAULT FALSE,
    is_locked               BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    must_change_password    BOOLEAN NOT NULL DEFAULT FALSE,
    password_never_expires  BOOLEAN NOT NULL DEFAULT FALSE,
    password_changed_at     TIMESTAMPTZ,
    failed_login_count      SMALLINT NOT NULL DEFAULT 0,
    locked_until            TIMESTAMPTZ,
    license_type            VARCHAR(30) NOT NULL DEFAULT 'PROFESSIONAL'
                            CHECK (license_type IN ('PROFESSIONAL', 'LIMITED_LOGISTICS', 'LIMITED_CRM', 'LIMITED_FINANCIALS', 'INDIRECT_ACCESS', 'B1I_INTEGRATION')),
    department_id           BIGINT,
    manager_user_id         BIGINT REFERENCES adm_users(user_id),
    default_branch_id       BIGINT REFERENCES adm_branches(branch_id),
    linked_employee_id      BIGINT,
    ui_template_id          BIGINT,
    user_defaults_id        BIGINT,
    max_discount_sales_pct  erp_percent,
    max_discount_purch_pct  erp_percent,
    max_cash_amt_lc         erp_amount,
    language_override       VARCHAR(10),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, user_code),
    UNIQUE (company_id, email)
);

CREATE TABLE IF NOT EXISTS adm_user_groups (
    group_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id      BIGINT NOT NULL,
    group_code      VARCHAR(30) NOT NULL,
    name            VARCHAR(100) NOT NULL,
    group_type      VARCHAR(20) NOT NULL DEFAULT 'CROSS_ALL'
                    CHECK (group_type IN ('AUTHORIZATION', 'FORM_SETTINGS', 'CROSS_ALL')),
    description     VARCHAR(255),
    UNIQUE (company_id, group_code)
);

CREATE TABLE IF NOT EXISTS adm_user_group_members (
    company_id      BIGINT NOT NULL,
    group_id        BIGINT NOT NULL REFERENCES adm_user_groups(group_id) ON DELETE CASCADE,
    user_id         BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
    start_date      DATE,
    due_date        DATE,
    PRIMARY KEY (company_id, group_id, user_id)
);

CREATE TABLE IF NOT EXISTS adm_user_branches (
    company_id      BIGINT NOT NULL,
    user_id         BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
    branch_id       BIGINT NOT NULL REFERENCES adm_branches(branch_id) ON DELETE CASCADE,
    is_default      BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (company_id, user_id, branch_id)
);

CREATE TABLE IF NOT EXISTS adm_user_defaults (
    defaults_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    default_warehouse_id    BIGINT,
    default_salesperson_id  BIGINT,
    default_tax_code_id     BIGINT,
    default_cash_acct_id    BIGINT,
    default_check_acct_id   BIGINT,
    print_on_add_docs       INTEGER[] NOT NULL DEFAULT '{}',
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 2.5 Monedas, Tipos de Cambio e Índices
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_currencies (
    company_id              BIGINT NOT NULL,
    currency_code           erp_currency NOT NULL,
    name                    VARCHAR(80) NOT NULL,
    symbol                  VARCHAR(10) NOT NULL,
    iso_numeric_code        CHAR(3),
    decimals                SMALLINT NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 4),
    rounding_rule           VARCHAR(30) NOT NULL DEFAULT 'NO_ROUNDING'
                            CHECK (rounding_rule IN ('NO_ROUNDING', 'ROUND_TO_FIVE_HUNDREDTHS', 'ROUND_TO_TENTH', 'ROUND_TO_ONE', 'ROUND_TO_TEN')),
    incoming_amt_diff_allow erp_amount NOT NULL DEFAULT 0,
    outgoing_amt_diff_allow erp_amount NOT NULL DEFAULT 0,
    incoming_pct_diff_allow erp_percent NOT NULL DEFAULT 0,
    outgoing_pct_diff_allow erp_percent NOT NULL DEFAULT 0,
    is_locked               BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (company_id, currency_code)
);

CREATE TABLE IF NOT EXISTS adm_exchange_rates (
    company_id      BIGINT NOT NULL,
    rate_date       DATE NOT NULL,
    currency_code   erp_currency NOT NULL,
    rate            erp_rate NOT NULL CHECK (rate > 0),
    source          VARCHAR(30) NOT NULL DEFAULT 'MANUAL'
                    CHECK (source IN ('MANUAL', 'CENTRAL_BANK_API', 'IMPORT')),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by      BIGINT NOT NULL,
    PRIMARY KEY (company_id, rate_date, currency_code),
    FOREIGN KEY (company_id, currency_code) REFERENCES adm_currencies(company_id, currency_code)
);

CREATE TABLE IF NOT EXISTS adm_indexes (
    index_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id      BIGINT NOT NULL,
    code            VARCHAR(30) NOT NULL,
    name            VARCHAR(100) NOT NULL,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS adm_index_rates (
    company_id      BIGINT NOT NULL,
    index_id        BIGINT NOT NULL REFERENCES adm_indexes(index_id),
    rate_date       DATE NOT NULL,
    rate_value      erp_rate NOT NULL,
    PRIMARY KEY (company_id, index_id, rate_date)
);

-- ----------------------------------------------------------------------------
-- 2.6 Catálogos Maestros de Definiciones (Setup) y Determinación G/L
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_payment_terms (
    payment_terms_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    base_date_type          VARCHAR(20) NOT NULL DEFAULT 'POSTING_DATE'
                            CHECK (base_date_type IN ('POSTING_DATE', 'SYSTEM_DATE', 'DOCUMENT_DATE')),
    start_from              VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (start_from IN ('NONE', 'MONTH_END', 'HALF_MONTH', 'MONTH_START')),
    extra_months            SMALLINT NOT NULL DEFAULT 0,
    extra_days              SMALLINT NOT NULL DEFAULT 0,
    tolerance_days          SMALLINT NOT NULL DEFAULT 0,
    num_installments        SMALLINT NOT NULL DEFAULT 1 CHECK (num_installments >= 1),
    open_incoming_payment   VARCHAR(20) NOT NULL DEFAULT 'NO'
                            CHECK (open_incoming_payment IN ('NO', 'CASH', 'CHECKS', 'CREDIT_CARD', 'BANK_TRANSFER')),
    cash_discount_id        BIGINT,
    default_price_list_id   BIGINT,
    total_discount_pct      erp_percent NOT NULL DEFAULT 0,
    interest_on_arrears_pct erp_percent NOT NULL DEFAULT 0,
    max_credit_default      erp_amount NOT NULL DEFAULT 0,
    max_commitment_default  erp_amount NOT NULL DEFAULT 0,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS adm_payment_term_installments (
    payment_terms_id        BIGINT NOT NULL REFERENCES adm_payment_terms(payment_terms_id) ON DELETE CASCADE,
    installment_num         SMALLINT NOT NULL,
    company_id              BIGINT NOT NULL,
    months_offset           SMALLINT NOT NULL DEFAULT 0,
    days_offset             SMALLINT NOT NULL DEFAULT 0,
    percentage              erp_percent NOT NULL CHECK (percentage > 0 AND percentage <= 100),
    PRIMARY KEY (payment_terms_id, installment_num)
);

CREATE TABLE IF NOT EXISTS adm_freight_types (
    freight_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    revenue_acct_id         BIGINT NOT NULL,
    expense_acct_id         BIGINT NOT NULL,
    tax_liable              BOOLEAN NOT NULL DEFAULT TRUE,
    sales_tax_code_id       BIGINT,
    purch_tax_code_id       BIGINT,
    wht_liable              BOOLEAN NOT NULL DEFAULT FALSE,
    distribution_method     VARCHAR(20) NOT NULL DEFAULT 'BY_LINE_TOTAL'
                            CHECK (distribution_method IN ('NONE', 'BY_QUANTITY', 'BY_VOLUME', 'BY_WEIGHT', 'EQUALLY', 'BY_LINE_TOTAL')),
    affects_stock_cost      BOOLEAN NOT NULL DEFAULT FALSE,
    is_last_purchase_price  BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS adm_territories (
    territory_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    parent_id           BIGINT REFERENCES adm_territories(territory_id),
    name                VARCHAR(100) NOT NULL,
    sort_order          INTEGER NOT NULL DEFAULT 0,
    is_inactive         BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS adm_sales_employees (
    salesperson_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    code                VARCHAR(30) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    commission_group_id BIGINT,
    commission_pct      erp_percent NOT NULL DEFAULT 0,
    linked_employee_id  BIGINT,
    email               VARCHAR(150),
    phone               VARCHAR(50),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS adm_departments (
    department_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    code                VARCHAR(30) NOT NULL,
    name                VARCHAR(100) NOT NULL,
    description         VARCHAR(255),
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS adm_countries (
    company_id          BIGINT NOT NULL,
    country_code        CHAR(2) NOT NULL,
    name                VARCHAR(100) NOT NULL,
    is_eu_member        BOOLEAN NOT NULL DEFAULT FALSE,
    address_format_id   BIGINT,
    tax_id_regex        VARCHAR(120),
    PRIMARY KEY (company_id, country_code)
);

CREATE TABLE IF NOT EXISTS adm_states (
    company_id          BIGINT NOT NULL,
    country_code        CHAR(2) NOT NULL,
    state_code          VARCHAR(20) NOT NULL,
    name                VARCHAR(100) NOT NULL,
    PRIMARY KEY (company_id, country_code, state_code)
);

CREATE TABLE IF NOT EXISTS adm_entity_properties (
    company_id          BIGINT NOT NULL,
    entity_type         VARCHAR(20) NOT NULL CHECK (entity_type IN ('BP', 'ITEM', 'RESOURCE')),
    property_num        SMALLINT NOT NULL CHECK (property_num BETWEEN 1 AND 64),
    property_name       VARCHAR(100) NOT NULL,
    PRIMARY KEY (company_id, entity_type, property_num)
);

CREATE TABLE IF NOT EXISTS adm_lookup_catalogs (
    catalog_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    catalog_type        VARCHAR(40) NOT NULL
                        CHECK (catalog_type IN (
                            'SHIPPING_TYPE', 'CANCELLATION_REASON', 'INDICATOR',
                            'TRANSACTION_CODE', 'PAYMENT_BLOCK', 'INDUSTRY',
                            'COMMISSION_GROUP', 'CUSTOMS_GROUP', 'LOCATION',
                            'PACKAGE_TYPE', 'MANUFACTURER', 'LENGTH_UNIT', 'WEIGHT_UNIT'
                        )),
    code                VARCHAR(40) NOT NULL,
    name                VARCHAR(150) NOT NULL,
    metadata            JSONB NOT NULL DEFAULT '{}'::JSONB,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, catalog_type, code)
);

CREATE TABLE IF NOT EXISTS adm_gl_determination_rules (
    rule_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    scope_type          VARCHAR(24) NOT NULL CHECK (scope_type IN ('ITEM', 'WAREHOUSE', 'ITEM_GROUP', 'COMPANY_DEFAULT')),
    scope_code          erp_code NOT NULL DEFAULT '*',
    warehouse_code      erp_code NOT NULL DEFAULT '*',
    gl_role             VARCHAR(64) NOT NULL,
    account_code        erp_code NOT NULL,
    priority            INTEGER NOT NULL DEFAULT 100,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, scope_type, scope_code, warehouse_code, gl_role)
);

-- ----------------------------------------------------------------------------
-- 2.7 Núcleo Contable/Submayores de Soporte + Saldos Iniciales (Opening Balances)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_chart_of_accounts (
    account_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    account_code            erp_code NOT NULL,
    account_name            VARCHAR(150) NOT NULL,
    is_control_account      BOOLEAN NOT NULL DEFAULT FALSE,
    is_inventory_account    BOOLEAN NOT NULL DEFAULT FALSE,
    balance_lc              erp_amount NOT NULL DEFAULT 0,
    UNIQUE (company_id, account_code)
);

CREATE TABLE IF NOT EXISTS fin_journal_entries (
    trans_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    trans_type          INTEGER NOT NULL DEFAULT -2,
    posting_date        DATE NOT NULL,
    due_date            DATE NOT NULL,
    tax_date            DATE NOT NULL,
    memo                VARCHAR(255) NOT NULL DEFAULT '',
    ref1                VARCHAR(100),
    total_debit_lc      erp_amount NOT NULL DEFAULT 0,
    total_credit_lc     erp_amount NOT NULL DEFAULT 0,
    created_by          BIGINT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (total_debit_lc = total_credit_lc)
);

CREATE TABLE IF NOT EXISTS fin_journal_entry_lines (
    trans_id            BIGINT NOT NULL REFERENCES fin_journal_entries(trans_id) ON DELETE RESTRICT,
    line_num            INTEGER NOT NULL,
    company_id          BIGINT NOT NULL,
    account_id          BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    short_name          VARCHAR(50) NOT NULL,
    bp_id               BIGINT,
    debit_lc            erp_amount NOT NULL DEFAULT 0 CHECK (debit_lc >= 0),
    credit_lc           erp_amount NOT NULL DEFAULT 0 CHECK (credit_lc >= 0),
    currency_code       erp_currency NOT NULL DEFAULT 'PYG',
    debit_fc            erp_amount NOT NULL DEFAULT 0 CHECK (debit_fc >= 0),
    credit_fc           erp_amount NOT NULL DEFAULT 0 CHECK (credit_fc >= 0),
    PRIMARY KEY (trans_id, line_num)
);

CREATE TABLE IF NOT EXISTS bp_master (
    bp_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    bp_code             erp_code NOT NULL,
    bp_name             VARCHAR(180) NOT NULL,
    bp_type             VARCHAR(20) NOT NULL CHECK (bp_type IN ('CUSTOMER', 'VENDOR', 'LEAD')),
    tax_id              VARCHAR(50) NOT NULL DEFAULT '',
    email               VARCHAR(180) NOT NULL DEFAULT '',
    phone               VARCHAR(50) NOT NULL DEFAULT '',
    address_street      VARCHAR(200) NOT NULL DEFAULT '',
    control_account_id  BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    credit_limit_lc     erp_amount NOT NULL DEFAULT 0,
    commitment_limit_lc erp_amount NOT NULL DEFAULT 0,
    balance_lc          erp_amount NOT NULL DEFAULT 0,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    last_tx_date        DATE,
    UNIQUE (company_id, bp_code)
);

CREATE TABLE IF NOT EXISTS inv_warehouses (
    warehouse_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    warehouse_code          erp_code NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    branch_id               BIGINT REFERENCES adm_branches(branch_id),
    inventory_account_id    BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    UNIQUE (company_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS inv_item_warehouse_stock (
    company_id          BIGINT NOT NULL,
    item_id             BIGINT NOT NULL,
    item_code           erp_code NOT NULL,
    warehouse_id        BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    valuation_method    VARCHAR(20) NOT NULL CHECK (valuation_method IN ('MOVING_AVERAGE', 'FIFO', 'STANDARD')),
    in_stock_qty        erp_qty NOT NULL DEFAULT 0,
    avg_unit_cost_lc    erp_price NOT NULL DEFAULT 0,
    stock_value_lc      erp_amount NOT NULL DEFAULT 0,
    PRIMARY KEY (company_id, item_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS inv_fifo_layers (
    layer_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    item_id             BIGINT NOT NULL,
    warehouse_id        BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    posting_date        DATE NOT NULL,
    initial_qty         erp_qty NOT NULL CHECK (initial_qty > 0),
    open_qty            erp_qty NOT NULL CHECK (open_qty >= 0),
    unit_cost_lc        erp_price NOT NULL CHECK (unit_cost_lc >= 0),
    open_value_lc       erp_amount NOT NULL CHECK (open_value_lc >= 0),
    is_closed           BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS inv_audit_log (
    trans_seq           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    posting_date        DATE NOT NULL,
    obj_type            INTEGER NOT NULL,
    item_id             BIGINT NOT NULL,
    warehouse_id        BIGINT NOT NULL REFERENCES inv_warehouses(warehouse_id),
    inv_account_id      BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    valuation_method    VARCHAR(20) NOT NULL,
    in_qty              erp_qty NOT NULL DEFAULT 0,
    out_qty             erp_qty NOT NULL DEFAULT 0,
    calc_unit_cost_lc   erp_price NOT NULL,
    trans_value_lc      erp_amount NOT NULL,
    cumulative_qty      erp_qty NOT NULL,
    cumulative_value_lc erp_amount NOT NULL
);

CREATE TABLE IF NOT EXISTS mkt_doc_snapshots (
    doc_entry           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    obj_type            INTEGER NOT NULL,
    bp_id               BIGINT REFERENCES bp_master(bp_id),
    bp_code             erp_code NOT NULL,
    bp_name_snapshot    VARCHAR(200) NOT NULL,
    bp_tax_id_snapshot  VARCHAR(50) NOT NULL DEFAULT '',
    bp_address_snapshot VARCHAR(200) NOT NULL DEFAULT '',
    doc_status          VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
    owner_user_id       BIGINT NOT NULL REFERENCES adm_users(user_id),
    branch_id           BIGINT REFERENCES adm_branches(branch_id),
    warehouse_id        BIGINT REFERENCES inv_warehouses(warehouse_id),
    doc_total_lc        erp_amount NOT NULL DEFAULT 0,
    tax_total_lc        erp_amount NOT NULL DEFAULT 0,
    posting_date        DATE NOT NULL
);

CREATE TABLE IF NOT EXISTS adm_opening_balances (
    ob_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    ob_type             VARCHAR(20) NOT NULL CHECK (ob_type IN ('GL_ACCOUNT', 'BUSINESS_PARTNER', 'INVENTORY')),
    posting_date        DATE NOT NULL,
    offset_account_id   BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    ref1                VARCHAR(100),
    ref2                VARCHAR(100),
    remarks             VARCHAR(255),
    journal_entry_id    BIGINT REFERENCES fin_journal_entries(trans_id),
    status              VARCHAR(15) NOT NULL DEFAULT 'POSTED',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by          BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS adm_opening_balance_lines (
    ob_id               BIGINT NOT NULL REFERENCES adm_opening_balances(ob_id) ON DELETE CASCADE,
    line_num            INTEGER NOT NULL,
    company_id          BIGINT NOT NULL,
    account_id          BIGINT,
    bp_id               BIGINT,
    item_id             BIGINT,
    warehouse_id        BIGINT,
    quantity            erp_qty DEFAULT 0,
    unit_cost_lc        erp_price DEFAULT 0,
    debit_lc            erp_amount DEFAULT 0,
    credit_lc           erp_amount DEFAULT 0,
    currency_code       erp_currency,
    debit_fc            erp_amount DEFAULT 0,
    credit_fc           erp_amount DEFAULT 0,
    due_date            DATE,
    inv_allocations     JSONB NOT NULL DEFAULT '[]'::JSONB,
    PRIMARY KEY (ob_id, line_num)
);

-- ----------------------------------------------------------------------------
-- 2.8 Seguridad RBAC, Propiedad de Datos, Alertas, Mensajería y Aprobaciones
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sec_permission_objects (
    perm_obj_id     VARCHAR(80) PRIMARY KEY,
    module_code     VARCHAR(30) NOT NULL,
    parent_obj_id   VARCHAR(80),
    allowed_levels  VARCHAR(30)[] NOT NULL
);

CREATE TABLE IF NOT EXISTS sec_user_permissions (
    company_id      BIGINT NOT NULL,
    subject_type    VARCHAR(10) NOT NULL CHECK (subject_type IN ('USER', 'GROUP')),
    subject_id      BIGINT NOT NULL,
    perm_obj_id     VARCHAR(80) NOT NULL REFERENCES sec_permission_objects(perm_obj_id),
    access_level    VARCHAR(15) NOT NULL CHECK (access_level IN ('FULL', 'READ_ONLY', 'NONE')),
    PRIMARY KEY (company_id, subject_type, subject_id, perm_obj_id)
);

CREATE TABLE IF NOT EXISTS sec_data_ownership_matrix (
    company_id      BIGINT NOT NULL,
    obj_type        INTEGER NOT NULL,
    relationship    VARCHAR(25) NOT NULL CHECK (
                        relationship IN ('SELF', 'PEER', 'SUBORDINATE', 'MANAGER', 'SAME_DEPARTMENT', 'SAME_BRANCH', 'SAME_TEAM', 'OTHER')
                    ),
    access_level    VARCHAR(15) NOT NULL CHECK (access_level IN ('FULL', 'READ_ONLY', 'NONE')),
    PRIMARY KEY (company_id, obj_type, relationship)
);

CREATE TABLE IF NOT EXISTS apr_stages (
    stage_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    required_approvals  INTEGER NOT NULL DEFAULT 1 CHECK (required_approvals >= 1),
    required_rejections INTEGER NOT NULL DEFAULT 1 CHECK (required_rejections >= 1)
);

CREATE TABLE IF NOT EXISTS apr_stage_authorizers (
    stage_id            BIGINT NOT NULL REFERENCES apr_stages(stage_id) ON DELETE CASCADE,
    company_id          BIGINT NOT NULL,
    user_id             BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
    department_id       BIGINT,
    PRIMARY KEY (stage_id, user_id)
);

CREATE TABLE IF NOT EXISTS apr_templates (
    template_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    stage_id            BIGINT NOT NULL REFERENCES apr_stages(stage_id),
    obj_type            INTEGER NOT NULL DEFAULT 17,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    active_on_update    BOOLEAN NOT NULL DEFAULT FALSE,
    always_trigger      BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS apr_requests (
    request_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    template_id         BIGINT NOT NULL REFERENCES apr_templates(template_id),
    draft_entry         BIGINT NOT NULL,
    obj_type            INTEGER NOT NULL,
    originator_user_id  BIGINT NOT NULL REFERENCES adm_users(user_id),
    current_stage_order INTEGER NOT NULL DEFAULT 1,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'GENERATED', 'CANCELLED')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at         TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS apr_decisions (
    decision_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    request_id          BIGINT NOT NULL REFERENCES apr_requests(request_id) ON DELETE CASCADE,
    stage_id            BIGINT NOT NULL REFERENCES apr_stages(stage_id),
    decided_by_user_id  BIGINT NOT NULL REFERENCES adm_users(user_id),
    on_behalf_of_user_id BIGINT REFERENCES adm_users(user_id),
    decision            VARCHAR(10) NOT NULL CHECK (decision IN ('APPROVE', 'REJECT')),
    comment             TEXT,
    decided_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS apr_authorizer_substitutes (
    substitute_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    original_user_id    BIGINT NOT NULL REFERENCES adm_users(user_id),
    substitute_user_id  BIGINT NOT NULL REFERENCES adm_users(user_id),
    template_id         BIGINT,
    valid_from          DATE NOT NULL,
    valid_to            DATE NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (original_user_id <> substitute_user_id),
    CHECK (valid_from <= valid_to)
);

CREATE TABLE IF NOT EXISTS adm_alert_definitions (
    alert_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(120) NOT NULL,
    alert_type          VARCHAR(15) NOT NULL CHECK (alert_type IN ('SYSTEM', 'USER_QUERY')),
    system_code         VARCHAR(50),
    priority            VARCHAR(10) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    query_sql           TEXT,
    threshold_pct       erp_percent,
    threshold_amount    erp_amount,
    frequency_unit      VARCHAR(15) CHECK (frequency_unit IN ('MINUTES', 'HOURS', 'DAYS', 'WEEKS', 'MONTHS')),
    frequency_value     INTEGER,
    save_history        BOOLEAN NOT NULL DEFAULT TRUE,
    last_executed_at    TIMESTAMPTZ,
    next_execution_at   TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by          BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS adm_alert_recipients (
    alert_id            BIGINT NOT NULL REFERENCES adm_alert_definitions(alert_id) ON DELETE CASCADE,
    company_id          BIGINT NOT NULL,
    user_id             BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
    send_internal       BOOLEAN NOT NULL DEFAULT TRUE,
    send_email          BOOLEAN NOT NULL DEFAULT FALSE,
    send_webhook        BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (alert_id, user_id)
);

CREATE TABLE IF NOT EXISTS adm_internal_messages (
    message_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    sender_user_id      BIGINT,
    subject             VARCHAR(200) NOT NULL,
    body                TEXT,
    priority            VARCHAR(10) NOT NULL DEFAULT 'NORMAL',
    linked_obj_type     INTEGER,
    linked_doc_entry    BIGINT,
    result_table_json   JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adm_internal_message_inbox (
    message_id          BIGINT NOT NULL REFERENCES adm_internal_messages(message_id) ON DELETE CASCADE,
    company_id          BIGINT NOT NULL,
    recipient_user_id   BIGINT NOT NULL REFERENCES adm_users(user_id),
    is_read             BOOLEAN NOT NULL DEFAULT FALSE,
    is_deleted          BOOLEAN NOT NULL DEFAULT FALSE,
    read_at             TIMESTAMPTZ,
    PRIMARY KEY (message_id, recipient_user_id)
);

-- ----------------------------------------------------------------------------
-- 2.9 Plantillas UI, Extensibilidad (Motor 7) y Privacidad GDPR/LGPD
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_ui_templates (
    template_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    description         VARCHAR(255),
    form_rules          JSONB NOT NULL DEFAULT '{}'::JSONB,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS adm_pii_field_registry (
    pii_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    entity_table        VARCHAR(80) NOT NULL,
    column_name         VARCHAR(80) NOT NULL,
    classification      VARCHAR(20) NOT NULL CHECK (classification IN ('PERSONAL', 'SENSITIVE_PERSONAL')),
    anonymization_rule  VARCHAR(25) NOT NULL CHECK (anonymization_rule IN ('MASK_STARS', 'HASH_SHA256', 'NULLIFY', 'PSEUDONYM')),
    retention_days      INTEGER NOT NULL DEFAULT 1825,
    UNIQUE (company_id, entity_table, column_name)
);

CREATE TABLE IF NOT EXISTS adm_pii_access_log (
    access_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    user_id             BIGINT NOT NULL,
    entity_table        VARCHAR(80) NOT NULL,
    entity_key          VARCHAR(100) NOT NULL,
    action              VARCHAR(20) NOT NULL CHECK (action IN ('VIEW', 'EXPORT', 'ANONYMIZE', 'UNMASK')),
    accessed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_ip           INET
);

CREATE TABLE IF NOT EXISTS ext_udf_definitions (
    udf_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    target_table        VARCHAR(80) NOT NULL,
    field_name          VARCHAR(50) NOT NULL,
    description         VARCHAR(150) NOT NULL,
    data_type           VARCHAR(20) NOT NULL,
    is_mandatory        BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, target_table, field_name)
);

CREATE TABLE IF NOT EXISTS ext_udt_definitions (
    company_id          BIGINT NOT NULL,
    table_name          VARCHAR(64) NOT NULL,
    description         VARCHAR(150) NOT NULL,
    table_type          VARCHAR(24) NOT NULL,
    PRIMARY KEY (company_id, table_name)
);

CREATE TABLE IF NOT EXISTS ext_udo_definitions (
    company_id          BIGINT NOT NULL,
    udo_code            erp_code NOT NULL,
    name                VARCHAR(120) NOT NULL,
    header_table        VARCHAR(64) NOT NULL,
    PRIMARY KEY (company_id, udo_code)
);

CREATE TABLE IF NOT EXISTS ext_formatted_searches (
    fms_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    target_obj_type     INTEGER NOT NULL,
    target_field        VARCHAR(64) NOT NULL,
    query_sql           TEXT NOT NULL,
    UNIQUE (company_id, target_obj_type, target_field)
);

-- ----------------------------------------------------------------------------
-- 2.9 Extensiones de Sociedad Paraguaya 2026 & Timbrados DNIT (Sprint 1)
-- ----------------------------------------------------------------------------
ALTER TABLE adm_companies
  ADD COLUMN IF NOT EXISTS legal_entity_type         VARCHAR(25) NOT NULL DEFAULT 'SA',
  ADD COLUMN IF NOT EXISTS tax_regime                VARCHAR(25) NOT NULL DEFAULT 'IRE_GENERAL',
  ADD COLUMN IF NOT EXISTS economic_activity_code    VARCHAR(20),
  ADD COLUMN IF NOT EXISTS economic_activity_desc    VARCHAR(200),
  ADD COLUMN IF NOT EXISTS secondary_activity_code   VARCHAR(20),
  ADD COLUMN IF NOT EXISTS secondary_activity_desc   VARCHAR(200),
  ADD COLUMN IF NOT EXISTS py_department_code        SMALLINT,
  ADD COLUMN IF NOT EXISTS py_district_name          VARCHAR(100),
  ADD COLUMN IF NOT EXISTS py_city_name              VARCHAR(100),
  ADD COLUMN IF NOT EXISTS legal_representative_name VARCHAR(160),
  ADD COLUMN IF NOT EXISTS legal_representative_doc  VARCHAR(40),
  ADD COLUMN IF NOT EXISTS accountant_name           VARCHAR(160),
  ADD COLUMN IF NOT EXISTS accountant_ruc            VARCHAR(30),
  ADD COLUMN IF NOT EXISTS accountant_license        VARCHAR(40),
  ADD COLUMN IF NOT EXISTS is_withholding_agent_iva  BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_withholding_agent_ire  BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_sifen_obligated        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_rg90_obligated         BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS adm_py_timbrados (
    timbrado_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL REFERENCES adm_companies(company_id) ON DELETE CASCADE,
    branch_id               BIGINT REFERENCES adm_branches(branch_id),
    timbrado_number         CHAR(8) NOT NULL CHECK (timbrado_number ~ '^[0-9]{8}$'),
    timbrado_type           VARCHAR(25) NOT NULL DEFAULT 'ELECTRONICO_SIFEN'
                            CHECK (timbrado_type IN ('ELECTRONICO_SIFEN', 'PREIMPRESO', 'AUTOIMPRESOR')),
    doc_type_code           VARCHAR(10) NOT NULL CHECK (doc_type_code IN ('FE', 'AFE', 'NCE', 'NDE', 'NRE')),
    establishment_code      CHAR(3) NOT NULL CHECK (establishment_code ~ '^[0-9]{3}$'),
    emission_point_code     CHAR(3) NOT NULL CHECK (emission_point_code ~ '^[0-9]{3}$'),
    valid_from              DATE NOT NULL,
    valid_to                DATE NOT NULL CHECK (valid_to >= valid_from),
    number_from             INTEGER NOT NULL DEFAULT 1 CHECK (number_from >= 1),
    number_to               INTEGER NOT NULL DEFAULT 9999999 CHECK (number_to >= number_from),
    next_number             INTEGER NOT NULL DEFAULT 1 CHECK (next_number >= number_from),
    csc_id                  VARCHAR(10),
    is_contingency          BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, timbrado_number, doc_type_code, establishment_code, emission_point_code)
);

CREATE INDEX IF NOT EXISTS idx_adm_py_timbrados_lookup
  ON adm_py_timbrados (company_id, doc_type_code, establishment_code, emission_point_code, is_active);

-- ----------------------------------------------------------------------------
-- 3. Row-Level Security (RLS) Obligatorio por company_id
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'adm_companies',
    'adm_company_settings',
    'adm_branches',
    'adm_document_settings',
    'adm_period_indicators',
    'adm_posting_periods',
    'adm_document_series',
    'adm_password_policies',
    'adm_users',
    'adm_user_groups',
    'adm_user_group_members',
    'adm_user_branches',
    'adm_user_defaults',
    'adm_currencies',
    'adm_exchange_rates',
    'adm_indexes',
    'adm_index_rates',
    'adm_payment_terms',
    'adm_payment_term_installments',
    'adm_freight_types',
    'adm_territories',
    'adm_sales_employees',
    'adm_departments',
    'adm_countries',
    'adm_states',
    'adm_entity_properties',
    'adm_lookup_catalogs',
    'adm_gl_determination_rules',
    'fin_chart_of_accounts',
    'fin_journal_entries',
    'fin_journal_entry_lines',
    'bp_master',
    'inv_warehouses',
    'inv_item_warehouse_stock',
    'inv_fifo_layers',
    'inv_audit_log',
    'mkt_doc_snapshots',
    'adm_opening_balances',
    'adm_opening_balance_lines',
    'sec_user_permissions',
    'sec_data_ownership_matrix',
    'apr_stages',
    'apr_stage_authorizers',
    'apr_templates',
    'apr_requests',
    'apr_decisions',
    'apr_authorizer_substitutes',
    'adm_alert_definitions',
    'adm_alert_recipients',
    'adm_internal_messages',
    'adm_internal_message_inbox',
    'adm_ui_templates',
    'adm_pii_field_registry',
    'adm_pii_access_log',
    'ext_udf_definitions',
    'ext_udt_definitions',
    'ext_udo_definitions',
    'ext_formatted_searches',
    'adm_py_timbrados'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod01_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod01_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
  END LOOP;
END
$$;

GRANT USAGE ON SCHEMA public TO erp_app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO erp_app_user;

GRANT USAGE ON SCHEMA public TO erp_readonly_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO erp_readonly_role;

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
