-- ============================================================================
-- SITTO ERP — PUENTE DE COMPATIBILIDAD SINGLE-DB (SUPABASE)
-- Ejecutado entre `erp_mod01_administration.sql` y `erp_mod02_finance.sql`.
-- Agrega de forma idempotente columnas requeridas por Mod 02..18 en tablas
-- compartidas previamente creadas en versión base por Mod 01.
-- ============================================================================

ALTER TABLE IF EXISTS bp_master
  ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'LOCAL',
  ADD COLUMN IF NOT EXISTS balance_sc erp_amount NOT NULL DEFAULT 0;

ALTER TABLE IF EXISTS fin_chart_of_accounts
  ADD COLUMN IF NOT EXISTS format_code VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS external_code VARCHAR(50),
  ADD COLUMN IF NOT EXISTS name VARCHAR(150) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS foreign_name VARCHAR(150),
  ADD COLUMN IF NOT EXISTS drawer_code VARCHAR(25) NOT NULL DEFAULT 'ASSETS',
  ADD COLUMN IF NOT EXISTS account_type VARCHAR(15) NOT NULL DEFAULT 'OTHER',
  ADD COLUMN IF NOT EXISTS parent_account_id BIGINT,
  ADD COLUMN IF NOT EXISTS level_num SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_postable BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'LOCAL',
  ADD COLUMN IF NOT EXISTS control_bp_type VARCHAR(15),
  ADD COLUMN IF NOT EXISTS is_cash_account BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_cash_flow_relevant BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_indexed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_reval_currency BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_budget_relevant BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_confidential BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS allow_manual_posting BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_tax_account BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_tax_code_id BIGINT,
  ADD COLUMN IF NOT EXISTS is_fixed_asset_account BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_project_code erp_code,
  ADD COLUMN IF NOT EXISTS is_project_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_dim1_code erp_code,
  ADD COLUMN IF NOT EXISTS default_dim2_code erp_code,
  ADD COLUMN IF NOT EXISTS default_dim3_code erp_code,
  ADD COLUMN IF NOT EXISTS default_dim4_code erp_code,
  ADD COLUMN IF NOT EXISTS default_dim5_code erp_code,
  ADD COLUMN IF NOT EXISTS mandatory_dims SMALLINT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS active_from DATE,
  ADD COLUMN IF NOT EXISTS active_to DATE,
  ADD COLUMN IF NOT EXISTS is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS frozen_from DATE,
  ADD COLUMN IF NOT EXISTS frozen_to DATE,
  ADD COLUMN IF NOT EXISTS branch_id BIGINT,
  ADD COLUMN IF NOT EXISTS balance_sc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS balance_fc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS udf_values JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS created_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS fin_journal_entries
  ADD COLUMN IF NOT EXISTS trans_num BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS series_id BIGINT,
  ADD COLUMN IF NOT EXISTS ref2 VARCHAR(100),
  ADD COLUMN IF NOT EXISTS ref3 VARCHAR(100),
  ADD COLUMN IF NOT EXISTS project_code erp_code,
  ADD COLUMN IF NOT EXISTS branch_id BIGINT,
  ADD COLUMN IF NOT EXISTS is_adjusting_period BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS auto_storno BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storno_date DATE,
  ADD COLUMN IF NOT EXISTS is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storno_to_trans_id BIGINT,
  ADD COLUMN IF NOT EXISTS reversed_by_trans_id BIGINT,
  ADD COLUMN IF NOT EXISTS source_obj_type INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS source_doc_entry BIGINT,
  ADD COLUMN IF NOT EXISTS total_debit_sc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_credit_sc erp_amount NOT NULL DEFAULT 0;

ALTER TABLE IF EXISTS fin_journal_entry_lines
  ADD COLUMN IF NOT EXISTS line_id INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS line_memo VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS debit_sc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credit_sc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fc_currency VARCHAR(10),
  ADD COLUMN IF NOT EXISTS bal_due_debit_lc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bal_due_credit_lc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bal_due_debit_sc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bal_due_credit_sc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bal_due_debit_fc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bal_due_credit_fc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_code VARCHAR(20),
  ADD COLUMN IF NOT EXISTS dim1_code erp_code,
  ADD COLUMN IF NOT EXISTS dim2_code erp_code,
  ADD COLUMN IF NOT EXISTS dim3_code erp_code,
  ADD COLUMN IF NOT EXISTS dim4_code erp_code,
  ADD COLUMN IF NOT EXISTS dim5_code erp_code,
  ADD COLUMN IF NOT EXISTS project_code erp_code,
  ADD COLUMN IF NOT EXISTS branch_id BIGINT,
  ADD COLUMN IF NOT EXISTS due_date DATE;

