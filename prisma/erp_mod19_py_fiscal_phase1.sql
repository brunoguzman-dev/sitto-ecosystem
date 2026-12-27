-- ============================================================================
-- SITTO ERP — FASE 1 FISCALIDAD PARAGUAY Y EXTENSIÓN TRIBUTARIA (IDEMPOTENTE)
-- Cubre: RG 90 (imputaciones, origen, prorrateo crédito IVA), Retenciones
-- Tesakã (IVA, IRE, IDU, INR con base presunta), Form. 120 Art. 89 Ley 6380
-- y backfill idempotente de cuentas contables fiscales PY en todas las empresas.
-- ============================================================================

-- 1. Libro RG 90 (fin_py_rg90_ledger)
ALTER TABLE IF EXISTS fin_py_rg90_ledger
  ADD COLUMN IF NOT EXISTS imputa_iva BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS imputa_ire BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS imputa_irp BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS credit_iva_allocation VARCHAR(20) NOT NULL DEFAULT 'DIRECT_TAXABLE',
  ADD COLUMN IF NOT EXISTS source_origin VARCHAR(20) NOT NULL DEFAULT 'ERP',
  ADD COLUMN IF NOT EXISTS series_code VARCHAR(2);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'fin_py_rg90_ledger'
  ) THEN
    ALTER TABLE fin_py_rg90_ledger
      DROP CONSTRAINT IF EXISTS chk_fin_py_rg90_credit_alloc;
    ALTER TABLE fin_py_rg90_ledger
      ADD CONSTRAINT chk_fin_py_rg90_credit_alloc
      CHECK (credit_iva_allocation IN ('DIRECT_TAXABLE', 'DIRECT_EXEMPT', 'PROPORTIONAL'));
  END IF;
END
$$;

-- 2. Comprobantes de Retención (fin_py_wht_certificates)
ALTER TABLE IF EXISTS fin_py_wht_certificates
  ADD COLUMN IF NOT EXISTS presumed_base_pct NUMERIC(6,2) NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS effective_rate_pct NUMERIC(6,4),
  ADD COLUMN IF NOT EXISTS tesaka_status VARCHAR(20) NOT NULL DEFAULT 'PENDING_EXPORT',
  ADD COLUMN IF NOT EXISTS tesaka_exported_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_doc_entry BIGINT,
  ADD COLUMN IF NOT EXISTS payment_obj_type INTEGER,
  ADD COLUMN IF NOT EXISTS counterparty_account_code VARCHAR(30);

DO $$
DECLARE
  con_rec RECORD;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'fin_py_wht_certificates'
  ) THEN
    FOR con_rec IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'fin_py_wht_certificates'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%tax_type%'
    LOOP
      EXECUTE format('ALTER TABLE fin_py_wht_certificates DROP CONSTRAINT IF EXISTS %I;', con_rec.conname);
    END LOOP;

    ALTER TABLE fin_py_wht_certificates
      ADD CONSTRAINT chk_fin_py_wht_tax_type
      CHECK (tax_type IN ('IVA', 'IRE', 'IDU', 'INR'));
  END IF;
END
$$;

