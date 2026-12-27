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

-- =============================================================================
-- Compatibilidad integral de tablas compartidas entre erp_mod01 y mod02..18
-- =============================================================================

-- 1. fin_chart_of_accounts: Mod01 define account_name NOT NULL; Mod02..15 insertan name
ALTER TABLE IF EXISTS fin_chart_of_accounts
  ALTER COLUMN account_name SET DEFAULT '',
  ALTER COLUMN name SET DEFAULT '',
  ALTER COLUMN format_code SET DEFAULT '';

UPDATE fin_chart_of_accounts
   SET account_name = name
 WHERE (account_name IS NULL OR account_name = '') AND COALESCE(name, '') <> '';

UPDATE fin_chart_of_accounts
   SET name = account_name
 WHERE (name IS NULL OR name = '') AND COALESCE(account_name, '') <> '';

CREATE OR REPLACE FUNCTION trg_compat_fin_chart_of_accounts_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name IS DISTINCT FROM OLD.name AND NEW.account_name IS NOT DISTINCT FROM OLD.account_name THEN
      NEW.account_name := COALESCE(NEW.name, '');
    ELSIF NEW.account_name IS DISTINCT FROM OLD.account_name AND NEW.name IS NOT DISTINCT FROM OLD.name THEN
      NEW.name := COALESCE(NEW.account_name, '');
    END IF;
  END IF;

  IF COALESCE(NEW.name, '') = '' THEN
    NEW.name := COALESCE(NEW.account_name, '');
  END IF;
  IF COALESCE(NEW.account_name, '') = '' THEN
    NEW.account_name := COALESCE(NEW.name, '');
  END IF;
  IF COALESCE(NEW.format_code, '') = '' AND NEW.account_code IS NOT NULL THEN
    NEW.format_code := NEW.account_code::VARCHAR;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_fin_chart_of_accounts_sync ON fin_chart_of_accounts;
CREATE TRIGGER trg_compat_fin_chart_of_accounts_sync
  BEFORE INSERT OR UPDATE ON fin_chart_of_accounts
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_fin_chart_of_accounts_sync();

-- 2. adm_company_settings: columnas agregadas por erp_mod02_finance.sql + default updated_by
ALTER TABLE IF EXISTS adm_company_settings
  ALTER COLUMN updated_by SET DEFAULT 0,
  ADD COLUMN IF NOT EXISTS interbranch_clearing_acct_code VARCHAR(32) NOT NULL DEFAULT '1.1.05.001',
  ADD COLUMN IF NOT EXISTS budget_include_open_po BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS budget_include_open_grpo BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS exchange_gain_acct_code VARCHAR(32) NOT NULL DEFAULT '4.2.01.001',
  ADD COLUMN IF NOT EXISTS exchange_loss_acct_code VARCHAR(32) NOT NULL DEFAULT '6.2.01.001',
  ADD COLUMN IF NOT EXISTS conv_diff_gain_acct_code VARCHAR(32) NOT NULL DEFAULT '4.2.01.002',
  ADD COLUMN IF NOT EXISTS conv_diff_loss_acct_code VARCHAR(32) NOT NULL DEFAULT '6.2.01.002',
  ADD COLUMN IF NOT EXISTS retained_earnings_acct_code VARCHAR(32) NOT NULL DEFAULT '3.2.01.001',
  ADD COLUMN IF NOT EXISTS period_closing_acct_code VARCHAR(32) NOT NULL DEFAULT '3.2.02.001';

-- 3. fin_journal_entry_lines: Mod01 usa line_num (PK), Mod02 usa line_id (UNIQUE)
ALTER TABLE IF EXISTS fin_journal_entry_lines
  ALTER COLUMN line_num SET DEFAULT -1,
  ALTER COLUMN line_id SET DEFAULT -1,
  ALTER COLUMN short_name SET DEFAULT '';

CREATE OR REPLACE FUNCTION trg_compat_fin_je_lines_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.line_num IS NULL OR NEW.line_num < 0 THEN
    NEW.line_num := GREATEST(COALESCE(NEW.line_id, 0), 0);
  END IF;
  IF NEW.line_id IS NULL OR NEW.line_id < 0 THEN
    NEW.line_id := GREATEST(COALESCE(NEW.line_num, 0), 0);
  END IF;
  IF NEW.short_name IS NULL THEN
    NEW.short_name := '';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_fin_je_lines_sync ON fin_journal_entry_lines;
