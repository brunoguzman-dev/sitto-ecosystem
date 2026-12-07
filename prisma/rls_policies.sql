-- ============================================================================
-- SITTO ERP — POLÍTICAS DE ROW-LEVEL SECURITY (RLS) POSTGRESQL 16
-- Aislamiento estricto multi-tenant a nivel de motor de base de datos.
-- Ejecutar inmediatamente después de `prisma migrate deploy` al activar PostgreSQL.
-- La capa de aplicación establece en cada transacción:
--   SELECT set_config('app.current_tenant_id', $1, true);
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'TenantModule',
    'UserAccount',
    'AuthSession',
    'Invitation',
    'ExchangeRate',
    'DocumentSequence',
    'ApprovalRule',
    'ApprovalRequest',
    'AuditLedger',
    'OutboxEvent',
    'Branch',
    'CostCenter',
    'Warehouse',
    'BusinessPartner',
    'ItemMaster',
    'EmployeeProfile',
    'AttendanceLog',
    'LeaveRequest',
    'ObjectiveProject',
    'WorkSession',
    'OperationalTask',
    'TaskMessage',
    'DmsDocument',
    'PartnerSpace',
    'SpaceReservation',
    'RedemptionVoucher',
    'SpaceQualityPulse',
    'WalletAllocation',
    'WalletMovement',
    'StockBalance',
    'InventoryMovement',
    'FixedAsset',
    'PurchaseRequisition',
    'PurchaseOrder',
    'GoodsReceipt',
    'SalesQuote',
    'SalesOrder',
    'DeliveryNote',
    'ChartOfAccount',
    'FiscalPeriod',
    'JournalEntry',
    'CompanyAuthPolicy',
    'CompanyAccessInvite',
    'CompanyInviteRedemption',
    'ErpSession'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I ' ||
      'USING ("tenantId" = current_setting(''app.current_tenant_id'', true)) ' ||
      'WITH CHECK ("tenantId" = current_setting(''app.current_tenant_id'', true));',
      tbl
    );
  END LOOP;
END $$;

-- Tabla raíz Tenant: una sesión solo puede leer o modificar su propio Tenant.
ALTER TABLE "Tenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Tenant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_self_isolation_policy ON "Tenant";
CREATE POLICY tenant_self_isolation_policy ON "Tenant"
  USING ("id" = current_setting('app.current_tenant_id', true))
  WITH CHECK ("id" = current_setting('app.current_tenant_id', true));

-- Blindaje de inmutabilidad en AuditLedger (append-only a nivel SQL):
-- Impide UPDATE y DELETE sobre filas ya escritas en el libro de auditoría SHA-256.
CREATE OR REPLACE FUNCTION prevent_audit_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AuditLedger es estrictamente inmutable (append-only). Operación % rechazada.', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_ledger_immutable ON "AuditLedger";
CREATE TRIGGER trg_audit_ledger_immutable
  BEFORE UPDATE OR DELETE ON "AuditLedger"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_ledger_mutation();
