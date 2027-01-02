-- ============================================================================
-- SITTO ERP — MÓDULO 03: OPORTUNIDADES Y CRM (03_MODULE_OPPORTUNITIES_CRM.md)
-- Tablas: crm_*, políticas FORCE RLS por company_id y extensiones en bp_master / adm_company_settings
-- Idempotente y compatible con PostgreSQL 17 (sitto_erp_mod02_db)
-- ============================================================================

-- 1. Extensiones requeridas en configuración de sociedad y socios de negocio
ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS require_lost_opp_reason BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sync_potential_from_linked_doc BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE bp_master
  ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'PYG',
  ADD COLUMN IF NOT EXISTS tax_id VARCHAR(40),
  ADD COLUMN IF NOT EXISTS tax_doc_type VARCHAR(25) NOT NULL DEFAULT 'RUC',
  ADD COLUMN IF NOT EXISTS email VARCHAR(150),
  ADD COLUMN IF NOT EXISTS phone VARCHAR(50),
  ADD COLUMN IF NOT EXISTS phone1 VARCHAR(50),
  ADD COLUMN IF NOT EXISTS py_city_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS py_department_code SMALLINT,
  ADD COLUMN IF NOT EXISTS remarks TEXT,
  ADD COLUMN IF NOT EXISTS territory_id BIGINT,
  ADD COLUMN IF NOT EXISTS industry_id BIGINT,
  ADD COLUMN IF NOT EXISTS consent_marketing BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS billing_address VARCHAR(255),
  ADD COLUMN IF NOT EXISTS created_by BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT NOT NULL DEFAULT 0;

-- 2. Catálogos de Definiciones CRM (Setup)
CREATE TABLE IF NOT EXISTS crm_stage_definitions (
    stage_def_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    stage_num           SMALLINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    default_closing_pct erp_percent NOT NULL CHECK (default_closing_pct BETWEEN 0 AND 100),
    is_sales_stage      BOOLEAN NOT NULL DEFAULT TRUE,
    is_purchasing_stage BOOLEAN NOT NULL DEFAULT FALSE,
    is_cancelled        BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, stage_num)
);