CREATE TRIGGER trg_compat_fin_je_lines_sync
  BEFORE INSERT ON fin_journal_entry_lines
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_fin_je_lines_sync();

-- 4. adm_posting_periods: defaults y autocompletado cuando se omiten subperiodos/fechas auxiliares
ALTER TABLE IF EXISTS adm_posting_periods
  ALTER COLUMN period_name SET DEFAULT '',
  ALTER COLUMN period_category SET DEFAULT 'STANDARD',
  ALTER COLUMN subperiod_type SET DEFAULT 'MONTH',
  ALTER COLUMN subperiod_num SET DEFAULT 1,
  ALTER COLUMN period_ind_id DROP NOT NULL,
  ALTER COLUMN due_date_from DROP NOT NULL,
  ALTER COLUMN due_date_to DROP NOT NULL,
  ALTER COLUMN tax_date_from DROP NOT NULL,
  ALTER COLUMN tax_date_to DROP NOT NULL,
  ALTER COLUMN created_by SET DEFAULT 0,
  ALTER COLUMN updated_by SET DEFAULT 0;

CREATE OR REPLACE FUNCTION trg_compat_adm_posting_periods_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF COALESCE(NEW.period_name, '') = '' THEN
    NEW.period_name := NEW.period_code;
  END IF;
  IF COALESCE(NEW.period_category, '') = '' THEN
    NEW.period_category := 'STANDARD';
  END IF;
  IF COALESCE(NEW.subperiod_type, '') = '' THEN
    NEW.subperiod_type := 'MONTH';
  END IF;
  NEW.subperiod_num := COALESCE(NEW.subperiod_num, 1);
  NEW.due_date_from := COALESCE(NEW.due_date_from, NEW.posting_date_from);
  NEW.due_date_to := COALESCE(NEW.due_date_to, NEW.posting_date_to);
  NEW.tax_date_from := COALESCE(NEW.tax_date_from, NEW.posting_date_from);
  NEW.tax_date_to := COALESCE(NEW.tax_date_to, NEW.posting_date_to);
  NEW.created_by := COALESCE(NEW.created_by, 0);
  NEW.updated_by := COALESCE(NEW.updated_by, 0);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_adm_posting_periods_defaults ON adm_posting_periods;
CREATE TRIGGER trg_compat_adm_posting_periods_defaults
  BEFORE INSERT ON adm_posting_periods
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_adm_posting_periods_defaults();

-- 5. adm_exchange_rates, adm_branches, adm_users, bp_master
ALTER TABLE IF EXISTS adm_exchange_rates
  ALTER COLUMN updated_by SET DEFAULT 0;

ALTER TABLE IF EXISTS adm_branches
  ALTER COLUMN created_by SET DEFAULT 0,
  ALTER COLUMN updated_by SET DEFAULT 0;

ALTER TABLE IF EXISTS adm_users
  ALTER COLUMN email SET DEFAULT '';

ALTER TABLE IF EXISTS bp_master
  ALTER COLUMN control_account_id DROP NOT NULL;

-- 6. Inventario: inv_warehouses, inv_item_warehouse_stock, inv_fifo_layers, inv_audit_log
ALTER TABLE IF EXISTS inv_warehouses
  ALTER COLUMN inventory_account_id DROP NOT NULL;

