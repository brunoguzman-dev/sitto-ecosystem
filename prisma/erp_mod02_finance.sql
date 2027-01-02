-- ============================================================================
-- SITTO ERP — MÓDULO 02: FINANZAS (CONTABILIDAD GENERAL, COSTOS 5D, PRESUPUESTOS, AF NIC 16)
-- Cumple 100% con MODULES/02.md (02_MODULE_FINANCE.md) y MODULES/00.md.
-- PostgreSQL 17+ con dominios exactos, inmutabilidad contable y FORCE RLS.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Roles y Dominios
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
-- 1. Tablas Núcleo Compartidas del Kernel / Módulo 01 Requeridas por Finanzas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_companies (
    company_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_code            VARCHAR(60) NOT NULL UNIQUE,
    legal_name              VARCHAR(200) NOT NULL,
    tax_id                  VARCHAR(50) NOT NULL DEFAULT '',
    has_posted_transactions BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE IF EXISTS adm_companies
    ADD COLUMN IF NOT EXISTS py_legal_entity_type VARCHAR(30) NOT NULL DEFAULT 'SA',
    ADD COLUMN IF NOT EXISTS py_tax_regime VARCHAR(25) NOT NULL DEFAULT 'IRE_GENERAL';

CREATE TABLE IF NOT EXISTS adm_company_settings (
    company_id                      BIGINT PRIMARY KEY REFERENCES adm_companies(company_id),
    local_currency                  erp_currency NOT NULL DEFAULT 'PYG',
    system_currency                 erp_currency NOT NULL DEFAULT 'USD',
    exchange_rate_display_mode      VARCHAR(10) NOT NULL DEFAULT 'DIRECT' CHECK (exchange_rate_display_mode IN ('DIRECT', 'INDIRECT')),
    decimals_amounts                SMALLINT NOT NULL DEFAULT 2 CHECK (decimals_amounts BETWEEN 0 AND 4),
    is_multi_branch_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    interbranch_clearing_acct_code  erp_code NOT NULL DEFAULT '119900001',
    enable_budget                   BOOLEAN NOT NULL DEFAULT FALSE,
    budget_deviation_action         VARCHAR(15) NOT NULL DEFAULT 'WARN' CHECK (budget_deviation_action IN ('BLOCK', 'WARN', 'IGNORE')),
    budget_include_open_po          BOOLEAN NOT NULL DEFAULT TRUE,
    budget_include_open_grpo        BOOLEAN NOT NULL DEFAULT TRUE,
    exchange_gain_acct_code         erp_code NOT NULL DEFAULT '420100001',
    exchange_loss_acct_code         erp_code NOT NULL DEFAULT '520100001',
    conv_diff_gain_acct_code        erp_code NOT NULL DEFAULT '420100002',
    conv_diff_loss_acct_code        erp_code NOT NULL DEFAULT '520100002',
    retained_earnings_acct_code     erp_code NOT NULL DEFAULT '320100001',
    period_closing_acct_code        erp_code NOT NULL DEFAULT '320900001'
);

CREATE TABLE IF NOT EXISTS adm_branches (
    branch_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    branch_code         VARCHAR(30) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    is_main_branch      BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, branch_code)
);

CREATE TABLE IF NOT EXISTS adm_users (
    user_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    user_code           VARCHAR(50) NOT NULL,
    full_name           VARCHAR(150) NOT NULL,
    is_superuser        BOOLEAN NOT NULL DEFAULT FALSE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, user_code)
);

CREATE TABLE IF NOT EXISTS sec_user_permissions (
    company_id          BIGINT NOT NULL,
    subject_type        VARCHAR(10) NOT NULL CHECK (subject_type IN ('USER', 'GROUP')),
    subject_id          BIGINT NOT NULL,
    perm_obj_id         VARCHAR(80) NOT NULL,
    access_level        VARCHAR(15) NOT NULL CHECK (access_level IN ('FULL', 'READ_ONLY', 'NONE')),
    PRIMARY KEY (company_id, subject_type, subject_id, perm_obj_id)
);

CREATE TABLE IF NOT EXISTS adm_posting_periods (
    period_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    period_code         VARCHAR(30) NOT NULL,
    fiscal_year         SMALLINT NOT NULL,
    posting_date_from   DATE NOT NULL,
    posting_date_to     DATE NOT NULL,
    period_status       VARCHAR(25) NOT NULL DEFAULT 'UNLOCKED'
                        CHECK (period_status IN ('UNLOCKED', 'UNLOCKED_EXCEPT_SALES', 'CLOSING_PERIOD', 'LOCKED')),
    UNIQUE (company_id, period_code)
);

CREATE TABLE IF NOT EXISTS adm_exchange_rates (
    company_id          BIGINT NOT NULL,
    rate_date           DATE NOT NULL,
    currency_code       erp_currency NOT NULL,
    rate                erp_rate NOT NULL CHECK (rate > 0),
    PRIMARY KEY (company_id, rate_date, currency_code)
);

CREATE TABLE IF NOT EXISTS adm_tax_codes (
    company_id          BIGINT NOT NULL,
    tax_code            VARCHAR(20) NOT NULL,
    name                VARCHAR(100) NOT NULL,
    rate_pct            erp_percent NOT NULL,
    tax_type            VARCHAR(15) NOT NULL CHECK (tax_type IN ('SALES', 'PURCH')),
    tax_account_code    erp_code NOT NULL,
    PRIMARY KEY (company_id, tax_code)
);

ALTER TABLE IF EXISTS adm_tax_codes
    ADD COLUMN IF NOT EXISTS tax_category VARCHAR(25) NOT NULL DEFAULT 'IVA_10',
    ADD COLUMN IF NOT EXISTS is_deductible BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS bp_master (
    bp_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    bp_code             erp_code NOT NULL,
    bp_name             VARCHAR(180) NOT NULL,
    bp_type             VARCHAR(20) NOT NULL CHECK (bp_type IN ('CUSTOMER', 'VENDOR', 'LEAD')),
    currency_code       VARCHAR(10) NOT NULL DEFAULT 'LOCAL',
    control_account_id  BIGINT,
    balance_lc          erp_amount NOT NULL DEFAULT 0,
    balance_sc          erp_amount NOT NULL DEFAULT 0,
    UNIQUE (company_id, bp_code)
);

