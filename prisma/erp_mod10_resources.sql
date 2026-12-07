-- ============================================================================
-- SITTO ERP — MÓDULO 10: RECURSOS (RESOURCES & CAPACITY MANAGEMENT)
-- Cumple con modules/09.md (09_MODULE_RESOURCES.md) y arquitectura Gate 09/10.
-- PostgreSQL 17+ con dominios exactos, ledger de capacidad y FORCE RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Definición de los 10 Componentes de Costo Estándar de Recursos
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rsc_cost_component_defs (
    company_id              BIGINT NOT NULL,
    component_num           SMALLINT NOT NULL CHECK (component_num BETWEEN 1 AND 10),
    name                    VARCHAR(80) NOT NULL,
    default_gl_account_code erp_code,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (company_id, component_num)
);

-- ----------------------------------------------------------------------------
-- 2. Grupos de Recursos (Equivalente a ORSG)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rsc_groups (
    res_group_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    code                    VARCHAR(30) NOT NULL,
    name                    VARCHAR(100) NOT NULL,
    resource_type           VARCHAR(15) NOT NULL CHECK (resource_type IN ('MACHINE', 'LABOR', 'OTHER')),
    default_uom_text        VARCHAR(30) NOT NULL DEFAULT 'HORA',
    default_issue_method    VARCHAR(15) NOT NULL DEFAULT 'BACKFLUSH'
                            CHECK (default_issue_method IN ('BACKFLUSH', 'MANUAL')),
    default_wip_account_code erp_code NOT NULL DEFAULT '1.1.04.002',
    default_exp_account_code erp_code NOT NULL DEFAULT '5.1.03.001',
    default_std_costs_json  JSONB NOT NULL DEFAULT '{}'::JSONB,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (company_id, code)
);

-- ----------------------------------------------------------------------------
-- 3. Calendario de Días No Laborables / Feriados de Planta
-- ----------------------------------------------------------------------------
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
-- 4. Datos Maestros de Recursos (ObjType 290 — ORSC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rsc_master (
    resource_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    series_id               BIGINT,
    resource_code           erp_code NOT NULL,
    resource_name           VARCHAR(200) NOT NULL,
    foreign_name            VARCHAR(200),
    resource_type           VARCHAR(15) NOT NULL CHECK (resource_type IN ('MACHINE', 'LABOR', 'OTHER')),
    res_group_id            BIGINT NOT NULL REFERENCES rsc_groups(res_group_id),

    uom_text                VARCHAR(30) NOT NULL DEFAULT 'HORA',
    time_per_res_unit_sec   INTEGER NOT NULL DEFAULT 3600 CHECK (time_per_res_unit_sec > 0),
    res_units_per_time      erp_qty NOT NULL DEFAULT 1 CHECK (res_units_per_time > 0),
    issue_method            VARCHAR(15) NOT NULL DEFAULT 'BACKFLUSH'
                            CHECK (issue_method IN ('BACKFLUSH', 'MANUAL')),

    std_cost_1_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_1_lc >= 0),
    std_cost_2_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_2_lc >= 0),
    std_cost_3_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_3_lc >= 0),
    std_cost_4_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_4_lc >= 0),
    std_cost_5_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_5_lc >= 0),
    std_cost_6_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_6_lc >= 0),
    std_cost_7_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_7_lc >= 0),
    std_cost_8_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_8_lc >= 0),
    std_cost_9_lc           erp_price NOT NULL DEFAULT 0 CHECK (std_cost_9_lc >= 0),
    std_cost_10_lc          erp_price NOT NULL DEFAULT 0 CHECK (std_cost_10_lc >= 0),
    total_std_cost_lc       erp_price GENERATED ALWAYS AS (
        std_cost_1_lc + std_cost_2_lc + std_cost_3_lc + std_cost_4_lc + std_cost_5_lc +
        std_cost_6_lc + std_cost_7_lc + std_cost_8_lc + std_cost_9_lc + std_cost_10_lc
    ) STORED,

    default_warehouse_code  erp_code NOT NULL DEFAULT 'ALM-PLANTA-01',
    wip_account_code        erp_code,
    expense_account_code    erp_code,
    component_accounts_json JSONB NOT NULL DEFAULT '{}'::JSONB,
    dim1_code               erp_code,
    dim2_code               erp_code,
    dim3_code               erp_code,
    dim4_code               erp_code,
    dim5_code               erp_code,
    project_code            erp_code,

    allow_overload_mode     VARCHAR(10) NOT NULL DEFAULT 'WARN'
                            CHECK (allow_overload_mode IN ('BLOCK', 'WARN', 'ALLOW')),
    default_alloc_method    VARCHAR(25) NOT NULL DEFAULT 'ON_START_DATE'
                            CHECK (default_alloc_method IN (
                                'ON_START_DATE',
                                'ON_END_DATE',
                                'START_DATE_FORWARD',
                                'END_DATE_BACKWARD'
                            )),

    properties_flags        SMALLINT[] NOT NULL DEFAULT '{}',
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    active_from             DATE,
    active_to               DATE,
    is_frozen               BOOLEAN NOT NULL DEFAULT FALSE,
    frozen_from             DATE,
    frozen_to               DATE,
    remarks                 TEXT,
    udf_values              JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by              BIGINT NOT NULL DEFAULT 0,
    version                 INTEGER NOT NULL DEFAULT 1,

    UNIQUE (company_id, resource_code)
);

