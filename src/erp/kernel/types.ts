// ============================================================================
// SITTO ERP KERNEL — CONTRATOS EMPRESARIALES BASE (ESTÁNDAR SAP B1 → S/4HANA)
// Restricción V1: Cero emisión fiscal/tributaria (SIFEN/RUC) y cero pasarelas
// bancarias. Precisión monetaria entera, multi-tenant estricto y auditoría SHA-256.
// ============================================================================

export type TenantId = string;
export type UserId = string;
export type BranchId = string;
export type CostCenterId = string;
export type WarehouseId = string;
export type BusinessPartnerId = string;
export type ItemId = string;
export type IsoTimestampUtc = string;

/**
 * Monedas soportadas en Paraguay (Guaraníes base entero sin decimales + USD en centavos).
 */
export type CurrencyCode = 'PYG' | 'USD';

/**
 * Monto monetario exacto en unidad mínima entera:
 * - PYG: 1 unidad = Gs. 1 (0 decimales)
 * - USD: 1 unidad = USD 0.01 (2 decimales / centavos)
 * Nunca usar floats para saldos contables ni presupuestarios.
 */
export type MinorUnitAmount = number;

export interface MoneyValue {
  amountMinor: MinorUnitAmount;
  currency: CurrencyCode;
}

export interface ExchangeRateRecord {
  id: string;
  tenantId: TenantId;
  fromCurrency: CurrencyCode;
  toCurrency: CurrencyCode;
  /** Tipo de cambio expresado como unidades de moneda destino por 1 unidad mayor de origen (ej. 1 USD = 6240 PYG). */
  rate: number;
  effectiveDateIso: string; // YYYY-MM-DD
  source: 'BCP_REF' | 'MANUAL_TREASURY';
  createdAtUtc: IsoTimestampUtc;
}

/**
 * Módulos ERP activables progresivamente por empresa (Tenant Feature Flags).
 * Permite a una MiPyME comenzar simple y habilitar módulos ERP avanzados sin migrar.
 */
export type ErpModuleKey =
  | 'CORE_ORG'              // Estructura, sucursales, MDM terceros/ítems y seguridad
  | 'HR_OPERATIONS'         // Legajos, asistencia, ausencias/vacaciones y modalidad L–V
  | 'PROJECTS_TASKS'        // Proyectos, objetivos/OKRs, sesiones, Kanban WIP=1, chats y DMS
  | 'SITTO_WORKSPACES'      // Catálogo de espacios aliados y motor de redención QR/PIN
  | 'SITTO_WALLET_INTERNAL' // Billetera interna de presupuestos, topes y beneficios (sin pasarela)
  | 'INVENTORY_LOGISTICS'   // Multi-almacén, Kardex valorizado CPP y activos en custodia
  | 'PURCHASING_P2P'        // Solicitud → Aprobación SoD → OC → Recepción → 3-Way Match
  | 'SALES_CRM_O2C'         // Pipeline CRM → Cotización → Pedido ATP → Despacho → Liquidación
  | 'ACCOUNTING_INTERNAL'   // Diario Universal ACDOCA (Debe=Haber), Plan de Cuentas y Cierre Período
  | 'ANALYTICS_BI';         // BI ejecutivo y métricas North Star

export interface TenantModuleConfig {
  moduleKey: ErpModuleKey;
  enabled: boolean;
  enabledAtUtc?: IsoTimestampUtc;
  enabledByUserId?: UserId;
}

/**
 * Máquina de estados documental formal (estilo SAP).
 * Ningún documento contabilizado/cerrado puede borrarse físicamente; solo anularse (VOIDED).
 */
export type DocumentLifecycleStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PARTIAL'
  | 'POSTED'
  | 'CLOSED'
  | 'VOIDED';