CREATE TABLE IF NOT EXISTS fin_open_commitments (
    commitment_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    doc_type            VARCHAR(10) NOT NULL CHECK (doc_type IN ('PO', 'GRPO')),
    doc_num             VARCHAR(40) NOT NULL,
    account_id          BIGINT NOT NULL,
    posting_date        DATE NOT NULL,
    open_amount_lc      erp_amount NOT NULL CHECK (open_amount_lc >= 0),
    is_open             BOOLEAN NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- 2.1 Plan de Cuentas y Segmentación (fin_account_segments, fin_chart_of_accounts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_account_segments (
    segment_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    segment_order       SMALLINT NOT NULL CHECK (segment_order BETWEEN 1 AND 10),
    name                VARCHAR(60) NOT NULL,
    char_length         SMALLINT NOT NULL CHECK (char_length BETWEEN 1 AND 20),
    segment_type        VARCHAR(15) NOT NULL CHECK (segment_type IN ('NUMERIC', 'ALPHANUMERIC')),
    separator_char      CHAR(1) NOT NULL DEFAULT '-',
    UNIQUE (company_id, segment_order)
);

CREATE TABLE IF NOT EXISTS fin_account_segment_values (
    company_id          BIGINT NOT NULL,
    segment_id          BIGINT NOT NULL REFERENCES fin_account_segments(segment_id) ON DELETE CASCADE,
    code                VARCHAR(20) NOT NULL,
    name                VARCHAR(100) NOT NULL,
    PRIMARY KEY (company_id, segment_id, code)
);

CREATE TABLE IF NOT EXISTS fin_chart_of_accounts (
    account_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    account_code            erp_code NOT NULL,
    format_code             VARCHAR(80) NOT NULL,
    external_code           VARCHAR(50),
    name                    VARCHAR(150) NOT NULL,
    foreign_name            VARCHAR(150),

    drawer_code             VARCHAR(25) NOT NULL
                            CHECK (drawer_code IN (
                                'ASSETS', 'LIABILITIES', 'EQUITY', 'REVENUES',
                                'COST_OF_SALES', 'EXPENSES', 'FINANCING', 'OTHER_REV_EXP'
                            )),
    account_type            VARCHAR(15) NOT NULL
                            CHECK (account_type IN ('REVENUE', 'EXPENSE', 'OTHER')),
    parent_account_id       BIGINT REFERENCES fin_chart_of_accounts(account_id),
    level_num               SMALLINT NOT NULL CHECK (level_num BETWEEN 1 AND 10),
    sort_order              INTEGER NOT NULL DEFAULT 0,
    is_postable             BOOLEAN NOT NULL DEFAULT TRUE,

    currency_code           VARCHAR(10) NOT NULL DEFAULT 'LOCAL',
    is_control_account      BOOLEAN NOT NULL DEFAULT FALSE,
    control_bp_type         VARCHAR(15) CHECK (control_bp_type IS NULL OR control_bp_type IN ('CUSTOMER', 'VENDOR', 'BOTH')),
    is_cash_account         BOOLEAN NOT NULL DEFAULT FALSE,
    is_cash_flow_relevant   BOOLEAN NOT NULL DEFAULT FALSE,
    is_indexed              BOOLEAN NOT NULL DEFAULT FALSE,
    is_reval_currency       BOOLEAN NOT NULL DEFAULT TRUE,
    is_budget_relevant      BOOLEAN NOT NULL DEFAULT FALSE,
    is_confidential         BOOLEAN NOT NULL DEFAULT FALSE,
    allow_manual_posting    BOOLEAN NOT NULL DEFAULT TRUE,
    is_tax_account          BOOLEAN NOT NULL DEFAULT FALSE,
    default_tax_code_id     BIGINT,
    is_fixed_asset_account  BOOLEAN NOT NULL DEFAULT FALSE,

    default_project_code    erp_code,
    is_project_mandatory    BOOLEAN NOT NULL DEFAULT FALSE,
    default_dim1_code       erp_code,
    default_dim2_code       erp_code,
    default_dim3_code       erp_code,
    default_dim4_code       erp_code,
    default_dim5_code       erp_code,
    mandatory_dims          SMALLINT[] NOT NULL DEFAULT '{}',

    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    active_from             DATE,
    active_to               DATE,
    is_frozen               BOOLEAN NOT NULL DEFAULT FALSE,
    frozen_from             DATE,
    frozen_to               DATE,
    branch_id               BIGINT,

    balance_lc              erp_amount NOT NULL DEFAULT 0,
    balance_sc              erp_amount NOT NULL DEFAULT 0,
    balance_fc              erp_amount NOT NULL DEFAULT 0,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, account_code),
    UNIQUE (company_id, format_code)
);

CREATE INDEX IF NOT EXISTS idx_coa_parent ON fin_chart_of_accounts (company_id, parent_account_id);
CREATE INDEX IF NOT EXISTS idx_coa_drawer ON fin_chart_of_accounts (company_id, drawer_code, is_postable);

-- ----------------------------------------------------------------------------
-- 2.1B Asientos Contables Trimoneda e Inmutables (fin_journal_entries / lines)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_journal_entries (
    trans_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    trans_num               BIGINT NOT NULL DEFAULT 0,
    series_id               BIGINT,
    trans_type              INTEGER NOT NULL DEFAULT 30, -- 30=Manual JE, -2=OB, -3=Period Closing, -4=FA, -5=FX/Conv
    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    memo                    VARCHAR(255) NOT NULL DEFAULT '',
    ref1                    VARCHAR(100),
    ref2                    VARCHAR(100),
    ref3                    VARCHAR(100),
    project_code            erp_code,
    branch_id               BIGINT,
    is_adjusting_period     BOOLEAN NOT NULL DEFAULT FALSE,
    auto_storno             BOOLEAN NOT NULL DEFAULT FALSE,
    storno_date             DATE,
    is_reversed             BOOLEAN NOT NULL DEFAULT FALSE,
    storno_to_trans_id      BIGINT,
    reversed_by_trans_id    BIGINT,
    source_obj_type         INTEGER NOT NULL DEFAULT 30,
    source_doc_entry        BIGINT,
    total_debit_lc          erp_amount NOT NULL DEFAULT 0,
    total_credit_lc         erp_amount NOT NULL DEFAULT 0,
    total_debit_sc          erp_amount NOT NULL DEFAULT 0,
    total_credit_sc         erp_amount NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    CHECK (total_debit_lc = total_credit_lc),
    CHECK (total_debit_sc = total_credit_sc)
);

CREATE INDEX IF NOT EXISTS idx_je_company_date ON fin_journal_entries (company_id, posting_date);

CREATE TABLE IF NOT EXISTS fin_journal_entry_lines (
    trans_id                BIGINT NOT NULL REFERENCES fin_journal_entries(trans_id) ON DELETE RESTRICT,
    line_id                 INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    account_id              BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    short_name              VARCHAR(50) NOT NULL,
    bp_id                   BIGINT REFERENCES bp_master(bp_id),
    line_memo               VARCHAR(255) NOT NULL DEFAULT '',
    debit_lc                erp_amount NOT NULL DEFAULT 0 CHECK (debit_lc >= 0),
    credit_lc               erp_amount NOT NULL DEFAULT 0 CHECK (credit_lc >= 0),
    debit_sc                erp_amount NOT NULL DEFAULT 0 CHECK (debit_sc >= 0),
    credit_sc               erp_amount NOT NULL DEFAULT 0 CHECK (credit_sc >= 0),
    fc_currency             VARCHAR(10),
    debit_fc                erp_amount NOT NULL DEFAULT 0 CHECK (debit_fc >= 0),
    credit_fc               erp_amount NOT NULL DEFAULT 0 CHECK (credit_fc >= 0),
    bal_due_debit_lc        erp_amount NOT NULL DEFAULT 0 CHECK (bal_due_debit_lc >= 0),
    bal_due_credit_lc       erp_amount NOT NULL DEFAULT 0 CHECK (bal_due_credit_lc >= 0),
    bal_due_debit_sc        erp_amount NOT NULL DEFAULT 0 CHECK (bal_due_debit_sc >= 0),
    bal_due_credit_sc       erp_amount NOT NULL DEFAULT 0 CHECK (bal_due_credit_sc >= 0),
    bal_due_debit_fc        erp_amount NOT NULL DEFAULT 0 CHECK (bal_due_debit_fc >= 0),
    bal_due_credit_fc       erp_amount NOT NULL DEFAULT 0 CHECK (bal_due_credit_fc >= 0),
    tax_code                VARCHAR(20),
    dim1_code               erp_code,
    dim2_code               erp_code,
    dim3_code               erp_code,
    dim4_code               erp_code,
    dim5_code               erp_code,
    project_code            erp_code,
    branch_id               BIGINT,
    due_date                DATE,
    PRIMARY KEY (trans_id, line_id)
);

CREATE INDEX IF NOT EXISTS idx_jel_company_acct ON fin_journal_entry_lines (company_id, account_id, trans_id);

-- Trigger de Inmutabilidad Contable (prohíbe DELETE y edición de montos/cuentas tras contabilizar)
CREATE OR REPLACE FUNCTION fn_enforce_je_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FIN_JE_IMMUTABLE: No se permite eliminar asientos contabilizados.';
  END IF;
  IF TG_TABLE_NAME = 'fin_journal_entries' THEN
    IF NEW.posting_date <> OLD.posting_date
       OR NEW.total_debit_lc <> OLD.total_debit_lc
       OR NEW.total_credit_lc <> OLD.total_credit_lc
       OR NEW.total_debit_sc <> OLD.total_debit_sc
       OR NEW.total_credit_sc <> OLD.total_credit_sc
       OR NEW.trans_type <> OLD.trans_type THEN
      RAISE EXCEPTION 'FIN_JE_IMMUTABLE: Cabecera contable inmutable post-contabilización.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'fin_journal_entry_lines' THEN
    IF NEW.account_id <> OLD.account_id
       OR NEW.debit_lc <> OLD.debit_lc
       OR NEW.credit_lc <> OLD.credit_lc
       OR NEW.debit_sc <> OLD.debit_sc
       OR NEW.credit_sc <> OLD.credit_sc
       OR NEW.debit_fc <> OLD.debit_fc
       OR NEW.credit_fc <> OLD.credit_fc THEN
      RAISE EXCEPTION 'FIN_JE_IMMUTABLE: Líneas monetarias inmutables; solo saldos pendientes de reconciliación.';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_fin_je_immutable ON fin_journal_entries;
CREATE TRIGGER trg_fin_je_immutable
  BEFORE UPDATE OR DELETE ON fin_journal_entries
  FOR EACH ROW EXECUTE FUNCTION fn_enforce_je_immutability();

DROP TRIGGER IF EXISTS trg_fin_jel_immutable ON fin_journal_entry_lines;
CREATE TRIGGER trg_fin_jel_immutable
  BEFORE UPDATE OR DELETE ON fin_journal_entry_lines
  FOR EACH ROW EXECUTE FUNCTION fn_enforce_je_immutability();

-- ----------------------------------------------------------------------------
-- 2.2 Documentos Preliminares (Journal Vouchers), Modelos y Periódicas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_journal_voucher_batches (
    batch_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    batch_num           BIGINT NOT NULL,
    description         VARCHAR(200),
    status              VARCHAR(20) NOT NULL DEFAULT 'OPEN'
                        CHECK (status IN ('OPEN', 'PENDING_APPROVAL', 'POSTED', 'CANCELLED')),
    total_debit_lc      erp_amount NOT NULL DEFAULT 0,
    total_credit_lc     erp_amount NOT NULL DEFAULT 0,
    posted_at           TIMESTAMPTZ,
    posted_by           BIGINT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by          BIGINT NOT NULL DEFAULT 0,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by          BIGINT NOT NULL DEFAULT 0,
    version             INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, batch_num)
);