-- ----------------------------------------------------------------------------
-- 5. Almacenes, Reglas Semanales (4 Factores), Vínculos Activos y Empleados
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rsc_warehouses (
    company_id              BIGINT NOT NULL,
    resource_id             BIGINT NOT NULL REFERENCES rsc_master(resource_id) ON DELETE CASCADE,
    warehouse_code          erp_code NOT NULL,
    is_locked               BOOLEAN NOT NULL DEFAULT FALSE,
    override_wip_acct_code  erp_code,
    override_exp_acct_code  erp_code,
    PRIMARY KEY (company_id, resource_id, warehouse_code)
);

CREATE TABLE IF NOT EXISTS rsc_daily_capacity_rules (
    company_id              BIGINT NOT NULL,
    resource_id             BIGINT NOT NULL REFERENCES rsc_master(resource_id) ON DELETE CASCADE,
    weekday_num             SMALLINT NOT NULL CHECK (weekday_num BETWEEN 1 AND 7),
    is_working_day          BOOLEAN NOT NULL DEFAULT TRUE,
    factor_1                erp_qty NOT NULL DEFAULT 1 CHECK (factor_1 >= 0),
    factor_2                erp_qty NOT NULL DEFAULT 1 CHECK (factor_2 >= 0),
    factor_3                erp_qty NOT NULL DEFAULT 1 CHECK (factor_3 >= 0),
    factor_4                erp_qty NOT NULL DEFAULT 1 CHECK (factor_4 >= 0),
    daily_internal_cap      erp_qty GENERATED ALWAYS AS (
        CASE WHEN is_working_day THEN ROUND(factor_1 * factor_2 * factor_3 * factor_4, 6) ELSE 0 END
    ) STORED,
    single_run_cap          erp_qty NOT NULL DEFAULT 0 CHECK (single_run_cap >= 0),
    remarks                 VARCHAR(150),
    PRIMARY KEY (company_id, resource_id, weekday_num)
);

CREATE TABLE IF NOT EXISTS rsc_linked_fixed_assets (
    company_id              BIGINT NOT NULL,
    resource_id             BIGINT NOT NULL REFERENCES rsc_master(resource_id) ON DELETE CASCADE,
    asset_id                BIGINT NOT NULL,
    asset_code              erp_code,
    assigned_from           DATE,
    assigned_to             DATE,
    remarks                 VARCHAR(200),
    PRIMARY KEY (company_id, resource_id, asset_id)
);

CREATE TABLE IF NOT EXISTS rsc_linked_employees (
    company_id              BIGINT NOT NULL,
    resource_id             BIGINT NOT NULL REFERENCES rsc_master(resource_id) ON DELETE CASCADE,
    employee_id             BIGINT NOT NULL,
    employee_name           VARCHAR(150),
    skill_level             VARCHAR(40),
    efficiency_factor       erp_rate NOT NULL DEFAULT 1.00000000,
    assigned_from           DATE,
    assigned_to             DATE,
    PRIMARY KEY (company_id, resource_id, employee_id)
);

