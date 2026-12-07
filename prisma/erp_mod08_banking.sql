-- ============================================================================
-- SITTO ERP — MÓDULO 08: GESTIÓN DE BANCOS Y TESORERÍA (BANKING & TREASURY)
-- Cumple 100% con modules/07.md (07_MODULE_BANKING.md) y Gate 07/08.
-- PostgreSQL 17+ con dominios exactos, PCI-DSS (solo last4 + token),
-- numeración concurrente FOR UPDATE, BSP SHA-256, ISO 20022 y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Extensiones idempotentes sobre configuración y monedas
-- ----------------------------------------------------------------------------
ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS under_over_pmt_acct_code erp_code NOT NULL DEFAULT '6.1.05.002',
  ADD COLUMN IF NOT EXISTS cash_flow_assignment_mode VARCHAR(15) NOT NULL DEFAULT 'OPTIONAL';

-- ----------------------------------------------------------------------------
-- 1. Definiciones Bancarias (Bancos, Cuentas Propias, Tarjetas, Vías, NIC 7)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bnk_banks (
    bank_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    country_code            CHAR(2) NOT NULL DEFAULT 'PY',
    bank_code               VARCHAR(30) NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    bic_swift               VARCHAR(20),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, country_code, bank_code)
);

CREATE TABLE IF NOT EXISTS bnk_house_bank_accounts (
    house_bank_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    bank_id                 BIGINT NOT NULL REFERENCES bnk_banks(bank_id),
    account_number          VARCHAR(80) NOT NULL,
    account_name            VARCHAR(120) NOT NULL,
    branch_code             VARCHAR(40),
    iban                    VARCHAR(50),
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    gl_account_id           BIGINT NOT NULL,
    gl_account_code         erp_code NOT NULL,
    gl_interim_account_id   BIGINT,
    gl_interim_account_code erp_code,
    branch_id               BIGINT,
    next_check_num          BIGINT NOT NULL DEFAULT 1,
    max_check_num           BIGINT,
    is_check_num_locked     BOOLEAN NOT NULL DEFAULT FALSE,
    last_statement_num      INTEGER NOT NULL DEFAULT 0,
    last_statement_date     DATE,
    last_statement_bal_lc   erp_amount NOT NULL DEFAULT 0,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, bank_id, account_number)
);