ALTER TABLE IF EXISTS inv_warehouses
  ADD COLUMN IF NOT EXISTS is_drop_ship BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_nettable BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS enable_bin_locations BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bin_separator CHAR(1) NOT NULL DEFAULT '-',
  ADD COLUMN IF NOT EXISTS default_bin_id BIGINT,
  ADD COLUMN IF NOT EXISTS enforce_default_bin BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS enable_receiving_bins BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS auto_alloc_on_receipt VARCHAR(25) NOT NULL DEFAULT 'DEFAULT_BIN',
  ADD COLUMN IF NOT EXISTS auto_alloc_on_issue VARCHAR(30) NOT NULL DEFAULT 'BIN_CODE_ASC',
  ADD COLUMN IF NOT EXISTS gl_inventory_acct_code erp_code NOT NULL DEFAULT '1.1.04.001',
  ADD COLUMN IF NOT EXISTS gl_accounts_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS created_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE IF EXISTS inv_audit_log
  ADD COLUMN IF NOT EXISTS audit_id BIGINT GENERATED BY DEFAULT AS IDENTITY,
  ADD COLUMN IF NOT EXISTS doc_entry BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS doc_num BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS line_num INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS item_code erp_code NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS warehouse_code erp_code NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS unit_cost_lc erp_price NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS qty_after erp_qty NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS value_after_lc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS je_id BIGINT,
  ADD COLUMN IF NOT EXISTS gl_account_code erp_code NOT NULL DEFAULT '1.1.04.001',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'fin_journal_entry_lines'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'uq_fin_jel_trans_line_id'
       AND conrelid = 'fin_journal_entry_lines'::regclass
  ) THEN
    ALTER TABLE fin_journal_entry_lines
      ADD CONSTRAINT uq_fin_jel_trans_line_id UNIQUE (trans_id, line_id);
  END IF;
END $$;

-- Compatibilidad adm_companies y adm_users cuando sitto_erp_auth_gate.sql se ejecutó primero
ALTER TABLE IF EXISTS adm_companies
  ADD COLUMN IF NOT EXISTS trade_name VARCHAR(200),
  ADD COLUMN IF NOT EXISTS additional_tax_id VARCHAR(50),
  ADD COLUMN IF NOT EXISTS country_code CHAR(2) NOT NULL DEFAULT 'PY',
  ADD COLUMN IF NOT EXISTS localization_code VARCHAR(20) NOT NULL DEFAULT 'PY-SIFEN',
  ADD COLUMN IF NOT EXISTS language_code VARCHAR(10) NOT NULL DEFAULT 'es-ES',
  ADD COLUMN IF NOT EXISTS address_street VARCHAR(200),
  ADD COLUMN IF NOT EXISTS address_city VARCHAR(100),
  ADD COLUMN IF NOT EXISTS address_state VARCHAR(50),
  ADD COLUMN IF NOT EXISTS address_zip VARCHAR(30),
  ADD COLUMN IF NOT EXISTS phone VARCHAR(50),
  ADD COLUMN IF NOT EXISTS email VARCHAR(120),
  ADD COLUMN IF NOT EXISTS website VARCHAR(150),
  ADD COLUMN IF NOT EXISTS has_posted_transactions BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'adm_companies'
       AND column_name = 'tax_id'
       AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE adm_companies ALTER COLUMN tax_id DROP NOT NULL;
  END IF;
END $$;

ALTER TABLE IF EXISTS adm_users
  ADD COLUMN IF NOT EXISTS mobile_phone VARCHAR(50),
  ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS password_never_expires BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed_login_count SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS department_id BIGINT,
  ADD COLUMN IF NOT EXISTS manager_user_id BIGINT,
  ADD COLUMN IF NOT EXISTS linked_employee_id BIGINT,
  ADD COLUMN IF NOT EXISTS ui_template_id BIGINT,
  ADD COLUMN IF NOT EXISTS user_defaults_id BIGINT,
  ADD COLUMN IF NOT EXISTS max_discount_sales_pct erp_percent,
  ADD COLUMN IF NOT EXISTS max_discount_purch_pct erp_percent,
  ADD COLUMN IF NOT EXISTS max_cash_amt_lc erp_amount,
  ADD COLUMN IF NOT EXISTS language_override VARCHAR(10),
  ADD COLUMN IF NOT EXISTS created_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- Compatibilidad adm_erp_sessions cuando sitto_erp_auth_gate.sql creó session_id antes de erp_mod01_rbac_governance.sql
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'adm_erp_sessions' AND column_name = 'session_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'adm_erp_sessions' AND column_name = 'erp_session_id'
  ) THEN
    ALTER TABLE adm_erp_sessions RENAME COLUMN session_id TO erp_session_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'adm_erp_sessions' AND column_name = 'auth_method_used' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE adm_erp_sessions ALTER COLUMN auth_method_used DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'adm_erp_sessions' AND column_name = 'mfa_verified' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE adm_erp_sessions ALTER COLUMN mfa_verified DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'adm_erp_sessions' AND column_name = 'refresh_token_hash_sha256' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE adm_erp_sessions ALTER COLUMN refresh_token_hash_sha256 DROP NOT NULL;
  END IF;
END $$;

ALTER TABLE IF EXISTS adm_erp_sessions
  ADD COLUMN IF NOT EXISTS session_epoch INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS active_branch_id BIGINT,
  ADD COLUMN IF NOT EXISTS active_pos_register VARCHAR(40),
  ADD COLUMN IF NOT EXISTS mfa_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS token_hash TEXT,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE IF EXISTS adm_erp_sessions
  ALTER COLUMN ip_address TYPE TEXT USING ip_address::TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_adm_erp_sessions_token_hash
  ON adm_erp_sessions (token_hash)
  WHERE token_hash IS NOT NULL;

ALTER TABLE IF EXISTS adm_company_auth_policies
  ALTER COLUMN updated_by SET DEFAULT 0;
