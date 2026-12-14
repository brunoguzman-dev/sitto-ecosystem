-- ============================================================================
-- SITTO WORKSPACES + SITTO ID — INIT IDEMPOTENTE PARA SUPABASE SQL EDITOR
-- Ejecutar una sola vez (o re-ejecutar seguro) en Supabase -> SQL Editor
-- ============================================================================

-- ============================================================================
-- SITTO ID — ESQUEMA RELACIONAL AISLADO (sitto_iam_db — PostgreSQL 16+)
-- Documento 17: Proveedor Central de Identidad del Ecosistema (iam.sitto.app)
-- Regla: 100% aislado de sitto_erp_db y sitto_workspaces_db.
-- ============================================================================

-- 1. Cuentas Globales Únicas (Sitto ID)
CREATE TABLE IF NOT EXISTS iam_accounts (
    sitto_account_id        UUID PRIMARY KEY,               -- UUIDv7 inmutable (claim 'sub')
    handle                  VARCHAR(32) NOT NULL,           -- Almacenado sin '@', minúsculas
    full_name               VARCHAR(150) NOT NULL,
    primary_email           VARCHAR(180) NOT NULL,
    is_email_verified       BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified_at       TIMESTAMPTZ,
    password_hash           TEXT,                           -- Argon2id (NULL si creada solo con SSO)
    password_updated_at     TIMESTAMPTZ,
    avatar_url              TEXT,
    locale                  VARCHAR(10) NOT NULL DEFAULT 'es-PY',
    timezone_iana           VARCHAR(60) NOT NULL DEFAULT 'America/Asuncion',

    -- Segundo Factor Global (MFA)
    mfa_enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_totp_secret_enc     TEXT,                           -- Cifrado AES-256-GCM (KMS)
    mfa_recovery_hashes     TEXT[] NOT NULL DEFAULT '{}',   -- 10 códigos respaldo (un solo uso)
    mfa_enrolled_at         TIMESTAMPTZ,

    -- Estado y Control de Bloqueo
    status                  VARCHAR(25) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'PENDING_VERIFICATION', 'LOCKED', 'SUSPENDED', 'DELETED')),
    failed_login_count      SMALLINT NOT NULL DEFAULT 0,
    locked_until            TIMESTAMPTZ,
    last_login_at           TIMESTAMPTZ,
    last_login_ip           INET,
    version                 INTEGER NOT NULL DEFAULT 1,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_accounts_handle ON iam_accounts (LOWER(handle));
CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_accounts_email  ON iam_accounts (LOWER(primary_email));

-- 2. Identidades Federadas Vinculadas (Google, Microsoft Entra ID, Atlassian)
CREATE TABLE IF NOT EXISTS iam_federated_identities (
    fed_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    provider                VARCHAR(25) NOT NULL
                            CHECK (provider IN ('GOOGLE', 'MICROSOFT_ENTRA', 'ATLASSIAN')),
    provider_tenant_id      VARCHAR(120),                   -- Entra Tenant ID ('tid') o Atlassian Cloud ID
    provider_subject_id     VARCHAR(255) NOT NULL,          -- Claim 'sub' / 'oid' inmutable del proveedor
    provider_email          VARCHAR(180) NOT NULL,
    email_verified_at_link  BOOLEAN NOT NULL DEFAULT TRUE,
    linked_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at            TIMESTAMPTZ,
    UNIQUE (provider, provider_subject_id)
);

CREATE INDEX IF NOT EXISTS idx_iam_fed_account ON iam_federated_identities (sitto_account_id);

