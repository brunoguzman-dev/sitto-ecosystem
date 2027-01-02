-- ============================================================================
-- Sitto ERP Core Architecture — PostgreSQL 16+ Gate 00 Migration Schema
-- Dominios exactos (MODULES/00.md §4.1), triggers de inmutabilidad contable,
-- numeracion con SELECT ... FOR UPDATE, Outbox/Audit Ledger, Marketing/Drafts,
-- Valoracion FIFO, Impuestos/Retenciones, Aprobaciones, Extensibilidad y RLS.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. Rol aplicacion sin bypass RLS (para enforcement real de FORCE RLS)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    CREATE ROLE erp_app_user NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  EXECUTE format('GRANT erp_app_user TO %I', current_user);
END
$$;

-- ----------------------------------------------------------------------------
-- 1. Dominios Monetarios y Estructurales (MODULES/00.md §4.1)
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
RETURNS UUID
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_company_id', true), '')::UUID;
$$;

CREATE OR REPLACE FUNCTION erp_current_user_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '');
$$;

CREATE OR REPLACE FUNCTION erp_current_branch_id()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_branch_id', true), '');
$$;

-- ----------------------------------------------------------------------------
-- 2. Configuracion de Sociedad e Infraestructura Kernel (Outbox, Audit, Idemp)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_company_settings (
  company_id UUID PRIMARY KEY,
  legal_name VARCHAR(200) NOT NULL,
  local_currency erp_currency NOT NULL DEFAULT 'PYG',
  system_currency erp_currency NOT NULL DEFAULT 'USD',
  decimals_amounts SMALLINT NOT NULL DEFAULT 0,
  decimals_prices SMALLINT NOT NULL DEFAULT 4,
  decimals_rates SMALLINT NOT NULL DEFAULT 6,
  decimals_quantities SMALLINT NOT NULL DEFAULT 4,
  decimals_percentages SMALLINT NOT NULL DEFAULT 2,
  rounding_method VARCHAR(24) NOT NULL DEFAULT 'HALF_UP',
  allow_negative_stock VARCHAR(10) NOT NULL DEFAULT 'BLOCK',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sys_outbox_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  aggregate_type VARCHAR(80) NOT NULL,
  aggregate_id VARCHAR(128) NOT NULL,
  event_type VARCHAR(120) NOT NULL,
  payload JSONB NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'PROCESSING', 'DISPATCHED', 'PUBLISHED', 'FAILED', 'DEAD_LETTER')
  ),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_sys_outbox_pending
  ON sys_outbox_events (company_id, status, created_at);

CREATE TABLE IF NOT EXISTS sys_audit_log (
  audit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  seq_num BIGINT NOT NULL,
  obj_type INTEGER NOT NULL DEFAULT 0,
  entity_key VARCHAR(128) NOT NULL,
  log_instance INTEGER NOT NULL DEFAULT 1,
  actor_user_id VARCHAR(128) NOT NULL,
  action VARCHAR(64) NOT NULL,
  prev_hash CHAR(64) NOT NULL,
  entry_hash CHAR(64) NOT NULL,
  before_state JSONB NULL,
  after_state JSONB NOT NULL,
  diff_fields JSONB NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, seq_num),
  UNIQUE (company_id, entry_hash)
);

CREATE TABLE IF NOT EXISTS sys_idempotency_keys (
  company_id UUID NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  request_method VARCHAR(12) NOT NULL,
  request_path VARCHAR(256) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (company_id, idempotency_key)
);

-- ----------------------------------------------------------------------------
-- 3. Numeracion Documental Pesimista y Motor 1: Documentos de Marketing
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS adm_document_series (
  series_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  obj_type INTEGER NOT NULL,
  doc_type VARCHAR(48) NOT NULL,
  series_code erp_code NOT NULL,
  prefix VARCHAR(16) NOT NULL DEFAULT '',
  fiscal_year INTEGER NOT NULL,
  first_num BIGINT NOT NULL DEFAULT 1 CHECK (first_num >= 1),
  next_num BIGINT NOT NULL DEFAULT 1 CHECK (next_num >= first_num),
  last_num BIGINT NOT NULL DEFAULT 99999999 CHECK (last_num >= next_num),
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  is_manual BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (company_id, doc_type, series_code, fiscal_year)
);

