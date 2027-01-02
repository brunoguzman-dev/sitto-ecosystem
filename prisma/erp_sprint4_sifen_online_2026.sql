-- ============================================================================
-- SITTO ERP — SPRINT 4: SIFEN ONLINE SOAP 1.2 / mTLS & HOMOLOGACIÓN DNIT
-- 100% Idempotente. Compatible con Supabase (single-DB) y multi-DB.
-- ============================================================================

-- 1. Extender sifen_batches con tracking de envío y polling asíncrono DNIT
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  IF to_regclass('public.sifen_batches') IS NOT NULL THEN
    ALTER TABLE sifen_batches
      ADD COLUMN IF NOT EXISTS sent_at         TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS processed_at    TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_polled_at  TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS poll_attempts   INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS last_dnit_code  VARCHAR(20),
      ADD COLUMN IF NOT EXISTS last_dnit_msg   TEXT;

    FOR v_con_name IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'public.sifen_batches'::regclass
         AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.sifen_batches DROP CONSTRAINT IF EXISTS %I', v_con_name);
    END LOOP;

    ALTER TABLE public.sifen_batches
      ADD CONSTRAINT chk_sifen_batches_status_v2
      CHECK (status IN (
        'PACKAGED_OFFLINE',
        'SENT_TEST',
        'SENT_PROD',
        'PROCESSING',
        'PROCESSED',
        'REJECTED'
      ));
  END IF;
END
$$;

-- 2. Extender sifen_documents para admitir estado SENT_PROD
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  IF to_regclass('public.sifen_documents') IS NOT NULL THEN
    FOR v_con_name IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'public.sifen_documents'::regclass
         AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.sifen_documents DROP CONSTRAINT IF EXISTS %I', v_con_name);
    END LOOP;

    ALTER TABLE public.sifen_documents
      ADD CONSTRAINT chk_sifen_documents_status_v2
      CHECK (status IN (
        'DRAFT',
        'SIGNED_OFFLINE',
        'CONTINGENCY_PENDING',
        'QUEUED_BATCH',
        'SENT_TEST',
        'SENT_PROD',
        'APPROVED',
        'REJECTED',
        'CANCELLED',
        'INUTILIZED'
      ));
  END IF;
END
$$;

-- 3. Extender sifen_events con respuesta DNIT y estado SENT_PROD
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  IF to_regclass('public.sifen_events') IS NOT NULL THEN
    ALTER TABLE sifen_events
      ADD COLUMN IF NOT EXISTS dnit_response_code VARCHAR(20),
      ADD COLUMN IF NOT EXISTS dnit_response_msg  TEXT,
      ADD COLUMN IF NOT EXISTS sent_at            TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS response_json      JSONB;

    FOR v_con_name IN
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'public.sifen_events'::regclass
         AND contype = 'c'
         AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.sifen_events DROP CONSTRAINT IF EXISTS %I', v_con_name);
    END LOOP;

    ALTER TABLE public.sifen_events
      ADD CONSTRAINT chk_sifen_events_status_v2
      CHECK (status IN (
        'SIGNED_OFFLINE',
        'SENT_TEST',
        'SENT_PROD',
        'APPROVED',
        'REJECTED'
      ));
  END IF;
END
$$;

-- 4. Bitácora auditable de transmisiones SOAP / mTLS a DNIT SIFEN
CREATE TABLE IF NOT EXISTS sifen_transmission_logs (
    log_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id       BIGINT NOT NULL,
    operation        VARCHAR(30) NOT NULL CHECK (
                       operation IN (
                         'RECIBE_LOTE',
                         'CONSULTA_LOTE',
                         'CONSULTA_DE',
                         'CONSULTA_RUC',
                         'EVENTO',
                         'RECIBE_DE'
                       )
                     ),
    environment      VARCHAR(25) NOT NULL CHECK (environment IN ('OFFLINE_VALIDATED', 'TEST', 'PRODUCTION')),
    endpoint_url     VARCHAR(255) NOT NULL,
    target_ref       VARCHAR(80),
    http_status      SMALLINT,
    dnit_code        VARCHAR(20),
    dnit_message     TEXT,
    duration_ms      INTEGER NOT NULL DEFAULT 0,
    success          BOOLEAN NOT NULL DEFAULT FALSE,
    request_sha256   CHAR(64),
    response_excerpt TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by       BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sifen_tx_logs_company_date
  ON sifen_transmission_logs (company_id, created_at DESC);

-- 5. FORCE ROW LEVEL SECURITY + privilegios mínimos en sifen_transmission_logs
DO $$
BEGIN
  ALTER TABLE sifen_transmission_logs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE sifen_transmission_logs FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS p_mod17_company_isolation ON sifen_transmission_logs;
  CREATE POLICY p_mod17_company_isolation ON sifen_transmission_logs
    USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT)
    WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT);

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE sifen_transmission_logs TO erp_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
    GRANT SELECT ON TABLE sifen_transmission_logs TO erp_readonly_role;
  END IF;
END
$$;
