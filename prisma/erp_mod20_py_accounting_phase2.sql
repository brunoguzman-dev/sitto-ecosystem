-- ============================================================================
-- SITTO ERP — FASE 2 CONTABILIDAD NORMATIVA PARAGUAY (IDEMPOTENTE)
-- Cubre:
--   1. Extensiones Plan de Cuentas RG N.° 49/2014 (5 niveles) + DNIT Obligación 948
--      + deducibilidad IRE + afectación IVA + sección Corriente / No Corriente.
--   2. Tabla fin_py_tax_loss_carryforwards & fin_py_tax_loss_applications
--      (Art. 17 Ley N.° 6.380/2019 — pérdidas fiscales 5 años, tope 20% renta neta).
--   3. Tabla fin_py_rg77_reval_coefficients (RG N.° 77/2020 — coeficientes revalúo IPC).
--   4. FORCE ROW LEVEL SECURITY en tablas nuevas (aislamiento multi-tenant).
--   5. Backfill idempotente en TODAS las empresas existentes sin romper códigos históricos.
-- ============================================================================

-- 1. Columnas normativas en Plan de Cuentas (fin_chart_of_accounts)
ALTER TABLE IF EXISTS fin_chart_of_accounts
  ADD COLUMN IF NOT EXISTS rg49_rubro_code VARCHAR(30),
  ADD COLUMN IF NOT EXISTS dnit_948_code VARCHAR(30),
  ADD COLUMN IF NOT EXISTS is_ire_deductible BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS iva_affectation_default VARCHAR(20) NOT NULL DEFAULT 'NA',
  ADD COLUMN IF NOT EXISTS is_current_section BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'fin_chart_of_accounts'
  ) THEN
    ALTER TABLE fin_chart_of_accounts
      DROP CONSTRAINT IF EXISTS chk_fin_coa_iva_aff;
    ALTER TABLE fin_chart_of_accounts
      ADD CONSTRAINT chk_fin_coa_iva_aff
      CHECK (iva_affectation_default IN ('IVA_10', 'IVA_5', 'EXENTO', 'NO_DEDUCIBLE', 'NA'));
  END IF;
END
$$;

-- 2. Columnas de auditoría IRE y Reserva Legal en declaraciones (fin_py_tax_declarations)
ALTER TABLE IF EXISTS fin_py_tax_declarations
  ADD COLUMN IF NOT EXISTS auto_non_deductible_gl_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loss_carryforward_applied_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS legal_reserve_5pct_lc NUMERIC(18,4) NOT NULL DEFAULT 0;

-- 3. Compensación de pérdidas fiscales IRE Art. 17 Ley 6.380/2019 (5 años / tope 20%)
CREATE TABLE IF NOT EXISTS fin_py_tax_loss_carryforwards (
  carryforward_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id            BIGINT NOT NULL,
  origin_fiscal_year    SMALLINT NOT NULL,
  original_loss_lc      NUMERIC(19,0) NOT NULL CHECK (original_loss_lc >= 0),
  used_amount_lc        NUMERIC(19,0) NOT NULL DEFAULT 0 CHECK (used_amount_lc >= 0),
  remaining_loss_lc     NUMERIC(19,0) NOT NULL CHECK (remaining_loss_lc >= 0),
  expires_fiscal_year   SMALLINT NOT NULL,
  status                VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE', 'EXHAUSTED', 'EXPIRED')),
  source_declaration_id BIGINT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, origin_fiscal_year)
);

CREATE INDEX IF NOT EXISTS idx_fin_py_tax_loss_lookup
  ON fin_py_tax_loss_carryforwards (company_id, status, expires_fiscal_year);

CREATE TABLE IF NOT EXISTS fin_py_tax_loss_applications (
  application_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id            BIGINT NOT NULL,
  carryforward_id       BIGINT NOT NULL REFERENCES fin_py_tax_loss_carryforwards(carryforward_id) ON DELETE CASCADE,
  target_fiscal_year    SMALLINT NOT NULL,
  applied_amount_lc     NUMERIC(19,0) NOT NULL CHECK (applied_amount_lc >= 0),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, carryforward_id, target_fiscal_year)
);

-- 4. Coeficientes de revalúo fiscal RG N.° 77/2020 (IPC BCP)
CREATE TABLE IF NOT EXISTS fin_py_rg77_reval_coefficients (
  company_id            BIGINT NOT NULL,
  fiscal_year           SMALLINT NOT NULL,
  ipc_coefficient       NUMERIC(10,6) NOT NULL DEFAULT 1.000000 CHECK (ipc_coefficient >= 1.000000),
  apply_revaluation     BOOLEAN NOT NULL DEFAULT FALSE,
  legal_resolution      VARCHAR(120) NOT NULL DEFAULT 'RG DNIT N.° 77/2020 · IPC BCP',
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, fiscal_year)
);