export type ErpDocumentType =
  | 'BP'    // Socio de Negocio Unificado (Business Partner)
  | 'LEAVE' // Solicitud de Ausencia / Vacaciones (RR. HH.)
  | 'PRJ'   // Proyecto / Objetivo Estratégico (OKR)
  | 'TSK'   // Tarea Operativa Kanban
  | 'PR'    // Solicitud de Compra (Purchase Requisition)
  | 'PO'    // Orden de Compra (Purchase Order)
  | 'GRN'   // Recepción de Mercadería / Servicio (Goods Receipt Note)
  | 'QT'    // Cotización Comercial (Sales Quote)
  | 'SO'    // Pedido de Venta (Sales Order)
  | 'DN'    // Orden de Entrega / Despacho (Delivery Note)
  | 'INV_MOV' // Movimiento de Inventario / Transferencia
  | 'JE'    // Asiento de Diario Universal (Journal Entry - ACDOCA)
  | 'RSV'   // Reserva y Voucher de Redención en Espacio Aliado
  | 'WAL';  // Asignación / Movimiento de Billetera Interna

/**
 * Permisos granulares RBAC + ABAC (`modulo:recurso:accion`).
 */
export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'approve'
  | 'post'
  | 'void'
  | 'export'
  | 'admin';

export interface ErpPermissionGrant {
  module: ErpModuleKey;
  resource: string; // ej. 'purchase_order', 'journal_entry', 'hr_salary', '*'
  actions: PermissionAction[];
  /** Límite monetario en PYG para aprobaciones (ABAC). Undefined = sin límite. */
  maxApprovalAmountPyg?: MinorUnitAmount;
  /** Alcance organizacional permitido. */
  scope: 'TENANT' | 'BRANCH' | 'TEAM' | 'SELF';
}

export interface ErpRoleDefinition {
  id: string;
  code:
    | 'SUPER_ADMIN'
    | 'ERP_ADMIN'
    | 'FINANCE_CONTROLLER'
    | 'TEAM_LEADER'
    | 'OPERATIONS_BUYER'
    | 'SALES_EXEC'
    | 'WAREHOUSE_OP'
    | 'COLLABORATOR'
    | 'PARTNER_HOST'
    | 'AUDITOR_READONLY';
  name: string;
  grants: ErpPermissionGrant[];
}

export interface ErpActorContext {
  tenantId: TenantId;
  userId: UserId;
  roleCodes: ErpRoleDefinition['code'][];
  grants: ErpPermissionGrant[];
  branchIds: BranchId[];
  teamIds: string[];
  /** Campo opcional para trazabilidad en Audit Trail */
  sessionId?: string;
}

/**
 * Línea del Diario Universal de Partida Doble (estilo SAP S/4HANA ACDOCA).
 */
export interface UniversalJournalLineInput {
  accountCode: string;
  costCenterId?: CostCenterId;
  branchId?: BranchId;
  partnerId?: BusinessPartnerId;
  projectId?: string;
  debitMinor: MinorUnitAmount;
  creditMinor: MinorUnitAmount;
  currency: CurrencyCode;
  memo?: string;
}

/**
 * Registro inmutable de auditoría encadenado SHA-256 (ISO 27001 / SOX Ready).
 */
export interface ErpAuditTrailEntry {
  id: string;
  sequence: number;
  tenantId: TenantId;
  actorUserId: UserId;
  module: ErpModuleKey;
  entityType: string;
  entityId: string;
  action: string;
  occurredAtUtc: IsoTimestampUtc;
  idempotencyKey?: string;
  beforeSnapshotJson: string | null;
  afterSnapshotJson: string | null;
  prevHashSha256: string;
  hashSha256: string;
}

/**
 * Evento de integración asíncrona bajo Transactional Outbox Pattern.
 */
export interface ErpOutboxEvent {
  id: string;
  tenantId: TenantId;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payloadJson: string;
  status: 'PENDING' | 'DISPATCHED' | 'FAILED';
  attempts: number;
  createdAtUtc: IsoTimestampUtc;
  dispatchedAtUtc?: IsoTimestampUtc;
}
