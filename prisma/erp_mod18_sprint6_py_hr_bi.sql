-- ============================================================================
-- SITTO ERP — MÓDULO 18 (SPRINT 6): RR. HH. PARAGUAY 2026 (IPS/MTESS),
-- PROYECTOS P&L Y BI GERENCIAL REAL
-- PostgreSQL 17+ — 100% idempotente, FORCE ROW LEVEL SECURITY por company_id
-- ============================================================================

ALTER TABLE adm_company_settings
  ADD COLUMN IF NOT EXISTS py_ips_employer_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS py_mtess_employer_number VARCHAR(30);

ALTER TABLE sls_invoices
  ADD COLUMN IF NOT EXISTS project_code erp_code;

ALTER TABLE hr_employees
  ADD COLUMN IF NOT EXISTS ips_insured_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS work_shift_type VARCHAR(15) NOT NULL DEFAULT 'DIURNO',
  ADD COLUMN IF NOT EXISTS ips_subject BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS mtess_contract_type VARCHAR(20) NOT NULL DEFAULT 'INDEFINIDO',
  ADD COLUMN IF NOT EXISTS ips_movement_code VARCHAR(4) NOT NULL DEFAULT '0';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_hr_emp_work_shift_type'
  ) THEN
    ALTER TABLE hr_employees
      ADD CONSTRAINT chk_hr_emp_work_shift_type
      CHECK (work_shift_type IN ('DIURNO', 'NOCTURNO', 'MIXTO'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_hr_emp_mtess_contract_type'
  ) THEN
    ALTER TABLE hr_employees
      ADD CONSTRAINT chk_hr_emp_mtess_contract_type
      CHECK (mtess_contract_type IN ('INDEFINIDO', 'PLAZO_FIJO', 'OBRA', 'APRENDIZ'));
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 1. Recibos de Nómina Detallados Paraguay 2026 (IPS / MTESS / Bonificación / HE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_py_payroll_slips (
    slip_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    payroll_batch_id        BIGINT NOT NULL REFERENCES hr_payroll_batches(payroll_batch_id) ON DELETE CASCADE,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    period_yyyymm           CHAR(6) NOT NULL,
    payroll_type            VARCHAR(20) NOT NULL DEFAULT 'REGULAR',
    salary_unit             VARCHAR(15) NOT NULL DEFAULT 'MONTHLY',
    shift_type              VARCHAR(15) NOT NULL DEFAULT 'DIURNO',
    worked_days             NUMERIC(6, 2) NOT NULL DEFAULT 30,
    base_salary_pyg         erp_amount NOT NULL DEFAULT 0,
    night_surcharge_pyg     erp_amount NOT NULL DEFAULT 0,
    overtime_50_hours       NUMERIC(8, 2) NOT NULL DEFAULT 0,
    overtime_50_pyg         erp_amount NOT NULL DEFAULT 0,
    overtime_100_hours      NUMERIC(8, 2) NOT NULL DEFAULT 0,
    overtime_100_pyg        erp_amount NOT NULL DEFAULT 0,
    commissions_pyg         erp_amount NOT NULL DEFAULT 0,
    family_bonus_pyg        erp_amount NOT NULL DEFAULT 0,
    ips_taxable_base_pyg    erp_amount NOT NULL DEFAULT 0,
    ips_employee_9_pyg      erp_amount NOT NULL DEFAULT 0,
    ips_employer_165_pyg    erp_amount NOT NULL DEFAULT 0,
    aguinaldo_provision_pyg erp_amount NOT NULL DEFAULT 0,
    other_deductions_pyg    erp_amount NOT NULL DEFAULT 0,
    total_earnings_pyg      erp_amount NOT NULL DEFAULT 0,
    total_deductions_pyg    erp_amount NOT NULL DEFAULT 0,
    net_payable_pyg         erp_amount NOT NULL DEFAULT 0,
    ips_movement_code       VARCHAR(4) NOT NULL DEFAULT '0',
    warnings_json           JSONB NOT NULL DEFAULT '[]'::JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, payroll_batch_id, employee_id)
);

CREATE INDEX IF NOT EXISTS idx_hr_py_slips_company_period
  ON hr_py_payroll_slips (company_id, period_yyyymm DESC, employee_id);

-- ----------------------------------------------------------------------------
-- 2. Liquidaciones Finales Paraguay (Preaviso, Indemnización, Vacaciones, Aguinaldo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hr_py_final_settlements (
    settlement_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id              BIGINT NOT NULL,
    employee_id             BIGINT NOT NULL REFERENCES hr_employees(employee_id) ON DELETE CASCADE,
    termination_date        DATE NOT NULL,
    termination_type        VARCHAR(30) NOT NULL CHECK (
                              termination_type IN (
                                'RESIGNATION',
                                'DISMISSAL_UNJUSTIFIED',
                                'DISMISSAL_JUSTIFIED',
                                'MUTUAL_AGREEMENT'
                              )
                            ),
    years_of_service        INTEGER NOT NULL DEFAULT 0,
    final_month_salary_pyg  erp_amount NOT NULL DEFAULT 0,
    vacations_caused_pyg    erp_amount NOT NULL DEFAULT 0,
    vacations_prop_pyg      erp_amount NOT NULL DEFAULT 0,
    aguinaldo_prop_pyg      erp_amount NOT NULL DEFAULT 0,
    preaviso_days           INTEGER NOT NULL DEFAULT 0,
    preaviso_pyg            erp_amount NOT NULL DEFAULT 0,
    indemnizacion_days      INTEGER NOT NULL DEFAULT 0,
    indemnizacion_pyg       erp_amount NOT NULL DEFAULT 0,
    ips_deduction_pyg       erp_amount NOT NULL DEFAULT 0,
    net_settlement_pyg      erp_amount NOT NULL DEFAULT 0,
    breakdown_json          JSONB NOT NULL DEFAULT '{}'::JSONB,
    payroll_batch_id        BIGINT REFERENCES hr_payroll_batches(payroll_batch_id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_hr_py_settlements_emp
  ON hr_py_final_settlements (company_id, employee_id, termination_date DESC);

-- ----------------------------------------------------------------------------
-- 3. Row-Level Security (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'hr_py_payroll_slips',
    'hr_py_final_settlements'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod18_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod18_company_isolation ON %I USING (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT) WITH CHECK (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT);',
      tbl
    );
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO erp_app_user;', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
      EXECUTE format('GRANT SELECT ON TABLE %I TO erp_readonly_role;', tbl);
    END IF;
  END LOOP;
END
$$;
