-- ============================================================================
-- SITTO ERP — MÓDULO 13: SERVICIO POSTVENTA, CONTRATOS SLA Y SOPORTE DE CAMPO
-- Cumple con modules/12.md (12_MODULE_SERVICE.md) y Gate 12/13.
-- PostgreSQL 17+ con dominios exactos, FTS tsvector, SLA hábil y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extensiones idempotentes sobre maestros compartidos
-- ----------------------------------------------------------------------------
ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS auto_create_equipment_card BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS warranty_expense_acct_code erp_code NOT NULL DEFAULT '6.1.01.001';

ALTER TABLE demo_items
  ADD COLUMN IF NOT EXISTS tracking_method VARCHAR(15) NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS item_group_id BIGINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS item_group_code VARCHAR(40) NOT NULL DEFAULT 'GRP-GENERAL',
  ADD COLUMN IF NOT EXISTS warranty_template_code VARCHAR(30);

-- ----------------------------------------------------------------------------
-- 2. Catálogos de Definiciones de Servicio (Service Setup)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS svc_queues (
    queue_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    queue_code              VARCHAR(30) NOT NULL,
    description             VARCHAR(120) NOT NULL,
    manager_user_id         BIGINT NOT NULL,
    email                   VARCHAR(150),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, queue_code)
);

CREATE TABLE IF NOT EXISTS svc_queue_members (
    company_id              BIGINT NOT NULL,
    queue_id                BIGINT NOT NULL REFERENCES svc_queues(queue_id) ON DELETE CASCADE,
    user_id                 BIGINT NOT NULL,
    PRIMARY KEY (company_id, queue_id, user_id)
);

CREATE TABLE IF NOT EXISTS svc_origins (
    origin_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(80) NOT NULL,
    description             VARCHAR(200),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS svc_problem_types (
    problem_type_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    description             VARCHAR(200),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS svc_problem_subtypes (
    problem_subtype_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    problem_type_id         BIGINT REFERENCES svc_problem_types(problem_type_id) ON DELETE CASCADE,
    name                    VARCHAR(100) NOT NULL,
    description             VARCHAR(200),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_svc_problem_subtypes_uniq
    ON svc_problem_subtypes (company_id, COALESCE(problem_type_id, 0), name);

CREATE TABLE IF NOT EXISTS svc_call_types (
    call_type_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    description             VARCHAR(200),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS svc_call_statuses (
    status_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    status_code             VARCHAR(30) NOT NULL,
    name                    VARCHAR(80) NOT NULL,
    is_system_status        BOOLEAN NOT NULL DEFAULT FALSE,
    is_closed_status        BOOLEAN NOT NULL DEFAULT FALSE,
    pauses_sla_clock        BOOLEAN NOT NULL DEFAULT FALSE,
    requires_resolution_txt BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order              SMALLINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, status_code)
);

CREATE TABLE IF NOT EXISTS svc_contract_templates (
    template_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    template_code           VARCHAR(30) NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    contract_class          VARCHAR(20) NOT NULL DEFAULT 'REGULAR'
                            CHECK (contract_class IN ('WARRANTY', 'REGULAR', 'PREVENTIVE', 'VIP')),
    duration_months         INTEGER NOT NULL DEFAULT 12 CHECK (duration_months >= 1),
    is_renewal_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
    remind_before_qty       INTEGER NOT NULL DEFAULT 30,
    remind_before_unit      VARCHAR(10) NOT NULL DEFAULT 'DAYS' CHECK (remind_before_unit IN ('DAYS', 'WEEKS', 'MONTHS')),
    response_time_val       INTEGER NOT NULL DEFAULT 4 CHECK (response_time_val >= 0),
    response_time_unit      VARCHAR(10) NOT NULL DEFAULT 'HOURS' CHECK (response_time_unit IN ('MINUTES', 'HOURS', 'DAYS')),
    resolution_time_val     INTEGER NOT NULL DEFAULT 24 CHECK (resolution_time_val >= 0),
    resolution_time_unit    VARCHAR(10) NOT NULL DEFAULT 'HOURS' CHECK (resolution_time_unit IN ('MINUTES', 'HOURS', 'DAYS')),
    include_parts           BOOLEAN NOT NULL DEFAULT TRUE,
    include_labor           BOOLEAN NOT NULL DEFAULT TRUE,
    include_travel          BOOLEAN NOT NULL DEFAULT FALSE,
    parts_discount_pct      erp_percent NOT NULL DEFAULT 100,
    labor_discount_pct      erp_percent NOT NULL DEFAULT 100,
    travel_discount_pct     erp_percent NOT NULL DEFAULT 0,
    include_holidays        BOOLEAN NOT NULL DEFAULT FALSE,
    default_hours_json      JSONB NOT NULL DEFAULT '{}',
    remarks                 TEXT,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, template_code)
);

-- ----------------------------------------------------------------------------
-- 3. Tarjetas de Equipo (ObjType 176 — OINS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS svc_equipment_cards (
    equipment_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    card_type               VARCHAR(15) NOT NULL DEFAULT 'SALES'
                            CHECK (card_type IN ('SALES', 'PURCHASING')),
    item_id                 BIGINT NOT NULL,
    item_code               erp_code NOT NULL,
    item_name               VARCHAR(200) NOT NULL,
    serial_id               BIGINT,
    mnf_serial_num          VARCHAR(80),
    internal_serial_num     VARCHAR(80) NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    contact_person_id       BIGINT,
    direct_bp_id            BIGINT,

    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'RETURNED', 'TERMINATED', 'LOANED', 'IN_REPAIR_LAB')),
    technician_emp_id       BIGINT,
    territory_id            BIGINT,
    branch_id               BIGINT,

    install_street          VARCHAR(200),
    install_city            VARCHAR(100),
    install_state           VARCHAR(50),
    install_country         CHAR(2),
    install_zip             VARCHAR(30),
    install_building        VARCHAR(120),
    install_latitude        NUMERIC(10, 7),
    install_longitude       NUMERIC(10, 7),

    source_deliv_obj_type   INTEGER,
    source_deliv_entry      BIGINT,
    source_inv_entry        BIGINT,
    delivery_date           DATE,
    warranty_start_date     DATE,
    warranty_end_date       DATE,
    warranty_contract_id    BIGINT,

    attachment_ids          BIGINT[] NOT NULL DEFAULT '{}',
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}',

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, card_type, item_id, internal_serial_num)
);

