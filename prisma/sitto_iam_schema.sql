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
    avatar_url              VARCHAR(500),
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
    avatar_url              VARCHAR(500),
    bio                     TEXT NOT NULL DEFAULT '',
    skills_json             JSONB NOT NULL DEFAULT '[]',
    phone_private           VARCHAR(40),
    privacy_settings_json   JSONB NOT NULL DEFAULT '{"showEmailInProjects":true,"showZoneInProjects":true,"showScheduleInProjects":true,"showBioInDirectory":true}',
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Sesiones Web Revocables Sitto ID (solo hash SHA-256 en BD)
CREATE TABLE IF NOT EXISTS iam_sessions (
    session_id              UUID PRIMARY KEY,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    token_hash_sha256       CHAR(64) NOT NULL UNIQUE,
    ip_address              INET,
    user_agent              VARCHAR(300),
    expires_at              TIMESTAMPTZ NOT NULL,
    revoked_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_iam_sessions_account ON iam_sessions (sitto_account_id) WHERE revoked_at IS NULL;

-- 12. Entidades / Empresas Vinculadas al Ecosistema Sitto ID
CREATE TABLE IF NOT EXISTS iam_organizations (
    org_id                  UUID PRIMARY KEY,
    org_slug                VARCHAR(64) NOT NULL UNIQUE,
    legal_name              VARCHAR(180) NOT NULL,
    tax_id                  VARCHAR(40),
    sector_py               VARCHAR(40) NOT NULL DEFAULT 'SERVICIOS',
    erp_company_id          BIGINT,
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_by              UUID REFERENCES iam_accounts(sitto_account_id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_org_slug_ci ON iam_organizations (LOWER(org_slug));

-- 13. Relación Miembro <-> Empresa y Roles Funcionales (Sitto ID)
CREATE TABLE IF NOT EXISTS iam_organization_members (
    org_id                  UUID NOT NULL REFERENCES iam_organizations(org_id) ON DELETE CASCADE,
    sitto_account_id        UUID NOT NULL REFERENCES iam_accounts(sitto_account_id) ON DELETE CASCADE,
    company_role            VARCHAR(25) NOT NULL DEFAULT 'COLABORADOR'
                            CHECK (company_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR')),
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
                            CHECK (preset_role IN ('ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR')),
    team_name               VARCHAR(120) NOT NULL DEFAULT 'Equipo Principal',
    max_uses                INT NOT NULL DEFAULT 5 CHECK (max_uses >= 1),
    current_uses            INT NOT NULL DEFAULT 0 CHECK (current_uses >= 0),
    status                  VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                            CHECK (status IN ('PENDING', 'REDEEMED', 'REVOKED', 'EXPIRED')),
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
