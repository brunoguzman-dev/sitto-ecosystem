// ============================================================================
// SITTO ERP KERNEL — CONTENEDOR DE SERVICIOS TRANSVERSALES (DI CONTAINER)
// ============================================================================

import type { ErpPersistenceDriver } from '../persistence/driver';
import { getErpPersistenceDriver } from '../persistence/runtime';
import { IdempotencyService } from './core-engines/odata-rfc7807';
import { ApprovalWorkflowService } from './services/approval-workflow.service';
import { AuditLedgerService } from './services/audit-ledger.service';
import { AuthKernelService } from './services/auth-kernel.service';
import { ExchangeRateService } from './services/exchange-rate.service';
import { OutboxService } from './services/outbox.service';
import { DocumentSequenceService } from './services/sequence.service';
import { TenantModuleService } from './services/tenant-modules.service';

export interface SittoErpKernel {
  readonly driver: ErpPersistenceDriver;
  readonly auth: AuthKernelService;
  readonly modules: TenantModuleService;
  readonly audit: AuditLedgerService;
  readonly sequences: DocumentSequenceService;
  readonly approvals: ApprovalWorkflowService;
  readonly exchangeRates: ExchangeRateService;
  readonly outbox: OutboxService;
  readonly idempotency: IdempotencyService;
}

export function createSittoErpKernel(
  driver: ErpPersistenceDriver = getErpPersistenceDriver()
): SittoErpKernel {
  return {
    driver,
    auth: new AuthKernelService(driver),
    modules: new TenantModuleService(driver),
    audit: new AuditLedgerService(driver),
    sequences: new DocumentSequenceService(driver),
    approvals: new ApprovalWorkflowService(driver),
    exchangeRates: new ExchangeRateService(driver),
    outbox: new OutboxService(driver),
    idempotency: new IdempotencyService(driver),
  };
}
