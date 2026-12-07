// ============================================================================
// SITTO ERP KERNEL — MOTOR DE APROBACIONES MULTINIVEL (WORKFLOW + SoD + AUDIT)
// Evalúa reglas de aprobación por monto, aplica RBAC+ABAC+SoD y audita en SHA-256.
// ============================================================================

import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import { generateSecureId } from '../crypto';
import { evaluateErpAuthorization, validateSegregationOfDuties } from '../security';
import type {
  ErpActorContext,
  ErpDocumentType,
  ErpModuleKey,
  ErpRoleDefinition,
  MinorUnitAmount,
  TenantId,
  UserId,
} from '../types';
import { AuditLedgerService } from './audit-ledger.service';
import { OutboxService } from './outbox.service';

export interface ApprovalRuleRecord extends VersionedTenantEntity {
  moduleKey: ErpModuleKey;
  docType: ErpDocumentType;
  minAmountPyg: MinorUnitAmount;
  maxAmountPyg: MinorUnitAmount | null;
  requiredRoleCode: ErpRoleDefinition['code'];
  enforceSod: boolean;
  sodThresholdPyg: MinorUnitAmount;
  active: boolean;
}

export interface ApprovalRequestRecord extends VersionedTenantEntity {
  moduleKey: ErpModuleKey;
  docType: ErpDocumentType;
  resourceName: string;
  documentId: string;
  documentNumber: string;
  requesterUserId: UserId;
  branchId?: string;
  teamId?: string;
  amountPyg: MinorUnitAmount;
  requiredRoleCode: ErpRoleDefinition['code'];
  enforceSod: boolean;
  sodThresholdPyg: MinorUnitAmount;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  decidedByUserId: UserId | null;
  decisionNote: string | null;
  decidedAtUtc: string | null;
}