-- ----------------------------------------------------------------------------
-- 6. Calendario Diario de Capacidad, Ledger Append-Only (ObjType 291) y Alertas
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rsc_capacity_calendar (
    company_id              BIGINT NOT NULL,
    resource_id             BIGINT NOT NULL REFERENCES rsc_master(resource_id) ON DELETE CASCADE,
    warehouse_code          erp_code NOT NULL,
    capacity_date           DATE NOT NULL,
    internal_cap            erp_qty NOT NULL DEFAULT 0 CHECK (internal_cap >= 0),
    committed_cap           erp_qty NOT NULL DEFAULT 0 CHECK (committed_cap >= 0),
    consumed_cap            erp_qty NOT NULL DEFAULT 0 CHECK (consumed_cap >= 0),
    available_cap           erp_qty GENERATED ALWAYS AS (internal_cap - committed_cap - consumed_cap) STORED,
    single_run_cap          erp_qty NOT NULL DEFAULT 0 CHECK (single_run_cap >= 0),
    is_holiday              BOOLEAN NOT NULL DEFAULT FALSE,
    is_manual_override      BOOLEAN NOT NULL DEFAULT FALSE,
    memo                    VARCHAR(200),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version                 INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (company_id, resource_id, warehouse_code, capacity_date)
);

CREATE INDEX IF NOT EXISTS idx_rsc_cap_overload
    ON rsc_capacity_calendar (company_id, warehouse_code, capacity_date)
    WHERE (internal_cap - committed_cap - consumed_cap) < 0;

CREATE TABLE IF NOT EXISTS rsc_capacity_ledger (
    ledger_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    resource_id             BIGINT NOT NULL REFERENCES rsc_master(resource_id) ON DELETE CASCADE,
    warehouse_code          erp_code NOT NULL,
    capacity_date           DATE NOT NULL,
    action_type             VARCHAR(25) NOT NULL
                            CHECK (action_type IN (
                                'SET_INTERNAL',
                                'ADJUST_INTERNAL',
                                'SET_SINGLE_RUN',
                                'COMMIT',
                                'RELEASE_COMMIT',
                                'CONSUME',
                                'REVERSE_CONSUME'
                            )),
    source_obj_type         INTEGER,
    source_doc_entry        BIGINT,
    source_line_num         INTEGER,
    delta_internal          erp_qty NOT NULL DEFAULT 0,
    delta_committed         erp_qty NOT NULL DEFAULT 0,
    delta_consumed          erp_qty NOT NULL DEFAULT 0,
    delta_single_run        erp_qty NOT NULL DEFAULT 0,
    unit_cost_lc            erp_price NOT NULL DEFAULT 0,
    total_cost_lc           erp_amount NOT NULL DEFAULT 0,
    journal_entry_id        BIGINT,
    remarks                 VARCHAR(255),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_rsc_ledger_source
    ON rsc_capacity_ledger (company_id, source_obj_type, source_doc_entry, source_line_num)
    WHERE source_doc_entry IS NOT NULL;

CREATE TABLE IF NOT EXISTS rsc_system_alerts (
    alert_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    alert_code              VARCHAR(60) NOT NULL,
    resource_id             BIGINT NOT NULL,
    warehouse_code          erp_code NOT NULL,
    capacity_date           DATE NOT NULL,
    deficit_qty             erp_qty NOT NULL DEFAULT 0,
    affected_orders_json    JSONB NOT NULL DEFAULT '[]'::JSONB,
    message                 VARCHAR(400) NOT NULL,
    is_resolved             BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. Row-Level Security (FORCE RLS) y Permisos de Roles (solo tablas rsc_*)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'rsc_cost_component_defs',
    'rsc_groups',
    'rsc_plant_holidays',
    'rsc_master',
    'rsc_warehouses',
    'rsc_daily_capacity_rules',
    'rsc_linked_fixed_assets',
    'rsc_linked_employees',
    'rsc_capacity_calendar',
    'rsc_capacity_ledger',
    'rsc_system_alerts'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod10_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod10_company_isolation ON %I USING (company_id = erp_current_company_id()) WITH CHECK (company_id = erp_current_company_id());',
      tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
  END LOOP;
END
$$;

GRANT USAGE, SELECT ON SEQUENCE rsc_groups_res_group_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE rsc_plant_holidays_holiday_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE rsc_master_resource_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE rsc_capacity_ledger_ledger_id_seq TO erp_app_user;
GRANT USAGE, SELECT ON SEQUENCE rsc_system_alerts_alert_id_seq TO erp_app_user;
