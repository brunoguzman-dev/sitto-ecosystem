-- ============================================================================
-- SITTO ERP — SPRINT 2: INTEGRIDAD COMERCIAL, UOM FACTOR E ÍNDICE BARCODE PDV
-- Idempotente · Compatible con Supabase Single-DB y PostgreSQL 17+ Multi-DB
-- ============================================================================

ALTER TABLE IF EXISTS sls_invoice_lines
  ADD COLUMN IF NOT EXISTS uom_factor NUMERIC(18,6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS warehouse_id BIGINT,
  ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100);

ALTER TABLE IF EXISTS sls_delivery_lines
  ADD COLUMN IF NOT EXISTS uom_factor NUMERIC(18,6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS warehouse_id BIGINT,
  ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100);

ALTER TABLE IF EXISTS sls_return_lines
  ADD COLUMN IF NOT EXISTS uom_factor NUMERIC(18,6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS warehouse_id BIGINT,
  ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100);

ALTER TABLE IF EXISTS sls_credit_memo_lines
  ADD COLUMN IF NOT EXISTS uom_factor NUMERIC(18,6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS warehouse_id BIGINT,
  ADD COLUMN IF NOT EXISTS batch_number VARCHAR(100);

DO $$
BEGIN
  IF to_regclass('public.inv_items') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_inv_items_company_barcode_lower
      ON inv_items (company_id, LOWER(default_barcode))
      WHERE default_barcode IS NOT NULL;
  END IF;
END
$$;