CREATE INDEX IF NOT EXISTS idx_svc_equip_bp     ON svc_equipment_cards (company_id, bp_id, status);
CREATE INDEX IF NOT EXISTS idx_svc_equip_serial ON svc_equipment_cards (company_id, internal_serial_num);
CREATE INDEX IF NOT EXISTS idx_svc_equip_mnf    ON svc_equipment_cards (company_id, mnf_serial_num) WHERE mnf_serial_num IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Contratos de Servicio y Horarios SLA (ObjType 190 — OCTR / CTR1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS svc_contracts (
    contract_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 1,
    contract_num            BIGINT NOT NULL,
    contract_type           VARCHAR(20) NOT NULL
                            CHECK (contract_type IN ('CUSTOMER', 'ITEM_GROUP', 'SERIAL_NUMBER')),
    contract_class          VARCHAR(20) NOT NULL DEFAULT 'REGULAR'
                            CHECK (contract_class IN ('WARRANTY', 'REGULAR', 'PREVENTIVE', 'VIP')),
    template_id             BIGINT REFERENCES svc_contract_templates(template_id),
    status                  VARCHAR(15) NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT', 'APPROVED', 'ON_HOLD', 'TERMINATED')),

    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    contact_person_id       BIGINT,
    owner_employee_id       BIGINT,
    branch_id               BIGINT,
    description             VARCHAR(200),
    start_date              DATE NOT NULL,
    end_date                DATE NOT NULL,
    termination_date        DATE,
    is_renewal_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    remind_before_qty       INTEGER DEFAULT 30,
    remind_before_unit      VARCHAR(10) DEFAULT 'DAYS',
    renewed_from_id         BIGINT REFERENCES svc_contracts(contract_id),

    service_type            VARCHAR(15) NOT NULL DEFAULT 'REGULAR' CHECK (service_type IN ('REGULAR', 'WARRANTY')),
    response_time_val       INTEGER NOT NULL DEFAULT 4,
    response_time_unit      VARCHAR(10) NOT NULL DEFAULT 'HOURS' CHECK (response_time_unit IN ('MINUTES', 'HOURS', 'DAYS')),
    resolution_time_val     INTEGER NOT NULL DEFAULT 24,
    resolution_time_unit    VARCHAR(10) NOT NULL DEFAULT 'HOURS' CHECK (resolution_time_unit IN ('MINUTES', 'HOURS', 'DAYS')),
    include_parts           BOOLEAN NOT NULL DEFAULT TRUE,
    include_labor           BOOLEAN NOT NULL DEFAULT TRUE,
    include_travel          BOOLEAN NOT NULL DEFAULT FALSE,
    parts_discount_pct      erp_percent NOT NULL DEFAULT 100,
    labor_discount_pct      erp_percent NOT NULL DEFAULT 100,
    travel_discount_pct     erp_percent NOT NULL DEFAULT 0,
    include_holidays        BOOLEAN NOT NULL DEFAULT FALSE,
    timezone_iana           VARCHAR(60) NOT NULL DEFAULT 'America/Asuncion',

    recurring_template_id   BIGINT,
    annual_contract_val_lc  erp_amount NOT NULL DEFAULT 0,

    remarks                 TEXT,
    attachment_ids          BIGINT[] NOT NULL DEFAULT '{}',
    udf_values              JSONB NOT NULL DEFAULT '{}',

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, series_id, contract_num),
    CONSTRAINT chk_svc_contract_dates CHECK (start_date <= end_date)
);