CREATE TABLE IF NOT EXISTS mkt_documents (
  doc_entry BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id UUID NOT NULL,
  obj_type INTEGER NOT NULL,
  series_id UUID NULL REFERENCES adm_document_series (series_id),
  doc_num BIGINT NOT NULL,
  doc_status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (doc_status IN ('OPEN', 'CLOSED', 'CANCELLED')),
  cancel_status VARCHAR(20) NOT NULL DEFAULT 'NONE' CHECK (
    cancel_status IN ('NONE', 'CANCELLATION_DOC', 'CANCELLED_BY_DOC')
  ),
  cancels_doc_entry BIGINT NULL,
  cancelled_by_entry BIGINT NULL,
  bp_code erp_code NOT NULL,
  bp_name VARCHAR(200) NOT NULL,
  posting_date DATE NOT NULL,
  due_date DATE NOT NULL,
  tax_date DATE NOT NULL,
  currency_code erp_currency NOT NULL DEFAULT 'PYG',
  exchange_rate erp_rate NOT NULL DEFAULT 1,
  sys_exchange_rate erp_rate NOT NULL DEFAULT 1,
  subtotal_doc erp_amount NOT NULL DEFAULT 0,
  tax_total_doc erp_amount NOT NULL DEFAULT 0,
  doc_total_doc erp_amount NOT NULL DEFAULT 0,
  doc_total_lc erp_amount NOT NULL DEFAULT 0,
  doc_total_sc erp_amount NOT NULL DEFAULT 0,
  udf_values JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (company_id, obj_type, doc_num)
);

CREATE TABLE IF NOT EXISTS mkt_document_lines (
  line_pk BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id UUID NOT NULL,
  doc_entry BIGINT NOT NULL REFERENCES mkt_documents (doc_entry) ON DELETE CASCADE,
  line_num INTEGER NOT NULL,
  line_status VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (line_status IN ('OPEN', 'CLOSED')),
  item_code erp_code NULL,
  description VARCHAR(255) NOT NULL,
  warehouse_code erp_code NULL,
  quantity erp_qty NOT NULL CHECK (quantity > 0),
  open_quantity erp_qty NOT NULL CHECK (open_quantity >= 0),
  unit_price erp_price NOT NULL DEFAULT 0,
  discount_pct erp_percent NOT NULL DEFAULT 0,
  line_total_doc erp_amount NOT NULL DEFAULT 0,
  tax_amount_doc erp_amount NOT NULL DEFAULT 0,
  base_obj_type INTEGER NULL,
  base_doc_entry BIGINT NULL,
  base_line_num INTEGER NULL,
  UNIQUE (company_id, doc_entry, line_num)
);

