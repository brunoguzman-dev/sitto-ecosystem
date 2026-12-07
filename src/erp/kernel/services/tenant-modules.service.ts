// ============================================================================
// SITTO ERP KERNEL — SERVICIO DE ACTIVACIÓN MODULAR POR EMPRESA (FEATURE FLAGS)
// Permite encender y apagar módulos ERP progresivamente respetando dependencias,
// RBAC estricto, Optimistic Locking, Audit Ledger SHA-256 y Outbox Events.
// ============================================================================

import type { ErpPersistenceDriver } from '../../persistence/driver';
import {
  ERP_MODULE_CATALOG,
  createDefaultTenantModules,
  validateTenantModuleToggle,
  type ErpModuleDescriptor,
} from '../feature-flags';
import { evaluateErpAuthorization } from '../security';
import type {
  ErpActorContext,
  ErpModuleKey,
  TenantId,
  TenantModuleConfig,
} from '../types';
import { AuditLedgerService } from './audit-ledger.service';
import type { PersistedTenantModuleRecord } from './auth-kernel.service';
import { OutboxService } from './outbox.service';

export interface TenantModuleStatusView extends ErpModuleDescriptor {
  enabled: boolean;
  enabledAtUtc?: string;
  enabledByUserId?: string;
  version: number;
}

export class TenantModuleService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
  }

  /**
   * Garantiza de forma idempotente que la empresa cuente con el set completo de
   * feature flags (útil para tenants creados antes de añadir nuevos módulos).
   */
  async ensureInitialized(tenantId: TenantId): Promise<PersistedTenantModuleRecord[]> {
    const col = this.driver.collection<PersistedTenantModuleRecord>('tenant_modules');
    const existing = await col.listByTenant(tenantId);
    const existingMap = new Map(existing.map((m) => [m.moduleKey, m]));
    const nowUtc = new Date().toISOString();
    const defaults = createDefaultTenantModules(nowUtc);

    const missing = defaults.filter((d) => !existingMap.has(d.moduleKey));
    if (missing.length === 0) return existing;

    return this.driver.runInTransaction(async () => {
      const created: PersistedTenantModuleRecord[] = [];
      for (const mod of missing) {
        const rec = await col.insert({
          id: `mod_${tenantId}_${mod.moduleKey}`,
          tenantId,
          ...mod,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });
        created.push(rec);
      }
      return [...existing, ...created];
    });
  }

  async listModules(tenantId: TenantId): Promise<TenantModuleStatusView[]> {
    const records = await this.ensureInitialized(tenantId);
    const byKey = new Map(records.map((r) => [r.moduleKey, r]));

    return (Object.values(ERP_MODULE_CATALOG) as ErpModuleDescriptor[]).map((desc) => {
      const rec = byKey.get(desc.key);
      return {
        ...desc,
        enabled: rec?.enabled ?? desc.enabledByDefaultOnSignup,
        enabledAtUtc: rec?.enabledAtUtc,
        enabledByUserId: rec?.enabledByUserId,
        version: rec?.version ?? 1,
      };
    });
  }

  async isModuleEnabled(tenantId: TenantId, moduleKey: ErpModuleKey): Promise<boolean> {
    const records = await this.ensureInitialized(tenantId);
    const found = records.find((r) => r.moduleKey === moduleKey);
    return found ? found.enabled : ERP_MODULE_CATALOG[moduleKey].enabledByDefaultOnSignup;
  }

  async assertModuleEnabled(tenantId: TenantId, moduleKey: ErpModuleKey): Promise<void> {
    const enabled = await this.isModuleEnabled(tenantId, moduleKey);
    if (!enabled) {
      const title = ERP_MODULE_CATALOG[moduleKey].title;
      throw new Error(
        `El módulo '${title}' (${moduleKey}) está desactivado para tu empresa. Activálo desde Configuración Modular ERP.`
      );
    }
  }

  async toggleModule(params: {
    actor: ErpActorContext;
    moduleKey: ErpModuleKey;
    enabled: boolean;
  }): Promise<TenantModuleStatusView> {
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'CORE_ORG',
      resource: 'tenant_module',
      action: 'admin',
    });
    if (!auth.allowed) {
      throw new Error(
        auth.reason ?? 'Solo ERP_ADMIN o SUPER_ADMIN puede activar o desactivar módulos ERP.'
      );
    }

    const records = await this.ensureInitialized(params.actor.tenantId);
    const currentConfigs: TenantModuleConfig[] = records.map((r) => ({
      moduleKey: r.moduleKey,
      enabled: r.enabled,
      enabledAtUtc: r.enabledAtUtc,
      enabledByUserId: r.enabledByUserId,
    }));

    const target = records.find((r) => r.moduleKey === params.moduleKey);
    if (!target) {
      throw new Error(`Módulo ERP no encontrado: ${params.moduleKey}.`);
    }

    if (target.enabled === params.enabled) {
      return {
        ...ERP_MODULE_CATALOG[params.moduleKey],
        enabled: target.enabled,
        enabledAtUtc: target.enabledAtUtc,
        enabledByUserId: target.enabledByUserId,
        version: target.version,
      };
    }

    const check = validateTenantModuleToggle(
      currentConfigs,
      params.moduleKey,
      params.enabled
    );
    if (!check.ok) {
      throw new Error(check.error);
    }

    const col = this.driver.collection<PersistedTenantModuleRecord>('tenant_modules');
    const nowUtc = new Date().toISOString();

    const updated = await this.driver.runInTransaction(async () => {
      const saved = await col.updateWithVersion(
        {
          ...target,
          enabled: params.enabled,
          enabledAtUtc: params.enabled ? nowUtc : target.enabledAtUtc,
          enabledByUserId: params.actor.userId,
          updatedAtUtc: nowUtc,
        },
        target.version
      );

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'TENANT_MODULE',
        entityId: saved.id,
        action: params.enabled ? 'ENABLE_ERP_MODULE' : 'DISABLE_ERP_MODULE',
        before: { moduleKey: target.moduleKey, enabled: target.enabled },
        after: { moduleKey: saved.moduleKey, enabled: saved.enabled },
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'TENANT_MODULE',
        aggregateId: saved.id,
        eventType: 'erp.tenant.module_toggled',
        payload: {
          moduleKey: saved.moduleKey,
          enabled: saved.enabled,
          actorUserId: params.actor.userId,
        },
      });

      return saved;
    });

    return {
      ...ERP_MODULE_CATALOG[params.moduleKey],
      enabled: updated.enabled,
      enabledAtUtc: updated.enabledAtUtc,
      enabledByUserId: updated.enabledByUserId,
      version: updated.version,
    };
  }
}