-- 3. Passkeys / WebAuthn (MFA phishing-resistant)
CREATE TABLE IF NOT EXISTS iam_webauthn_credentials (
    credential_id           BYTEA PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    public_key_cose         BYTEA NOT NULL,
    sign_count              BIGINT NOT NULL DEFAULT 0,
    device_label            VARCHAR(100) NOT NULL,
    transports              VARCHAR(30)[] NOT NULL DEFAULT '{}',
    last_used_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Clientes OAuth 2.1 Registrados (Apps Independientes del Ecosistema)
CREATE TABLE IF NOT EXISTS iam_oauth_clients (
    client_id               VARCHAR(60) PRIMARY KEY,        -- 'sitto-workspaces' | 'sitto-erp'
    client_name             VARCHAR(100) NOT NULL,
    target_audience         VARCHAR(60) NOT NULL,           -- 'sitto-workspaces' | 'sitto-erp-gate'
    allowed_redirect_uris   TEXT[] NOT NULL,                -- Exact-match estricto (prohibido wildcards)
    allowed_origins         TEXT[] NOT NULL,
    backchannel_logout_uri  VARCHAR(500) NOT NULL,
    webhook_secret_enc      TEXT NOT NULL,                  -- AES-256-GCM para firma HMAC del logout
    access_token_ttl_sec    INTEGER NOT NULL DEFAULT 900,   -- 300s para 'sitto-erp-gate', 900s para 'sitto-workspaces'
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO iam_oauth_clients (
    client_id, client_name, target_audience, allowed_redirect_uris, allowed_origins,
    backchannel_logout_uri, webhook_secret_enc, access_token_ttl_sec, is_active
) VALUES
(
    'sitto-workspaces',
    'Sitto Workspaces',
    'sitto-workspaces',
    ARRAY['https://workspaces.sitto.app/auth/callback', 'http://localhost:3000/workspaces'],
    ARRAY['https://workspaces.sitto.app', 'http://localhost:3000'],
    'https://workspaces.sitto.app/api/v1/workspaces/backchannel-logout',
    'enc:sitto-workspaces-backchannel-secret',
    900,
    TRUE
),
(
    'sitto-erp',
    'Sitto ERP Gate',
    'sitto-erp-gate',
    ARRAY['https://erp.sitto.app/gate/callback', 'http://localhost:3000/erp/gate', 'http://localhost:3000/gate'],
    ARRAY['https://erp.sitto.app', 'http://localhost:3000'],
    'https://erp.sitto.app/api/v1/auth/backchannel-logout',
    'enc:sitto-erp-backchannel-secret',
    300,
    TRUE
)
ON CONFLICT (client_id) DO NOTHING;

-- 5. Códigos de Autorización OAuth 2.1 + PKCE (Vida 60s, un solo uso)
CREATE TABLE IF NOT EXISTS iam_authorization_codes (
    code_hash_sha256        CHAR(64) PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    client_id               VARCHAR(60) NOT NULL REFERENCES iam_oauth_clients(client_id),
    redirect_uri            TEXT NOT NULL,
    code_challenge          VARCHAR(128) NOT NULL,          -- S256 obligatorio
    auth_method_used        VARCHAR(25) NOT NULL,           -- 'PASSWORD', 'GOOGLE', 'MICROSOFT_ENTRA', 'ATLASSIAN'
    idp_tenant_id           VARCHAR(120),                   -- Entra Tenant ID si inició con Microsoft
    mfa_verified            BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_verified_at         TIMESTAMPTZ,
    nonce                   VARCHAR(128),
    is_used                 BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at              TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Refresh Tokens con Rotación por Familia (Token Family Reuse Detection)
CREATE TABLE IF NOT EXISTS iam_refresh_tokens (
    token_id                UUID PRIMARY KEY,
    family_id               UUID NOT NULL,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    client_id               VARCHAR(60) NOT NULL REFERENCES iam_oauth_clients(client_id),
    token_hash_sha256       CHAR(64) NOT NULL UNIQUE,
    auth_method_used        VARCHAR(25) NOT NULL,
    idp_tenant_id           VARCHAR(120),
    mfa_verified            BOOLEAN NOT NULL DEFAULT FALSE,
    user_agent              VARCHAR(300),
    ip_address              INET,
    is_revoked              BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_reason          VARCHAR(60),
    replaced_by_token_id    UUID,
    expires_at              TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iam_rt_family  ON iam_refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_iam_rt_account ON iam_refresh_tokens (sitto_account_id) WHERE is_revoked = FALSE;

-- 7. Claves de Firma Asimétricas JWKS (Rotación sin downtime)
CREATE TABLE IF NOT EXISTS iam_signing_keys (
    kid                     VARCHAR(64) PRIMARY KEY,        -- ej. 'sitto-iam-2026-q4'
    algorithm               VARCHAR(10) NOT NULL DEFAULT 'ES256' CHECK (algorithm IN ('ES256', 'RS256')),
    public_jwk_json         JSONB NOT NULL,
    private_pem_encrypted   TEXT NOT NULL,                  -- Cifrado vía KMS
    status                  VARCHAR(15) NOT NULL CHECK (status IN ('ACTIVE', 'VERIFY_ONLY', 'RETIRED')),
    activated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at              TIMESTAMPTZ NOT NULL
);

-- 8. Tokens de Verificación de Correo y Recuperación de Contraseña (Un solo uso)
CREATE TABLE IF NOT EXISTS iam_action_tokens (
    token_hash_sha256       CHAR(64) PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    action_type             VARCHAR(25) NOT NULL CHECK (action_type IN ('VERIFY_EMAIL', 'RESET_PASSWORD', 'CHANGE_EMAIL')),
    target_value            VARCHAR(180),
    is_used                 BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at              TIMESTAMPTZ NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Auditoría Inmutable de Seguridad IAM
CREATE TABLE IF NOT EXISTS iam_security_audit_log (
    event_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sitto_account_id        UUID,
    client_id               VARCHAR(60),
    event_type              VARCHAR(40) NOT NULL
                            CHECK (event_type IN (
                                'REGISTER', 'EMAIL_VERIFIED', 'LOGIN_SUCCESS', 'LOGIN_FAILED',
                                'OAUTH_LINKED', 'OAUTH_UNLINKED', 'PASSWORD_CHANGED', 'PASSWORD_RESET',
                                'MFA_ENABLED', 'MFA_VERIFIED', 'MFA_DISABLED',
                                'TOKEN_EXCHANGED', 'TOKEN_REUSE_DETECTED', 'LOGOUT_GLOBAL', 'ACCOUNT_LOCKED'
                            )),
    provider                VARCHAR(25),
    ip_address              INET,
    user_agent              VARCHAR(300),
    metadata_json           JSONB NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Perfil Operativo Extendido Sitto ID
CREATE TABLE IF NOT EXISTS iam_account_profiles (
    sitto_account_id        UUID PRIMARY KEY REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    rol_operativo           VARCHAR(30) NOT NULL DEFAULT 'LIDER_EQUIPO',
    especialidad            VARCHAR(120) NOT NULL DEFAULT 'Integrante operativo',
    area                    VARCHAR(120) NOT NULL DEFAULT 'Operaciones',
    equipo_nombre           VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
    zona_preferida          VARCHAR(40) NOT NULL DEFAULT 'OFICINA_PROPIA',
    horario_habitual        VARCHAR(60) NOT NULL DEFAULT '08:00 a 17:00',
    avatar_url              TEXT,
    bio                     TEXT NOT NULL DEFAULT '',
    skills_json             JSONB NOT NULL DEFAULT '[]',
    phone_private           VARCHAR(40),
    privacy_settings_json   JSONB NOT NULL DEFAULT '{"showEmailInProjects":true,"showZoneInProjects":true,"showScheduleInProjects":true,"showBioInDirectory":true}',
    active_org_id           UUID,
    account_preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Sesiones Web Revocables Sitto ID (solo hash SHA-256 en BD)
CREATE TABLE IF NOT EXISTS iam_sessions (
    session_id                UUID PRIMARY KEY,
    sitto_account_id          UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    token_hash_sha256         CHAR(64) NOT NULL UNIQUE,
    refresh_token_hash_sha256 CHAR(64),
    ip_address                INET,
    user_agent                VARCHAR(300),
    expires_at                TIMESTAMPTZ NOT NULL,
    refresh_expires_at        TIMESTAMPTZ,
    last_seen_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at                TIMESTAMPTZ,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE iam_sessions ADD COLUMN IF NOT EXISTS refresh_token_hash_sha256 CHAR(64);
ALTER TABLE iam_sessions ADD COLUMN IF NOT EXISTS refresh_expires_at TIMESTAMPTZ;
ALTER TABLE iam_sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_sessions_refresh_hash
  ON iam_sessions (refresh_token_hash_sha256)
  WHERE refresh_token_hash_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_iam_sessions_account ON iam_sessions (sitto_account_id) WHERE revoked_at IS NULL;

-- 12. Entidades / Empresas / Workspaces Vinculados al Ecosistema Sitto ID
CREATE TABLE IF NOT EXISTS iam_organizations (
    org_id                  UUID PRIMARY KEY,
    org_slug                VARCHAR(64) NOT NULL UNIQUE,
    legal_name              VARCHAR(180) NOT NULL,
    tax_id                  VARCHAR(40),
    sector_py               VARCHAR(40) NOT NULL DEFAULT 'SERVICIOS',
    erp_company_id          BIGINT,
    organization_size       VARCHAR(32) NOT NULL DEFAULT '1-10',
    timezone_iana           VARCHAR(60) NOT NULL DEFAULT 'America/Asuncion',
    logo_url                VARCHAR(500),
    workspace_settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_by              UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_org_slug_ci ON iam_organizations (LOWER(org_slug));

-- 13. Relación Miembro <-> Empresa y Roles Funcionales (Sitto ID + Plane Roles)
CREATE TABLE IF NOT EXISTS iam_organization_members (
    org_id                  UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    company_role            VARCHAR(25) NOT NULL DEFAULT 'COLABORADOR'
                            CHECK (company_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR', 'GUEST')),
    job_title               VARCHAR(120) NOT NULL DEFAULT 'Integrante',
    department              VARCHAR(120) NOT NULL DEFAULT 'Operaciones',
    team_name               VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'INVITED', 'SUSPENDED')),
    invited_by              UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
    joined_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, sitto_account_id)
);
CREATE INDEX IF NOT EXISTS idx_iam_org_members_account ON iam_organization_members (sitto_account_id);

-- 14. Invitaciones Corporativas Seguras (solo SHA-256 almacenado)
CREATE TABLE IF NOT EXISTS iam_organization_invites (
    invite_id               UUID PRIMARY KEY,
    org_id                  UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
    token_hash_sha256       CHAR(64) NOT NULL UNIQUE,
    token_hint              VARCHAR(20) NOT NULL,
    target_email            VARCHAR(180),
    target_handle           VARCHAR(32),
    preset_role             VARCHAR(25) NOT NULL DEFAULT 'COLABORADOR'
                            CHECK (preset_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR', 'GUEST')),
    team_name               VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
    max_uses                INT NOT NULL DEFAULT 5 CHECK (max_uses >= 1),
    current_uses            INT NOT NULL DEFAULT 0 CHECK (current_uses >= 0),
    status                  VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                            CHECK (status IN ('PENDING', 'REDEEMED', 'REVOKED', 'EXPIRED', 'DECLINED')),
    expires_at              TIMESTAMPTZ NOT NULL,
    created_by              UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Bitácora Inmutable de Cambios de Roles y Miembros de Empresa
CREATE TABLE IF NOT EXISTS iam_org_audit_log (
    audit_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id                  UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
    actor_account_id        UUID,
    target_account_id       UUID,
    action                  VARCHAR(50) NOT NULL,
    details_json            JSONB NOT NULL DEFAULT '{}',
    ip_address              INET,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Evolución Idempotente Arquitectura de Cuenta & Workspaces estilo Plane
ALTER TABLE iam_organizations ADD COLUMN IF NOT EXISTS organization_size VARCHAR(32) NOT NULL DEFAULT '1-10';
ALTER TABLE iam_organizations ADD COLUMN IF NOT EXISTS timezone_iana VARCHAR(60) NOT NULL DEFAULT 'America/Asuncion';
ALTER TABLE iam_organizations ADD COLUMN IF NOT EXISTS logo_url VARCHAR(500);
ALTER TABLE iam_organizations ADD COLUMN IF NOT EXISTS workspace_settings_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS active_org_id UUID;
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS account_preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE
    c RECORD;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_account_profiles'::regclass
           AND conname = 'fk_iam_account_profiles_active_org'
    ) THEN
        ALTER TABLE iam_account_profiles
            ADD CONSTRAINT fk_iam_account_profiles_active_org
            FOREIGN KEY (active_org_id) REFERENCES iam_organizations(org_id) ON DELETE SET NULL;
    END IF;

    FOR c IN
        SELECT conname, pg_get_constraintdef(oid) AS def
          FROM pg_constraint
         WHERE conrelid = 'iam_organization_members'::regclass
           AND contype = 'c'
    LOOP
        IF c.def ILIKE '%company_role%' AND c.def NOT ILIKE '%GUEST%' THEN
            EXECUTE format('ALTER TABLE iam_organization_members DROP CONSTRAINT IF EXISTS %I', c.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_organization_members'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%GUEST%'
    ) THEN
        ALTER TABLE iam_organization_members DROP CONSTRAINT IF EXISTS chk_iam_org_members_company_role;
        ALTER TABLE iam_organization_members
            ADD CONSTRAINT chk_iam_org_members_company_role
            CHECK (company_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR', 'GUEST'));
    END IF;

    FOR c IN
        SELECT conname, pg_get_constraintdef(oid) AS def
          FROM pg_constraint
         WHERE conrelid = 'iam_organization_invites'::regclass
           AND contype = 'c'
    LOOP
        IF (c.def ILIKE '%preset_role%' AND c.def NOT ILIKE '%GUEST%')
           OR (c.def ILIKE '%status%' AND c.def NOT ILIKE '%DECLINED%') THEN
            EXECUTE format('ALTER TABLE iam_organization_invites DROP CONSTRAINT IF EXISTS %I', c.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_organization_invites'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%GUEST%'
    ) THEN
        ALTER TABLE iam_organization_invites DROP CONSTRAINT IF EXISTS chk_iam_org_invites_preset_role;
        ALTER TABLE iam_organization_invites
            ADD CONSTRAINT chk_iam_org_invites_preset_role
            CHECK (preset_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR', 'GUEST'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_organization_invites'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%DECLINED%'
    ) THEN
        ALTER TABLE iam_organization_invites DROP CONSTRAINT IF EXISTS chk_iam_org_invites_status;
        ALTER TABLE iam_organization_invites
            ADD CONSTRAINT chk_iam_org_invites_status
            CHECK (status IN ('PENDING', 'REDEEMED', 'REVOKED', 'EXPIRED', 'DECLINED'));
    END IF;
END $$;

-- 17. Evolución Idempotente Sitto ID Center (Estados, Perfil, Facturación PY, KYC, MFA, Privacidad 3 Ejes, Suscripciones)
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS platform_role VARCHAR(25) NOT NULL DEFAULT 'USER';
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS status_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ;
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(25) NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS kyc_level VARCHAR(25) NOT NULL DEFAULT 'BASIC';
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS account_tier VARCHAR(25) NOT NULL DEFAULT 'PERSONAL';

ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS display_title VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS avatar_accent VARCHAR(20) NOT NULL DEFAULT '#6E8B14';
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS cover_style VARCHAR(30) NOT NULL DEFAULT 'OBSIDIAN_GRID';
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS ui_preferences_json JSONB NOT NULL DEFAULT '{"theme":"DARK","density":"COMFORTABLE","textScale":"NORMAL"}'::jsonb;
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS notification_preferences_json JSONB NOT NULL DEFAULT '{"securityEmails":true,"productUpdates":false,"orgInvites":true,"taskDigest":true}'::jsonb;

CREATE TABLE IF NOT EXISTS iam_account_billing (
    sitto_account_id        UUID PRIMARY KEY REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    taxpayer_type           VARCHAR(25) NOT NULL DEFAULT 'NO_CONTRIBUYENTE'
                            CHECK (taxpayer_type IN ('PERSONA_FISICA', 'PERSONA_JURIDICA', 'NO_CONTRIBUYENTE')),
    legal_name              VARCHAR(180) NOT NULL DEFAULT '',
    ruc                     VARCHAR(32),
    ruc_dv                  VARCHAR(4),
    fiscal_address          VARCHAR(240) NOT NULL DEFAULT '',
    city                    VARCHAR(100) NOT NULL DEFAULT 'Asunción',
    department              VARCHAR(100) NOT NULL DEFAULT 'Capital',
    country_code            CHAR(2) NOT NULL DEFAULT 'PY',
    billing_email           VARCHAR(180),
    billing_phone           VARCHAR(40),
    invoice_notes           TEXT NOT NULL DEFAULT '',
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iam_account_kyc (
    kyc_id                  UUID PRIMARY KEY,
    sitto_account_id        UUID NOT NULL UNIQUE REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    document_type           VARCHAR(25) NOT NULL
                            CHECK (document_type IN ('CI_PY', 'PASAPORTE', 'RUC_EMPRESA')),
    document_number_enc     TEXT NOT NULL,
    document_last4          VARCHAR(8) NOT NULL,
    issuing_country         CHAR(2) NOT NULL DEFAULT 'PY',
    full_legal_name         VARCHAR(180) NOT NULL,
    birth_or_incorporation_date DATE,
    requested_level         VARCHAR(25) NOT NULL DEFAULT 'VERIFIED_IDENTITY'
                            CHECK (requested_level IN ('BASIC', 'VERIFIED_IDENTITY', 'VERIFIED_BUSINESS')),
    status                  VARCHAR(25) NOT NULL DEFAULT 'PENDING_REVIEW'
                            CHECK (status IN ('UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED')),
    rejection_reason        TEXT,
    reviewed_by             UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
    submitted_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at             TIMESTAMPTZ,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS iam_mfa_challenges (
    challenge_id            UUID PRIMARY KEY,
    token_hash_sha256       CHAR(64) NOT NULL UNIQUE,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    ip_address              INET,
    user_agent              VARCHAR(300),
    attempts                SMALLINT NOT NULL DEFAULT 0,
    expires_at              TIMESTAMPTZ NOT NULL,
    consumed_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iam_mfa_challenges_account ON iam_mfa_challenges (sitto_account_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS iam_account_consents (
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    consent_key             VARCHAR(60) NOT NULL,
    granted                 BOOLEAN NOT NULL,
    policy_version          VARCHAR(20) NOT NULL DEFAULT '2026.1',
    source                  VARCHAR(30) NOT NULL DEFAULT 'SITTO_ID_CENTER',
    ip_address              INET,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (sitto_account_id, consent_key)
);

CREATE TABLE IF NOT EXISTS iam_third_party_grants (
    grant_id                UUID PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    partner_key             VARCHAR(80) NOT NULL,
    partner_name            VARCHAR(140) NOT NULL,
    partner_category        VARCHAR(40) NOT NULL DEFAULT 'INTEGRATION',
    scopes_json             JSONB NOT NULL DEFAULT '[]'::jsonb,
    shared_fields_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
    granted_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_accessed_at        TIMESTAMPTZ,
    expires_at              TIMESTAMPTZ,
    revoked_at              TIMESTAMPTZ,
    revoked_reason          VARCHAR(160)
);

CREATE INDEX IF NOT EXISTS idx_iam_third_party_account_status ON iam_third_party_grants (sitto_account_id, status);

CREATE TABLE IF NOT EXISTS iam_account_status_history (
    history_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    prev_status             VARCHAR(25),
    next_status             VARCHAR(25) NOT NULL,
    reason                  TEXT NOT NULL DEFAULT '',
    actor_account_id        UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
    ip_address              INET,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iam_status_history_account ON iam_account_status_history (sitto_account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS iam_account_subscriptions (
    account_sub_id          UUID PRIMARY KEY,
    sitto_account_id        UUID NOT NULL UNIQUE REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    plan_code               VARCHAR(25) NOT NULL DEFAULT 'FREE'
                            CHECK (plan_code IN ('FREE', 'CORE', 'PRO', 'ENTERPRISE')),
    status                  VARCHAR(25) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'TRIAL', 'PAST_DUE', 'SUSPENDED', 'CANCELLED')),
    erp_access_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    workspaces_access_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    valid_from              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_until             TIMESTAMPTZ,
    activation_channel      VARCHAR(30) NOT NULL DEFAULT 'SELF_FREE',
    notes                   TEXT NOT NULL DEFAULT '',
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
    c RECORD;
BEGIN
    FOR c IN
        SELECT conname, pg_get_constraintdef(oid) AS def
          FROM pg_constraint
         WHERE conrelid = 'iam_accounts'::regclass
           AND contype = 'c'
    LOOP
        IF c.def ILIKE '%status%' AND c.def ILIKE '%PENDING_VERIFICATION%' AND c.def NOT ILIKE '%DEACTIVATED%' THEN
            EXECUTE format('ALTER TABLE iam_accounts DROP CONSTRAINT IF EXISTS %I', c.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_accounts'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%DEACTIVATED%'
    ) THEN
        ALTER TABLE iam_accounts DROP CONSTRAINT IF EXISTS chk_iam_accounts_status;
        ALTER TABLE iam_accounts
            ADD CONSTRAINT chk_iam_accounts_status
            CHECK (status IN ('ACTIVE', 'PENDING_VERIFICATION', 'LOCKED', 'SUSPENDED', 'DEACTIVATED', 'DELETED'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_accounts'::regclass
           AND conname = 'chk_iam_accounts_platform_role'
    ) THEN
        ALTER TABLE iam_accounts
            ADD CONSTRAINT chk_iam_accounts_platform_role
            CHECK (platform_role IN ('USER', 'PLATFORM_OPERATOR', 'PLATFORM_ADMIN'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_accounts'::regclass
           AND conname = 'chk_iam_accounts_kyc_status'
    ) THEN
        ALTER TABLE iam_accounts
            ADD CONSTRAINT chk_iam_accounts_kyc_status
            CHECK (kyc_status IN ('UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_accounts'::regclass
           AND conname = 'chk_iam_accounts_kyc_level'
    ) THEN
        ALTER TABLE iam_accounts
            ADD CONSTRAINT chk_iam_accounts_kyc_level
            CHECK (kyc_level IN ('BASIC', 'VERIFIED_IDENTITY', 'VERIFIED_BUSINESS'));
    END IF;

    FOR c IN
        SELECT conname, pg_get_constraintdef(oid) AS def
          FROM pg_constraint
         WHERE conrelid = 'iam_security_audit_log'::regclass
           AND contype = 'c'
    LOOP
        IF c.def ILIKE '%event_type%' AND c.def NOT ILIKE '%THIRD_PARTY_GRANT_REVOKED%' THEN
            EXECUTE format('ALTER TABLE iam_security_audit_log DROP CONSTRAINT IF EXISTS %I', c.conname);
        END IF;
    END LOOP;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'iam_security_audit_log'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ILIKE '%THIRD_PARTY_GRANT_REVOKED%'
    ) THEN
        ALTER TABLE iam_security_audit_log DROP CONSTRAINT IF EXISTS chk_iam_security_audit_event_type;
        ALTER TABLE iam_security_audit_log
            ADD CONSTRAINT chk_iam_security_audit_event_type
            CHECK (event_type IN (
                'REGISTER', 'EMAIL_VERIFIED', 'LOGIN_SUCCESS', 'LOGIN_FAILED',
                'OAUTH_LINKED', 'OAUTH_UNLINKED', 'PASSWORD_CHANGED', 'PASSWORD_RESET',
                'MFA_ENABLED', 'MFA_VERIFIED', 'MFA_DISABLED',
                'TOKEN_EXCHANGED', 'TOKEN_REUSE_DETECTED', 'LOGOUT_GLOBAL', 'ACCOUNT_LOCKED',
                'ACCOUNT_STATUS_CHANGED', 'KYC_SUBMITTED', 'KYC_REVIEWED',
                'BILLING_UPDATED', 'CONSENT_UPDATED', 'THIRD_PARTY_GRANT_CREATED',
                'THIRD_PARTY_GRANT_REVOKED', 'DATA_EXPORTED', 'MFA_RECOVERY_USED', 'PROFILE_UPDATED'
            ));
    END IF;
END $$;

ALTER TABLE iam_account_subscriptions
    ALTER COLUMN erp_access_enabled SET DEFAULT FALSE;

ALTER TABLE iam_accounts
    ALTER COLUMN avatar_url TYPE TEXT;

ALTER TABLE iam_account_profiles
    ALTER COLUMN avatar_url TYPE TEXT;

ALTER TABLE iam_organizations
    ADD COLUMN IF NOT EXISTS brand_color VARCHAR(16) NOT NULL DEFAULT '#6E8B14';

ALTER TABLE iam_organizations
    ALTER COLUMN logo_url TYPE TEXT;

-- ============================================================================
-- SITTO WORKSPACES — ESQUEMA POSTGRESQL DEDICADO Y DESACOPLADO (sitto_workspaces_db)
-- Prefijos estrictos: ws_* (Workspaces, Proyectos, Tareas, Espacios, Reservas)
--                     wal_* (Sitto Wallet Personal, Corporativa y por Proyecto)
-- Referencia a sitto_iam_db únicamente por UUIDs (sitto_account_id / org_id).
-- CERO tablas adm_*, fin_* o iam_*.
-- ============================================================================

-- 1. Proyectos independientes (personales o vinculados a una organización)
CREATE TABLE IF NOT EXISTS ws_projects (
    project_id          UUID PRIMARY KEY,
    org_id              UUID,
    owner_account_id    UUID NOT NULL,
    code                VARCHAR(16) NOT NULL,
    name                VARCHAR(160) NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    color               VARCHAR(16) NOT NULL DEFAULT '#6E8B14',
    budget_pyg          BIGINT NOT NULL DEFAULT 0 CHECK (budget_pyg >= 0),
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    visibility          VARCHAR(20) NOT NULL DEFAULT 'PRIVATE',
    start_date          DATE,
    target_date         DATE,
    milestones_json     JSONB NOT NULL DEFAULT '[]',
    erp_project_ref     VARCHAR(64),
    version             INT NOT NULL DEFAULT 1,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ws_projects ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) NOT NULL DEFAULT 'PRIVATE';
ALTER TABLE ws_projects ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE ws_projects ADD COLUMN IF NOT EXISTS target_date DATE;
ALTER TABLE ws_projects ADD COLUMN IF NOT EXISTS milestones_json JSONB NOT NULL DEFAULT '[]';
ALTER TABLE ws_projects ADD COLUMN IF NOT EXISTS erp_project_ref VARCHAR(64);
ALTER TABLE ws_projects ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

DO $$
DECLARE
    c RECORD;
BEGIN
    FOR c IN
        SELECT conname, pg_get_constraintdef(oid) AS def
          FROM pg_constraint
         WHERE conrelid = 'ws_projects'::regclass
           AND contype = 'c'
    LOOP
        IF c.def ~* '\mstatus\M' OR c.def ~* '\mvisibility\M' THEN
            EXECUTE format('ALTER TABLE ws_projects DROP CONSTRAINT IF EXISTS %I', c.conname);
        END IF;
    END LOOP;

    ALTER TABLE ws_projects
        ADD CONSTRAINT chk_ws_projects_status
        CHECK (status IN ('ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'));
    ALTER TABLE ws_projects
        ADD CONSTRAINT chk_ws_projects_visibility
        CHECK (visibility IN ('PRIVATE', 'TEAM', 'ORGANIZATION'));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_projects_org_code
    ON ws_projects (org_id, LOWER(code)) WHERE org_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_projects_owner_code
    ON ws_projects (owner_account_id, LOWER(code)) WHERE org_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_ws_projects_owner ON ws_projects (owner_account_id);

-- 2. Miembros por proyecto y su modalidad de trabajo
CREATE TABLE IF NOT EXISTS ws_project_members (
    project_id            UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    sitto_account_id      UUID NOT NULL,
    project_role          VARCHAR(20) NOT NULL DEFAULT 'MEMBER',
    work_modality         VARCHAR(20) NOT NULL DEFAULT 'HIBRIDO'
                          CHECK (work_modality IN ('OFICINA', 'REMOTO', 'COWORKING', 'HIBRIDO')),
    weekly_schedule_json  JSONB NOT NULL DEFAULT '{}',
    joined_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, sitto_account_id)
);

DO $$
DECLARE
    c RECORD;
BEGIN
    FOR c IN
        SELECT conname, pg_get_constraintdef(oid) AS def
          FROM pg_constraint
         WHERE conrelid = 'ws_project_members'::regclass
           AND contype = 'c'
    LOOP
        IF c.def ~* '\mproject_role\M' THEN
            EXECUTE format('ALTER TABLE ws_project_members DROP CONSTRAINT IF EXISTS %I', c.conname);
        END IF;
    END LOOP;

    ALTER TABLE ws_project_members
        ADD CONSTRAINT chk_ws_project_members_role
        CHECK (project_role IN ('ADMIN', 'LEAD', 'EDITOR', 'COLLABORATOR', 'MEMBER', 'VIEWER'));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_ws_project_members_account ON ws_project_members (sitto_account_id);

-- 2B. Tableros Kanban por proyecto y columnas personalizables con WIP
CREATE TABLE IF NOT EXISTS ws_kanban_boards (
    board_id            UUID PRIMARY KEY,
    project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    name                VARCHAR(120) NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    is_default          BOOLEAN NOT NULL DEFAULT FALSE,
    position            INT NOT NULL DEFAULT 0,
    created_by          UUID NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_kanban_boards_project
    ON ws_kanban_boards (project_id, position, created_at);

CREATE TABLE IF NOT EXISTS ws_kanban_columns (
    column_id           UUID PRIMARY KEY,
    board_id            UUID NOT NULL REFERENCES ws_kanban_boards(board_id) ON DELETE CASCADE,
    project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    name                VARCHAR(80) NOT NULL,
    mapped_status       VARCHAR(20) NOT NULL DEFAULT 'TODO'
                        CHECK (mapped_status IN ('BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED', 'DONE')),
    color               VARCHAR(24) NOT NULL DEFAULT '#6E8B14',
    wip_limit           INT CHECK (wip_limit IS NULL OR wip_limit > 0),
    wip_mode            VARCHAR(12) NOT NULL DEFAULT 'WARN'
                        CHECK (wip_mode IN ('WARN', 'STRICT')),
    position            INT NOT NULL DEFAULT 0,
    is_done_column      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_kanban_columns_board ON ws_kanban_columns (board_id, position);
CREATE INDEX IF NOT EXISTS idx_ws_kanban_columns_project ON ws_kanban_columns (project_id, mapped_status);

-- 3. Tareas Kanban/Lista/Subtareas por proyecto
CREATE TABLE IF NOT EXISTS ws_tasks (
    task_id           UUID PRIMARY KEY,
    project_id        UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    parent_task_id    UUID REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    board_id          UUID REFERENCES ws_kanban_boards(board_id) ON DELETE SET NULL,
    column_id         UUID REFERENCES ws_kanban_columns(column_id) ON DELETE SET NULL,
    code              VARCHAR(24) NOT NULL,
    title             VARCHAR(200) NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    status            VARCHAR(20) NOT NULL DEFAULT 'TODO'
                      CHECK (status IN ('BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED')),
    priority          VARCHAR(16) NOT NULL DEFAULT 'MEDIUM'
                      CHECK (priority IN ('URGENT', 'HIGH', 'MEDIUM', 'LOW')),
    area_tag          VARCHAR(60) NOT NULL DEFAULT 'General',
    labels_json       JSONB NOT NULL DEFAULT '[]',
    start_at          TIMESTAMPTZ,
    due_at            TIMESTAMPTZ,
    position          INT NOT NULL DEFAULT 0,
    checklist_json    JSONB NOT NULL DEFAULT '[]',
    version           INT NOT NULL DEFAULT 1,
    created_by        UUID NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, code)
);

ALTER TABLE ws_tasks ADD COLUMN IF NOT EXISTS parent_task_id UUID REFERENCES ws_tasks(task_id) ON DELETE CASCADE;
ALTER TABLE ws_tasks ADD COLUMN IF NOT EXISTS board_id UUID REFERENCES ws_kanban_boards(board_id) ON DELETE SET NULL;
ALTER TABLE ws_tasks ADD COLUMN IF NOT EXISTS column_id UUID REFERENCES ws_kanban_columns(column_id) ON DELETE SET NULL;
ALTER TABLE ws_tasks ADD COLUMN IF NOT EXISTS labels_json JSONB NOT NULL DEFAULT '[]';
ALTER TABLE ws_tasks ADD COLUMN IF NOT EXISTS start_at TIMESTAMPTZ;
ALTER TABLE ws_tasks ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_ws_tasks_project_status ON ws_tasks (project_id, status, position);
CREATE INDEX IF NOT EXISTS idx_ws_tasks_parent ON ws_tasks (parent_task_id) WHERE parent_task_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ws_tasks_column_pos ON ws_tasks (column_id, position) WHERE column_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ws_tasks_col_active_sort ON ws_tasks (column_id, sort_order, created_at, task_id) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ws_tasks_project_due ON ws_tasks (project_id, due_at);

-- 4. Responsables asignados a cada tarea
CREATE TABLE IF NOT EXISTS ws_task_assignees (
    task_id           UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    sitto_account_id  UUID NOT NULL,
    assigned_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (task_id, sitto_account_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_task_assignees_account ON ws_task_assignees (sitto_account_id);

-- 5. Links y archivos adjuntos por tarea
CREATE TABLE IF NOT EXISTS ws_task_attachments (
    attachment_id     UUID PRIMARY KEY,
    task_id           UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    kind              VARCHAR(16) NOT NULL DEFAULT 'LINK'
                      CHECK (kind IN ('LINK', 'FILE', 'IMAGE')),
    title             VARCHAR(180) NOT NULL,
    url               TEXT NOT NULL,
    mime_type         VARCHAR(120),
    size_bytes        INT CHECK (size_bytes IS NULL OR size_bytes >= 0),
    original_size_bytes INT CHECK (original_size_bytes IS NULL OR original_size_bytes >= 0),
    content_encoding  VARCHAR(16) NOT NULL DEFAULT 'identity',
    file_data         BYTEA,
    created_by        UUID NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ws_task_attachments ADD COLUMN IF NOT EXISTS mime_type VARCHAR(120);
ALTER TABLE ws_task_attachments ADD COLUMN IF NOT EXISTS size_bytes INT;
ALTER TABLE ws_task_attachments ADD COLUMN IF NOT EXISTS original_size_bytes INT;
ALTER TABLE ws_task_attachments ADD COLUMN IF NOT EXISTS content_encoding VARCHAR(16) NOT NULL DEFAULT 'identity';
ALTER TABLE ws_task_attachments ADD COLUMN IF NOT EXISTS file_data BYTEA;

-- 6. Foro / comentarios contextuales por tarea
CREATE TABLE IF NOT EXISTS ws_task_comments (
    comment_id        UUID PRIMARY KEY,
    task_id           UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    author_account_id UUID NOT NULL,
    body              TEXT NOT NULL,
    parent_comment_id UUID REFERENCES ws_task_comments(comment_id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_task_comments_task ON ws_task_comments (task_id, created_at);

-- 7. Catálogo de espacios administrados / aliados (con coordenadas GPS reales)
CREATE TABLE IF NOT EXISTS ws_spaces (
    space_id              UUID PRIMARY KEY,
    code                  VARCHAR(32) NOT NULL UNIQUE,
    name                  VARCHAR(160) NOT NULL,
    category              VARCHAR(30) NOT NULL
                          CHECK (category IN ('COWORKING', 'OFICINA_PRIVADA', 'CAFETERIA', 'OTROS')),
    zone                  VARCHAR(120) NOT NULL,
    address               VARCHAR(220) NOT NULL,
    lat                   DOUBLE PRECISION NOT NULL,
    lng                   DOUBLE PRECISION NOT NULL,
    hours_label           VARCHAR(60) NOT NULL,
    hours_json            JSONB NOT NULL DEFAULT '{}',
    total_seats           INT NOT NULL CHECK (total_seats > 0),
    wifi_mbps             INT NOT NULL DEFAULT 200 CHECK (wifi_mbps >= 0),
    amenities_json        JSONB NOT NULL DEFAULT '[]',
    benefit_summary       TEXT NOT NULL DEFAULT '',
    walk_in_without_wallet BOOLEAN NOT NULL DEFAULT FALSE,
    commission_bps        INT NOT NULL DEFAULT 1000 CHECK (commission_bps BETWEEN 500 AND 1800),
    active                BOOLEAN NOT NULL DEFAULT TRUE,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Galería de fotos por espacio
CREATE TABLE IF NOT EXISTS ws_space_photos (
    photo_id          UUID PRIMARY KEY,
    space_id          UUID NOT NULL REFERENCES ws_spaces(space_id) ON DELETE CASCADE,
    url               TEXT NOT NULL,
    caption           VARCHAR(200) NOT NULL DEFAULT '',
    sort_order        SMALLINT NOT NULL DEFAULT 0,
    is_cover          BOOLEAN NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_space_photos_space ON ws_space_photos (space_id, sort_order);

-- 9. Tarifas habilitadas por espacio
CREATE TABLE IF NOT EXISTS ws_space_rates (
    rate_id           UUID PRIMARY KEY,
    space_id          UUID NOT NULL REFERENCES ws_spaces(space_id) ON DELETE CASCADE,
    rate_type         VARCHAR(24) NOT NULL
                      CHECK (rate_type IN ('DAY_PASS', 'HALF_DAY', 'HOUR_ROOM', 'CAFE_BENEFIT')),
    label             VARCHAR(120) NOT NULL,
    price_pyg         BIGINT NOT NULL CHECK (price_pyg >= 0),
    requires_wallet   BOOLEAN NOT NULL DEFAULT TRUE,
    min_seats         INT NOT NULL DEFAULT 1 CHECK (min_seats >= 1),
    max_seats         INT NOT NULL DEFAULT 10,
    active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (max_seats >= min_seats)
);

CREATE INDEX IF NOT EXISTS idx_ws_space_rates_space ON ws_space_rates (space_id, active);

-- 10. Reservas de espacios vinculadas a Sitto Wallet
CREATE TABLE IF NOT EXISTS ws_reservations (
    reservation_id      UUID PRIMARY KEY,
    reservation_code    VARCHAR(32) NOT NULL UNIQUE,
    space_id            UUID NOT NULL REFERENCES ws_spaces(space_id) ON DELETE RESTRICT,
    rate_id             UUID REFERENCES ws_space_rates(rate_id) ON DELETE SET NULL,
    project_id          UUID REFERENCES ws_projects(project_id) ON DELETE SET NULL,
    org_id              UUID,
    booked_by_account_id UUID NOT NULL,
    wallet_id           UUID NOT NULL,
    scheduled_date      DATE NOT NULL,
    start_time          TIME NOT NULL,
    end_time            TIME NOT NULL,
    seats_count         INT NOT NULL CHECK (seats_count > 0),
    total_pyg           BIGINT NOT NULL CHECK (total_pyg >= 0),
    commission_bps      INT NOT NULL DEFAULT 1000 CHECK (commission_bps BETWEEN 500 AND 1800),
    status              VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED'
                        CHECK (status IN ('CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_reservations_space_date ON ws_reservations (space_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_ws_reservations_booked_by ON ws_reservations (booked_by_account_id);

-- 11. Asistentes nominales y pases QR/PIN por reserva
CREATE TABLE IF NOT EXISTS ws_reservation_attendees (
    attendee_id       UUID PRIMARY KEY,
    reservation_id    UUID NOT NULL REFERENCES ws_reservations(reservation_id) ON DELETE CASCADE,
    sitto_account_id  UUID,
    guest_name        VARCHAR(150) NOT NULL,
    guest_email       VARCHAR(180),
    pass_code         VARCHAR(40) NOT NULL UNIQUE,
    pin_hash_sha256   CHAR(64) NOT NULL,
    check_in_at       TIMESTAMPTZ,
    check_out_at      TIMESTAMPTZ,
    status            VARCHAR(20) NOT NULL DEFAULT 'ASSIGNED'
                      CHECK (status IN ('ASSIGNED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Visitas Walk-In sin Wallet en Cafeterías
CREATE TABLE IF NOT EXISTS ws_walkin_visits (
    visit_id          UUID PRIMARY KEY,
    space_id          UUID NOT NULL REFERENCES ws_spaces(space_id) ON DELETE RESTRICT,
    sitto_account_id  UUID NOT NULL,
    pass_code         VARCHAR(40) NOT NULL UNIQUE,
    benefit_applied   VARCHAR(200) NOT NULL,
    consumed_ref_pyg  BIGINT NOT NULL DEFAULT 0 CHECK (consumed_ref_pyg >= 0),
    commission_bps    INT NOT NULL DEFAULT 800 CHECK (commission_bps BETWEEN 500 AND 1800),
    check_in_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    check_out_at      TIMESTAMPTZ,
    status            VARCHAR(20) NOT NULL DEFAULT 'CHECKED_IN'
                      CHECK (status IN ('CHECKED_IN', 'CHECKED_OUT'))
);

-- 13. Cuentas de Sitto Wallet (Personal, Organización o Proyecto)
CREATE TABLE IF NOT EXISTS wal_accounts (
    wallet_id             UUID PRIMARY KEY,
    owner_type            VARCHAR(20) NOT NULL
                          CHECK (owner_type IN ('USER', 'ORGANIZATION', 'PROJECT')),
    owner_id              UUID NOT NULL,
    label                 VARCHAR(120) NOT NULL,
    currency              CHAR(3) NOT NULL DEFAULT 'PYG',
    balance_available_pyg BIGINT NOT NULL DEFAULT 0 CHECK (balance_available_pyg >= 0),
    balance_held_pyg      BIGINT NOT NULL DEFAULT 0 CHECK (balance_held_pyg >= 0),
    status                VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'
                          CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
    version               INT NOT NULL DEFAULT 1,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_type, owner_id)
);

-- 14. Ledger inmutable de movimientos Wallet
CREATE TABLE IF NOT EXISTS wal_ledger_entries (
    entry_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    wallet_id         UUID NOT NULL REFERENCES wal_accounts(wallet_id) ON DELETE RESTRICT,
    entry_type        VARCHAR(24) NOT NULL
                      CHECK (entry_type IN ('TOPUP_CREDIT', 'HOLD_LOCK', 'HOLD_SETTLE', 'HOLD_RELEASE', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT')),
    amount_pyg        BIGINT NOT NULL CHECK (amount_pyg > 0),
    balance_after_pyg BIGINT NOT NULL CHECK (balance_after_pyg >= 0),
    held_after_pyg    BIGINT NOT NULL CHECK (held_after_pyg >= 0),
    ref_type          VARCHAR(40),
    ref_id            VARCHAR(64),
    idempotency_key   VARCHAR(100) UNIQUE,
    actor_account_id  UUID NOT NULL,
    memo              VARCHAR(250) NOT NULL,
    entry_hash_sha256 CHAR(64) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wal_ledger_wallet ON wal_ledger_entries (wallet_id, created_at DESC);

-- 15. Solicitudes de recarga por transferencia bancaria + WhatsApp Corporativo
CREATE TABLE IF NOT EXISTS wal_topup_requests (
    topup_id              UUID PRIMARY KEY,
    wallet_id             UUID NOT NULL REFERENCES wal_accounts(wallet_id) ON DELETE RESTRICT,
    requested_by_account_id UUID NOT NULL,
    amount_pyg            BIGINT NOT NULL CHECK (amount_pyg > 0),
    bank_reference        VARCHAR(120) NOT NULL,
    receipt_url           TEXT,
    whatsapp_notified_at  TIMESTAMPTZ,
    status                VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                          CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    review_note           VARCHAR(250),
    reviewed_by_account_id UUID,
    reviewed_at           TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Equipos operativos / áreas / células de trabajo
CREATE TABLE IF NOT EXISTS ws_teams (
    team_id             UUID PRIMARY KEY,
    org_id              UUID,
    owner_account_id    UUID NOT NULL,
    code                VARCHAR(24) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    area                VARCHAR(80) NOT NULL DEFAULT 'Operaciones',
    description         TEXT NOT NULL DEFAULT '',
    color               VARCHAR(16) NOT NULL DEFAULT '#6E8B14',
    erp_department_ref  VARCHAR(64),
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_teams_org_code
    ON ws_teams (org_id, LOWER(code)) WHERE org_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_teams_owner_code
    ON ws_teams (owner_account_id, LOWER(code)) WHERE org_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_ws_teams_owner ON ws_teams (owner_account_id, created_at DESC);

-- 17. Miembros por equipo, rol y capacidad semanal de carga
CREATE TABLE IF NOT EXISTS ws_team_members (
    team_id               UUID NOT NULL REFERENCES ws_teams(team_id) ON DELETE CASCADE,
    sitto_account_id      UUID NOT NULL,
    team_role             VARCHAR(20) NOT NULL DEFAULT 'MEMBER'
                          CHECK (team_role IN ('ADMIN', 'LEAD', 'MEMBER')),
    work_modality         VARCHAR(20) NOT NULL DEFAULT 'HIBRIDO'
                          CHECK (work_modality IN ('OFICINA', 'REMOTO', 'COWORKING', 'HIBRIDO')),
    weekly_capacity_tasks INT NOT NULL DEFAULT 5
                          CHECK (weekly_capacity_tasks BETWEEN 1 AND 50),
    joined_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (team_id, sitto_account_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_team_members_account ON ws_team_members (sitto_account_id);

-- 18. Permisos de equipos sobre proyectos y tableros Kanban
CREATE TABLE IF NOT EXISTS ws_project_teams (
    project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    team_id             UUID NOT NULL REFERENCES ws_teams(team_id) ON DELETE CASCADE,
    access_role         VARCHAR(20) NOT NULL DEFAULT 'COLLABORATOR'
                        CHECK (access_role IN ('ADMIN', 'EDITOR', 'COLLABORATOR', 'VIEWER')),
    assigned_by         UUID NOT NULL,
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_project_teams_team ON ws_project_teams (team_id);

-- 19. Índices compuestos y parciales para consultas acotadas y multi-tenant
CREATE INDEX IF NOT EXISTS idx_ws_projects_org_status_upd
    ON ws_projects (org_id, status, updated_at DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ws_projects_owner_status_upd
    ON ws_projects (owner_account_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ws_tasks_project_root_status
    ON ws_tasks (project_id, status, position) WHERE parent_task_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_ws_tasks_project_open_due
    ON ws_tasks (project_id, due_at) WHERE status <> 'DONE' AND due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ws_task_attachments_task_created
    ON ws_task_attachments (task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ws_task_assignees_account_task
    ON ws_task_assignees (sitto_account_id, task_id);
CREATE INDEX IF NOT EXISTS idx_ws_project_teams_project_role
    ON ws_project_teams (project_id, access_role);
CREATE INDEX IF NOT EXISTS idx_ws_teams_org_status
    ON ws_teams (org_id, status, updated_at DESC) WHERE org_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ws_teams_status_upd
    ON ws_teams (status, updated_at DESC);

-- 20. Suscripciones organizacionales (Chat + BD) y Planes de Asientos Corporativos
CREATE TABLE IF NOT EXISTS ws_org_subscriptions (
    subscription_id     UUID PRIMARY KEY,
    org_id              UUID NOT NULL UNIQUE,
    plan_code           VARCHAR(20) NOT NULL DEFAULT 'FREE'
                        CHECK (plan_code IN ('FREE', 'CORE', 'PRO', 'ENTERPRISE')),
    billing_cycle       VARCHAR(16) NOT NULL DEFAULT 'FREE'
                        CHECK (billing_cycle IN ('FREE', 'MONTHLY', 'ANNUAL')),
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE', 'TRIAL', 'PAST_DUE', 'SUSPENDED', 'CANCELLED')),
    seat_limit          INT NOT NULL DEFAULT 5 CHECK (seat_limit >= 1),
    max_projects        INT NOT NULL DEFAULT 3 CHECK (max_projects >= 1),
    price_per_seat_pyg  BIGINT NOT NULL DEFAULT 0 CHECK (price_per_seat_pyg >= 0),
    valid_from          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_until         TIMESTAMPTZ,
    activation_channel  VARCHAR(24) NOT NULL DEFAULT 'SELF_FREE'
                        CHECK (activation_channel IN ('SELF_FREE', 'CHAT_MANUAL', 'ADMIN_OVERRIDE')),
    notes               TEXT NOT NULL DEFAULT '',
    updated_by_actor    UUID,
    version             INT NOT NULL DEFAULT 1,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_org_sub_status ON ws_org_subscriptions (status, plan_code);

CREATE TABLE IF NOT EXISTS ws_subscription_events (
    event_id        UUID PRIMARY KEY,
    subscription_id UUID NOT NULL REFERENCES ws_org_subscriptions(subscription_id) ON DELETE CASCADE,
    org_id          UUID NOT NULL,
    event_type      VARCHAR(32) NOT NULL,
    prev_plan_code  VARCHAR(20),
    next_plan_code  VARCHAR(20),
    prev_seat_limit INT,
    next_seat_limit INT,
    chat_reference  VARCHAR(120) NOT NULL DEFAULT '',
    notes           TEXT NOT NULL DEFAULT '',
    actor_label     VARCHAR(120) NOT NULL DEFAULT 'system',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_sub_events_org_created
    ON ws_subscription_events (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ws_seat_plans (
    plan_id                 UUID PRIMARY KEY,
    org_id                  UUID NOT NULL,
    team_id                 UUID REFERENCES ws_teams(team_id) ON DELETE SET NULL,
    team_name               VARCHAR(120) NOT NULL,
    seat_limit              INT NOT NULL CHECK (seat_limit >= 1),
    monthly_credit_seat_pyg BIGINT NOT NULL DEFAULT 0 CHECK (monthly_credit_seat_pyg >= 0),
    active                  BOOLEAN NOT NULL DEFAULT TRUE,
    version                 INT NOT NULL DEFAULT 1,
    created_by              UUID NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_seat_plans_org_active
    ON ws_seat_plans (org_id, active, updated_at DESC);

CREATE TABLE IF NOT EXISTS ws_seat_assignments (
    assignment_id    UUID PRIMARY KEY,
    plan_id          UUID NOT NULL REFERENCES ws_seat_plans(plan_id) ON DELETE CASCADE,
    sitto_account_id UUID NOT NULL,
    assigned_by      UUID NOT NULL,
    assigned_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (plan_id, sitto_account_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_seat_assign_account
    ON ws_seat_assignments (sitto_account_id);

-- 21. Evolución Motor Plane (5 State Groups, sequence_num, sort_order O(1), Etiquetas, Relaciones, Bitácora, Vistas)
ALTER TABLE ws_kanban_columns
    ADD COLUMN IF NOT EXISTS state_group VARCHAR(20) NOT NULL DEFAULT 'UNSTARTED',
    ADD COLUMN IF NOT EXISTS description VARCHAR(200) NOT NULL DEFAULT '';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_ws_kanban_columns_state_group'
    ) THEN
        ALTER TABLE ws_kanban_columns
            ADD CONSTRAINT chk_ws_kanban_columns_state_group
            CHECK (state_group IN ('BACKLOG', 'UNSTARTED', 'STARTED', 'COMPLETED', 'CANCELLED'));
    END IF;
END $$;

UPDATE ws_kanban_columns
   SET state_group = CASE mapped_status
       WHEN 'BACKLOG' THEN 'BACKLOG'
       WHEN 'TODO' THEN 'UNSTARTED'
       WHEN 'IN_PROGRESS' THEN 'STARTED'
       WHEN 'IN_REVIEW' THEN 'STARTED'
       WHEN 'BLOCKED' THEN 'STARTED'
       WHEN 'DONE' THEN 'COMPLETED'
       ELSE 'UNSTARTED'
   END
 WHERE state_group = 'UNSTARTED'
   AND mapped_status <> 'TODO';

ALTER TABLE ws_projects
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_ws_projects_org_archived_upd
    ON ws_projects (org_id, archived_at, updated_at DESC);

ALTER TABLE ws_tasks
    ADD COLUMN IF NOT EXISTS sequence_num INT,
    ADD COLUMN IF NOT EXISTS sort_order DOUBLE PRECISION NOT NULL DEFAULT 65535,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_ws_tasks_col_sort_active
    ON ws_tasks (column_id, sort_order ASC, created_at ASC)
    WHERE column_id IS NOT NULL AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ws_tasks_project_seq_num
    ON ws_tasks (project_id, sequence_num)
    WHERE sequence_num IS NOT NULL;

UPDATE ws_tasks
   SET sort_order = GREATEST(1, position + 1) * 65535.0
 WHERE sort_order = 65535
   AND position > 0;

CREATE TABLE IF NOT EXISTS ws_project_labels (
    label_id    UUID PRIMARY KEY,
    project_id  UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    name        VARCHAR(80) NOT NULL,
    color       VARCHAR(24) NOT NULL DEFAULT '#6E8B14',
    description VARCHAR(200) NOT NULL DEFAULT '',
    sort_order  DOUBLE PRECISION NOT NULL DEFAULT 65535,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_project_labels_proj_lower_name
    ON ws_project_labels (project_id, LOWER(name));

CREATE TABLE IF NOT EXISTS ws_task_relations (
    relation_id    UUID PRIMARY KEY,
    project_id     UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    source_task_id UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    target_task_id UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    relation_type  VARCHAR(24) NOT NULL
                   CHECK (relation_type IN ('BLOCKS', 'RELATES_TO', 'DUPLICATE_OF')),
    created_by     UUID NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (source_task_id <> target_task_id),
    UNIQUE (source_task_id, target_task_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_ws_task_relations_source ON ws_task_relations (source_task_id);
CREATE INDEX IF NOT EXISTS idx_ws_task_relations_target ON ws_task_relations (target_task_id);

CREATE TABLE IF NOT EXISTS ws_task_activity (
    activity_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id       UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    task_id          UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    actor_account_id UUID NOT NULL,
    field_name       VARCHAR(40) NOT NULL,
    verb             VARCHAR(24) NOT NULL
                     CHECK (verb IN (
                         'CREATED', 'UPDATED', 'MOVED', 'ASSIGNED',
                         'UNASSIGNED', 'COMMENTED', 'ATTACHED', 'LINKED', 'ARCHIVED'
                     )),
    old_value        TEXT,
    new_value        TEXT,
    metadata_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_task_activity_task_created
    ON ws_task_activity (task_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ws_saved_views (
    view_id          UUID PRIMARY KEY,
    project_id       UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    owner_account_id UUID NOT NULL,
    name             VARCHAR(120) NOT NULL,
    description      VARCHAR(240) NOT NULL DEFAULT '',
    layout           VARCHAR(20) NOT NULL DEFAULT 'KANBAN'
                     CHECK (layout IN ('KANBAN', 'LISTA', 'TABLA', 'CRONOGRAMA')),
    group_by         VARCHAR(24) NOT NULL DEFAULT 'STATUS'
                     CHECK (group_by IN ('STATUS', 'STATE_GROUP', 'PRIORITY', 'ASSIGNEE', 'NONE')),
    sub_group_by     VARCHAR(24) NOT NULL DEFAULT 'NONE'
                     CHECK (sub_group_by IN ('NONE', 'PRIORITY', 'ASSIGNEE')),
    filters_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    display_props_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    visibility       VARCHAR(16) NOT NULL DEFAULT 'PROJECT'
                     CHECK (visibility IN ('PRIVATE', 'PROJECT')),
    sort_order       DOUBLE PRECISION NOT NULL DEFAULT 65535,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_saved_views_proj_vis
    ON ws_saved_views (project_id, visibility, sort_order ASC);

-- 22. Tipos de Trabajo, Propiedades Personalizadas, Flujos de Estado y Suscriptores (Work + Types & Workflows)
CREATE TABLE IF NOT EXISTS ws_workflows (
    workflow_id        UUID PRIMARY KEY,
    project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    name               VARCHAR(100) NOT NULL,
    description        VARCHAR(240) NOT NULL DEFAULT '',
    is_default         BOOLEAN NOT NULL DEFAULT FALSE,
    enforce_transitions BOOLEAN NOT NULL DEFAULT FALSE,
    created_by         UUID NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_workflows_project
    ON ws_workflows (project_id, is_default DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS ws_workflow_transitions (
    transition_id      UUID PRIMARY KEY,
    workflow_id        UUID NOT NULL REFERENCES ws_workflows(workflow_id) ON DELETE CASCADE,
    project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    from_column_id     UUID NOT NULL REFERENCES ws_kanban_columns(column_id) ON DELETE CASCADE,
    to_column_id       UUID NOT NULL REFERENCES ws_kanban_columns(column_id) ON DELETE CASCADE,
    label              VARCHAR(80) NOT NULL DEFAULT '',
    allowed_roles_json JSONB NOT NULL DEFAULT '["ADMIN","LEAD","EDITOR","COLLABORATOR","MEMBER"]'::jsonb,
    require_assignee   BOOLEAN NOT NULL DEFAULT FALSE,
    require_estimate   BOOLEAN NOT NULL DEFAULT FALSE,
    require_comment    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workflow_id, from_column_id, to_column_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_wf_transitions_wf
    ON ws_workflow_transitions (workflow_id, from_column_id);

CREATE TABLE IF NOT EXISTS ws_work_item_types (
    type_id            UUID PRIMARY KEY,
    project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    type_key           VARCHAR(32) NOT NULL,
    name               VARCHAR(80) NOT NULL,
    description        VARCHAR(240) NOT NULL DEFAULT '',
    icon               VARCHAR(32) NOT NULL DEFAULT 'check-square',
    color              VARCHAR(24) NOT NULL DEFAULT '#6E8B14',
    is_default         BOOLEAN NOT NULL DEFAULT FALSE,
    is_epic            BOOLEAN NOT NULL DEFAULT FALSE,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    workflow_id        UUID REFERENCES ws_workflows(workflow_id) ON DELETE SET NULL,
    position           INT NOT NULL DEFAULT 0,
    created_by         UUID NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_work_item_types_proj_key
    ON ws_work_item_types (project_id, LOWER(type_key));
CREATE INDEX IF NOT EXISTS idx_ws_work_item_types_proj_pos
    ON ws_work_item_types (project_id, is_active, position ASC);

CREATE TABLE IF NOT EXISTS ws_work_item_type_properties (
    property_id        UUID PRIMARY KEY,
    type_id            UUID NOT NULL REFERENCES ws_work_item_types(type_id) ON DELETE CASCADE,
    project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    prop_key           VARCHAR(48) NOT NULL,
    display_name       VARCHAR(80) NOT NULL,
    description        VARCHAR(200) NOT NULL DEFAULT '',
    property_type      VARCHAR(20) NOT NULL
                       CHECK (property_type IN ('TEXT', 'NUMBER', 'SELECT', 'MULTI_SELECT', 'DATE', 'BOOLEAN', 'URL')),
    options_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_required        BOOLEAN NOT NULL DEFAULT FALSE,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    position           INT NOT NULL DEFAULT 0,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_type_props_key
    ON ws_work_item_type_properties (type_id, LOWER(prop_key));

ALTER TABLE ws_tasks
    ADD COLUMN IF NOT EXISTS work_item_type_id UUID REFERENCES ws_work_item_types(type_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS estimate_points INT CHECK (estimate_points IS NULL OR (estimate_points >= 0 AND estimate_points <= 100)),
    ADD COLUMN IF NOT EXISTS custom_properties_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_ws_tasks_type
    ON ws_tasks (project_id, work_item_type_id)
    WHERE work_item_type_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ws_task_subscribers (
    task_id            UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
    sitto_account_id   UUID NOT NULL,
    subscribed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (task_id, sitto_account_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_task_subscribers_account
    ON ws_task_subscribers (sitto_account_id, task_id);

-- 23. Iniciativas Estratégicas y Dashboards Ejecutivos (Initiatives & Dashboards)
CREATE TABLE IF NOT EXISTS ws_initiatives (
    initiative_id      UUID PRIMARY KEY,
    org_id             UUID,
    owner_account_id   UUID NOT NULL,
    lead_account_id    UUID,
    code               VARCHAR(24) NOT NULL,
    name               VARCHAR(160) NOT NULL,
    description        TEXT NOT NULL DEFAULT '',
    color              VARCHAR(24) NOT NULL DEFAULT '#6E8B14',
    state              VARCHAR(20) NOT NULL DEFAULT 'PLANNED'
                       CHECK (state IN ('DRAFT', 'PLANNED', 'ACTIVE', 'COMPLETED', 'PAUSED', 'CANCELLED')),
    health             VARCHAR(20) NOT NULL DEFAULT 'ON_TRACK'
                       CHECK (health IN ('ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'COMPLETED')),
    start_date         DATE,
    target_date        DATE,
    archived_at        TIMESTAMPTZ,
    version            INT NOT NULL DEFAULT 1,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_initiatives_org_code
    ON ws_initiatives (org_id, LOWER(code)) WHERE org_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_initiatives_owner_code
    ON ws_initiatives (owner_account_id, LOWER(code)) WHERE org_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_ws_initiatives_scope_upd
    ON ws_initiatives (org_id, owner_account_id, archived_at, updated_at DESC);

CREATE TABLE IF NOT EXISTS ws_initiative_projects (
    initiative_id      UUID NOT NULL REFERENCES ws_initiatives(initiative_id) ON DELETE CASCADE,
    project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    linked_by          UUID NOT NULL,
    linked_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (initiative_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_initiative_projects_project
    ON ws_initiative_projects (project_id);

CREATE TABLE IF NOT EXISTS ws_initiative_updates (
    update_id             UUID PRIMARY KEY,
    initiative_id         UUID NOT NULL REFERENCES ws_initiatives(initiative_id) ON DELETE CASCADE,
    author_account_id     UUID NOT NULL,
    health                VARCHAR(20) NOT NULL DEFAULT 'ON_TRACK'
                          CHECK (health IN ('ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'COMPLETED')),
    title                 VARCHAR(160) NOT NULL,
    body                  TEXT NOT NULL DEFAULT '',
    progress_snapshot_pct INT NOT NULL DEFAULT 0 CHECK (progress_snapshot_pct BETWEEN 0 AND 100),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_initiative_updates_init_created
    ON ws_initiative_updates (initiative_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ws_dashboards (
    dashboard_id       UUID PRIMARY KEY,
    org_id             UUID,
    owner_account_id   UUID NOT NULL,
    name               VARCHAR(140) NOT NULL,
    description        VARCHAR(240) NOT NULL DEFAULT '',
    visibility         VARCHAR(16) NOT NULL DEFAULT 'WORKSPACE'
                       CHECK (visibility IN ('PRIVATE', 'WORKSPACE')),
    is_default         BOOLEAN NOT NULL DEFAULT FALSE,
    filters_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_dashboards_scope
    ON ws_dashboards (org_id, owner_account_id, is_default DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS ws_dashboard_widgets (
    widget_id          UUID PRIMARY KEY,
    dashboard_id       UUID NOT NULL REFERENCES ws_dashboards(dashboard_id) ON DELETE CASCADE,
    widget_key         VARCHAR(48) NOT NULL,
    title              VARCHAR(120) NOT NULL,
    width_span         SMALLINT NOT NULL DEFAULT 6 CHECK (width_span IN (4, 6, 12)),
    position           INT NOT NULL DEFAULT 0,
    config_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_visible         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_dashboard_widgets_dash_pos
    ON ws_dashboard_widgets (dashboard_id, position ASC);

CREATE TABLE IF NOT EXISTS ws_project_invites (
    project_invite_id  UUID PRIMARY KEY,
    project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    org_id             UUID,
    token_hash_sha256  CHAR(64) NOT NULL UNIQUE,
    token_hint         VARCHAR(24) NOT NULL,
    target_email       VARCHAR(180),
    target_handle      VARCHAR(32),
    preset_role        VARCHAR(20) NOT NULL DEFAULT 'MEMBER'
                       CHECK (preset_role IN ('ADMIN', 'LEAD', 'EDITOR', 'COLLABORATOR', 'MEMBER', 'VIEWER')),
    status             VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                       CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED')),
    invited_by         UUID NOT NULL,
    expires_at         TIMESTAMPTZ NOT NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ws_project_invites_project
    ON ws_project_invites (project_id, status);

CREATE INDEX IF NOT EXISTS idx_ws_project_invites_target
    ON ws_project_invites (LOWER(target_email), LOWER(target_handle))
    WHERE status = 'PENDING';