CREATE TABLE IF NOT EXISTS mkt_drafts (
  draft_entry BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id UUID NOT NULL,
  target_obj_type INTEGER NOT NULL,
  doc_status VARCHAR(24) NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (
    doc_status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'GENERATED')
  ),
  originator_user_id VARCHAR(128) NOT NULL,
  payload JSONB NOT NULL,
  generated_doc_entry BIGINT NULL REFERENCES mkt_documents (doc_entry),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mkt_document_relations (
  relation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  base_obj_type INTEGER NOT NULL,
  base_doc_entry BIGINT NOT NULL,
  base_line_num INTEGER NOT NULL,
  target_obj_type INTEGER NOT NULL,
  target_doc_entry BIGINT NOT NULL,
  target_line_num INTEGER NOT NULL,
  qty_drawn erp_qty NOT NULL CHECK (qty_drawn >= 0),
  relation_type VARCHAR(20) NOT NULL DEFAULT 'COPY' CHECK (
    relation_type IN ('COPY', 'CANCELLATION', 'PAYMENT', 'DOWN_PAYMENT', 'RECONCILIATION')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mkt_doc_rel_base
  ON mkt_document_relations (company_id, base_obj_type, base_doc_entry, base_line_num);

-- ----------------------------------------------------------------------------
-- 4. Motor 2: Contabilidad Trimoneda, Subperiodos e Inmutabilidad SQL
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_posting_subperiods (
  subperiod_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  fiscal_year INTEGER NOT NULL,
  period_code VARCHAR(16) NOT NULL,
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (
    status IN ('UNLOCKED', 'UNLOCKED_EXCEPT_SALES', 'CLOSING_PERIOD', 'LOCKED', 'ARCHIVED')
  ),
  CHECK (date_from <= date_to),
  UNIQUE (company_id, period_code)
);

CREATE TABLE IF NOT EXISTS fin_journal_entries (
  trans_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  journal_number BIGINT NOT NULL,
  posting_date DATE NOT NULL,
  doc_date DATE NOT NULL,
  tax_date DATE NOT NULL,
  base_obj_type INTEGER NULL,
  base_doc_entry BIGINT NULL,
  local_currency erp_currency NOT NULL DEFAULT 'PYG',
  system_currency erp_currency NOT NULL DEFAULT 'USD',
  doc_currency erp_currency NOT NULL DEFAULT 'PYG',
  exchange_rate_sc erp_rate NOT NULL DEFAULT 1,
  exchange_rate_fc erp_rate NOT NULL DEFAULT 1,
  total_debit_lc erp_amount NOT NULL DEFAULT 0,
  total_credit_lc erp_amount NOT NULL DEFAULT 0,
  total_debit_sc erp_amount NOT NULL DEFAULT 0,
  total_credit_sc erp_amount NOT NULL DEFAULT 0,
  memo TEXT NOT NULL DEFAULT '',
  is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  reversal_entry_id UUID NULL REFERENCES fin_journal_entries (trans_id),
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_debit_lc = total_credit_lc),
  CHECK (total_debit_sc = total_credit_sc),
  CHECK (total_debit_lc >= 0),
  UNIQUE (company_id, journal_number)
);

CREATE TABLE IF NOT EXISTS fin_journal_entry_lines (
  line_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  trans_id UUID NOT NULL REFERENCES fin_journal_entries (trans_id) ON DELETE RESTRICT,
  line_num INTEGER NOT NULL,
  account_code erp_code NOT NULL,
  contra_account erp_code NULL,
  short_name erp_code NULL,
  debit_lc erp_amount NOT NULL DEFAULT 0 CHECK (debit_lc >= 0),
  credit_lc erp_amount NOT NULL DEFAULT 0 CHECK (credit_lc >= 0),
  debit_sc erp_amount NOT NULL DEFAULT 0 CHECK (debit_sc >= 0),
  credit_sc erp_amount NOT NULL DEFAULT 0 CHECK (credit_sc >= 0),
  fc_currency erp_currency NULL,
  debit_fc erp_amount NOT NULL DEFAULT 0 CHECK (debit_fc >= 0),
  credit_fc erp_amount NOT NULL DEFAULT 0 CHECK (credit_fc >= 0),
  profit_center erp_code NULL,
  project_code erp_code NULL,
  CHECK ((debit_lc = 0 AND credit_lc > 0) OR (credit_lc = 0 AND debit_lc > 0) OR (debit_lc = 0 AND credit_lc = 0)),
  UNIQUE (company_id, trans_id, line_num)
);

CREATE TABLE IF NOT EXISTS adm_gl_determination_rules (
  rule_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  scope_type VARCHAR(24) NOT NULL CHECK (scope_type IN ('ITEM', 'WAREHOUSE', 'ITEM_GROUP', 'COMPANY_DEFAULT')),
  scope_code erp_code NOT NULL DEFAULT '*',
  warehouse_code erp_code NOT NULL DEFAULT '*',
  gl_role VARCHAR(64) NOT NULL,
  account_code erp_code NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (company_id, scope_type, scope_code, warehouse_code, gl_role)
);

-- Triggers de inmutabilidad absoluta (Sys Audit & Asientos Contables)
CREATE OR REPLACE FUNCTION erp_reject_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABILITY_VIOLATION: %.% es estrictamente solo lectura (append-only)', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_sys_audit_no_update_delete ON sys_audit_log;
CREATE TRIGGER trg_sys_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON sys_audit_log
  FOR EACH ROW EXECUTE FUNCTION erp_reject_audit_mutation();

CREATE OR REPLACE FUNCTION erp_guard_journal_entry_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ACCOUNTING_IMMUTABILITY_VIOLATION: No se permite DELETE sobre fin_journal_entries. Utilice contra-asiento de reversion.';
  END IF;

  IF OLD.is_reversed = TRUE THEN
    RAISE EXCEPTION 'ACCOUNTING_IMMUTABILITY_VIOLATION: Asiento % ya revertido no admite cambios.', OLD.trans_id;
  END IF;

  IF NEW.is_reversed = TRUE
     AND NEW.reversal_entry_id IS NOT NULL
     AND OLD.total_debit_lc = NEW.total_debit_lc
     AND OLD.total_credit_lc = NEW.total_credit_lc
     AND OLD.total_debit_sc = NEW.total_debit_sc
     AND OLD.total_credit_sc = NEW.total_credit_sc
     AND OLD.posting_date = NEW.posting_date
     AND OLD.journal_number = NEW.journal_number
     AND OLD.company_id = NEW.company_id THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'ACCOUNTING_IMMUTABILITY_VIOLATION: No se permite UPDATE monetario ni estructural sobre asientos contabilizados.';
END;
$$;

DROP TRIGGER IF EXISTS trg_fin_journal_entries_immutable ON fin_journal_entries;
CREATE TRIGGER trg_fin_journal_entries_immutable
  BEFORE UPDATE OR DELETE ON fin_journal_entries
  FOR EACH ROW EXECUTE FUNCTION erp_guard_journal_entry_immutability();

DROP TRIGGER IF EXISTS trg_fin_journal_lines_immutable ON fin_journal_entry_lines;
CREATE TRIGGER trg_fin_journal_lines_immutable
  BEFORE UPDATE OR DELETE ON fin_journal_entry_lines
  FOR EACH ROW EXECUTE FUNCTION erp_reject_audit_mutation();

-- ----------------------------------------------------------------------------
-- 5. Motor 3: Inventario, Stock, Capas FIFO, Consumos FIFO y KARDEX
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_item_warehouse_stock (
  company_id UUID NOT NULL,
  item_code erp_code NOT NULL,
  warehouse_code erp_code NOT NULL,
  valuation_method VARCHAR(24) NOT NULL CHECK (valuation_method IN ('MOVING_AVERAGE', 'FIFO', 'STANDARD')),
  on_hand erp_qty NOT NULL DEFAULT 0,
  is_committed erp_qty NOT NULL DEFAULT 0,
  on_order erp_qty NOT NULL DEFAULT 0,
  avg_price_lc erp_price NOT NULL DEFAULT 0,
  total_value_lc erp_amount NOT NULL DEFAULT 0,
  standard_cost_lc erp_price NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, item_code, warehouse_code)
);

