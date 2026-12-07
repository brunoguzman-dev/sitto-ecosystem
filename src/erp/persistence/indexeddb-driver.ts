// ============================================================================
// SITTO ERP — DRIVER WEB DE PRODUCCIÓN SOBRE INDEXEDDB (ZERO-SEED + ACID UNDO)
// Permite operar el ERP completo vía web sin servidor DB externo todavía, con
// aislamiento estricto por tenantId, Optimistic Locking y rollback ante errores.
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

const DB_NAME = 'sitto_erp_prod_v1';
const DB_VERSION = 6;

interface UndoOperation {
  table: ErpTableName;
  id: string;
  previous: VersionedTenantEntity | null;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Error en operación IndexedDB.'));
  });
}

export class IndexedDbErpDriver implements ErpPersistenceDriver {
  readonly driverName = 'INDEXED_DB_WEB' as const;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private activeUndoLog: UndoOperation[] | null = null;
  private txDepth = 0;

  async initialize(): Promise<void> {
    await this.openDb();
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB no disponible en este entorno.'));
    }

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        for (const tableName of ERP_TABLE_NAMES) {
          if (!db.objectStoreNames.contains(tableName)) {
            const store = db.createObjectStore(tableName, { keyPath: 'id' });
            store.createIndex('by_tenant', 'tenantId', { unique: false });
          }
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error('No se pudo abrir la base de datos IndexedDB.'));
    });

    return this.dbPromise;
  }

  private async getRaw(
    table: ErpTableName,
    id: string
  ): Promise<VersionedTenantEntity | null> {
    const db = await this.openDb();
    const tx = db.transaction(table, 'readonly');
    const res = await requestToPromise<VersionedTenantEntity | undefined>(
      tx.objectStore(table).get(id)
    );
    return res ?? null;
  }

  private async putRaw(
    table: ErpTableName,
    entity: VersionedTenantEntity
  ): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(table, 'readwrite');
    await requestToPromise(tx.objectStore(table).put(entity));
  }

  private async deleteRaw(table: ErpTableName, id: string): Promise<void> {
    const db = await this.openDb();
    const tx = db.transaction(table, 'readwrite');
    await requestToPromise(tx.objectStore(table).delete(id));
  }

  private recordUndo(op: UndoOperation) {
    if (this.activeUndoLog) {
      this.activeUndoLog.push(op);
    }
  }

  async runInTransaction<TResult>(work: () => Promise<TResult>): Promise<TResult> {
    await this.openDb();
    const isOuter = this.txDepth === 0;
    if (isOuter) {
      this.activeUndoLog = [];
    }
    this.txDepth += 1;
    try {
      return await work();
    } catch (err) {
      if (isOuter && this.activeUndoLog) {
        const ops = [...this.activeUndoLog].reverse();
        for (const op of ops) {
          if (op.previous === null) {
            await this.deleteRaw(op.table, op.id);
          } else {
            await this.putRaw(op.table, op.previous);
          }
        }
      }
      throw err;
    } finally {
      this.txDepth -= 1;
      if (isOuter) {
        this.activeUndoLog = null;
      }
    }
  }

  collection<T extends VersionedTenantEntity>(table: ErpTableName): ErpCollectionPort<T> {
    return {
      findById: async (tenantId: TenantId, id: string): Promise<T | null> => {
        const found = await this.getRaw(table, id);
        if (!found || found.tenantId !== tenantId || found.deletedAtUtc !== null) {
          return null;
        }
        return found as T;
      },

      listByTenant: async (
        tenantId: TenantId,
        options?: { includeDeleted?: boolean; limit?: number; offset?: number }
      ): Promise<T[]> => {
        const db = await this.openDb();
        const tx = db.transaction(table, 'readonly');
        const index = tx.objectStore(table).index('by_tenant');
        const all = await requestToPromise<VersionedTenantEntity[]>(index.getAll(tenantId));
        const includeDeleted = options?.includeDeleted ?? false;
        const filtered = (includeDeleted
          ? all
          : all.filter((item) => item.deletedAtUtc === null)) as T[];
        const offset = options?.offset ?? 0;
        const limit = options?.limit;
        return typeof limit === 'number'
          ? filtered.slice(offset, offset + limit)
          : filtered.slice(offset);
      },

      findAllUnscoped: async (predicate?: (item: T) => boolean): Promise<T[]> => {
        const db = await this.openDb();
        const tx = db.transaction(table, 'readonly');
        const all = await requestToPromise<VersionedTenantEntity[]>(
          tx.objectStore(table).getAll()
        );
        const active = all.filter((item) => item.deletedAtUtc === null) as T[];
        return predicate ? active.filter(predicate) : active;
      },

      insert: async (entity: T): Promise<T> => {
        const existing = await this.getRaw(table, entity.id);
        if (existing) {
          throw new Error(`Clave primaria duplicada en ${table}: ${entity.id}`);
        }
        this.recordUndo({ table, id: entity.id, previous: null });
        await this.putRaw(table, entity);
        return entity;
      },

      updateWithVersion: async (entity: T, expectedVersion: number): Promise<T> => {
        const existing = await this.getRaw(table, entity.id);
        if (!existing || existing.tenantId !== entity.tenantId) {
          throw new Error(`Registro inexistente o fuera de tenant en ${table}#${entity.id}.`);
        }
        if (existing.version !== expectedVersion) {
          throw new OptimisticLockError(table, entity.id, expectedVersion, existing.version);
        }
        const updated: T = {
          ...entity,
          version: expectedVersion + 1,
        };
        this.recordUndo({ table, id: entity.id, previous: existing });
        await this.putRaw(table, updated);
        return updated;
      },

      softDelete: async (
        tenantId: TenantId,
        id: string,
        deletedAtUtc: string
      ): Promise<boolean> => {
        const existing = await this.getRaw(table, id);
        if (!existing || existing.tenantId !== tenantId || existing.deletedAtUtc !== null) {
          return false;
        }
        const updated: VersionedTenantEntity = {
          ...existing,
          deletedAtUtc,
          updatedAtUtc: deletedAtUtc,
          version: existing.version + 1,
        };
        this.recordUndo({ table, id, previous: existing });
        await this.putRaw(table, updated);
        return true;
      },
    };
  }

  async healthCheck(): Promise<{
    healthy: boolean;
    driver: 'INDEXED_DB_WEB';
    latencyMs: number;
    tablesCount: number;
  }> {
    const start = Date.now();
    const db = await this.openDb();
    return {
      healthy: true,
      driver: this.driverName,
      latencyMs: Math.max(0, Date.now() - start),
      tablesCount: db.objectStoreNames.length,
    };
  }
}
