// ============================================================================
// SITTO ERP — PUERTO DE PERSISTENCIA HEXAGONAL (ZERO-SEED PRODUCTION CONTRACT)
// Permite operar en producción web mediante IndexedDB hoy (sin servidor DB)
// y migrar a PostgreSQL 16 + Prisma mañana cambiando únicamente el driver.
// ============================================================================

import type { TenantId } from '../kernel/types';

export const ERP_TABLE_NAMES = [
  // Kernel & Seguridad (Sprint 1)
  'tenants',
  'tenant_modules',
  'users',
  'auth_sessions',
  'invitations',
  'exchange_rates',
  'document_sequences',
  'approval_rules',
  'approval_requests',
  'audit_ledger',
  'outbox_events',
  // MDM & RR. HH. (Sprint 2)
  'branches',
  'cost_centers',
  'warehouses',
  'business_partners',
  'items',
  'teams',
  'memberships',
  'employee_profiles',
  'attendance_logs',
  'leave_requests',
  // Operaciones & +Sitto (Sprints 3–4)
  'objectives',
  'work_sessions',
  'tasks',
  'task_messages',
  'documents',
  'partner_spaces',
  'space_reservations',
  'redemption_vouchers',
  'space_quality_pulses',
  'cafe_benefit_visits',
  'workspace_seat_plans',
  'wallet_allocations',
  'wallet_movements',
  // ERP de Mercado (Sprints 5–7)
  'stock_balances',
  'inventory_movements',
  'fixed_assets',
  'purchase_requisitions',
  'purchase_orders',
  'goods_receipts',
  'sales_quotes',
  'sales_orders',
  'delivery_notes',
  'chart_of_accounts',
  'fiscal_periods',
  'journal_entries',
  // Sprint 2: Administración, Finanzas Avanzadas, Activos NIC 16 y Bancos/Tesorería (Módulos 01, 02, 07)
  'company_settings',
  'posting_periods',
  'document_series_config',
  'alert_rules',
  'approval_substitutes',
  'journal_voucher_batches',
  'recurring_postings',
  'cost_distribution_rules',
  'account_budgets',
  'fixed_assets_nic16',
  'house_bank_accounts',
  'bank_payments',
  'bank_checks',
  'bank_statements',
  // Sprint 3: CRM (03), Ventas A/R (04), Compras A/P & Landed Costs (05), Socios 360° (06)
  'crm_opportunities',
  'crm_activities',
  'crm_campaigns',
  'bp_blanket_agreements',
  'bp_reconciliations',
  'bp_dunning_runs',
  'ar_documents',
  'ap_documents',
  'landed_costs',
  'price_lists_catalog',
  // Sprint 4: WMS (08), RRHH Ampliado & Nómina (13), Proyectos WBS/NIIF 15 (14), BI Consultas (15)
  'wms_bin_locations',
  'wms_bin_balances',
  'wms_batch_serials',
  'wms_transfer_requests',
  'wms_stock_counts',
  'wms_pick_lists',
  'hr_timesheets',
  'hr_payroll_batches',
  'wbs_projects',
  'bi_saved_queries',
  // Sprint 5: Recursos (09), Producción (10), MRP (11), Servicio SLA (12), Integraciones/SIFEN (16)
  'production_resources',
  'resource_capacities',
  'production_boms',
  'production_orders',
  'mrp_scenarios',
  'mrp_recommendations',
  'service_equipment_cards',
  'service_contracts',
  'service_calls',
  'integration_webhooks',
  // Sprint 6 & 7: Localización Fiscal Paraguay SIFEN / DNIT + Idempotencia Enterprise
  'fiscal_authorizations',
  'electronic_documents',
  'edocument_events',
  'idempotency_keys',
  // Documento 18: Sitto ERP Auth Gate & Tenant Access (Sitto ID integration)
  'company_auth_policies',
  'company_access_invites',
  'company_invite_redemptions',
  'erp_sessions',
] as const;

export type ErpTableName = (typeof ERP_TABLE_NAMES)[number];

export interface VersionedTenantEntity {
  id: string;
  tenantId: TenantId;
  version: number;
  createdAtUtc: string;
  updatedAtUtc: string;
  deletedAtUtc: string | null;
}

export class OptimisticLockError extends Error {
  constructor(
    public readonly table: ErpTableName,
    public readonly id: string,
    public readonly expectedVersion: number,
    public readonly actualVersion: number
  ) {
    super(
      `Conflicto de concurrencia en ${table}#${id}: versión esperada ${expectedVersion}, actual ${actualVersion}.`
    );
    this.name = 'OptimisticLockError';
  }
}

export interface ErpCollectionPort<T extends VersionedTenantEntity> {
  findById(tenantId: TenantId, id: string): Promise<T | null>;
  listByTenant(
    tenantId: TenantId,
    options?: { includeDeleted?: boolean; limit?: number; offset?: number }
  ): Promise<T[]>;
  /**
   * Consulta global estrictamente reservada al Kernel de Identidad (ej. buscar
   * cuenta por email/@usuario antes de resolver el tenant).
   */
  findAllUnscoped(predicate?: (item: T) => boolean): Promise<T[]>;
  insert(entity: T): Promise<T>;
  /**
   * Actualización con Optimistic Locking: exige que `expectedVersion` coincida
   * con la versión persistida para impedir sobrescrituras concurrentes.
   */
  updateWithVersion(entity: T, expectedVersion: number): Promise<T>;
  /** Soft delete auditable (nunca borrado físico de registros de negocio). */
  softDelete(tenantId: TenantId, id: string, deletedAtUtc: string): Promise<boolean>;
}

export interface ErpPersistenceDriver {
  readonly driverName: 'INDEXED_DB_WEB' | 'POSTGRES_PRISMA' | 'IN_MEMORY_TEST';
  /** Inicializa el motor en estado limpio (cero datos ficticios precargados). */
  initialize(): Promise<void>;
  /** Obtiene un repositorio tipado sobre una tabla ERP. */
  collection<T extends VersionedTenantEntity>(table: ErpTableName): ErpCollectionPort<T>;
  /** Ejecuta un bloque de negocio en transacción ACID con rollback en caso de error. */
  runInTransaction<TResult>(work: () => Promise<TResult>): Promise<TResult>;
  /** Diagnóstico operativo para monitoreo de salud (/api/v1/health). */
  healthCheck(): Promise<{
    healthy: boolean;
    driver: ErpPersistenceDriver['driverName'];
    latencyMs: number;
    tablesCount: number;
  }>;
}