export class ApprovalWorkflowService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
  }

  async configureRule(params: {
    actor: ErpActorContext;
    moduleKey: ErpModuleKey;
    docType: ErpDocumentType;
    minAmountPyg: MinorUnitAmount;
    maxAmountPyg?: MinorUnitAmount | null;
    requiredRoleCode: ErpRoleDefinition['code'];
    enforceSod?: boolean;
    sodThresholdPyg?: MinorUnitAmount;
  }): Promise<ApprovalRuleRecord> {
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'CORE_ORG',
      resource: 'approval_rule',
      action: 'admin',
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para configurar reglas de aprobación.');
    }

    const col = this.driver.collection<ApprovalRuleRecord>('approval_rules');
    const nowUtc = new Date().toISOString();
    const rule: ApprovalRuleRecord = {
      id: generateSecureId('apr_rule'),
      tenantId: params.actor.tenantId,
      moduleKey: params.moduleKey,
      docType: params.docType,
      minAmountPyg: params.minAmountPyg,
      maxAmountPyg: params.maxAmountPyg ?? null,
      requiredRoleCode: params.requiredRoleCode,
      enforceSod: params.enforceSod ?? true,
      sodThresholdPyg: params.sodThresholdPyg ?? 1_000_000,
      active: true,
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    };

    return this.driver.runInTransaction(async () => {
      const saved = await col.insert(rule);
      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'APPROVAL_RULE',
        entityId: saved.id,
        action: 'CONFIGURE_APPROVAL_RULE',
        after: saved,
      });
      return saved;
    });
  }

  async submitForApproval(params: {
    actor: ErpActorContext;
    moduleKey: ErpModuleKey;
    docType: ErpDocumentType;
    resourceName: string;
    documentId: string;
    documentNumber: string;
    amountPyg: MinorUnitAmount;
    branchId?: string;
    teamId?: string;
    defaultRequiredRoleCode?: ErpRoleDefinition['code'];
    defaultSodThresholdPyg?: MinorUnitAmount;
  }): Promise<ApprovalRequestRecord> {
    const rulesCol = this.driver.collection<ApprovalRuleRecord>('approval_rules');
    const reqCol = this.driver.collection<ApprovalRequestRecord>('approval_requests');

    const matchingRules = (await rulesCol.listByTenant(params.actor.tenantId))
      .filter(
        (r) =>
          r.active &&
          r.moduleKey === params.moduleKey &&
          r.docType === params.docType &&
          params.amountPyg >= r.minAmountPyg &&
          (r.maxAmountPyg === null || params.amountPyg <= r.maxAmountPyg)
      )
      .sort((a, b) => b.minAmountPyg - a.minAmountPyg);

    const selectedRule = matchingRules[0];
    const requiredRoleCode =
      selectedRule?.requiredRoleCode ?? params.defaultRequiredRoleCode ?? 'ERP_ADMIN';
    const enforceSod = selectedRule?.enforceSod ?? true;
    const sodThresholdPyg =
      selectedRule?.sodThresholdPyg ?? params.defaultSodThresholdPyg ?? 1_000_000;
    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const request = await reqCol.insert({
        id: generateSecureId('apr_req'),
        tenantId: params.actor.tenantId,
        moduleKey: params.moduleKey,
        docType: params.docType,
        resourceName: params.resourceName,
        documentId: params.documentId,
        documentNumber: params.documentNumber,
        requesterUserId: params.actor.userId,
        branchId: params.branchId,
        teamId: params.teamId,
        amountPyg: params.amountPyg,
        requiredRoleCode,
        enforceSod,
        sodThresholdPyg,
        status: 'PENDING',
        decidedByUserId: null,
        decisionNote: null,
        decidedAtUtc: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: params.moduleKey,
        entityType: 'APPROVAL_REQUEST',
        entityId: request.id,
        action: 'SUBMIT_APPROVAL',
        after: request,
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'APPROVAL_REQUEST',
        aggregateId: request.id,
        eventType: 'erp.approval.submitted',
        payload: {
          requestId: request.id,
          documentNumber: request.documentNumber,
          amountPyg: request.amountPyg,
          requiredRoleCode: request.requiredRoleCode,
        },
      });

      return request;
    });
  }

  async decide(params: {
    actor: ErpActorContext;
    requestId: string;
    decision: 'APPROVED' | 'REJECTED';
    note?: string;
    allowSingleOwnerException?: boolean;
  }): Promise<ApprovalRequestRecord> {
    const reqCol = this.driver.collection<ApprovalRequestRecord>('approval_requests');
    const existing = await reqCol.findById(params.actor.tenantId, params.requestId);
    if (!existing) {
      throw new Error('Solicitud de aprobación no encontrada en tu empresa.');
    }
    if (existing.status !== 'PENDING') {
      throw new Error(`La solicitud ${existing.documentNumber} ya fue resuelta (${existing.status}).`);
    }

    // 1. Verificar autorización RBAC + ABAC (incluyendo límite monetario)
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: existing.tenantId,
      module: existing.moduleKey,
      resource: existing.resourceName,
      action: 'approve',
      amountPyg: existing.amountPyg,
      targetBranchId: existing.branchId,
      targetTeamId: existing.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'No tenés autorización para aprobar este documento.');
    }

    // 2. Verificar rol mínimo requerido (jerarquía: SUPER_ADMIN > ERP_ADMIN > FINANCE_CONTROLLER > TEAM_LEADER)
    const isFinancialModule =
      existing.moduleKey === 'PURCHASING_P2P' ||
      existing.moduleKey === 'SALES_CRM_O2C' ||
      existing.moduleKey === 'SITTO_WALLET_INTERNAL' ||
      existing.moduleKey === 'ACCOUNTING_INTERNAL';
    const hasRequiredRole =
      params.actor.roleCodes.includes(existing.requiredRoleCode) ||
      params.actor.roleCodes.includes('ERP_ADMIN') ||
      params.actor.roleCodes.includes('SUPER_ADMIN') ||
      (isFinancialModule &&
        existing.requiredRoleCode === 'TEAM_LEADER' &&
        params.actor.roleCodes.includes('FINANCE_CONTROLLER'));
    if (!hasRequiredRole) {
      throw new Error(
        `Esta solicitud requiere aprobación de rol '${existing.requiredRoleCode}'.`
      );
    }

    // 3. Aplicar Segregación de Funciones (SoD) cuando se aprueba
    if (params.decision === 'APPROVED' && existing.enforceSod) {
      const sod = validateSegregationOfDuties({
        creatorUserId: existing.requesterUserId,
        approverUserId: params.actor.userId,
        amountPyg: existing.amountPyg,
        sodThresholdPyg: existing.sodThresholdPyg,
        allowSingleOwnerException: params.allowSingleOwnerException,
      });
      if (!sod.allowed) {
        throw new Error(sod.reason);
      }
    }

    const nowUtc = new Date().toISOString();

    return this.driver.runInTransaction(async () => {
      const updated = await reqCol.updateWithVersion(
        {
          ...existing,
          status: params.decision,
          decidedByUserId: params.actor.userId,
          decisionNote: params.note?.trim() || null,
          decidedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      await this.audit.record({
        tenantId: existing.tenantId,
        actorUserId: params.actor.userId,
        module: existing.moduleKey,
        entityType: 'APPROVAL_REQUEST',
        entityId: updated.id,
        action: params.decision === 'APPROVED' ? 'APPROVE_DOCUMENT' : 'REJECT_DOCUMENT',
        before: existing,
        after: updated,
      });

      await this.outbox.enqueue({
        tenantId: existing.tenantId,
        aggregateType: 'APPROVAL_REQUEST',
        aggregateId: updated.id,
        eventType:
          params.decision === 'APPROVED'
            ? 'erp.approval.approved'
            : 'erp.approval.rejected',
        payload: {
          requestId: updated.id,
          documentId: updated.documentId,
          documentNumber: updated.documentNumber,
          decidedByUserId: params.actor.userId,
        },
      });

      return updated;
    });
  }

  async listPendingByTenant(tenantId: TenantId): Promise<ApprovalRequestRecord[]> {
    const reqCol = this.driver.collection<ApprovalRequestRecord>('approval_requests');
    const all = await reqCol.listByTenant(tenantId);
    return all.filter((r) => r.status === 'PENDING');
  }
}
