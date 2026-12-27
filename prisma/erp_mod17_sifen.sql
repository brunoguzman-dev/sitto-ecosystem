-- ============================================================================
-- SITTO ERP — MÓDULO 17: FACTURACIÓN ELECTRÓNICA SIFEN v150 (DNIT PARAGUAY)
-- FE (1), AFE (4), NCE (5), NDE (6), NRE (7), Lotes ZIP/SOAP, Eventos y Bóveda
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Enlaces e-Documento en Compras (AFE) e Inventario (Remisiones NRE)
-- ----------------------------------------------------------------------------
ALTER TABLE pur_invoices
  ADD COLUMN IF NOT EXISTS edocument_uuid   VARCHAR(100),
  ADD COLUMN IF NOT EXISTS edocument_status VARCHAR(25) NOT NULL DEFAULT 'NOT_APPLICABLE';

ALTER TABLE inv_py_remision_notes
  ADD COLUMN IF NOT EXISTS edocument_uuid   VARCHAR(100),
  ADD COLUMN IF NOT EXISTS edocument_status VARCHAR(25) NOT NULL DEFAULT 'NOT_APPLICABLE';

-- ----------------------------------------------------------------------------
-- 2. Configuración Fiscal & Bóveda Cifrada AES-256-GCM por Empresa
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sifen_company_configs (
    company_id               BIGINT PRIMARY KEY,
    environment              VARCHAR(25) NOT NULL DEFAULT 'OFFLINE_VALIDATED'
                             CHECK (environment IN ('OFFLINE_VALIDATED', 'TEST', 'PRODUCTION')),
    id_csc                   VARCHAR(10) NOT NULL DEFAULT '0001',
    csc_encrypted            TEXT,
    cert_pem_encrypted       TEXT,
    key_pem_encrypted        TEXT,
    cert_subject             VARCHAR(255),
    cert_issuer              VARCHAR(255),
    cert_serial              VARCHAR(120),
    cert_valid_from          TIMESTAMPTZ,
    cert_valid_to            TIMESTAMPTZ,
    cert_fingerprint_sha256  VARCHAR(64),
    cert_is_self_signed      BOOLEAN NOT NULL DEFAULT TRUE,
    contingency_active       BOOLEAN NOT NULL DEFAULT FALSE,
    contingency_started_at   TIMESTAMPTZ,
    contingency_reason       VARCHAR(255),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by               BIGINT NOT NULL DEFAULT 0
);

-- ----------------------------------------------------------------------------
-- 3. Lotes de Transmisión SIFEN (rLoteDE / rEnviLoteDe, máx. 50 DE por lote)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sifen_batches (
    batch_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id          BIGINT NOT NULL,
    batch_code          VARCHAR(40) NOT NULL,
    environment         VARCHAR(25) NOT NULL DEFAULT 'OFFLINE_VALIDATED'
                        CHECK (environment IN ('OFFLINE_VALIDATED', 'TEST', 'PRODUCTION')),
    doc_count           INTEGER NOT NULL CHECK (doc_count BETWEEN 1 AND 50),
    zip_base64_payload  TEXT NOT NULL,
    zip_sha256          CHAR(64) NOT NULL,
    soap_envelope_xml   TEXT NOT NULL,
    status              VARCHAR(25) NOT NULL DEFAULT 'PACKAGED_OFFLINE'
                        CHECK (status IN ('PACKAGED_OFFLINE', 'SENT_TEST', 'PROCESSED', 'REJECTED')),
    dnit_lote_id        VARCHAR(60),
    response_json       JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by          BIGINT NOT NULL DEFAULT 0,
    UNIQUE (company_id, batch_code)
);

