-- ============================================================================
-- SITTO ERP — ENDURECIMIENTO DE PRIVILEGIOS READ-ONLY Y AISLAMIENTO (SEC-A03)
-- Idempotente · Compatible con Supabase / PostgreSQL 17+ · Ejecutar SIEMPRE último
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  r TEXT;
  sensitive_erp_tables TEXT[] := ARRAY[
    'adm_users',
    'adm_erp_sessions',
    'adm_company_access_invites',
    'adm_company_invite_redemptions',
    'adm_company_auth_policies',
    'adm_pii_access_log',
    'sifen_company_configs',
    'sifen_transmission_logs',
    'sls_pos_operators',
    'hr_employees',
    'hr_payroll_batches',
    'hr_payroll_batch_lines',
    'hr_py_payroll_slips',
    'hr_py_final_settlements'
  ];
  non_erp_table RECORD;
  target_role TEXT;
BEGIN
  -- 1) Revocar lectura de tablas sensibles ERP a erp_readonly_role y PostgREST (anon/authenticated)
  FOREACH tbl IN ARRAY sensitive_erp_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      FOREACH target_role IN ARRAY ARRAY['erp_readonly_role', 'anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
          EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', tbl, target_role);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- 2) Revocar TODOS los privilegios sobre tablas IAM, Workspaces, Wallet, Connect y Migraciones
  --    a roles ERP y PostgREST, y activar RLS (sin FORCE en iam/ws/wal para compatibilidad owner).
  FOR non_erp_table IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND (
        tablename LIKE 'iam\_%' ESCAPE '\'
        OR tablename LIKE 'ws\_%' ESCAPE '\'
        OR tablename LIKE 'wal\_%' ESCAPE '\'
        OR tablename LIKE 'sc\_%' ESCAPE '\'
        OR tablename = 'sitto_schema_migrations'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', non_erp_table.tablename);
    FOREACH r IN ARRAY ARRAY['erp_readonly_role', 'erp_app_user', 'anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', non_erp_table.tablename, r);
      END IF;
    END LOOP;

    -- Activar RLS en iam_*, ws_*, wal_* y sc_* (si aún no está habilitado)
    IF non_erp_table.tablename <> 'sitto_schema_migrations' THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', non_erp_table.tablename);
    END IF;
  END LOOP;

  -- 2b) Revocar secuencias IAM, Workspaces, Wallet y Connect a roles ERP y PostgREST
  FOR non_erp_table IN
    SELECT sequencename AS tablename
    FROM pg_sequences
    WHERE schemaname = 'public'
      AND (
        sequencename LIKE 'iam\_%' ESCAPE '\'
        OR sequencename LIKE 'ws\_%' ESCAPE '\'
        OR sequencename LIKE 'wal\_%' ESCAPE '\'
        OR sequencename LIKE 'sc\_%' ESCAPE '\'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC', non_erp_table.tablename);
    FOREACH r IN ARRAY ARRAY['erp_readonly_role', 'erp_app_user', 'anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM %I', non_erp_table.tablename, r);
      END IF;
    END LOOP;
  END LOOP;

  -- 3) Garantizar columna, RLS estricto y política tenant en sls_pos_cash_movements / CRM links
  IF to_regclass('public.sls_quotations') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.sls_quotations ADD COLUMN IF NOT EXISTS source_opportunity_id BIGINT';
  END IF;
  IF to_regclass('public.sls_orders') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.sls_orders ADD COLUMN IF NOT EXISTS source_opportunity_id BIGINT';
  END IF;
  IF to_regclass('public.sls_invoices') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.sls_invoices ADD COLUMN IF NOT EXISTS source_opportunity_id BIGINT';
  END IF;

  IF to_regclass('public.sls_pos_cash_movements') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.sls_pos_cash_movements ADD COLUMN IF NOT EXISTS journal_entry_id BIGINT';
    EXECUTE 'ALTER TABLE public.sls_pos_cash_movements ENABLE ROW LEVEL SECURITY';
    EXECUTE 'ALTER TABLE public.sls_pos_cash_movements FORCE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS p_mod05_pos_cash_movements_isolation ON public.sls_pos_cash_movements';
    EXECUTE 'DROP POLICY IF EXISTS p_mod05_company_isolation ON public.sls_pos_cash_movements';
    EXECUTE 'CREATE POLICY p_mod05_pos_cash_movements_isolation ON public.sls_pos_cash_movements USING (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT) WITH CHECK (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT)';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
    BEGIN
      EXECUTE 'REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM erp_readonly_role';
    EXCEPTION
      WHEN insufficient_privilege THEN
        RAISE NOTICE 'Omitido REVOKE set_config en entorno gestionado por falta de privilegios de superusuario';
    END;
  END IF;
END
$$;
