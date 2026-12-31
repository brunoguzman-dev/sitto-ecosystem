-- ============================================================================
-- SITTO ERP — SPRINT B: INTEGRIDAD FISCAL, IDEMPOTENCIA & SECUENCIAS ATÓMICAS
-- 100% Idempotente. Compatible con Supabase (single-DB) y multi-DB.
-- ============================================================================

-- 1. Registro auditable de migraciones aplicadas
CREATE TABLE IF NOT EXISTS sitto_schema_migrations (
  migration_name  VARCHAR(160) PRIMARY KEY,
  checksum_sha256 CHAR(64),
  applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Secuencias atómicas de doc_num por empresa y ámbito (elimina carreras MAX(doc_num)+1)
CREATE TABLE IF NOT EXISTS adm_doc_num_sequences (
  company_id  BIGINT NOT NULL,
  scope_key   VARCHAR(80) NOT NULL,
  last_num    BIGINT NOT NULL DEFAULT 0,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, scope_key)
);

-- 3. Extensión idempotente de adm_idempotency_keys (payload hash + expiración)
CREATE TABLE IF NOT EXISTS adm_idempotency_keys (
  company_id      BIGINT NOT NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  endpoint        VARCHAR(120) NOT NULL,
  response_status SMALLINT NOT NULL,
  response_body   JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, idempotency_key, endpoint)
);

ALTER TABLE adm_idempotency_keys
  ADD COLUMN IF NOT EXISTS request_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours');

CREATE INDEX IF NOT EXISTS idx_adm_idempotency_keys_expires
  ON adm_idempotency_keys (expires_at);

-- 4. Índice de consulta rápida por RUC/CI del comprador en facturas de venta / PDV
DO $$
BEGIN
  IF to_regclass('public.sls_invoices') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_sls_invoices_company_tax_id
      ON sls_invoices (company_id, bp_tax_id);
  END IF;
END $$;

-- 5. FORCE ROW LEVEL SECURITY + privilegios mínimos a erp_app_user
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'adm_doc_num_sequences',
    'adm_idempotency_keys'
  ];
  v_has_fn BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'erp_current_company_id'
  ) INTO v_has_fn;

  FOREACH v_table IN ARRAY v_tables LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_app_user', v_table);
    END IF;

    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
    EXECUTE format('DROP POLICY IF EXISTS rls_tenant_%I ON %I', v_table, v_table);

    IF v_has_fn THEN
      EXECUTE format(
        'CREATE POLICY rls_tenant_%I ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id())',
        v_table,
        v_table
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY rls_tenant_%I ON %I USING (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT) WITH CHECK (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT)',
        v_table,
        v_table
      );
    END IF;
  END LOOP;
END $$;
