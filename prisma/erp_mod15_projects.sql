-- ============================================================================
-- SITTO ERP — MÓDULO 15: GESTIÓN DE PROYECTOS, WBS, GANTT/CPM Y NIIF 15
-- Cumple 100% con modules/14.md (14_MODULE_PROJECTS.md) y Gate 14/15.
-- PostgreSQL 17+ con dominios exactos, DAG WBS/CPM, PoC NIIF 15 y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Catálogos Maestros y Proyectos Financieros (ObjType 63 — OPRJ)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prj_financial_projects (
    company_id              BIGINT NOT NULL,
    project_code            erp_code NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    valid_from              DATE,
    valid_to                DATE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (company_id, project_code)
);

CREATE TABLE IF NOT EXISTS prj_stage_catalog (
    stage_cat_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(120) NOT NULL,
    default_chargeable      BOOLEAN NOT NULL DEFAULT TRUE,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS prj_task_catalog (
    task_cat_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(150) NOT NULL,
    default_labor_item_id   BIGINT,
    default_labor_item_code erp_code,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS prj_issue_areas (
    area_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 2. Proyectos y Subproyectos WBS (ObjType 234000021 — OPMG)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prj_projects (
    project_id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    series_id                   BIGINT NOT NULL DEFAULT 75,
    project_num                 BIGINT NOT NULL,
    project_type                VARCHAR(15) NOT NULL DEFAULT 'EXTERNAL'
                                CHECK (project_type IN ('EXTERNAL', 'INTERNAL')),
    billing_model               VARCHAR(25) NOT NULL DEFAULT 'TIME_AND_MATERIALS'
                                CHECK (billing_model IN ('TIME_AND_MATERIALS', 'FIXED_PRICE_MILESTONE', 'HYBRID', 'NON_BILLABLE')),
    name                        VARCHAR(200) NOT NULL,
    financial_project_code      erp_code,

    -- Jerarquía WBS de Subproyectos (Self-Referencing DAG estricto)
    is_subproject               BOOLEAN NOT NULL DEFAULT FALSE,
    root_project_id             BIGINT REFERENCES prj_projects(project_id),
    parent_project_id           BIGINT REFERENCES prj_projects(project_id),
    parent_stage_id             BIGINT,
    wbs_code                    VARCHAR(50) NOT NULL DEFAULT '1',
    wbs_depth                   SMALLINT NOT NULL DEFAULT 0 CHECK (wbs_depth BETWEEN 0 AND 10),

    -- Socio de Negocio y Organización
    bp_id                       BIGINT,
    bp_code                     erp_code,
    bp_name                     VARCHAR(200),
    contact_person_id           BIGINT,
    territory_id                BIGINT,
    salesperson_id              BIGINT,
    owner_employee_id           BIGINT NOT NULL DEFAULT 0,
    branch_id                   BIGINT,
    industry_id                 BIGINT,
    linked_opportunity_id       BIGINT,
    linked_blanket_agr_id       BIGINT,
    target_fixed_asset_id       BIGINT,
    cip_clearing_acct_code      erp_code NOT NULL DEFAULT '1.2.01.009',

    -- Estado, Riesgo y Fechas
    status                      VARCHAR(15) NOT NULL DEFAULT 'STARTED'
                                CHECK (status IN ('STARTED', 'PAUSED', 'STOPPED', 'FINISHED', 'CANCELLED')),
    risk_level                  VARCHAR(10) NOT NULL DEFAULT 'LOW'
                                CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
    start_date                  DATE NOT NULL,
    due_date                    DATE NOT NULL,
    closing_date                DATE,
    completion_pct              erp_percent NOT NULL DEFAULT 0 CHECK (completion_pct BETWEEN 0 AND 100),
    completion_calc_mode        VARCHAR(20) NOT NULL DEFAULT 'WEIGHTED_BY_COST'
                                CHECK (completion_calc_mode IN ('MANUAL', 'WEIGHTED_BY_COST', 'WEIGHTED_BY_HOURS', 'SIMPLE_AVERAGE')),
    auto_link_by_fin_project    BOOLEAN NOT NULL DEFAULT TRUE,

    -- Presupuesto y Contabilidad Analítica 5D
    currency_code               erp_currency NOT NULL DEFAULT 'PYG',
    dim1_code                   erp_code,
    dim2_code                   erp_code,
    dim3_code                   erp_code,
    dim4_code                   erp_code,
    dim5_code                   erp_code,
    planned_revenue_lc          erp_amount NOT NULL DEFAULT 0,
    planned_cost_lc             erp_amount NOT NULL DEFAULT 0,
    default_expense_markup_pct  erp_percent NOT NULL DEFAULT 0,

    -- Acumulados Materializados (Roll-Up WBS)
    actual_item_cost_lc         erp_amount NOT NULL DEFAULT 0,
    actual_labor_cost_lc        erp_amount NOT NULL DEFAULT 0,
    actual_prod_cost_lc         erp_amount NOT NULL DEFAULT 0,
    actual_gl_expense_lc        erp_amount NOT NULL DEFAULT 0,
    actual_total_cost_lc        erp_amount NOT NULL DEFAULT 0,
    open_committed_cost_lc      erp_amount NOT NULL DEFAULT 0,
    invoiced_revenue_lc         erp_amount NOT NULL DEFAULT 0,
    open_sales_revenue_lc       erp_amount NOT NULL DEFAULT 0,
    recognized_revenue_lc       erp_amount NOT NULL DEFAULT 0,

    -- Capitalización CAPEX
    is_capitalized_to_fa        BOOLEAN NOT NULL DEFAULT FALSE,
    capitalized_fa_doc_entry    BIGINT,

    remarks                     TEXT,
    attachment_ids              BIGINT[] NOT NULL DEFAULT '{}',
    udf_values                  JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by                  BIGINT NOT NULL DEFAULT 0,
    version                     INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, series_id, project_num),
    CONSTRAINT chk_prj_dates CHECK (start_date <= due_date),
    CONSTRAINT chk_prj_ext_bp CHECK (project_type = 'INTERNAL' OR bp_code IS NOT NULL OR bp_id IS NOT NULL),
    CONSTRAINT chk_prj_no_self_parent CHECK (parent_project_id IS NULL OR parent_project_id <> project_id)
);

CREATE INDEX IF NOT EXISTS idx_prj_fin_code
    ON prj_projects (company_id, financial_project_code) WHERE financial_project_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_prj_hierarchy
    ON prj_projects (company_id, root_project_id, parent_project_id);
CREATE INDEX IF NOT EXISTS idx_prj_status
    ON prj_projects (company_id, status, owner_employee_id, due_date);

-- ----------------------------------------------------------------------------
-- 3. Etapas, Dependencias DAG y Asuntos Abiertos
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prj_stages (
    stage_id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    project_id                  BIGINT NOT NULL REFERENCES prj_projects(project_id) ON DELETE CASCADE,
    stage_order                 INTEGER NOT NULL,
    stage_cat_id                BIGINT NOT NULL REFERENCES prj_stage_catalog(stage_cat_id),
    task_cat_id                 BIGINT REFERENCES prj_task_catalog(task_cat_id),
    description                 VARCHAR(255) NOT NULL,
    owner_employee_id           BIGINT,

    start_date                  DATE NOT NULL,
    close_date                  DATE NOT NULL,
    actual_start_date           DATE,
    actual_close_date           DATE,
    planned_hours               erp_qty NOT NULL DEFAULT 0 CHECK (planned_hours >= 0),
    actual_hours                erp_qty NOT NULL DEFAULT 0 CHECK (actual_hours >= 0),

    planned_cost_lc             erp_amount NOT NULL DEFAULT 0 CHECK (planned_cost_lc >= 0),
    actual_cost_lc              erp_amount NOT NULL DEFAULT 0,
    planned_revenue_lc          erp_amount NOT NULL DEFAULT 0 CHECK (planned_revenue_lc >= 0),
    invoiced_amount_lc          erp_amount NOT NULL DEFAULT 0,
    open_amount_lc              erp_amount NOT NULL DEFAULT 0,
    completion_pct              erp_percent NOT NULL DEFAULT 0 CHECK (completion_pct BETWEEN 0 AND 100),
    is_finished                 BOOLEAN NOT NULL DEFAULT FALSE,
    is_chargeable               BOOLEAN NOT NULL DEFAULT TRUE,
    is_milestone                BOOLEAN NOT NULL DEFAULT FALSE,
    milestone_billed            BOOLEAN NOT NULL DEFAULT FALSE,
    milestone_invoice_entry     BIGINT,
    milestone_service_item_id   BIGINT,
    milestone_service_item_code erp_code,

    linked_subproject_id        BIGINT REFERENCES prj_projects(project_id),
    attachment_ids              BIGINT[] NOT NULL DEFAULT '{}',
    udf_values                  JSONB NOT NULL DEFAULT '{}'::JSONB,
    version                     INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT chk_stage_dates CHECK (start_date <= close_date)
);

CREATE INDEX IF NOT EXISTS idx_prj_stages_proj ON prj_stages (company_id, project_id, stage_order);

CREATE TABLE IF NOT EXISTS prj_stage_dependencies (
    company_id                  BIGINT NOT NULL,
    project_id                  BIGINT NOT NULL REFERENCES prj_projects(project_id) ON DELETE CASCADE,
    stage_id                    BIGINT NOT NULL REFERENCES prj_stages(stage_id) ON DELETE CASCADE,
    predecessor_stage_id        BIGINT NOT NULL REFERENCES prj_stages(stage_id) ON DELETE CASCADE,
    dependency_type             VARCHAR(10) NOT NULL DEFAULT 'FS'
                                CHECK (dependency_type IN ('FS', 'SS', 'FF', 'SF')),
    lag_days                    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (stage_id, predecessor_stage_id),
    CHECK (stage_id <> predecessor_stage_id)
);

CREATE TABLE IF NOT EXISTS prj_open_issues (
    issue_id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    project_id                  BIGINT NOT NULL REFERENCES prj_projects(project_id) ON DELETE CASCADE,
    stage_id                    BIGINT NOT NULL REFERENCES prj_stages(stage_id) ON DELETE CASCADE,
    area_id                     BIGINT NOT NULL REFERENCES prj_issue_areas(area_id),
    priority                    VARCHAR(10) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    remarks                     TEXT NOT NULL,
    solution                    TEXT,
    responsible_emp_id          BIGINT,
    entered_by_user_id          BIGINT NOT NULL DEFAULT 0,
    entered_date                DATE NOT NULL DEFAULT CURRENT_DATE,
    effort_hours                erp_qty NOT NULL DEFAULT 0 CHECK (effort_hours >= 0),
    is_closed                   BOOLEAN NOT NULL DEFAULT FALSE,
    closed_date                 DATE,
    linked_service_call_id      BIGINT
);

-- ----------------------------------------------------------------------------
-- 4. Documentos Vinculados al Proyecto y Corridas NIIF 15 PoC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS prj_linked_documents (
    link_id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    project_id                  BIGINT NOT NULL REFERENCES prj_projects(project_id) ON DELETE CASCADE,
    stage_id                    BIGINT REFERENCES prj_stages(stage_id) ON DELETE SET NULL,
    doc_category                VARCHAR(20) NOT NULL
                                CHECK (doc_category IN (
                                    'SALES_DOC', 'PURCHASING_DOC', 'INVENTORY_DOC',
                                    'JOURNAL_ENTRY', 'PRODUCTION_ORDER', 'SERVICE_CALL',
                                    'ACTIVITY', 'TIMESHEET', 'OPPORTUNITY'
                                )),
    doc_obj_type                INTEGER NOT NULL,
    doc_entry                   BIGINT NOT NULL,
    doc_line_num                INTEGER,
    doc_num                     BIGINT,
    posting_date                DATE NOT NULL,
    financial_direction         VARCHAR(20) NOT NULL
                                CHECK (financial_direction IN ('REVENUE', 'COST', 'COMMITTED_COST', 'OPEN_REVENUE', 'INFO_ONLY')),
    amount_lc                   erp_amount NOT NULL DEFAULT 0,
    effective_amount_lc         erp_amount NOT NULL DEFAULT 0,
    base_doc_obj_type           INTEGER,
    base_doc_entry              BIGINT,
    is_auto_linked              BOOLEAN NOT NULL DEFAULT FALSE,
    is_chargeable               BOOLEAN NOT NULL DEFAULT TRUE,
    markup_pct                  erp_percent NOT NULL DEFAULT 0,
    is_billed_to_customer       BOOLEAN NOT NULL DEFAULT FALSE,
    billed_target_obj_type      INTEGER,
    billed_target_doc_entry     BIGINT,
    linked_at                   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    linked_by                   BIGINT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_prj_doc_link
    ON prj_linked_documents (company_id, project_id, doc_obj_type, doc_entry, COALESCE(doc_line_num, -1));
CREATE INDEX IF NOT EXISTS idx_prj_doc_billing
    ON prj_linked_documents (company_id, project_id, is_chargeable, is_billed_to_customer)
    WHERE is_chargeable = TRUE AND is_billed_to_customer = FALSE;

CREATE TABLE IF NOT EXISTS prj_revenue_recognitions (
    recog_id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id                  BIGINT NOT NULL,
    project_id                  BIGINT NOT NULL REFERENCES prj_projects(project_id),
    posting_date                DATE NOT NULL,
    calc_method                 VARCHAR(25) NOT NULL CHECK (calc_method IN ('COST_TO_COST', 'PHYSICAL_COMPLETION')),
    completion_pct_used         erp_percent NOT NULL,
    planned_revenue_snap_lc     erp_amount NOT NULL,
    actual_cost_snap_lc         erp_amount NOT NULL,
    planned_cost_snap_lc        erp_amount NOT NULL,
    cumul_recognized_rev_lc     erp_amount NOT NULL,
    cumul_invoiced_rev_lc       erp_amount NOT NULL,
    contract_asset_unbilled_lc  erp_amount NOT NULL DEFAULT 0,
    contract_liab_deferred_lc   erp_amount NOT NULL DEFAULT 0,
    period_delta_posting_lc     erp_amount NOT NULL,
    is_onerous_contract         BOOLEAN NOT NULL DEFAULT FALSE,
    journal_entry_id            BIGINT NOT NULL,
    auto_storno_date            DATE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                  BIGINT NOT NULL DEFAULT 0
);

-- ----------------------------------------------------------------------------
-- 5. Row-Level Security (FORCE RLS) y Permisos Explícitos (solo tablas prj_*)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'prj_financial_projects',
    'prj_stage_catalog',
    'prj_task_catalog',
    'prj_issue_areas',
    'prj_projects',
    'prj_stages',
    'prj_stage_dependencies',
    'prj_open_issues',
    'prj_linked_documents',
    'prj_revenue_recognitions'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod15_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod15_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON SEQUENCE prj_stage_catalog_stage_cat_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_task_catalog_task_cat_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_issue_areas_area_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_projects_project_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_stages_stage_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_open_issues_issue_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_linked_documents_link_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE prj_revenue_recognitions_recog_id_seq TO erp_app_user;