CREATE TABLE IF NOT EXISTS crm_info_sources (
    source_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_interest_levels (
    interest_level_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(80) NOT NULL,
    sort_order          SMALLINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_interest_ranges (
    interest_range_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_competitors (
    competitor_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(120) NOT NULL,
    default_threat_lvl  VARCHAR(10) NOT NULL DEFAULT 'MEDIUM'
                        CHECK (default_threat_lvl IN ('LOW', 'MEDIUM', 'HIGH')),
    website             VARCHAR(150),
    memo                TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_partner_relationships (
    relationship_id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_opportunity_reasons (
    reason_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(120) NOT NULL,
    applicable_status   VARCHAR(10) NOT NULL DEFAULT 'BOTH'
                        CHECK (applicable_status IN ('WON', 'LOST', 'BOTH')),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_activity_types (
    act_type_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(80) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_activity_subjects (
    act_subject_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    act_type_id         BIGINT NOT NULL REFERENCES crm_activity_types(act_type_id),
    name                VARCHAR(120) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, act_type_id, name)
);

CREATE TABLE IF NOT EXISTS crm_activity_locations (
    location_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(100) NOT NULL,
    UNIQUE (company_id, name)
);

CREATE TABLE IF NOT EXISTS crm_activity_statuses (
    status_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    name                VARCHAR(60) NOT NULL,
    is_closed_state     BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (company_id, name)
);

-- 3. Oportunidades (Ventas y Compras — ObjType 97)
CREATE TABLE IF NOT EXISTS crm_opportunities (
    opp_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    opp_num                 BIGINT NOT NULL,
    opp_type                VARCHAR(15) NOT NULL DEFAULT 'SALES'
                            CHECK (opp_type IN ('SALES', 'PURCHASING')),
    name                    VARCHAR(150) NOT NULL,

    bp_id                   BIGINT NOT NULL,
    bp_code                 erp_code NOT NULL,
    bp_name                 VARCHAR(200) NOT NULL,
    contact_person_id       BIGINT,
    channel_bp_id           BIGINT,
    channel_contact_id      BIGINT,
    territory_id            BIGINT,
    industry_id             BIGINT,

    salesperson_id          BIGINT,
    owner_employee_id       BIGINT,
    branch_id               BIGINT,
    project_code            erp_code,
    info_source_id          BIGINT REFERENCES crm_info_sources(source_id),
    campaign_id             BIGINT,
    tech_contact_emp_id     BIGINT,

    start_date              DATE NOT NULL,
    predicted_closing_date  DATE NOT NULL,
    predicted_closing_days  INTEGER,
    actual_closing_date     DATE,
    status                  VARCHAR(10) NOT NULL DEFAULT 'OPEN'
                            CHECK (status IN ('OPEN', 'WON', 'LOST')),
    current_stage_line_num  INTEGER NOT NULL DEFAULT 0,
    current_stage_def_id    BIGINT REFERENCES crm_stage_definitions(stage_def_id),
    closing_pct             erp_percent NOT NULL DEFAULT 0 CHECK (closing_pct BETWEEN 0 AND 100),
    interest_level_id       BIGINT REFERENCES crm_interest_levels(interest_level_id),

    currency_code           erp_currency NOT NULL,
    exchange_rate           erp_rate NOT NULL DEFAULT 1,
    potential_amt_doc       erp_amount NOT NULL DEFAULT 0 CHECK (potential_amt_doc >= 0),
    potential_amt_lc        erp_amount NOT NULL DEFAULT 0,
    potential_amt_sc        erp_amount NOT NULL DEFAULT 0,
    weighted_amt_doc        erp_amount NOT NULL DEFAULT 0,
    weighted_amt_lc         erp_amount NOT NULL DEFAULT 0,
    weighted_amt_sc         erp_amount NOT NULL DEFAULT 0,
    gross_profit_pct        erp_percent NOT NULL DEFAULT 0,
    gross_profit_total_doc  erp_amount NOT NULL DEFAULT 0,
    gross_profit_total_lc   erp_amount NOT NULL DEFAULT 0,

    remarks                 TEXT,
    linked_final_obj_type   INTEGER,
    linked_final_doc_entry  BIGINT,
    udf_values              JSONB NOT NULL DEFAULT '{}',

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, opp_num),
    CONSTRAINT chk_opp_closing_date CHECK (
        (status = 'OPEN' AND actual_closing_date IS NULL) OR
        (status IN ('WON', 'LOST') AND actual_closing_date IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_opp_pipeline ON crm_opportunities (company_id, opp_type, status, predicted_closing_date);
CREATE INDEX IF NOT EXISTS idx_opp_bp       ON crm_opportunities (company_id, bp_id);
CREATE INDEX IF NOT EXISTS idx_opp_owner    ON crm_opportunities (company_id, owner_employee_id, salesperson_id);

CREATE TABLE IF NOT EXISTS crm_opportunity_stages (
    opp_id                  BIGINT NOT NULL REFERENCES crm_opportunities(opp_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    stage_def_id            BIGINT NOT NULL REFERENCES crm_stage_definitions(stage_def_id),
    start_date              DATE NOT NULL,
    closing_date            DATE NOT NULL,
    salesperson_id          BIGINT,
    owner_employee_id       BIGINT,
    stage_closing_pct       erp_percent NOT NULL CHECK (stage_closing_pct BETWEEN 0 AND 100),
    potential_amt_doc       erp_amount NOT NULL DEFAULT 0,
    potential_amt_lc        erp_amount NOT NULL DEFAULT 0,
    weighted_amt_doc        erp_amount NOT NULL DEFAULT 0,
    weighted_amt_lc         erp_amount NOT NULL DEFAULT 0,
    linked_obj_type         INTEGER,
    linked_doc_entry        BIGINT,
    linked_doc_num          BIGINT,
    linked_doc_chk_closed   BOOLEAN NOT NULL DEFAULT FALSE,
    linked_doc_cancelled    BOOLEAN NOT NULL DEFAULT FALSE,
    stage_status            VARCHAR(10) NOT NULL DEFAULT 'OPEN'
                            CHECK (stage_status IN ('OPEN', 'CLOSED')),
    remarks                 VARCHAR(255),
    udf_values              JSONB NOT NULL DEFAULT '{}',
    PRIMARY KEY (opp_id, line_num)
);

CREATE INDEX IF NOT EXISTS idx_opp_stages_doc ON crm_opportunity_stages (company_id, linked_obj_type, linked_doc_entry)
    WHERE linked_doc_entry IS NOT NULL;

CREATE TABLE IF NOT EXISTS crm_opportunity_partners (
    opp_id                  BIGINT NOT NULL REFERENCES crm_opportunities(opp_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    partner_bp_id           BIGINT,
    partner_name            VARCHAR(150) NOT NULL,
    relationship_id         BIGINT NOT NULL REFERENCES crm_partner_relationships(relationship_id),
    remarks                 VARCHAR(255),
    PRIMARY KEY (opp_id, line_num)
);

CREATE TABLE IF NOT EXISTS crm_opportunity_competitors (
    opp_id                  BIGINT NOT NULL REFERENCES crm_opportunities(opp_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    competitor_id           BIGINT NOT NULL REFERENCES crm_competitors(competitor_id),
    threat_level            VARCHAR(10) NOT NULL DEFAULT 'MEDIUM'
                            CHECK (threat_level IN ('LOW', 'MEDIUM', 'HIGH')),
    is_winner               BOOLEAN NOT NULL DEFAULT FALSE,
    remarks                 VARCHAR(255),
    PRIMARY KEY (opp_id, line_num)
);

CREATE TABLE IF NOT EXISTS crm_opportunity_interests (
    opp_id                  BIGINT NOT NULL REFERENCES crm_opportunities(opp_id) ON DELETE CASCADE,
    interest_range_id       BIGINT NOT NULL REFERENCES crm_interest_ranges(interest_range_id),
    company_id              BIGINT NOT NULL,
    is_primary              BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (opp_id, interest_range_id)
);

CREATE TABLE IF NOT EXISTS crm_opportunity_reasons_log (
    opp_id                  BIGINT NOT NULL REFERENCES crm_opportunities(opp_id) ON DELETE CASCADE,
    reason_id               BIGINT NOT NULL REFERENCES crm_opportunity_reasons(reason_id),
    company_id              BIGINT NOT NULL,
    remarks                 VARCHAR(255),
    PRIMARY KEY (opp_id, reason_id)
);

-- 4. Actividades y Motor de Recurrencia (ObjType 33)
CREATE TABLE IF NOT EXISTS crm_activity_recurrences (
    recurrence_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    pattern_type            VARCHAR(15) NOT NULL
                            CHECK (pattern_type IN ('DAILY', 'WEEKLY', 'MONTHLY', 'ANNUALLY')),
    interval_value          SMALLINT NOT NULL DEFAULT 1 CHECK (interval_value >= 1),
    days_of_week            SMALLINT[],
    day_of_month            SMALLINT,
    week_of_month           SMALLINT,
    month_of_year           SMALLINT,
    series_start_date       DATE NOT NULL,
    end_type                VARCHAR(25) NOT NULL DEFAULT 'NO_END'
                            CHECK (end_type IN ('NO_END', 'AFTER_OCCURRENCES', 'END_BY_DATE')),
    max_occurrences         INTEGER,
    series_end_date         DATE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL
);

ALTER TABLE crm_activity_recurrences
  ALTER COLUMN end_type TYPE VARCHAR(25);

CREATE TABLE IF NOT EXISTS crm_activities (
    activity_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    action_type             VARCHAR(15) NOT NULL
                            CHECK (action_type IN ('PHONE_CALL', 'MEETING', 'TASK', 'NOTE', 'CAMPAIGN', 'OTHER')),
    act_type_id             BIGINT REFERENCES crm_activity_types(act_type_id),
    act_subject_id          BIGINT REFERENCES crm_activity_subjects(act_subject_id),
    status_id               BIGINT REFERENCES crm_activity_statuses(status_id),
    priority                VARCHAR(10) NOT NULL DEFAULT 'NORMAL'
                            CHECK (priority IN ('LOW', 'NORMAL', 'HIGH')),

    assigned_user_id        BIGINT,
    assigned_employee_id    BIGINT,
    assigned_recipient_list BIGINT[],
    handled_by_user_id      BIGINT NOT NULL,
    is_personal             BOOLEAN NOT NULL DEFAULT FALSE,
    is_inactive             BOOLEAN NOT NULL DEFAULT FALSE,
    is_closed               BOOLEAN NOT NULL DEFAULT FALSE,
    closed_at               TIMESTAMPTZ,

    bp_id                   BIGINT,
    contact_person_id       BIGINT,
    phone                   VARCHAR(50),
    linked_obj_type         INTEGER,
    linked_doc_entry        BIGINT,
    linked_opp_stage_line   INTEGER,
    parent_activity_id      BIGINT REFERENCES crm_activities(activity_id),

    start_datetime          TIMESTAMPTZ NOT NULL,
    end_datetime            TIMESTAMPTZ NOT NULL,
    duration_minutes        INTEGER NOT NULL DEFAULT 30 CHECK (duration_minutes >= 0),
    is_all_day              BOOLEAN NOT NULL DEFAULT FALSE,
    location_id             BIGINT REFERENCES crm_activity_locations(location_id),
    meeting_address         VARCHAR(255),

    reminder_enabled        BOOLEAN NOT NULL DEFAULT FALSE,
    reminder_qty            INTEGER DEFAULT 15,
    reminder_unit           VARCHAR(10) DEFAULT 'MINUTES' CHECK (reminder_unit IN ('MINUTES', 'HOURS', 'DAYS')),
    reminder_trigger_at     TIMESTAMPTZ,
    reminder_sent           BOOLEAN NOT NULL DEFAULT FALSE,
    reminder_snoozed_until  TIMESTAMPTZ,

    recurrence_id           BIGINT REFERENCES crm_activity_recurrences(recurrence_id),
    recurrence_seq_num      INTEGER,
    is_recurrence_exception BOOLEAN NOT NULL DEFAULT FALSE,

    notes                   TEXT,
    content_rich_text       TEXT,
    attachment_ids          BIGINT[] NOT NULL DEFAULT '{}',
    udf_values              JSONB NOT NULL DEFAULT '{}',

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT chk_act_time CHECK (end_datetime >= start_datetime)
);

CREATE INDEX IF NOT EXISTS idx_act_calendar ON crm_activities (company_id, assigned_user_id, start_datetime, end_datetime);
CREATE INDEX IF NOT EXISTS idx_act_reminder ON crm_activities (reminder_trigger_at)
    WHERE reminder_enabled = TRUE AND reminder_sent = FALSE AND is_closed = FALSE;
CREATE INDEX IF NOT EXISTS idx_act_linked ON crm_activities (company_id, linked_obj_type, linked_doc_entry)
    WHERE linked_doc_entry IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_act_bp ON crm_activities (company_id, bp_id) WHERE bp_id IS NOT NULL;

-- 5. Grupos Objetivo y Campañas de Marketing (ObjType 1101 / 1100)
CREATE TABLE IF NOT EXISTS crm_target_groups (
    target_group_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    group_type              VARCHAR(15) NOT NULL DEFAULT 'CUSTOMER'
                            CHECK (group_type IN ('CUSTOMER', 'VENDOR', 'LEAD', 'MIXED')),
    is_dynamic              BOOLEAN NOT NULL DEFAULT FALSE,
    filter_criteria_json    JSONB,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS crm_target_group_members (
    target_group_id         BIGINT NOT NULL REFERENCES crm_target_groups(target_group_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    contact_person_id       BIGINT,
    email_snapshot          VARCHAR(150),
    phone_snapshot          VARCHAR(50),
    is_opted_out            BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (target_group_id, line_num)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_member_dedup
    ON crm_target_group_members (target_group_id, bp_id, COALESCE(contact_person_id, -1));

CREATE TABLE IF NOT EXISTS crm_campaigns (
    campaign_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    campaign_num            BIGINT NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    campaign_type           VARCHAR(15) NOT NULL
                            CHECK (campaign_type IN ('EMAIL', 'MAIL', 'FAX', 'PHONE_CALL', 'SMS', 'WEB', 'EVENT', 'OTHER')),
    target_group_id         BIGINT REFERENCES crm_target_groups(target_group_id),
    owner_employee_id       BIGINT,
    status                  VARCHAR(15) NOT NULL DEFAULT 'OPEN'
                            CHECK (status IN ('OPEN', 'EXECUTED', 'FINISHED', 'CANCELLED')),
    start_date              DATE NOT NULL,
    finish_date             DATE,
    budget_lc               erp_amount NOT NULL DEFAULT 0,
    actual_cost_lc          erp_amount NOT NULL DEFAULT 0,
    expected_revenue_lc     erp_amount NOT NULL DEFAULT 0,
    remarks                 TEXT,
    template_subject        VARCHAR(200),
    template_body_html      TEXT,
    attachment_ids          BIGINT[] NOT NULL DEFAULT '{}',
    udf_values              JSONB NOT NULL DEFAULT '{}',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, campaign_num)
);

CREATE TABLE IF NOT EXISTS crm_campaign_bps (
    campaign_id             BIGINT NOT NULL REFERENCES crm_campaigns(campaign_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    bp_id                   BIGINT NOT NULL,
    contact_person_id       BIGINT,
    delivery_status         VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                            CHECK (delivery_status IN ('PENDING', 'SENT', 'DELIVERED', 'BOUNCED', 'OPTED_OUT')),
    sent_at                 TIMESTAMPTZ,
    has_responded           BOOLEAN NOT NULL DEFAULT FALSE,
    response_type           VARCHAR(30),
    response_date           DATE,
    response_notes          VARCHAR(255),
    generated_obj_type      INTEGER,
    generated_doc_entry     BIGINT,
    generated_activity_id   BIGINT REFERENCES crm_activities(activity_id),
    PRIMARY KEY (campaign_id, line_num)
);

CREATE TABLE IF NOT EXISTS crm_campaign_items (
    campaign_id             BIGINT NOT NULL REFERENCES crm_campaigns(campaign_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    item_id                 BIGINT,
    item_group_id           BIGINT,
    description             VARCHAR(200),
    PRIMARY KEY (campaign_id, line_num),
    CHECK (item_id IS NOT NULL OR item_group_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS crm_campaign_partners (
    campaign_id             BIGINT NOT NULL REFERENCES crm_campaigns(campaign_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    partner_bp_id           BIGINT,
    partner_name            VARCHAR(150) NOT NULL,
    relationship_id         BIGINT REFERENCES crm_partner_relationships(relationship_id),
    remarks                 VARCHAR(255),
    PRIMARY KEY (campaign_id, line_num)
);

-- 6. Row-Level Security (FORCE RLS) y Permisos por Rol
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'crm_stage_definitions',
    'crm_info_sources',
    'crm_interest_levels',
    'crm_interest_ranges',
    'crm_competitors',
    'crm_partner_relationships',
    'crm_opportunity_reasons',
    'crm_activity_types',
    'crm_activity_subjects',
    'crm_activity_locations',
    'crm_activity_statuses',
    'crm_opportunities',
    'crm_opportunity_stages',
    'crm_opportunity_partners',
    'crm_opportunity_competitors',
    'crm_opportunity_interests',
    'crm_opportunity_reasons_log',
    'crm_activity_recurrences',
    'crm_activities',
    'crm_target_groups',
    'crm_target_group_members',
    'crm_campaigns',
    'crm_campaign_bps',
    'crm_campaign_items',
    'crm_campaign_partners'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod03_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod03_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT LIKE 'iam\_%' ESCAPE '\'
      AND tablename NOT LIKE 'ws\_%' ESCAPE '\'
      AND tablename NOT LIKE 'wal\_%' ESCAPE '\'
      AND tablename NOT LIKE 'sc\_%' ESCAPE '\'
      AND tablename <> 'sitto_schema_migrations'
      AND (
        tablename LIKE 'adm\_%' ESCAPE '\'
        OR tablename LIKE 'fin\_%' ESCAPE '\'
        OR tablename LIKE 'bp\_%' ESCAPE '\'
        OR tablename LIKE 'crm\_%' ESCAPE '\'
        OR tablename LIKE 'sls\_%' ESCAPE '\'
        OR tablename LIKE 'pur\_%' ESCAPE '\'
        OR tablename LIKE 'inv\_%' ESCAPE '\'
        OR tablename LIKE 'rsc\_%' ESCAPE '\'
        OR tablename LIKE 'prod\_%' ESCAPE '\'
        OR tablename LIKE 'mrp\_%' ESCAPE '\'
        OR tablename LIKE 'svc\_%' ESCAPE '\'
        OR tablename LIKE 'srv\_%' ESCAPE '\'
        OR tablename LIKE 'hr\_%' ESCAPE '\'
        OR tablename LIKE 'prj\_%' ESCAPE '\'
        OR tablename LIKE 'bi\_%' ESCAPE '\'
        OR tablename LIKE 'rpt\_%' ESCAPE '\'
        OR tablename LIKE 'sifen\_%' ESCAPE '\'
        OR tablename LIKE 'bnk\_%' ESCAPE '\'
        OR tablename LIKE 'fa\_%' ESCAPE '\'
        OR tablename LIKE 'apr\_%' ESCAPE '\'
        OR tablename LIKE 'ext\_%' ESCAPE '\'
        OR tablename LIKE 'sec\_%' ESCAPE '\'
        OR tablename LIKE 'tax\_%' ESCAPE '\'
        OR tablename LIKE 'prc\_%' ESCAPE '\'
        OR tablename LIKE 'mkt\_%' ESCAPE '\'
        OR tablename LIKE 'sys\_%' ESCAPE '\'
        OR tablename LIKE 'demo\_%' ESCAPE '\'
      )
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO erp_readonly_role', t);
    END IF;
  END LOOP;
END
$$;
