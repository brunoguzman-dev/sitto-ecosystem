// ============================================================================
// SITTO ERP — MÓDULO BI EJECUTIVO REAL & MÉTRICAS NORTH STAR
// Calcula en vivo desde la persistencia ACID las 3 métricas clave de Sitto
// (Usuarios activos · Demos confirmadas · Tasa de redención) + pulso ERP 360°.
// ============================================================================

import {
  AuditLedgerService,
  OutboxService,
  TenantModuleService,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
  type TenantRecord,
  type UserAccountRecord,
} from '@/erp/kernel';
import { OperationsService } from '@/modules/operations';
import { WorkspacesService } from '@/modules/workspaces';
import { InventoryService } from '@/modules/inventory';
import { AccountingService } from '@/modules/accounting';

export interface ExecutiveBiSnapshot {
  generatedAtUtc: string;
  tenantPlanTier: 'DEMO' | 'COMERCIAL';
  // 3 Métricas Clave del Lean Canvas REV 05
  northStar: {
    activeUsersCount: number;
    confirmedDemosCount: number;
    redemptionRatePct: number;
    issuedVouchersCount: number;
    redeemedVouchersCount: number;
  };
  // Pulso Ejecutivo ERP 360°
  erpPulse: {
    enabledModulesCount: number;
    totalModulesCount: number;
    activeProjectsCount: number;
    openSlaBreachesCount: number;
    inventoryValuationPyg: MinorUnitAmount;
    reorderAlertsCount: number;
    expectedReceivablesPyg: MinorUnitAmount;
    expectedPayablesPyg: MinorUnitAmount;
    ytdRevenuePyg: MinorUnitAmount;
    ytdNetIncomePyg: MinorUnitAmount;
  };
  // Gobernanza y Confiabilidad Criptográfica
  governance: {
    auditChainValid: boolean;
    auditEntriesCount: number;
    pendingOutboxEvents: number;
  };
}

export class ExecutiveBiService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly ops: OperationsService;
  private readonly workspaces: WorkspacesService;
  private readonly inventory: InventoryService;
  private readonly accounting: AccountingService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.ops = new OperationsService(driver);
    this.workspaces = new WorkspacesService(driver);
    this.inventory = new InventoryService(driver);
    this.accounting = new AccountingService(driver);
  }

  async getExecutiveDashboard(
    tenantId: TenantId,
    asOfDateIso: string = new Date().toISOString().slice(0, 10)
  ): Promise<ExecutiveBiSnapshot> {
    const year = asOfDateIso.slice(0, 4);
    const [
      tenant,
      allTenants,
      users,
      mods,
      opsSummary,
      wsAnalytics,
      invSummary,
      pnl,
      cashflow,
      auditCheck,
      pendingOutbox,
    ] = await Promise.all([
      this.driver.collection<TenantRecord>('tenants').findById(tenantId, tenantId),
      this.driver.collection<TenantRecord>('tenants').findAllUnscoped(),
      this.driver.collection<UserAccountRecord>('users').listByTenant(tenantId),
      this.modules.listModules(tenantId),
      this.ops.getSummary(tenantId),
      this.workspaces.getAnalytics(tenantId),
      this.inventory.getSummary(tenantId),
      this.accounting.getProfitAndLoss({
        tenantId,
        fromDateIso: `${year}-01-01`,
        toDateIso: asOfDateIso,
        currency: 'PYG',
      }),
      this.accounting.getAgingAndCashflow({
        tenantId,
        asOfDateIso,
        currency: 'PYG',
      }),
      this.audit.verifyChain(tenantId),
      this.outbox.listPending(tenantId),
    ]);

    const activeUsersCount = users.filter((u) => u.active).length;
    const confirmedDemosCount = allTenants.filter(
      (t) => t.planTier === 'DEMO' && t.status === 'ACTIVE'
    ).length;

    return {
      generatedAtUtc: new Date().toISOString(),
      tenantPlanTier: tenant?.planTier ?? 'DEMO',
      northStar: {
        activeUsersCount,
        confirmedDemosCount,
        redemptionRatePct: wsAnalytics.redemptionRatePct,
        issuedVouchersCount: wsAnalytics.issuedVouchers,
        redeemedVouchersCount: wsAnalytics.redeemedVouchers,
      },
      erpPulse: {
        enabledModulesCount: mods.filter((m) => m.enabled).length,
        totalModulesCount: mods.length,
        activeProjectsCount: opsSummary.activeProjects,
        openSlaBreachesCount: opsSummary.slaBreachesCount,
        inventoryValuationPyg: invSummary.totalValuationPyg,
        reorderAlertsCount: invSummary.reorderAlertsCount,
        expectedReceivablesPyg: cashflow.expectedInflowsMinor,
        expectedPayablesPyg: cashflow.expectedOutflowsMinor,
        ytdRevenuePyg: pnl.totalRevenueMinor,
        ytdNetIncomePyg: pnl.netIncomeMinor,
      },
      governance: {
        auditChainValid: auditCheck.valid,
        auditEntriesCount: auditCheck.verifiedCount,
        pendingOutboxEvents: pendingOutbox.length,
      },
    };
  }
}
