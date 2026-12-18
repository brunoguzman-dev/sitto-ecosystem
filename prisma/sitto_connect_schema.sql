-- ============================================================================
-- SITTO CONNECT — ESQUEMA POSTGRESQL / SUPABASE (PRO_02_SITTOCONNECT_REV2.0)
-- Prefijo estricto: sc_* (Aliados, Ofertas, Media, Contactos, Confirmaciones,
--                  Reseñas verificadas, Configuración evolutiva de Score y Auditoría)
-- Vinculación con Centro ID (iam_accounts) mediante UUID (owner_account_id /
-- client_account_id / ally_account_id).
-- 100% idempotente. Seguridad RLS habilitada en todas las tablas sc_*.
-- ============================================================================

-- 1. Aliados verificados por Sitto (contacto privado protegido)
CREATE TABLE IF NOT EXISTS sc_allies (
    ally_id           UUID PRIMARY KEY,
    owner_account_id  UUID NOT NULL,
    slug              VARCHAR(96) NOT NULL UNIQUE,
    display_name      VARCHAR(140) NOT NULL,
    legal_name        VARCHAR(180) NOT NULL DEFAULT '',
    logo_url          TEXT,
    bio               TEXT NOT NULL DEFAULT '',
    city              VARCHAR(80) NOT NULL DEFAULT 'Asunción',
    zone              VARCHAR(80) NOT NULL DEFAULT 'Central',
    whatsapp_e164     VARCHAR(32) NOT NULL DEFAULT '',
    contact_email     VARCHAR(180) NOT NULL DEFAULT '',
    website_url       TEXT,
    verified_badge    BOOLEAN NOT NULL DEFAULT TRUE,
    commission_model  VARCHAR(24) NOT NULL DEFAULT 'PERCENTAGE_PER_CLIENT'
                      CHECK (commission_model IN ('PERCENTAGE_PER_CLIENT', 'FIXED_PER_CLIENT', 'HYBRID_PER_CLIENT', 'NONE')),
    commission_pct    NUMERIC(5,2) NOT NULL DEFAULT 10.00
                      CHECK (commission_pct >= 0 AND commission_pct <= 100),
    commission_fixed_amount BIGINT NOT NULL DEFAULT 0
                      CHECK (commission_fixed_amount >= 0),
    commission_currency VARCHAR(8) NOT NULL DEFAULT 'PYG'
                      CHECK (commission_currency IN ('PYG', 'USD')),
    status            VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                      CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sc_allies
    ADD COLUMN IF NOT EXISTS commission_model VARCHAR(24) NOT NULL DEFAULT 'PERCENTAGE_PER_CLIENT';
ALTER TABLE sc_allies
    ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00;
ALTER TABLE sc_allies
    ADD COLUMN IF NOT EXISTS commission_fixed_amount BIGINT NOT NULL DEFAULT 0;
ALTER TABLE sc_allies
    ADD COLUMN IF NOT EXISTS commission_currency VARCHAR(8) NOT NULL DEFAULT 'PYG';

CREATE INDEX IF NOT EXISTS idx_sc_allies_owner_account
    ON sc_allies (owner_account_id);

CREATE INDEX IF NOT EXISTS idx_sc_allies_status
    ON sc_allies (status);

-- 2. Catálogo unificado de Servicios Profesionales (SC-01) y Espacios Privados (SC-02)
CREATE TABLE IF NOT EXISTS sc_listings (
    listing_id                 UUID PRIMARY KEY,
    ally_id                    UUID NOT NULL REFERENCES sc_allies(ally_id) ON DELETE CASCADE,
    slug                       VARCHAR(120) NOT NULL UNIQUE,
    listing_kind               VARCHAR(16) NOT NULL
                               CHECK (listing_kind IN ('SERVICE', 'SPACE')),
    nature                     VARCHAR(40) NOT NULL,
    category                   VARCHAR(64) NOT NULL,
    title                      VARCHAR(160) NOT NULL,
    summary                    VARCHAR(280) NOT NULL DEFAULT '',
    description                TEXT NOT NULL DEFAULT '',
    requirements_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
    conditions_json            JSONB NOT NULL DEFAULT '[]'::jsonb,
    amenities_json             JSONB NOT NULL DEFAULT '[]'::jsonb,
    specs_json                 JSONB NOT NULL DEFAULT '{}'::jsonb,
    coverage_mode              VARCHAR(16) NOT NULL DEFAULT 'IN_PERSON'
                               CHECK (coverage_mode IN ('IN_PERSON', 'HYBRID', 'REMOTE')),
    city                       VARCHAR(80) NOT NULL DEFAULT 'Asunción',
    zone                       VARCHAR(80) NOT NULL DEFAULT '',
    address                    VARCHAR(240) NOT NULL DEFAULT '',
    lat                        DOUBLE PRECISION,
    lng                        DOUBLE PRECISION,
    currency                   VARCHAR(8) NOT NULL DEFAULT 'PYG'
                               CHECK (currency IN ('PYG', 'USD')),
    price_amount               BIGINT NOT NULL DEFAULT 0 CHECK (price_amount >= 0),
    price_unit                 VARCHAR(16) NOT NULL DEFAULT 'PROYECTO'
                               CHECK (price_unit IN ('HORA', 'DIA', 'MES', 'PROYECTO', 'CONSULTAR')),
    capacity                   INT CHECK (capacity IS NULL OR capacity > 0),
    commission_model           VARCHAR(24)
                               CHECK (commission_model IS NULL OR commission_model IN ('PERCENTAGE_PER_CLIENT', 'FIXED_PER_CLIENT', 'HYBRID_PER_CLIENT', 'NONE')),
    commission_pct             NUMERIC(5,2)
                               CHECK (commission_pct IS NULL OR (commission_pct >= 0 AND commission_pct <= 100)),
    commission_fixed_amount    BIGINT
                               CHECK (commission_fixed_amount IS NULL OR commission_fixed_amount >= 0),
    status                     VARCHAR(24) NOT NULL DEFAULT 'DRAFT'
                               CHECK (status IN ('DRAFT', 'PUBLISHED', 'LOW_VISIBILITY', 'PAUSED', 'ARCHIVED')),
    score_current              NUMERIC(10,2) NOT NULL DEFAULT 0,
    verified_30d               INT NOT NULL DEFAULT 0,
    verified_60d               INT NOT NULL DEFAULT 0,
    expired_60d                INT NOT NULL DEFAULT 0,
    consecutive_expired_count  INT NOT NULL DEFAULT 0,
    is_popular                 BOOLEAN NOT NULL DEFAULT FALSE,
    avg_rating                 NUMERIC(3,2) NOT NULL DEFAULT 0,
    verified_reviews_count     INT NOT NULL DEFAULT 0,
    last_verified_at           TIMESTAMPTZ,
    published_at               TIMESTAMPTZ,
    created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE sc_listings
    ADD COLUMN IF NOT EXISTS specs_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE sc_listings
    ADD COLUMN IF NOT EXISTS commission_model VARCHAR(24);
ALTER TABLE sc_listings
    ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2);
ALTER TABLE sc_listings
    ADD COLUMN IF NOT EXISTS commission_fixed_amount BIGINT;

CREATE INDEX IF NOT EXISTS idx_sc_listings_public_filter
    ON sc_listings (status, listing_kind, category, nature);

CREATE INDEX IF NOT EXISTS idx_sc_listings_popular_rank
    ON sc_listings (status, is_popular DESC, score_current DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sc_listings_geo
    ON sc_listings (lat, lng)
    WHERE lat IS NOT NULL AND lng IS NOT NULL;

-- 3. Galería de medios optimizados (WebP en Supabase Storage o fallback seguro)
CREATE TABLE IF NOT EXISTS sc_listing_media (
    media_id      UUID PRIMARY KEY,
    listing_id    UUID NOT NULL REFERENCES sc_listings(listing_id) ON DELETE CASCADE,
    storage_path  TEXT NOT NULL DEFAULT '',
    public_url    TEXT NOT NULL,
    alt_text      VARCHAR(180) NOT NULL DEFAULT '',
    sort_order    INT NOT NULL DEFAULT 0,
    is_cover      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sc_listing_media_listing
    ON sc_listing_media (listing_id, is_cover DESC, sort_order ASC);

-- 4. Trazabilidad ligera de clics autenticados hacia wa.me / mailto: (SC-05)
CREATE TABLE IF NOT EXISTS sc_contact_events (
    contact_event_id  UUID PRIMARY KEY,
    listing_id        UUID NOT NULL REFERENCES sc_listings(listing_id) ON DELETE CASCADE,
    ally_id           UUID NOT NULL REFERENCES sc_allies(ally_id) ON DELETE CASCADE,
    client_account_id UUID NOT NULL,
    channel           VARCHAR(16) NOT NULL CHECK (channel IN ('WHATSAPP', 'EMAIL')),
    attribution_code  VARCHAR(24) NOT NULL UNIQUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sc_contact_events_client
    ON sc_contact_events (client_account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sc_contact_events_listing
    ON sc_contact_events (listing_id, created_at DESC);

-- 5. Doble confirmación híbrida (SC-06): cliente confirma uso -> aliado confirma en Actividad (7 días)
CREATE TABLE IF NOT EXISTS sc_confirmations (
    confirmation_id      UUID PRIMARY KEY,
    contact_event_id     UUID NOT NULL UNIQUE REFERENCES sc_contact_events(contact_event_id) ON DELETE CASCADE,
    listing_id           UUID NOT NULL REFERENCES sc_listings(listing_id) ON DELETE CASCADE,
    ally_id              UUID NOT NULL REFERENCES sc_allies(ally_id) ON DELETE CASCADE,
    client_account_id    UUID NOT NULL,
    ally_account_id      UUID NOT NULL,
    status               VARCHAR(20) NOT NULL DEFAULT 'PENDING_ALLY'
                         CHECK (status IN ('PENDING_ALLY', 'VERIFIED', 'EXPIRED')),
    client_confirmed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ally_confirmed_at    TIMESTAMPTZ,
    expires_at           TIMESTAMPTZ NOT NULL,
    magic_token_hash     CHAR(64),
    magic_expires_at     TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sc_confirmations_ally_pending
    ON sc_confirmations (ally_account_id, status, expires_at ASC);

CREATE INDEX IF NOT EXISTS idx_sc_confirmations_client
    ON sc_confirmations (client_account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sc_confirmations_listing_status
    ON sc_confirmations (listing_id, status, created_at DESC);

-- 6. Calificaciones y reseñas (visibles públicamente SOLO tras doble confirmación VERIFIED)
CREATE TABLE IF NOT EXISTS sc_reviews (
    review_id         UUID PRIMARY KEY,
    confirmation_id   UUID NOT NULL UNIQUE REFERENCES sc_confirmations(confirmation_id) ON DELETE CASCADE,
    listing_id        UUID NOT NULL REFERENCES sc_listings(listing_id) ON DELETE CASCADE,
    client_account_id UUID NOT NULL,
    rating            SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment           VARCHAR(600) NOT NULL DEFAULT '',
    is_public         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sc_reviews_listing_public
    ON sc_reviews (listing_id, is_public, created_at DESC);

-- 7. Configuración evolutiva de popularidad e inactividad (Fase 1 MVP -> Fase 2 Escala)
CREATE TABLE IF NOT EXISTS sc_scoring_config (
    id                          INT PRIMARY KEY CHECK (id = 1),
    active_phase                VARCHAR(24) NOT NULL DEFAULT 'PHASE_1_MVP'
                                CHECK (active_phase IN ('PHASE_1_MVP', 'PHASE_2_SCALE')),
    w_verified_30d              NUMERIC(6,2) NOT NULL DEFAULT 3.00,
    w_verified_60d              NUMERIC(6,2) NOT NULL DEFAULT 1.00,
    w_expired_60d               NUMERIC(6,2) NOT NULL DEFAULT 2.00,
    popular_top_pct             NUMERIC(5,2) NOT NULL DEFAULT 20.00,
    inactivity_days_p1          INT NOT NULL DEFAULT 60,
    consecutive_expired_limit   INT NOT NULL DEFAULT 3,
    phase2_min_verified         INT NOT NULL DEFAULT 3,
    phase2_min_confirm_rate     NUMERIC(5,2) NOT NULL DEFAULT 80.00,
    phase2_low_vis_rate         NUMERIC(5,2) NOT NULL DEFAULT 50.00,
    phase2_inactivity_days      INT NOT NULL DEFAULT 45,
    confirm_window_days         INT NOT NULL DEFAULT 7,
    usd_to_pyg_rate             INT NOT NULL DEFAULT 7800 CHECK (usd_to_pyg_rate BETWEEN 1000 AND 50000),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO sc_scoring_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 8. Auditoría exclusiva del Portal Local Administrativo (SC-11)
CREATE TABLE IF NOT EXISTS sc_admin_audit_log (
    audit_id     UUID PRIMARY KEY,
    actor_label  VARCHAR(120) NOT NULL,
    entity_type  VARCHAR(32) NOT NULL,
    entity_id    UUID,
    action       VARCHAR(64) NOT NULL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sc_admin_audit_created
    ON sc_admin_audit_log (created_at DESC);

-- 8b. Reportes de ofertas (moderacion desde la ficha)
CREATE TABLE IF NOT EXISTS sc_listing_reports (
    report_id           UUID PRIMARY KEY,
    listing_id          UUID NOT NULL REFERENCES sc_listings(listing_id) ON DELETE CASCADE,
    reporter_account_id UUID,
    reporter_handle     VARCHAR(60),
    reason_code         VARCHAR(40) NOT NULL,
    details             TEXT NOT NULL DEFAULT '',
    status              VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    client_ip           VARCHAR(64),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sc_listing_reports_listing
    ON sc_listing_reports (listing_id, created_at DESC);
ALTER TABLE sc_listing_reports ENABLE ROW LEVEL SECURITY;

-- 9. Row Level Security estricto para Supabase (protege contactos privados y datos de usuario)
ALTER TABLE sc_allies ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_listing_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_contact_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_scoring_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE sc_admin_audit_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'sc_listings' AND policyname = 'sc_listings_public_read'
    ) THEN
        CREATE POLICY sc_listings_public_read ON sc_listings
            FOR SELECT
            USING (status IN ('PUBLISHED', 'LOW_VISIBILITY'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'sc_listing_media' AND policyname = 'sc_listing_media_public_read'
    ) THEN
        CREATE POLICY sc_listing_media_public_read ON sc_listing_media
            FOR SELECT
            USING (
                EXISTS (
                    SELECT 1 FROM sc_listings l
                    WHERE l.listing_id = sc_listing_media.listing_id
                      AND l.status IN ('PUBLISHED', 'LOW_VISIBILITY')
                )
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'sc_reviews' AND policyname = 'sc_reviews_public_read'
    ) THEN
        CREATE POLICY sc_reviews_public_read ON sc_reviews
            FOR SELECT
            USING (is_public = TRUE);
    END IF;
END $$;