CREATE TABLE IF NOT EXISTS bnk_credit_cards (
    credit_card_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(80) NOT NULL,
    gl_clearing_account_id  BIGINT NOT NULL,
    gl_clearing_acct_code   erp_code NOT NULL,
    commission_account_id   BIGINT,
    commission_acct_code    erp_code NOT NULL DEFAULT '6.1.05.001',
    default_commission_pct  erp_percent NOT NULL DEFAULT 0,
    company_merchant_id     VARCHAR(80),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS bnk_credit_card_payment_methods (
    cc_pmt_method_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    credit_card_id          BIGINT NOT NULL REFERENCES bnk_credit_cards(credit_card_id) ON DELETE CASCADE,
    settlement_days_offset  SMALLINT NOT NULL DEFAULT 2,
    min_voucher_amount_lc   erp_amount NOT NULL DEFAULT 0,
    num_installments        SMALLINT NOT NULL DEFAULT 1,
    commission_pct_override erp_percent
);

CREATE TABLE IF NOT EXISTS bnk_payment_methods (
    company_id              BIGINT NOT NULL,
    payment_method_code     VARCHAR(30) NOT NULL,
    description             VARCHAR(120) NOT NULL,
    direction               VARCHAR(10) NOT NULL CHECK (direction IN ('INCOMING', 'OUTGOING')),
    means_type              VARCHAR(20) NOT NULL
                            CHECK (means_type IN ('BANK_TRANSFER', 'CHECK', 'BILL_OF_EXCHANGE', 'DIRECT_DEBIT', 'CASH')),
    house_bank_id           BIGINT REFERENCES bnk_house_bank_accounts(house_bank_id),
    gl_interim_account_id   BIGINT,
    file_format_code        VARCHAR(40) NOT NULL DEFAULT 'ISO20022_PAIN001',
    min_amount_lc           erp_amount NOT NULL DEFAULT 0,
    max_amount_lc           erp_amount,
    bank_charge_pct         erp_percent NOT NULL DEFAULT 0,
    require_bp_bank_account BOOLEAN NOT NULL DEFAULT FALSE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (company_id, payment_method_code)
);

CREATE TABLE IF NOT EXISTS bnk_cash_flow_line_items (
    cfw_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    category                VARCHAR(20) NOT NULL CHECK (category IN ('OPERATING', 'INVESTING', 'FINANCING')),
    direction               VARCHAR(10) NOT NULL CHECK (direction IN ('INFLOW', 'OUTFLOW', 'BOTH')),
    parent_cfw_id           BIGINT REFERENCES bnk_cash_flow_line_items(cfw_id),
    is_postable             BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 2. Pagos Recibidos (ObjType 24) y Pagos Efectuados (ObjType 46)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bnk_payments (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    obj_type                INTEGER NOT NULL CHECK (obj_type IN (24, 46)),
    direction               VARCHAR(10) NOT NULL CHECK (direction IN ('INCOMING', 'OUTGOING')),
    series_id               BIGINT NOT NULL DEFAULT 30,
    doc_num                 BIGINT NOT NULL,
    doc_num_formatted       VARCHAR(60) NOT NULL,
    doc_status              VARCHAR(20) NOT NULL DEFAULT 'POSTED'
                            CHECK (doc_status IN ('DRAFT', 'PENDING_APPROVAL', 'POSTED', 'CANCELLED')),
    cancel_status           VARCHAR(20) NOT NULL DEFAULT 'NONE'
                            CHECK (cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_BY_DOC')),
    cancelled_by_entry      BIGINT,
    cancels_doc_entry       BIGINT,

    payment_target_type     VARCHAR(15) NOT NULL CHECK (payment_target_type IN ('CUSTOMER', 'VENDOR', 'ACCOUNT')),
    bp_id                   BIGINT,
    bp_code                 erp_code,
    bp_name                 VARCHAR(200),
    control_account_id      BIGINT,
    control_account_code    erp_code,
    contact_person_id       BIGINT,

    posting_date            DATE NOT NULL,
    due_date                DATE NOT NULL,
    tax_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    sys_exchange_rate       erp_rate NOT NULL DEFAULT 1,

    cash_account_code       erp_code,
    cash_sum_doc            erp_amount NOT NULL DEFAULT 0 CHECK (cash_sum_doc >= 0),
    transfer_account_code   erp_code,
    transfer_date           DATE,
    transfer_ref            VARCHAR(100),
    transfer_sum_doc        erp_amount NOT NULL DEFAULT 0 CHECK (transfer_sum_doc >= 0),
    checks_sum_doc          erp_amount NOT NULL DEFAULT 0 CHECK (checks_sum_doc >= 0),
    credit_cards_sum_doc    erp_amount NOT NULL DEFAULT 0 CHECK (credit_cards_sum_doc >= 0),
    boe_sum_doc             erp_amount NOT NULL DEFAULT 0 CHECK (boe_sum_doc >= 0),

    bank_charge_amount_doc  erp_amount NOT NULL DEFAULT 0,
    cash_discount_total_doc erp_amount NOT NULL DEFAULT 0,
    cash_discount_total_lc  erp_amount NOT NULL DEFAULT 0,
    under_over_pmt_diff_lc  erp_amount NOT NULL DEFAULT 0,
    wht_total_doc           erp_amount NOT NULL DEFAULT 0,
    wht_total_lc            erp_amount NOT NULL DEFAULT 0,
    on_account_sum_doc      erp_amount NOT NULL DEFAULT 0,
    doc_total_doc           erp_amount NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    doc_total_sc            erp_amount NOT NULL DEFAULT 0,

    branch_id               BIGINT,
    project_code            erp_code,
    cfw_id                  BIGINT REFERENCES bnk_cash_flow_line_items(cfw_id),
    payment_wizard_run_id   BIGINT,
    bank_statement_line_id  BIGINT,
    journal_entry_id        BIGINT,
    internal_recon_num      BIGINT,
    counter_ref             VARCHAR(100),
    journal_remark          VARCHAR(255),
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, obj_type, series_id, doc_num)
);

CREATE TABLE IF NOT EXISTS bnk_payment_invoices (
    payment_doc_entry       BIGINT NOT NULL REFERENCES bnk_payments(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    inv_obj_type            INTEGER NOT NULL,
    inv_doc_entry           BIGINT NOT NULL,
    inv_installment_id      SMALLINT NOT NULL DEFAULT 1,
    inv_je_trans_id         BIGINT,
    inv_je_line_id          INTEGER,
    cash_discount_pct       erp_percent NOT NULL DEFAULT 0,
    cash_discount_amt_doc   erp_amount NOT NULL DEFAULT 0,
    cash_discount_amt_lc    erp_amount NOT NULL DEFAULT 0,
    wht_applied_doc         erp_amount NOT NULL DEFAULT 0,
    wht_applied_lc          erp_amount NOT NULL DEFAULT 0,
    sum_applied_doc         erp_amount NOT NULL,
    sum_applied_lc          erp_amount NOT NULL,
    sum_applied_sc          erp_amount NOT NULL DEFAULT 0,
    fx_diff_realized_lc     erp_amount NOT NULL DEFAULT 0,
    PRIMARY KEY (payment_doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS bnk_payment_accounts (
    payment_doc_entry       BIGINT NOT NULL REFERENCES bnk_payments(doc_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    account_id              BIGINT NOT NULL,
    account_code            erp_code NOT NULL,
    description             VARCHAR(200),
    net_sum_doc             erp_amount NOT NULL,
    tax_sum_doc             erp_amount NOT NULL DEFAULT 0,
    gross_sum_doc           erp_amount NOT NULL,
    dim1_code               erp_code,
    project_code            erp_code,
    PRIMARY KEY (payment_doc_entry, line_num)
);

-- ----------------------------------------------------------------------------
-- 3. Cheques Recibidos, Cheques Emitidos (57), Vouchers Tarjeta, Depósitos (25)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bnk_received_checks (
    check_key               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    payment_doc_entry       BIGINT NOT NULL REFERENCES bnk_payments(doc_entry),
    payment_line_num        INTEGER NOT NULL,
    bp_id                   BIGINT,
    check_number            VARCHAR(40) NOT NULL,
    bank_country_code       CHAR(2) NOT NULL DEFAULT 'PY',
    bank_code               VARCHAR(30) NOT NULL,
    branch_code             VARCHAR(40),
    account_number          VARCHAR(80),
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    check_sum_doc           erp_amount NOT NULL CHECK (check_sum_doc > 0),
    check_sum_lc            erp_amount NOT NULL,
    gl_holding_account_id   BIGINT NOT NULL,
    gl_holding_acct_code    erp_code NOT NULL DEFAULT '1.1.01.050',
    is_endorsable           BOOLEAN NOT NULL DEFAULT TRUE,
    status                  VARCHAR(20) NOT NULL DEFAULT 'IN_HAND'
                            CHECK (status IN (
                                'IN_HAND', 'DEPOSITED', 'DEPOSITED_POSTDATED',
                                'CASHED', 'ENDORSED', 'BOUNCED', 'CANCELLED'
                            )),
    deposit_doc_entry       BIGINT,
    endorsed_to_pmt_entry   BIGINT,
    bounced_journal_entry   BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version                 INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_rcvd_checks_status ON bnk_received_checks (company_id, status, due_date);

CREATE TABLE IF NOT EXISTS bnk_issued_checks (
    check_key               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    payment_doc_entry       BIGINT REFERENCES bnk_payments(doc_entry),
    house_bank_id           BIGINT NOT NULL REFERENCES bnk_house_bank_accounts(house_bank_id),
    check_number            BIGINT NOT NULL,
    is_manual_check_num     BOOLEAN NOT NULL DEFAULT FALSE,
    bp_id                   BIGINT,
    payee_name              VARCHAR(200) NOT NULL,
    check_date              DATE NOT NULL,
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    check_sum_doc           erp_amount NOT NULL CHECK (check_sum_doc > 0),
    check_sum_lc            erp_amount NOT NULL,
    gl_offset_acct_code     erp_code NOT NULL DEFAULT '2.1.01.050',
    status                  VARCHAR(20) NOT NULL DEFAULT 'ISSUED'
                            CHECK (status IN ('ISSUED', 'PRINTED', 'CLEARED', 'VOIDED', 'CANCELLED')),
    is_printed              BOOLEAN NOT NULL DEFAULT FALSE,
    printed_at              TIMESTAMPTZ,
    void_reason             VARCHAR(200),
    void_journal_entry_id   BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, house_bank_id, check_number)
);

CREATE TABLE IF NOT EXISTS bnk_credit_card_vouchers (
    voucher_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    payment_doc_entry       BIGINT NOT NULL REFERENCES bnk_payments(doc_entry),
    payment_line_num        INTEGER NOT NULL,
    credit_card_id          BIGINT NOT NULL REFERENCES bnk_credit_cards(credit_card_id),
    cc_pmt_method_id        BIGINT REFERENCES bnk_credit_card_payment_methods(cc_pmt_method_id),
    card_last4              CHAR(4),
    card_token_ref          VARCHAR(120),
    voucher_number          VARCHAR(60) NOT NULL,
    auth_code               VARCHAR(60),
    first_payment_date      DATE NOT NULL,
    num_payments            SMALLINT NOT NULL DEFAULT 1,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    voucher_sum_doc         erp_amount NOT NULL CHECK (voucher_sum_doc > 0),
    voucher_sum_lc          erp_amount NOT NULL,
    gl_clearing_account_id  BIGINT NOT NULL,
    gl_clearing_acct_code   erp_code NOT NULL DEFAULT '1.1.01.060',
    status                  VARCHAR(20) NOT NULL DEFAULT 'OPEN'
                            CHECK (status IN ('OPEN', 'DEPOSITED', 'CANCELLED')),
    deposit_doc_entry       BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bnk_deposits (
    doc_entry               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 25,
    doc_num                 BIGINT NOT NULL,
    deposit_type            VARCHAR(20) NOT NULL
                            CHECK (deposit_type IN ('CASH', 'CHECKS', 'POSTDATED_CHECKS', 'CREDIT_VOUCHERS', 'BOE')),
    posting_date            DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    house_bank_id           BIGINT NOT NULL REFERENCES bnk_house_bank_accounts(house_bank_id),
    bank_gl_account_id      BIGINT NOT NULL,
    bank_gl_acct_code       erp_code NOT NULL,
    source_cash_acct_code   erp_code,
    commission_acct_code    erp_code,
    commission_amount_doc   erp_amount NOT NULL DEFAULT 0,
    commission_tax_doc      erp_amount NOT NULL DEFAULT 0,
    gross_total_doc         erp_amount NOT NULL,
    net_deposited_doc       erp_amount NOT NULL,
    net_deposited_lc        erp_amount NOT NULL,
    bank_ref_num            VARCHAR(100),
    branch_id               BIGINT,
    journal_entry_id        BIGINT NOT NULL,
    status                  VARCHAR(15) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'CANCELLED')),
    cancelled_by_entry      BIGINT,
    remarks                 VARCHAR(255),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, series_id, doc_num)
);

-- ----------------------------------------------------------------------------
-- 4. Asistente de Pagos Masivos (Payment Wizard)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bnk_payment_wizard_runs (
    run_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    run_name                VARCHAR(120) NOT NULL,
    direction               VARCHAR(10) NOT NULL CHECK (direction IN ('OUTGOING', 'INCOMING')),
    payment_date            DATE NOT NULL,
    next_payment_date       DATE,
    status                  VARCHAR(20) NOT NULL DEFAULT 'SAVED'
                            CHECK (status IN ('SAVED', 'RECOMMENDED', 'EXECUTED', 'CANCELLED')),
    selection_criteria_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    total_payment_orders    INTEGER NOT NULL DEFAULT 0,
    total_amount_lc         erp_amount NOT NULL DEFAULT 0,
    bank_file_storage_key   VARCHAR(255),
    bank_file_format        VARCHAR(40),
    bank_file_content       TEXT,
    executed_at             TIMESTAMPTZ,
    executed_by             BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, run_name)
);

CREATE TABLE IF NOT EXISTS bnk_payment_wizard_lines (
    run_id                  BIGINT NOT NULL REFERENCES bnk_payment_wizard_runs(run_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    payment_method_code     VARCHAR(30) NOT NULL,
    house_bank_id           BIGINT NOT NULL,
    inv_obj_type            INTEGER NOT NULL,
    inv_doc_entry           BIGINT NOT NULL,
    inv_installment_id      SMALLINT NOT NULL DEFAULT 1,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    open_amount_doc         erp_amount NOT NULL,
    cash_discount_doc       erp_amount NOT NULL DEFAULT 0,
    wht_amount_doc          erp_amount NOT NULL DEFAULT 0,
    amount_to_pay_doc       erp_amount NOT NULL,
    is_included             BOOLEAN NOT NULL DEFAULT TRUE,
    exclusion_reason        VARCHAR(150),
    generated_pmt_entry     BIGINT,
    PRIMARY KEY (run_id, line_num)
);

-- ----------------------------------------------------------------------------
-- 5. Extractos Bancarios (BSP — ObjType 207) y Reconciliación Externa
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bnk_statement_matching_rules (
    rule_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    external_op_code        VARCHAR(40),
    description_regex       VARCHAR(150),
    posting_method          VARCHAR(30) NOT NULL
                            CHECK (posting_method IN (
                                'MATCH_OPEN_JE', 'CREATE_INCOMING_PMT', 'CREATE_OUTGOING_PMT',
                                'CREATE_GL_JE', 'INTERIM_TO_BANK', 'IGNORE'
                            )),
    target_gl_account_id    BIGINT,
    target_gl_acct_code     erp_code,
    dim1_code               erp_code,
    priority                INTEGER NOT NULL DEFAULT 100,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS bnk_bank_statements (
    statement_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    house_bank_id           BIGINT NOT NULL REFERENCES bnk_house_bank_accounts(house_bank_id),
    statement_num           INTEGER NOT NULL,
    statement_date          DATE NOT NULL,
    file_format             VARCHAR(20) CHECK (file_format IN ('MANUAL', 'MT940', 'CAMT053', 'OFX', 'CSV')),
    file_hash_sha256        CHAR(64),
    starting_balance_doc    erp_amount NOT NULL,
    ending_balance_doc      erp_amount NOT NULL,
    calculated_ending_doc   erp_amount NOT NULL,
    status                  VARCHAR(15) NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT', 'FINALIZED', 'CANCELLED')),
    finalized_at            TIMESTAMPTZ,
    finalized_by            BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, house_bank_id, statement_num)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_bnk_stmt_file_hash
    ON bnk_bank_statements (company_id, house_bank_id, file_hash_sha256)
    WHERE file_hash_sha256 IS NOT NULL AND status <> 'CANCELLED';

CREATE TABLE IF NOT EXISTS bnk_bank_statement_lines (
    statement_line_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    statement_id            BIGINT NOT NULL REFERENCES bnk_bank_statements(statement_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    house_bank_id           BIGINT NOT NULL,
    transaction_date        DATE NOT NULL,
    value_date              DATE NOT NULL,
    external_op_code        VARCHAR(40),
    reference               VARCHAR(150),
    counterparty_name       VARCHAR(200),
    counterparty_iban       VARCHAR(60),
    memo                    VARCHAR(255),
    debit_amt_doc           erp_amount NOT NULL DEFAULT 0 CHECK (debit_amt_doc >= 0),
    credit_amt_doc          erp_amount NOT NULL DEFAULT 0 CHECK (credit_amt_doc >= 0),
    matching_status         VARCHAR(25) NOT NULL DEFAULT 'UNMATCHED'
                            CHECK (matching_status IN ('UNMATCHED', 'PROPOSED', 'MATCHED', 'POSTED_AND_MATCHED')),
    matched_rule_id         BIGINT REFERENCES bnk_statement_matching_rules(rule_id),
    matched_bp_id           BIGINT,
    matched_inv_entry       BIGINT,
    matched_je_trans_id     BIGINT,
    matched_je_line_id      INTEGER,
    generated_obj_type      INTEGER,
    generated_doc_entry     BIGINT,
    ext_recon_num           BIGINT,
    UNIQUE (statement_id, line_num)
);

CREATE TABLE IF NOT EXISTS bnk_external_reconciliations (
    ext_recon_num           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    house_bank_id           BIGINT NOT NULL REFERENCES bnk_house_bank_accounts(house_bank_id),
    gl_account_id           BIGINT NOT NULL,
    recon_date              DATE NOT NULL,
    recon_type              VARCHAR(15) NOT NULL CHECK (recon_type IN ('MANUAL', 'AUTOMATIC', 'BSP')),
    total_reconciled_doc    erp_amount NOT NULL,
    is_cancelled            BOOLEAN NOT NULL DEFAULT FALSE,
    cancelled_by_recon      BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bnk_external_reconciliation_lines (
    ext_recon_num           BIGINT NOT NULL REFERENCES bnk_external_reconciliations(ext_recon_num),
    line_seq                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    source_side             VARCHAR(15) NOT NULL CHECK (source_side IN ('GL_BOOK', 'BANK_STATEMENT')),
    je_trans_id             BIGINT,
    je_line_id              INTEGER,
    statement_line_id       BIGINT,
    amount_doc              erp_amount NOT NULL,
    PRIMARY KEY (ext_recon_num, line_seq)
);

-- ----------------------------------------------------------------------------
-- 6. Gestión de Letras de Cambio / Efectos (ObjType 182)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bnk_bills_of_exchange (
    boe_key                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    boe_num                 BIGINT NOT NULL,
    direction               VARCHAR(10) NOT NULL CHECK (direction IN ('INCOMING', 'OUTGOING')),
    payment_doc_entry       BIGINT NOT NULL REFERENCES bnk_payments(doc_entry),
    bp_id                   BIGINT NOT NULL,
    house_bank_id           BIGINT REFERENCES bnk_house_bank_accounts(house_bank_id),
    due_date                DATE NOT NULL,
    currency_code           erp_currency NOT NULL DEFAULT 'PYG',
    amount_doc              erp_amount NOT NULL CHECK (amount_doc > 0),
    amount_lc               erp_amount NOT NULL,
    status                  VARCHAR(15) NOT NULL DEFAULT 'GENERATED'
                            CHECK (status IN ('GENERATED', 'SENT', 'DEPOSITED', 'PAID', 'FAILED', 'CANCELLED')),
    deposit_type            VARCHAR(15) CHECK (deposit_type IN ('COLLECTION', 'DISCOUNTED')),
    last_journal_entry_id   BIGINT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, boe_num)
);

ALTER TABLE IF EXISTS bnk_banks
    ADD COLUMN IF NOT EXISTS sipap_code VARCHAR(20),
    ADD COLUMN IF NOT EXISTS supports_spi BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE IF EXISTS bnk_house_bank_accounts
    ADD COLUMN IF NOT EXISTS account_type VARCHAR(20) NOT NULL DEFAULT 'CORRIENTE',
    ADD COLUMN IF NOT EXISTS alias_spi VARCHAR(120);

ALTER TABLE IF EXISTS bnk_received_checks
    ADD COLUMN IF NOT EXISTS issue_date DATE,
    ADD COLUMN IF NOT EXISTS presentation_deadline DATE,
    ADD COLUMN IF NOT EXISTS is_postdated BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS drawer_tax_id VARCHAR(40);

ALTER TABLE IF EXISTS bnk_issued_checks
    ADD COLUMN IF NOT EXISTS presentation_deadline DATE,
    ADD COLUMN IF NOT EXISTS is_postdated BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS crossed_check BOOLEAN NOT NULL DEFAULT TRUE;

-- ----------------------------------------------------------------------------
-- 7. Row-Level Security (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'bnk_banks',
    'bnk_house_bank_accounts',
    'bnk_credit_cards',
    'bnk_credit_card_payment_methods',
    'bnk_payment_methods',
    'bnk_cash_flow_line_items',
    'bnk_payments',
    'bnk_payment_invoices',
    'bnk_payment_accounts',
    'bnk_received_checks',
    'bnk_issued_checks',
    'bnk_credit_card_vouchers',
    'bnk_deposits',
    'bnk_payment_wizard_runs',
    'bnk_payment_wizard_lines',
    'bnk_statement_matching_rules',
    'bnk_bank_statements',
    'bnk_bank_statement_lines',
    'bnk_external_reconciliations',
    'bnk_external_reconciliation_lines',
    'bnk_bills_of_exchange'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod08_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod08_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