ALTER TABLE IF EXISTS inv_item_warehouse_stock
  ALTER COLUMN item_code SET DEFAULT '',
  ALTER COLUMN valuation_method SET DEFAULT 'MOVING_AVERAGE',
  ADD COLUMN IF NOT EXISTS committed_qty NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ordered_qty NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS standard_cost_lc NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_stock_qty NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_stock_qty NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reorder_point_qty NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS default_bin_id BIGINT,
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS inv_fifo_layers
  ADD COLUMN IF NOT EXISTS orig_doc_obj_type INTEGER,
  ADD COLUMN IF NOT EXISTS orig_doc_entry BIGINT,
  ADD COLUMN IF NOT EXISTS orig_line_num INTEGER,
  ADD COLUMN IF NOT EXISTS orig_qty NUMERIC(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ALTER COLUMN initial_qty SET DEFAULT 0;

UPDATE inv_fifo_layers
   SET orig_qty = initial_qty
 WHERE COALESCE(orig_qty, 0) = 0 AND COALESCE(initial_qty, 0) > 0;

CREATE OR REPLACE FUNCTION trg_compat_inv_fifo_layers_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF COALESCE(NEW.initial_qty, 0) <= 0 AND COALESCE(NEW.orig_qty, 0) > 0 THEN
    NEW.initial_qty := NEW.orig_qty;
  ELSIF COALESCE(NEW.initial_qty, 0) <= 0 AND COALESCE(NEW.open_qty, 0) > 0 THEN
    NEW.initial_qty := NEW.open_qty;
  END IF;
  IF COALESCE(NEW.orig_qty, 0) <= 0 AND COALESCE(NEW.initial_qty, 0) > 0 THEN
    NEW.orig_qty := NEW.initial_qty;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_inv_fifo_layers_sync ON inv_fifo_layers;
CREATE TRIGGER trg_compat_inv_fifo_layers_sync
  BEFORE INSERT OR UPDATE ON inv_fifo_layers
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_inv_fifo_layers_sync();

ALTER TABLE IF EXISTS inv_audit_log
  ALTER COLUMN inv_account_id DROP NOT NULL,
  ALTER COLUMN valuation_method SET DEFAULT 'MOVING_AVERAGE',
  ALTER COLUMN calc_unit_cost_lc SET DEFAULT 0,
  ALTER COLUMN trans_value_lc SET DEFAULT 0,
  ALTER COLUMN cumulative_qty SET DEFAULT 0,
  ALTER COLUMN cumulative_value_lc SET DEFAULT 0;

CREATE OR REPLACE FUNCTION trg_compat_inv_audit_log_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF COALESCE(NEW.valuation_method, '') = '' THEN
    NEW.valuation_method := 'MOVING_AVERAGE';
  END IF;
  IF COALESCE(NEW.calc_unit_cost_lc, 0) = 0 AND COALESCE(NEW.unit_cost_lc, 0) <> 0 THEN
    NEW.calc_unit_cost_lc := NEW.unit_cost_lc;
  ELSIF COALESCE(NEW.unit_cost_lc, 0) = 0 AND COALESCE(NEW.calc_unit_cost_lc, 0) <> 0 THEN
    NEW.unit_cost_lc := NEW.calc_unit_cost_lc;
  END IF;
  IF COALESCE(NEW.cumulative_qty, 0) = 0 AND COALESCE(NEW.qty_after, 0) <> 0 THEN
    NEW.cumulative_qty := NEW.qty_after;
  ELSIF COALESCE(NEW.qty_after, 0) = 0 AND COALESCE(NEW.cumulative_qty, 0) <> 0 THEN
    NEW.qty_after := NEW.cumulative_qty;
  END IF;
  IF COALESCE(NEW.cumulative_value_lc, 0) = 0 AND COALESCE(NEW.value_after_lc, 0) <> 0 THEN
    NEW.cumulative_value_lc := NEW.value_after_lc;
  ELSIF COALESCE(NEW.value_after_lc, 0) = 0 AND COALESCE(NEW.cumulative_value_lc, 0) <> 0 THEN
    NEW.value_after_lc := NEW.cumulative_value_lc;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_inv_audit_log_sync ON inv_audit_log;
CREATE TRIGGER trg_compat_inv_audit_log_sync
  BEFORE INSERT ON inv_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_inv_audit_log_sync();

-- 7. Gobernanza RBAC / Invites: compatibilidad si sitto_erp_auth_gate.sql creó antes
ALTER TABLE IF EXISTS adm_company_access_invites
  ADD COLUMN IF NOT EXISTS token_hash TEXT,
  ADD COLUMN IF NOT EXISTS token_prefix VARCHAR(16),
  ADD COLUMN IF NOT EXISTS target_email_hash TEXT,
  ADD COLUMN IF NOT EXISTS preset_role_code VARCHAR(32) NOT NULL DEFAULT 'SALES_REP',
  ADD COLUMN IF NOT EXISTS preset_data_scope VARCHAR(16) NOT NULL DEFAULT 'OWN',
  ADD COLUMN IF NOT EXISTS preset_pos_registers TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS privacy_disclosure_notice TEXT NOT NULL DEFAULT 'Al aceptar esta invitación compartís únicamente tu perfil profesional público con la empresa administradora.',
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ALTER COLUMN invite_code_hash DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_adm_company_invites_token_hash
  ON adm_company_access_invites (token_hash)
  WHERE token_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION trg_compat_adm_invites_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.token_hash IS NULL AND NEW.invite_code_hash IS NOT NULL THEN
    NEW.token_hash := BTRIM(NEW.invite_code_hash);
  END IF;
  IF NEW.invite_code_hash IS NULL AND NEW.token_hash IS NOT NULL THEN
    NEW.invite_code_hash := LEFT(NEW.token_hash, 64);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_adm_invites_sync ON adm_company_access_invites;
CREATE TRIGGER trg_compat_adm_invites_sync
  BEFORE INSERT OR UPDATE ON adm_company_access_invites
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_adm_invites_sync();

ALTER TABLE IF EXISTS adm_company_invite_redemptions
  ADD COLUMN IF NOT EXISTS adm_user_id BIGINT,
  ADD COLUMN IF NOT EXISTS privacy_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  ALTER COLUMN created_erp_user_id DROP NOT NULL;

DO $$
DECLARE
  v_type TEXT;
  v_count BIGINT;
BEGIN
  SELECT data_type
    INTO v_type
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'adm_company_invite_redemptions'
     AND column_name = 'redemption_id';

  IF v_type IS NOT NULL AND v_type <> 'uuid' THEN
    SELECT COUNT(*) INTO v_count FROM adm_company_invite_redemptions;
    IF v_count = 0 THEN
      ALTER TABLE adm_company_invite_redemptions ALTER COLUMN redemption_id DROP IDENTITY IF EXISTS;
      ALTER TABLE adm_company_invite_redemptions ALTER COLUMN redemption_id DROP DEFAULT;
      ALTER TABLE adm_company_invite_redemptions ALTER COLUMN redemption_id TYPE UUID USING gen_random_uuid();
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION trg_compat_adm_invite_redemptions_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.created_erp_user_id IS NULL AND NEW.adm_user_id IS NOT NULL THEN
    NEW.created_erp_user_id := NEW.adm_user_id;
  ELSIF NEW.adm_user_id IS NULL AND NEW.created_erp_user_id IS NOT NULL THEN
    NEW.adm_user_id := NEW.created_erp_user_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_compat_adm_invite_redemptions_sync ON adm_company_invite_redemptions;
CREATE TRIGGER trg_compat_adm_invite_redemptions_sync
  BEFORE INSERT ON adm_company_invite_redemptions
  FOR EACH ROW
  EXECUTE FUNCTION trg_compat_adm_invite_redemptions_sync();

-- 8. Identidad visual corporativa (Mod01), Multimedia Productos/Recursos (Mod09/Mod10) y Trazabilidad PDV (Mod05/Mod02)
ALTER TABLE IF EXISTS adm_companies
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS header_image_url TEXT,
  ADD COLUMN IF NOT EXISTS document_footer_note TEXT,
  ADD COLUMN IF NOT EXISTS default_paper_format VARCHAR(12) NOT NULL DEFAULT 'A4';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'adm_companies'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.adm_companies'::regclass
       AND conname = 'chk_adm_companies_paper_format'
  ) THEN
    ALTER TABLE adm_companies
      ADD CONSTRAINT chk_adm_companies_paper_format
      CHECK (default_paper_format IN ('A4', 'OFICIO'));
  END IF;