CREATE TABLE IF NOT EXISTS svc_contract_lines (
    contract_id             BIGINT NOT NULL REFERENCES svc_contracts(contract_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    equipment_id            BIGINT REFERENCES svc_equipment_cards(equipment_id),
    item_id                 BIGINT,
    item_group_id           BIGINT,
    item_group_code         VARCHAR(40),
    internal_serial_num     VARCHAR(80),
    mnf_serial_num          VARCHAR(80),
    line_start_date         DATE,
    line_end_date           DATE,
    termination_date        DATE,
    PRIMARY KEY (contract_id, line_num)
);

CREATE TABLE IF NOT EXISTS svc_contract_coverage_hours (
    contract_id             BIGINT NOT NULL REFERENCES svc_contracts(contract_id) ON DELETE CASCADE,
    weekday_num             SMALLINT NOT NULL CHECK (weekday_num BETWEEN 1 AND 7),
    company_id              BIGINT NOT NULL,
    is_covered              BOOLEAN NOT NULL DEFAULT TRUE,
    start_time              TIME NOT NULL DEFAULT '08:00:00',
    end_time                TIME NOT NULL DEFAULT '18:00:00',
    PRIMARY KEY (contract_id, weekday_num),
    CONSTRAINT chk_svc_hours CHECK (NOT is_covered OR end_time > start_time)
);

-- ----------------------------------------------------------------------------
-- 5. Base de Conocimientos de Soluciones (ObjType 189 — OSLT)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS svc_solutions (
    solution_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    solution_code           VARCHAR(30) NOT NULL,
    item_id                 BIGINT,
    item_code               erp_code,
    item_group_id           BIGINT,
    status                  VARCHAR(15) NOT NULL DEFAULT 'PUBLISH'
                            CHECK (status IN ('PUBLISH', 'REVIEW', 'INTERNAL')),
    subject                 VARCHAR(200) NOT NULL,
    symptom                 TEXT NOT NULL,
    cause                   TEXT,
    description             TEXT NOT NULL,
    owner_user_id           BIGINT NOT NULL,
    usage_count             INTEGER NOT NULL DEFAULT 0,
    attachment_ids          BIGINT[] NOT NULL DEFAULT '{}',
    search_vector           TSVECTOR GENERATED ALWAYS AS (
        setweight(to_tsvector('spanish', COALESCE(subject, '')), 'A') ||
        setweight(to_tsvector('spanish', COALESCE(symptom, '')), 'A') ||
        setweight(to_tsvector('spanish', COALESCE(cause, '')), 'B') ||
        setweight(to_tsvector('spanish', COALESCE(description, '')), 'C')
    ) STORED,
    udf_values              JSONB NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, solution_code)
);

CREATE INDEX IF NOT EXISTS idx_svc_solutions_fts ON svc_solutions USING GIN (search_vector);

