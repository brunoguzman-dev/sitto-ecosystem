-- ============================================================================
-- SITTO IAM — SOLICITUDES DE ACCESO ERP Y PROYECCIÓN LIGERA DE MEMBRESÍAS
-- Base: sitto_iam_db / sitto_iam_test
-- Idempotente (DB-01): Cero DDL en runtime, cero FK/join cross-DB hacia ERP.
-- ============================================================================

CREATE TABLE IF NOT EXISTS iam_erp_access_requests (
  request_id       UUID PRIMARY KEY,
  sitto_account_id UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
  company_name     VARCHAR(160) NOT NULL,
  tax_id           VARCHAR(32),
  team_size        VARCHAR(32),
  requested_plan   VARCHAR(25) NOT NULL DEFAULT 'CORE',
  notes            TEXT NOT NULL DEFAULT '',
  status           VARCHAR(24) NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by_note TEXT,
  reviewed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iam_erp_req_account_status
  ON iam_erp_access_requests (sitto_account_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_iam_erp_req_status_created
  ON iam_erp_access_requests (status, created_at DESC);

-- Proyección ligera sincronizada desde adm_iam_sync_outbox (SKIP LOCKED).
-- No mantiene Foreign Key hacia sitto_erp_db; solo refleja estado y ruta inicial.
CREATE TABLE IF NOT EXISTS iam_erp_memberships_projection (
  projection_id     UUID PRIMARY KEY,
  sitto_account_id  UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
  erp_company_id    BIGINT NOT NULL,
  company_code      VARCHAR(64) NOT NULL,
  company_name      VARCHAR(200) NOT NULL,
  role_code         VARCHAR(32) NOT NULL,
  membership_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (membership_status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  is_primary_owner  BOOLEAN NOT NULL DEFAULT FALSE,
  session_epoch     INTEGER NOT NULL DEFAULT 1,
  landing_route     VARCHAR(80) NOT NULL DEFAULT '/erp',
  synced_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sitto_account_id, erp_company_id)
);

CREATE INDEX IF NOT EXISTS idx_iam_erp_memberships_account_status
  ON iam_erp_memberships_projection (sitto_account_id, membership_status, synced_at DESC);

-- Tope flexible de creación de empresas ERP por suscripción (NULL = usa límite del plan).
ALTER TABLE IF EXISTS iam_account_subscriptions
  ADD COLUMN IF NOT EXISTS max_erp_companies_override INTEGER
  CHECK (max_erp_companies_override IS NULL OR max_erp_companies_override >= 1);