CREATE TABLE IF NOT EXISTS inv_fifo_layers (
  layer_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  item_code erp_code NOT NULL,
  warehouse_code erp_code NOT NULL,
  source_obj_type INTEGER NOT NULL,
  source_doc_entry BIGINT NOT NULL,
  source_line_num INTEGER NOT NULL,
  posting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  orig_qty erp_qty NOT NULL CHECK (orig_qty > 0),
  open_qty erp_qty NOT NULL CHECK (open_qty >= 0 AND open_qty <= orig_qty),
  unit_cost_lc erp_price NOT NULL CHECK (unit_cost_lc >= 0),
  total_remaining_value_lc erp_amount NOT NULL CHECK (total_remaining_value_lc >= 0),
  is_closed BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_inv_fifo_layers_open
  ON inv_fifo_layers (company_id, item_code, warehouse_code, is_closed, posting_date, received_at);

CREATE TABLE IF NOT EXISTS inv_fifo_consumptions (
  consumption_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  layer_id UUID NOT NULL REFERENCES inv_fifo_layers (layer_id) ON DELETE RESTRICT,
  issue_obj_type INTEGER NOT NULL,
  issue_doc_entry BIGINT NOT NULL,
  issue_line_num INTEGER NOT NULL,
  qty_consumed erp_qty NOT NULL CHECK (qty_consumed > 0),
  cost_absorbed_lc erp_amount NOT NULL CHECK (cost_absorbed_lc >= 0),
  is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inv_audit_log (
  trans_seq UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  item_code erp_code NOT NULL,
  warehouse_code erp_code NOT NULL,
  obj_type INTEGER NOT NULL,
  doc_entry BIGINT NOT NULL,
  line_num INTEGER NOT NULL,
  direction VARCHAR(3) NOT NULL CHECK (direction IN ('IN', 'OUT')),
  qty erp_qty NOT NULL,
  unit_cost_lc erp_price NOT NULL,
  trans_value_lc erp_amount NOT NULL,
  variance_lc erp_amount NOT NULL DEFAULT 0,
  cumulative_qty erp_qty NOT NULL,
  cumulative_value_lc erp_amount NOT NULL,
  posting_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. Motor 4: Impuestos y Retenciones Compuestas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tax_types (
  tax_type_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  code erp_code NOT NULL,
  name VARCHAR(120) NOT NULL,
  jurisdiction VARCHAR(32) NOT NULL DEFAULT 'PY_SIFEN',
  UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS tax_codes (
  tax_code_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  code erp_code NOT NULL,
  name VARCHAR(120) NOT NULL,
  is_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS tax_code_components (
  component_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  tax_code_id UUID NOT NULL REFERENCES tax_codes (tax_code_id) ON DELETE CASCADE,
  tax_type_id UUID NOT NULL REFERENCES tax_types (tax_type_id) ON DELETE RESTRICT,
  rate_pct erp_percent NOT NULL,
  taxable_base_pct erp_percent NOT NULL DEFAULT 100,
  is_price_included BOOLEAN NOT NULL DEFAULT TRUE,
  sequence_order INTEGER NOT NULL DEFAULT 1,
  sales_tax_account erp_code NOT NULL,
  purchase_tax_account erp_code NOT NULL
);

CREATE TABLE IF NOT EXISTS tax_withholding_codes (
  wt_code_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  code erp_code NOT NULL,
  name VARCHAR(120) NOT NULL,
  base_type VARCHAR(16) NOT NULL CHECK (base_type IN ('NET', 'VAT', 'GROSS')),
  rate_pct erp_percent NOT NULL,
  threshold_amount_lc erp_amount NOT NULL DEFAULT 0,
  liability_account erp_code NOT NULL,
  UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 7. Motor 6: RBAC, Propiedad de Datos y Aprobaciones Multi-Etapa Quorum
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sec_permission_objects (
  perm_obj_code erp_code PRIMARY KEY,
  module_num SMALLINT NOT NULL,
  name VARCHAR(120) NOT NULL
);

CREATE TABLE IF NOT EXISTS sec_user_permissions (
  company_id UUID NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  perm_obj_code erp_code NOT NULL REFERENCES sec_permission_objects (perm_obj_code),
  access_level VARCHAR(16) NOT NULL CHECK (access_level IN ('FULL', 'READ_ONLY', 'NO_AUTH')),
  max_discount_pct erp_percent NOT NULL DEFAULT 0,
  PRIMARY KEY (company_id, user_id, perm_obj_code)
);

CREATE TABLE IF NOT EXISTS sec_data_ownership_matrix (
  company_id UUID NOT NULL,
  subject_user_id VARCHAR(128) NOT NULL,
  owner_user_id VARCHAR(128) NOT NULL,
  doc_obj_type INTEGER NOT NULL,
  permission VARCHAR(16) NOT NULL CHECK (permission IN ('FULL', 'READ_ONLY', 'NONE')),
  PRIMARY KEY (company_id, subject_user_id, owner_user_id, doc_obj_type)
);

CREATE TABLE IF NOT EXISTS apr_stages (
  stage_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  stage_order INTEGER NOT NULL DEFAULT 1,
  name VARCHAR(120) NOT NULL,
  required_approvals INTEGER NOT NULL DEFAULT 1 CHECK (required_approvals >= 1),
  required_rejections INTEGER NOT NULL DEFAULT 1 CHECK (required_rejections >= 1)
);

CREATE TABLE IF NOT EXISTS apr_stage_authorizers (
  stage_id UUID NOT NULL REFERENCES apr_stages (stage_id) ON DELETE CASCADE,
  company_id UUID NOT NULL,
  authorizer_user_id VARCHAR(128) NOT NULL,
  PRIMARY KEY (stage_id, authorizer_user_id)
);

CREATE TABLE IF NOT EXISTS apr_templates (
  template_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  name VARCHAR(120) NOT NULL,
  obj_type INTEGER NOT NULL,
  condition_expr TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS apr_template_stages (
  template_id UUID NOT NULL REFERENCES apr_templates (template_id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES apr_stages (stage_id) ON DELETE CASCADE,
  company_id UUID NOT NULL,
  stage_order INTEGER NOT NULL,
  PRIMARY KEY (template_id, stage_id)
);

CREATE TABLE IF NOT EXISTS apr_requests (
  request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  template_id UUID NOT NULL REFERENCES apr_templates (template_id),
  obj_type INTEGER NOT NULL,
  draft_doc_entry BIGINT NOT NULL REFERENCES mkt_drafts (draft_entry) ON DELETE CASCADE,
  requester_user_id VARCHAR(128) NOT NULL,
  current_stage_order INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(24) NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'GENERATED', 'CANCELLED')),
  decisions JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. Motor 7: Extensibilidad Low-Code (UDF, UDT, UDO y Formatted Searches)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ext_udt_definitions (
  company_id UUID NOT NULL,
  table_name VARCHAR(64) NOT NULL,
  description VARCHAR(160) NOT NULL,
  table_type VARCHAR(24) NOT NULL CHECK (
    table_type IN ('NO_OBJECT', 'MASTER_DATA', 'MASTER_DATA_LINES', 'DOCUMENT', 'DOCUMENT_LINES')
  ),
  schema_json JSONB NOT NULL,
  PRIMARY KEY (company_id, table_name)
);

CREATE TABLE IF NOT EXISTS ext_udf_definitions (
  company_id UUID NOT NULL,
  target_table VARCHAR(64) NOT NULL,
  field_name VARCHAR(64) NOT NULL,
  field_type VARCHAR(24) NOT NULL CHECK (
    field_type IN ('ALPHANUMERIC', 'TEXT', 'NUMERIC', 'DECIMAL', 'AMOUNT', 'DATE', 'LINKED_TABLE')
  ),
  validation_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (company_id, target_table, field_name)
);

CREATE TABLE IF NOT EXISTS ext_udo_definitions (
  company_id UUID NOT NULL,
  udo_code erp_code NOT NULL,
  name VARCHAR(120) NOT NULL,
  udo_type VARCHAR(24) NOT NULL CHECK (udo_type IN ('MASTER_DATA', 'DOCUMENT')),
  header_table VARCHAR(64) NOT NULL,
  child_tables JSONB NOT NULL DEFAULT '[]'::JSONB,
  services_json JSONB NOT NULL DEFAULT '{}'::JSONB,
  PRIMARY KEY (company_id, udo_code)
);

CREATE TABLE IF NOT EXISTS ext_formatted_searches (
  fms_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  target_obj_type INTEGER NOT NULL,
  target_field VARCHAR(64) NOT NULL,
  trigger_mode VARCHAR(24) NOT NULL CHECK (trigger_mode IN ('ON_CHANGE', 'MANUAL_SHIFT_F2')),
  query_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (company_id, target_obj_type, target_field)
);

-- ----------------------------------------------------------------------------
-- 9. Politicas Obligatorias de Row Level Security (Ley 3: Aislamiento Tenant)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'adm_company_settings',
    'sys_outbox_events',
    'sys_audit_log',
    'sys_idempotency_keys',
    'adm_document_series',
    'mkt_documents',
    'mkt_document_lines',
    'mkt_drafts',
    'mkt_document_relations',
    'fin_posting_subperiods',
    'fin_journal_entries',
    'fin_journal_entry_lines',
    'adm_gl_determination_rules',
    'inv_item_warehouse_stock',
    'inv_fifo_layers',
    'inv_fifo_consumptions',
    'inv_audit_log',
    'tax_types',
    'tax_codes',
    'tax_code_components',
    'tax_withholding_codes',
    'sec_user_permissions',
    'sec_data_ownership_matrix',
    'apr_stages',
    'apr_stage_authorizers',
    'apr_templates',
    'apr_template_stages',
    'apr_requests',
    'ext_udt_definitions',
    'ext_udf_definitions',
    'ext_udo_definitions',
    'ext_formatted_searches'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_tenant_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
  END LOOP;
END
$$;

GRANT USAGE ON SCHEMA public TO erp_app_user;
DO $$
DECLARE
  t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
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
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
    END LOOP;
  END IF;
END
$$;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO erp_app_user;
