-- ============================================================================
-- SITTO ERP — GOBERNANZA RBAC, SESIONES EN POSTGRESQL, INVITACIONES, PRIVACIDAD
--             Y OUTBOX DE SINCRONIZACIÓN HACIA CENTRO ID (SIN FK CROSS-DB)
-- Bases: mod01 y mod02 (prod y test)
-- Idempotente y compatible con FORCE ROW LEVEL SECURITY (erp_app_user).
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    CREATE ROLE erp_app_user NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION erp_current_company_id() RETURNS BIGINT AS $$
  SELECT NULLIF(current_setting('app.current_company_id', true), '')::BIGINT;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION erp_current_user_id() RETURNS BIGINT AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::BIGINT;
$$ LANGUAGE SQL STABLE;

-- 1. Extensiones a adm_companies (RUC opcional en borrador, obligatorio al timbrar)
ALTER TABLE IF EXISTS adm_companies
  ALTER COLUMN tax_id DROP NOT NULL;

ALTER TABLE IF EXISTS adm_companies
  ALTER COLUMN tax_id SET DEFAULT NULL;

ALTER TABLE IF EXISTS adm_companies
  ADD COLUMN IF NOT EXISTS is_tax_ready BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_by_sitto_account_id UUID;

-- 2. Extensiones RBAC y revocación inmediata (session_epoch) a adm_users
ALTER TABLE IF EXISTS adm_users
  ADD COLUMN IF NOT EXISTS sitto_account_id UUID,
  ADD COLUMN IF NOT EXISTS sitto_handle_cached VARCHAR(64),
  ADD COLUMN IF NOT EXISTS default_branch_id BIGINT,
  ADD COLUMN IF NOT EXISTS role_code VARCHAR(32) NOT NULL DEFAULT 'OWNER_ADMIN',
  ADD COLUMN IF NOT EXISTS is_primary_owner BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS data_scope VARCHAR(16) NOT NULL DEFAULT 'COMPANY',
  ADD COLUMN IF NOT EXISTS allowed_branch_ids BIGINT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS allowed_pos_registers TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS session_epoch INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS membership_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS privacy_consent_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS linked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS erp_credential_hash TEXT,
  ADD COLUMN IF NOT EXISTS erp_credential_salt VARCHAR(64),
  ADD COLUMN IF NOT EXISTS erp_credential_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS must_rotate_erp_credential BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'chk_adm_users_role_code'
       AND conrelid = 'adm_users'::regclass
  ) THEN
    ALTER TABLE adm_users
      ADD CONSTRAINT chk_adm_users_role_code CHECK (
        role_code IN (
          'OWNER_ADMIN',
          'GENERAL_MANAGER',
          'SALES_LEAD',
          'SALES_REP',
          'CASHIER_POS',
          'INVENTORY_OPS',
          'EXTERNAL_ACCOUNTANT'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'chk_adm_users_data_scope'
       AND conrelid = 'adm_users'::regclass
  ) THEN
    ALTER TABLE adm_users
      ADD CONSTRAINT chk_adm_users_data_scope CHECK (
        data_scope IN ('OWN', 'BRANCH', 'COMPANY')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'chk_adm_users_membership_status'
       AND conrelid = 'adm_users'::regclass
  ) THEN
    ALTER TABLE adm_users
      ADD CONSTRAINT chk_adm_users_membership_status CHECK (
        membership_status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_adm_users_sitto_account_active
  ON adm_users (sitto_account_id, membership_status, is_active)
  WHERE sitto_account_id IS NOT NULL;

-- Permitir Leads sin RUC en bp_master (mod02)
ALTER TABLE IF EXISTS bp_master
  ADD COLUMN IF NOT EXISTS created_by BIGINT,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT;

-- 3. Trigger Last-Owner Guard (protección física de último OWNER_ADMIN activo)
CREATE OR REPLACE FUNCTION fn_adm_users_protect_last_owner()
RETURNS TRIGGER AS $$
DECLARE
  v_remaining_owners INTEGER;
BEGIN
  IF OLD.role_code = 'OWNER_ADMIN'
     AND OLD.is_active = TRUE
     AND OLD.membership_status = 'ACTIVE' THEN
    IF TG_OP = 'DELETE'
       OR NEW.role_code <> 'OWNER_ADMIN'
       OR NEW.is_active = FALSE
       OR NEW.membership_status <> 'ACTIVE' THEN
      SELECT COUNT(*)::INT
        INTO v_remaining_owners
        FROM adm_users
       WHERE company_id = OLD.company_id
         AND user_id <> OLD.user_id
         AND role_code = 'OWNER_ADMIN'
         AND is_active = TRUE
         AND membership_status = 'ACTIVE';

      IF v_remaining_owners = 0 THEN
        RAISE EXCEPTION 'LAST_OWNER_GUARD: No se puede desactivar, revocar ni degradar al último OWNER_ADMIN activo de la empresa.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_adm_users_protect_last_owner ON adm_users;
CREATE TRIGGER trg_adm_users_protect_last_owner
  BEFORE UPDATE OR DELETE ON adm_users
  FOR EACH ROW
  EXECUTE FUNCTION fn_adm_users_protect_last_owner();

-- 4. Overrides granulares GRANT/DENY por usuario
CREATE TABLE IF NOT EXISTS adm_user_permission_overrides (
  override_id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id      BIGINT NOT NULL,
  user_id         BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
  permission_code VARCHAR(80) NOT NULL,
  effect          VARCHAR(8) NOT NULL CHECK (effect IN ('GRANT', 'DENY')),
  granted_by      BIGINT,
  reason          VARCHAR(240) NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, user_id, permission_code)
);

-- 5. Políticas de autenticación por empresa (reemplaza localStorage)
CREATE TABLE IF NOT EXISTS adm_company_auth_policies (
  company_id            BIGINT PRIMARY KEY,
  allowed_auth_methods  TEXT[] NOT NULL DEFAULT ARRAY['PASSWORD'],
  require_mfa_in_erp    BOOLEAN NOT NULL DEFAULT FALSE,
  allowed_email_domains TEXT[] NOT NULL DEFAULT '{}',
  ip_allowlist          TEXT[] NOT NULL DEFAULT '{}',
  erp_session_max_hours INTEGER NOT NULL DEFAULT 12 CHECK (erp_session_max_hours BETWEEN 1 AND 168),
  updated_by            BIGINT,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Invitaciones con privacidad de Sitto ID hasta aceptación explícita
CREATE TABLE IF NOT EXISTS adm_company_access_invites (
  invite_id                 UUID PRIMARY KEY,
  company_id                BIGINT NOT NULL,
  invite_type               VARCHAR(20) NOT NULL CHECK (invite_type IN ('PERSONAL', 'TEAM_TOKEN')),
  token_hash                TEXT NOT NULL UNIQUE,
  token_prefix              VARCHAR(16) NOT NULL,
  target_handle             VARCHAR(64),
  target_email_hash         TEXT,
  preset_role_code          VARCHAR(32) NOT NULL DEFAULT 'SALES_REP'
                            CHECK (preset_role_code IN (
                              'OWNER_ADMIN',
                              'GENERAL_MANAGER',
                              'SALES_LEAD',
                              'SALES_REP',
                              'CASHIER_POS',
                              'INVENTORY_OPS',
                              'EXTERNAL_ACCOUNTANT'
                            )),
  preset_data_scope         VARCHAR(16) NOT NULL DEFAULT 'OWN'
                            CHECK (preset_data_scope IN ('OWN', 'BRANCH', 'COMPANY')),
  preset_branch_ids         BIGINT[] NOT NULL DEFAULT '{}',
  preset_pos_registers      TEXT[] NOT NULL DEFAULT '{}',
  max_uses                  INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1 AND max_uses <= 100),
  current_uses              INTEGER NOT NULL DEFAULT 0 CHECK (current_uses >= 0),
  status                    VARCHAR(16) NOT NULL DEFAULT 'PENDING'
                            CHECK (status IN ('PENDING', 'REDEEMED', 'REVOKED', 'EXPIRED')),
  privacy_disclosure_notice TEXT NOT NULL DEFAULT 'Al aceptar esta invitación autorizás a la empresa a visualizar tu handle, nombre y correo operativo de Sitto ID dentro del ERP. Tus datos privados (teléfono personal, KYC y facturación) permanecen ocultos.',
  expires_at                TIMESTAMPTZ NOT NULL,
  created_by                BIGINT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at                TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_adm_invites_company_status
  ON adm_company_access_invites (company_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS adm_company_invite_redemptions (
  redemption_id    UUID PRIMARY KEY,
  invite_id        UUID NOT NULL REFERENCES adm_company_access_invites(invite_id) ON DELETE CASCADE,
  company_id       BIGINT NOT NULL,
  sitto_account_id UUID NOT NULL,
  adm_user_id      BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
  privacy_accepted BOOLEAN NOT NULL DEFAULT TRUE CHECK (privacy_accepted = TRUE),
  redeemed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invite_id, sitto_account_id)
);

-- 7. Sesiones ERP persistentes con control de session_epoch
CREATE TABLE IF NOT EXISTS adm_erp_sessions (
  erp_session_id      UUID PRIMARY KEY,
  company_id          BIGINT NOT NULL,
  user_id             BIGINT NOT NULL REFERENCES adm_users(user_id) ON DELETE CASCADE,
  sitto_account_id    UUID NOT NULL,
  session_epoch       INTEGER NOT NULL DEFAULT 1,
  active_branch_id    BIGINT,
  active_pos_register VARCHAR(40),
  mfa_verified_at     TIMESTAMPTZ,
  token_hash          TEXT NOT NULL UNIQUE,
  ip_address          TEXT,
  user_agent          TEXT,
  is_revoked          BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_reason      TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at          TIMESTAMPTZ NOT NULL,
  last_seen_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_adm_erp_sessions_company_user
  ON adm_erp_sessions (company_id, user_id, is_revoked, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_adm_erp_sessions_account
  ON adm_erp_sessions (sitto_account_id, is_revoked, expires_at DESC);

-- Aislamiento físico 1 a 1: máximo una sesión ERP activa (no revocada) por cuenta Sitto ID.
CREATE UNIQUE INDEX IF NOT EXISTS uq_adm_erp_sessions_single_active_account
  ON adm_erp_sessions (sitto_account_id)
  WHERE is_revoked = FALSE;

-- 8. Outbox transaccional hacia Centro ID (FOR UPDATE SKIP LOCKED)
CREATE TABLE IF NOT EXISTS adm_iam_sync_outbox (
  outbox_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id       BIGINT NOT NULL,
  sitto_account_id UUID NOT NULL,
  event_type       VARCHAR(32) NOT NULL
                   CHECK (event_type IN ('MEMBERSHIP_UPSERT', 'MEMBERSHIP_REVOKED', 'COMPANY_UPDATED')),
  payload          JSONB NOT NULL DEFAULT '{}'::JSONB,
  status           VARCHAR(16) NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'PROCESSING', 'DONE', 'FAILED')),
  attempts         SMALLINT NOT NULL DEFAULT 0,
  last_error       TEXT,
  available_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_adm_iam_sync_outbox_pending
  ON adm_iam_sync_outbox (status, available_at, outbox_id)
  WHERE status = 'PENDING';

-- 9. Llaves de idempotencia para mutaciones críticas de administración
CREATE TABLE IF NOT EXISTS adm_idempotency_keys (
  company_id      BIGINT NOT NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  endpoint        VARCHAR(120) NOT NULL,
  response_status SMALLINT NOT NULL,
  response_body   JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, idempotency_key, endpoint)
);

-- 10. FORCE ROW LEVEL SECURITY + privilegios mínimos a erp_app_user
GRANT USAGE ON SCHEMA public TO erp_app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'adm_user_permission_overrides',
    'adm_company_auth_policies',
    'adm_company_access_invites',
    'adm_company_invite_redemptions',
    'adm_erp_sessions',
    'adm_iam_sync_outbox',
    'adm_idempotency_keys'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO erp_app_user', v_table);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', v_table);
    EXECUTE format('DROP POLICY IF EXISTS rls_tenant_%I ON %I', v_table, v_table);
    EXECUTE format(
      'CREATE POLICY rls_tenant_%I ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id())',
      v_table,
      v_table
    );
  END LOOP;
END $$;

-- Asegurar permisos de erp_app_user en tablas preexistentes de gobernanza
GRANT SELECT, INSERT, UPDATE, DELETE ON adm_users TO erp_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON adm_companies TO erp_app_user;