END $$;

ALTER TABLE IF EXISTS inv_items
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS media_gallery_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS brand VARCHAR(100),
  ADD COLUMN IF NOT EXISTS model VARCHAR(100),
  ADD COLUMN IF NOT EXISTS standard_cost_lc NUMERIC(19,6) NOT NULL DEFAULT 0;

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

DO $$
DECLARE
  tbl TEXT;
  rls_dbl TEXT[] := ARRAY['inv_locations', 'inv_stock_moves'];
BEGIN
  FOREACH tbl IN ARRAY rls_dbl LOOP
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
  EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE inv_locations_location_id_seq TO erp_app_user;';
  EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE inv_stock_moves_move_id_seq TO erp_app_user;';
EXCEPTION WHEN undefined_object THEN
  NULL;
END $$;

ALTER TABLE IF EXISTS res_resources
  ADD COLUMN IF NOT EXISTS image_url TEXT;

ALTER TABLE IF EXISTS sls_pos_cash_movements
  ADD COLUMN IF NOT EXISTS journal_entry_id BIGINT;

-- Consolidación contable: asegurar cuentas de caja/efectivo y clasificación REVENUE/EXPENSE en sociedades existentes
UPDATE fin_chart_of_accounts
   SET is_cash_account = TRUE,
       is_cash_flow_relevant = TRUE
 WHERE account_code LIKE '1.1.01.%'
   AND level_num >= 2
   AND (is_cash_account = FALSE OR is_cash_flow_relevant = FALSE);

