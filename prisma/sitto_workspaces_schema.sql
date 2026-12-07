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
    status              VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE', 'PAUSED', 'ARCHIVED')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_projects_org_code
    ON ws_projects (org_id, LOWER(code)) WHERE org_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_projects_owner_code
    ON ws_projects (owner_account_id, LOWER(code)) WHERE org_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_ws_projects_owner ON ws_projects (owner_account_id);

-- 2. Miembros por proyecto y su modalidad de trabajo
CREATE TABLE IF NOT EXISTS ws_project_members (
    project_id            UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    sitto_account_id      UUID NOT NULL,
    project_role          VARCHAR(20) NOT NULL DEFAULT 'MEMBER'
                          CHECK (project_role IN ('LEAD', 'MEMBER', 'VIEWER')),
    work_modality         VARCHAR(20) NOT NULL DEFAULT 'HIBRIDO'
                          CHECK (work_modality IN ('OFICINA', 'REMOTO', 'COWORKING', 'HIBRIDO')),
    weekly_schedule_json  JSONB NOT NULL DEFAULT '{}',
    joined_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, sitto_account_id)
);

CREATE INDEX IF NOT EXISTS idx_ws_project_members_account ON ws_project_members (sitto_account_id);

-- 3. Tareas Kanban/Lista por proyecto
CREATE TABLE IF NOT EXISTS ws_tasks (
    task_id           UUID PRIMARY KEY,
    project_id        UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
    code              VARCHAR(24) NOT NULL,
    title             VARCHAR(200) NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    status            VARCHAR(20) NOT NULL DEFAULT 'TODO'
                      CHECK (status IN ('BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED')),
    priority          VARCHAR(16) NOT NULL DEFAULT 'MEDIUM'
                      CHECK (priority IN ('URGENT', 'HIGH', 'MEDIUM', 'LOW')),
    area_tag          VARCHAR(60) NOT NULL DEFAULT 'General',
    due_at            TIMESTAMPTZ,
    position          INT NOT NULL DEFAULT 0,
    checklist_json    JSONB NOT NULL DEFAULT '[]',
    created_by        UUID NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, code)
);

CREATE INDEX IF NOT EXISTS idx_ws_tasks_project_status ON ws_tasks (project_id, status, position);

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
    created_by        UUID NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
