// ============================================================================
// SITTO ERP KERNEL — CLASE BASE Y HELPERS DE DOMINIO REUTILIZABLES (DRY)
// Centraliza inicialización de servicios del Kernel, autorización RBAC+ABAC
// por módulo y generación de códigos correlativos únicos (Smart Auto-Codes).
// ============================================================================

import type { ErpPersistenceDriver } from '../persistence/driver';
import type {
  ErpActorContext,
  ErpModuleKey,
  PermissionAction,
} from './types';
import { evaluateErpAuthorization } from './security';
import { ApprovalWorkflowService } from './services/approval-workflow.service';
import { AuditLedgerService } from './services/audit-ledger.service';
import { OutboxService } from './services/outbox.service';
import { DocumentSequenceService } from './services/sequence.service';
import { TenantModuleService } from './services/tenant-modules.service';

/**
 * Normaliza un código proporcionado por el usuario o genera automáticamente un código
 * correlativo único (`PREFIJO-01`, `PREFIJO-001`, etc.) evitando duplicados.
 */
export function resolveCorrelativeCode(
  existingCodes: readonly string[],
  rawCode: string | undefined,
  prefix: string,
  padLength = 2,
  label = 'El código'
): string {
  const trimmed = rawCode?.trim();
  if (trimmed) {
    const normalized = trimmed
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    if (normalized.length < 2) {
      throw new Error(`${label} debe tener al menos 2 caracteres alfanuméricos.`);
    }
    return normalized;
  }

  let seq = existingCodes.length + 1;
  let candidate = `${prefix}-${String(seq).padStart(padLength, '0')}`;
  while (existingCodes.includes(candidate)) {
    seq += 1;
    candidate = `${prefix}-${String(seq).padStart(padLength, '0')}`;
  }
  return candidate;
}

/**
 * Clase base opcional para servicios de dominio ERP que comparten los servicios
 * transversales del Kernel (Audit Ledger SHA-256, Document Sequences, Outbox, Workflows, Feature Flags).
 */
export abstract class ErpDomainServiceBase {
  protected readonly audit: AuditLedgerService;
  protected readonly sequences: DocumentSequenceService;
  protected readonly outbox: OutboxService;
  protected readonly workflows: ApprovalWorkflowService;
  protected readonly modules: TenantModuleService;

  constructor(protected readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.sequences = new DocumentSequenceService(driver);
    this.outbox = new OutboxService(driver);
    this.workflows = new ApprovalWorkflowService(driver);
    this.modules = new TenantModuleService(driver);
  }

  protected async assertModulePermission(params: {
    actor: ErpActorContext;
    module: ErpModuleKey;
    resource: string;
    action: PermissionAction;
    targetBranchId?: string;
    requireModuleEnabled?: boolean;
  }): Promise<void> {
    if (params.requireModuleEnabled !== false) {
      await this.modules.assertModuleEnabled(params.actor.tenantId, params.module);
    }
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: params.module,
      resource: params.resource,
      action: params.action,
      targetBranchId: params.targetBranchId,
    });
    if (!auth.allowed) {
      throw new Error(
        auth.reason ?? `Sin autorización en ${params.module} (${params.resource}:${params.action}).`
      );
    }
  }
}