UPDATE fin_chart_of_accounts
   SET account_type = 'REVENUE'
 WHERE account_code LIKE '4.%'
   AND account_type <> 'REVENUE';

UPDATE fin_chart_of_accounts
   SET account_type = 'EXPENSE'
 WHERE (account_code LIKE '5.%' OR account_code LIKE '6.%' OR account_code LIKE '7.%')
   AND account_type <> 'EXPENSE';

-- Seguridad de sesión PDV, apertura por denominaciones, arqueo ciego y encuadre (v2.1)
ALTER TABLE IF EXISTS sls_pos_operators
  ADD COLUMN IF NOT EXISTS failed_pin_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pin_locked_until TIMESTAMPTZ;

ALTER TABLE IF EXISTS sls_pos_sessions
  ADD COLUMN IF NOT EXISTS shift_label VARCHAR(20) NOT NULL DEFAULT 'COMPLETO',
  ADD COLUMN IF NOT EXISTS cashier_operator_id BIGINT,
  ADD COLUMN IF NOT EXISTS previous_session_id BIGINT,
  ADD COLUMN IF NOT EXISTS handover_variance_lc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_denominations_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS opening_pos_batch_lc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_transfer_lc erp_amount NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS closing_denominations_json JSONB,
  ADD COLUMN IF NOT EXISTS counted_pos_total_lc erp_amount,
  ADD COLUMN IF NOT EXISTS counted_transfer_total_lc erp_amount,
  ADD COLUMN IF NOT EXISTS counted_check_total_lc erp_amount,
  ADD COLUMN IF NOT EXISTS pos_variance_lc erp_amount,
  ADD COLUMN IF NOT EXISTS transfer_variance_lc erp_amount,
  ADD COLUMN IF NOT EXISTS check_variance_lc erp_amount,
  ADD COLUMN IF NOT EXISTS closing_retained_float_lc erp_amount,
  ADD COLUMN IF NOT EXISTS cash_to_remit_lc erp_amount,
  ADD COLUMN IF NOT EXISTS closed_by_operator_id BIGINT,
  ADD COLUMN IF NOT EXISTS closed_by_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS blind_close_applied BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS sls_pos_cash_movements
  ADD COLUMN IF NOT EXISTS cashier_operator_id BIGINT,
  ADD COLUMN IF NOT EXISTS cashier_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS authorized_by_operator_id BIGINT,
  ADD COLUMN IF NOT EXISTS authorized_by_name VARCHAR(120);

DO $$
DECLARE
  con_name TEXT;
BEGIN
  IF to_regclass('public.sls_pos_audit_events') IS NOT NULL THEN
    FOR con_name IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'sls_pos_audit_events'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%event_type%'
    LOOP
      EXECUTE format('ALTER TABLE sls_pos_audit_events DROP CONSTRAINT IF EXISTS %I;', con_name);
    END LOOP;
    ALTER TABLE sls_pos_audit_events
      ADD CONSTRAINT sls_pos_audit_events_event_type_check
      CHECK (event_type IN (
        'SALE_ISSUED',
        'OPERATOR_SWITCH',
        'REPRINT',
        'SHIFT_OPEN',
        'SHIFT_CLOSE',
        'CASH_MOVEMENT',
        'PIN_FAILED',
        'PIN_LOCKED',
        'BLIND_CLOSE_ATTEMPT',
        'HANDOVER_VARIANCE',
        'SUPERVISOR_OVERRIDE'
      ));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_sls_pos_sessions_register_closed
  ON sls_pos_sessions(company_id, register_code, status, session_id DESC);
