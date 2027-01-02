-- ============================================================================
-- SITTO ERP — ENDURECIMIENTO DE PRIVILEGIOS READ-ONLY (SEC-A03)
-- Idempotente · Compatible con Supabase / PostgreSQL 17+
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  sensitive_tables TEXT[] := ARRAY[
    'adm_users',
    'adm_erp_sessions',
    'adm_company_access_invites',
    'adm_company_invite_redemptions',
    'adm_company_auth_policies',
    'adm_pii_access_log',
    'sifen_company_configs',
    'sls_pos_operators',
    'hr_employees',
    'hr_payroll_batches',
    'hr_payroll_batch_lines',
    'hr_py_payroll_slips',
    'hr_py_final_settlements'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_readonly_role') THEN
    FOREACH tbl IN ARRAY sensitive_tables LOOP
      IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
        EXECUTE format('REVOKE SELECT ON TABLE public.%I FROM erp_readonly_role', tbl);
      END IF;
    END LOOP;

    BEGIN
      EXECUTE 'REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text, text, boolean) FROM erp_readonly_role';
    EXCEPTION
      WHEN insufficient_privilege THEN
        RAISE NOTICE 'Omitido REVOKE set_config en entorno gestionado por falta de privilegios de superusuario';
    END;
  END IF;
END
$$;
