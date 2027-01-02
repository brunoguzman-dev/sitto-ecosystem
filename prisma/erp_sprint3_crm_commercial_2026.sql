-- =============================================================================
-- SITTO ERP / CRM — Sprint 3 Commercial Integrity & Performance (2026)
-- Idempotent indexes for CRM activities pagination, duplicate detection & B2B contacts.
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('public.crm_activities') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_crm_activities_company_open_start
      ON crm_activities (company_id, is_closed, start_datetime);
  END IF;

  IF to_regclass('public.bp_master') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_bp_master_company_email_lower
      ON bp_master (company_id, LOWER(email))
      WHERE email IS NOT NULL AND email <> '';
  END IF;

  IF to_regclass('public.bp_contacts') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_bp_contacts_company_bp_active
      ON bp_contacts (company_id, bp_id, is_active);
  END IF;
END
$$;
