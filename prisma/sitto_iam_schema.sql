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
    privacy_settings_json   JSONB NOT NULL DEFAULT '{"showEmailInProjects":false,"showZoneInProjects":false,"showScheduleInProjects":false,"showBioInDirectory":true}',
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
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS account_segment VARCHAR(20) NOT NULL DEFAULT 'UNSPECIFIED';
ALTER TABLE iam_account_profiles ADD COLUMN IF NOT EXISTS profiling_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE iam_accounts ADD COLUMN IF NOT EXISTS handle_changed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS iam_beta_reports (
    report_id           UUID PRIMARY KEY,
    report_type         VARCHAR(24) NOT NULL
                        CHECK (report_type IN ('BUG', 'SUGGESTION', 'USER_REPORT')),
    reporter_account_id UUID,
    reporter_handle     VARCHAR(60),
    target_handle       VARCHAR(60),
    page_url            VARCHAR(280) NOT NULL DEFAULT '',
    subject             VARCHAR(160) NOT NULL,
    details             TEXT NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    client_ip           VARCHAR(64),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iam_beta_reports_type_created
    ON iam_beta_reports (report_type, created_at DESC);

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
