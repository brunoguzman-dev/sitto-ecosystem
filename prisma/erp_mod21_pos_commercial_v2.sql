-- ============================================================================
-- SITTO ERP — MOD 21: PDV Comercial v2 (Trazabilidad Dual, 7 Medios de Pago,
-- Operadores con PIN, Auditoría de Reimpresiones e Índices de Rendimiento)
-- Idempotente con FORCE ROW LEVEL SECURITY.
-- ============================================================================

ALTER TABLE IF EXISTS sls_invoices
  ADD COLUMN IF NOT EXISTS cashier_user_id BIGINT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cashier_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS seller_user_id BIGINT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS seller_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS reprint_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS sls_pos_payment_splits (
  split_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id         BIGINT NOT NULL,
  invoice_doc_entry  BIGINT NOT NULL REFERENCES sls_invoices(doc_entry) ON DELETE CASCADE,
  session_id         BIGINT,
  payment_method     VARCHAR(24) NOT NULL
                     CHECK (payment_method IN (
                       'CASH',
                       'DEBIT_CARD',
                       'CREDIT_CARD',
                       'QR_DEBIT',
                       'QR_CREDIT',
                       'TRANSFER_SIPAP',
                       'CHECK'
                     )),
  amount_doc         erp_amount NOT NULL CHECK (amount_doc > 0),
  amount_lc          erp_amount NOT NULL CHECK (amount_lc > 0),
  reference_text     VARCHAR(80),
  brand_or_bank      VARCHAR(60),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sls_pos_operators (
  operator_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id         BIGINT NOT NULL,
  user_id            BIGINT NOT NULL DEFAULT 0,
  operator_code      VARCHAR(30) NOT NULL,
  display_name       VARCHAR(120) NOT NULL,
  operator_role      VARCHAR(20) NOT NULL DEFAULT 'CASHIER'
                     CHECK (operator_role IN ('CASHIER', 'ATC_SELLER', 'SUPERVISOR')),
  pin_hash           VARCHAR(200) NOT NULL,
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, operator_code)
);

CREATE TABLE IF NOT EXISTS sls_pos_reprint_logs (
  reprint_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id         BIGINT NOT NULL,
  invoice_doc_entry  BIGINT NOT NULL REFERENCES sls_invoices(doc_entry) ON DELETE CASCADE,
  reprint_number     INTEGER NOT NULL CHECK (reprint_number > 0),
  paper_format       VARCHAR(12) NOT NULL CHECK (paper_format IN ('80MM', 'A4', 'OFICIO')),
  printed_by_user_id BIGINT NOT NULL DEFAULT 0,
  printed_by_name    VARCHAR(120) NOT NULL,
  printed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sls_pos_audit_events (
  event_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id         BIGINT NOT NULL,
  session_id         BIGINT,
  event_type         VARCHAR(32) NOT NULL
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
                     )),
  actor_user_id      BIGINT NOT NULL DEFAULT 0,
  actor_name         VARCHAR(120) NOT NULL,
  seller_name        VARCHAR(120),
  invoice_doc_entry  BIGINT,
  metadata_json      JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
  ADD COLUMN IF NOT EXISTS journal_entry_id BIGINT,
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

-- Índices de rendimiento para consultas de bootstrap, ranking 30 días, reimpresiones y cierres
CREATE INDEX IF NOT EXISTS idx_sls_invoices_pos_recent
  ON sls_invoices(company_id, is_pos_invoice_payment, doc_entry DESC);

CREATE INDEX IF NOT EXISTS idx_sls_invoices_voucher
  ON sls_invoices(company_id, py_voucher_number);

CREATE INDEX IF NOT EXISTS idx_sls_invoice_lines_pop
  ON sls_invoice_lines(company_id, item_code, doc_entry);

CREATE INDEX IF NOT EXISTS idx_sls_pos_splits_session
  ON sls_pos_payment_splits(company_id, session_id, payment_method);

CREATE INDEX IF NOT EXISTS idx_sls_pos_splits_invoice
  ON sls_pos_payment_splits(company_id, invoice_doc_entry);

CREATE INDEX IF NOT EXISTS idx_sls_pos_reprints_invoice
  ON sls_pos_reprint_logs(company_id, invoice_doc_entry, reprint_number DESC);

CREATE INDEX IF NOT EXISTS idx_sls_pos_audit_company_date
  ON sls_pos_audit_events(company_id, created_at DESC);

DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'sls_pos_payment_splits',
    'sls_pos_operators',
    'sls_pos_reprint_logs',
    'sls_pos_audit_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod21_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod21_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