-- 5. FORCE ROW LEVEL SECURITY en tablas nuevas Fase 2
ALTER TABLE fin_py_tax_loss_carryforwards ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_py_tax_loss_carryforwards FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_mod20_tax_loss_isolation ON fin_py_tax_loss_carryforwards;
CREATE POLICY p_mod20_tax_loss_isolation ON fin_py_tax_loss_carryforwards
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT);

ALTER TABLE fin_py_tax_loss_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_py_tax_loss_applications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_mod20_tax_loss_app_isolation ON fin_py_tax_loss_applications;
CREATE POLICY p_mod20_tax_loss_app_isolation ON fin_py_tax_loss_applications
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT);

ALTER TABLE fin_py_rg77_reval_coefficients ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_py_rg77_reval_coefficients FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_mod20_rg77_coeff_isolation ON fin_py_rg77_reval_coefficients;
CREATE POLICY p_mod20_rg77_coeff_isolation ON fin_py_rg77_reval_coefficients
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::BIGINT);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      fin_py_tax_loss_carryforwards,
      fin_py_tax_loss_applications,
      fin_py_rg77_reval_coefficients
    TO erp_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
  END IF;
END
$$;

-- 6. Backfill idempotente del Plan de Cuentas RG 49/2014 de 5 niveles y mapeo DNIT 948
--    en TODAS las empresas existentes (sin alterar códigos ni account_id históricos)
DO $$
DECLARE
  has_coa BOOLEAN;
  has_account_name BOOLEAN;
  comp_rec RECORD;
  node_rec RECORD;
  resolved_parent_id BIGINT;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'fin_chart_of_accounts'
  ) INTO has_coa;

  IF NOT has_coa THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'fin_chart_of_accounts'
      AND column_name = 'account_name'
  ) INTO has_account_name;

  FOR comp_rec IN
    SELECT DISTINCT company_id FROM fin_chart_of_accounts
  LOOP
    PERFORM set_config('app.current_company_id', comp_rec.company_id::TEXT, true);

    FOR node_rec IN
      SELECT * FROM (
        VALUES
          -- Nivel 2: Corriente / No Corriente / Agrupaciones RG 49
          ('1.1.00.000', 'ACTIVO CORRIENTE', 'ASSETS', 'OTHER', '1.0.00.000', 2, FALSE, TRUE, 'RG49-1.1', '948-1100', TRUE, 'NA', FALSE, FALSE),
          ('1.2.00.000', 'ACTIVO NO CORRIENTE', 'ASSETS', 'OTHER', '1.0.00.000', 2, FALSE, FALSE, 'RG49-1.2', '948-1200', TRUE, 'NA', FALSE, FALSE),
          ('2.1.00.000', 'PASIVO CORRIENTE', 'LIABILITIES', 'OTHER', '2.0.00.000', 2, FALSE, TRUE, 'RG49-2.1', '948-2100', TRUE, 'NA', FALSE, FALSE),
          ('2.2.00.000', 'PASIVO NO CORRIENTE', 'LIABILITIES', 'OTHER', '2.0.00.000', 2, FALSE, FALSE, 'RG49-2.2', '948-2200', TRUE, 'NA', FALSE, FALSE),
          ('3.1.00.000', 'CAPITAL Y RESERVAS', 'EQUITY', 'OTHER', '3.0.00.000', 2, FALSE, FALSE, 'RG49-3.1', '948-3100', TRUE, 'NA', FALSE, FALSE),
          ('3.2.00.000', 'RESULTADOS ACUMULADOS Y DEL EJERCICIO', 'EQUITY', 'OTHER', '3.0.00.000', 2, FALSE, FALSE, 'RG49-3.2', '948-3200', TRUE, 'NA', FALSE, FALSE),
          ('3.3.00.000', 'AJUSTES AL PATRIMONIO Y REVALÚO', 'EQUITY', 'OTHER', '3.0.00.000', 2, FALSE, FALSE, 'RG49-3.3', '948-3300', TRUE, 'NA', FALSE, FALSE),
          ('4.1.00.000', 'INGRESOS OPERATIVOS', 'REVENUES', 'REVENUE', '4.0.00.000', 2, FALSE, TRUE, 'RG49-4.1', '948-4100', TRUE, 'NA', FALSE, FALSE),
          ('4.2.00.000', 'INGRESOS NO OPERATIVOS Y FINANCIEROS', 'REVENUES', 'REVENUE', '4.0.00.000', 2, FALSE, TRUE, 'RG49-4.2', '948-4200', TRUE, 'NA', FALSE, FALSE),
          ('5.1.00.000', 'COSTOS OPERATIVOS', 'COST_OF_SALES', 'EXPENSE', '5.0.00.000', 2, FALSE, TRUE, 'RG49-5.1', '948-5100', TRUE, 'NA', FALSE, FALSE),
          ('6.1.00.000', 'GASTOS DE ADMINISTRACIÓN Y VENTAS', 'EXPENSES', 'EXPENSE', '6.0.00.000', 2, FALSE, TRUE, 'RG49-6.1', '948-6100', TRUE, 'NA', FALSE, FALSE),
          ('6.2.00.000', 'IMPUESTOS A LA RENTA Y BAJAS', 'EXPENSES', 'EXPENSE', '6.0.00.000', 2, FALSE, TRUE, 'RG49-6.2', '948-6200', TRUE, 'NA', FALSE, FALSE),
          ('7.1.00.000', 'GASTOS FINANCIEROS Y CAMBIARIOS', 'FINANCING', 'EXPENSE', '7.0.00.000', 2, FALSE, TRUE, 'RG49-7.1', '948-7100', TRUE, 'NA', FALSE, FALSE),
          ('8.1.00.000', 'OTROS INGRESOS Y RESULTADOS', 'OTHER_REV_EXP', 'OTHER', '8.0.00.000', 2, FALSE, TRUE, 'RG49-8.1', '948-8100', TRUE, 'NA', FALSE, FALSE),

          -- Nivel 3: Rubros RG 49/2014
          ('1.1.01.000', 'Disponibilidades', 'ASSETS', 'OTHER', '1.1.00.000', 3, FALSE, TRUE, 'RG49-1.1.01', '948-1101', TRUE, 'NA', FALSE, FALSE),
          ('1.1.02.000', 'Créditos por Ventas', 'ASSETS', 'OTHER', '1.1.00.000', 3, FALSE, TRUE, 'RG49-1.1.02', '948-1102', TRUE, 'NA', FALSE, FALSE),
          ('1.1.04.000', 'Bienes de Cambio / Existencias', 'ASSETS', 'OTHER', '1.1.00.000', 3, FALSE, TRUE, 'RG49-1.1.04', '948-1104', TRUE, 'NA', FALSE, FALSE),
          ('1.1.05.000', 'Créditos Fiscales y Anticipos', 'ASSETS', 'OTHER', '1.1.00.000', 3, FALSE, TRUE, 'RG49-1.1.05', '948-1105', TRUE, 'NA', FALSE, TRUE),
          ('1.1.06.000', 'Otros Créditos y Previsiones', 'ASSETS', 'OTHER', '1.1.00.000', 3, FALSE, TRUE, 'RG49-1.1.06', '948-1106', TRUE, 'NA', FALSE, FALSE),
          ('1.1.09.000', 'Cuentas Puente y Compensación', 'ASSETS', 'OTHER', '1.1.00.000', 3, FALSE, TRUE, 'RG49-1.1.09', '948-1109', TRUE, 'NA', FALSE, FALSE),
          ('1.2.01.000', 'Bienes de Uso (Activo Fijo)', 'ASSETS', 'OTHER', '1.2.00.000', 3, FALSE, FALSE, 'RG49-1.2.01', '948-1201', TRUE, 'NA', FALSE, FALSE),
          ('1.2.09.000', 'Capitalizaciones en Curso', 'ASSETS', 'OTHER', '1.2.00.000', 3, FALSE, FALSE, 'RG49-1.2.09', '948-1209', TRUE, 'NA', FALSE, FALSE),
          ('2.1.01.000', 'Deudas Comerciales', 'LIABILITIES', 'OTHER', '2.1.00.000', 3, FALSE, TRUE, 'RG49-2.1.01', '948-2101', TRUE, 'NA', FALSE, FALSE),
          ('2.1.04.000', 'Remuneraciones y Cargas Sociales', 'LIABILITIES', 'OTHER', '2.1.00.000', 3, FALSE, TRUE, 'RG49-2.1.04', '948-2104', TRUE, 'NA', FALSE, FALSE),
          ('2.1.05.000', 'Cargas Fiscales y Retenciones', 'LIABILITIES', 'OTHER', '2.1.00.000', 3, FALSE, TRUE, 'RG49-2.1.05', '948-2105', TRUE, 'NA', FALSE, TRUE),
          ('2.1.06.000', 'Retenciones Fiscales Legacy', 'LIABILITIES', 'OTHER', '2.1.00.000', 3, FALSE, TRUE, 'RG49-2.1.06', '948-2105', TRUE, 'NA', FALSE, TRUE),
          ('2.2.01.000', 'Deudas Financieras a Largo Plazo', 'LIABILITIES', 'OTHER', '2.2.00.000', 3, FALSE, FALSE, 'RG49-2.2.01', '948-2201', TRUE, 'NA', FALSE, FALSE),
          ('3.1.01.000', 'Capital Social y Aportes', 'EQUITY', 'OTHER', '3.1.00.000', 3, FALSE, FALSE, 'RG49-3.1.01', '948-3101', TRUE, 'NA', FALSE, FALSE),
          ('3.1.02.000', 'Reservas Legales', 'EQUITY', 'OTHER', '3.1.00.000', 3, FALSE, FALSE, 'RG49-3.1.02', '948-3102', TRUE, 'NA', FALSE, FALSE),
          ('3.2.01.000', 'Resultados Acumulados', 'EQUITY', 'OTHER', '3.2.00.000', 3, FALSE, FALSE, 'RG49-3.2.01', '948-3201', TRUE, 'NA', FALSE, FALSE),
          ('3.2.02.000', 'Resultado del Ejercicio', 'EQUITY', 'OTHER', '3.2.00.000', 3, FALSE, FALSE, 'RG49-3.2.02', '948-3202', TRUE, 'NA', FALSE, FALSE),
          ('3.3.01.000', 'Reserva de Revaluación', 'EQUITY', 'OTHER', '3.3.00.000', 3, FALSE, FALSE, 'RG49-3.3.01', '948-3301', TRUE, 'NA', FALSE, FALSE),
          ('4.1.01.000', 'Ventas de Bienes y Servicios', 'REVENUES', 'REVENUE', '4.1.00.000', 3, FALSE, TRUE, 'RG49-4.1.01', '948-4101', TRUE, 'NA', FALSE, FALSE),
          ('4.2.01.000', 'Otros Ingresos y Dif. Cambio', 'REVENUES', 'REVENUE', '4.2.00.000', 3, FALSE, TRUE, 'RG49-4.2.01', '948-4201', TRUE, 'NA', FALSE, FALSE),
          ('5.1.01.000', 'Costo de Mercaderías y Servicios', 'COST_OF_SALES', 'EXPENSE', '5.1.00.000', 3, FALSE, TRUE, 'RG49-5.1.01', '948-5101', TRUE, 'NA', FALSE, FALSE),
          ('6.1.01.000', 'Gastos Generales y Honorarios', 'EXPENSES', 'EXPENSE', '6.1.00.000', 3, FALSE, TRUE, 'RG49-6.1.01', '948-6101', TRUE, 'NA', FALSE, FALSE),
          ('6.1.02.000', 'Depreciaciones y Amortizaciones', 'EXPENSES', 'EXPENSE', '6.1.00.000', 3, FALSE, TRUE, 'RG49-6.1.02', '948-6102', TRUE, 'NA', FALSE, FALSE),
          ('6.1.03.000', 'Remuneraciones y Aportes Patronales', 'EXPENSES', 'EXPENSE', '6.1.00.000', 3, FALSE, TRUE, 'RG49-6.1.03', '948-6103', TRUE, 'NA', FALSE, FALSE),
          ('6.1.05.000', 'Comisiones y Gastos Bancarios', 'EXPENSES', 'EXPENSE', '6.1.00.000', 3, FALSE, TRUE, 'RG49-6.1.05', '948-6105', TRUE, 'NA', FALSE, FALSE),
          ('6.1.09.000', 'Gastos No Deducibles IRE', 'EXPENSES', 'EXPENSE', '6.1.00.000', 3, FALSE, TRUE, 'RG49-6.1.09', '948-6109', FALSE, 'NO_DEDUCIBLE', FALSE, TRUE),
          ('6.2.01.000', 'Impuesto a la Renta Empresarial (IRE)', 'EXPENSES', 'EXPENSE', '6.2.00.000', 3, FALSE, TRUE, 'RG49-6.2.01', '948-6201', FALSE, 'NO_DEDUCIBLE', FALSE, TRUE),
          ('6.2.09.000', 'Pérdida en Baja de Activos Fijos', 'EXPENSES', 'EXPENSE', '6.2.00.000', 3, FALSE, TRUE, 'RG49-6.2.09', '948-6209', TRUE, 'NA', FALSE, FALSE),
          ('7.1.01.000', 'Diferencias de Cambio Negativas', 'FINANCING', 'EXPENSE', '7.1.00.000', 3, FALSE, TRUE, 'RG49-7.1.01', '948-7101', TRUE, 'NA', FALSE, FALSE),
          ('8.1.01.000', 'Enajenación Bruta Activos Fijos', 'OTHER_REV_EXP', 'OTHER', '8.1.00.000', 3, FALSE, TRUE, 'RG49-8.1.01', '948-8101', TRUE, 'NA', FALSE, FALSE),

          -- Nivel 4: Subrubros Analíticos
          ('1.1.01.100', 'Caja, Bancos y Valores', 'ASSETS', 'OTHER', '1.1.01.000', 4, FALSE, TRUE, 'RG49-1.1.01', '948-1101', TRUE, 'NA', FALSE, FALSE),
          ('1.1.02.100', 'Clientes y Retenciones a Compensar', 'ASSETS', 'OTHER', '1.1.02.000', 4, FALSE, TRUE, 'RG49-1.1.02', '948-1102', TRUE, 'NA', FALSE, FALSE),
          ('1.1.04.100', 'Mercaderías en Stock', 'ASSETS', 'OTHER', '1.1.04.000', 4, FALSE, TRUE, 'RG49-1.1.04', '948-1104', TRUE, 'NA', FALSE, FALSE),
          ('1.1.05.100', 'IVA Crédito, Anticipos y Retenciones', 'ASSETS', 'OTHER', '1.1.05.000', 4, FALSE, TRUE, 'RG49-1.1.05', '948-1105', TRUE, 'NA', FALSE, TRUE),
          ('1.1.06.100', 'Previsiones sobre Créditos', 'ASSETS', 'OTHER', '1.1.06.000', 4, FALSE, TRUE, 'RG49-1.1.06', '948-1106', FALSE, 'NA', FALSE, FALSE),
          ('1.1.09.100', 'Puentes Operativos Sucursales', 'ASSETS', 'OTHER', '1.1.09.000', 4, FALSE, TRUE, 'RG49-1.1.09', '948-1109', TRUE, 'NA', FALSE, FALSE),
          ('1.2.01.100', 'Propiedad, Planta y Equipo', 'ASSETS', 'OTHER', '1.2.01.000', 4, FALSE, FALSE, 'RG49-1.2.01', '948-1201', TRUE, 'NA', FALSE, FALSE),
          ('1.2.09.100', 'Puente Alta Activos Fijos', 'ASSETS', 'OTHER', '1.2.09.000', 4, FALSE, FALSE, 'RG49-1.2.09', '948-1209', TRUE, 'NA', FALSE, FALSE),
          ('2.1.01.100', 'Proveedores y Retenciones Aplicadas', 'LIABILITIES', 'OTHER', '2.1.01.000', 4, FALSE, TRUE, 'RG49-2.1.01', '948-2101', TRUE, 'NA', FALSE, FALSE),
          ('2.1.04.100', 'Sueldos, IPS y Provisiones Sociales', 'LIABILITIES', 'OTHER', '2.1.04.000', 4, FALSE, TRUE, 'RG49-2.1.04', '948-2104', TRUE, 'NA', FALSE, FALSE),
          ('2.1.05.100', 'IVA Débito y Retenciones DNIT', 'LIABILITIES', 'OTHER', '2.1.05.000', 4, FALSE, TRUE, 'RG49-2.1.05', '948-2105', TRUE, 'NA', FALSE, TRUE),
          ('2.1.06.100', 'Retenciones Legacy P2P', 'LIABILITIES', 'OTHER', '2.1.06.000', 4, FALSE, TRUE, 'RG49-2.1.06', '948-2105', TRUE, 'NA', FALSE, TRUE),
          ('2.2.01.100', 'Obligaciones Financieras L.P.', 'LIABILITIES', 'OTHER', '2.2.01.000', 4, FALSE, FALSE, 'RG49-2.2.01', '948-2201', TRUE, 'NA', FALSE, FALSE),
          ('3.1.01.100', 'Capital Integrado y Aportes', 'EQUITY', 'OTHER', '3.1.01.000', 4, FALSE, FALSE, 'RG49-3.1.01', '948-3101', TRUE, 'NA', FALSE, FALSE),
          ('3.1.02.100', 'Reserva Legal Art. 91 Ley 1034/83', 'EQUITY', 'OTHER', '3.1.02.000', 4, FALSE, FALSE, 'RG49-3.1.02', '948-3102', TRUE, 'NA', FALSE, FALSE),
          ('3.2.01.100', 'Resultados Acumulados', 'EQUITY', 'OTHER', '3.2.01.000', 4, FALSE, FALSE, 'RG49-3.2.01', '948-3201', TRUE, 'NA', FALSE, FALSE),
          ('3.2.02.100', 'Resultado del Ejercicio', 'EQUITY', 'OTHER', '3.2.02.000', 4, FALSE, FALSE, 'RG49-3.2.02', '948-3202', TRUE, 'NA', FALSE, FALSE),
          ('3.3.01.100', 'Reserva de Revalúo', 'EQUITY', 'OTHER', '3.3.01.000', 4, FALSE, FALSE, 'RG49-3.3.01', '948-3301', TRUE, 'NA', FALSE, FALSE),
          ('4.1.01.100', 'Ingresos Operativos por Tasa IVA', 'REVENUES', 'REVENUE', '4.1.01.000', 4, FALSE, TRUE, 'RG49-4.1.01', '948-4101', TRUE, 'NA', FALSE, FALSE),
          ('4.2.01.100', 'Diferencia Cambio y Venta AF', 'REVENUES', 'REVENUE', '4.2.01.000', 4, FALSE, TRUE, 'RG49-4.2.01', '948-4201', TRUE, 'NA', FALSE, FALSE),
          ('5.1.01.100', 'Costo de Ventas', 'COST_OF_SALES', 'EXPENSE', '5.1.01.000', 4, FALSE, TRUE, 'RG49-5.1.01', '948-5101', TRUE, 'NA', FALSE, FALSE),
          ('6.1.01.100', 'Gastos Administrativos y Servicios', 'EXPENSES', 'EXPENSE', '6.1.01.000', 4, FALSE, TRUE, 'RG49-6.1.01', '948-6101', TRUE, 'NA', FALSE, FALSE),
          ('6.1.02.100', 'Depreciación Contable del Ejercicio', 'EXPENSES', 'EXPENSE', '6.1.02.000', 4, FALSE, TRUE, 'RG49-6.1.02', '948-6102', TRUE, 'NA', FALSE, FALSE),
          ('6.1.03.100', 'Sueldos, IPS y Aguinaldo', 'EXPENSES', 'EXPENSE', '6.1.03.000', 4, FALSE, TRUE, 'RG49-6.1.03', '948-6103', TRUE, 'NA', FALSE, FALSE),
          ('6.1.05.100', 'Comisiones y Posnet', 'EXPENSES', 'EXPENSE', '6.1.05.000', 4, FALSE, TRUE, 'RG49-6.1.05', '948-6105', TRUE, 'NA', FALSE, FALSE),
          ('6.1.09.100', 'Partidas No Deducibles IRE', 'EXPENSES', 'EXPENSE', '6.1.09.000', 4, FALSE, TRUE, 'RG49-6.1.09', '948-6109', FALSE, 'NO_DEDUCIBLE', FALSE, TRUE),
          ('6.2.01.100', 'Provisión Impuesto a la Renta', 'EXPENSES', 'EXPENSE', '6.2.01.000', 4, FALSE, TRUE, 'RG49-6.2.01', '948-6201', FALSE, 'NO_DEDUCIBLE', FALSE, TRUE),
          ('6.2.09.100', 'Pérdidas Baja AF', 'EXPENSES', 'EXPENSE', '6.2.09.000', 4, FALSE, TRUE, 'RG49-6.2.09', '948-6209', TRUE, 'NA', FALSE, FALSE),
          ('7.1.01.100', 'Pérdidas Cambiarias y Conversión', 'FINANCING', 'EXPENSE', '7.1.01.000', 4, FALSE, TRUE, 'RG49-7.1.01', '948-7101', TRUE, 'NA', FALSE, FALSE),
          ('8.1.01.100', 'Venta Bruta AF', 'OTHER_REV_EXP', 'OTHER', '8.1.01.000', 4, FALSE, TRUE, 'RG49-8.1.01', '948-8101', TRUE, 'NA', FALSE, FALSE),

          -- Nivel 5: Nuevas cuentas imputables PY Fase 2
          ('1.1.05.009', 'Crédito Fiscal Importaciones DNA/SOFIA', 'ASSETS', 'OTHER', '1.1.05.100', 5, TRUE, TRUE, 'RG49-1.1.05', '948-1105', TRUE, 'IVA_10', FALSE, TRUE),
          ('1.1.06.001', 'Previsión para Incobrables', 'ASSETS', 'OTHER', '1.1.06.100', 5, TRUE, TRUE, 'RG49-1.1.06', '948-1106', FALSE, 'NA', FALSE, FALSE),
          ('2.1.04.003', 'Provisión de Aguinaldo y Vacaciones', 'LIABILITIES', 'OTHER', '2.1.04.100', 5, TRUE, TRUE, 'RG49-2.1.04', '948-2104', TRUE, 'NA', FALSE, FALSE),
          ('2.1.05.009', 'ISC a Pagar DNIT', 'LIABILITIES', 'OTHER', '2.1.05.100', 5, TRUE, TRUE, 'RG49-2.1.05', '948-2105', TRUE, 'NA', FALSE, TRUE),
          ('2.2.01.001', 'Préstamos Bancarios a Largo Plazo', 'LIABILITIES', 'OTHER', '2.2.01.100', 5, TRUE, FALSE, 'RG49-2.2.01', '948-2201', TRUE, 'NA', TRUE, FALSE),
          ('3.1.01.002', 'Aportes Irrevocables a Capitalizar', 'EQUITY', 'OTHER', '3.1.01.100', 5, TRUE, FALSE, 'RG49-3.1.01', '948-3101', TRUE, 'NA', FALSE, FALSE),
          ('3.2.02.001', 'Resultado del Ejercicio', 'EQUITY', 'OTHER', '3.2.02.100', 5, TRUE, FALSE, 'RG49-3.2.02', '948-3202', TRUE, 'NA', FALSE, FALSE),
          ('6.1.09.001', 'Multas, Recargos y Gastos No Deducibles IRE', 'EXPENSES', 'EXPENSE', '6.1.09.100', 5, TRUE, TRUE, 'RG49-6.1.09', '948-6109', FALSE, 'NO_DEDUCIBLE', FALSE, TRUE),
          ('6.1.09.003', 'Retenciones Asumidas No Deducibles IRE', 'EXPENSES', 'EXPENSE', '6.1.09.100', 5, TRUE, TRUE, 'RG49-6.1.09', '948-6109', FALSE, 'NO_DEDUCIBLE', FALSE, TRUE)
      ) AS v(
        code, title, drawer, acc_type, parent_code, lvl, postable, is_curr,
        rg49, dnit948, ire_ded, iva_aff, is_reval, is_tax
      )
    LOOP
      SELECT account_id INTO resolved_parent_id
      FROM fin_chart_of_accounts
      WHERE company_id = comp_rec.company_id AND account_code = node_rec.parent_code
      LIMIT 1;

      IF has_account_name THEN
        INSERT INTO fin_chart_of_accounts (
          company_id, account_code, format_code, name, account_name,
          drawer_code, account_type, parent_account_id, level_num, is_postable,
          currency_code, is_control_account, is_cash_account, is_reval_currency,
          is_tax_account, rg49_rubro_code, dnit_948_code, is_ire_deductible,
          iva_affectation_default, is_current_section, created_by, updated_by
        ) VALUES (
          comp_rec.company_id, node_rec.code, node_rec.code, node_rec.title, node_rec.title,
          node_rec.drawer, node_rec.acc_type, resolved_parent_id, node_rec.lvl, node_rec.postable,
          'LOCAL', FALSE, FALSE, node_rec.is_reval,
          node_rec.is_tax, node_rec.rg49, node_rec.dnit948, node_rec.ire_ded,
          node_rec.iva_aff, node_rec.is_curr, 0, 0
        )
        ON CONFLICT (company_id, account_code) DO UPDATE SET
          parent_account_id = COALESCE(EXCLUDED.parent_account_id, fin_chart_of_accounts.parent_account_id),
          level_num = EXCLUDED.level_num,
          rg49_rubro_code = COALESCE(fin_chart_of_accounts.rg49_rubro_code, EXCLUDED.rg49_rubro_code),
          dnit_948_code = COALESCE(fin_chart_of_accounts.dnit_948_code, EXCLUDED.dnit_948_code),
          is_ire_deductible = EXCLUDED.is_ire_deductible,
          iva_affectation_default = EXCLUDED.iva_affectation_default,
          is_current_section = EXCLUDED.is_current_section;
      ELSE
        INSERT INTO fin_chart_of_accounts (
          company_id, account_code, format_code, name,
          drawer_code, account_type, parent_account_id, level_num, is_postable,
          currency_code, is_control_account, is_cash_account, is_reval_currency,
          is_tax_account, rg49_rubro_code, dnit_948_code, is_ire_deductible,
          iva_affectation_default, is_current_section, created_by, updated_by
        ) VALUES (
          comp_rec.company_id, node_rec.code, node_rec.code, node_rec.title,
          node_rec.drawer, node_rec.acc_type, resolved_parent_id, node_rec.lvl, node_rec.postable,
          'LOCAL', FALSE, FALSE, node_rec.is_reval,
          node_rec.is_tax, node_rec.rg49, node_rec.dnit948, node_rec.ire_ded,
          node_rec.iva_aff, node_rec.is_curr, 0, 0
        )
        ON CONFLICT (company_id, account_code) DO UPDATE SET
          parent_account_id = COALESCE(EXCLUDED.parent_account_id, fin_chart_of_accounts.parent_account_id),
          level_num = EXCLUDED.level_num,
          rg49_rubro_code = COALESCE(fin_chart_of_accounts.rg49_rubro_code, EXCLUDED.rg49_rubro_code),
          dnit_948_code = COALESCE(fin_chart_of_accounts.dnit_948_code, EXCLUDED.dnit_948_code),
          is_ire_deductible = EXCLUDED.is_ire_deductible,
          iva_affectation_default = EXCLUDED.iva_affectation_default,
          is_current_section = EXCLUDED.is_current_section;
      END IF;
    END LOOP;

    -- Re-enlazar cuentas imputables históricas (Nivel 5) a sus subrubros Nivel 4 y completar códigos RG 49 / DNIT 948
    UPDATE fin_chart_of_accounts c
    SET
      level_num = CASE WHEN c.account_code LIKE '%.0.00.000' THEN 1 ELSE 5 END,
      rg49_rubro_code = COALESCE(
        c.rg49_rubro_code,
        'RG49-' || substring(c.account_code FROM '^\d+\.\d+\.\d+')
      ),
      dnit_948_code = COALESCE(
        c.dnit_948_code,
        '948-' || replace(substring(c.account_code FROM '^\d+\.\d+\.\d+'), '.', '')
      ),
      is_current_section = CASE
        WHEN c.account_code ~ '^(1\.2\.|2\.2\.|3\.)' THEN FALSE
        ELSE TRUE
      END,
      is_ire_deductible = CASE
        WHEN c.account_code IN ('6.1.09.001', '6.1.09.002', '6.1.09.003', '6.2.01.001', '1.1.06.001') THEN FALSE
        ELSE COALESCE(c.is_ire_deductible, TRUE)
      END,
      iva_affectation_default = CASE
        WHEN c.account_code IN ('4.1.01.001', '1.1.05.001', '2.1.05.001') THEN 'IVA_10'
        WHEN c.account_code IN ('4.1.01.002', '1.1.05.002', '2.1.05.002') THEN 'IVA_5'
        WHEN c.account_code = '4.1.01.003' THEN 'EXENTO'
        WHEN c.account_code IN ('6.1.09.001', '6.1.09.002', '6.1.09.003') THEN 'NO_DEDUCIBLE'
        ELSE COALESCE(c.iva_affectation_default, 'NA')
      END,
      parent_account_id = COALESCE(
        (
          SELECT p.account_id
          FROM fin_chart_of_accounts p
          WHERE p.company_id = c.company_id
            AND p.account_code = substring(c.account_code FROM '^\d+\.\d+\.\d+') || '.100'
          LIMIT 1
        ),
        c.parent_account_id
      )
    WHERE c.company_id = comp_rec.company_id
      AND c.is_postable = TRUE
      AND c.account_code ~ '^\d+\.\d+\.\d+\.(0[0-9]{2})$';

    -- Etiquetar también los cajones Nivel 1
    UPDATE fin_chart_of_accounts c
    SET
      rg49_rubro_code = COALESCE(c.rg49_rubro_code, 'RG49-' || left(c.account_code, 1)),
      dnit_948_code = COALESCE(c.dnit_948_code, '948-' || left(c.account_code, 1) || '000'),
      is_current_section = CASE WHEN left(c.account_code, 1) = '3' THEN FALSE ELSE c.is_current_section END
    WHERE c.company_id = comp_rec.company_id
      AND c.account_code LIKE '%.0.00.000';
  END LOOP;
END
$$;