CREATE TABLE IF NOT EXISTS fin_journal_voucher_entries (
    voucher_entry_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    batch_id            BIGINT NOT NULL REFERENCES fin_journal_voucher_batches(batch_id) ON DELETE CASCADE,
    company_id          BIGINT NOT NULL,
    posting_date        DATE NOT NULL,
    due_date            DATE NOT NULL,
    tax_date            DATE NOT NULL,
    memo                VARCHAR(255),
    ref1                VARCHAR(100),
    ref2                VARCHAR(100),
    ref3                VARCHAR(100),
    project_code        erp_code,
    branch_id           BIGINT,
    auto_storno         BOOLEAN NOT NULL DEFAULT FALSE,
    storno_date         DATE,
    lines_json          JSONB NOT NULL,
    posted_trans_id     BIGINT
);

CREATE TABLE IF NOT EXISTS fin_posting_templates (
    template_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    code                VARCHAR(30) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS fin_posting_template_lines (
    template_id         BIGINT NOT NULL REFERENCES fin_posting_templates(template_id) ON DELETE CASCADE,
    line_num            INTEGER NOT NULL,
    company_id          BIGINT NOT NULL,
    account_id          BIGINT REFERENCES fin_chart_of_accounts(account_id),
    bp_id               BIGINT,
    debit_pct           erp_percent NOT NULL DEFAULT 0 CHECK (debit_pct >= 0),
    credit_pct          erp_percent NOT NULL DEFAULT 0 CHECK (credit_pct >= 0),
    tax_code_id         BIGINT,
    dim1_code           erp_code,
    dim2_code           erp_code,
    dim3_code           erp_code,
    dim4_code           erp_code,
    dim5_code           erp_code,
    project_code        erp_code,
    PRIMARY KEY (template_id, line_num),
    CHECK (debit_pct = 0 OR credit_pct = 0)
);

CREATE TABLE IF NOT EXISTS fin_recurring_postings (
    recurring_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    code                VARCHAR(30) NOT NULL,
    description         VARCHAR(150) NOT NULL,
    frequency           VARCHAR(20) NOT NULL
                        CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUALLY', 'ANNUALLY', 'ONE_TIME', 'TEMPLATE_ONLY')),
    frequency_day       SMALLINT,
    next_execution_date DATE,
    valid_until         DATE,
    max_executions      INTEGER,
    executed_count      INTEGER NOT NULL DEFAULT 0,
    auto_tax            BOOLEAN NOT NULL DEFAULT FALSE,
    branch_id           BIGINT,
    ref1                VARCHAR(100),
    ref2                VARCHAR(100),
    lines_json          JSONB NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 2.3 Reconciliación Interna G/L y BP
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_internal_reconciliations (
    recon_num           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    recon_type          VARCHAR(25) NOT NULL
                        CHECK (recon_type IN ('MANUAL', 'AUTOMATIC', 'SEMI_AUTOMATIC', 'PAYMENT', 'CREDIT_MEMO', 'CANCELLATION', 'UPGRADE')),
    entity_type         VARCHAR(10) NOT NULL CHECK (entity_type IN ('GL', 'BP')),
    account_id          BIGINT,
    bp_id               BIGINT,
    recon_date          DATE NOT NULL,
    currency_code       erp_currency NOT NULL,
    total_reconciled_lc erp_amount NOT NULL,
    is_cancelled        BOOLEAN NOT NULL DEFAULT FALSE,
    cancelled_by_recon  BIGINT,
    cancels_recon_num   BIGINT,
    adjustment_trans_id BIGINT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by          BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS fin_internal_reconciliation_lines (
    recon_num           BIGINT NOT NULL REFERENCES fin_internal_reconciliations(recon_num),
    line_seq            INTEGER NOT NULL,
    company_id          BIGINT NOT NULL,
    trans_id            BIGINT NOT NULL,
    trans_line_id       INTEGER NOT NULL,
    short_name          VARCHAR(50) NOT NULL,
    is_credit           BOOLEAN NOT NULL,
    recon_sum_lc        erp_amount NOT NULL CHECK (recon_sum_lc >= 0),
    recon_sum_sc        erp_amount NOT NULL DEFAULT 0 CHECK (recon_sum_sc >= 0),
    recon_sum_fc        erp_amount NOT NULL DEFAULT 0 CHECK (recon_sum_fc >= 0),
    PRIMARY KEY (recon_num, line_seq),
    FOREIGN KEY (trans_id, trans_line_id) REFERENCES fin_journal_entry_lines(trans_id, line_id)
);

-- ----------------------------------------------------------------------------
-- 2.4 Contabilidad de Costos (5 Dimensiones, Centros y Normas de Reparto)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_cost_dimensions (
    company_id          BIGINT NOT NULL,
    dim_code            SMALLINT NOT NULL CHECK (dim_code BETWEEN 1 AND 5),
    dim_name            VARCHAR(80) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (company_id, dim_code)
);

CREATE TABLE IF NOT EXISTS fin_cost_centers (
    cost_center_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    dim_code            SMALLINT NOT NULL CHECK (dim_code BETWEEN 1 AND 5),
    code                erp_code NOT NULL,
    name                VARCHAR(120) NOT NULL,
    center_type_code    VARCHAR(30),
    owner_employee_id   BIGINT,
    valid_from          DATE NOT NULL,
    valid_to            DATE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order          INTEGER NOT NULL DEFAULT 0,
    UNIQUE (company_id, dim_code, code),
    FOREIGN KEY (company_id, dim_code) REFERENCES fin_cost_dimensions(company_id, dim_code)
);

CREATE TABLE IF NOT EXISTS fin_distribution_rules (
    rule_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    dim_code            SMALLINT NOT NULL CHECK (dim_code BETWEEN 1 AND 5),
    rule_code           erp_code NOT NULL,
    description         VARCHAR(150) NOT NULL,
    is_direct           BOOLEAN NOT NULL DEFAULT FALSE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, dim_code, rule_code)
);

CREATE TABLE IF NOT EXISTS fin_distribution_rule_factors (
    factor_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    rule_id             BIGINT NOT NULL REFERENCES fin_distribution_rules(rule_id) ON DELETE CASCADE,
    cost_center_id      BIGINT NOT NULL REFERENCES fin_cost_centers(cost_center_id),
    valid_from          DATE NOT NULL,
    valid_to            DATE,
    factor_value        erp_percent NOT NULL CHECK (factor_value > 0),
    total_base          erp_percent NOT NULL DEFAULT 100.000000
);

CREATE INDEX IF NOT EXISTS idx_dist_rule_effective ON fin_distribution_rule_factors (company_id, rule_id, valid_from, valid_to);

-- ----------------------------------------------------------------------------
-- 2.5 Presupuestos (Budget Management)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_budget_scenarios (
    scenario_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    fiscal_year             SMALLINT NOT NULL,
    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL,
    is_main_scenario        BOOLEAN NOT NULL DEFAULT FALSE,
    base_scenario_id        BIGINT REFERENCES fin_budget_scenarios(scenario_id),
    initial_ratio_pct       erp_percent NOT NULL DEFAULT 100.000000,
    rounding_method         VARCHAR(15) NOT NULL DEFAULT 'NO_ROUNDING',
    UNIQUE (company_id, name, fiscal_year)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_main_budget_per_year
    ON fin_budget_scenarios (company_id, fiscal_year)
    WHERE is_main_scenario = TRUE;

CREATE TABLE IF NOT EXISTS fin_budget_distribution_methods (
    method_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(80) NOT NULL,
    monthly_weights         NUMERIC(12, 6)[] NOT NULL,
    CHECK (array_length(monthly_weights, 1) = 12),
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS fin_budgets (
    budget_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    scenario_id             BIGINT NOT NULL REFERENCES fin_budget_scenarios(scenario_id),
    account_id              BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    cost_center_dim1        erp_code,
    distribution_method_id  BIGINT REFERENCES fin_budget_distribution_methods(method_id),
    annual_debit_lc         erp_amount NOT NULL DEFAULT 0,
    annual_credit_lc        erp_amount NOT NULL DEFAULT 0,
    annual_debit_sc         erp_amount NOT NULL DEFAULT 0,
    annual_credit_sc        erp_amount NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_budgets_scope
    ON fin_budgets (company_id, scenario_id, account_id, COALESCE(cost_center_dim1, ''));

CREATE TABLE IF NOT EXISTS fin_budget_monthly_lines (
    budget_id               BIGINT NOT NULL REFERENCES fin_budgets(budget_id) ON DELETE CASCADE,
    month_num               SMALLINT NOT NULL CHECK (month_num BETWEEN 1 AND 12),
    company_id              BIGINT NOT NULL,
    debit_lc                erp_amount NOT NULL DEFAULT 0,
    credit_lc               erp_amount NOT NULL DEFAULT 0,
    debit_sc                erp_amount NOT NULL DEFAULT 0,
    credit_sc               erp_amount NOT NULL DEFAULT 0,
    PRIMARY KEY (budget_id, month_num)
);

-- ----------------------------------------------------------------------------
-- 2.6 Activos Fijos (Fixed Assets — NIC 16)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fa_depreciation_areas (
    area_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    area_type               VARCHAR(20) NOT NULL CHECK (area_type IN ('POSTING_TO_GL', 'DERIVED_AREA', 'ADDITIONAL_AREA')),
    posting_method          VARCHAR(15) NOT NULL DEFAULT 'INDIRECT' CHECK (posting_method IN ('DIRECT', 'INDIRECT')),
    retirement_posting_mode VARCHAR(10) NOT NULL DEFAULT 'GROSS' CHECK (retirement_posting_mode IN ('GROSS', 'NET')),
    main_area_id            BIGINT REFERENCES fa_depreciation_areas(area_id),
    is_main_area            BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS fa_depreciation_types (
    dep_type_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    method                  VARCHAR(35) NOT NULL
                            CHECK (method IN (
                                'NO_DEPRECIATION', 'STRAIGHT_LINE', 'STRAIGHT_LINE_PERIOD_CONTROL',
                                'DECLINING_BALANCE', 'MULTILEVEL', 'IMMEDIATE_WRITE_OFF',
                                'SPECIAL_DEPRECIATION', 'MANUAL_DEPRECIATION', 'UNITS_OF_PRODUCTION'
                            )),
    calc_base               VARCHAR(20) NOT NULL DEFAULT 'YEARLY' CHECK (calc_base IN ('YEARLY', 'MONTHLY', 'DAILY')),
    acquisition_convention  VARCHAR(30) NOT NULL DEFAULT 'PRORATA_TEMPORIS'
                            CHECK (acquisition_convention IN ('PRORATA_TEMPORIS', 'FIRST_DAY_OF_CURRENT_PERIOD', 'FIRST_DAY_OF_NEXT_PERIOD', 'HALF_YEAR', 'FULL_YEAR')),
    retirement_convention   VARCHAR(30) NOT NULL DEFAULT 'PRORATA_TEMPORIS'
                            CHECK (retirement_convention IN ('PRORATA_TEMPORIS', 'LAST_DAY_OF_PREV_PERIOD', 'HALF_YEAR')),
    declining_factor        erp_rate DEFAULT 2.0,
    declining_pct           erp_percent,
    switch_to_straight_line BOOLEAN NOT NULL DEFAULT TRUE,
    round_year_end_nbv      BOOLEAN NOT NULL DEFAULT TRUE,
    multilevel_config       JSONB NOT NULL DEFAULT '[]'::JSONB,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS fa_account_determinations (
    acct_det_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    asset_balance_acct_id   BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    acquisition_clearing_id BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    accum_dep_acct_id       BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    dep_expense_acct_id     BIGINT NOT NULL REFERENCES fin_chart_of_accounts(account_id),
    unplanned_dep_acct_id   BIGINT REFERENCES fin_chart_of_accounts(account_id),
    special_dep_acct_id     BIGINT REFERENCES fin_chart_of_accounts(account_id),
    revaluation_reserve_id  BIGINT REFERENCES fin_chart_of_accounts(account_id),
    retirement_revenue_id   BIGINT REFERENCES fin_chart_of_accounts(account_id),
    retirement_nbv_acct_id  BIGINT REFERENCES fin_chart_of_accounts(account_id),
    retirement_gain_acct_id BIGINT REFERENCES fin_chart_of_accounts(account_id),
    retirement_loss_acct_id BIGINT REFERENCES fin_chart_of_accounts(account_id),
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS fa_asset_classes (
    asset_class_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    asset_type              VARCHAR(20) NOT NULL DEFAULT 'GENERAL' CHECK (asset_type IN ('GENERAL', 'LOW_VALUE_ASSET')),
    lva_limit_from          erp_amount DEFAULT 0,
    lva_limit_to            erp_amount DEFAULT 0,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS fa_asset_class_areas (
    asset_class_id          BIGINT NOT NULL REFERENCES fa_asset_classes(asset_class_id) ON DELETE CASCADE,
    area_id                 BIGINT NOT NULL REFERENCES fa_depreciation_areas(area_id),
    company_id              BIGINT NOT NULL,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    acct_det_id             BIGINT NOT NULL REFERENCES fa_account_determinations(acct_det_id),
    dep_type_id             BIGINT NOT NULL REFERENCES fa_depreciation_types(dep_type_id),
    useful_life_months      INTEGER NOT NULL CHECK (useful_life_months > 0),
    salvage_value_pct       erp_percent NOT NULL DEFAULT 0,
    PRIMARY KEY (asset_class_id, area_id)
);

CREATE TABLE IF NOT EXISTS fa_assets (
    asset_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT NOT NULL DEFAULT 0,
    asset_code              erp_code NOT NULL,
    description             VARCHAR(200) NOT NULL,
    asset_class_id          BIGINT NOT NULL REFERENCES fa_asset_classes(asset_class_id),
    asset_group_code        VARCHAR(30),
    serial_number           VARCHAR(100),
    inventory_number        VARCHAR(100),
    location_code           VARCHAR(50),
    technician_emp_id       BIGINT,
    custodian_emp_id        BIGINT,
    status                  VARCHAR(15) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'ACTIVE', 'INACTIVE')),
    capitalization_date     DATE,
    retirement_date         DATE,
    is_quantity_managed     BOOLEAN NOT NULL DEFAULT FALSE,
    current_quantity        erp_qty NOT NULL DEFAULT 0,
    is_virtual_asset        BOOLEAN NOT NULL DEFAULT FALSE,
    project_code            erp_code,
    dim1_code               erp_code,
    dim2_code               erp_code,
    dim3_code               erp_code,
    dim4_code               erp_code,
    dim5_code               erp_code,
    branch_id               BIGINT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, asset_code)
);

CREATE TABLE IF NOT EXISTS fa_asset_fiscal_values (
    company_id              BIGINT NOT NULL,
    asset_id                BIGINT NOT NULL REFERENCES fa_assets(asset_id),
    area_id                 BIGINT NOT NULL REFERENCES fa_depreciation_areas(area_id),
    fiscal_year             SMALLINT NOT NULL,
    dep_type_id             BIGINT NOT NULL REFERENCES fa_depreciation_types(dep_type_id),
    dep_start_date          DATE,
    useful_life_months      INTEGER NOT NULL,
    remaining_life_months   NUMERIC(10, 4) NOT NULL,
    salvage_value_lc        erp_amount NOT NULL DEFAULT 0,
    total_units_capacity    erp_qty,
    opening_apc_lc          erp_amount NOT NULL DEFAULT 0,
    acquisition_fy_lc       erp_amount NOT NULL DEFAULT 0,
    retirement_apc_fy_lc    erp_amount NOT NULL DEFAULT 0,
    revaluation_fy_lc       erp_amount NOT NULL DEFAULT 0,
    opening_accum_dep_lc    erp_amount NOT NULL DEFAULT 0,
    ordinary_dep_fy_lc      erp_amount NOT NULL DEFAULT 0,
    unplanned_dep_fy_lc     erp_amount NOT NULL DEFAULT 0,
    special_dep_fy_lc       erp_amount NOT NULL DEFAULT 0,
    write_up_fy_lc          erp_amount NOT NULL DEFAULT 0,
    retirement_dep_fy_lc    erp_amount NOT NULL DEFAULT 0,
    net_book_value_lc       erp_amount NOT NULL DEFAULT 0,
    last_dep_run_to_date    DATE,
    PRIMARY KEY (company_id, asset_id, area_id, fiscal_year)
);

CREATE TABLE IF NOT EXISTS fa_transactions (
    fa_doc_entry            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 1,
    trans_type              VARCHAR(30) NOT NULL
                            CHECK (trans_type IN (
                                'CAPITALIZATION', 'CAPITALIZATION_CREDIT_MEMO',
                                'RETIREMENT_SALES', 'RETIREMENT_SCRAPPING',
                                'MANUAL_DEPRECIATION', 'UNPLANNED_DEPRECIATION', 'SPECIAL_DEPRECIATION', 'APPRECIATION',
                                'TRANSFER_ASSET', 'TRANSFER_CLASS', 'REVALUATION', 'DEPRECIATION_RUN'
                            )),
    posting_date            DATE NOT NULL,
    doc_date                DATE NOT NULL,
    asset_value_date        DATE NOT NULL,
    area_id                 BIGINT,
    source_obj_type         INTEGER,
    source_doc_entry        BIGINT,
    journal_entry_id        BIGINT,
    status                  VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
    cancelled_by_entry      BIGINT,
    remarks                 VARCHAR(255),
    branch_id               BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS fa_transaction_lines (
    fa_doc_entry            BIGINT NOT NULL REFERENCES fa_transactions(fa_doc_entry),
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    asset_id                BIGINT NOT NULL REFERENCES fa_assets(asset_id),
    target_asset_id         BIGINT REFERENCES fa_assets(asset_id),
    target_class_id         BIGINT REFERENCES fa_asset_classes(asset_class_id),
    area_id                 BIGINT NOT NULL REFERENCES fa_depreciation_areas(area_id),
    is_partial              BOOLEAN NOT NULL DEFAULT FALSE,
    apc_amount_lc           erp_amount NOT NULL DEFAULT 0,
    dep_amount_lc           erp_amount NOT NULL DEFAULT 0,
    sales_proceeds_lc       erp_amount NOT NULL DEFAULT 0,
    gain_loss_lc            erp_amount NOT NULL DEFAULT 0,
    quantity                erp_qty NOT NULL DEFAULT 0,
    units_produced          erp_qty,
    PRIMARY KEY (fa_doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS fa_depreciation_runs (
    run_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    area_id                 BIGINT NOT NULL REFERENCES fa_depreciation_areas(area_id),
    fiscal_year             SMALLINT NOT NULL,
    period_to_date          DATE NOT NULL,
    status                  VARCHAR(15) NOT NULL CHECK (status IN ('PREVIEW', 'EXECUTED', 'CANCELLED')),
    total_depreciated_lc    erp_amount NOT NULL DEFAULT 0,
    assets_count            INTEGER NOT NULL DEFAULT 0,
    fa_doc_entry            BIGINT REFERENCES fa_transactions(fa_doc_entry),
    journal_entry_id        BIGINT,
    executed_at             TIMESTAMPTZ,
    executed_by             BIGINT
);

-- ----------------------------------------------------------------------------
-- 2.7 Modelos de Informes Financieros Personalizados
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_report_templates (
    template_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    report_type             VARCHAR(25) NOT NULL
                            CHECK (report_type IN ('BALANCE_SHEET', 'PROFIT_AND_LOSS', 'TRIAL_BALANCE', 'CASH_FLOW_STATEMENT')),
    name                    VARCHAR(100) NOT NULL,
    is_default              BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, report_type, name)
);

CREATE TABLE IF NOT EXISTS fin_report_template_nodes (
    node_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    template_id             BIGINT NOT NULL REFERENCES fin_report_templates(template_id) ON DELETE CASCADE,
    company_id              BIGINT NOT NULL,
    parent_node_id          BIGINT REFERENCES fin_report_template_nodes(node_id),
    node_code               VARCHAR(30) NOT NULL,
    title                   VARCHAR(150) NOT NULL,
    node_type               VARCHAR(20) NOT NULL CHECK (node_type IN ('TITLE', 'ACCOUNT_GROUP', 'FORMULA', 'SUBTOTAL')),
    sort_order              INTEGER NOT NULL,
    indent_level            SMALLINT NOT NULL DEFAULT 0,
    invert_sign             BOOLEAN NOT NULL DEFAULT FALSE,
    formula_expression      VARCHAR(255),
    mapped_account_ids      BIGINT[] NOT NULL DEFAULT '{}'
);

-- ----------------------------------------------------------------------------
-- 2.7B Motor Tributario Paraguay 2026 (DNIT: Form. 120, IRE, IDU, RG 90, Tesakã)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_py_tax_declarations (
    declaration_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    form_code                   VARCHAR(30) NOT NULL
                                CHECK (form_code IN (
                                    'FORM_120_IVA',
                                    'FORM_500_IRE_GENERAL',
                                    'FORM_501_IRE_SIMPLE',
                                    'FORM_502_IRE_RESIMPLE',
                                    'FORM_525_IDU',
                                    'RG90_COMPROBANTES'
                                )),
    period_year                 SMALLINT NOT NULL,
    period_month                SMALLINT NOT NULL DEFAULT 0 CHECK (period_month BETWEEN 0 AND 12),
    ruc_emisor                  VARCHAR(30) NOT NULL,
    due_date                    DATE NOT NULL,
    status                      VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                                CHECK (status IN ('DRAFT', 'VALIDATED', 'FILED_LOCAL', 'RECTIFIED')),
    tax_base_10_lc              erp_amount NOT NULL DEFAULT 0,
    iva_debit_10_lc             erp_amount NOT NULL DEFAULT 0,
    tax_base_5_lc               erp_amount NOT NULL DEFAULT 0,
    iva_debit_5_lc              erp_amount NOT NULL DEFAULT 0,
    exempt_sales_lc             erp_amount NOT NULL DEFAULT 0,
    iva_credit_10_lc            erp_amount NOT NULL DEFAULT 0,
    iva_credit_5_lc             erp_amount NOT NULL DEFAULT 0,
    wht_suffered_lc             erp_amount NOT NULL DEFAULT 0,
    prior_credit_carryforward_lc erp_amount NOT NULL DEFAULT 0,
    tax_payable_lc              erp_amount NOT NULL DEFAULT 0,
    credit_carryforward_lc      erp_amount NOT NULL DEFAULT 0,
    payload_json                JSONB NOT NULL DEFAULT '{}'::JSONB,
    checksum_sha256             VARCHAR(64) NOT NULL,
    journal_entry_id            BIGINT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, form_code, period_year, period_month)
);

CREATE INDEX IF NOT EXISTS idx_py_tax_decl_lookup
    ON fin_py_tax_declarations (company_id, form_code, period_year DESC, period_month DESC);

CREATE TABLE IF NOT EXISTS fin_py_wht_certificates (
    wht_cert_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    direction                   VARCHAR(15) NOT NULL CHECK (direction IN ('EMITIDA', 'SUFRIDA')),
    certificate_number          VARCHAR(40) NOT NULL,
    timbrado_number             VARCHAR(20),
    issue_date                  DATE NOT NULL,
    bp_id                       BIGINT,
    bp_tax_id                   VARCHAR(30) NOT NULL,
    bp_name                     VARCHAR(200) NOT NULL,
    tax_type                    VARCHAR(15) NOT NULL CHECK (tax_type IN ('IVA', 'IRE', 'IDU', 'INR')),
    wht_code                    VARCHAR(30) NOT NULL,
    invoice_ref                 VARCHAR(80),
    base_amount_lc              erp_amount NOT NULL CHECK (base_amount_lc >= 0),
    rate_pct                    erp_percent NOT NULL,
    retained_amount_lc          erp_amount NOT NULL CHECK (retained_amount_lc >= 0),
    currency_code               erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate               erp_rate NOT NULL DEFAULT 1,
    source_obj_type             INTEGER,
    source_doc_entry            BIGINT,
    journal_entry_id            BIGINT,
    status                      VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
    remarks                     VARCHAR(255),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, direction, certificate_number)
);

CREATE INDEX IF NOT EXISTS idx_py_wht_cert_date
    ON fin_py_wht_certificates (company_id, issue_date DESC, tax_type);

CREATE TABLE IF NOT EXISTS fin_py_rg90_ledger (
    rg90_id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    period_year                 SMALLINT NOT NULL,
    period_month                SMALLINT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
    book_type                   VARCHAR(15) NOT NULL CHECK (book_type IN ('VENTAS', 'COMPRAS', 'INGRESOS', 'EGRESOS')),
    source_type                 VARCHAR(25) NOT NULL DEFAULT 'MANUAL',
    source_doc_entry            BIGINT,
    id_type_code                VARCHAR(5) NOT NULL DEFAULT '11',
    counterparty_tax_id         VARCHAR(30) NOT NULL,
    counterparty_name           VARCHAR(200) NOT NULL,
    voucher_type_code           VARCHAR(5) NOT NULL DEFAULT '109',
    issue_date                  DATE NOT NULL,
    timbrado_number             VARCHAR(20) NOT NULL,
    voucher_number              VARCHAR(30) NOT NULL,
    gravado_10_lc               erp_amount NOT NULL DEFAULT 0,
    iva_10_lc                   erp_amount NOT NULL DEFAULT 0,
    gravado_5_lc                erp_amount NOT NULL DEFAULT 0,
    iva_5_lc                    erp_amount NOT NULL DEFAULT 0,
    exento_lc                   erp_amount NOT NULL DEFAULT 0,
    total_lc                    erp_amount NOT NULL DEFAULT 0,
    sale_condition              VARCHAR(15) NOT NULL DEFAULT 'CONTADO' CHECK (sale_condition IN ('CONTADO', 'CREDITO')),
    imputa_iva                  BOOLEAN NOT NULL DEFAULT TRUE,
    imputa_ire                  BOOLEAN NOT NULL DEFAULT TRUE,
    imputa_irp                  BOOLEAN NOT NULL DEFAULT FALSE,
    cdc_44                      VARCHAR(44),
    status                      VARCHAR(15) NOT NULL DEFAULT 'VALIDATED' CHECK (status IN ('VALIDATED', 'ANULADO')),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
);

CREATE INDEX IF NOT EXISTS idx_py_rg90_period
    ON fin_py_rg90_ledger (company_id, period_year, period_month, book_type);

-- ----------------------------------------------------------------------------
-- 2.8 Flujo Comercial O2C 5 Pasos Demo Day Paraguay conectado al Motor Contable (S03)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS demo_items (
    item_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id            BIGINT NOT NULL,
    item_code             erp_code NOT NULL,
    name                  VARCHAR(200) NOT NULL,
    unit_measure          VARCHAR(20) NOT NULL DEFAULT 'UN',
    unit_price_pyg        erp_amount NOT NULL DEFAULT 0,
    unit_price_usd        erp_amount NOT NULL DEFAULT 0,
    qty_on_hand           erp_qty NOT NULL DEFAULT 0,
    qty_committed         erp_qty NOT NULL DEFAULT 0,
    avg_cost_pyg          erp_amount NOT NULL DEFAULT 0,
    tax_rate_pct          NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
    revenue_account_code  erp_code NOT NULL DEFAULT '4.1.01.001',
    tax_code              erp_code NOT NULL DEFAULT 'IVA10',
    dim1_code             erp_code,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, item_code)
);

ALTER TABLE demo_items ADD COLUMN IF NOT EXISTS qty_on_hand erp_qty NOT NULL DEFAULT 0;
ALTER TABLE demo_items ADD COLUMN IF NOT EXISTS qty_committed erp_qty NOT NULL DEFAULT 0;
ALTER TABLE demo_items ADD COLUMN IF NOT EXISTS avg_cost_pyg erp_amount NOT NULL DEFAULT 0;
ALTER TABLE demo_items ADD COLUMN IF NOT EXISTS tax_rate_pct NUMERIC(5, 2) NOT NULL DEFAULT 10.00;

CREATE TABLE IF NOT EXISTS demo_sales_invoices (
    invoice_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id        BIGINT NOT NULL,
    invoice_number    VARCHAR(60) NOT NULL,
    posting_date      DATE NOT NULL,
    due_date          DATE NOT NULL,
    bp_id             BIGINT NOT NULL,
    bp_code           erp_code NOT NULL,
    bp_name           VARCHAR(200) NOT NULL,
    bp_tax_id         VARCHAR(40),
    currency_code     erp_currency NOT NULL,
    exchange_rate     erp_rate NOT NULL DEFAULT 1.000000,
    subtotal_fc       erp_amount NOT NULL DEFAULT 0,
    tax_fc            erp_amount NOT NULL DEFAULT 0,
    total_fc          erp_amount NOT NULL DEFAULT 0,
    subtotal_lc       erp_amount NOT NULL DEFAULT 0,
    tax_lc            erp_amount NOT NULL DEFAULT 0,
    total_lc          erp_amount NOT NULL DEFAULT 0,
    total_sc          erp_amount NOT NULL DEFAULT 0,
    journal_trans_id  BIGINT,
    journal_number    INTEGER,
    status            VARCHAR(20) NOT NULL DEFAULT 'POSTED',
    remarks           VARCHAR(254),
    lines_json        JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS demo_o2c_flows (
    flow_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id           BIGINT NOT NULL,
    flow_code            VARCHAR(40) NOT NULL,
    bp_id                BIGINT NOT NULL,
    bp_code              erp_code NOT NULL,
    bp_name              VARCHAR(200) NOT NULL,
    bp_doc_type          VARCHAR(10) NOT NULL DEFAULT 'RUC',
    bp_tax_id            VARCHAR(40) NOT NULL,
    currency_code        erp_currency NOT NULL,
    exchange_rate        erp_rate NOT NULL DEFAULT 7550,
    current_stage        VARCHAR(20) NOT NULL DEFAULT 'QUOTATION'
                         CHECK (current_stage IN ('QUOTATION', 'ORDER', 'DELIVERY', 'INVOICE', 'PAID')),
    quotation_number     VARCHAR(60),
    quotation_date       DATE,
    order_number         VARCHAR(60),
    order_date           DATE,
    delivery_number      VARCHAR(60),
    delivery_date        DATE,
    delivery_je_trans_id BIGINT,
    invoice_number       VARCHAR(60),
    invoice_date         DATE,
    invoice_id           BIGINT,
    invoice_je_trans_id  BIGINT,
    timbrado_number      VARCHAR(20),
    cdc_44               VARCHAR(44),
    qr_payload           TEXT,
    xml_de               TEXT,
    fiscal_mode          VARCHAR(25) DEFAULT 'DEMO_SIMULATED',
    fiscal_status        VARCHAR(25) DEFAULT 'PENDING',
    payment_number       VARCHAR(60),
    payment_date         DATE,
    payment_method       VARCHAR(40),
    payment_account_code erp_code,
    payment_je_trans_id  BIGINT,
    paid_amount_lc       erp_amount NOT NULL DEFAULT 0,
    paid_amount_fc       erp_amount NOT NULL DEFAULT 0,
    gravado_10_lc        erp_amount NOT NULL DEFAULT 0,
    iva_10_lc            erp_amount NOT NULL DEFAULT 0,
    gravado_5_lc         erp_amount NOT NULL DEFAULT 0,
    iva_5_lc             erp_amount NOT NULL DEFAULT 0,
    exento_lc            erp_amount NOT NULL DEFAULT 0,
    total_lc             erp_amount NOT NULL DEFAULT 0,
    total_fc             erp_amount NOT NULL DEFAULT 0,
    total_sc             erp_amount NOT NULL DEFAULT 0,
    cogs_total_lc        erp_amount NOT NULL DEFAULT 0,
    lines_json           JSONB NOT NULL DEFAULT '[]'::jsonb,
    remarks              VARCHAR(254),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, flow_code)
);

CREATE TABLE IF NOT EXISTS demo_outbox_events (
    event_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id    BIGINT NOT NULL,
    flow_id       BIGINT NOT NULL,
    topic         VARCHAR(80) NOT NULL,
    target_role   VARCHAR(40) NOT NULL,
    kanban_column VARCHAR(25) NOT NULL,
    payload_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    status        VARCHAR(20) NOT NULL DEFAULT 'DELIVERED',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS demo_ws_kanban_cards (
    card_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id     BIGINT NOT NULL,
    flow_id        BIGINT NOT NULL,
    flow_code      VARCHAR(40) NOT NULL,
    title          VARCHAR(220) NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    assigned_role  VARCHAR(40) NOT NULL,
    kanban_column  VARCHAR(25) NOT NULL,
    stage          VARCHAR(20) NOT NULL,
    reference_doc  VARCHAR(80) NOT NULL,
    amount_display VARCHAR(80) NOT NULL,
    checklist_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, flow_id)
);

-- ----------------------------------------------------------------------------
-- 3. Row-Level Security (FORCE RLS) por company_id
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'adm_companies',
    'adm_company_settings',
    'adm_branches',
    'adm_users',
    'sec_user_permissions',
    'adm_posting_periods',
    'adm_exchange_rates',
    'adm_tax_codes',
    'bp_master',
    'fin_open_commitments',
    'fin_account_segments',
    'fin_account_segment_values',
    'fin_chart_of_accounts',
    'fin_journal_entries',
    'fin_journal_entry_lines',
    'fin_journal_voucher_batches',
    'fin_journal_voucher_entries',
    'fin_posting_templates',
    'fin_posting_template_lines',
    'fin_recurring_postings',
    'fin_internal_reconciliations',
    'fin_internal_reconciliation_lines',
    'fin_cost_dimensions',
    'fin_cost_centers',
    'fin_distribution_rules',
    'fin_distribution_rule_factors',
    'fin_budget_scenarios',
    'fin_budget_distribution_methods',
    'fin_budgets',
    'fin_budget_monthly_lines',
    'fa_depreciation_areas',
    'fa_depreciation_types',
    'fa_account_determinations',
    'fa_asset_classes',
    'fa_asset_class_areas',
    'fa_assets',
    'fa_asset_fiscal_values',
    'fa_transactions',
    'fa_transaction_lines',
    'fa_depreciation_runs',
    'fin_report_templates',
    'fin_report_template_nodes',
    'fin_py_tax_declarations',
    'fin_py_wht_certificates',
    'fin_py_rg90_ledger',
    'demo_items',
    'demo_sales_invoices',
    'demo_o2c_flows',
    'demo_outbox_events',
    'demo_ws_kanban_cards'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod02_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod02_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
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