-- 3. Declaraciones Juradas Form. 120 / Art. 89 Ley 6380 (fin_py_tax_declarations)
ALTER TABLE IF EXISTS fin_py_tax_declarations
  ADD COLUMN IF NOT EXISTS iva_credit_direct_taxable_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS iva_credit_direct_exempt_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS iva_credit_indistinct_raw_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS iva_proration_ratio NUMERIC(10,6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS iva_credit_prorated_deductible_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS iva_credit_non_deductible_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS export_sales_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credit_notes_sales_iva_lc NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credit_notes_purchases_iva_lc NUMERIC(18,4) NOT NULL DEFAULT 0;

-- 4. Backfill idempotente de cuentas contables fiscales PY Fase 1 en TODAS las empresas
DO $$
DECLARE
  has_coa BOOLEAN;
  has_account_name BOOLEAN;
  comp_rec RECORD;
  parent_assets BIGINT;
  parent_liab BIGINT;
  parent_exp BIGINT;
  acct_rec RECORD;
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

    SELECT account_id INTO parent_assets FROM fin_chart_of_accounts
     WHERE company_id = comp_rec.company_id AND account_code = '1.0.00.000' LIMIT 1;
    SELECT account_id INTO parent_liab FROM fin_chart_of_accounts
     WHERE company_id = comp_rec.company_id AND account_code = '2.0.00.000' LIMIT 1;
    SELECT account_id INTO parent_exp FROM fin_chart_of_accounts
     WHERE company_id = comp_rec.company_id AND account_code = '6.0.00.000' LIMIT 1;

    FOR acct_rec IN
      SELECT * FROM (
        VALUES
          ('1.1.02.009', 'Clientes / Retenciones a Compensar', 'ASSETS', 'OTHER', parent_assets, TRUE, FALSE),
          ('1.1.05.007', 'IVA Crédito Fiscal Indistinto (Art. 89)', 'ASSETS', 'OTHER', parent_assets, FALSE, TRUE),
          ('1.1.05.008', 'Retenciones de INR / Otros Créditos Fiscales', 'ASSETS', 'OTHER', parent_assets, FALSE, TRUE),
          ('2.1.01.009', 'Proveedores / Retenciones a Aplicar', 'LIABILITIES', 'OTHER', parent_liab, FALSE, FALSE),
          ('2.1.05.004', 'Retenciones de IVA a Depositar (Tesakã)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('2.1.05.005', 'IRE a Pagar DNIT (Form. 500/501)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('2.1.05.006', 'IDU Retenido a Pagar (Form. 525)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('2.1.05.007', 'Retenciones INR a Depositar (No Residentes)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('2.1.05.008', 'Retenciones de IRE a Depositar (Tesakã)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('2.1.06.001', 'Retenciones Fiscales a Pagar (Legacy P2P)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('2.1.06.002', 'Retenciones IRE por Pagar (Legacy Autofactura)', 'LIABILITIES', 'OTHER', parent_liab, FALSE, TRUE),
          ('6.1.09.002', 'IVA No Deducible (Prorrateo Art. 89)', 'EXPENSES', 'EXPENSE', parent_exp, FALSE, TRUE)
      ) AS v(code, title, drawer, acc_type, parent_id, is_reval, is_tax)
    LOOP
      IF has_account_name THEN
        INSERT INTO fin_chart_of_accounts (
          company_id, account_code, format_code, name, account_name,
          drawer_code, account_type, parent_account_id, level_num, is_postable,
          currency_code, is_control_account, is_cash_account, is_reval_currency,
          is_tax_account, created_by, updated_by
        ) VALUES (
          comp_rec.company_id, acct_rec.code, acct_rec.code, acct_rec.title, acct_rec.title,
          acct_rec.drawer, acct_rec.acc_type, acct_rec.parent_id, 2, TRUE,
          'LOCAL', FALSE, FALSE, acct_rec.is_reval,
          acct_rec.is_tax, 0, 0
        )
        ON CONFLICT (company_id, account_code) DO NOTHING;
      ELSE
        INSERT INTO fin_chart_of_accounts (
          company_id, account_code, format_code, name,
          drawer_code, account_type, parent_account_id, level_num, is_postable,
          currency_code, is_control_account, is_cash_account, is_reval_currency,
          is_tax_account, created_by, updated_by
        ) VALUES (
          comp_rec.company_id, acct_rec.code, acct_rec.code, acct_rec.title,
          acct_rec.drawer, acct_rec.acc_type, acct_rec.parent_id, 2, TRUE,
          'LOCAL', FALSE, FALSE, acct_rec.is_reval,
          acct_rec.is_tax, 0, 0
        )
        ON CONFLICT (company_id, account_code) DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;
END
$$;
