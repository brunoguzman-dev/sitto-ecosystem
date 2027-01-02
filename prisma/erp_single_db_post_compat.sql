-- ============================================================================
-- SITTO ERP — PUENTE POST-COMPATIBILIDAD SINGLE-DB (SUPABASE)
-- Ejecutado DESPUÉS de `erp_mod21_pos_commercial_v2.sql` y `erp_mod01_rbac_governance.sql`
-- cuando ya existen todas las tablas de Mod 02..21 (inv_items, rsc_master, sls_pos_*).
-- ============================================================================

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

ALTER TABLE IF EXISTS rsc_master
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
