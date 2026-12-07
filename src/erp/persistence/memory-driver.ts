// ============================================================================
// SITTO ERP — DRIVER TRANSACCIONAL EN MEMORIA (ACID + OPTIMISTIC LOCK + ROLLBACK)
// Arranque 100% limpio (cero datos ficticios). Usado en SSR y suite de pruebas.
// ============================================================================

import type { TenantId } from '../kernel/types';
import {
  ERP_TABLE_NAMES,
  OptimisticLockError,
  type ErpCollectionPort,
  type ErpPersistenceDriver,
  type ErpTableName,
  type VersionedTenantEntity,
} from './driver';

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class InMemoryErpDriver implements ErpPersistenceDriver {
  readonly driverName = 'IN_MEMORY_TEST' as const;
  private tables: Map<ErpTableName, Map<string, VersionedTenantEntity>> = new Map();
  private initialized = false;
  private txDepth = 0;

  constructor() {
    for (const name of ERP_TABLE_NAMES) {
      this.tables.set(name, new Map());
    }
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    for (const name of ERP_TABLE_NAMES) {
      if (!this.tables.has(name)) {
        this.tables.set(name, new Map());
      }
    }
    this.initialized = true;
  }

  private getTable(name: ErpTableName): Map<string, VersionedTenantEntity> {
    let table = this.tables.get(name);
    if (!table) {
      table = new Map();
      this.tables.set(name, table);
    }
    return table;
  }

  private snapshotAll(): Map<ErpTableName, Map<string, VersionedTenantEntity>> {
    const snap = new Map<ErpTableName, Map<string, VersionedTenantEntity>>();
    for (const [name, map] of Array.from(this.tables.entries())) {
      snap.set(name, new Map(map));
    }
    return snap;
  }

  async runInTransaction<TResult>(work: () => Promise<TResult>): Promise<TResult> {
    await this.initialize();
    const isOuter = this.txDepth === 0;
    const backup = isOuter ? this.snapshotAll() : null;
    this.txDepth += 1;
    try {
      return await work();
    } catch (err) {
      if (isOuter && backup) {
        this.tables = backup;
      }
      throw err;
    } finally {
      this.txDepth -= 1;
    }
  }

  collection<T extends VersionedTenantEntity>(table: ErpTableName): ErpCollectionPort<T> {
    const getMap = () => this.getTable(table);
    return {
      findById: async (tenantId: TenantId, id: string): Promise<T | null> => {
        const found = getMap().get(id);
        if (!found || found.tenantId !== tenantId || found.deletedAtUtc !== null) {
          return null;
        }
        return cloneRecord(found) as T;
      },

      listByTenant: async (
        tenantId: TenantId,
        options?: { includeDeleted?: boolean; limit?: number; offset?: number }
      ): Promise<T[]> => {
        const includeDeleted = options?.includeDeleted ?? false;
        const rows: T[] = [];
        for (const item of Array.from(getMap().values())) {
          if (item.tenantId !== tenantId) continue;
          if (!includeDeleted && item.deletedAtUtc !== null) continue;
          rows.push(cloneRecord(item) as T);
        }
        const offset = options?.offset ?? 0;
        const limit = options?.limit;
        return typeof limit === 'number' ? rows.slice(offset, offset + limit) : rows.slice(offset);
      },

      findAllUnscoped: async (predicate?: (item: T) => boolean): Promise<T[]> => {
        const rows: T[] = [];
        for (const item of Array.from(getMap().values())) {
          if (item.deletedAtUtc !== null) continue;
          const typed = cloneRecord(item) as T;
          if (!predicate || predicate(typed)) {
            rows.push(typed);
          }
        }
        return rows;
      },

      insert: async (entity: T): Promise<T> => {
        const map = getMap();
        if (map.has(entity.id)) {
          throw new Error(`Clave primaria duplicada en ${table}: ${entity.id}`);
        }
        const stored = cloneRecord(entity);
        map.set(stored.id, stored);
        return cloneRecord(stored);
      },

      updateWithVersion: async (entity: T, expectedVersion: number): Promise<T> => {
        const map = getMap();
        const existing = map.get(entity.id);
        if (!existing || existing.tenantId !== entity.tenantId) {
          throw new Error(`Registro inexistente o fuera de tenant en ${table}#${entity.id}.`);
        }
        if (existing.version !== expectedVersion) {
          throw new OptimisticLockError(table, entity.id, expectedVersion, existing.version);
        }
        const updated: T = {
          ...cloneRecord(entity),
          version: expectedVersion + 1,
        };
        map.set(updated.id, updated);
        return cloneRecord(updated);
      },

      softDelete: async (
        tenantId: TenantId,
        id: string,
        deletedAtUtc: string
      ): Promise<boolean> => {
        const map = getMap();
        const existing = map.get(id);
        if (!existing || existing.tenantId !== tenantId || existing.deletedAtUtc !== null) {
          return false;
        }
        map.set(id, {
          ...existing,
          deletedAtUtc,
          updatedAtUtc: deletedAtUtc,
          version: existing.version + 1,
        });
        return true;
      },
    };
  }

  async healthCheck(): Promise<{
    healthy: boolean;
    driver: 'IN_MEMORY_TEST';
    latencyMs: number;
    tablesCount: number;
  }> {
    const start = Date.now();
    await this.initialize();
    return {
      healthy: true,
      driver: this.driverName,
      latencyMs: Math.max(0, Date.now() - start),
      tablesCount: this.tables.size,
    };
  }
}