-- ----------------------------------------------------------------------------
-- 6. Llamadas de Servicio (ObjType 191 — OSCL), Pausas SLA, Visitas y Gastos
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS svc_calls (
    call_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 1,
    call_num                BIGINT NOT NULL,
    call_category           VARCHAR(15) NOT NULL DEFAULT 'SALES'
                            CHECK (call_category IN ('SALES', 'PURCHASING')),
    subject                 VARCHAR(200) NOT NULL,
    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    contact_person_id       BIGINT,
    telephone               VARCHAR(50),
    bp_ref_num              VARCHAR(100),

    equipment_id            BIGINT REFERENCES svc_equipment_cards(equipment_id),
    item_id                 BIGINT,
    item_code               erp_code,
    item_name               VARCHAR(200),
    internal_serial_num     VARCHAR(80),
    mnf_serial_num          VARCHAR(80),
    contract_id             BIGINT REFERENCES svc_contracts(contract_id),
    contract_end_date_snap  DATE,

    status_id               BIGINT NOT NULL REFERENCES svc_call_statuses(status_id),
    priority                VARCHAR(10) NOT NULL DEFAULT 'MEDIUM'
                            CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    origin_id               BIGINT REFERENCES svc_origins(origin_id),
    problem_type_id         BIGINT REFERENCES svc_problem_types(problem_type_id),
    problem_subtype_id      BIGINT REFERENCES svc_problem_subtypes(problem_subtype_id),
    call_type_id            BIGINT REFERENCES svc_call_types(call_type_id),
    queue_id                BIGINT REFERENCES svc_queues(queue_id),
    assignee_user_id        BIGINT,
    technician_emp_id       BIGINT,
    owner_employee_id       BIGINT,
    branch_id               BIGINT,
    project_code            erp_code,

    opened_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    response_due_at         TIMESTAMPTZ,
    responded_at            TIMESTAMPTZ,
    response_sla_met        BOOLEAN,
    resolution_due_at       TIMESTAMPTZ,
    closed_at               TIMESTAMPTZ,
    resolution_sla_met      BOOLEAN,
    sla_paused_since        TIMESTAMPTZ,
    total_paused_seconds    BIGINT NOT NULL DEFAULT 0,
    is_sla_breach_notified  BOOLEAN NOT NULL DEFAULT FALSE,

    description             TEXT,
    resolution_text         TEXT,
    service_address_json    JSONB NOT NULL DEFAULT '{}',
    attachment_ids          BIGINT[] NOT NULL DEFAULT '{}',
    udf_values              JSONB NOT NULL DEFAULT '{}',

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, series_id, call_num)
);

CREATE INDEX IF NOT EXISTS idx_svc_calls_monitor ON svc_calls (company_id, status_id, priority, resolution_due_at);
CREATE INDEX IF NOT EXISTS idx_svc_calls_queue   ON svc_calls (company_id, queue_id, assignee_user_id);
CREATE INDEX IF NOT EXISTS idx_svc_calls_bp      ON svc_calls (company_id, bp_id, equipment_id);