CREATE INDEX IF NOT EXISTS idx_sifen_batches_company_date
  ON sifen_batches (company_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Registro Unificado de Documentos Electrónicos SIFEN v150 (DE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sifen_documents (
    sifen_doc_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id               BIGINT NOT NULL,
    source_module            VARCHAR(10) NOT NULL CHECK (source_module IN ('MOD05', 'MOD06', 'MOD09', 'MANUAL')),
    source_obj_type          INTEGER NOT NULL,
    source_doc_entry         BIGINT NOT NULL,
    doc_type_code            VARCHAR(5) NOT NULL CHECK (doc_type_code IN ('FE', 'AFE', 'NCE', 'NDE', 'NRE')),
    i_ti_de                  SMALLINT NOT NULL CHECK (i_ti_de IN (1, 4, 5, 6, 7)),
    timbrado_number          CHAR(8) NOT NULL,
    voucher_number           VARCHAR(20) NOT NULL,
    cdc_44                   CHAR(44) NOT NULL,
    security_code            CHAR(9) NOT NULL,
    emission_type            SMALLINT NOT NULL DEFAULT 1 CHECK (emission_type IN (1, 2)),
    issue_timestamp          TIMESTAMPTZ NOT NULL,
    contingency_deadline_at  TIMESTAMPTZ,
    recipient_tax_id         VARCHAR(30),
    recipient_name           VARCHAR(200) NOT NULL,
    currency_code            CHAR(3) NOT NULL DEFAULT 'PYG',
    total_ope_lc             NUMERIC(19, 2) NOT NULL DEFAULT 0,
    total_iva_lc             NUMERIC(19, 2) NOT NULL DEFAULT 0,
    item_count               INTEGER NOT NULL DEFAULT 1,
    status                   VARCHAR(30) NOT NULL DEFAULT 'SIGNED_OFFLINE'
                             CHECK (status IN (
                               'DRAFT', 'SIGNED_OFFLINE', 'CONTINGENCY_PENDING',
                               'QUEUED_BATCH', 'SENT_TEST', 'APPROVED',
                               'REJECTED', 'CANCELLED', 'INUTILIZED'
                             )),
    xml_unsigned             TEXT NOT NULL,
    xml_signed               TEXT NOT NULL,
    digest_value             VARCHAR(120) NOT NULL,
    qr_url                   TEXT NOT NULL,
    validation_ok            BOOLEAN NOT NULL DEFAULT FALSE,
    validation_report        JSONB NOT NULL DEFAULT '{}'::JSONB,
    batch_id                 BIGINT REFERENCES sifen_batches(batch_id) ON DELETE SET NULL,
    dnit_protocol_num        VARCHAR(60),
    dnit_response_code       VARCHAR(20),
    dnit_response_msg        TEXT,
    rg90_synced              BOOLEAN NOT NULL DEFAULT FALSE,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by               BIGINT NOT NULL DEFAULT 0,
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, cdc_44),
    UNIQUE (company_id, source_module, source_obj_type, source_doc_entry)
);

CREATE INDEX IF NOT EXISTS idx_sifen_docs_company_status
  ON sifen_documents (company_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sifen_docs_company_type
  ON sifen_documents (company_id, doc_type_code, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Eventos SIFEN (Cancelación, Inutilización, Conformidad/Disconformidad, etc.)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sifen_events (
    event_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id         BIGINT NOT NULL,
    sifen_doc_id       BIGINT REFERENCES sifen_documents(sifen_doc_id) ON DELETE SET NULL,
    cdc_44             CHAR(44),
    event_type         VARCHAR(30) NOT NULL CHECK (
                         event_type IN (
                           'CANCELACION',
                           'INUTILIZACION',
                           'CONFORMIDAD',
                           'DISCONFORMIDAD',
                           'DESCONOCIMIENTO',
                           'NOTIFICACION_RECEPCION',
                           'NOMINACION'
                         )
                       ),
    reason             VARCHAR(500) NOT NULL,
    event_xml_signed   TEXT NOT NULL,
    payload_json       JSONB NOT NULL DEFAULT '{}'::JSONB,
    status             VARCHAR(25) NOT NULL DEFAULT 'SIGNED_OFFLINE'
                       CHECK (status IN ('SIGNED_OFFLINE', 'SENT_TEST', 'APPROVED', 'REJECTED')),
    dnit_protocol_num  VARCHAR(60),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by         BIGINT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sifen_events_company_doc
  ON sifen_events (company_id, sifen_doc_id, created_at DESC);

ALTER TABLE IF EXISTS sifen_documents
  ADD COLUMN IF NOT EXISTS series_code VARCHAR(2),
  ADD COLUMN IF NOT EXISTS d_redon NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_gs NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(18,6) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS auto_emitted BOOLEAN NOT NULL DEFAULT FALSE;

-- ----------------------------------------------------------------------------
-- 5.1 Bandeja de Documentos Electrónicos Recibidos de Proveedores (Inbox DTE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sifen_inbox_documents (
    inbox_doc_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id           BIGINT NOT NULL,
    cdc_44               VARCHAR(44) NOT NULL,
    doc_type_code        VARCHAR(10) NOT NULL,
    i_ti_de              SMALLINT NOT NULL CHECK (i_ti_de IN (1, 4, 5, 6, 7)),
    issuer_ruc           VARCHAR(20) NOT NULL,
    issuer_name          VARCHAR(200) NOT NULL,
    timbrado_number      VARCHAR(20) NOT NULL,
    voucher_number       VARCHAR(30) NOT NULL,
    issue_timestamp      TIMESTAMPTZ NOT NULL,
    currency_code        VARCHAR(5) NOT NULL DEFAULT 'PYG',
    total_ope_lc         NUMERIC(18,4) NOT NULL DEFAULT 0,
    total_iva_lc         NUMERIC(18,4) NOT NULL DEFAULT 0,
    total_gs             NUMERIC(18,4) NOT NULL DEFAULT 0,
    xml_raw              TEXT NOT NULL,
    validation_ok        BOOLEAN NOT NULL DEFAULT TRUE,
    validation_report    JSONB NOT NULL DEFAULT '{}'::JSONB,
    rg90_entry_id        BIGINT,
    linked_pur_doc_entry BIGINT,
    last_event_type      VARCHAR(30),
    status               VARCHAR(30) NOT NULL DEFAULT 'RECEIVED_OFFLINE'
                         CHECK (status IN ('RECEIVED_OFFLINE', 'VALIDATED', 'NOTIFIED', 'CONFIRMED', 'DISPUTED', 'REJECTED_UNKNOWN')),
    created_by           BIGINT NOT NULL DEFAULT 1,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (company_id, cdc_44)
);

CREATE INDEX IF NOT EXISTS idx_sifen_inbox_company_ts
  ON sifen_inbox_documents (company_id, issue_timestamp DESC);

-- ----------------------------------------------------------------------------
-- 6. Row-Level Security (FORCE RLS) y Permisos de Roles
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
  rls_tables TEXT[] := ARRAY[
    'sifen_company_configs',
    'sifen_batches',
    'sifen_documents',
    'sifen_events',
    'sifen_inbox_documents'
  ];
BEGIN
  FOREACH tbl IN ARRAY rls_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS p_mod17_company_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY p_mod17_company_isolation ON %I USING (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT) WITH CHECK (company_id = NULLIF(current_setting(''app.current_company_id'', true), '''')::BIGINT);',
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app_user;
  END IF;
END
$$;
