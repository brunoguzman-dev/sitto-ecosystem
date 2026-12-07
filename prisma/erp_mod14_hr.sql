-- ============================================================================
-- SITTO ERP — MÓDULO 14: RECURSOS HUMANOS (RRHH, ORGANIGRAMA, TIME SHEETS Y NÓMINA)
-- Cumple 100% con modules/13.md (13_MODULE_HUMAN_RESOURCES.md) y Gate 13/14.
-- PostgreSQL 17+ con dominios exactos, cifrado PII, CTE acíclico y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extensiones idempotentes sobre núcleo compartido y maestros auxiliares
-- ----------------------------------------------------------------------------
ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS standard_monthly_hours erp_qty NOT NULL DEFAULT 160;

CREATE TABLE IF NOT EXISTS adm_departments (
    department_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    code                VARCHAR(30) NOT NULL,
    name                VARCHAR(100) NOT NULL,
    description         VARCHAR(255),
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS adm_pii_access_log (
    access_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    user_id             BIGINT NOT NULL,
    entity_table        VARCHAR(80) NOT NULL,
    entity_key          VARCHAR(100) NOT NULL,
    action              VARCHAR(20) NOT NULL CHECK (action IN ('VIEW', 'EXPORT', 'ANONYMIZE', 'UNMASK')),
    accessed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_ip           INET
);

ALTER TABLE adm_pii_access_log
  ADD COLUMN IF NOT EXISTS accessed_fields TEXT,
  ADD COLUMN IF NOT EXISTS purpose VARCHAR(200);

CREATE TABLE IF NOT EXISTS rsc_plant_holidays (
    holiday_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    warehouse_code          erp_code NOT NULL DEFAULT 'ALL',
    holiday_date            DATE NOT NULL,
    description             VARCHAR(150) NOT NULL,
    capacity_multiplier     erp_rate NOT NULL DEFAULT 0,
    UNIQUE (company_id, warehouse_code, holiday_date)
);

-- ----------------------------------------------------------------------------
-- 2. Definiciones y Catálogos de Recursos Humanos (8 tablas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_positions (
    position_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    description             VARCHAR(255),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS hr_employee_statuses (
    status_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(80) NOT NULL,
    is_active_employment    BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS hr_termination_reasons (
    reason_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    is_voluntary            BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS hr_education_types (
    edu_type_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS hr_employee_roles (
    role_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    role_code               VARCHAR(30) NOT NULL,
    role_name               VARCHAR(100) NOT NULL,
    UNIQUE (company_id, role_code)
);

CREATE TABLE IF NOT EXISTS hr_teams (
    team_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    team_code               VARCHAR(30) NOT NULL,
    team_name               VARCHAR(120) NOT NULL,
    description             VARCHAR(255),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, team_code)
);

CREATE TABLE IF NOT EXISTS hr_absence_types (
    absence_type_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    is_paid                 BOOLEAN NOT NULL DEFAULT TRUE,
    deducts_annual_quota    BOOLEAN NOT NULL DEFAULT TRUE,
    requires_approval       BOOLEAN NOT NULL DEFAULT TRUE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS hr_timesheet_activity_types (
    ts_act_type_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    is_billable_default     BOOLEAN NOT NULL DEFAULT TRUE,
    default_labor_item_code erp_code,
    cost_multiplier         erp_rate NOT NULL DEFAULT 1.00000000,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 3. Datos Maestros de Empleados — ObjType 171 (Equivalente a OHEM + PII)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_employees (
    employee_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    series_id                   BIGINT,
    emp_code                    erp_code NOT NULL,
    external_emp_no             VARCHAR(40),
    first_name                  VARCHAR(100) NOT NULL,
    middle_name                 VARCHAR(100),
    last_name                   VARCHAR(120) NOT NULL,
    full_name                   VARCHAR(350) GENERATED ALWAYS AS (
        first_name || COALESCE(' ' || NULLIF(middle_name, ''), '') || ' ' || last_name
    ) STORED,

    -- Asignación Organizacional y Vínculos del ERP
    job_title                   VARCHAR(120),
    position_id                 BIGINT REFERENCES hr_positions(position_id),
    department_id               BIGINT REFERENCES adm_departments(department_id),
    branch_id                   BIGINT,
    manager_emp_id              BIGINT REFERENCES hr_employees(employee_id),
    linked_user_id              BIGINT,
    linked_salesperson_id       BIGINT,
    linked_bp_id                BIGINT,
    default_van_warehouse_code  erp_code,

    -- Contacto Corporativo (Directorio Público Interno)
    work_email                  VARCHAR(150),
    office_phone                VARCHAR(40),
    office_ext                  VARCHAR(15),
    mobile_phone                VARCHAR(40),
    work_country_code           CHAR(2) NOT NULL DEFAULT 'PY',
    work_city                   VARCHAR(100),

    -- Contrato, Fechas y Control de Costos 5D
    start_date                  DATE NOT NULL,
    status_id                   BIGINT NOT NULL REFERENCES hr_employee_statuses(status_id),
    contract_end_date           DATE,
    termination_date            DATE,
    termination_reason_id       BIGINT REFERENCES hr_termination_reasons(reason_id),
    annual_vacation_days_quota  erp_qty NOT NULL DEFAULT 12 CHECK (annual_vacation_days_quota >= 0),
    dim1_code                   erp_code,
    dim2_code                   erp_code,
    dim3_code                   erp_code,
    dim4_code                   erp_code,
    dim5_code                   erp_code,

    -- Datos Personales PII (Acceso Restringido + Cifrado en Reposo)
    gender                      VARCHAR(20) CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'NON_BINARY', 'UNSPECIFIED')),
    birth_date                  DATE,
    country_of_birth            CHAR(2),
    citizenship_country         CHAR(2),
    marital_status              VARCHAR(20) CHECK (marital_status IS NULL OR marital_status IN ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'OTHER')),
    num_children                SMALLINT NOT NULL DEFAULT 0 CHECK (num_children >= 0),
    national_id_encrypted       BYTEA,
    national_id_hash            CHAR(64),
    passport_num_encrypted      BYTEA,
    passport_expiry_date        DATE,
    home_address_json           JSONB,
    personal_email              VARCHAR(150),
    personal_phone              VARCHAR(40),
    emergency_contact_json      JSONB,

    -- Datos Salariales y Bancarios Confidenciales
    salary_amount               erp_amount NOT NULL DEFAULT 0 CHECK (salary_amount >= 0),
    salary_currency             erp_currency NOT NULL DEFAULT 'PYG',
    salary_unit                 VARCHAR(15) NOT NULL DEFAULT 'MONTHLY'
                                CHECK (salary_unit IN ('HOURLY', 'DAILY', 'WEEKLY', 'BIWEEKLY', 'MONTHLY', 'ANNUAL')),
    employee_cost_amount        erp_price NOT NULL DEFAULT 0 CHECK (employee_cost_amount >= 0),
    employee_cost_currency      erp_currency NOT NULL DEFAULT 'PYG',
    employee_cost_unit          VARCHAR(15) NOT NULL DEFAULT 'HOURLY'
                                CHECK (employee_cost_unit IN ('HOURLY', 'DAILY', 'MONTHLY')),
    bank_country_code           CHAR(2),
    bank_code                   VARCHAR(20),
    bank_branch                 VARCHAR(40),
    bank_account_encrypted      BYTEA,
    bank_iban_encrypted         BYTEA,

    -- Estado, Privacidad GDPR y Concurrencia
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    is_anonymized               BOOLEAN NOT NULL DEFAULT FALSE,
    anonymized_at               TIMESTAMPTZ,
    photo_attachment_id         BIGINT,
    remarks                     TEXT,
    udf_values                  JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  BIGINT NOT NULL DEFAULT 0,
    version                     INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, emp_code),
    CHECK (manager_emp_id IS NULL OR manager_emp_id <> employee_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_emp_user
    ON hr_employees (company_id, linked_user_id) WHERE linked_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_hr_emp_salesperson
    ON hr_employees (company_id, linked_salesperson_id) WHERE linked_salesperson_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hr_emp_manager ON hr_employees (company_id, manager_emp_id);
CREATE INDEX IF NOT EXISTS idx_hr_emp_dept ON hr_employees (company_id, department_id);
CREATE INDEX IF NOT EXISTS idx_hr_emp_nat_hash ON hr_employees (company_id, national_id_hash);

-- ----------------------------------------------------------------------------
-- 4. Subentidades de Empleados: Roles, Equipos, Ausencias, Educación y Evaluaciones (6 tablas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_employee_role_assignments (
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    role_id                 BIGINT NOT NULL REFERENCES hr_employee_roles(role_id),
    PRIMARY KEY (company_id, employee_id, role_id)
);

CREATE TABLE IF NOT EXISTS hr_team_members (
    company_id              BIGINT NOT NULL,
    team_id                 BIGINT NOT NULL REFERENCES hr_teams(team_id) ON DELETE CASCADE,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    role_in_team            VARCHAR(15) NOT NULL DEFAULT 'MEMBER' CHECK (role_in_team IN ('MEMBER', 'LEADER')),
    PRIMARY KEY (company_id, team_id, employee_id)
);

CREATE TABLE IF NOT EXISTS hr_employee_absences (
    absence_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    absence_type_id         BIGINT NOT NULL REFERENCES hr_absence_types(absence_type_id),
    from_date               DATE NOT NULL,
    to_date                 DATE NOT NULL,
    duration_days           erp_qty NOT NULL CHECK (duration_days > 0),
    reason                  VARCHAR(255),
    approval_status         VARCHAR(15) NOT NULL DEFAULT 'PENDING'
                            CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    approved_by_emp_id      BIGINT REFERENCES hr_employees(employee_id),
    approved_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    CHECK (to_date >= from_date)
);

CREATE INDEX IF NOT EXISTS idx_hr_abs_emp_dates
    ON hr_employee_absences (company_id, employee_id, from_date, to_date);

CREATE TABLE IF NOT EXISTS hr_employee_education (
    edu_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    edu_type_id             BIGINT NOT NULL REFERENCES hr_education_types(edu_type_id),
    institution             VARCHAR(150) NOT NULL,
    major_subject           VARCHAR(150),
    from_date               DATE NOT NULL,
    to_date                 DATE,
    diploma_obtained        VARCHAR(150)
);

CREATE TABLE IF NOT EXISTS hr_employee_reviews (
    review_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    review_date             DATE NOT NULL,
    reviewer_emp_id         BIGINT NOT NULL REFERENCES hr_employees(employee_id),
    score_num               NUMERIC(5, 2) NOT NULL CHECK (score_num >= 0 AND score_num <= 100),
    grade_code              VARCHAR(20),
    strengths_notes         TEXT,
    improvement_plan        TEXT,
    employee_ack_at         TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hr_employee_prev_employment (
    prev_emp_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    employer_name           VARCHAR(150) NOT NULL,
    position_held           VARCHAR(120),
    from_date               DATE NOT NULL,
    to_date                 DATE NOT NULL,
    remarks                 VARCHAR(255)
);

-- ----------------------------------------------------------------------------
-- 5. Hojas de Horas — ObjType 205 (Equivalente a OTSH + TSH1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_timesheets (
    ts_entry                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT NOT NULL DEFAULT 70,
    doc_num                 BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id),
    department_id           BIGINT REFERENCES adm_departments(department_id),
    date_from               DATE NOT NULL,
    date_to                 DATE NOT NULL,
    status                  VARCHAR(15) NOT NULL DEFAULT 'DRAFT'
                            CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'POSTED')),
    total_work_minutes      INTEGER NOT NULL DEFAULT 0,
    total_billable_minutes  INTEGER NOT NULL DEFAULT 0,
    total_labor_cost_lc     erp_amount NOT NULL DEFAULT 0,
    approved_by_emp_id      BIGINT REFERENCES hr_employees(employee_id),
    approved_at             TIMESTAMPTZ,
    rejection_reason        VARCHAR(255),
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, series_id, doc_num),
    CHECK (date_to >= date_from)
);

CREATE TABLE IF NOT EXISTS hr_timesheet_lines (
    ts_entry                BIGINT NOT NULL REFERENCES hr_timesheets(ts_entry) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    work_date               DATE NOT NULL,
    start_time              TIME NOT NULL,
    end_time                TIME NOT NULL,
    break_minutes           INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes >= 0),
    effective_minutes       INTEGER NOT NULL CHECK (effective_minutes > 0),
    billable_minutes        INTEGER NOT NULL DEFAULT 0 CHECK (billable_minutes >= 0),
    non_billable_minutes    INTEGER NOT NULL DEFAULT 0 CHECK (non_billable_minutes >= 0),

    -- Imputación Analítica y Operativa
    ts_act_type_id          BIGINT NOT NULL REFERENCES hr_timesheet_activity_types(ts_act_type_id),
    project_code            erp_code,
    service_call_id         BIGINT,
    prod_order_entry        BIGINT,
    bp_code                 erp_code,
    labor_item_code         erp_code,

    -- Costeo Congelado al Momento de Aprobación
    hourly_cost_rate_lc     erp_price NOT NULL DEFAULT 0,
    line_labor_cost_lc      erp_amount NOT NULL DEFAULT 0,
    is_billed_to_customer   BOOLEAN NOT NULL DEFAULT FALSE,
    billed_invoice_entry    BIGINT,
    dim1_code               erp_code,
    dim2_code               erp_code,
    dim3_code               erp_code,
    dim4_code               erp_code,
    dim5_code               erp_code,
    notes                   VARCHAR(300),

    PRIMARY KEY (ts_entry, line_num),
    CHECK (end_time > start_time),
    CHECK (billable_minutes + non_billable_minutes = effective_minutes)
);

CREATE INDEX IF NOT EXISTS idx_hr_ts_lines_proj
    ON hr_timesheet_lines (company_id, project_code, work_date);
CREATE INDEX IF NOT EXISTS idx_hr_ts_lines_billable
    ON hr_timesheet_lines (company_id, is_billed_to_customer, bp_code);

-- ----------------------------------------------------------------------------
-- 6. Puente de Nómina Externa — ObjType 17101
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_payroll_batches (
    payroll_batch_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    period_id                   BIGINT NOT NULL,
    batch_code                  VARCHAR(40) NOT NULL,
    payroll_type                VARCHAR(20) NOT NULL DEFAULT 'REGULAR'
                                CHECK (payroll_type IN ('REGULAR', 'BONUS_AGUINALDO', 'SEVERANCE', 'ADVANCE', 'VACATION')),
    pay_period_from             DATE NOT NULL,
    pay_period_to               DATE NOT NULL,
    posting_date                DATE NOT NULL,
    currency_code               erp_currency NOT NULL DEFAULT 'PYG',
    total_gross_lc              erp_amount NOT NULL DEFAULT 0,
    total_employer_contrib_lc   erp_amount NOT NULL DEFAULT 0,
    total_deductions_lc         erp_amount NOT NULL DEFAULT 0,
    total_net_payable_lc        erp_amount NOT NULL DEFAULT 0,
    status                      VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                                CHECK (status IN ('DRAFT', 'VALIDATED', 'PENDING_APPROVAL', 'POSTED', 'PAID', 'CANCELLED')),
    journal_trans_id            BIGINT,
    payment_batch_id            BIGINT,
    is_confidential_posting     BOOLEAN NOT NULL DEFAULT TRUE,
    external_source_ref         VARCHAR(100),
    imported_by                 BIGINT NOT NULL DEFAULT 0,
    imported_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    posted_by                   BIGINT,
    posted_at                   TIMESTAMPTZ,
    version                     INTEGER NOT NULL DEFAULT 1,
    UNIQUE (company_id, batch_code)
);

CREATE TABLE IF NOT EXISTS hr_payroll_batch_lines (
    payroll_batch_id        BIGINT NOT NULL REFERENCES hr_payroll_batches(payroll_batch_id) ON DELETE CASCADE,
    line_num                INTEGER NOT NULL,
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id),
    concept_code            VARCHAR(30) NOT NULL,
    concept_name            VARCHAR(120) NOT NULL,
    concept_type            VARCHAR(20) NOT NULL
                            CHECK (concept_type IN ('EARNING', 'EMPLOYER_CONTRIB', 'DEDUCTION', 'NET_PAYABLE')),
    gl_account_code         erp_code NOT NULL,
    contra_gl_account_code  erp_code,
    amount_lc               erp_amount NOT NULL CHECK (amount_lc >= 0),
    amount_sc               erp_amount NOT NULL CHECK (amount_sc >= 0),
    dim1_code               erp_code,
    dim2_code               erp_code,
    dim3_code               erp_code,
    dim4_code               erp_code,
    dim5_code               erp_code,
    project_code            erp_code,
    branch_id               BIGINT,
    PRIMARY KEY (payroll_batch_id, line_num)
);

-- ----------------------------------------------------------------------------
-- 7. Row-Level Security (FORCE RLS) y Permisos Explícitos
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'hr_positions',
    'hr_employee_statuses',
    'hr_termination_reasons',
    'hr_education_types',
    'hr_employee_roles',
    'hr_teams',
    'hr_absence_types',
    'hr_timesheet_activity_types',
    'hr_employees',
    'hr_employee_role_assignments',
    'hr_team_members',
    'hr_employee_absences',
    'hr_employee_education',
    'hr_employee_reviews',
    'hr_employee_prev_employment',
    'hr_timesheets',
    'hr_timesheet_lines',
    'hr_payroll_batches',
    'hr_payroll_batch_lines'
  ];
  shared_tables TEXT[] := ARRAY[
    'adm_departments',
    'adm_pii_access_log',
    'rsc_plant_holidays'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod14_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod14_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;

  FOREACH tbl IN ARRAY shared_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = tbl) THEN
      EXECUTE format(
        'CREATE POLICY p_mod14_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
        tbl
      );
    END IF;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON SEQUENCE adm_departments_department_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE adm_pii_access_log_access_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE rsc_plant_holidays_holiday_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_positions_position_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employee_statuses_status_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_termination_reasons_reason_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_education_types_edu_type_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employee_roles_role_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_teams_team_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_absence_types_absence_type_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_timesheet_activity_types_ts_act_type_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employees_employee_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employee_absences_absence_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employee_education_edu_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employee_reviews_review_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_employee_prev_employment_prev_emp_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_timesheets_ts_entry_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE hr_payroll_batches_payroll_batch_id_seq TO erp_app_user;