CREATE TABLE IF NOT EXISTS svc_call_sla_pauses (
    pause_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    call_id                 BIGINT NOT NULL REFERENCES svc_calls(call_id) ON DELETE CASCADE,
    status_id               BIGINT NOT NULL REFERENCES svc_call_statuses(status_id),
    paused_at               TIMESTAMPTZ NOT NULL,
    resumed_at              TIMESTAMPTZ,
    effective_biz_seconds   BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS svc_call_solutions (
    call_id                 BIGINT NOT NULL REFERENCES svc_calls(call_id) ON DELETE CASCADE,
    solution_id             BIGINT NOT NULL REFERENCES svc_solutions(solution_id),
    company_id              BIGINT NOT NULL,
    linked_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    linked_by               BIGINT NOT NULL,
    PRIMARY KEY (call_id, solution_id)
);

CREATE TABLE IF NOT EXISTS svc_call_schedules (
    schedule_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    call_id                 BIGINT NOT NULL REFERENCES svc_calls(call_id) ON DELETE CASCADE,
    technician_emp_id       BIGINT NOT NULL,
    scheduled_start         TIMESTAMPTZ NOT NULL,
    scheduled_end           TIMESTAMPTZ NOT NULL,
    actual_checkin_at       TIMESTAMPTZ,
    actual_checkout_at      TIMESTAMPTZ,
    checkin_lat             NUMERIC(10, 7),
    checkin_lng             NUMERIC(10, 7),
    travel_minutes          INTEGER NOT NULL DEFAULT 0,
    work_minutes            INTEGER NOT NULL DEFAULT 0,
    is_closed               BOOLEAN NOT NULL DEFAULT FALSE,
    customer_signature_key  VARCHAR(255),
    signer_name             VARCHAR(120),
    technician_notes        TEXT,
    linked_activity_id      BIGINT,
    CONSTRAINT chk_svc_sched_time CHECK (scheduled_end >= scheduled_start)
);

CREATE TABLE IF NOT EXISTS svc_call_expenses (
    call_id                 BIGINT NOT NULL REFERENCES svc_calls(call_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    doc_obj_type            INTEGER NOT NULL
                            CHECK (doc_obj_type IN (23, 17, 15, 16, 13, 14, 22, 20, 21, 18, 19, 67, 59, 60)),
    doc_entry               BIGINT NOT NULL,
    doc_num                 BIGINT NOT NULL,
    doc_posting_date        DATE NOT NULL,
    expense_category        VARCHAR(15) NOT NULL DEFAULT 'PARTS'
                            CHECK (expense_category IN ('PARTS', 'LABOR', 'TRAVEL', 'OTHER')),
    is_covered_by_contract  BOOLEAN NOT NULL DEFAULT FALSE,
    discount_pct_applied    erp_percent NOT NULL DEFAULT 0,
    gross_amount_lc         erp_amount NOT NULL DEFAULT 0,
    covered_amount_lc       erp_amount NOT NULL DEFAULT 0,
    net_billable_lc         erp_amount NOT NULL DEFAULT 0,
    transfer_direction      VARCHAR(15) CHECK (transfer_direction IN ('TO_TECHNICIAN', 'FROM_TECHNICIAN', 'TO_CUSTOMER')),
    warehouse_from          erp_code,
    warehouse_to            erp_code,
    item_code               erp_code,
    quantity                erp_qty NOT NULL DEFAULT 0,
    doc_total_lc            erp_amount NOT NULL DEFAULT 0,
    linked_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    linked_by               BIGINT NOT NULL,
    PRIMARY KEY (call_id, line_num)
);

CREATE INDEX IF NOT EXISTS idx_svc_exp_doc ON svc_call_expenses (company_id, doc_obj_type, doc_entry);

CREATE TABLE IF NOT EXISTS svc_monitor_outbox (
    outbox_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    alert_type              VARCHAR(25) NOT NULL CHECK (alert_type IN ('PRE_BREACH', 'BREACH', 'CONTRACT_RENEWAL')),
    priority                VARCHAR(10) NOT NULL DEFAULT 'HIGH' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    target_user_id          BIGINT NOT NULL,
    call_id                 BIGINT REFERENCES svc_calls(call_id) ON DELETE CASCADE,
    contract_id             BIGINT REFERENCES svc_contracts(contract_id) ON DELETE CASCADE,
    queue_id                BIGINT REFERENCES svc_queues(queue_id) ON DELETE SET NULL,
    message                 TEXT NOT NULL,
    payload_json            JSONB NOT NULL DEFAULT '{}',
    is_read                 BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. Row-Level Security (FORCE RLS) y Permisos Explícitos (solo tablas svc_*)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'svc_queues',
    'svc_queue_members',
    'svc_origins',
    'svc_problem_types',
    'svc_problem_subtypes',
    'svc_call_types',
    'svc_call_statuses',
    'svc_contract_templates',
    'svc_equipment_cards',
    'svc_contracts',
    'svc_contract_lines',
    'svc_contract_coverage_hours',
    'svc_solutions',
    'svc_calls',
    'svc_call_sla_pauses',
    'svc_call_solutions',
    'svc_call_schedules',
    'svc_call_expenses',
    'svc_monitor_outbox'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod13_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod13_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON SEQUENCE svc_queues_queue_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_origins_origin_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_problem_types_problem_type_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_problem_subtypes_problem_subtype_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_call_types_call_type_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_call_statuses_status_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_contract_templates_template_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_equipment_cards_equipment_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_contracts_contract_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_solutions_solution_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_calls_call_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_call_sla_pauses_pause_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_call_schedules_schedule_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE svc_monitor_outbox_outbox_id_seq TO erp_app_user;
